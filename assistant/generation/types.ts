export type GenerationProviderId = "groq" | "gemini" | "local-fallback";

export type GenerationErrorCode =
  | "AUTH_ERROR"
  | "CONFIG_ERROR"
  | "RATE_LIMIT"
  | "QUOTA_EXHAUSTED"
  | "TIMEOUT"
  | "UNAVAILABLE"
  | "INVALID_REQUEST"
  | "ABORTED"
  | "STREAM_INTERRUPTED"
  | "UNKNOWN";

export class GenerationError extends Error {
  readonly code: GenerationErrorCode;
  readonly provider: GenerationProviderId;
  readonly retryable: boolean;
  readonly statusCode?: number;
  readonly retryAfterMs?: number;
  readonly publicMessage: string;

  constructor(params: {
    message: string;
    code: GenerationErrorCode;
    provider: GenerationProviderId;
    retryable: boolean;
    statusCode?: number;
    retryAfterMs?: number;
    publicMessage?: string;
    cause?: unknown;
  }) {
    super(params.message, { cause: params.cause });
    this.name = "GenerationError";
    this.code = params.code;
    this.provider = params.provider;
    this.retryable = params.retryable;
    this.statusCode = params.statusCode;
    this.retryAfterMs = params.retryAfterMs;
    this.publicMessage =
      params.publicMessage ??
      "The assistant is temporarily unable to generate a response. Please try again.";
  }
}

export interface GenerationMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface TokenUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
}

export interface FallbackEvidenceItem {
  sourceId: string;
  sectionHeading: string;
  content: string;
}

export interface GenerationRequest {
  messages: GenerationMessage[];
  model?: string;
  temperature?: number;
  maxTokens?: number;
  reasoningEffort?: "low" | "medium" | "high";
  timeoutMs?: number;
  signal?: AbortSignal;
  responseFormat?: "text" | "json";
  /** Optional distributed upstream provider-call budget check (generation / retry / failover / rewrite). */
  consumeProviderBudget?: (
    kind: "embedding" | "rewrite" | "generation" | "retry" | "failover",
  ) => Promise<boolean>;
  fallbackContext?: {
    query: string;
    insufficientEvidence: boolean;
    evidence: FallbackEvidenceItem[];
    isGreeting?: boolean;
    language?: "en" | "hinglish";
  };
}

export interface GenerationResult {
  text: string;
  provider: GenerationProviderId;
  model: string;
  usage?: TokenUsage;
  latencyMs: number;
  finishReason?: string;
  failoverUsed?: boolean;
  fallbackUsed?: boolean;
  attempts?: Array<{
    provider: GenerationProviderId;
    model: string;
    errorCode?: GenerationErrorCode;
  }>;
}

export interface GenerationStreamChunk {
  delta: string;
  done?: boolean;
  usage?: TokenUsage;
  finishReason?: string;
  provider?: GenerationProviderId;
  model?: string;
}

export type AssistantAnswerStatus =
  | "answered"
  | "partial"
  | "insufficient"
  | "clarification"
  | "out_of_scope";

export interface StructuredAssistantOutput {
  answer: string;
  citedSourceIds: string[];
  status: AssistantAnswerStatus;
  suggestedFollowUps: string[];
  relatedProjects: string[];
}
