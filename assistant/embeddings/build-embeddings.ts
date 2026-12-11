import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { sha256 } from "../ingestion/normalize.ts";
import {
  INDEX_FORMAT_VERSION,
  SCHEMA_VERSION,
  validateIndexManifest,
  validateKnowledgeChunk,
  type IndexManifest,
  type KnowledgeChunk,
} from "../ingestion/schema.ts";
import {
  DEFAULT_EMBEDDING_CONFIG,
  embeddingConfigKey,
} from "./config.ts";
import {
  createEmbeddingProvider,
  resolveEmbeddingArtifactPaths,
} from "./factory.ts";
import type { EmbeddingProvider, EmbeddingsManifest } from "./interface.ts";
import { assertValidVector } from "./similarity.ts";

export interface BuildEmbeddingsOptions {
  indexDir?: string;
  provider?: EmbeddingProvider;
  force?: boolean;
}

export interface BuildEmbeddingsResult {
  manifest: EmbeddingsManifest;
  reusedCount: number;
  computedCount: number;
  initMs: number;
  embedMs: number;
}

function writeFileAtomic(targetPath: string, data: string | Buffer) {
  const dir = path.dirname(targetPath);
  const tmpPath = path.join(
    dir,
    `.${path.basename(targetPath)}.${process.pid}.tmp`,
  );
  fs.writeFileSync(tmpPath, data);
  fs.renameSync(tmpPath, targetPath);
}

export function validateEmbeddingsManifest(
  manifest: unknown,
  expectedDimensions?: number,
): asserts manifest is EmbeddingsManifest {
  if (!manifest || typeof manifest !== "object") {
    throw new Error("EmbeddingsManifest must be an object");
  }
  const m = manifest as Record<string, unknown>;
  if (m.schemaVersion !== SCHEMA_VERSION) {
    throw new Error("EmbeddingsManifest.schemaVersion mismatch");
  }
  if (m.indexFormatVersion !== INDEX_FORMAT_VERSION) {
    throw new Error("EmbeddingsManifest.indexFormatVersion mismatch");
  }
  if (typeof m.chunkCount !== "number" || m.chunkCount <= 0) {
    throw new Error("EmbeddingsManifest.chunkCount is invalid");
  }
  if (
    typeof m.dimensions !== "number" ||
    (expectedDimensions !== undefined && m.dimensions !== expectedDimensions)
  ) {
    throw new Error("EmbeddingsManifest.dimensions mismatch");
  }
  if (!Array.isArray(m.chunkIds) || m.chunkIds.length !== m.chunkCount) {
    throw new Error("EmbeddingsManifest.chunkIds length mismatch");
  }
  const expectedBytes = m.chunkCount * m.dimensions * 4;
  if (m.vectorByteLength !== expectedBytes) {
    throw new Error("EmbeddingsManifest.vectorByteLength mismatch");
  }
}

