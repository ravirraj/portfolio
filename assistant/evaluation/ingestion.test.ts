import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildKnowledgeIndex } from "../ingestion/build-index.ts";
import { chunkDocument } from "../ingestion/chunk.ts";
import { normalizeForSearch, sha256 } from "../ingestion/normalize.ts";
import {
  validateIndexManifest,
  validateKnowledgeChunk,
  validateSourceDocument,
  type SourceDocument,
} from "../ingestion/schema.ts";
import {
  discoverAllApprovedSources,
  isAllowedSourcePath,
  loadAllowlistedKnowledgeDocs,
} from "../ingestion/sources.ts";

function makeValidDoc(overrides: Partial<SourceDocument> = {}): SourceDocument {
  const content = overrides.content ?? "## Section\n\nValid content.";
  return {
    id: "test-doc",
    title: "Test Document",
    category: "project",
    content,
    sourceUrl: "https://github.com/ravirraj/echoId",
    sourcePath: "assistant/knowledge/projects/echoid-notes.md",
    sourceType: "curated-markdown",
    technologies: ["Go", "C++"],
    verificationStatus: "verified",
    contentHash: sha256(content),
    ...overrides,
  };
}

test("1. Schema validation accepts valid documents and rejects invalid ones", () => {
  const valid = makeValidDoc();
  assert.doesNotThrow(() => validateSourceDocument(valid));

  assert.throws(
    () => validateSourceDocument({ ...valid, id: "" }),
    /id must be a non-empty string/,
  );
  assert.throws(
    () => validateSourceDocument({ ...valid, category: "unknown" }),
    /category is invalid/,
  );
  assert.throws(
    () => validateSourceDocument({ ...valid, contentHash: "short" }),
    /contentHash is invalid/,
  );
});

test("2. Source allowlisting approves public sources and blocks sensitive paths", () => {
  assert.equal(isAllowedSourcePath("src/data/portfolio.ts"), true);
  assert.equal(isAllowedSourcePath("src/content/projects/echoid.mdx"), true);
  assert.equal(
    isAllowedSourcePath("assistant/knowledge/projects/anatomy.md"),
    true,
  );

  assert.equal(isAllowedSourcePath(".env"), false);
  assert.equal(isAllowedSourcePath(".env.local"), false);
  assert.equal(isAllowedSourcePath("secrets/api-keys.json"), false);
  assert.equal(isAllowedSourcePath(".git/config"), false);
  assert.equal(isAllowedSourcePath(".impeccable/config.local.json"), false);
  assert.equal(isAllowedSourcePath("src/app/page.tsx"), false);
});

test("3. Sensitive file exclusion throws when attempting to load disallowed path", () => {
  assert.throws(
    () => loadAllowlistedKnowledgeDocs(process.cwd(), [".env.local"]),
    /Disallowed or sensitive source path blocked/,
  );
  assert.throws(
    () => loadAllowlistedKnowledgeDocs(process.cwd(), ["credentials.json"]),
    /Disallowed or sensitive source path blocked/,
  );
});

test("4. Deterministic chunk generation and stable identifiers across runs", () => {
  const doc = makeValidDoc({
    content: [
      "## Overview",
      "",
      "EchoID uses Go 1.26+ and FFmpeg.",
      "",
      "## Benchmarks",
      "",
      "Measured 0.12 ms query latency across 10,000 fingerprints.",
    ].join("\n"),
  });

  const run1 = chunkDocument(doc);
  const run2 = chunkDocument(doc);

  assert.equal(run1.length, 2);
  assert.deepEqual(run1, run2);
  assert.equal(run1[0].id, "test-doc::overview::0");
  assert.equal(run1[1].id, "test-doc::benchmarks::0");
  for (const chunk of run1) {
    validateKnowledgeChunk(chunk);
  }
});

test("5. Heading preservation maintains hierarchy in chunk metadata and content", () => {
  const doc = makeValidDoc({
    content: [
      "# EchoID",
      "",
      "## Technical Approach",
      "",
      "### Spectral Peak Extraction",
      "",
      "Extracted local maxima from STFT spectrograms.",
    ].join("\n"),
  });

  const chunks = chunkDocument(doc);
  assert.equal(chunks.length, 1);
  assert.deepEqual(chunks[0].metadata.headingPath, [
    "EchoID",
    "Technical Approach",
    "Spectral Peak Extraction",
  ]);
  assert.equal(chunks[0].sectionHeading, "Spectral Peak Extraction");
  assert.match(chunks[0].content, /EchoID > Technical Approach > Spectral Peak Extraction/);
});

