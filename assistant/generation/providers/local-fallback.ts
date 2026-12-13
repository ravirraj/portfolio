import type { GenerationProvider } from "../interface.ts";
import {
  GenerationError,
  type GenerationRequest,
  type GenerationResult,
  type GenerationStreamChunk,
  type StructuredAssistantOutput,
} from "../types.ts";

function extractSentenceAwareExcerpt(
  content: string,
  maxChars = 420,
): string {
  const body = content
    .replace(/^##[^\n]*\n+/m, "")
    .replace(/\r\n/g, "\n")
    .trim();
  if (!body) return "";

  const normalized = body.replace(/\n+/g, " ").replace(/[ \t]{2,}/g, " ").trim();
  if (normalized.length <= maxChars) return normalized;

  // Split at sentence boundaries while keeping abbreviations/decimals like "0.12 ms" intact
  const sentences = normalized.split(/(?<=[.!?])\s+(?=[A-Z0-9`*-])/);
  let out = "";
  for (const s of sentences) {
    const candidate = out ? `${out} ${s}` : s;
    if (candidate.length <= maxChars) {
      out = candidate;
    } else {
      break;
    }
  }
  if (out) return out;

  // Single long sentence: truncate cleanly at a word boundary
  const slice = normalized.slice(0, maxChars - 3);
  const lastSpace = slice.lastIndexOf(" ");
  return `${(lastSpace > 40 ? slice.slice(0, lastSpace) : slice).trim()}...`;
}

function buildFallbackOutput(
  request: GenerationRequest,
): StructuredAssistantOutput {
  const ctx = request.fallbackContext;
  const isHinglish = ctx?.language === "hinglish";

  if (ctx?.isGreeting) {
    return {
      answer: isHinglish
        ? "Hi! Main Raviraj ka AI portfolio assistant hoon. Aap mujhse uske personal projects (EchoID, InkRush, Terminal Chat, Anatomy), answerLoops aur Oxynote open-source PRs, ya tech stack ke baare mein pooch sakte ho."
        : "Hi! I'm Raviraj's AI portfolio assistant. Ask me about his projects (EchoID, InkRush, Terminal Chat, Anatomy), open-source contributions to answerLoops and Oxynote, or his backend and web stack.",
      citedSourceIds: [],
      status: "answered",
      suggestedFollowUps: isHinglish
        ? [
            "EchoID audio fingerprinting kaise kaam karta hai?",
            "Raviraj ne answerLoops mein kya contribute kiya?",
          ]
        : [
            "How does EchoID fingerprint audio?",
            "What did Raviraj contribute to answerLoops?",
            "Compare InkRush and Terminal Chat.",
          ],
      relatedProjects: ["echoid", "inkrush", "terminal-chat"],
    };
  }

  if (!ctx || ctx.insufficientEvidence || ctx.evidence.length === 0) {
    return {
      answer: isHinglish
        ? "Mujhe Raviraj ke public portfolio knowledge base mein is sawal ke liye verified evidence nahi mila. Aap uske documented projects, open-source PRs, ya tech stack ke baare mein pooch sakte ho."
        : "I couldn't find verified evidence in Raviraj's public portfolio knowledge base to answer that question. Feel free to ask about his documented projects, open-source PRs, or technical stack.",
      citedSourceIds: [],
      status: "insufficient",
      suggestedFollowUps: isHinglish
        ? [
            "Raviraj ke open-source contributions kya hain?",
            "Raviraj ne kaunse personal projects banaye hain?",
          ]
        : [
            "What open-source contributions has Raviraj shipped?",
            "What systems has Raviraj built from scratch?",
          ],
      relatedProjects: [],
    };
  }

  const top = ctx.evidence.slice(0, 4);
  const bullets: string[] = [];
  let totalChars = 0;
  for (const item of top) {
    const snippet = extractSentenceAwareExcerpt(item.content, 420);
    if (!snippet) continue;
    const line = `- **${item.sectionHeading}**: ${snippet} [${item.sourceId}]`;
    if (bullets.length > 0 && totalChars + line.length > 1600) break;
    bullets.push(line);
    totalChars += line.length;
  }

  const intro = isHinglish
    ? "Raviraj ke documented portfolio records ke basis par (abhi local evidence fallback mode mein):"
    : "Based on Raviraj's documented portfolio records (running in local evidence fallback mode):";

  return {
    answer: `${intro}\n\n${bullets.join("\n")}`,
    citedSourceIds: top.map((t) => t.sourceId),
    status: "partial",
    suggestedFollowUps: [],
    relatedProjects: [],
  };
}

export class LocalFallbackGenerationProvider implements GenerationProvider {
  readonly id = "local-fallback" as const;
  readonly defaultModel = "deterministic-evidence-fallback";

  isConfigured(): boolean {
    return true;
  }

  async generate(request: GenerationRequest): Promise<GenerationResult> {
    if (request.signal?.aborted) {
      throw new GenerationError({
        message: "Local fallback aborted by caller",
        code: "ABORTED",
        provider: this.id,
        retryable: false,
      });
    }

    const started = performance.now();
    const structured = buildFallbackOutput(request);
    const text =
      request.responseFormat === "json"
        ? JSON.stringify(structured)
        : structured.answer;

    return {
      text,
      provider: this.id,
      model: this.defaultModel,
      usage: {
        inputTokens: 0,
        outputTokens: Math.ceil(text.length / 4),
        totalTokens: Math.ceil(text.length / 4),
      },
      latencyMs: Math.round(performance.now() - started),
      finishReason: "stop",
      fallbackUsed: true,
    };
  }

  async *stream(
    request: GenerationRequest,
  ): AsyncIterable<GenerationStreamChunk> {
    const result = await this.generate(request);
    const words = result.text.split(/(\s+)/);
    const chunkSize = 8;

    for (let i = 0; i < words.length; i += chunkSize) {
      if (request.signal?.aborted) {
        throw new GenerationError({
          message: "Local fallback stream aborted by caller",
          code: "ABORTED",
          provider: this.id,
          retryable: false,
        });
      }
      const piece = words.slice(i, i + chunkSize).join("");
      const isLast = i + chunkSize >= words.length;
      yield {
        delta: piece,
        done: isLast,
        finishReason: isLast ? "stop" : undefined,
        usage: isLast ? result.usage : undefined,
        provider: this.id,
        model: this.defaultModel,
      };
    }
  }
}
