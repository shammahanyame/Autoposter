export interface ScheduledJob {
  id: string;
  type: "publish" | "regenerate" | "analytics";
  script: string; // JSON string of script data
  scriptHash: string;
  pillar: string;
  language: "en" | "fr" | "pcm";
  cta: string;
  hooks: string;
  createdAt: number;
  retryCount: number;
  maxRetries: number;
}

export interface SchedulerState {
  isRunning: boolean;
  lastRun: number;
  postsToday: number;
  maxPostsPerDay: number;
  postsPerDay: number; // tracking per-day count
}

export interface SchedulerConfig {
  checkIntervalMs?: number;
  maxRetries?: number;
  maxPostsPerDay?: number;
  dailyCapResetHour?: number; // hour in local time when counter resets
}