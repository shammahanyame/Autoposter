import { describe, it, expect, beforeEach } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { getDb, closeDb } from "../../src/db/db.js";
import { enqueue, claimNext, complete, fail, queueStats } from "../../src/queue/queue.js";

beforeEach(() => {
  process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "kebay-"));
  closeDb();
  getDb();
});

describe("queue", () => {
  it("enqueues and claims a job", () => {
    const id = enqueue("test", { a: 1 });
    expect(id).toBeTruthy();
    const job = claimNext("w1");
    expect(job).not.toBeNull();
    expect(job!.id).toBe(id);
    expect(job!.payload).toEqual({ a: 1 });
  });

  it("idempotency key prevents duplicate", () => {
    const k = "key-1";
    const a = enqueue("test", {}, { idempotencyKey: k });
    const b = enqueue("test", {}, { idempotencyKey: k });
    expect(a).toBe(b);
  });

  it("completes a job", () => {
    const id = enqueue("test");
    claimNext("w1");
    complete(id);
    expect(queueStats().done).toBe(1);
    expect(queueStats().pending).toBe(0);
  });

  it("moves to dead letter after max attempts", () => {
    const id = enqueue("test", {}, { maxAttempts: 1 });
    claimNext("w1");
    fail(id, "boom", true);
    const stats = queueStats();
    expect(stats.dead).toBe(1);
    expect(stats.pending).toBe(0);
  });

  it("fails permanently when retry=false", () => {
    const id = enqueue("test", {}, { maxAttempts: 5 });
    claimNext("w1");
    fail(id, "nope", false);
    expect(queueStats().dead).toBe(1);
  });
});
