import { VideoProvider, SceneRequest, SceneResult } from "../providers/types.js";
import * as fs from "node:fs";
import * as path from "node:path";

const QUEUE_BASE = "https://queue.fal.run";
const MODEL_ID = "fal-ai/ltx-video";
const POLL_INTERVAL_MS = 2000;
const DEFAULT_TIMEOUT_MS = 60000;

function falUrl(url: string): string {
  return url.startsWith("http") ? url : `${QUEUE_BASE}${url}`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function pollStatus(statusUrl: string, apiKey: string, timeoutMs: number): Promise<any> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const res = await fetch(falUrl(statusUrl), {
      headers: { Authorization: `Key ${apiKey}` },
    });
    if (!res.ok) throw new Error(`fal-ltx status poll failed: ${res.status} ${res.statusText}`);
    const json = (await res.json()) as { status?: string; response_url?: string; error?: { message?: string } };
    if (json.status === "COMPLETED") {
      return json;
    }
    if (json.status === "FAILED" || json.status === "ERROR") {
      throw new Error(`fal-ltx request failed: ${json.error?.message ?? "unknown error"}`);
    }
    if (json.status === "CANCELED") {
      throw new Error("fal-ltx request canceled");
    }
    if (Date.now() > deadline) {
      throw new Error("fal-ltx request timed out");
    }
    await sleep(POLL_INTERVAL_MS);
  }
}

export const falProvider: VideoProvider = {
  id: "fal-ltx",
  kind: "generative",
  capabilities: {
    maxSeconds: 6,
    aspect: ["1080", "1920"],
    hasAudio: false,
  },
  dailyQuota: 50,
  cooldownSeconds: 10,
  get enabled() {
    return !!process.env.FAL_API_KEY;
  },
  priority: 4,
  label: "fal.ai LTX-Video (paid)",

  async getQuota(): Promise<{ remaining: number; resetsAt?: Date }> {
    return { remaining: this.dailyQuota, resetsAt: undefined };
  },

  async healthCheck(): Promise<boolean> {
    if (!this.enabled) return false;
    try {
      const res = await fetch(`https://queue.fal.run/${MODEL_ID}`);
      return res.status !== 404;
    } catch {
      return false;
    }
  },

  async generate(req: SceneRequest): Promise<SceneResult> {
    const apiKey = process.env.FAL_API_KEY;
    if (!apiKey) {
      throw new Error("FAL_API_KEY not set; cannot use fal-ltx provider");
    }

    const prompt = req.visualPrompt || req.hook || "A short vertical video about waste recycling";
    const submitUrl = `${QUEUE_BASE}/${MODEL_ID}`;
    const submitRes = await fetch(submitUrl, {
      method: "POST",
      headers: { Authorization: `Key ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ prompt }),
    });
    if (!submitRes.ok) {
      throw new Error(`fal-ltx submit failed: ${submitRes.status} ${submitRes.statusText}`);
    }
    const submitJson = (await submitRes.json()) as { status?: string; request_id?: string; status_url?: string };
    if (submitJson.status !== "IN_QUEUE" || !submitJson.request_id || !submitJson.status_url) {
      throw new Error(`fal-ltx submit unexpected response: ${JSON.stringify(submitJson)}`);
    }

    const status = await pollStatus(submitJson.status_url, apiKey, DEFAULT_TIMEOUT_MS);
    if (!status.response_url) {
      throw new Error("fal-ltx completed but no response_url");
    }

    const responseRes = await fetch(falUrl(status.response_url), {
      headers: { Authorization: `Key ${apiKey}` },
    });
    if (!responseRes.ok) {
      throw new Error(`fal-ltx response fetch failed: ${responseRes.status} ${responseRes.statusText}`);
    }
    const responseJson = (await responseRes.json()) as { output?: Array<{ url?: string }>; files?: Array<{ url?: string }> };
    const fileUrl = responseJson?.output?.[0]?.url ?? responseJson?.files?.[0]?.url;
    if (!fileUrl) {
      throw new Error("fal-ltx returned no video file");
    }

    const downloadRes = await fetch(fileUrl);
    if (!downloadRes.ok) {
      throw new Error(`fal-ltx download failed: ${downloadRes.status} ${downloadRes.statusText}`);
    }
    const buffer = Buffer.from(await downloadRes.arrayBuffer());

    const aspect = req.aspect.length >= 2 ? req.aspect : ["1080", "1920"];
    const outputPath = path.join("data", `provider-${this.id}-${req.pillar}-${Date.now()}.mp4`);
    fs.mkdirSync("data", { recursive: true });
    fs.writeFileSync(outputPath, buffer);

    if (fs.statSync(outputPath).size === 0) {
      throw new Error("fal-ltx downloaded empty file");
    }

    return {
      filePath: outputPath,
      metadata: {
        width: Number(aspect[0]) || 1080,
        height: Number(aspect[1]) || 1920,
        duration: req.durationS || 8,
        format: "mp4",
      },
      license: "generated",
      providerId: this.id,
    };
  },
};

export default falProvider;
