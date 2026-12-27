import fs from "node:fs";
import { getPageId, getPageToken } from "./oauth.js";
import { childLogger } from "../logging/logger.js";

const log = childLogger("facebook-client");
const GRAPH = "https://graph.facebook.com";
const API_VERSION = "v27.0";

export interface PublishResult {
  videoId: string;
  postId?: string;
  url?: string;
}

export interface ReelPublishOptions {
  filePath: string;
  description: string;
  isAiGenerated?: boolean;
  thumbOffset?: number;
  dryRun?: boolean;
}

async function graphFetch(path: string, init?: RequestInit): Promise<any> {
  const res = await fetch(`${GRAPH}/${API_VERSION}${path}`, init);
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = (json as any)?.error?.message ?? res.statusText;
    const code = (json as any)?.error?.code;
    throw new FacebookError(err, code, res.status);
  }
  return json;
}

export class FacebookError extends Error {
  constructor(message: string, public code?: number, public status?: number) {
    super(message);
    this.name = "FacebookError";
  }
}

async function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

// Poll the reel status until Meta reports it is ready (or fails).
// The finish step must only run after the uploaded file is processed.
async function waitForReelProcessing(videoId: string, token: string, timeoutMs = 60000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const res = await fetch(`${GRAPH}/${API_VERSION}/${videoId}?fields=id,status&access_token=${encodeURIComponent(token)}`);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new FacebookError(`reel status check failed: ${res.status} ${res.statusText}`, undefined, res.status);
    }
    const status = json?.status ?? {};
    const videoStatus = status.video_status ?? status?.video_status;
    const publishingStatus = status?.publishing_phase?.status;
    const publishStatus = status?.publishing_phase?.publish_status;
    if (videoStatus === "ready" || publishingStatus === "completed" || publishStatus === "published") return;
    if (videoStatus === "error" || videoStatus === "upload_failed" || videoStatus === "expired") {
      throw new FacebookError(`reel processing failed: ${JSON.stringify(status)}`, undefined, res.status);
    }
    if (publishingStatus === "error") {
      throw new FacebookError(`reel publishing failed: ${JSON.stringify(status)}`, undefined, res.status);
    }
    if (Date.now() > deadline) {
      throw new FacebookError(`timed out waiting for reel ${videoId} to process`, undefined, undefined);
    }
    await sleep(2000);
  }
}

export async function healthCheck(): Promise<{ ok: boolean; reason?: string }> {
  const token = getPageToken();
  const pageId = getPageId();
  if (!token || !pageId) return { ok: false, reason: "not connected" };
  try {
    const res = await fetch(`${GRAPH}/${API_VERSION}/${pageId}?fields=id,name&access_token=${encodeURIComponent(token)}`);
    const json = await res.json();
    if (!res.ok || !json.id) return { ok: false, reason: json?.error?.message ?? "health check failed" };
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: (e as Error).message };
  }
}

export async function publishReel(opts: ReelPublishOptions): Promise<PublishResult> {
  if (opts.dryRun) {
    log.info({ filePath: opts.filePath }, "dry-run: skipping Facebook publish");
    return { videoId: `dryrun-${Date.now()}`, postId: "dryrun" };
  }
  const token = getPageToken();
  const pageId = getPageId();
  if (!token || !pageId) throw new Error("Facebook not connected");

  // Phase 1: start
  const startRes = await graphFetch(`/${pageId}/video_reels`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ upload_phase: "start", access_token: token }),
  });
  const videoId: string = startRes.video_id;
  const uploadUrl: string = startRes.upload_url;
  log.info({ videoId }, "reel upload session started");

  // Phase 2: upload bytes to rupload
  const stat = fs.statSync(opts.filePath);
  const fileBuffer = fs.readFileSync(opts.filePath);
  const uploadRes = await fetch(`https://${uploadUrl.replace(/^https?:\/\//, "")}`, {
    method: "POST",
    headers: {
      Authorization: `OAuth ${token}`,
      "Content-Type": "application/octet-stream",
      offset: "0",
      file_size: String(stat.size),
    },
    body: fileBuffer,
  });
  if (!uploadRes.ok) {
    const text = await uploadRes.text();
    throw new FacebookError(`upload failed: ${text}`, undefined, uploadRes.status);
  }

  // Phase 3: finish & publish
  const finishBody: Record<string, unknown> = {
    upload_phase: "finish",
    video_id: videoId,
    video_state: "PUBLISHED",
    description: opts.description,
    access_token: token,
  };
  if (opts.isAiGenerated) finishBody.is_ai_generated = true;
  if (opts.thumbOffset !== undefined) finishBody.thumb_offset = opts.thumbOffset;

  await graphFetch(`/${pageId}/video_reels`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(finishBody),
  });

  // After publishing, poll until Meta finishes processing/publishing.
  await waitForReelProcessing(videoId, token);

  // Read back the published reel id
  let postId: string | undefined;
  try {
    const r = await fetch(`${GRAPH}/${API_VERSION}/${videoId}?fields=id,status&access_token=${encodeURIComponent(token)}`);
    const j = await r.json();
    postId = j.id ?? videoId;
  } catch {
    postId = videoId;
  }

  log.info({ videoId, postId }, "reel published");
  return { videoId, postId };
}

export async function publishPageVideoFallback(opts: ReelPublishOptions): Promise<PublishResult> {
  // Standard Page video post fallback
  const token = getPageToken();
  const pageId = getPageId();
  if (!token || !pageId) throw new Error("Facebook not connected");
  if (opts.dryRun) {
    return { videoId: `dryrun-${Date.now()}`, postId: "dryrun" };
  }
  const form = new FormData();
  const blob = new Blob([fs.readFileSync(opts.filePath)], { type: "video/mp4" });
  form.append("file", blob, "video.mp4");
  form.append("description", opts.description);
  form.append("access_token", token);
  const res = await fetch(`${GRAPH}/${API_VERSION}/${pageId}/videos`, { method: "POST", body: form });
  const json = await res.json();
  if (!res.ok) throw new FacebookError(json?.error?.message ?? "video post failed", json?.error?.code, res.status);
  return { videoId: json.id, postId: json.id };
}
