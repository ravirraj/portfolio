import assert from "node:assert/strict";
import test from "node:test";
import { tryFactualFastPath } from "../conversation/fast-path.ts";
import { classifyQueryScope } from "../conversation/intent.ts";
import {
  buildLanguageInstruction,
  detectResponseLanguage,
} from "../conversation/language.ts";
import { ConversationalOrchestrator } from "../conversation/orchestrator.ts";
import { buildAssistantMessages } from "../generation/prompt.ts";
import { LocalFallbackGenerationProvider } from "../generation/providers/local-fallback.ts";
import { GenerationRouter } from "../generation/router.ts";
import { HybridRetriever } from "../retrieval/retrieve.ts";
import {
  decodeHtmlEntities,
  deduplicateSources,
  formatSourceLabel,
  replaceChunkIdsForDisplay,
} from "../../src/lib/assistant/markdown.ts";
import type { ValidatedSource } from "../../src/lib/assistant/types.ts";

const DEVANAGARI_RE = /[\u0900-\u097F]/;

test("Phase 6 Refinement: language detection handles EN, Roman Hinglish, switching, and follow-up persistence", () => {
  assert.equal(detectResponseLanguage("What projects has Raviraj built?"), "en");
  assert.equal(
    detectResponseLanguage("Tell me about EchoID and the tech stack"),
    "en",
  );
  assert.equal(
    detectResponseLanguage("Raviraj ne kaunse personal projects banaye hain?"),
    "hinglish",
  );
  assert.equal(
    detectResponseLanguage("EchoID kaise kaam karta hai batao"),
    "hinglish",
  );
  // Explicit switches override prior history
  assert.equal(
    detectResponseLanguage("Switch to English please", [
      { role: "user", content: "Raviraj ne kya banaya hai?" },
    ]),
    "en",
  );
  assert.equal(
    detectResponseLanguage("Explain EchoID in Hinglish", [
      { role: "user", content: "What projects has Raviraj built?" },
    ]),
    "hinglish",
  );
  // Ambiguous short follow-up inherits prior user language
  assert.equal(
    detectResponseLanguage("aur details?", [
      { role: "user", content: "Raviraj ke projects batao" },
      { role: "assistant", content: "EchoID aur InkRush..." },
    ]),
    "hinglish",
  );
  assert.equal(
    detectResponseLanguage("more details?", [
      { role: "user", content: "Tell me about his projects" },
      { role: "assistant", content: "EchoID and InkRush..." },
    ]),
    "en",
  );
  // Language instructions explicitly forbid Devanagari for Hinglish
  const hinglishDir = buildLanguageInstruction("hinglish");
  assert.ok(hinglishDir.includes("Roman-script Hinglish"));
  assert.ok(hinglishDir.toLowerCase().includes("never use devanagari"));
});

test("Phase 6 Refinement: Hinglish fast-path and fallback respond in Roman Hinglish with no Devanagari", async () => {
  const retriever = new HybridRetriever();

  const fastPr = tryFactualFastPath(
    "PR #745 kya tha batao",
    retriever.chunks,
    false,
    "hinglish",
  );
  assert.ok(fastPr);
  assert.ok(fastPr.answer.includes("PR #745"));
  assert.ok(fastPr.answer.includes("Raviraj ne"));
  assert.equal(DEVANAGARI_RE.test(fastPr.answer), false);

  const orch = new ConversationalOrchestrator({
    retriever,
    router: new GenerationRouter({
      priority: ["local-fallback"],
      providers: { "local-fallback": new LocalFallbackGenerationProvider() },
    }),
  });

  const greeting = await orch.answer({ query: "namaste" });
  assert.equal(DEVANAGARI_RE.test(greeting.answer), false);

  const fallback = await orch.answer({
    query: "Raviraj ke projects kya hain batao",
  });
  assert.equal(fallback.debug?.language, "hinglish");
  assert.equal(DEVANAGARI_RE.test(fallback.answer), false);
});

