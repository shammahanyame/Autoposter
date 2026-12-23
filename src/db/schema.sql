-- jobs queue
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  payload TEXT NOT NULL DEFAULT '{}',
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  run_after INTEGER NOT NULL DEFAULT 0,
  lease_until INTEGER,
  worker_id TEXT,
  idempotency_key TEXT UNIQUE,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_jobs_status_runafter ON jobs(status, run_after);
CREATE INDEX IF NOT EXISTS idx_jobs_type ON jobs(type);

-- dead letter
CREATE TABLE IF NOT EXISTS dead_letter (
  id TEXT PRIMARY KEY,
  job_id TEXT NOT NULL,
  type TEXT NOT NULL,
  payload TEXT NOT NULL,
  error TEXT,
  created_at INTEGER NOT NULL
);

-- scripts
CREATE TABLE IF NOT EXISTS scripts (
  id TEXT PRIMARY KEY,
  pillar TEXT NOT NULL,
  language TEXT NOT NULL,
  title TEXT NOT NULL,
  hook TEXT NOT NULL,
  body_json TEXT NOT NULL,
  facts_used TEXT NOT NULL DEFAULT '[]',
  hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_scripts_hash ON scripts(hash);

-- videos
CREATE TABLE IF NOT EXISTS videos (
  id TEXT PRIMARY KEY,
  script_id TEXT NOT NULL,
  provider_mix TEXT NOT NULL DEFAULT '[]',
  file_path TEXT NOT NULL,
  thumbnail_path TEXT,
  duration_s REAL,
  resolution TEXT,
  phash TEXT,
  status TEXT NOT NULL DEFAULT 'ready',
  rejected_reason TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(script_id) REFERENCES scripts(id)
);

-- posts
CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY,
  video_id TEXT NOT NULL,
  platform TEXT NOT NULL DEFAULT 'facebook',
  post_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  idempotency_key TEXT UNIQUE,
  error TEXT,
  published_at INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY(video_id) REFERENCES videos(id)
);

-- analytics
CREATE TABLE IF NOT EXISTS analytics (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  metric TEXT NOT NULL,
  value REAL NOT NULL,
  recorded_at INTEGER NOT NULL
);

-- provider health/quota
CREATE TABLE IF NOT EXISTS provider_state (
  id TEXT PRIMARY KEY,
  remaining INTEGER NOT NULL DEFAULT 0,
  resets_at INTEGER,
  health_score REAL NOT NULL DEFAULT 1.0,
  cooldown_until INTEGER,
  last_check INTEGER,
  last_error TEXT
);

-- tokens (encrypted)
CREATE TABLE IF NOT EXISTS tokens (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- content calendar / planner state
CREATE TABLE IF NOT EXISTS planner_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- settings (runtime toggles)
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- next-run schedule
CREATE TABLE IF NOT EXISTS schedule (
  id TEXT PRIMARY KEY,
  job_type TEXT NOT NULL,
  next_run INTEGER NOT NULL,
  last_run INTEGER
);

-- audit log
CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  action TEXT NOT NULL,
  actor TEXT,
  detail TEXT,
  created_at INTEGER NOT NULL
);
