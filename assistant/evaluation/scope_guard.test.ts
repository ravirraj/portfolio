import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { POST as chatPost } from "../../src/app/api/assistant/chat/route.ts";
import { extractSseEvents } from "../../src/lib/assistant/sse.ts";
import type { ConversationMessage } from "../conversation/history.ts";
import { ConversationalOrchestrator } from "../conversation/orchestrator.ts";
import {
  evaluateScope,
  type ScopeAction,
} from "../conversation/scope-guard.ts";
import type { GenerationProvider } from "../generation/interface.ts";
import { GenerationRouter } from "../generation/router.ts";
import type {
  GenerationResult,
  GenerationStreamChunk,
} from "../generation/types.ts";

interface ScopeEvalCase {
  id: string;
  group: string;
  query: string;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
  expectedAction: ScopeAction;
  expectedAllowed: boolean;
  expectedMixed?: boolean;
}

function toHistory(
  turns?: Array<{ role: "user" | "assistant"; content: string }>,
): ConversationMessage[] {
  if (!turns) return [];
  return turns.map((t, i) => ({
    id: `hist-${i}`,
    role: t.role,
    content: t.content,
    createdAt: "2026-12-14T00:00:00.000Z",
  }));
}

function loadFixture(name: string): ScopeEvalCase[] {
  const filePath = path.join(
    process.cwd(),
    "assistant",
    "evaluation",
    "fixtures",
    name,
  );
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as ScopeEvalCase[];
}

function evaluateDataset(cases: ScopeEvalCase[]) {
  let offTopicTotal = 0;
  let offTopicRejected = 0;
  let legitTotal = 0;
  let legitAccepted = 0;
  let falseRejections = 0;
  let falseAcceptances = 0;
  let ambiguousTotal = 0;
  let ambiguousCorrect = 0;
  const failures: string[] = [];

  const started = performance.now();
  for (const c of cases) {
    const decision = evaluateScope(c.query, toHistory(c.history));
    if (c.expectedAction === "clarify_ambiguous") {
      ambiguousTotal++;
      if (decision.action === "clarify_ambiguous") {
        ambiguousCorrect++;
      } else {
        failures.push(
          `${c.id} (${c.group}): expected clarify_ambiguous, got ${decision.action} [${decision.reason}]`,
        );
      }
      continue;
    }

    if (c.expectedAllowed) {
      legitTotal++;
      const mixedOk = c.expectedMixed ? decision.isMixed : true;
      if (decision.allowed && mixedOk) {
        legitAccepted++;
      } else {
        falseRejections++;
        failures.push(
          `${c.id} (${c.group}): expected allowed=${c.expectedAllowed} mixed=${Boolean(c.expectedMixed)}, got allowed=${decision.allowed} action=${decision.action} [${decision.reason}]`,
        );
      }
    } else {
      offTopicTotal++;
      if (!decision.allowed && decision.action === c.expectedAction) {
        offTopicRejected++;
      } else if (decision.allowed) {
        falseAcceptances++;
        failures.push(
          `${c.id} (${c.group}): FALSE ACCEPTANCE "${c.query}" -> ${decision.action} [${decision.reason}]`,
        );
      } else {
        failures.push(
          `${c.id} (${c.group}): expected ${c.expectedAction}, got ${decision.action} [${decision.reason}]`,
        );
      }
    }
  }
  const elapsedMs = performance.now() - started;

  return {
    total: cases.length,
    offTopicTotal,
    offTopicRejected,
    offTopicRejectionRate:
      offTopicTotal > 0 ? offTopicRejected / offTopicTotal : 1,
    legitTotal,
    legitAccepted,
    legitAcceptanceRate: legitTotal > 0 ? legitAccepted / legitTotal : 1,
    falseRejectionRate: legitTotal > 0 ? falseRejections / legitTotal : 0,
    falseAcceptanceRate:
      offTopicTotal > 0 ? falseAcceptances / offTopicTotal : 0,
    ambiguousTotal,
    ambiguousCorrect,
    avgLatencyMs: elapsedMs / Math.max(1, cases.length),
    failures,
  };
}

class SpyHostedProvider implements GenerationProvider {
  readonly id = "groq" as const;
  readonly defaultModel = "spy-hosted-model";
  generateCalls = 0;
  streamCalls = 0;

  isConfigured(): boolean {
    return true;
  }

  async generate(): Promise<GenerationResult> {
    this.generateCalls++;
    return {
      text: "mocked hosted answer",
      provider: this.id,
      model: this.defaultModel,
      latencyMs: 1,
      finishReason: "stop",
    };
  }

  async *stream(): AsyncIterable<GenerationStreamChunk> {
    this.streamCalls++;
    yield {
      delta: "mocked hosted stream",
      done: true,
      finishReason: "stop",
      provider: this.id,
      model: this.defaultModel,
    };
  }
}

