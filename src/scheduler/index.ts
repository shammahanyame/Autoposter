import * as fs from "node:fs";
import * as path from "node:path";
import { generateWithFailover } from "../providers/router.js";
import { planContent } from "../pipeline/content-planner.js";
import { addAIDisclosure, addBranding } from "../assembler/index.js";
import { textToSpeech } from "../tts/index.js";
import { loadAppConfig } from "../config/loader.js";

// Kill switch file path
const KILL_SWITCH_FILE = "data/pause.signal";

// Check if system is paused
export function isPaused(): boolean {
  try {
    return fs.existsSync(KILL_SWITCH_FILE);
  } catch {
    return false;
  }
}

// Set kill switch state
export function setPaused(paused: boolean): void {
  if (paused) {
    fs.mkdirSync("data", { recursive: true });
    fs.writeFileSync(KILL_SWITCH_FILE, "");
  } else {
    if (fs.existsSync(KILL_SWITCH_FILE)) {
      fs.unlinkSync(KILL_SWITCH_FILE);
    }
  }
}

// Scheduler state interface
export interface SchedulerState {
  isRunning: boolean;
  lastRun: number;
  postsToday: number;
  maxPostsPerDay: number;
}

/** Load scheduler state from disk */
function loadState(): SchedulerState {
  try {
    const data = fs.readFileSync("data/scheduler-state.json", "utf8");
    return JSON.parse(data);
  } catch {
    return { isRunning: false, lastRun: 0, postsToday: 0, maxPostsPerDay: 6 };
  }
}

/** Save scheduler state to disk */
function saveState(state: SchedulerState): void {
  fs.mkdirSync("data", { recursive: true });
  fs.writeFileSync("data/scheduler-state.json", JSON.stringify(state));
}


export function parseWindowMinutes(start: string): number {
  const [h, m] = start.split(":").map((x) => parseInt(x, 10));
  return (h || 0) * 60 + (m || 0);
}

export function minutesOfDay(date: Date, tz: string): number {
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false });
  const parts = fmt.formatToParts(date);
  const h = parseInt(parts.find((p) => p.type === "hour")!.value, 10);
  const m = parseInt(parts.find((p) => p.type === "minute")!.value, 10);
  return h * 60 + m;
}

export function isInPostingWindow(nowMin: number, windows: { start: string; weight: number }[], tolerance = 15): boolean {
  return windows.some((w) => {
    const wMin = parseWindowMinutes(w.start);
    let diff = Math.abs(nowMin - wMin);
    if (diff > 720) diff = 1440 - diff;
    return diff <= tolerance;
  });
}

export function canRunNow(
  now: Date,
  lastRun: number,
  cfg: { min_gap_minutes: number; max_gap_minutes: number; posting_windows: { start: string; weight: number }[]; timezone: string },
  tolerance = 15,
): boolean {
  const gapMin = lastRun > 0 ? (now.getTime() - lastRun) / 60000 : Infinity;
  if (gapMin < cfg.min_gap_minutes) return false;
  if (cfg.max_gap_minutes > 0 && gapMin >= cfg.max_gap_minutes) return true;
  const nowMin = minutesOfDay(now, cfg.timezone);
  return isInPostingWindow(nowMin, cfg.posting_windows, tolerance);
}

/** Run one scheduler cycle - called by the main loop */
export async function runSchedulerCycle(
  maxPostsPerDay = 6
): Promise<{
  queued: number;
  published: number;
  skipped: number;
  state: SchedulerState;
}> {
  // Check kill switch first
  if (isPaused()) {
    return { queued: 0, published: 0, skipped: 0, state: loadState() };
  }

  // Load current state
  const state = loadState();

  // Check daily cap
  if (state.postsToday >= maxPostsPerDay) {
    return { queued: 0, published: 0, skipped: 0, state };
  }

  // Enforce posting windows and min/max gaps from app.yaml
  let appCfg: ReturnType<typeof loadAppConfig> | null = null;
  try { appCfg = loadAppConfig(); } catch { appCfg = null; }
  if (appCfg) {
    const now = new Date();
    if (!canRunNow(now, state.lastRun, appCfg)) {
      return { queued: 0, published: 0, skipped: 1, state };
    }
  }

  // Plan new content if needed
  // (queue management is handled externally; this just plans one cycle)

  try {
    const plan = await planContent();

    // plan is a single PlannerResult item
    // In a full system, we'd add this to the queue
    // For now, just update last run time
    state.lastRun = Date.now();
    saveState(state);
  } catch (err) {
    console.error("Scheduler error:", err);
  }

  return { queued: 0, published: 0, skipped: 0, state };
}

/** Toggle kill switch state */
export function togglePaused(): boolean {
  const currentlyPaused = isPaused();
  setPaused(!currentlyPaused);
  return !currentlyPaused;
}