test("Phase 6 Refinement: query scope strictly separates personal projects, open source, portfolio meta, and combined experience", async () => {
  const projScope = classifyQueryScope("What personal projects has Raviraj built?");
  assert.equal(projScope.name, "personal_projects");
  assert.deepEqual(projScope.categories, ["project"]);

  const ossScope = classifyQueryScope("Tell me about his open-source PRs");
  assert.equal(ossScope.name, "open_source");
  assert.deepEqual(ossScope.categories, ["contribution"]);

  const metaScope = classifyQueryScope("How does the Thorfinn mascot work?");
  assert.equal(metaScope.name, "portfolio_meta");
  assert.deepEqual(metaScope.categories, ["portfolio", "decision"]);

  const combinedScope = classifyQueryScope(
    "Give me an overview of his overall engineering experience",
  );
  assert.equal(combinedScope.name, "experience_combined");
  assert.ok(combinedScope.categories?.includes("project"));
  assert.ok(combinedScope.categories?.includes("contribution"));

  // Verify full_context fallback NEVER leaks excluded categories!
  const retriever = new HybridRetriever();
  const projectRes = await retriever.retrieve(
    "overview of all personal projects he has built",
    { mode: "hybrid", strategy: "auto", filters: { categories: ["project"] } },
  );
  assert.ok(projectRes.results.length > 0);
  for (const r of projectRes.results) {
    assert.equal(
      r.category,
      "project",
      `Leaked non-project chunk ${r.chunkId} (${r.category})`,
    );
    assert.equal(
      r.parentDocumentId.startsWith("contribution-"),
      false,
      "Leaked OSS contribution into personal projects",
    );
    assert.notEqual(
      r.parentDocumentId,
      "portfolio-engineering-decisions",
      "Leaked portfolio architecture into personal projects",
    );
  }

  // Verify portfolio meta is still retrievable when explicitly asked
  const metaRes = await retriever.retrieve("Thorfinn mascot sprite sheet", {
    mode: "hybrid",
    filters: { categories: ["portfolio", "decision"] },
  });
  assert.ok(
    metaRes.results.some((r) => r.parentDocumentId === "portfolio-engineering-decisions"),
  );
});

test("Phase 6 Refinement: project sources use exact GitHub repo URLs and EchoID clarifies hash-lookup benchmark", () => {
  const retriever = new HybridRetriever();
  const echoidChunks = retriever.chunks.filter(
    (c) => c.metadata.projectOrRepo === "EchoID",
  );
  const inkrushChunks = retriever.chunks.filter(
    (c) => c.metadata.projectOrRepo === "InkRush",
  );
  const shatChunks = retriever.chunks.filter(
    (c) => c.metadata.projectOrRepo === "Terminal Chat",
  );

  assert.ok(echoidChunks.length > 0);
  assert.ok(inkrushChunks.length > 0);
  assert.ok(shatChunks.length > 0);

  for (const c of echoidChunks) {
    assert.equal(c.sourceReference, "https://github.com/ravirraj/echoId");
  }
  for (const c of inkrushChunks) {
    assert.equal(c.sourceReference, "https://github.com/ravirraj/inkRush");
  }
  for (const c of shatChunks) {
    assert.equal(c.sourceReference, "https://github.com/ravirraj/shat");
  }

  const combinedEchoText = echoidChunks.map((c) => c.content).join(" ");
  assert.ok(combinedEchoText.includes("0.12 ms"));
  assert.ok(/in-memory|hash lookup|matching/i.test(combinedEchoText));
  assert.ok(/not full ffmpeg|end-to-end/i.test(combinedEchoText));
});