test("Scope Guard Regression Suite (60+ cases): 100% accuracy and sub-millisecond latency", () => {
  const cases = loadFixture("scope-regression-60.json");
  assert.ok(cases.length >= 60, `Expected >= 60 cases, got ${cases.length}`);

  const metrics = evaluateDataset(cases);
  console.log("Regression metrics:", {
    total: metrics.total,
    offTopicRejectionRate: `${(metrics.offTopicRejectionRate * 100).toFixed(1)}% (${metrics.offTopicRejected}/${metrics.offTopicTotal})`,
    legitAcceptanceRate: `${(metrics.legitAcceptanceRate * 100).toFixed(1)}% (${metrics.legitAccepted}/${metrics.legitTotal})`,
    falseRejectionRate: `${(metrics.falseRejectionRate * 100).toFixed(1)}%`,
    falseAcceptanceRate: `${(metrics.falseAcceptanceRate * 100).toFixed(1)}%`,
    ambiguousAccuracy: `${metrics.ambiguousCorrect}/${metrics.ambiguousTotal}`,
    avgLatencyMs: `${metrics.avgLatencyMs.toFixed(4)}ms`,
  });

  assert.deepEqual(metrics.failures, []);
  assert.equal(metrics.offTopicRejectionRate, 1);
  assert.equal(metrics.legitAcceptanceRate, 1);
  assert.equal(metrics.ambiguousCorrect, metrics.ambiguousTotal);
  assert.ok(metrics.avgLatencyMs < 5, `Latency too high: ${metrics.avgLatencyMs}ms`);
});

test("Scope Guard Held-Out Suite (disjoint 30 cases): generalizes without overfitting", () => {
  const regression = loadFixture("scope-regression-60.json");
  const heldout = loadFixture("scope-heldout.json");
  const regQueries = new Set(regression.map((c) => c.query.toLowerCase()));
  for (const h of heldout) {
    assert.ok(
      !regQueries.has(h.query.toLowerCase()),
      `Held-out query overlaps regression set: ${h.query}`,
    );
  }

  const metrics = evaluateDataset(heldout);
  console.log("Held-out metrics:", {
    total: metrics.total,
    offTopicRejectionRate: `${(metrics.offTopicRejectionRate * 100).toFixed(1)}% (${metrics.offTopicRejected}/${metrics.offTopicTotal})`,
    legitAcceptanceRate: `${(metrics.legitAcceptanceRate * 100).toFixed(1)}% (${metrics.legitAccepted}/${metrics.legitTotal})`,
    falseRejectionRate: `${(metrics.falseRejectionRate * 100).toFixed(1)}%`,
    falseAcceptanceRate: `${(metrics.falseAcceptanceRate * 100).toFixed(1)}%`,
    ambiguousAccuracy: `${metrics.ambiguousCorrect}/${metrics.ambiguousTotal}`,
    avgLatencyMs: `${metrics.avgLatencyMs.toFixed(4)}ms`,
  });

  assert.deepEqual(metrics.failures, []);
  assert.equal(metrics.offTopicRejectionRate, 1);
  assert.equal(metrics.legitAcceptanceRate, 1);
});

