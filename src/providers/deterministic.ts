import { VideoProvider, SceneRequest, SceneResult } from "../providers/types.js";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";

function sanitize(text: string): string {
  return text.replace(/[^\p{L}\p{N} ,.!?\-'\u00C0-\u024F]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60);
}

export const deterministicProvider: VideoProvider = {
  id: "deterministic",
  kind: "deterministic",
  capabilities: {
    maxSeconds: 60,
    aspect: ["1080", "1920"],
    hasAudio: true,
  },
  dailyQuota: 10000,
  cooldownSeconds: 0,
  enabled: true,
  priority: 99,

  async getQuota(): Promise<{ remaining: number; resetsAt?: Date }> {
    return { remaining: this.dailyQuota, resetsAt: undefined };
  },

  async healthCheck(): Promise<boolean> {
    try {
      execFileSync("ffmpeg", ["-version"], { stdio: "pipe" });
      return true;
    } catch {
      return false;
    }
  },

  async generate(req: SceneRequest): Promise<SceneResult> {
    const outputPath = `data/provider-${this.id}-${req.pillar}-${Date.now()}.mp4`;
    const dur = Math.max(5, Math.min(60, req.durationS || 15));
    const text = sanitize(req.hook || "Kebay").replace(/'/g, "\\'");
    const fontPath = "C\\:/Windows/Fonts/arial.ttf";
    const draw = `drawtext=text='${text}':fontfile='${fontPath}':fontsize=48:fontcolor=white:x=(w-text_w)/2:y=(h-text_h)/2`;

    try {
      execFileSync(
        "ffmpeg",
        [
          "-y",
          "-f", "lavfi", "-i", `color=c=0x0b1f14:s=1080x1920:d=${dur}:r=25`,
          "-f", "lavfi", "-i", `anullsrc=r=44100:cl=stereo`,
          "-vf", draw,
          "-shortest",
          "-c:v", "libx264",
          "-pix_fmt", "yuv420p",
          "-c:a", "aac",
          outputPath,
        ],
        { stdio: "pipe" },
      );
    } catch (e) {
      throw new Error(`deterministic provider failed: ${(e as Error).message}`);
    }

    return {
      filePath: outputPath,
      metadata: { width: 1080, height: 1920, duration: dur, format: "mp4" },
      license: "generated",
      providerId: this.id,
    };
  },
};

export default deterministicProvider;