export async function buildChunkEmbeddings(
  options: BuildEmbeddingsOptions = {},
): Promise<BuildEmbeddingsResult> {
  const indexDir =
    options.indexDir ?? path.join(process.cwd(), "assistant", "index");
  const chunksPath = path.join(indexDir, "chunks.json");
  const manifestPath = path.join(indexDir, "manifest.json");

  if (!fs.existsSync(chunksPath) || !fs.existsSync(manifestPath)) {
    throw new Error(
      "Knowledge index missing. Run `pnpm assistant:index` first.",
    );
  }

  const chunksRaw = fs.readFileSync(chunksPath, "utf8");
  const chunks = JSON.parse(chunksRaw) as KnowledgeChunk[];
  const chunkManifest = JSON.parse(
    fs.readFileSync(manifestPath, "utf8"),
  ) as IndexManifest;

  validateIndexManifest(chunkManifest);
  if (!Array.isArray(chunks) || chunks.length !== chunkManifest.chunkCount) {
    throw new Error("Corrupted chunks.json: chunkCount mismatch");
  }
  for (const c of chunks) validateKnowledgeChunk(c);

  const provider = options.provider ?? (await createEmbeddingProvider());
  const cfg = provider.config;
  const dims = cfg.dimensions;
  const { binPath, manifestPath: embManifestPath } =
    resolveEmbeddingArtifactPaths(indexDir, cfg);
  const chunkIndexHash = sha256(chunksRaw);

  const reusableVectors = new Map<string, Float32Array>();
  if (!options.force && fs.existsSync(binPath) && fs.existsSync(embManifestPath)) {
    try {
      const prevManifest = JSON.parse(
        fs.readFileSync(embManifestPath, "utf8"),
      ) as EmbeddingsManifest;
      validateEmbeddingsManifest(prevManifest, dims);
      if (
        embeddingConfigKey(prevManifest.embeddingConfig) ===
        embeddingConfigKey(cfg)
      ) {
        const buf = fs.readFileSync(binPath);
        if (buf.byteLength === prevManifest.vectorByteLength) {
          const allFloats = new Float32Array(
            buf.buffer,
            buf.byteOffset,
            buf.byteLength / 4,
          );
          for (let i = 0; i < prevManifest.chunkIds.length; i++) {
            const id = prevManifest.chunkIds[i];
            const prevHash = prevManifest.chunkHashes[id];
            const vec = allFloats.slice(i * dims, (i + 1) * dims);
            try {
              assertValidVector(vec, dims, `cached[${id}]`);
              reusableVectors.set(`${id}:${prevHash}`, vec);
            } catch {
              // Skip invalid cached vector
            }
          }
        }
      }
    } catch {
      // Ignore stale or corrupted previous embeddings
    }
  }

  const vectors: (Float32Array | null)[] = new Array(chunks.length).fill(null);
  const toComputeIdx: number[] = [];
  const toComputeTexts: string[] = [];

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const cached = reusableVectors.get(`${chunk.id}:${chunk.contentHash}`);
    if (cached) {
      vectors[i] = cached;
    } else {
      toComputeIdx.push(i);
      toComputeTexts.push(chunk.normalizedText);
    }
  }

  let initMs = 0;
  let embedMs = 0;
  if (toComputeTexts.length > 0) {
    initMs = await provider.init();
    const t0 = performance.now();
    const computed = await provider.embedDocuments(toComputeTexts);
    embedMs = Math.round(performance.now() - t0);

    for (let j = 0; j < toComputeIdx.length; j++) {
      const vec = computed[j];
      assertValidVector(vec, dims, `computed[${chunks[toComputeIdx[j]].id}]`);
      vectors[toComputeIdx[j]] = vec;
    }
  }

  const packed = new Float32Array(chunks.length * dims);
  const chunkHashes: Record<string, string> = {};
  const chunkIds: string[] = [];

  for (let i = 0; i < chunks.length; i++) {
    const vec = vectors[i];
    if (!vec) {
      throw new Error(`Missing embedding vector for chunk ${chunks[i].id}`);
    }
    packed.set(vec, i * dims);
    chunkIds.push(chunks[i].id);
    chunkHashes[chunks[i].id] = chunks[i].contentHash;
  }

  const embManifest: EmbeddingsManifest = {
    schemaVersion: SCHEMA_VERSION,
    indexFormatVersion: INDEX_FORMAT_VERSION,
    chunkIndexHash,
    embeddingConfig: cfg,
    chunkCount: chunks.length,
    dimensions: dims,
    vectorByteLength: packed.byteLength,
    chunkIds,
    chunkHashes,
    generatedAt: new Date().toISOString(),
  };

  validateEmbeddingsManifest(embManifest, dims);

  writeFileAtomic(
    binPath,
    Buffer.from(packed.buffer, packed.byteOffset, packed.byteLength),
  );
  writeFileAtomic(
    embManifestPath,
    JSON.stringify(embManifest, null, 2) + "\n",
  );

  return {
    manifest: embManifest,
    reusedCount: chunks.length - toComputeIdx.length,
    computedCount: toComputeIdx.length,
    initMs,
    embedMs,
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  const force = process.argv.includes("--force");
  buildChunkEmbeddings({ force })
    .then((res) => {
      console.log(
        `Embedded ${res.manifest.chunkCount} chunks (${res.manifest.dimensions}d, ${res.manifest.vectorByteLength} bytes): computed=${res.computedCount}, reused=${res.reusedCount}, initMs=${res.initMs}, embedMs=${res.embedMs}, model=${DEFAULT_EMBEDDING_CONFIG.modelId}`,
      );
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
