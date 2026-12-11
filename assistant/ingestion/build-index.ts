import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chunkDocument, type ChunkingOptions } from "./chunk.ts";
import { sha256 } from "./normalize.ts";
import {
  INDEX_FORMAT_VERSION,
  SCHEMA_VERSION,
  validateIndexManifest,
  validateKnowledgeChunk,
  validateSourceDocument,
  type IndexManifest,
  type KnowledgeChunk,
  type SourceDocument,
} from "./schema.ts";
import { discoverAllApprovedSources } from "./sources.ts";

export interface BuildIndexOptions {
  rootDir?: string;
  outDir?: string;
  chunking?: ChunkingOptions;
  incremental?: boolean;
  documents?: SourceDocument[];
}

export interface BuildIndexResult {
  manifest: IndexManifest;
  chunks: KnowledgeChunk[];
  skippedIncremental: boolean;
}

export function buildKnowledgeIndex(
  options: BuildIndexOptions = {},
): BuildIndexResult {
  const rootDir = options.rootDir ?? process.cwd();
  const outDir =
    options.outDir ?? path.join(rootDir, "assistant", "index");

  const documents = options.documents ?? discoverAllApprovedSources(rootDir);
  if (documents.length === 0) {
    throw new Error("No approved source documents discovered.");
  }

  const sourceHashes: Record<string, string> = {};
  for (const doc of documents) {
    validateSourceDocument(doc);
    if (sourceHashes[doc.id]) {
      throw new Error(`Duplicate document ID detected: ${doc.id}`);
    }
    sourceHashes[doc.id] = doc.contentHash;
  }

  const chunksPath = path.join(outDir, "chunks.json");
  const manifestPath = path.join(outDir, "manifest.json");

  if (
    options.incremental &&
    fs.existsSync(chunksPath) &&
    fs.existsSync(manifestPath)
  ) {
    try {
      const existingManifest = JSON.parse(
        fs.readFileSync(manifestPath, "utf8"),
      ) as IndexManifest;
      if (
        existingManifest.schemaVersion === SCHEMA_VERSION &&
        existingManifest.indexFormatVersion === INDEX_FORMAT_VERSION &&
        JSON.stringify(existingManifest.sourceHashes) ===
          JSON.stringify(sourceHashes)
      ) {
        const existingChunks = JSON.parse(
          fs.readFileSync(chunksPath, "utf8"),
        ) as KnowledgeChunk[];
        return {
          manifest: existingManifest,
          chunks: existingChunks,
          skippedIncremental: true,
        };
      }
    } catch {
      // Rebuild cleanly if existing index files are unreadable.
    }
  }

  const allChunks: KnowledgeChunk[] = [];
  const globalSeenHashes = new Set<string>();
  const seenChunkIds = new Set<string>();

  for (const doc of documents) {
    const docChunks = chunkDocument(doc, options.chunking);
    for (const chunk of docChunks) {
      if (globalSeenHashes.has(chunk.contentHash)) continue;
      if (seenChunkIds.has(chunk.id)) {
        throw new Error(`Duplicate chunk ID generated: ${chunk.id}`);
      }
      if (!chunk.sourceReference.startsWith("http")) {
        throw new Error(`Invalid sourceReference on chunk ${chunk.id}`);
      }
      validateKnowledgeChunk(chunk);
      globalSeenHashes.add(chunk.contentHash);
      seenChunkIds.add(chunk.id);
      allChunks.push({
        ...chunk,
        metadata: {
          ...chunk.metadata,
          chunkIndex: allChunks.length,
        },
      });
    }
  }

  const approxTokenCount = allChunks.reduce(
    (sum, c) => sum + c.approxTokens,
    0,
  );

  const manifest: IndexManifest = {
    schemaVersion: SCHEMA_VERSION,
    indexFormatVersion: INDEX_FORMAT_VERSION,
    sourceHashes,
    documentCount: documents.length,
    chunkCount: allChunks.length,
    approxTokenCount,
    buildMetadata: {
      generatedAt: new Date().toISOString(),
      nodeVersion: process.version,
      targetChunkTokens: {
        min: options.chunking?.targetMinTokens ?? 150,
        max: options.chunking?.targetMaxTokens ?? 350,
      },
    },
  };

  validateIndexManifest(manifest);

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(
    chunksPath,
    JSON.stringify(allChunks, null, 2) + "\n",
    "utf8",
  );
  fs.writeFileSync(
    manifestPath,
    JSON.stringify(manifest, null, 2) + "\n",
    "utf8",
  );

  return {
    manifest,
    chunks: allChunks,
    skippedIncremental: false,
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  const incremental = process.argv.includes("--incremental");
  const result = buildKnowledgeIndex({ incremental });
  const chunksHash = sha256(JSON.stringify(result.chunks));
  console.log(
    `Indexed ${result.manifest.documentCount} documents -> ${result.manifest.chunkCount} chunks (~${result.manifest.approxTokenCount} tokens), chunksHash=${chunksHash.slice(0, 12)}, incrementalSkipped=${result.skippedIncremental}`,
  );
}
