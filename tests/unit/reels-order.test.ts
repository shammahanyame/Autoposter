import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { getDb, closeDb } from "../../src/db/db.js";
import { setToken } from "../../src/db/tokens.js";
import { publishReel } from "../../src/facebook/client.js";

let dir: string;
let filePath: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "kebay-reels-"));
  process.env.DATA_DIR = dir;
  process.env.TOKEN_ENCRYPTION_KEY = "8836ccc089774dfbde8928d6a8b71a7727e43583420665dfddccf2ef0aadf38f";
  closeDb();
  getDb();
  setToken("facebook_page_id", "PAGE123");
  setToken("facebook_page_token", "TOKEN123");
  filePath = path.join(dir, "reel.mp4");
  writeFileSync(filePath, Buffer.alloc(100, 1));
});

afterEach(() => {
  closeDb();
  vi.unstubAllGlobals();
});

describe("publishReel order", () => {
  it("uploads, finishes, then polls status", async () => {
    const calls: string[] = [];
    const mockFetch = vi.fn(async (url: any, init?: any) => {
      const u = String(url);
      if (u.includes("video_reels") && (!init || init.method === "POST")) {
        const body = init?.body ? String(init.body) : "";
        if (body.includes('"upload_phase":"start"') || body.includes("upload_phase: \"start\"") || body.includes("upload_phase\":\"start\"")) {
          calls.push("start");
          return { ok: true, json: async () => ({ video_id: "VID1", upload_url: "https://rupload.facebook.com/video-upload/VID1" }) };
        }
        if (body.includes("finish")) {
          calls.push("finish");
          return { ok: true, json: async () => ({ success: true }) };
        }
      }
      if (u.includes("rupload.facebook.com")) {
        calls.push("upload");
        return { ok: true, text: async () => "", json: async () => ({ success: true }) };
      }
      if (u.includes("/VID1?") || u.includes("/VID1?fields")) {
        calls.push("status");
        return { ok: true, json: async () => ({ id: "VID1", status: { video_status: "ready", publishing_phase: { status: "completed", publish_status: "published" } } }) };
      }
      return { ok: true, json: async () => ({}) };
    });
    vi.stubGlobal("fetch", mockFetch);

    const res = await publishReel({ filePath, description: "desc", isAiGenerated: true, dryRun: false });
    expect(res.videoId).toBe("VID1");

    const finishIdx = calls.indexOf("finish");
    const statusIdx = calls.indexOf("status");
    expect(finishIdx).toBeGreaterThanOrEqual(0);
    expect(statusIdx).toBeGreaterThanOrEqual(0);
    expect(finishIdx).toBeLessThan(statusIdx);
  });
});
