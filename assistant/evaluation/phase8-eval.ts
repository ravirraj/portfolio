import fs from "node:fs";
import path from "node:path";
import { loadLocalEnv } from "../env.ts";
import type { ConversationMessage } from "../conversation/history.ts";
import { ConversationalOrchestrator } from "../conversation/orchestrator.ts";
import { GenerationRouter } from "../generation/router.ts";
import type { GenerationProviderId } from "../generation/types.ts";

interface EvalQuestion {
  id: string;
  category: string;
  query: string;
  history?: Array<{ role: "user" | "assistant"; content: string }>;
  expectedAnswerable: boolean | "partial";
  expectedDocIds: string[];
  requiredKeywords: string[];
  expectedScope?: string;
  expectedIntent?: string;
}

interface EvalFixture {
  version: string;
  questions: EvalQuestion[];
}

interface QuestionResult {
  id: string;
  category: string;
  query: string;
  expectedAnswerable: boolean | "partial";
  intent?: string;
  scope?: string;
  rewrittenQuery?: string;
  strategyUsed: string;
  topicRelevance?: string;
  answerSufficiency?: string;
  insufficientEvidence?: boolean;
  retrievedDocIds: string[];
  retrievedChunkIds: string[];
  totalContextTokens: number;
  expectedDocRecall: number;
  irrelevantChunksInContext: number;
  keywordCoverage: number;
  citationCount: number;
  rejectedCitationCount: number;
  status: string;
  provider: string;
  model: string;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  rubricScore: number;
  answer: string;
}

