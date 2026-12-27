import { describe, it, expect } from "vitest";
import { parseWindowMinutes, minutesOfDay, isInPostingWindow, canRunNow } from "../../src/scheduler/index.js";

describe("posting windows and gaps", () => {
  it("parses window minutes", () => {
    expect(parseWindowMinutes("07:00")).toBe(420);
    expect(parseWindowMinutes("12:30")).toBe(750);
  });

  it("detects posting window within tolerance", () => {
    const windows = [{ start: "07:00", weight: 1 }];
    expect(isInPostingWindow(420, windows, 15)).toBe(true);
    expect(isInPostingWindow(430, windows, 15)).toBe(true);
    expect(isInPostingWindow(500, windows, 15)).toBe(false);
  });

  it("enforces min gap", () => {
    const cfg = {
      timezone: "UTC",
      min_gap_minutes: 90,
      max_gap_minutes: 240,
      posting_windows: [{ start: "00:00", weight: 1 }],
    };
    const now = new Date("2026-01-01T00:05:00Z");
    const lastRun = now.getTime() - 30 * 60 * 1000; // 30 min ago
    expect(canRunNow(now, lastRun, cfg)).toBe(false);
  });

  it("allows within window when gap sufficient", () => {
    const cfg = {
      timezone: "UTC",
      min_gap_minutes: 90,
      max_gap_minutes: 240,
      posting_windows: [{ start: "00:00", weight: 1 }],
    };
    const now = new Date("2026-01-01T00:05:00Z");
    const lastRun = now.getTime() - 120 * 60 * 1000; // 120 min ago
    expect(canRunNow(now, lastRun, cfg)).toBe(true);
  });

  it("forces run after max gap", () => {
    const cfg = {
      timezone: "UTC",
      min_gap_minutes: 90,
      max_gap_minutes: 240,
      posting_windows: [{ start: "12:00", weight: 1 }],
    };
    const now = new Date("2026-01-01T00:05:00Z");
    const lastRun = now.getTime() - 300 * 60 * 1000; // 300 min ago >= 240
    expect(canRunNow(now, lastRun, cfg)).toBe(true);
  });

  it("minutesOfDay works", () => {
    const d = new Date("2026-01-01T07:30:00Z");
    expect(minutesOfDay(d, "UTC")).toBe(450);
  });
});
