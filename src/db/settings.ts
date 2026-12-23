import { getDb } from "./db.js";
import { nowMs } from "../lib/util.js";

export function setSetting(key: string, value: unknown): void {
  getDb()
    .prepare("INSERT INTO settings (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at")
    .run(key, JSON.stringify(value), nowMs());
}

export function getSetting<T = unknown>(key: string, fallback?: T): T {
  const row = getDb().prepare("SELECT value FROM settings WHERE key=?").get(key) as { value: string } | undefined;
  if (!row) return fallback as T;
  try {
    return JSON.parse(row.value) as T;
  } catch {
    return fallback as T;
  }
}
