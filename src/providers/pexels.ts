import { VideoProvider, SceneRequest, SceneResult } from "../providers/types.js";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

export const pexelsProvider: VideoProvider = {
  id: "pexels",
  kind: "stock",
  capabilities: {
    maxSeconds: 15,
    aspect: ["1920", "1080", "720"],
    hasAudio: false,
  },
  dailyQuota: 200,
  cooldownSeconds: 1,
  get enabled() {
    return !!process.env.PEXELS_API_KEY;
  },
  priority: 10,

  async getQuota(): Promise<{ remaining: number; resetsAt?: Date }> {
    return { remaining: this.dailyQuota, resetsAt: undefined };
  },

  async healthCheck(): Promise<boolean> {
    if (!this.enabled) return false;
    try {
      const res = await fetch("https://api.pexels.com/v1/videos/search?query=test&per_page=1", {
        headers: { Authorization: process.env.PEXELS_API_KEY! },
      });
      return res.ok;
    } catch {
      return false;
    }
  },

  async generate(req: SceneRequest): Promise<SceneResult> {
    const apiKey = process.env.PEXELS_API_KEY;
    if (!apiKey) {
      throw new Error("PEXELS_API_KEY not set; cannot use Pexels provider");
    }

    const outputPath = path.join("data", `provider-pexels-${req.pillar}-${Date.now()}.mp4`);
    fs.mkdirSync("data", { recursive: true });

    // Build search query from visual prompt
    const query = encodeURIComponent(req.visualPrompt.slice(0, 100) || "Cameroon waste recycling");
    const searchUrl = `https://api.pexels.com/videos/search?query=${query}&orientation=portrait&per_page=5`;

    const searchRes = await fetch(searchUrl, {
      headers: { Authorization: apiKey },
    });
    if (!searchRes.ok) {
      throw new Error(`Pexels search failed: ${searchRes.status} ${searchRes.statusText}`);
    }

    const json = await searchRes.json() as { videos?: any[] };
    const videos = json.videos ?? [];
    if (videos.length === 0) {
      throw new Error("Pexels returned no videos for query");
    }

    // Pick a video file with appropriate resolution
    const video = videos[0];
    const videoFiles = video.video_files ?? [];
    const hdFile = videoFiles.find((f: any) => f.quality === "hd" && f.width >= 1080) ||
      videoFiles.find((f: any) => f.quality === "sd") ||
      videoFiles[0];

    if (!hdFile || !hdFile.link) {
      throw new Error("Pexels video has no downloadable file");
    }

    // Download the video
    const downloadRes = await fetch(hdFile.link);
    if (!downloadRes.ok) {
      throw new Error(`Pexels download failed: ${downloadRes.status}`);
    }
    const buffer = Buffer.from(await downloadRes.arrayBuffer());
    fs.writeFileSync(outputPath, buffer);

    if (fs.statSync(outputPath).size === 0) {
      throw new Error("Pexels downloaded empty file");
    }

    return {
      filePath: outputPath,
      metadata: {
        width: hdFile.width ?? 1080,
        height: hdFile.height ?? 1920,
        duration: video.duration ?? req.durationS,
        format: "mp4",
      },
      license: "stock",
      providerId: this.id,
    };
  },
};

export default pexelsProvider;