import type { LLMAdapter, LLMRequest, LLMResponse } from "./types.js";

export class GeminiAdapter implements LLMAdapter {
  id = "gemini";
  private modelOverride: string | undefined;
  constructor(model?: string) {
    this.modelOverride = model;
  }
  private getApiKey(): string | undefined {
    return process.env.GEMINI_API_KEY;
  }
  private getModel(): string {
    // gemini-2.0-flash was shut down 2026-06-01; recommended replacement is gemini-3.6-flash (see DECISIONS.md).
    return this.modelOverride ?? process.env.GEMINI_MODEL ?? "gemini-3.6-flash";
  }
  async isAvailable(): Promise<boolean> {
    return !!this.getApiKey();
  }
  async generate(req: LLMRequest): Promise<LLMResponse> {
    const apiKey = this.getApiKey();
    if (!apiKey) throw new Error("Gemini not configured");
    const model = this.getModel();
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
    const contents = req.messages.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: (m.role === "system" ? "SYSTEM: " : "") + m.content }],
    }));
    const body: any = { contents, generationConfig: { temperature: req.temperature ?? 0.7, maxOutputTokens: req.maxTokens ?? 1200 } };
    if (req.jsonMode) body.generationConfig.responseMimeType = "application/json";
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const json = await res.json();
    if (!res.ok) throw new Error(json?.error?.message ?? "gemini failed");
    const text = json?.candidates?.[0]?.content?.parts?.map((p: any) => p.text).join("") ?? "";
    return { text, provider: "gemini", model };
  }
}

export default GeminiAdapter;
