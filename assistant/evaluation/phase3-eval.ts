import fs from "node:fs";
import path from "node:path";
import { HybridRetriever } from "../retrieval/retrieve.ts";
import type { RetrievalQueryOptions } from "../retrieval/types.ts";

interface EvalItem {
  id: string;
  category: string;
  questionType?: "answerable" | "ambiguous" | "unanswerable";
  multiDoc?: boolean;
  question: string;
  expectedDocumentIds: string[];
  expectedChunkIds: string[];
}

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.ceil((p / 100) * sorted.length) - 1,
  );
  return sorted[Math.max(0, idx)];
}

function computeNdcgAt5(
  retrievedIds: string[],
  relevantIds: Set<string>,
): number {
  if (relevantIds.size === 0) return 0;
  let dcg = 0;
  for (let i = 0; i < Math.min(5, retrievedIds.length); i++) {
    if (relevantIds.has(retrievedIds[i])) {
      dcg += 1 / Math.log2(i + 2);
    }
  }
  let idcg = 0;
  const idealCount = Math.min(5, relevantIds.size);
  for (let i = 0; i < idealCount; i++) {
    idcg += 1 / Math.log2(i + 2);
  }
  return idcg === 0 ? 0 : dcg / idcg;
}

async function evaluateDataset(
  retriever: HybridRetriever,
  items: EvalItem[],
  options: RetrievalQueryOptions,
) {
  let answerable = 0;
  let multiDocTotal = 0;
  let unanswerable = 0;

  let r1 = 0;
  let r3 = 0;
  let r5 = 0;
  let candR5 = 0;
  let allRequiredHits = 0;
  let mrr = 0;
  let ndcg5 = 0;
  let srcCov = 0;
  let multiDocHits = 0;
  let ctxRecall = 0;
  const strategyCounts: Record<string, number> = {};

  let unansRejected = 0;
  let falseAccept = 0;
  let falseReject = 0;

  const byCategory: Record<
    string,
    { n: number; r5Hits: number; mrrSum: number }
  > = {};
  const failures: { id: string; category: string; question: string; got: string[] }[] = [];

  for (const q of items) {
    const res = await retriever.retrieve(q.question, { ...options, topK: 5 });
    const isUnanswerable =
      q.questionType === "unanswerable" || q.expectedChunkIds.length === 0;

    if (isUnanswerable) {
      unanswerable++;
      if (res.insufficientEvidence) {
        unansRejected++;
      } else {
        falseAccept++;
      }
      continue;
    }

    answerable++;
    if (res.insufficientEvidence) {
      falseReject++;
    }

    const expC = new Set(q.expectedChunkIds);
    const expD = new Set(q.expectedDocumentIds);
    const ids = res.results.map((r) => r.chunkId);
    const candIds = res.candidateChunkIds.slice(0, 5);
    const docs = new Set(res.results.map((r) => r.parentDocumentId));

    strategyCounts[res.strategyUsed] =
      (strategyCounts[res.strategyUsed] ?? 0) + 1;

    const hit1 = ids.slice(0, 1).some((id) => expC.has(id));
    const hit3 = ids.slice(0, 3).some((id) => expC.has(id));
    const hit5 = ids.some((id) => expC.has(id));
    const hitCand5 = candIds.some((id) => expC.has(id));
    const hitDoc = Array.from(expD).some((d) => docs.has(d));
    const hitAllDocs = Array.from(expD).every((d) => docs.has(d));

    if (hit1) r1++;
    if (hit3) r3++;
    if (hit5) r5++;
    if (hitCand5) candR5++;
    if (hitDoc) srcCov++;
    if (hitAllDocs) allRequiredHits++;

    if (q.multiDoc) {
      multiDocTotal++;
      const matchedDocs = Array.from(expD).filter((d) => docs.has(d)).length;
      if (matchedDocs >= Math.min(2, expD.size)) multiDocHits++;
    }

    if (q.expectedChunkIds.some((id) => res.contextText.includes(id))) {
      ctxRecall++;
    }

    const firstIdx = ids.findIndex((id) => expC.has(id));
    const qMrr = firstIdx !== -1 ? 1 / (firstIdx + 1) : 0;
    mrr += qMrr;
    ndcg5 += computeNdcgAt5(ids, expC);

    const cat = (byCategory[q.category] ??= { n: 0, r5Hits: 0, mrrSum: 0 });
    cat.n++;
    if (hit5) cat.r5Hits++;
    cat.mrrSum += qMrr;

    if (!hit5) {
      failures.push({
        id: q.id,
        category: q.category,
        question: q.question,
        got: ids,
      });
    }
  }

  const categorySummary: Record<
    string,
    { count: number; recallAt5: number; mrr: number }
  > = {};
  for (const [k, v] of Object.entries(byCategory)) {
    categorySummary[k] = {
      count: v.n,
      recallAt5: +(v.r5Hits / v.n).toFixed(3),
      mrr: +(v.mrrSum / v.n).toFixed(3),
    };
  }

  return {
    counts: {
      total: items.length,
      answerable,
      multiDoc: multiDocTotal,
      unanswerable,
    },
    metrics: {
      candidateRecallAt5: +(candR5 / answerable).toFixed(3),
      recallAt1: +(r1 / answerable).toFixed(3),
      recallAt3: +(r3 / answerable).toFixed(3),
      recallAt5: +(r5 / answerable).toFixed(3),
      allExpectedDocsRecall: +(allRequiredHits / answerable).toFixed(3),
      mrr: +(mrr / answerable).toFixed(3),
      ndcgAt5: +(ndcg5 / answerable).toFixed(3),
      sourceCoverage: +(srcCov / answerable).toFixed(3),
      multiDocCoverage:
        multiDocTotal > 0 ? +(multiDocHits / multiDocTotal).toFixed(3) : 1,
      finalContextRecall: +(ctxRecall / answerable).toFixed(3),
      unanswerableRejectionRate:
        unanswerable > 0 ? +(unansRejected / unanswerable).toFixed(3) : 1,
      falseAcceptanceRate:
        unanswerable > 0 ? +(falseAccept / unanswerable).toFixed(3) : 0,
      falseRejectionRate: +(falseReject / answerable).toFixed(3),
    },
    strategyCounts,
    byCategory: categorySummary,
    failures,
  };
}

