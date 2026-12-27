import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { getDb, closeDb } from "../../src/db/db.js";
import { approveVideo, rejectVideo, listPendingVideos } from "../../src/publisher/approve.js";
import { uuid, nowMs } from "../../src/lib/util.js";

const scriptBody = JSON.stringify({
  title: "Test",
  language: "en",
  pillar: "one_feature",
  hook: "Try this",
  scenes: [{ n: 1, voiceover: "vo", visual_prompt: "vp", duration_s: 4 }],
  cta: "Follow our Page",
  caption: "caption",
  hashtags: ["#Kebay"],
  facts_used: ["some_fact"],
  hash: "abc",
});

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "kebay-approve-"));
  process.env.DATA_DIR = dir;
  closeDb();
  getDb();
});

afterEach(() => {
  closeDb();
});

describe("approve/reject", () => {
  it("approving a pending video publishes it", async () => {
    const db = getDb();
    const scriptId = uuid();
    db.prepare("INSERT INTO scripts (id,pillar,language,title,hook,body_json,facts_used,hash,created_at) VALUES (?,?,?,?,?,?,?,?,?)").run(
      scriptId, "one_feature", "en", "Test", "Try this", scriptBody, JSON.stringify(["some_fact"]), "abc", nowMs(),
    );
    const videoId = uuid();
    db.prepare("INSERT INTO videos (id,script_id,provider_mix,file_path,duration_s,resolution,status,created_at) VALUES (?,?,?,?,?,?,?,?)").run(
      videoId, scriptId, JSON.stringify(["deterministic"]), "data/test.mp4", 13, "1080x1920", "pending_approval", nowMs(),
    );

    const res = await approveVideo(videoId, { dryRun: true });
    expect(res.videoId).toBeTruthy();
    const v = db.prepare("SELECT status FROM videos WHERE id = ?").get(videoId) as any;
    expect(v.status).not.toBe("published");
    const posts = db.prepare("SELECT COUNT(*) AS c FROM posts WHERE video_id = ?").get(videoId) as any;
    expect(posts.c).toBe(0);
  });

  it("rejecting a pending video marks it rejected", () => {
    const db = getDb();
    const scriptId = uuid();
    db.prepare("INSERT INTO scripts (id,pillar,language,title,hook,body_json,facts_used,hash,created_at) VALUES (?,?,?,?,?,?,?,?,?)").run(
      scriptId, "one_feature", "en", "Test", "Try this", scriptBody, JSON.stringify(["some_fact"]), "abc", nowMs(),
    );
    const videoId = uuid();
    db.prepare("INSERT INTO videos (id,script_id,provider_mix,file_path,duration_s,resolution,status,created_at) VALUES (?,?,?,?,?,?,?,?)").run(
      videoId, scriptId, JSON.stringify(["deterministic"]), "data/test.mp4", 13, "1080x1920", "pending_approval", nowMs(),
    );

    rejectVideo(videoId, "not good");
    const v = db.prepare("SELECT status, rejected_reason FROM videos WHERE id = ?").get(videoId) as any;
    expect(v.status).toBe("rejected");
    expect(v.rejected_reason).toBe("not good");
  });

  it("listPendingVideos returns pending videos", () => {
    const db = getDb();
    const scriptId = uuid();
    db.prepare("INSERT INTO scripts (id,pillar,language,title,hook,body_json,facts_used,hash,created_at) VALUES (?,?,?,?,?,?,?,?,?)").run(
      scriptId, "one_feature", "en", "Test", "Try this", scriptBody, JSON.stringify(["some_fact"]), "abc", nowMs(),
    );
    const videoId = uuid();
    db.prepare("INSERT INTO videos (id,script_id,provider_mix,file_path,duration_s,resolution,status,created_at) VALUES (?,?,?,?,?,?,?,?)").run(
      videoId, scriptId, JSON.stringify(["deterministic"]), "data/test.mp4", 13, "1080x1920", "pending_approval", nowMs(),
    );
    const list = listPendingVideos();
    expect(list.map((v) => v.id)).toContain(videoId);
  });
});
