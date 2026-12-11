import type {
  GenerationProviderId,
  GenerationRequest,
  GenerationResult,
  GenerationStreamChunk,
} from "./types.ts";

export interface GenerationProvider {
  readonly id: GenerationProviderId;
  readonly defaultModel: string;
  isConfigured(): boolean;
  generate(request: GenerationRequest): Promise<GenerationResult>;
  stream(request: GenerationRequest): AsyncIterable<GenerationStreamChunk>;
}