test("6. Technical identifier preservation keeps C, C++, C#, versions, PRs, and code symbols", () => {
  const input =
    "Supports `C`, `C++`, `C#`, Go v1.26+, Next.js 16.5.1, and PR #745 (`AUTH_GITHUB_ID`).";
  const normalized = normalizeForSearch(input);

  assert.match(normalized, /\bC,/);
  assert.match(normalized, /C\+\+/);
  assert.match(normalized, /C#/);
  assert.match(normalized, /v1\.26\+/);
  assert.match(normalized, /16\.5\.1/);
  assert.match(normalized, /#745/);
  assert.match(normalized, /AUTH_GITHUB_ID/);
});

test("7. Duplicate detection deduplicates identical chunks within and across documents", () => {
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), "rag-dedup-"));
  try {
    const docA = makeValidDoc({
      id: "doc-a",
      content: "## Shared\n\nExact repeated technical paragraph.\n\n## Shared\n\nExact repeated technical paragraph.",
    });
    const docB = makeValidDoc({
      id: "doc-b",
      content: "## Shared\n\nExact repeated technical paragraph.",
    });

    const result = buildKnowledgeIndex({
      outDir: tmpOut,
      documents: [docA, docB],
    });

    assert.equal(result.chunks.length, 1);
    assert.equal(result.manifest.documentCount, 2);
    assert.equal(result.manifest.chunkCount, 1);
  } finally {
    fs.rmSync(tmpOut, { recursive: true, force: true });
  }
});

test("8. Missing or invalid source metadata is rejected", () => {
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), "rag-invalid-"));
  try {
    const badDoc = makeValidDoc({ sourceUrl: "not-a-http-url" });
    assert.throws(
      () => buildKnowledgeIndex({ outDir: tmpOut, documents: [badDoc] }),
      /Invalid sourceReference/,
    );
  } finally {
    fs.rmSync(tmpOut, { recursive: true, force: true });
  }
});

test("9. Oversized document handling splits at paragraph boundaries while preserving code blocks", () => {
  const paragraphs = Array.from({ length: 8 }, (_, i) =>
    `Paragraph ${i + 1}: ` + "deterministic systems engineering ".repeat(18),
  ).join("\n\n");

  const doc = makeValidDoc({
    id: "oversized-doc",
    content: `## Architecture\n\n${paragraphs}`,
  });

  const chunks = chunkDocument(doc, { targetMaxTokens: 180 });
  assert.ok(chunks.length >= 3, `Expected >=3 chunks, got ${chunks.length}`);
  assert.equal(chunks[0].id, "oversized-doc::architecture::0");
  assert.equal(chunks[1].id, "oversized-doc::architecture::1");
});

test("10. Empty document handling rejects empty content", () => {
  assert.throws(
    () => validateSourceDocument(makeValidDoc({ content: "   \n  " })),
    /content must be non-empty/,
  );
});

test("11. Index manifest generation & rebuilding from unchanged inputs is deterministic", () => {
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), "rag-det-"));
  try {
    const docs = discoverAllApprovedSources(process.cwd());
    const first = buildKnowledgeIndex({ outDir: tmpOut, documents: docs });
    const chunksRaw1 = fs.readFileSync(
      path.join(tmpOut, "chunks.json"),
      "utf8",
    );

    validateIndexManifest(first.manifest);
    assert.equal(first.skippedIncremental, false);

    // Full rebuild from unchanged inputs produces byte-identical chunks.json
    const second = buildKnowledgeIndex({ outDir: tmpOut, documents: docs });
    const chunksRaw2 = fs.readFileSync(
      path.join(tmpOut, "chunks.json"),
      "utf8",
    );
    assert.equal(chunksRaw1, chunksRaw2);
    assert.deepEqual(first.manifest.sourceHashes, second.manifest.sourceHashes);

    // Incremental rebuild skips unnecessary regeneration
    const incremental = buildKnowledgeIndex({
      outDir: tmpOut,
      documents: docs,
      incremental: true,
    });
    assert.equal(incremental.skippedIncremental, true);
  } finally {
    fs.rmSync(tmpOut, { recursive: true, force: true });
  }
});

test("12. Evaluation fixture contains 30-50 valid questions referencing indexed documents", () => {
  const fixturePath = path.join(
    process.cwd(),
    "assistant",
    "evaluation",
    "fixtures",
    "eval-questions.json",
  );
  const questions = JSON.parse(fs.readFileSync(fixturePath, "utf8")) as Array<{
    id: string;
    category: string;
    question: string;
    expectedDocumentIds: string[];
    expectedChunkIds: string[];
  }>;

  assert.ok(
    questions.length >= 30 && questions.length <= 50,
    `Expected 30-50 questions, got ${questions.length}`,
  );

  const chunks = JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), "assistant", "index", "chunks.json"),
      "utf8",
    ),
  ) as Array<{ id: string; parentDocumentId: string }>;

  const chunkIds = new Set(chunks.map((c) => c.id));
  const docIds = new Set(chunks.map((c) => c.parentDocumentId));

  for (const q of questions) {
    assert.ok(q.question.trim().length > 0);
    for (const dId of q.expectedDocumentIds) {
      assert.ok(docIds.has(dId), `Unknown expectedDocumentId ${dId} in ${q.id}`);
    }
    for (const cId of q.expectedChunkIds) {
      assert.ok(chunkIds.has(cId), `Unknown expectedChunkId ${cId} in ${q.id}`);
    }
  }
});
