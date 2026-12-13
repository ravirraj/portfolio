import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import type { ConversationMessage } from "../conversation/history.ts";
import { ConversationalOrchestrator } from "../conversation/orchestrator.ts";
import {
  formatHumanReadableCitations,
  StreamingCitationRewriter,
} from "../generation/citations.ts";
import { resolveProviderPriority } from "../generation/config.ts";
import { buildAssistantMessages } from "../generation/prompt.ts";
import { LocalFallbackGenerationProvider } from "../generation/providers/local-fallback.ts";
import { GenerationRouter } from "../generation/router.ts";
import { GenerationError } from "../generation/types.ts";
import { HybridRetriever } from "../retrieval/retrieve.ts";

function createOfflineOrchestrator() {
  return new ConversationalOrchestrator({
    retriever: new HybridRetriever(),
    router: new GenerationRouter({
      priority: ["local-fallback"],
      providers: { "local-fallback": new LocalFallbackGenerationProvider() },
    }),
  });
}

test("Phase 8 Retrieval: single-project queries isolate the target project without unrelated project leakage", async () => {
  const orch = createOfflineOrchestrator();

  const echoTurn = await orch.answer({ query: "How does EchoID identify a song?" });
  const echoRepos = new Set(
    (echoTurn.debug?.retrieval?.results ?? [])
      .map((r) => r.metadata.projectOrRepo)
      .filter(Boolean),
  );
  assert.deepEqual(Array.from(echoRepos), ["EchoID"]);

  const anatomyTurn = await orch.answer({
    query: "What are the limitations of Anatomy?",
  });
  const anatomyRepos = new Set(
    (anatomyTurn.debug?.retrieval?.results ?? [])
      .map((r) => r.metadata.projectOrRepo)
      .filter(Boolean),
  );
  assert.deepEqual(Array.from(anatomyRepos), ["Anatomy"]);
});

test("Phase 8 Retrieval: two-project comparison filters strictly to the compared projects", async () => {
  const orch = createOfflineOrchestrator();
  const turn = await orch.answer({
    query: "How do EchoID and Anatomy differ in problem domain and tech stack?",
  });
  const repos = new Set(
    (turn.debug?.retrieval?.results ?? [])
      .map((r) => r.metadata.projectOrRepo)
      .filter(Boolean),
  );
  assert.ok(repos.has("EchoID"));
  assert.ok(repos.has("Anatomy"));
  assert.equal(repos.has("InkRush"), false);
  assert.equal(repos.has("Terminal Chat"), false);
});

test("Phase 8 Conversation: multi-turn follow-ups preserve project and portfolio-meta context", async () => {
  const orch = createOfflineOrchestrator();

  const echoHistory: ConversationMessage[] = [
    {
      id: "u1",
      role: "user",
      content: "How does EchoID work?",
      createdAt: "2026-12-13T00:00:00.000Z",
    },
    {
      id: "a1",
      role: "assistant",
      content:
        "EchoID is a Go audio fingerprinting CLI that extracts STFT peaks and matches hashes.",
      createdAt: "2026-12-13T00:00:01.000Z",
    },
  ];

  const speedTurn = await orch.answer({
    query: "How fast is it?",
    history: echoHistory,
  });
  assert.equal(speedTurn.debug?.intent, "followup");
  assert.ok(
    (speedTurn.debug?.retrieval?.results ?? []).every(
      (r) => r.metadata.projectOrRepo === "EchoID",
    ),
  );

  const chessHistory: ConversationMessage[] = [
    {
      id: "u2",
      role: "user",
      content: "How does the daily chess puzzle work?",
      createdAt: "2026-12-13T00:00:00.000Z",
    },
    {
      id: "a2",
      role: "assistant",
      content:
        "The portfolio fetches Lichess's daily puzzle API and reconstructs positions with chess.js.",
      createdAt: "2026-12-13T00:00:01.000Z",
    },
  ];

  const offlineTurn = await orch.answer({
    query: "What happens if it is offline?",
    history: chessHistory,
  });
  assert.equal(offlineTurn.debug?.intent, "followup");
  assert.equal(offlineTurn.debug?.scope, "portfolio_meta");
  assert.ok(
    (offlineTurn.debug?.retrieval?.results ?? []).some(
      (r) => r.parentDocumentId === "portfolio-engineering-decisions",
    ),
  );
});

