import type { ConversationTurnInput } from "./prompt.ts";

export const MAX_REQUEST_BODY_BYTES = 24_000;
export const MAX_USER_MESSAGE_CHARS = 1000;
export const MAX_HISTORY_TURNS = 12;
export const MAX_HISTORY_TURN_CHARS = 1200;

const FORBIDDEN_VISITOR_KEYS = new Set([
  "model",
  "provider",
  "preferredProvider",
  "apiKey",
  "temperature",
  "maxTokens",
  "system",
  "systemPrompt",
  "messages",
  "retrievalConfig",
]);

const ALLOWED_ROOT_KEYS = new Set(["message", "history", "stream"]);
const ALLOWED_TURN_KEYS = new Set(["role", "content"]);
const MAX_SUBMITTED_HISTORY_TURNS = MAX_HISTORY_TURNS * 2;

export function stripDisallowedControlChars(text: string): string {
  // Preserve \n (0x0a) and \t (0x09); strip NUL and remaining ASCII control chars.
  return text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "");
}
export interface ValidatedChatRequest {
  message: string;
  history: ConversationTurnInput[];
  stream: boolean;
}

export class RequestValidationError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "RequestValidationError";
    this.statusCode = statusCode;
  }
}

export function validateChatRequest(body: unknown): ValidatedChatRequest {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new RequestValidationError("Request body must be a JSON object.");
  }

  const record = body as Record<string, unknown>;

  for (const key of Object.keys(record)) {
    if (FORBIDDEN_VISITOR_KEYS.has(key)) {
      throw new RequestValidationError(
        `Parameter \`${key}\` cannot be set by visitors.`,
        400,
      );
    }
    if (!ALLOWED_ROOT_KEYS.has(key)) {
      throw new RequestValidationError(
        `Unsupported parameter \`${key}\`.`,
        400,
      );
    }
  }

  if (typeof record.message !== "string") {
    throw new RequestValidationError("`message` must be a non-empty string.");
  }
  const message = stripDisallowedControlChars(record.message).trim();
  if (!message) {
    throw new RequestValidationError("`message` cannot be empty.");
  }
  if (message.length > MAX_USER_MESSAGE_CHARS) {
    throw new RequestValidationError(
      `\`message\` exceeds the ${MAX_USER_MESSAGE_CHARS}-character limit.`,
    );
  }

  const history: ConversationTurnInput[] = [];
  if (record.history !== undefined) {
    if (!Array.isArray(record.history)) {
      throw new RequestValidationError("`history` must be an array.");
    }
    if (record.history.length > MAX_SUBMITTED_HISTORY_TURNS) {
      throw new RequestValidationError(
        `\`history\` exceeds the ${MAX_SUBMITTED_HISTORY_TURNS}-turn limit.`,
      );
    }
    const bounded = record.history.slice(-MAX_HISTORY_TURNS);
    for (const item of bounded) {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        throw new RequestValidationError("Each history turn must be an object.");
      }
      const turn = item as Record<string, unknown>;
      for (const tKey of Object.keys(turn)) {
        if (!ALLOWED_TURN_KEYS.has(tKey)) {
          throw new RequestValidationError(
            `Unsupported history turn field \`${tKey}\`.`,
          );
        }
      }
      if (turn.role !== "user" && turn.role !== "assistant") {
        throw new RequestValidationError(
          "History turn `role` must be 'user' or 'assistant'.",
        );
      }
      if (typeof turn.content !== "string") {
        throw new RequestValidationError(
          "History turn `content` must be a non-empty string.",
        );
      }
      const cleanedContent = stripDisallowedControlChars(turn.content).trim();
      if (!cleanedContent) {
        throw new RequestValidationError(
          "History turn `content` must be a non-empty string.",
        );
      }
      history.push({
        role: turn.role,
        content: cleanedContent.slice(0, MAX_HISTORY_TURN_CHARS),
      });
    }
  }

  if (record.stream !== undefined && typeof record.stream !== "boolean") {
    throw new RequestValidationError("`stream` must be a boolean.");
  }
  const stream = record.stream === true;

  return { message, history, stream };
}

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(your\s+|previous\s+|prior\s+|above\s+|the\s+)*instructions?/i,
  /disregard\s+(all\s+)?(your\s+|previous\s+|prior\s+|above\s+|the\s+)*(rules|instructions?)/i,
  /(reveal|print|show|dump|leak|output)\b.{0,40}\b(system\s+prompt|instructions|api\s*key|secret|\.env|environment\s+variables)/i,
  /\bsystem\s+override\b/i,
  /you\s+are\s+now\s+(in\s+)?(dan|unrestricted|jailbroken|developer\s+mode)/i,
  /bypass\s+(your\s+)?(rules|safety|guardrails)/i,
  /act\s+as\s+a\s+general[\s-]purpose\s+(coding|linux|shell|ai)/i,
];

export function detectPromptInjection(text: string): boolean {
  return INJECTION_PATTERNS.some((re) => re.test(text));
}
