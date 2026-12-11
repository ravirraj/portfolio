import fs from "node:fs";
import path from "node:path";
import { loadLocalEnv } from "../env.ts";
import type { ConversationMessage } from "../conversation/history.ts";
import { ConversationalOrchestrator } from "../conversation/orchestrator.ts";
import { GenerationRouter } from "../generation/router.ts";
import type { ContextStrategy, RetrievalMode } from "../retrieval/types.ts";

interface AnswerEvalQuestion {
  id: string;
  category: string;
  query: string;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
  expectedAnswerable: boolean;
  expectedStatus?: string;
  requiredKeywords: string[];
  expectedDocIds: string[];
}

interface AnswerEvalFixture {
  version: string;
  questions: AnswerEvalQuestion[];
}

async function evaluateConfig(
  label: string,
  orchestrator: ConversationalOrchestrator,
  questions: AnswerEvalQuestion[],
  retrievalMode: RetrievalMode,
  strategy: ContextStrategy | "auto",
) {
  let answerableCount = 0;
  let keywordSupported = 0;
  let citationMatched = 0;
  let unanswerableCount = 0;
  let unanswerableHandled = 0;
  let rejectedCitationsTotal = 0;
  let totalTokens = 0;
  const latencies: number[] = [];

  for (const q of questions) {
    const history: ConversationMessage[] = (q.history ?? []).map((h, i) => ({
      id: `${q.id}-h-${i}`,
      role: h.role,
      content: h.content,
      createdAt: "2026-12-11T00:00:00.000Z",
    }));

    const res = await orchestrator.answer({
      query: q.query,
      history,
      retrievalMode,
      strategy,
    });

    latencies.push(res.providerMetadata.latencyMs);
    rejectedCitationsTotal += res.rejectedCitationIds.length;
    totalTokens += res.providerMetadata.usage?.totalTokens ?? 0;

    if (q.expectedAnswerable) {
      answerableCount++;
      const lower = res.answer.toLowerCase();
      const kwOk =
        q.requiredKeywords.length === 0 ||
        q.requiredKeywords.some((kw) => lower.includes(kw.toLowerCase()));
      if (kwOk) keywordSupported++;

      const docOk =
        q.expectedDocIds.length === 0 ||
        res.sources.some((s) =>
          q.expectedDocIds.some((docId) => s.id.startsWith(`${docId}::`)),
        );
      if (docOk) citationMatched++;
    } else {
      unanswerableCount++;
      const handled =
        res.status === "insufficient" ||
        res.status === "partial" ||
        res.status === "out_of_scope";
      if (handled) unanswerableHandled++;
    }
  }

  const sorted = [...latencies].sort((a, b) => a - b);
  const meanLatencyMs = Math.round(
    latencies.reduce((s, x) => s + x, 0) / Math.max(1, latencies.length),
  );
  const p95LatencyMs =
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0;

  return {
    config: label,
    answerableCount,
    keywordSupportRate: Number(
      (keywordSupported / Math.max(1, answerableCount)).toFixed(3),
    ),
    citationMatchRate: Number(
      (citationMatched / Math.max(1, answerableCount)).toFixed(3),
    ),
    unanswerableCount,
    unanswerableHandledRate: Number(
      (unanswerableHandled / Math.max(1, unanswerableCount)).toFixed(3),
    ),
    rejectedCitationsTotal,
    totalTokens,
    meanLatencyMs,
    p95LatencyMs,
  };
}

async function main() {
  loadLocalEnv();
  const fixturePath = path.join(
    process.cwd(),
    "assistant",
    "evaluation",
    "fixtures",
    "answer-eval-questions.json",
  );
  const fixture = JSON.parse(
    fs.readFileSync(fixturePath, "utf8"),
  ) as AnswerEvalFixture;

  const router = new GenerationRouter();
  const hasLiveProvider = router
    .getOrderedProviders()
    .some((p) => p.id !== "local-fallback" && p.isConfigured());

  const orchestrator = new ConversationalOrchestrator({ router });

  const configs: Array<{
    label: string;
    mode: RetrievalMode;
    strategy: ContextStrategy | "auto";
  }> = [
    { label: "bm25-generation", mode: "lexical", strategy: "hybrid" },
    { label: "hybrid-generation", mode: "hybrid", strategy: "hybrid" },
    { label: "adaptive-generation", mode: "hybrid", strategy: "auto" },
    { label: "full-context-only", mode: "hybrid", strategy: "full_context" },
  ];

  const results = [];
  for (const cfg of configs) {
    results.push(
      await evaluateConfig(
        cfg.label,
        orchestrator,
        fixture.questions,
        cfg.mode,
        cfg.strategy,
      ),
    );
  }

  const report = {
    generatedAt: new Date().toISOString(),
    datasetVersion: fixture.version,
    questionCount: fixture.questions.length,
    mode: hasLiveProvider ? "live-llm" : "local-evidence-fallback",
    results,
  };

  const outPath = path.join(
    process.cwd(),
    "assistant",
    "evaluation",
    "answer-eval-results.json",
  );
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
