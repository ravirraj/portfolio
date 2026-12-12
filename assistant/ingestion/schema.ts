export const SCHEMA_VERSION = "1.0.0";
export const INDEX_FORMAT_VERSION = "1.0.0";

export type DocumentCategory =
  | "profile"
  | "education"
  | "experience"
  | "skills"
  | "project"
  | "contribution"
  | "portfolio"
  | "decision";

export type SourceType =
  | "portfolio-config"
  | "project-mdx"
  | "curated-markdown"
  | "github-verified";

export type VerificationStatus = "verified" | "partial" | "unavailable";

export interface SourceDocument {
  id: string;
  title: string;
  category: DocumentCategory;
  content: string;
  sourceUrl: string;
  sourcePath: string;
  sourceType: SourceType;
  projectOrRepo?: string;
  technologies: string[];
  verificationStatus: VerificationStatus;
  lastUpdated?: string;
  contentHash: string;
}

export interface ChunkMetadata {
  sourceType: SourceType;
  sourcePath: string;
  projectOrRepo?: string;
  verificationStatus: VerificationStatus;
  headingPath: string[];
  chunkIndex: number;
  isUntrustedEvidence: true;
  alternateSources?: string[];
  /** Extensible hooks for Phase 2+ lexical, dense, and hybrid retrieval. */
  retrieval?: {
    bm25Terms?: Record<string, number>;
    embeddingModel?: string;
    embedding?: number[];
    scores?: {
      bm25?: number;
      dense?: number;
      rrf?: number;
    };
  };
}

export interface KnowledgeChunk {
  id: string;
  parentDocumentId: string;
  sectionHeading: string;
  content: string;
  normalizedText: string;
  sourceReference: string;
  category: DocumentCategory;
  entities: string[];
  technologies: string[];
  metadata: ChunkMetadata;
  contentHash: string;
  approxTokens: number;
}

export interface IndexManifest {
  schemaVersion: string;
  indexFormatVersion: string;
  pipelineHash?: string;
  sourceHashes: Record<string, string>;
  documentCount: number;
  chunkCount: number;
  approxTokenCount: number;
  buildMetadata: {
    generatedAt: string;
    nodeVersion: string;
    targetChunkTokens: { min: number; max: number };
  };
}

const VALID_CATEGORIES = new Set<DocumentCategory>([
  "profile",
  "education",
  "experience",
  "skills",
  "project",
  "contribution",
  "portfolio",
  "decision",
]);

const VALID_SOURCE_TYPES = new Set<SourceType>([
  "portfolio-config",
  "project-mdx",
  "curated-markdown",
  "github-verified",
]);

const VALID_VERIFICATION = new Set<VerificationStatus>([
  "verified",
  "partial",
  "unavailable",
]);

export function validateSourceDocument(doc: unknown): asserts doc is SourceDocument {
  if (!doc || typeof doc !== "object") {
    throw new Error("SourceDocument must be an object");
  }
  const d = doc as Record<string, unknown>;
  if (typeof d.id !== "string" || !d.id.trim()) {
    throw new Error("SourceDocument.id must be a non-empty string");
  }
  if (typeof d.title !== "string" || !d.title.trim()) {
    throw new Error(`SourceDocument(${d.id}).title must be a non-empty string`);
  }
  if (!VALID_CATEGORIES.has(d.category as DocumentCategory)) {
    throw new Error(`SourceDocument(${d.id}).category is invalid`);
  }
  if (typeof d.content !== "string" || !d.content.trim()) {
    throw new Error(`SourceDocument(${d.id}).content must be non-empty`);
  }
  if (typeof d.sourceUrl !== "string" || !d.sourceUrl.trim()) {
    throw new Error(`SourceDocument(${d.id}).sourceUrl must be non-empty`);
  }
  if (typeof d.sourcePath !== "string" || !d.sourcePath.trim()) {
    throw new Error(`SourceDocument(${d.id}).sourcePath must be non-empty`);
  }
  if (!VALID_SOURCE_TYPES.has(d.sourceType as SourceType)) {
    throw new Error(`SourceDocument(${d.id}).sourceType is invalid`);
  }
  if (!Array.isArray(d.technologies)) {
    throw new Error(`SourceDocument(${d.id}).technologies must be an array`);
  }
  if (!VALID_VERIFICATION.has(d.verificationStatus as VerificationStatus)) {
    throw new Error(`SourceDocument(${d.id}).verificationStatus is invalid`);
  }
  if (typeof d.contentHash !== "string" || d.contentHash.length < 16) {
    throw new Error(`SourceDocument(${d.id}).contentHash is invalid`);
  }
}

export function validateKnowledgeChunk(chunk: unknown): asserts chunk is KnowledgeChunk {
  if (!chunk || typeof chunk !== "object") {
    throw new Error("KnowledgeChunk must be an object");
  }
  const c = chunk as Record<string, unknown>;
  for (const field of [
    "id",
    "parentDocumentId",
    "sectionHeading",
    "content",
    "normalizedText",
    "sourceReference",
    "contentHash",
  ]) {
    if (typeof c[field] !== "string" || !(c[field] as string).trim()) {
      throw new Error(`KnowledgeChunk.${field} must be a non-empty string`);
    }
  }
  if (!VALID_CATEGORIES.has(c.category as DocumentCategory)) {
    throw new Error("KnowledgeChunk.category is invalid");
  }
  if (typeof c.approxTokens !== "number" || c.approxTokens <= 0) {
    throw new Error("KnowledgeChunk.approxTokens must be a positive number");
  }
  const meta = c.metadata as Record<string, unknown> | undefined;
  if (!meta || meta.isUntrustedEvidence !== true) {
    throw new Error("KnowledgeChunk.metadata.isUntrustedEvidence must be true");
  }
}

export function validateIndexManifest(manifest: unknown): asserts manifest is IndexManifest {
  if (!manifest || typeof manifest !== "object") {
    throw new Error("IndexManifest must be an object");
  }
  const m = manifest as Record<string, unknown>;
  if (m.schemaVersion !== SCHEMA_VERSION) {
    throw new Error("IndexManifest.schemaVersion mismatch");
  }
  if (m.indexFormatVersion !== INDEX_FORMAT_VERSION) {
    throw new Error("IndexManifest.indexFormatVersion mismatch");
  }
  if (typeof m.documentCount !== "number" || m.documentCount < 0) {
    throw new Error("IndexManifest.documentCount is invalid");
  }
  if (typeof m.chunkCount !== "number" || m.chunkCount < 0) {
    throw new Error("IndexManifest.chunkCount is invalid");
  }
  if (typeof m.approxTokenCount !== "number" || m.approxTokenCount < 0) {
    throw new Error("IndexManifest.approxTokenCount is invalid");
  }
}
