import fs from "node:fs";
import path from "node:path";
import { HybridRetriever } from "../retrieval/retrieve.ts";
import type { RetrievalMode } from "../retrieval/types.ts";

interface EvalQuestion {
  id: string;
  category: string;
  question: string;
  expectedDocumentIds: string[];
  expectedChunkIds: string[];
}

function evaluateSplit(
  name: string,
  questions: EvalQuestion[],
  results: Awaited<ReturnType<HybridRetriever["retrieve"]>>[],
) {
  let answerableCount = 0;
  let recall3Hits = 0;
  let recall5Hits = 0;
  let mrrSum = 0;
  let sourceCovHits = 0;

  const failures: { id: string; question: string; got: string[] }[] = [];

  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    const res = results[i];
    if (q.expectedChunkIds.length === 0) continue;

    answerableCount++;
    const expectedChunks = new Set(q.expectedChunkIds);
    const expectedDocs = new Set(q.expectedDocumentIds);

    const top3 = res.results.slice(0, 3);
    const top5 = res.results.slice(0, 5);

    if (top3.some((r) => expectedChunks.has(r.chunkId))) recall3Hits++;
    if (top5.some((r) => expectedChunks.has(r.chunkId))) {
      recall5Hits++;
    } else {
      failures.push({
        id: q.id,
        question: q.question,
        got: top5.map((r) => r.chunkId),
      });
    }

    if (top5.some((r) => expectedDocs.has(r.parentDocumentId))) {
      sourceCovHits++;
    }

    const firstHitIdx = top5.findIndex((r) => expectedChunks.has(r.chunkId));
    if (firstHitIdx !== -1) {
      mrrSum += 1 / (firstHitIdx + 1);
    }
  }

  return {
    split: name,
    answerableCount,
    recallAt3: Number((recall3Hits / answerableCount).toFixed(3)),
    recallAt5: Number((recall5Hits / answerableCount).toFixed(3)),
    mrr: Number((mrrSum / answerableCount).toFixed(3)),
    sourceCoverage: Number((sourceCovHits / answerableCount).toFixed(3)),
    failures,
  };
}

async function run() {
  const fixturePath = path.join(
    process.cwd(),
    "assistant",
    "evaluation",
    "fixtures",
    "eval-questions.json",
  );
  const all = JSON.parse(fs.readFileSync(fixturePath, "utf8")) as EvalQuestion[];
  const devSplit = all.filter((_, idx) => idx % 2 === 0);
  const heldOutSplit = all.filter((_, idx) => idx % 2 === 1);

  const retriever = new HybridRetriever();

  // Measure cold vs warm on first query
  const coldRes = await retriever.retrieve(devSplit[0].question, {
    mode: "hybrid",
    topK: 5,
  });
  const warmRes = await retriever.retrieve(devSplit[0].question, {
    mode: "hybrid",
    topK: 5,
  });

  console.log("=== Cold vs Warm Latency (ms) ===");
  console.log("Cold:", coldRes.timings);
  console.log("Warm:", warmRes.timings);

  for (const mode of ["lexical", "semantic", "hybrid"] as RetrievalMode[]) {
    const devResults = [];
    for (const q of devSplit) {
      devResults.push(await retriever.retrieve(q.question, { mode, topK: 5 }));
    }
    const heldResults = [];
    for (const q of heldOutSplit) {
      heldResults.push(await retriever.retrieve(q.question, { mode, topK: 5 }));
    }

    const devMetrics = evaluateSplit(`dev (${mode})`, devSplit, devResults);
    const heldMetrics = evaluateSplit(
      `held-out (${mode})`,
      heldOutSplit,
      heldResults,
    );

    console.log(`\n=== ${mode.toUpperCase()} ===`);
    console.log(
      `Dev:      Recall@3=${devMetrics.recallAt3} Recall@5=${devMetrics.recallAt5} MRR=${devMetrics.mrr} SourceCov=${devMetrics.sourceCoverage}`,
    );
    console.log(
      `Held-out: Recall@3=${heldMetrics.recallAt3} Recall@5=${heldMetrics.recallAt5} MRR=${heldMetrics.mrr} SourceCov=${heldMetrics.sourceCoverage}`,
    );
    if (heldMetrics.failures.length > 0) {
      console.log("Held-out misses:", heldMetrics.failures.slice(0, 3));
    }
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
