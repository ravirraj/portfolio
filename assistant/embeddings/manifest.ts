import { INDEX_FORMAT_VERSION, SCHEMA_VERSION } from "../ingestion/schema.ts";
import type { EmbeddingsManifest } from "./interface.ts";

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
