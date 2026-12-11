import type { GenerationProviderId } from "./types.ts";

export const GROQ_DEFAULT_MODEL = "openai/gpt-oss-120b";
export const GROQ_FAST_MODEL = "openai/gpt-oss-20b";
export const GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions";

export const GEMINI_DEFAULT_MODEL = "gemini-3.5-flash-lite";
export const GEMINI_API_BASE =
  "https://generativelanguage.googleapis.com/v1beta/models";

export const DEFAULT_GENERATION_TIMEOUT_MS = 18_000;
export const DEFAULT_MAX_OUTPUT_TOKENS = 1400;
export const DEFAULT_TEMPERATURE = 0.2;
export const MAX_TRANSIENT_RETRIES_PER_PROVIDER = 1;
export const MAX_RETRY_AFTER_WAIT_MS = 3_000;

export const DEFAULT_PROVIDER_PRIORITY: GenerationProviderId[] = [
  "groq",
  "gemini",
  "local-fallback",
];

export function resolveProviderPriority(
  override?: GenerationProviderId[],
): GenerationProviderId[] {
  if (override && override.length > 0) return override;
  const envOrder = process.env.ASSISTANT_PROVIDER_ORDER;
  if (!envOrder) return DEFAULT_PROVIDER_PRIORITY;

  const valid = new Set<GenerationProviderId>([
    "groq",
    "gemini",
    "local-fallback",
  ]);
  const parsed = envOrder
    .split(",")
    .map((s) => s.trim() as GenerationProviderId)
    .filter((s) => valid.has(s));

  return parsed.length > 0 ? parsed : DEFAULT_PROVIDER_PRIORITY;
}