test("Phase 6 Refinement: citation deduplication, stable numbering, labels, and HTML entity decoding", () => {
  const rawSources: ValidatedSource[] = [
    {
      id: "project-echoid::problem::0",
      title: "Problem",
      url: "https://github.com/ravirraj/echoId",
      category: "project",
      projectOrRepo: "EchoID",
    },
    {
      id: "project-echoid-readme::fingerprinting-pipeline::0",
      title: "Fingerprinting Pipeline",
      url: "https://github.com/ravirraj/echoId/",
      category: "project",
      projectOrRepo: "EchoID",
    },
    {
      id: "project-inkrush::problem::0",
      title: "Problem",
      url: "https://github.com/ravirraj/inkRush",
      category: "project",
      projectOrRepo: "InkRush",
    },
    {
      id: "contribution-answerloops::pr-745-github-authentication::0",
      title: "PR #745: GitHub authentication",
      url: "https://github.com/answerLoops/answerLoops/pull/745",
      category: "contribution",
      projectOrRepo: "answerLoops",
    },
  ];

  const { items, numberByChunkId } = deduplicateSources(rawSources);
  assert.equal(items.length, 3);
  assert.equal(items[0].citationNumber, 1);
  assert.equal(items[0].label, "EchoID — GitHub");
  assert.equal(items[0].chunkCount, 2);
  assert.equal(items[1].citationNumber, 2);
  assert.equal(items[1].label, "InkRush — GitHub");
  assert.equal(items[2].citationNumber, 3);
  assert.equal(items[2].label, "answerLoops — PR #745");

  assert.equal(numberByChunkId.get("project-echoid::problem::0"), 1);
  assert.equal(
    numberByChunkId.get("project-echoid-readme::fingerprinting-pipeline::0"),
    1,
  );
  assert.equal(numberByChunkId.get("project-inkrush::problem::0"), 2);
  assert.equal(
    numberByChunkId.get(
      "contribution-answerloops::pr-745-github-authentication::0",
    ),
    3,
  );

  // Adjacent duplicate citation markers collapse cleanly
  const rendered = replaceChunkIdsForDisplay(
    "EchoID&#x20;is fast [project-echoid::problem::0] [project-echoid-readme::fingerprinting-pipeline::0]. InkRush uses Go [project-inkrush::problem::0]. [partial-id::streaming",
    rawSources,
  );
  assert.equal(rendered.includes("&#x20;"), false);
  assert.equal(rendered.includes("[1] [1]"), false);
  assert.equal(rendered.includes("partial-id::streaming"), false);
  assert.ok(rendered.includes("EchoID is fast [1]."));
  assert.ok(rendered.includes("InkRush uses Go [2]."));

  // HTML entities decoded cleanly
  assert.equal(
    decodeHtmlEntities("A&#x20;&amp;&#32;B &lt;C&gt; &quot;D&quot;"),
    'A & B <C> "D"',
  );

  // Non-breaking hyphens and comma-separated IDs inside brackets resolve cleanly
  const normalizedMulti = replaceChunkIdsForDisplay(
    "EchoID [project\u2011echoid::problem::0, project\u2011inkrush::problem::0].",
    rawSources,
  );
  assert.equal(normalizedMulti, "EchoID [1] [2].");

  assert.equal(formatSourceLabel(rawSources[3]), "answerLoops — PR #745");
});

test("Phase 6 Refinement: system prompt enforces third-person voice, no default tables, and Roman Hinglish", () => {
  const msgs = buildAssistantMessages({
    originalQuery: "Raviraj ke projects batao",
    rewrittenQuery: "personal projects built by Raviraj",
    language: "hinglish",
    scopeNote: "Focus strictly on featured personal projects.",
  });

  const sys = msgs[0].content;
  assert.ok(sys.includes("third person"));
  assert.ok(sys.includes("NEVER use Markdown tables"));
  assert.ok(sys.includes("Roman-script Hinglish"));
  assert.ok(sys.toLowerCase().includes("never use devanagari"));
  assert.ok(sys.includes("Focus strictly on featured personal projects."));
});
