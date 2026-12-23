import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { childLogger } from "../logging/logger.js";

const log = childLogger("db");

let db: Database.Database | null = null;

export function dataDir(): string {
  return process.env.DATA_DIR ?? "data";
}

export function dbPath(): string {
  return path.join(dataDir(), "kebay.db");
}

export function getDb(): Database.Database {
  if (db) return db;
  const dir = dataDir();
  fs.mkdirSync(dir, { recursive: true });
  db = new Database(dbPath());
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  migrate(db);
  return db;
}

export function migrate(database: Database.Database): void {
  const schemaPath = path.resolve("src/db/schema.sql");
  let sql: string;
  if (fs.existsSync(schemaPath)) {
    sql = fs.readFileSync(schemaPath, "utf8");
  } else {
    // fallback for built dist
    const alt = path.resolve("dist/db/schema.sql");
    sql = fs.readFileSync(alt, "utf8");
  }
  database.exec(sql);
  log.info("migrations applied");
}

export function closeDb(): void {
  if (db) {
    db.close();
    db = null;
  }
}
