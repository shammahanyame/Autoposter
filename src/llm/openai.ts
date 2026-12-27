import OpenAI from "openai";
import type { LLMAdapter, LLMRequest, LLMResponse } from "./types.js";

export class OpenAIAdapter implements LLMAdapter {
  id = "openai";
  private modelOverride: string | undefined;
  constructor(model?: string) {
    this.modelOverride = model;
  }
  private getApiKey(): string | undefined {
    return process.env.OPENAI_API_KEY;
  }
  private getModel(): string {
    return this.modelOverride ?? process.env.OPENAI_MODEL ?? "gpt-4o-mini";
  }
  async isAvailable(): Promise<boolean> {
    return !!this.getApiKey();
  }
  async generate(req: LLMRequest): Promise<LLMResponse> {
    const apiKey = this.getApiKey();
    if (!apiKey) throw new Error("OpenAI not configured");
    const client = new OpenAI({ apiKey });
    const model = this.getModel();
    const res = await client.chat.completions.create({
      model,
      messages: req.messages as any,
      temperature: req.temperature ?? 0.7,
      max_tokens: req.maxTokens ?? 1200,
      ...(req.jsonMode ? { response_format: { type: "json_object" } } : {}),
    });
    const text = res.choices[0]?.message?.content ?? "";
    return { text, provider: "openai", model, usage: { promptTokens: res.usage?.prompt_tokens, completionTokens: res.usage?.completion_tokens } };
  }
}

export default OpenAIAdapter;
