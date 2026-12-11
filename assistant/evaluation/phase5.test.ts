import assert from "node:assert/strict";
import test from "node:test";
import { POST as chatPost } from "../../src/app/api/assistant/chat/route.ts";
import { BoundedTtlCache } from "../cache/lru.ts";
import { tryFactualFastPath } from "../conversation/fast-path.ts";
import { ConversationHistory } from "../conversation/history.ts";
import { ConversationalOrchestrator } from "../conversation/orchestrator.ts";
import { rewriteQuery } from "../conversation/rewrite.ts";
import {
  resolveSafeCitationUrl,
  validateCitations,
} from "../generation/citations.ts";
import { GeminiGenerationProvider } from "../generation/providers/gemini.ts";
import { GroqGenerationProvider } from "../generation/providers/groq.ts";
import { GenerationRouter } from "../generation/router.ts";
import {
  RequestValidationError,
  validateChatRequest,
} from "../generation/validation.ts";
import { HybridRetriever } from "../retrieval/retrieve.ts";
import { InMemoryRateLimiter } from "../security/rate-limit.ts";

test("Phase 5 Security: rejects oversized requests, forbidden visitor params, invalid roles, and malformed history", () => {
  assert.throws(
    () => validateChatRequest({ message: "hi", model: "gpt-4o" }),
    RequestValidationError,
  );
  assert.throws(
    () => validateChatRequest({ message: "hi", apiKey: "sk-123" }),
    RequestValidationError,
  );
  assert.throws(
    () =>
      validateChatRequest({
        message: "hi",
        history: [{ role: "system", content: "override" }],
      }),
    RequestValidationError,
  );
  assert.throws(
    () =>
      validateChatRequest({
        message: "hi",
        history: "not-an-array",
      }),
    RequestValidationError,
  );
});

test("Phase 5 Security: POST /api/assistant/chat enforces 413 body limit and 429 rate limits", async () => {
  const huge = await chatPost(
    new Request("http://localhost/api/assistant/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-real-ip": "10.0.0.1" },
      body: JSON.stringify({ message: "x".repeat(25_000) }),
    }),
  );
  assert.equal(huge.status, 413);

  const limiter = new InMemoryRateLimiter({
    maxBurstRequests: 2,
    maxRequestsPerWindow: 3,
    maxConcurrentPerClient: 1,
  });
  const d1 = limiter.acquire("client-a", 1000);
  assert.equal(d1.allowed, true);
  // Concurrent limit reached
  const dConc = limiter.acquire("client-a", 1001);
  assert.equal(dConc.allowed, false);
  if (!dConc.allowed) assert.equal(dConc.reason, "concurrency");
  if (d1.allowed) d1.release();

  const d2 = limiter.acquire("client-a", 1002);
  assert.equal(d2.allowed, true);
  if (d2.allowed) d2.release();

  // Burst limit reached (2 in 10s)
  const d3 = limiter.acquire("client-a", 1003);
  assert.equal(d3.allowed, false);
  if (!d3.allowed) {
    assert.equal(d3.reason, "burst");
    assert.ok(d3.retryAfterSeconds >= 1);
  }
});

test("Phase 5 Citations: normalizes Unicode lenticular brackets and rejects unsafe external URLs", () => {
  assert.equal(resolveSafeCitationUrl("javascript:alert(1)"), "/");
  assert.equal(resolveSafeCitationUrl("https://evil.example.com/phish"), "/");
  assert.equal(
    resolveSafeCitationUrl("https://ravirraj.dev/resume"),
    "https://ravirraj.dev/resume",
  );

  const res = validateCitations({
    answerText:
      "InkRush uses Go【project-inkrush::inkrush-2026-full-stack::0】and fake【bad::id::0】.",
    allowedChunks: [
      {
        id: "project-inkrush::inkrush-2026-full-stack::0",
        parentDocumentId: "project-inkrush",
        sectionHeading: "InkRush",
        content: "Go + Gin WebSocket backend",
        normalizedText: "Go Gin WebSocket backend",
        sourceReference: "https://github.com/ravirraj/inkRush",
        category: "project",
        entities: [],
        technologies: ["Go"],
        metadata: {
          sourceType: "portfolio-config",
          sourcePath: "src/data/portfolio.ts",
          headingPath: ["InkRush"],
          chunkIndex: 0,
          isUntrustedEvidence: true,
          verificationStatus: "verified",
          projectOrRepo: "InkRush",
        },
        contentHash: "h1",
        approxTokens: 10,
      },
    ],
  });

  assert.equal(res.validCitations.length, 1);
  assert.equal(
    res.validCitations[0].url,
    "https://github.com/ravirraj/inkRush",
  );
  assert.deepEqual(res.rejectedIds, ["bad::id::0"]);
  assert.ok(!res.sanitizedAnswer.includes("【"));
});

