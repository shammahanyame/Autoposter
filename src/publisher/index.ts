import { publishReel } from "../facebook/client.js";
import * as analytics from "../analytics/index.js";
import { childLogger } from "../logging/logger.js";
import type { ScriptData } from "../pipeline/script-generator.js";

const log = childLogger("publisher");

export interface PublishVideoOptions {
  filePath: string;
  script: ScriptData;
  scriptHash: string;
  providerId: string;
  pillar: string;
  isAiGenerated?: boolean;
  dryRun?: boolean;
}

export async function publishVideo(opts: PublishVideoOptions): Promise<{ videoId: string; postId?: string }> {
  const dryRun = opts.dryRun ?? (process.env.DRY_RUN !== "false");
  const description = `${opts.script.caption}\n\n${opts.script.hashtags.join(" ")}`.trim();
  const res = await publishReel({
    filePath: opts.filePath,
    description,
    isAiGenerated: opts.isAiGenerated ?? true,
    dryRun,
  });
  try {
    analytics.recordPostAnalytics({
      postId: res.postId ?? res.videoId,
      scriptHash: opts.scriptHash,
      pillar: opts.pillar,
      language: opts.script.language,
      hook: opts.script.hook,
      cta: opts.script.cta,
      isAiGenerated: opts.isAiGenerated ?? true,
      providerId: opts.providerId,
      createdAt: Date.now(),
      lastChecked: Date.now(),
    });
  } catch (e) {
    log.warn({ err: (e as Error).message }, "analytics record failed");
  }
  return { videoId: res.videoId, postId: res.postId };
}
