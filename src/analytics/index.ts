import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

// Post analytics result type
export interface PostAnalytics {
  postId: string;
  scriptHash: string;
  pillar: string;
  language: "en" | "fr" | "pcm";
  hook: string;
  cta: string;
  // Facebook API metrics (optional - may be undefined in dry-run)
  impressions?: number;
  reach?: number;
  reactions?: number;
  comments?: number;
  shares?: number;
  saves?: number;
  // Calculated metrics
  engagementRate?: number; // (reactions + comments + shares) / reach
  viralRate?: number; // viral impressions / impressions
  // Timing
  createdAt: number;
  lastChecked: number;
  // AI disclosure status
  isAiGenerated: boolean;
  // Provider used
  providerId: string;
}

// Daily summary type
export interface DailySummary {
  date: string; // YYYY-MM-DD
  postsPublished: number;
  totalReach: number;
  totalEngagement: number;
  avgEngagementRate: number;
  pillars: Record<string, number>; // pillar -> count
  languages: Record<string, number>; // language -> count
}

// Internal row type (with id)
type AnalyticsRow = PostAnalytics & { id: number };

// Analytics log file path
const LOG_PATH = "data/analytics-log.json";

/** Initialize analytics directory */
export function initAnalyticsDb(): void {
  try {
    fs.mkdirSync("data", { recursive: true });
  } catch {
    // Ignore - directory may already exist
  }
}

/** Record a published post's analytics */
export function recordPostAnalytics(analytics: Omit<PostAnalytics, "id">): void {
  try {
    fs.mkdirSync("data", { recursive: true });

    let existing: PostAnalytics[] = [];
    if (fs.existsSync(LOG_PATH)) {
      try {
        const data = fs.readFileSync(LOG_PATH, "utf8");
        existing = JSON.parse(data);
      } catch {
        existing = [];
      }
    }

    existing.push(analytics);
    fs.writeFileSync(LOG_PATH, JSON.stringify(existing, null, 2));
  } catch (err) {
    console.error("Failed to record analytics:", err);
  }
}

/** Get daily summary for a specific date (YYYY-MM-DD) */
export function getDailySummary(dateStr: string): DailySummary | null {
  try {
    if (!fs.existsSync(LOG_PATH)) return null;

    const data = JSON.parse(fs.readFileSync(LOG_PATH, "utf8")) as PostAnalytics[];
    const dayEntries = data.filter(
      (a) => new Date(a.createdAt).toISOString().startsWith(dateStr)
    );

    if (dayEntries.length === 0) return null;

    const reachValues = dayEntries.map((a) => a.reach ?? 0);
    const reactionValues = dayEntries.map((a) => a.reactions ?? 0);
    const commentValues = dayEntries.map((a) => a.comments ?? 0);
    const shareValues = dayEntries.map((a) => a.shares ?? 0);

    const totalReach = reachValues.reduce(
      (sum, val) => sum + val,
      0
    );

    const totalEngagement =
      (reactionValues.reduce(
        (sum, val) => sum + val,
        0
      ) +
        commentValues.reduce(
          (sum, val) => sum + val,
          0
        ) +
        shareValues.reduce(
          (sum, val) => sum + val,
          0
        )) / 3;

    const avgEngagementRate =
      dayEntries.length > 0 ? totalEngagement / dayEntries.length : 0;

    const pillars: Record<string, number> = {};
    const languages: Record<string, number> = {};

    dayEntries.forEach((a) => {
      pillars[a.pillar] = (pillars[a.pillar] || 0) + 1;
      languages[a.language] = (languages[a.language] || 0) + 1;
    });

    return {
      date: dateStr,
      postsPublished: dayEntries.length,
      totalReach: totalReach,
      totalEngagement: Math.round(totalEngagement),
      avgEngagementRate: Number(avgEngagementRate.toFixed(4)),
      pillars,
      languages,
    };
  } catch (err) {
    console.error("Failed to get daily summary:", err);
    return null;
  }
}

/** Get all recorded analytics */
export function getAllAnalytics(): PostAnalytics[] {
  try {
    if (!fs.existsSync(LOG_PATH)) return [];

    return JSON.parse(fs.readFileSync(LOG_PATH, "utf8"));
  } catch (err) {
    console.error("Failed to get all analytics:", err);
    return [];
  }
}

// Types are exported via the interface definitions above
