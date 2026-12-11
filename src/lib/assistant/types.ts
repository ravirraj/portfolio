export interface ValidatedSource {
  id: string;
  title: string;
  url: string;
  category: string;
  projectOrRepo?: string;
}

export type AssistantMessageStatus =
  | "answered"
  | "partial"
  | "insufficient"
  | "clarification"
  | "out_of_scope";

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: ValidatedSource[];
  status?: AssistantMessageStatus;
  relatedProjects?: string[];
  fallbackUsed?: boolean;
  interrupted?: boolean;
  error?: string;
  retryable?: boolean;
}

export type AssistantSseEvent =
  | {
      type: "meta";
      retrievalStrategy: string;
      intent: string;
    }
  | {
      type: "delta";
      delta: string;
    }
  | {
      type: "citations";
      sources: ValidatedSource[];
      status: AssistantMessageStatus;
      relatedProjects: string[];
    }
  | {
      type: "done";
      provider: string;
      model: string;
      failoverUsed?: boolean;
      fallbackUsed: boolean;
      latencyMs: number;
    }
  | {
      type: "error";
      code: string;
      message: string;
    };

export const MAX_ASSISTANT_MESSAGE_CHARS = 1000;
export const MAX_ASSISTANT_HISTORY_TURNS = 12;
