import OpenAI from "openai";
import type { LLMAdapter, LLMRequest, LLMResponse } from "./types.js";

export class OpenAIAdapter implements LLMAdapter {
  id = "openai";
  private client: OpenAI | null = null;
  constructor(private model: string = process.env.OPENAI_MODEL ?? "gpt-4o-mini") {
    if (process.env.OPENAI_API_KEY) this.client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
  }
  async isAvailable(): Promise<boolean> {
    return !!this.client;
  }
  async generate(req: LLMRequest): Promise<LLMResponse> {
    if (!this.client) throw new Error("OpenAI not configured");
    const res = await this.client.chat.completions.create({
      model: this.model,
      messages: req.messages as any,
      temperature: req.temperature ?? 0.7,
      max_tokens: req.maxTokens ?? 1200,
      ...(req.jsonMode ? { response_format: { type: "json_object" } } : {}),
    });
    const text = res.choices[0]?.message?.content ?? "";
    return { text, provider: "openai", model: this.model, usage: { promptTokens: res.usage?.prompt_tokens, completionTokens: res.usage?.completion_tokens } };
  }
}
