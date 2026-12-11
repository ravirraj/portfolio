import { loadLocalEnv } from "../env.ts";
import { ConversationHistory } from "../conversation/history.ts";
import { ConversationalOrchestrator } from "../conversation/orchestrator.ts";
import { GeminiEmbeddingProvider } from "../embeddings/hosted-gemini.ts";
import { GeminiGenerationProvider } from "../generation/providers/gemini.ts";
import { GroqGenerationProvider } from "../generation/providers/groq.ts";
import { GenerationRouter } from "../generation/router.ts";
import { HybridRetriever } from "../retrieval/retrieve.ts";

async function main() {
  loadLocalEnv();
  const hasGemini = Boolean(
    process.env.GEMINI_API_KEY?.trim() || process.env.GOOGLE_API_KEY?.trim(),
  );
  const hasGroq = Boolean(process.env.GROQ_API_KEY?.trim());

  console.log("=== Phase 4.5 Live AI Integration Smoke Check ===");
  console.log(`GROQ_API_KEY configured: ${hasGroq}`);
  console.log(`GEMINI_API_KEY configured: ${hasGemini}`);

  if (!hasGemini && !hasGroq) {
    console.log(
      "\nBLOCKED: Neither GROQ_API_KEY nor GEMINI_API_KEY is set in the environment.",
    );
    console.log(
      "Set them in .env.local (see .env.example) and re-run: node assistant/evaluation/live-smoke.ts",
    );
    process.exitCode = 2;
    return;
  }

  let retriever: HybridRetriever | undefined;
  if (hasGemini) {
    console.log("\n--- 1. Live Hosted Embeddings (gemini-embedding-001) ---");
    const embedProvider = new GeminiEmbeddingProvider();
    const t0 = performance.now();
    const qVec = await embedProvider.embedQuery("Has Raviraj worked on auth?");
    console.log(
      `Query embedding: dims=${qVec.length}, latency=${Math.round(performance.now() - t0)}ms`,
    );

    retriever = new HybridRetriever({ provider: embedProvider });
    const ret = await retriever.retrieve("Has Raviraj worked on auth?", {
      mode: "hybrid",
    });
    console.log(
      `Hosted hybrid retrieval: strategy=${ret.strategyUsed}, degraded=${Boolean(ret.degraded)}, results=${ret.results.length}`,
    );
  }

  if (hasGroq) {
    console.log("\n--- 2. Live Groq Generation (openai/gpt-oss-120b) ---");
    const groq = new GroqGenerationProvider();
    const res = await groq.generate({
      messages: [{ role: "user", content: "Reply with 'Groq live OK'." }],
      maxTokens: 200,
    });
    console.log(
      `Groq completion: "${res.text.trim()}" (${res.latencyMs}ms, tokens=${res.usage?.totalTokens ?? "n/a"})`,
    );
  }

  if (hasGemini) {
    console.log("\n--- 3. Live Gemini Generation (gemini-3.5-flash-lite) ---");
    const gemini = new GeminiGenerationProvider();
    const res = await gemini.generate({
      messages: [{ role: "user", content: "Reply with 'Gemini live OK'." }],
      maxTokens: 20,
    });
    console.log(
      `Gemini completion: "${res.text.trim()}" (${res.latencyMs}ms, tokens=${res.usage?.totalTokens ?? "n/a"})`,
    );
  }

  console.log("\n--- 4. Live Multi-Turn Natural Conversation ---");
  const router = new GenerationRouter({
    priority: hasGroq ? ["groq", "gemini"] : ["gemini"],
  });
  const orchestrator = new ConversationalOrchestrator({ retriever, router });
  const history = new ConversationHistory();

  const turns = [
    "What kind of developer is he?",
    "Has he actually worked on real software?",
    "Tell me more about the authentication stuff.",
    "What was difficult about that?",
    "Can I see the code?",
  ];

  for (const q of turns) {
    const ans = await orchestrator.answer({
      query: q,
      history: history.getMessages(),
    });
    console.log(`\nVisitor: ${q}`);
    console.log(
      `Assistant (${ans.providerMetadata.provider}/${ans.providerMetadata.model}, ${ans.retrievalStrategy}, ${ans.providerMetadata.latencyMs}ms): ${ans.answer}`,
    );
    console.log(`Sources: ${ans.sources.map((s) => s.url).join(", ") || "none"}`);
    history.add("user", q);
    history.add(
      "assistant",
      ans.answer,
      ans.sources.map((s) => s.id),
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