async function main() {
  const devItems = JSON.parse(
    fs.readFileSync(
      path.join(
        process.cwd(),
        "assistant",
        "evaluation",
        "fixtures",
        "eval-questions.json",
      ),
      "utf8",
    ),
  ) as EvalItem[];

  const finalItems = JSON.parse(
    fs.readFileSync(
      path.join(
        process.cwd(),
        "assistant",
        "evaluation",
        "fixtures",
        "final-eval-questions.json",
      ),
      "utf8",
    ),
  ) as EvalItem[];

  // 1. Cold & Warm latency benchmark (fresh retriever instance for cold)
  const coldRetriever = new HybridRetriever();
  const coldStart = await coldRetriever.retrieve(
    "Has Raviraj built concurrent systems?",
    { mode: "hybrid", topK: 5 },
  );

  const warmTotals: number[] = [];
  const warmEmbeds: number[] = [];
  const warmLex: number[] = [];
  const warmSim: number[] = [];
  for (let i = 0; i < 15; i++) {
    const q = devItems[i % 15].question;
    const r = await coldRetriever.retrieve(q, { mode: "hybrid", topK: 5 });
    warmTotals.push(r.timings.totalMs);
    warmEmbeds.push(r.timings.queryEmbeddingMs);
    warmLex.push(r.timings.lexicalMs);
    warmSim.push(r.timings.similarityMs);
  }

  const mem = process.memoryUsage();
  const benchmark = {
    cold: coldStart.timings,
    warmP50Ms: {
      total: percentile(warmTotals, 50),
      embed: percentile(warmEmbeds, 50),
      lexical: percentile(warmLex, 50),
      similarity: percentile(warmSim, 50),
    },
    warmP95Ms: {
      total: percentile(warmTotals, 95),
      embed: percentile(warmEmbeds, 95),
      lexical: percentile(warmLex, 95),
      similarity: percentile(warmSim, 95),
    },
    memoryMB: {
      rss: +(mem.rss / 1024 / 1024).toFixed(1),
      heapUsed: +(mem.heapUsed / 1024 / 1024).toFixed(1),
    },
  };

  // 2. Dev-only configuration comparison
  const devConfigs: Record<string, RetrievalQueryOptions> = {
    lexical: { mode: "lexical" },
    semantic: { mode: "semantic" },
    equalRrfK60: {
      mode: "hybrid",
      adaptive: false,
      rrfK: 60,
      lexicalWeight: 1,
      semanticWeight: 1,
    },
    weightedRrfK40: {
      mode: "hybrid",
      adaptive: false,
      rrfK: 40,
      lexicalWeight: 1.2,
      semanticWeight: 1.0,
    },
    adaptiveHybrid: { mode: "hybrid", adaptive: true },
  };

  const devResults: Record<string, unknown> = {};
  for (const [name, cfg] of Object.entries(devConfigs)) {
    devResults[name] = (
      await evaluateDataset(coldRetriever, devItems, cfg)
    ).metrics;
  }

  // 3. Frozen Final Evaluation (run once on locked configuration)
  const finalResults = {
    lexical: await evaluateDataset(coldRetriever, finalItems, {
      mode: "lexical",
    }),
    semantic: await evaluateDataset(coldRetriever, finalItems, {
      mode: "semantic",
    }),
    adaptiveHybrid: await evaluateDataset(coldRetriever, finalItems, {
      mode: "hybrid",
      adaptive: true,
    }),
  };

  const report = {
    generatedAt: new Date().toISOString(),
    benchmark,
    devComparison: devResults,
    finalEvaluation: finalResults,
  };

  fs.writeFileSync(
    path.join(
      process.cwd(),
      "assistant",
      "evaluation",
      "phase3-results.json",
    ),
    JSON.stringify(report, null, 2) + "\n",
    "utf8",
  );

  console.log("=== Benchmark ===");
  console.log(JSON.stringify(benchmark, null, 2));
  console.log("\n=== Dev Comparison (40q) ===");
  console.log(JSON.stringify(devResults, null, 2));
  console.log("\n=== Frozen Final Evaluation (65q) ===");
  for (const [k, v] of Object.entries(finalResults)) {
    console.log(`\n--- ${k} ---`);
    console.log("Metrics:", v.metrics);
    console.log("Failures:", v.failures.length, v.failures.slice(0, 4));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
