import { getDb } from "./db.js";
import { encrypt, decrypt } from "../lib/crypto.js";
import { nowMs } from "../lib/util.js";

export function setToken(key: string, value: string): void {
  const db = getDb();
  const enc = encrypt(value);
  const now = nowMs();
  db.prepare(
    "INSERT INTO tokens (key,value,updated_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
  ).run(key, enc, now);
}

export function getToken(key: string): string | null {
  const db = getDb();
  const row = db.prepare("SELECT value FROM tokens WHERE key=?").get(key) as { value: string } | undefined;
  if (!row) return null;
  try {
    return decrypt(row.value);
  } catch {
    return null;
  }
}

export function deleteToken(key: string): void {
  getDb().prepare("DELETE FROM tokens WHERE key=?").run(key);
}

export function hasToken(key: string): boolean {
  return getToken(key) !== null;
}
