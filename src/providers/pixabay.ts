import { VideoProvider, SceneRequest, SceneResult } from "../providers/types.js";
import * as fs from "node:fs";
import * as path from "node:path";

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
  get enabled() {
    return !!process.env.PIXABAY_API_KEY;
  },
  priority: 11,

  async getQuota(): Promise<{ remaining: number; resetsAt?: Date }> {
    return { remaining: this.dailyQuota, resetsAt: undefined };
  },

  async healthCheck(): Promise<boolean> {
    if (!this.enabled) return false;
    try {
      const res = await fetch(`https://pixabay.com/api/videos/?key=${process.env.PIXABAY_API_KEY}&q=test&per_page=1`);
      return res.ok;
    } catch {
      return false;
    }
  },

  async generate(req: SceneRequest): Promise<SceneResult> {
    const apiKey = process.env.PIXABAY_API_KEY;
    if (!apiKey) {
      throw new Error("PIXABAY_API_KEY not set; cannot use Pixabay provider");
    }

    const outputPath = path.join("data", `provider-pixabay-${req.pillar}-${Date.now()}.mp4`);
    fs.mkdirSync("data", { recursive: true });

    // Build search query from visual prompt
    const query = encodeURIComponent(req.visualPrompt.slice(0, 100) || "Cameroon waste recycling");
    const searchUrl = `https://pixabay.com/api/videos/?key=${apiKey}&q=${query}&video_type=film&orientation=vertical&per_page=5`;

    const searchRes = await fetch(searchUrl);
    if (!searchRes.ok) {
      throw new Error(`Pixabay search failed: ${searchRes.status} ${searchRes.statusText}`);
    }

    const json = await searchRes.json() as { hits?: any[] };
    const hits = json.hits ?? [];
    if (hits.length === 0) {
      throw new Error("Pixabay returned no videos for query");
    }

    // Pick a video file
    const hit = hits[0];
    const videos = hit.videos ?? {};
    const medium = videos.medium ?? videos.small ?? videos.large ?? videos.tiny;
    if (!medium || !medium.url) {
      throw new Error("Pixabay video has no downloadable file");
    }

    // Download the video
    const downloadRes = await fetch(medium.url);
    if (!downloadRes.ok) {
      throw new Error(`Pixabay download failed: ${downloadRes.status}`);
    }
    const buffer = Buffer.from(await downloadRes.arrayBuffer());
    fs.writeFileSync(outputPath, buffer);

    if (fs.statSync(outputPath).size === 0) {
      throw new Error("Pixabay downloaded empty file");
    }

    return {
      filePath: outputPath,
      metadata: {
        width: medium.width ?? 1080,
        height: medium.height ?? 1920,
        duration: hit.duration ?? req.durationS,
        format: "mp4",
      },
      license: "stock",
      providerId: this.id,
    };
  },
};

export default pixabayProvider;