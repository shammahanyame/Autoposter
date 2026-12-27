import { getDb } from "../db/db.js";
import { publishVideo } from "./index.js";
import type { ScriptData } from "../pipeline/script-generator.js";
import { uuid, nowMs } from "../lib/util.js";
import { childLogger } from "../logging/logger.js";

const log = childLogger("publisher-approve");

export interface PendingVideo {
  id: string;
  script_id: string;
  file_path: string;
  status: string;
  created_at: number;
}

export function listPendingVideos(): PendingVideo[] {
  const db = getDb();
  return db
    .prepare("SELECT id, script_id, file_path, status, created_at FROM videos WHERE status = 'pending_approval' ORDER BY created_at ASC")
    .all() as PendingVideo[];
}

export async function approveVideo(
  videoId: string,
  opts: { dryRun?: boolean } = {},
): Promise<{ videoId: string; postId?: string }> {
  const db = getDb();
  const video = db.prepare("SELECT * FROM videos WHERE id = ?").get(videoId) as any;
  if (!video) throw new Error(`video not found: ${videoId}`);
  if (video.status !== "pending_approval")
    throw new Error(`video not pending approval: ${videoId} (${video.status})`);

  const scriptRow = db.prepare("SELECT * FROM scripts WHERE id = ?").get(video.script_id) as any;
  if (!scriptRow) throw new Error(`script not found for video: ${videoId}`);

  const script = JSON.parse(scriptRow.body_json) as ScriptData;
  const providerMix = JSON.parse(video.provider_mix || "[]") as string[];
  const providerId = providerMix[0] ?? "deterministic";

  const dryRun = opts.dryRun ?? (process.env.DRY_RUN !== "false");
  const result = await publishVideo({
    filePath: video.file_path,
    script,
    scriptHash: scriptRow.hash,
    providerId,
    pillar: script.pillar,
    isAiGenerated: true,
    dryRun,
  });

  if (dryRun) {
    // Dry-run approval must not mark the video as published.
    db.prepare("UPDATE videos SET status = ? WHERE id = ?").run("approved", videoId);
    log.info({ videoId }, "video approved (dry run; not published)");
    return result;
  }

  db.prepare(
    "INSERT INTO posts (id, video_id, platform, post_id, status, published_at, created_at) VALUES (?,?,?,?,?,?,?)",
  ).run(uuid(), videoId, "facebook", result.postId ?? result.videoId, "published", nowMs(), nowMs());

  db.prepare("UPDATE videos SET status = ? WHERE id = ?").run("published", videoId);
  log.info({ videoId, postId: result.postId }, "video approved and published");
  return result;
}

export function rejectVideo(videoId: string, reason: string = "rejected by owner"): void {
  const db = getDb();
  const video = db.prepare("SELECT id, status FROM videos WHERE id = ?").get(videoId) as any;
  if (!video) throw new Error(`video not found: ${videoId}`);
  db.prepare("UPDATE videos SET status = ?, rejected_reason = ? WHERE id = ?").run("rejected", reason, videoId);
  log.info({ videoId, reason }, "video rejected");
}