function scoreQuestion(
  q: EvalQuestion,
  res: Awaited<ReturnType<ConversationalOrchestrator["answer"]>>,
  retrievedDocIds: string[],
): {
  expectedDocRecall: number;
  irrelevantChunksInContext: number;
  keywordCoverage: number;
  rubricScore: number;
} {
  const retrievedDocSet = new Set(retrievedDocIds);
  const expectedHits = q.expectedDocIds.filter((id) => retrievedDocSet.has(id));
  const expectedDocRecall =
    q.expectedDocIds.length > 0
      ? expectedHits.length / q.expectedDocIds.length
      : 1;

  const irrelevantChunksInContext =
    q.expectedDocIds.length > 0
      ? retrievedDocIds.filter((id) => !q.expectedDocIds.includes(id)).length
      : 0;

  const lowerAns = res.answer.toLowerCase();
  const kwHits = q.requiredKeywords.filter((kw) =>
    lowerAns.includes(kw.toLowerCase()),
  );
  const keywordCoverage =
    q.requiredKeywords.length > 0
      ? kwHits.length / q.requiredKeywords.length
      : 1;

  // Rubric (100 pts):
  // - Factual correctness / abstention: 25
  // - Grounding & source relevance: 20
  // - Technical specificity (keywords): 20
  // - Directness & usefulness (status + no hallucinated citations): 15
  // - Natural writing quality (not bloated / no raw HTML): 10
  // - Conversational continuity (intent/scope/follow-up resolution): 10
  let factual = 0;
  let grounding = 0;
  let specificity = 0;
  let directness = 0;
  let writing = 10;
  let continuity = 10;

  if (q.expectedAnswerable === false) {
    const abstained =
      res.status === "insufficient" ||
      res.status === "out_of_scope" ||
      /couldn't find|not documented|only answer questions|no matching|not established|not available/i.test(
        res.answer,
      );
    // Do not award factual/specificity points if status is "answered" on an unanswerable query
    const strictAbstained = abstained && res.status !== "answered";
    factual = strictAbstained ? 25 : 0;
    grounding = res.rejectedCitationIds.length === 0 ? 20 : 5;
    specificity = strictAbstained ? 20 : 0;
    directness = strictAbstained ? 15 : 0;
  } else {
    // Require actual keyword grounding, not just doc retrieval
    const claimSupport = keywordCoverage * 0.75 + expectedDocRecall * 0.25;
    factual = Math.round(25 * claimSupport);
    const precisionPenalty = Math.min(10, irrelevantChunksInContext * 1.5);
    grounding = Math.max(
      0,
      Math.round(
        20 * expectedDocRecall -
          (res.rejectedCitationIds.length > 0 ? 5 : 0) -
          precisionPenalty * 0.3,
      ),
    );
    specificity = Math.round(20 * keywordCoverage);
    directness =
      keywordCoverage === 0
        ? 0
        : res.status === "answered" ||
            (q.expectedAnswerable === "partial" && res.status === "partial")
          ? 15
          : res.status === "partial"
            ? 10
            : 0;
  }

  if (/&#x20;|<[a-z]+>/i.test(res.answer)) writing -= 5;
  if (/\[[a-z0-9-]+::[a-z0-9-]+/i.test(res.answer)) writing -= 5;
  if (res.answer.trim().length < 20) writing -= 5;

  if (q.expectedIntent && res.debug?.intent !== q.expectedIntent) {
    continuity -= 5;
  }
  if (q.expectedScope && res.debug?.scope !== q.expectedScope) {
    continuity -= 5;
  }

  const rubricScore = Math.max(
    0,
    Math.min(100, factual + grounding + specificity + directness + writing + continuity),
  );

  return {
    expectedDocRecall: Number(expectedDocRecall.toFixed(3)),
    irrelevantChunksInContext,
    keywordCoverage: Number(keywordCoverage.toFixed(3)),
    rubricScore,
  };
}

async function main() {
  loadLocalEnv();
  const args = process.argv.slice(2);
  let fixtureName = "phase8-baseline-50.json";
  let outName = "phase8-baseline-results.json";
  let preferredProvider: GenerationProviderId = "local-fallback";

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--fixture" && args[i + 1]) fixtureName = args[++i];
    else if (args[i] === "--out" && args[i + 1]) outName = args[++i];
    else if (args[i] === "--provider" && args[i + 1]) {
      preferredProvider = args[++i] as GenerationProviderId;
    }
  }

  const fixturePath = path.join(
    process.cwd(),
    "assistant",
    "evaluation",
    "fixtures",
    fixtureName,
  );
  const fixture = JSON.parse(fs.readFileSync(fixturePath, "utf8")) as EvalFixture;

  const router = new GenerationRouter();
  const orchestrator = new ConversationalOrchestrator({ router });

  const results: QuestionResult[] = [];
  for (const q of fixture.questions) {
    const history: ConversationMessage[] = (q.history ?? []).map((h, i) => ({
      id: `${q.id}-h-${i}`,
      role: h.role,
      content: h.content,
      createdAt: "2026-12-13T00:00:00.000Z",
    }));

    const res = await orchestrator.answer({
      query: q.query,
      history,
      retrievalMode: "hybrid",
      strategy: "auto",
      preferredProvider,
    });

    const retrievedChunks = res.debug?.retrieval?.results ?? [];
    const retrievedDocIds = retrievedChunks.map((c) => c.parentDocumentId);
    const retrievedChunkIds = retrievedChunks.map((c) => c.chunkId);
    const metrics = scoreQuestion(q, res, retrievedDocIds);

    results.push({
      id: q.id,
      category: q.category,
      query: q.query,
      expectedAnswerable: q.expectedAnswerable,
      intent: res.debug?.intent,
      scope: res.debug?.scope,
      rewrittenQuery: res.debug?.rewrittenQuery,
      strategyUsed: res.retrievalStrategy,
      topicRelevance: res.debug?.retrieval?.topicRelevance,
      answerSufficiency: res.debug?.retrieval?.answerSufficiency,
      insufficientEvidence: res.debug?.retrieval?.insufficientEvidence,
      retrievedDocIds: Array.from(new Set(retrievedDocIds)),
      retrievedChunkIds,
      totalContextTokens: res.debug?.retrieval?.totalContextTokens ?? 0,
      ...metrics,
      citationCount: res.sources.length,
      rejectedCitationCount: res.rejectedCitationIds.length,
      status: res.status,
      provider: res.providerMetadata.provider,
      model: res.providerMetadata.model,
      latencyMs: res.providerMetadata.latencyMs,
      inputTokens: res.providerMetadata.usage?.inputTokens ?? 0,
      outputTokens: res.providerMetadata.usage?.outputTokens ?? 0,
      totalTokens: res.providerMetadata.usage?.totalTokens ?? 0,
      answer: res.answer,
    });
  }

  const answerable = results.filter((r) => r.expectedAnswerable !== false);
  const unanswerable = results.filter((r) => r.expectedAnswerable === false);
  const avg = (nums: number[]) =>
    Number((nums.reduce((s, n) => s + n, 0) / Math.max(1, nums.length)).toFixed(3));

  const summary = {
    fixture: fixture.version,
    provider: preferredProvider,
    totalQuestions: results.length,
    answerableCount: answerable.length,
    unanswerableCount: unanswerable.length,
    meanRubricScore: avg(results.map((r) => r.rubricScore)),
    meanExpectedDocRecall: avg(answerable.map((r) => r.expectedDocRecall)),
    meanIrrelevantChunks: avg(answerable.map((r) => r.irrelevantChunksInContext)),
    meanKeywordCoverage: avg(answerable.map((r) => r.keywordCoverage)),
    meanContextTokens: avg(answerable.map((r) => r.totalContextTokens)),
    unanswerableAbstainRate: avg(
      unanswerable.map((r) => (r.rubricScore >= 75 ? 1 : 0)),
    ),
    rejectedCitationsTotal: results.reduce((s, r) => s + r.rejectedCitationCount, 0),
    meanLatencyMs: avg(results.map((r) => r.latencyMs)),
    totalOutputTokens: results.reduce((s, r) => s + r.outputTokens, 0),
    byStrategy: Object.fromEntries(
      ["direct_lookup", "hybrid", "full_context", "none"].map((st) => [
        st,
        results.filter((r) => r.strategyUsed === st).length,
      ]),
    ),
  };

  const outPath = path.join(
    process.cwd(),
    "assistant",
    "evaluation",
    outName,
  );
  fs.writeFileSync(outPath, JSON.stringify({ summary, results }, null, 2));

  console.log(JSON.stringify(summary, null, 2));
  console.log("\nLowest-scoring questions:");
  for (const r of [...results].sort((a, b) => a.rubricScore - b.rubricScore).slice(0, 12)) {
    console.log(
      `  [${r.id}] score=${r.rubricScore} strat=${r.strategyUsed} recall=${r.expectedDocRecall} kw=${r.keywordCoverage} irrel=${r.irrelevantChunksInContext} tok=${r.totalContextTokens} status=${r.status} | ${r.query}`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
