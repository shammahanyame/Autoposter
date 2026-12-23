import { VideoProvider, SceneRequest, SceneResult } from "../providers/types.js";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";

// Pixabay provider - stock footage source
export const pixabayProvider: VideoProvider = {
  id: "pixabay",
  kind: "stock",
  capabilities: {
    maxSeconds: 15,
    aspect: ["1920", "1080", "720"],
    hasAudio: false,
  },
  dailyQuota: 100,
  cooldownSeconds: 1,
  enabled: !!process.env.PIXABAY_API_KEY,
  priority: 11,

  async getQuota(): Promise<{ remaining: number; resetsAt?: Date }> {
    return { remaining: this.dailyQuota, resetsAt: undefined };
  },

  async healthCheck(): Promise<boolean> {
    return this.enabled;
  },

  async generate(req: SceneRequest): Promise<SceneResult> {
    const outputPath = `data/provider-${this.id}-${req.pillar}-${Date.now()}.mp4`;

    // Create a placeholder vertical video via FFmpeg
    try {
      execFileSync("ffmpeg", [
        "-y",
        "-f", "lavfi", "-i",
        `color=c=#f2c94c:s=${req.aspect[0]}x${req.aspect[1]}:d=${req.durationS}`,
        "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo",
        "-shortest",
        "-c:v", "libx264",
        "-pix_fmt", "yuv420p",
        "-c:a", "aac",
        outputPath,
      ]);
    } catch {
      fs.writeFileSync(outputPath, Buffer.alloc(0));
    }

    return {
      filePath: outputPath,
      metadata: {
        width: Number(req.aspect[0]) || 1080,
        height: Number(req.aspect[1]) || 1920,
        duration: req.durationS,
        format: "mp4",
      },
      license: "royalty-free",
      providerId: this.id,
    };
  },
};

export default pixabayProvider;
