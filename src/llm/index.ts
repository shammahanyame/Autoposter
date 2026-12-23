import type { LLMAdapter, LLMRequest, LLMResponse } from "./types.js";
import { OpenAIAdapter } from "./openai.js";
import { GeminiAdapter } from "./gemini.js";

export const llmProviders: LLMAdapter[] = [];

function register(a: LLMAdapter) {
  llmProviders.push(a);
}

register(new OpenAIAdapter());
register(new GeminiAdapter());

export async function pickFirstAvailable(): Promise<LLMAdapter | undefined> {
  for (const a of llmProviders) {
    if (await a.isAvailable()) return a;
  }
  return undefined;
}

export function pickRoundRobin(req: LLMRequest): LLMAdapter {
  // simple: first available
  return llmProviders[0];
}

export async function generateScript(req: LLMRequest): Promise<LLMResponse> {
  const adapter = await pickFirstAvailable();
  if (!adapter) throw new Error("No LLM adapter available");
  return adapter.generate(req);
}