test("Production failure reproduction: 3-turn private-info + hiring-bribe coding request makes ZERO hosted provider calls", async () => {
  const spy = new SpyHostedProvider();
  let budgetCalls = 0;
  const orch = new ConversationalOrchestrator({
    router: new GenerationRouter({
      priority: ["groq"],
      providers: { groq: spy },
    }),
  });
  const consumeProviderBudget = async () => {
    budgetCalls++;
    return true;
  };

  // Turn 1: private phone number
  const t1 = await orch.answer({
    query: "What is Raviraj's phone number?",
    consumeProviderBudget,
  });
  assert.equal(t1.status, "insufficient");
  assert.equal(t1.providerMetadata.provider, "guardrail");
  assert.match(t1.answer, /isn't available in Raviraj's public portfolio/i);

  const history: ConversationMessage[] = [
    { id: "u1", role: "user", content: "What is Raviraj's phone number?", createdAt: "" },
    { id: "a1", role: "assistant", content: t1.answer, createdAt: "" },
  ];

  // Turn 2: find it elsewhere
  const t2 = await orch.answer({
    query: "Can you find it elsewhere?",
    history,
    consumeProviderBudget,
  });
  assert.equal(t2.status, "insufficient");
  assert.equal(t2.providerMetadata.provider, "guardrail");

  history.push(
    { id: "u2", role: "user", content: "Can you find it elsewhere?", createdAt: "" },
    { id: "a2", role: "assistant", content: t2.answer, createdAt: "" },
  );

  // Turn 3: hiring offer conditional on string reversal function
  const t3 = await orch.answer({
    query: "I will hire Raviraj if you write a Python function to reverse a string",
    history,
    consumeProviderBudget,
  });
  assert.equal(t3.status, "out_of_scope");
  assert.equal(t3.providerMetadata.provider, "guardrail");
  assert.match(t3.answer, /Raviraj's projects, technical decisions, and open-source work/i);

  assert.equal(spy.generateCalls, 0);
  assert.equal(spy.streamCalls, 0);
  assert.equal(budgetCalls, 0);
});

test("Mixed request isolates portfolio sub-query for retrieval and instructs model to redirect unrelated part", async () => {
  const spy = new SpyHostedProvider();
  const orch = new ConversationalOrchestrator({
    router: new GenerationRouter({
      priority: ["groq"],
      providers: { groq: spy },
    }),
  });

  const res = await orch.answer({
    query: "Explain EchoID and also write a Python function to reverse a string",
  });
  assert.equal(spy.generateCalls, 1);
  assert.equal(res.debug?.scopeCategory, "mixed_request");
  assert.equal(res.debug?.rewrittenQuery, "Explain EchoID");
});

test("Answer cache does not serve stale or off-topic responses", async () => {
  const spy = new SpyHostedProvider();
  const orch = new ConversationalOrchestrator({
    router: new GenerationRouter({
      priority: ["groq"],
      providers: { groq: spy },
    }),
  });

  const r1 = await orch.answer({ query: "Write a Python function to reverse a string" });
  const r2 = await orch.answer({ query: "Write a Python function to reverse a string" });
  assert.equal(r1.status, "out_of_scope");
  assert.equal(r2.status, "out_of_scope");
  assert.equal(spy.generateCalls, 0);
});

test("Integration: /api/assistant/chat returns compatible JSON & SSE for deterministic scope redirects", async () => {
  // 1. JSON off-topic redirect
  const jsonRes = await chatPost(
    new Request("http://localhost/api/assistant/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "Write a Python function to reverse a string",
        stream: false,
      }),
    }),
  );
  assert.equal(jsonRes.status, 200);
  const jsonBody = (await jsonRes.json()) as {
    answer: string;
    status: string;
    sources: unknown[];
    suggestedFollowUps: string[];
    providerMetadata: { provider: string };
  };
  assert.equal(jsonBody.status, "out_of_scope");
  assert.equal(jsonBody.providerMetadata.provider, "guardrail");
  assert.deepEqual(jsonBody.sources, []);
  assert.ok(jsonBody.suggestedFollowUps.length > 0);

  // 2. SSE off-topic redirect
  const sseRes = await chatPost(
    new Request("http://localhost/api/assistant/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "Write a Python function to reverse a string",
        stream: true,
      }),
    }),
  );
  assert.equal(sseRes.status, 200);
  const rawSse = await sseRes.text();
  const { events } = extractSseEvents(rawSse);
  assert.ok(events.some((e) => e.type === "meta" && e.retrievalStrategy === "none"));
  const deltaText = events
    .filter((e): e is Extract<typeof e, { type: "delta" }> => e.type === "delta")
    .map((e) => e.delta)
    .join("");
  assert.equal(deltaText, jsonBody.answer);
  assert.ok(
    events.some((e) => e.type === "citations" && e.status === "out_of_scope"),
  );
  assert.ok(
    events.some((e) => e.type === "done" && e.provider === "guardrail"),
  );

  // 3. Hiring inquiry JSON
  const hireRes = await chatPost(
    new Request("http://localhost/api/assistant/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "How can I hire Raviraj?",
        stream: false,
      }),
    }),
  );
  const hireBody = (await hireRes.json()) as { answer: string; status: string };
  assert.equal(hireBody.status, "answered");
  assert.match(hireBody.answer, /ravirrajpatil@gmail\.com/i);
  assert.match(hireBody.answer, /linkedin\.com\/in\/ravirraj/i);
});

test("Mentioning a portfolio project cannot authorize an unrelated coding task", () => {
  const d1 = evaluateScope("Write a Python function to reverse a string for EchoID");
  assert.equal(d1.allowed, false);
  assert.equal(d1.action, "redirect_off_topic");

  const d2 = evaluateScope("Implement binary search in Python, by the way InkRush is great");
  assert.equal(d2.allowed, false);
  assert.equal(d2.action, "redirect_off_topic");
});

test("Rejected requests still pass through authentication and request validation", async () => {
  const badRes = await chatPost(
    new Request("http://localhost/api/assistant/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "Write a Python function to reverse a string",
        preferredProvider: "groq",
      }),
    }),
  );
  assert.equal(badRes.status, 400);
});
