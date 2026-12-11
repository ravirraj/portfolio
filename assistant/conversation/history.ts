import crypto from "node:crypto";
import type { ConversationTurnInput } from "../generation/prompt.ts";

export interface ConversationMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sourceIds?: string[];
  createdAt: string;
}

export interface HistoryBounds {
  maxMessages?: number;
  maxTokens?: number;
}

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export function boundConversationHistory(
  messages: ConversationMessage[],
  bounds: HistoryBounds = {},
): ConversationMessage[] {
  const maxMessages = bounds.maxMessages ?? 10;
  const maxTokens = bounds.maxTokens ?? 1600;

  const recent = messages.slice(-maxMessages);
  const kept: ConversationMessage[] = [];
  let tokenCount = 0;

  for (let i = recent.length - 1; i >= 0; i--) {
    const msg = recent[i];
    const msgTokens = estimateTokens(msg.content);
    if (tokenCount + msgTokens > maxTokens && kept.length > 0) {
      break;
    }
    kept.unshift(msg);
    tokenCount += msgTokens;
  }

  return kept;
}

export class ConversationHistory {
  private messages: ConversationMessage[] = [];
  private readonly maxMessages: number;
  private readonly maxTokens: number;

  constructor(
    initial: ConversationMessage[] = [],
    bounds: HistoryBounds = {},
  ) {
    this.maxMessages = bounds.maxMessages ?? 10;
    this.maxTokens = bounds.maxTokens ?? 1600;
    this.messages = boundConversationHistory(initial, {
      maxMessages: this.maxMessages,
      maxTokens: this.maxTokens,
    });
  }

  add(
    role: "user" | "assistant",
    content: string,
    sourceIds?: string[],
  ): ConversationMessage {
    const msg: ConversationMessage = {
      id: crypto.randomUUID(),
      role,
      content: content.trim(),
      ...(sourceIds && sourceIds.length > 0 ? { sourceIds } : {}),
      createdAt: new Date().toISOString(),
    };
    this.messages = boundConversationHistory([...this.messages, msg], {
      maxMessages: this.maxMessages,
      maxTokens: this.maxTokens,
    });
    return msg;
  }

  getMessages(): ConversationMessage[] {
    return [...this.messages];
  }

  toPromptTurns(): ConversationTurnInput[] {
    return this.messages.map((m) => ({
      role: m.role,
      content: m.content,
      sourceIds: m.sourceIds,
    }));
  }

  clear(): void {
    this.messages = [];
  }
}