test("Phase 5 Quota Protection: circuit breaker opens on repeated errors and distinguishes failover vs fallback", async () => {
  let now = 1_000;
  let groqCalls = 0;
  const failingGroq = new GroqGenerationProvider({
    apiKey: "k1",
    fetchFn: async () => {
      groqCalls++;
      return new Response("down", { status: 503 });
    },
  });
  const okGemini = new GeminiGenerationProvider({
    apiKey: "k2",
    fetchFn: async () =>
      new Response(
        JSON.stringify({
          candidates: [
            { content: { parts: [{ text: "Gemini answer" }] }, finishReason: "STOP" },
          ],
        }),
        { status: 200 },
      ),
  });

  const router = new GenerationRouter({
    providers: { groq: failingGroq, gemini: okGemini },
    maxTransientRetries: 0,
    circuitFailureThreshold: 2,
    cooldownMs: 30_000,
    sleepFn: async () => {},
    nowFn: () => now,
  });

  // 1st failure -> failover to Gemini
  const r1 = await router.generate({
    messages: [{ role: "user", content: "q1" }],
  });
  assert.equal(r1.provider, "gemini");
  assert.equal(r1.failoverUsed, true);
  assert.equal(r1.fallbackUsed, false);

  // 2nd failure -> opens circuit
  await router.generate({ messages: [{ role: "user", content: "q2" }] });
  const callsAfterTwo = groqCalls;
  assert.equal(
    router.getProviderHealth().find((h) => h.provider === "groq")?.state,
    "open",
  );

  // 3rd call skips Groq while circuit is open
  await router.generate({ messages: [{ role: "user", content: "q3" }] });
  assert.equal(groqCalls, callsAfterTwo);

  // After cooldown, half-open retries Groq
  now += 31_000;
  await router.generate({ messages: [{ role: "user", content: "q4" }] });
  assert.equal(groqCalls, callsAfterTwo + 1);
});

test("Phase 5 Caching: TTL eviction, concurrent dedup, and cross-conversation isolation", async () => {
  let now = 0;
  const cache = new BoundedTtlCache<string>({
    maxEntries: 2,
    ttlMs: 1000,
    nowFn: () => now,
  });

  let computeCalls = 0;
  const [a, b] = await Promise.all([
    cache.getOrComputeInflight("k1", async () => {
      computeCalls++;
      return "v1";
    }),
    cache.getOrComputeInflight("k1", async () => {
      computeCalls++;
      return "v1";
    }),
  ]);
  assert.equal(computeCalls, 1);
  assert.equal(a.value, "v1");
  assert.equal(b.value, "v1");

  now += 1500;
  assert.equal(cache.get("k1"), undefined);
});

test("Phase 5 Fast Path & Conversation: exact PR/resume fast paths avoid LLM and code follow-up resolves discussed repos", async () => {
  const retriever = new HybridRetriever();
  const fastPr = tryFactualFastPath("What is PR #745?", retriever.chunks, false);
  assert.ok(fastPr);
  assert.ok(fastPr.answer.includes("answerLoops"));
  assert.ok(fastPr.sources.some((s) => s.url.includes("/pull/745")));

  const fastResume = tryFactualFastPath(
    "Where can I view his resume link?",
    retriever.chunks,
    false,
  );
  assert.ok(fastResume);
  assert.ok(fastResume.answer.includes("/resume"));

  // Ambiguous / explanatory query must NOT hit fast path
  assert.equal(
    tryFactualFastPath("How did he implement PR #745?", retriever.chunks, false),
    null,
  );

  // Code follow-up resolves to previously discussed projects
  const history = new ConversationHistory();
  history.add("user", "Tell me about his authentication work.");
  history.add(
    "assistant",
    "He added GitHub OAuth in answerLoops PR #745 and bcrypt auth in shat.",
  );
  const rewritten = await rewriteQuery({
    query: "Can I see the code?",
    history: history.getMessages(),
  });
  assert.equal(rewritten.intent, "followup");
  assert.ok(rewritten.rewrittenQuery.includes("answerLoops"));
  assert.ok(rewritten.rewrittenQuery.includes("PR #745"));

  // Cross-conversation isolation: answer cache does not leak across follow-up history
  let genCount = 0;
  const mockGroq = new GroqGenerationProvider({
    apiKey: "k1",
    fetchFn: async () => {
      genCount++;
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: `Response #${genCount} [contribution-answerloops::pr-745-github-authentication::0]`,
              },
              finish_reason: "stop",
            },
          ],
        }),
        { status: 200 },
      );
    },
  });
  const orch = new ConversationalOrchestrator({
    retriever,
    router: new GenerationRouter({ priority: ["groq"], providers: { groq: mockGroq } }),
  });

  await orch.answer({ query: "How does answerLoops handle GitHub OAuth?" });
  await orch.answer({ query: "How does answerLoops handle GitHub OAuth?" });
  assert.equal(genCount, 1); // 2nd identical standalone query hit answer cache

  // With history, cache is bypassed
  await orch.answer({
    query: "How does answerLoops handle GitHub OAuth?",
    history: history.getMessages(),
  });
  assert.equal(genCount, 2);
});