test("Phase 8 Abstention: undocumented attributes return insufficient while SSH portfolio is answerable", async () => {
  const orch = createOfflineOrchestrator();

  for (const query of [
    "How many stars does EchoID have on GitHub right now?",
    "What was Raviraj's salary at answerLoops?",
  ]) {
    const turn = await orch.answer({ query });
    assert.equal(
      turn.status,
      "insufficient",
      `Expected insufficient status for: ${query}`,
    );
  }

  const sshTurn = await orch.answer({
    query: "How does the SSH terminal portfolio isolate sessions?",
  });
  assert.notEqual(sshTurn.status, "insufficient");
  assert.ok(
    (sshTurn.debug?.retrieval?.results ?? []).some(
      (r) => r.parentDocumentId === "project-ssh-portfolio",
    ),
  );
});

test("Phase 8B Citations: StreamingCitationRewriter handles fragmented chunk IDs across SSE deltas", () => {
  const retriever = new HybridRetriever();
  const echoChunks = retriever.chunks.filter(
    (c) => c.parentDocumentId === "project-echoid",
  );
  const rewriter = new StreamingCitationRewriter(echoChunks);

  const d1 = rewriter.push("EchoID extracts peaks [project-ech");
  const d2 = rewriter.push("oid::technical-ap");
  const d3 = rewriter.push("proach::0] and matches hashes [fake::hallucinated::0].");
  const tail = rewriter.flush();

  const combined = d1 + d2 + d3 + tail;
  assert.equal(combined.includes("project-echoid::"), false);
  assert.equal(combined.includes("fake::"), false);
  assert.ok(combined.includes("[1]"));

  const formatted = formatHumanReadableCitations(
    "EchoID uses STFT [project-echoid::technical-approach::0] [project-echoid::technical-approach::0].",
    [
      {
        id: "project-echoid::technical-approach::0",
        title: "Technical Approach",
        url: "https://github.com/ravirraj/echoId",
        category: "project",
        projectOrRepo: "EchoID",
      },
    ],
  );
  assert.equal(formatted, "EchoID uses STFT [1].");
});

test("Phase 8C Citations: answer() and streamAnswer() produce matching numbered citations without raw chunk IDs", async () => {
  const mockedText =
    "EchoID extracts peaks [project-echoid::technical-approach::0] and votes on offsets [project-echoid-readme::fingerprinting-pipeline::0] [fake::id::0].";
  const mockProvider = {
    id: "groq" as const,
    defaultModel: "mock-model",
    isConfigured: () => true,
    async generate() {
      return {
        text: mockedText,
        provider: "groq" as const,
        model: "mock-model",
        latencyMs: 5,
        usage: { inputTokens: 10, outputTokens: 10, totalTokens: 20 },
      };
    },
    async *stream() {
      const slices = [
        "EchoID extracts peaks [project-ech",
        "oid::technical-approach::0] and votes on offsets ",
        "[project-echoid-readme::finger",
        "printing-pipeline::0] [fake::id::0].",
      ];
      for (let i = 0; i < slices.length; i++) {
        yield {
          delta: slices[i],
          done: i === slices.length - 1,
          provider: "groq" as const,
          model: "mock-model",
        };
      }
    },
  };

  const orch = new ConversationalOrchestrator({
    retriever: new HybridRetriever(),
    router: new GenerationRouter({
      priority: ["groq"],
      providers: { groq: mockProvider },
    }),
  });

  const jsonRes = await orch.answer({ query: "How does EchoID identify a song?" });
  assert.equal(jsonRes.answer.includes("::0"), false);
  assert.ok(jsonRes.answer.includes("[1]"));
  assert.ok(jsonRes.rejectedCitationIds.includes("fake::id::0"));

  let streamedText = "";
  let streamedSources: unknown[] = [];
  for await (const ev of orch.streamAnswer({
    query: "How does EchoID identify a song?",
  })) {
    if (ev.type === "delta") streamedText += ev.delta;
    if (ev.type === "citations") streamedSources = ev.sources;
  }
  assert.equal(streamedText.includes("::0"), false);
  assert.equal(streamedText.includes("fake::"), false);
  assert.ok(streamedText.includes("[1]"));
  assert.ok(streamedSources.length >= 1);
});

