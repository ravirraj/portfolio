import type { GenerationProvider } from "../interface.ts";
import {
  GenerationError,
  type GenerationRequest,
  type GenerationResult,
  type GenerationStreamChunk,
  type StructuredAssistantOutput,
} from "../types.ts";

function buildFallbackOutput(
  request: GenerationRequest,
): StructuredAssistantOutput {
  const ctx = request.fallbackContext;

  if (ctx?.isGreeting) {
    return {
      answer:
        "Hi! I'm Raviraj's AI portfolio assistant. Ask me about his projects (EchoID, InkRush, Terminal Chat, Anatomy), open-source contributions to answerLoops and Oxynote, or his backend and web engineering stack.",
      citedSourceIds: [],
      status: "answered",
      suggestedFollowUps: [
        "How does EchoID fingerprint audio?",
        "What did Raviraj contribute to answerLoops?",
        "Compare InkRush and Terminal Chat.",
      ],
      relatedProjects: ["echoid", "inkrush", "terminal-chat"],
    };
  }

  if (!ctx || ctx.insufficientEvidence || ctx.evidence.length === 0) {
    return {
      answer:
        "I couldn't find verified evidence in Raviraj's public portfolio knowledge base to answer that question. Feel free to ask about his documented projects, open-source PRs, or technical stack.",
      citedSourceIds: [],
      status: "insufficient",
      suggestedFollowUps: [
        "What open-source contributions has Raviraj shipped?",
        "What systems has Raviraj built from scratch?",
      ],
      relatedProjects: [],
    };
  }

  const top = ctx.evidence.slice(0, 3);
  const bullets = top.map((item) => {
    const clean = item.content
      .replace(/^##[^\n]*\n+/m, "")
      .replace(/\s+/g, " ")
      .trim();
    const snippet = clean.length > 220 ? `${clean.slice(0, 217)}...` : clean;
    return `- **${item.sectionHeading}**: ${snippet} [${item.sourceId}]`;
  });

  return {
    answer: `Based on Raviraj's documented portfolio records (running in local evidence fallback mode without a live LLM key):\n\n${bullets.join("\n")}`,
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
