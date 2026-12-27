import dotenv from "dotenv";
dotenv.config();
import fs from "node:fs";
import path from "node:path";
import { getDb, closeDb } from "./db/db.js";
import { childLogger } from "./logging/logger.js";
import { isPaused, setPaused } from "./scheduler/index.js";
import { planContent } from "./pipeline/content-planner.js";
import { loadAppConfig } from "./config/loader.js";
import {
  generateScriptFromPrompt,
  generateFallbackScript,
  systemPrompt,
  type ScriptData,
} from "./pipeline/script-generator.js";
import { generateWithFailover } from "./providers/router.js";
import type { SceneRequest } from "./providers/types.js";
import { textToSpeech } from "./tts/index.js";
import { assembleVideo, addAIDisclosure } from "./assembler/index.js";
import { validateVideo } from "./quality/index.js";
import { publishVideo } from "./publisher/index.js";
import { uuid, nowMs, sha256 } from "./lib/util.js";

const log = childLogger("index");

const MEDIA_DIR = path.join("data", "media");
const STATE_FILE = path.join("data", "scheduler-state.json");

interface RunState {
  date: string; // YYYY-MM-DD
  postsToday: number;
  maxPostsPerDay: number;
}

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function loadState(): RunState {
  try {
    const raw = fs.readFileSync(STATE_FILE, "utf8");
    const s = JSON.parse(raw) as RunState;
    if (s.date !== todayStr()) {
      return { date: todayStr(), postsToday: 0, maxPostsPerDay: s.maxPostsPerDay ?? 6 };
    }
    return s;
  } catch {
    return { date: todayStr(), postsToday: 0, maxPostsPerDay: 6 };
  }
}

function saveState(s: RunState): void {
  fs.mkdirSync("data", { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2));
}

function ensureMediaDir(): void {
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
}

