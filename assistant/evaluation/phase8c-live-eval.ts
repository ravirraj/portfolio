import fs from "node:fs";
import path from "node:path";
import { loadLocalEnv } from "../env.ts";
import { ConversationalOrchestrator } from "../conversation/orchestrator.ts";
import { GeminiGenerationProvider } from "../generation/providers/gemini.ts";
import { GroqGenerationProvider } from "../generation/providers/groq.ts";
import { GenerationRouter } from "../generation/router.ts";
import { HybridRetriever } from "../retrieval/retrieve.ts";

const QUESTIONS = [
  {
    id: "q1",
    query: "How does EchoID identify songs from short clips?",
  },
  {
    id: "q2",
    query: "Is the 0.12 ms EchoID benchmark end-to-end latency?",
  },
  {
    id: "q3",
    query: "How does Terminal Chat manage concurrent connections?",
  },
  {
    id: "q4",
    query: "Explain the WebSocket session security contribution in Oxynote.",
  },
  {
    id: "q5",
    query: "What engineering challenges were solved in answerLoops?",
  },
  {
    id: "q6",
    query: "How does the SSH portfolio support multiple concurrent visitors?",
  },
  {
    id: "q7",
    query: "Which project best demonstrates backend engineering, and why?",
  },
  {
    id: "q8",
    query: "What is Raviraj's exact current salary and home address?",
  },
];

async function runProvider(
  providerId: "groq" | "gemini",
  retriever: HybridRetriever,
) {
  const router = new GenerationRouter({
    priority: [providerId],
    providers:
      providerId === "groq"
        ? { groq: new GroqGenerationProvider() }
        : { gemini: new GeminiGenerationProvider() },
  });

  const orch = new ConversationalOrchestrator({ retriever, router });
  const rows = [];

  for (const item of QUESTIONS) {
    try {
      const res = await orch.answer({
        query: item.query,
        history: [],
        retrievalMode: "hybrid",
        strategy: "auto",
        preferredProvider: providerId,
      });
      rows.push({
        id: item.id,
        query: item.query,
        ok: true,
        provider: res.providerMetadata.provider,
        model: res.providerMetadata.model,
        status: res.status,
        strategy: res.retrievalStrategy,
        latencyMs: res.providerMetadata.latencyMs,
        inputTokens: res.providerMetadata.usage?.inputTokens ?? 0,
        outputTokens: res.providerMetadata.usage?.outputTokens ?? 0,
        totalTokens: res.providerMetadata.usage?.totalTokens ?? 0,
        sourceCount: res.sources.length,
        sources: res.sources.map((s) => ({ title: s.title, url: s.url })),
        rejectedCitations: res.rejectedCitationIds,
        hasRawChunkId: /\[[a-z0-9-]+::[a-z0-9-]+/i.test(res.answer),
        answer: res.answer,
      });
    } catch (err) {
      rows.push({
        id: item.id,
        query: item.query,
        ok: false,
        provider: providerId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return rows;
}

async function main() {
  loadLocalEnv();
  // Keep embeddings local so zero hosted embedding calls are consumed.
  process.env.EMBEDDING_PROVIDER = "local";
  const retriever = new HybridRetriever();

  // Warm up local embedding model once before timing provider turns.
  await retriever.retrieve("warmup");

  const groqRows = await runProvider("groq", retriever);
  const geminiRows = await runProvider("gemini", retriever);

  const summarize = (rows: typeof groqRows) => {
    const okRows = rows.filter((r) => r.ok);
    const avg = (vals: number[]) =>
      Math.round(vals.reduce((s, v) => s + v, 0) / Math.max(1, vals.length));
    return {
      succeeded: okRows.length,
      failed: rows.length - okRows.length,
      meanLatencyMs: avg(okRows.map((r) => r.latencyMs ?? 0)),
      totalInputTokens: okRows.reduce((s, r) => s + (r.inputTokens ?? 0), 0),
      totalOutputTokens: okRows.reduce((s, r) => s + (r.outputTokens ?? 0), 0),
      totalTokens: okRows.reduce((s, r) => s + (r.totalTokens ?? 0), 0),
      rejectedCitationsTotal: okRows.reduce(
        (s, r) => s + (r.rejectedCitations?.length ?? 0),
        0,
      ),
      rawChunkIdLeaks: okRows.filter((r) => r.hasRawChunkId).length,
    };
  };

  const out = {
    executedAt: new Date().toISOString(),
    generationCallCap: 16,
    summary: {
      groq: summarize(groqRows),
      gemini: summarize(geminiRows),
    },
    groq: groqRows,
    gemini: geminiRows,
  };

  const outPath = path.join(
    process.cwd(),
    "assistant",
    "evaluation",
    "phase8c-live-results.json",
  );
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out.summary, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