test("Phase 8 Patch: broad answerLoops query retrieves all four PRs while targeted PR query preserves normal caps", async () => {
  const orch = createOfflineOrchestrator();

  const broad = await orch.answer({
    query: "What engineering challenges were solved in answerLoops?",
  });
  const broadChunks = broad.debug?.retrieval?.results ?? [];
  const combined = broadChunks.map((c) => c.content).join("\n");
  for (const pr of ["#637", "#653", "#701", "#745"]) {
    assert.ok(combined.includes(pr), `Expected ${pr} in broad answerLoops context`);
  }
  assert.ok(
    broadChunks.every((c) => c.metadata.projectOrRepo === "answerLoops"),
  );

  const targeted = await orch.answer({
    query: "What did PR #745 in answerLoops do?",
  });
  assert.equal(targeted.retrievalStrategy, "direct_lookup");
  assert.ok((targeted.debug?.retrieval?.results.length ?? 0) <= 4);
});

test("Phase 8 Patch: system prompt enforces project-specific grounding and concise private-info abstention", () => {
  const msgs = buildAssistantMessages({
    originalQuery: "What is Raviraj's salary?",
  });
  const sys = msgs[0]?.content ?? "";
  assert.match(sys, /InkRush uses mutex-guarded room state/i);
  assert.match(sys, /FrameConn/i);
  assert.match(sys, /do NOT volunteer unrelated personal information/i);
});

test("Phase 8 Patch: ASSISTANT_PROVIDER_ORDER=gemini,groq,local-fallback is parsed and preserves failover", async () => {
  const prev = process.env.ASSISTANT_PROVIDER_ORDER;
  try {
    process.env.ASSISTANT_PROVIDER_ORDER = "gemini,groq,local-fallback";
    assert.deepEqual(resolveProviderPriority(), [
      "gemini",
      "groq",
      "local-fallback",
    ]);

    const failingGemini = {
      id: "gemini" as const,
      defaultModel: "gemini-3.5-flash-lite",
      isConfigured: () => true,
      async generate() {
        throw new GenerationError({
          message: "Gemini unavailable",
          code: "UNAVAILABLE",
          provider: "gemini",
          retryable: false,
        });
      },
      async *stream() {
        yield { delta: "", done: true };
        throw new GenerationError({
          message: "Gemini unavailable",
          code: "UNAVAILABLE",
          provider: "gemini",
          retryable: false,
        });
      },
    };
    const okGroq = {
      id: "groq" as const,
      defaultModel: "openai/gpt-oss-120b",
      isConfigured: () => true,
      async generate() {
        return {
          text: "Answered via Groq failover.",
          provider: "groq" as const,
          model: "openai/gpt-oss-120b",
          latencyMs: 5,
        };
      },
      async *stream() {
        yield { delta: "Answered via Groq failover.", done: true };
      },
    };

    const router = new GenerationRouter({
      providers: {
        gemini: failingGemini,
        groq: okGroq,
        "local-fallback": new LocalFallbackGenerationProvider(),
      },
    });
    assert.deepEqual(
      router.getOrderedProviders().map((p) => p.id),
      ["gemini", "groq", "local-fallback"],
    );

    const res = await router.generate({
      messages: [{ role: "user", content: "hi" }],
    });
    assert.equal(res.provider, "groq");
    assert.equal(res.failoverUsed, true);
  } finally {
    if (prev === undefined) delete process.env.ASSISTANT_PROVIDER_ORDER;
    else process.env.ASSISTANT_PROVIDER_ORDER = prev;
  }
});

test("Phase 8 Evaluation Fixtures: baseline (50+) and held-out sets are disjoint", () => {
  const baselinePath = path.join(
    process.cwd(),
    "assistant",
    "evaluation",
    "fixtures",
    "phase8-baseline-50.json",
  );
  const heldoutPath = path.join(
    process.cwd(),
    "assistant",
    "evaluation",
    "fixtures",
    "phase8-heldout.json",
  );
  const baseline = JSON.parse(fs.readFileSync(baselinePath, "utf8")) as {
    questions: Array<{ query: string }>;
  };
  const heldout = JSON.parse(fs.readFileSync(heldoutPath, "utf8")) as {
    questions: Array<{ query: string }>;
  };

  assert.ok(baseline.questions.length >= 50);
  assert.ok(heldout.questions.length >= 20);

  const baseSet = new Set(
    baseline.questions.map((q) => q.query.trim().toLowerCase()),
  );
  for (const q of heldout.questions) {
    assert.equal(
      baseSet.has(q.query.trim().toLowerCase()),
      false,
      `Duplicate query between baseline and heldout: ${q.query}`,
    );
  }
});