async function runOneCycle(): Promise<{ ok: boolean; reason?: string }> {
  if (isPaused()) {
    log.info("system paused (kill switch); skipping cycle");
    return { ok: false, reason: "paused" };
  }

  const appMax = Number(process.env.MAX_POSTS_PER_DAY ?? 0) || 6;
  const state = loadState();
  const maxPosts = state.maxPostsPerDay || appMax;
  if (state.postsToday >= maxPosts) {
    log.info({ postsToday: state.postsToday, maxPosts }, "daily cap reached; skipping");
    return { ok: false, reason: "daily_cap" };
  }

  ensureMediaDir();
  const db = getDb();

  // 1. Plan
  const plan = await planContent();
  log.info({ pillar: plan.pillar, language: plan.language }, "planned content");

  // 2. Generate script (LLM with fallback)
  let script: ScriptData;
  const prompt = `Plan: pillar=${plan.pillar}, language=${plan.language}, format=${plan.format}, hook seed="${plan.hook}", cta=${plan.cta}, title seed="${plan.title}". Generate a full script JSON.`;
  try {
    script = await generateScriptFromPrompt(prompt, { systemPrompt: await systemPrompt() });
  } catch (err) {
    log.warn({ err: (err as Error).message }, "LLM script generation failed; using fallback");
    script = await generateFallbackScript({
      pillar: plan.pillar,
      language: plan.language,
      hook: plan.hook,
      cta: plan.cta,
      title: plan.title,
    });
  }

  // 3. Duplicate check
  const hash = script.hash ?? sha256(JSON.stringify(script));
  script.hash = hash;
  const existing = db.prepare("SELECT id FROM scripts WHERE hash = ?").get(hash) as { id: string } | undefined;
  if (existing) {
    log.info({ hash }, "duplicate script; skipping cycle");
    return { ok: false, reason: "duplicate" };
  }

  // Save script
  const scriptId = uuid();
  db.prepare(
    "INSERT INTO scripts (id,pillar,language,title,hook,body_json,facts_used,hash,created_at) VALUES (?,?,?,?,?,?,?,?,?)",
  ).run(
    scriptId,
    script.pillar,
    script.language,
    script.title,
    script.hook,
    JSON.stringify(script),
    JSON.stringify(script.facts_used),
    hash,
    nowMs(),
  );

  // 4. Generate video clip(s) - one per scene for different footage
  const totalDur = Math.max(15, Math.min(60, script.scenes.reduce((s, sc) => s + (sc.duration_s || 4), 0)));
  const clipPaths: string[] = [];
  let providerId = "deterministic";
  for (const sc of script.scenes) {
    const sceneReq: SceneRequest = {
      pillar: script.pillar,
      language: script.language,
      hook: script.hook,
      visualPrompt: sc.visual_prompt ?? script.hook,
      durationS: sc.duration_s && sc.duration_s > 0 ? sc.duration_s : 4,
      cta: script.cta,
      aspect: ["1080", "1920"],
    };
    const gen = await generateWithFailover(sceneReq);
    if (!gen.result) {
      throw new Error("video generation returned no result");
    }
    clipPaths.push(gen.result.filePath);
    providerId = gen.result.providerId;
    validateVideo(gen.result.filePath);
  }
  if (clipPaths.length === 0) {
    throw new Error("no scene clips generated");
  }
  const clipPath = clipPaths[0];

  // 5. Voiceover
  const voiceoverText = script.scenes.map((s) => s.voiceover).join(" ");
  const voiceoverPath = path.join(MEDIA_DIR, `vo_${scriptId}.mp3`);
  const voice = script.language === "fr" ? "fr" : script.language === "pcm" ? "pcm" : "en";
  await textToSpeech({ text: voiceoverText, voice: voice as any, outputPath: voiceoverPath });
  if (!fs.existsSync(voiceoverPath) || fs.statSync(voiceoverPath).size === 0) {
    throw new Error(`Voiceover file missing or empty: ${voiceoverPath}`);
  }

  // 6. Assemble + brand + AI disclosure
  const brandedPath = path.join(MEDIA_DIR, `branded_${scriptId}.mp4`);
  const finalPath = path.join(MEDIA_DIR, `final_${scriptId}.mp4`);
  await assembleVideo({ clipPath, clipPaths, voiceoverPath, hook: script.hook, cta: script.cta, outputPath: brandedPath, scenes: script.scenes });
  await addAIDisclosure(brandedPath, finalPath);
  // Quality gate: the final video must have video + audio, 1080x1920, non-zero duration
  validateVideo(finalPath, { requireAudio: true, expectedWidth: 1080, expectedHeight: 1920, minDuration: 15 });

  const appCfg = loadAppConfig();
  const approvalRequired = appCfg.approval_required && !appCfg.full_auto;

  // Save video record
  const videoId = uuid();
  const initialStatus = approvalRequired ? "pending_approval" : "ready";
  db.prepare(
    "INSERT INTO videos (id,script_id,provider_mix,file_path,duration_s,resolution,status,created_at) VALUES (?,?,?,?,?,?,?,?)",
  ).run(videoId, scriptId, JSON.stringify([providerId]), finalPath, totalDur, "1080x1920", initialStatus, nowMs());

  // 7. Publish (only if approval not required)
  if (approvalRequired) {
    log.info({ videoId }, "approval required; skipping publish until approved");
    return { ok: true, reason: "pending_approval" } as any;
  }

  const dryRun = (process.env.DRY_RUN !== "false") || appCfg.dry_run;
  const pub = await publishVideo({
    filePath: finalPath,
    script,
    scriptHash: hash,
    providerId,
    pillar: script.pillar,
    isAiGenerated: true,
    dryRun,
  });

  db.prepare(
    "INSERT INTO posts (id,video_id,platform,post_id,status,published_at,created_at) VALUES (?,?,?,?,?,?,?)",
  ).run(uuid(), videoId, "facebook", pub.postId ?? pub.videoId, "published", nowMs(), nowMs());

  // 8. Update state
  state.postsToday += 1;
  state.date = todayStr();
  saveState(state);

  log.info({ videoId, postId: pub.postId, dryRun, postsToday: state.postsToday }, "cycle complete");
  return { ok: true };
}

async function main(): Promise<void> {
  getDb();
  const once = process.argv.includes("--once");
  const intervalMin = Number(process.env.CYCLE_INTERVAL_MINUTES ?? 10);
  log.info({ once, intervalMin, dryRun: process.env.DRY_RUN !== "false" }, "autoposter starting");

  // graceful shutdown
  const shutdown = () => {
    log.info("shutting down");
    closeDb();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  if (once) {
    try {
      await runOneCycle();
    } catch (e) {
      log.error({ err: (e as Error).message, stack: (e as Error).stack }, "cycle failed");
      process.exitCode = 1;
    } finally {
      closeDb();
    }
    return;
  }

  // loop
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      await runOneCycle();
    } catch (e) {
      log.error({ err: (e as Error).message, stack: (e as Error).stack }, "cycle failed");
    }
    if (isPaused()) {
      await new Promise((r) => setTimeout(r, 60_000));
      continue;
    }
    await new Promise((r) => setTimeout(r, intervalMin * 60 * 1000));
  }
}

main().catch((e) => {
  log.error(e);
  process.exit(1);
});
