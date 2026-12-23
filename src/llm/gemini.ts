import type { LLMAdapter, LLMRequest, LLMResponse } from "./types.js";

export class GeminiAdapter implements LLMAdapter {
  id = "gemini";
  private apiKey = process.env.GEMINI_API_KEY;
  private model = process.env.GEMINI_MODEL ?? "gemini-2.0-flash";
  async isAvailable(): Promise<boolean> {
    return !!this.apiKey;
  }
  async generate(req: LLMRequest): Promise<LLMResponse> {
    if (!this.apiKey) throw new Error("Gemini not configured");
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent?key=${this.apiKey}`;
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
    return { text, provider: "gemini", model: this.model };
  }
}
