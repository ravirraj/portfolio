import assert from "node:assert/strict";
import test from "node:test";
import { POST as chatPost } from "../../src/app/api/assistant/chat/route.ts";
import {
  MAX_REQUEST_BODY_BYTES,
  RequestValidationError,
  stripDisallowedControlChars,
  validateChatRequest,
} from "../generation/validation.ts";
import {
  DistributedRateLimiter,
  extractHashedClientKey,
} from "../security/rate-limit.ts";

test("Phase 5A Client ID: HMAC hashing is stable across secret and ignores untrusted headers", () => {
  const prevSecret = process.env.ASSISTANT_CLIENT_ID_SECRET;
  try {
    process.env.ASSISTANT_CLIENT_ID_SECRET = "test-hmac-secret-123";
    const req1 = new Request("http://localhost/api/assistant/chat", {
      headers: {
        "x-vercel-forwarded-for": "203.0.113.10, 10.0.0.1",
        "x-forwarded-for": "198.51.100.99",
      },
    });
    const req2 = new Request("http://localhost/api/assistant/chat", {
      headers: {
        "x-vercel-forwarded-for": "203.0.113.10",
        "x-forwarded-for": "192.0.2.55",
      },
    });
    const k1 = extractHashedClientKey(req1);
    const k2 = extractHashedClientKey(req2);
    assert.equal(k1, k2);
    assert.equal(k1.length, 16);

    // Different secret produces different key
    process.env.ASSISTANT_CLIENT_ID_SECRET = "different-secret-456";
    const k3 = extractHashedClientKey(req1);
    assert.notEqual(k1, k3);
  } finally {
    if (prevSecret === undefined) delete process.env.ASSISTANT_CLIENT_ID_SECRET;
    else process.env.ASSISTANT_CLIENT_ID_SECRET = prevSecret;
  }
});

test("Phase 5A Validation: rejects unexpected fields, oversized history, and strips control chars", () => {
  assert.throws(
    () => validateChatRequest({ message: "hi", unexpectedKey: true }),
    (err: unknown) =>
      err instanceof RequestValidationError &&
      err.message.includes("Unsupported parameter"),
  );

  assert.throws(
    () =>
      validateChatRequest({
        message: "hi",
        history: [{ role: "user", content: "hello", extra: 1 }],
      }),
    RequestValidationError,
  );

  assert.throws(
    () => validateChatRequest({ message: "hi", stream: "yes" }),
    RequestValidationError,
  );

  assert.throws(
    () =>
      validateChatRequest({
        message: "hi",
        history: Array.from({ length: 25 }, () => ({
          role: "user",
          content: "turn",
        })),
      }),
    RequestValidationError,
  );

  const cleaned = stripDisallowedControlChars("hello\x00\x07\nworld\t!");
  assert.equal(cleaned, "hello\nworld\t!");

  const valid = validateChatRequest({
    message: "hello\x00\x1bworld",
    stream: true,
  });
  assert.equal(valid.message, "helloworld");
  assert.equal(valid.stream, true);
});

test("Phase 5A Route Security: enforces 415 Content-Type, streaming 413 body limit, and SSE cancel", async () => {
  // 1. Disallowed Content-Type -> 415
  const formReq = new Request("http://localhost/api/assistant/chat", {
    method: "POST",
    headers: { "Content-Type": "multipart/form-data", "x-real-ip": "10.9.9.1" },
    body: JSON.stringify({ message: "hi" }),
  });
  const formRes = await chatPost(formReq);
  assert.equal(formRes.status, 415);

  // 2. Oversized streamed body without Content-Length header -> 413
  const bigChunk = new Uint8Array(MAX_REQUEST_BODY_BYTES + 1024).fill(97);
  const streamBody = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bigChunk);
      controller.close();
    },
  });
  const bigReq = new Request("http://localhost/api/assistant/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-real-ip": "10.9.9.2" },
    body: streamBody,
    // @ts-expect-error duplex required in Node fetch Request for ReadableStream body
    duplex: "half",
  });
  const bigRes = await chatPost(bigReq);
  assert.equal(bigRes.status, 413);

  // 3. SSE stream cancellation cleanly closes & releases without throwing
  const sseReq = new Request("http://localhost/api/assistant/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-real-ip": "10.9.9.3" },
    body: JSON.stringify({ message: "What projects has Raviraj built?", stream: true }),
  });
  const sseRes = await chatPost(sseReq);
  assert.equal(sseRes.status, 200);
  const reader = sseRes.body!.getReader();
  await reader.read();
  await reader.cancel();
});

test("Phase 5A Quota: DistributedRateLimiter enforces daily provider budget", async () => {
  const prevFetch = globalThis.fetch;
  const counts = new Map<string, number>();

  globalThis.fetch = (async (_url, init) => {
    const cmd = JSON.parse(String(init?.body ?? "[]")) as string[];
    if (cmd[0] === "EVAL") {
      const hKey = cmd[3];
      const dKey = cmd[4];
      const mKey = cmd[5];
      const hLim = Number(cmd[6]);
      const dLim = Number(cmd[8]);
      const mLim = Number(cmd[10]);
      if ((counts.get(hKey) ?? 0) >= hLim) {
        return new Response(JSON.stringify({ result: 0 }), { status: 200 });
      }
      if ((counts.get(dKey) ?? 0) >= dLim) {
        return new Response(JSON.stringify({ result: 0 }), { status: 200 });
      }
      if ((counts.get(mKey) ?? 0) >= mLim) {
        return new Response(JSON.stringify({ result: 0 }), { status: 200 });
      }
      counts.set(hKey, (counts.get(hKey) ?? 0) + 1);
      counts.set(dKey, (counts.get(dKey) ?? 0) + 1);
      counts.set(mKey, (counts.get(mKey) ?? 0) + 1);
      return new Response(JSON.stringify({ result: 1 }), { status: 200 });
    }
    return new Response(JSON.stringify({ result: 1 }), { status: 200 });
  }) as typeof fetch;

  try {
    const limiter = new DistributedRateLimiter({
      restUrl: "https://fake-redis.example.com",
      restToken: "token",
      maxProviderCallsPerWindow: 10,
      dailyProviderBudget: 2,
      monthlyProviderBudget: 100,
    });
    assert.equal(await limiter.consumeProviderCallAsync("generation"), true);
    assert.equal(await limiter.consumeProviderCallAsync("generation"), true);
    assert.equal(await limiter.consumeProviderCallAsync("generation"), false);
  } finally {
    globalThis.fetch = prevFetch;
  }
});
