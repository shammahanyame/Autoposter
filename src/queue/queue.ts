import { getDb } from "../db/db.js";
import { uuid, nowMs } from "../lib/util.js";
import { childLogger } from "../logging/logger.js";

const log = childLogger("queue");

export type JobStatus = "pending" | "running" | "done" | "failed" | "dead";

export interface Job {
  id: string;
  type: string;
  status: JobStatus;
  payload: unknown;
  attempts: number;
  maxAttempts: number;
  runAfter: number;
  leaseUntil: number | null;
  workerId: string | null;
  idempotencyKey: string | null;
  lastError: string | null;
  createdAt: number;
  updatedAt: number;
}

interface JobRow {
  id: string;
  type: string;
  status: string;
  payload: string;
  attempts: number;
  max_attempts: number;
  run_after: number;
  lease_until: number | null;
  worker_id: string | null;
  idempotency_key: string | null;
  last_error: string | null;
  created_at: number;
  updated_at: number;
}

function rowToJob(r: JobRow): Job {
  return {
    id: r.id,
    type: r.type,
    status: r.status as JobStatus,
    payload: JSON.parse(r.payload || "{}"),
    attempts: r.attempts,
    maxAttempts: r.max_attempts,
    runAfter: r.run_after,
    leaseUntil: r.lease_until,
    workerId: r.worker_id,
    idempotencyKey: r.idempotency_key,
    lastError: r.last_error,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export interface EnqueueOptions {
  idempotencyKey?: string;
  runAfter?: number;
  maxAttempts?: number;
}

export function enqueue(type: string, payload: unknown = {}, opts: EnqueueOptions = {}): string {
  const db = getDb();
  const id = uuid();
  const now = nowMs();
  const key = opts.idempotencyKey ?? null;
  if (key) {
    const existing = db.prepare("SELECT id FROM jobs WHERE idempotency_key = ?").get(key) as { id: string } | undefined;
    if (existing) return existing.id;
  }
  db.prepare(
    `INSERT INTO jobs (id,type,status,payload,attempts,max_attempts,run_after,idempotency_key,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
  ).run(id, type, "pending", JSON.stringify(payload), 0, opts.maxAttempts ?? 5, opts.runAfter ?? 0, key, now, now);
  return id;
}

export function claimNext(workerId: string, types?: string[]): Job | null {
  const db = getDb();
  const now = nowMs();
  const typeFilter = types && types.length ? `AND type IN (${types.map(() => "?").join(",")})` : "";
  const params: unknown[] = [now, now];
  if (types && types.length) params.push(...types);

  const tx = db.transaction(() => {
    const row = db
      .prepare(
        `SELECT * FROM jobs
         WHERE status IN ('pending','running')
           AND run_after <= ?
           AND (lease_until IS NULL OR lease_until < ?)
           ${typeFilter}
         ORDER BY run_after ASC, created_at ASC
         LIMIT 1`,
      )
      .get(...params) as JobRow | undefined;
    if (!row) return null;
    const leaseUntil = now + 5 * 60 * 1000;
    db.prepare(
      `UPDATE jobs SET status='running', attempts=attempts+1, lease_until=?, worker_id=?, updated_at=? WHERE id=?`,
    ).run(leaseUntil, workerId, now, row.id);
    const updated = db.prepare("SELECT * FROM jobs WHERE id=?").get(row.id) as JobRow;
    return rowToJob(updated);
  });
  return tx();
}

export function complete(jobId: string): void {
  const db = getDb();
  db.prepare("UPDATE jobs SET status='done', lease_until=NULL, worker_id=NULL, updated_at=? WHERE id=?").run(nowMs(), jobId);
}

export function fail(jobId: string, error: string, retry: boolean): void {
  const db = getDb();
  const row = db.prepare("SELECT attempts, max_attempts FROM jobs WHERE id=?").get(jobId) as { attempts: number; max_attempts: number };
  const now = nowMs();
  if (retry && row.attempts < row.max_attempts) {
    const backoff = Math.min(60_000 * Math.pow(2, row.attempts), 30 * 60 * 1000);
    db.prepare(
      "UPDATE jobs SET status='pending', last_error=?, run_after=?, lease_until=NULL, worker_id=NULL, updated_at=? WHERE id=?",
    ).run(error, now + backoff, now, jobId);
    log.warn({ jobId, attempts: row.attempts }, "job failed, scheduled retry");
  } else {
    db.prepare("UPDATE jobs SET status='dead', last_error=?, lease_until=NULL, worker_id=NULL, updated_at=? WHERE id=?").run(error, now, jobId);
    const job = db.prepare("SELECT type, payload FROM jobs WHERE id=?").get(jobId) as { type: string; payload: string };
    db.prepare(
      "INSERT INTO dead_letter (id, job_id, type, payload, error, created_at) VALUES (?,?,?,?,?,?)",
    ).run(uuid(), jobId, job.type, job.payload, error, now);
    log.error({ jobId }, "job moved to dead letter");
  }
}

export function queueStats(): { pending: number; running: number; done: number; dead: number } {
  const db = getDb();
  const counts = db.prepare("SELECT status, COUNT(*) as c FROM jobs GROUP BY status").all() as { status: string; c: number }[];
  const out = { pending: 0, running: 0, done: 0, dead: 0 };
  for (const c of counts) {
    if (c.status in out) (out as Record<string, number>)[c.status] = c.c;
  }
  return out;
}

export function listJobs(status?: JobStatus, limit = 50): Job[] {
  const db = getDb();
  const rows = (status
    ? db.prepare("SELECT * FROM jobs WHERE status=? ORDER BY created_at DESC LIMIT ?").all(status, limit)
    : db.prepare("SELECT * FROM jobs ORDER BY created_at DESC LIMIT ?").all(limit)) as JobRow[];
  return rows.map(rowToJob);
}
