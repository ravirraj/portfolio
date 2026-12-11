import assert from "node:assert/strict";
import test from "node:test";
import {
  formatSourceLabel,
  isSafeHref,
  replaceChunkIdsForDisplay,
} from "../../src/lib/assistant/markdown.ts";
import {
  AssistantApiError,
  extractSseEvents,
  serializeHistoryForApi,
  streamAssistantChat,
} from "../../src/lib/assistant/sse.ts";
import type { AssistantSseEvent, ChatMessage } from "../../src/lib/assistant/types.ts";

test("Phase 6 Frontend SSE: parses events split across network chunks and ignores malformed JSON", () => {
  const part1 = 'data: {"type":"meta","retrievalStrategy":"hybrid","intent":"portfolio_query"}\n\ndata: {"type":"del';
  const part2 = 'ta","delta":"Hello "}\n\ndata: {broken-json}\n\ndata: {"type":"delta","delta":"world"}\n\n';

  const r1 = extractSseEvents(part1);
  assert.equal(r1.events.length, 1);
  assert.equal(r1.events[0].type, "meta");

  const r2 = extractSseEvents(r1.remainder + part2);
  assert.equal(r2.events.length, 2);
  assert.equal(r2.events[0].type, "delta");
  if (r2.events[0].type === "delta") assert.equal(r2.events[0].delta, "Hello ");
  if (r2.events[1].type === "delta") assert.equal(r2.events[1].delta, "world");
  assert.equal(r2.remainder, "");
});

test("Phase 6 Frontend API: streamAssistantChat handles HTTP 429 Retry-After and incremental SSE", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: "Rate limited" }), {
        status: 429,
        headers: { "Retry-After": "15" },
      });

    await assert.rejects(
      () =>
        streamAssistantChat({
          message: "Hi",
          history: [],
          onEvent: () => {},
        }),
      (err: unknown) =>
        err instanceof AssistantApiError &&
        err.status === 429 &&
        err.retryAfterSeconds === 15 &&
        err.message.includes("15s"),
    );

    globalThis.fetch = async () => {
      const stream = new ReadableStream({
        start(controller) {
          const enc = new TextEncoder();
          controller.enqueue(enc.encode('data: {"type":"delta","delta":"Hi "}\n\n'));
          controller.enqueue(
            enc.encode(
              'data: {"type":"done","provider":"groq","model":"openai/gpt-oss-120b","fallbackUsed":false,"latencyMs":120}\n\n',
            ),
          );
          controller.close();
        },
      });
      return new Response(stream, { status: 200 });
    };

    const events: AssistantSseEvent[] = [];
    await streamAssistantChat({
      message: "Hello",
      history: [],
      onEvent: (ev) => events.push(ev),
    });
    assert.equal(events.length, 2);
    assert.equal(events[0].type, "delta");
    assert.equal(events[1].type, "done");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Phase 6 Frontend Markdown & Citations: blocks unsafe URLs and hides raw chunk IDs", () => {
  assert.equal(isSafeHref("javascript:alert(1)"), false);
  assert.equal(isSafeHref("data:text/html,<script>"), false);
  assert.equal(isSafeHref("//evil.com"), false);
  assert.equal(isSafeHref("/resume"), true);
  assert.equal(isSafeHref("https://github.com/ravirraj/inkRush"), true);

  const display = replaceChunkIdsForDisplay(
    "InkRush uses Go [project-inkrush::overview::0] and【unknown::chunk::0】.",
    [
      {
        id: "project-inkrush::overview::0",
        title: "Overview",
        url: "https://github.com/ravirraj/inkRush",
        category: "project",
        projectOrRepo: "InkRush",
      },
    ],
  );
  assert.equal(display.includes("project-inkrush::overview::0"), false);
  assert.equal(display.includes("unknown::chunk::0"), false);
  assert.ok(display.includes("[1]"));

  assert.equal(
    formatSourceLabel({
      id: "c1",
      title: "PR #745: GitHub authentication",
      url: "https://github.com/answerLoops/answerLoops/pull/745",
      category: "contribution",
      projectOrRepo: "answerLoops",
    }),
    "answerLoops — PR #745",
  );
  assert.equal(
    formatSourceLabel({
      id: "c2",
      title: "Summary",
      url: "/resume",
      category: "profile",
    }),
    "Résumé",
  );
});

test("Phase 6 Frontend State: serializeHistoryForApi excludes errored turns and caps to 12", () => {
  const msgs: ChatMessage[] = Array.from({ length: 15 }, (_, i) => ({
    id: String(i),
    role: i % 2 === 0 ? "user" : "assistant",
    content: `Turn ${i}`,
    ...(i === 1 ? { error: "failed" } : {}),
  }));
  const serialized = serializeHistoryForApi(msgs);
  assert.equal(serialized.length, 12);
  assert.equal(
    serialized.some((m) => m.content === "Turn 1"),
    false,
  );
});
