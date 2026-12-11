-- TARGET DATABASE: hw-grading-2027sp (apply migrate_290.sql's statements to this database only)

-- HW Signing v2 Worker 2.9.0 migration: friction-based
-- resubmission control.
--
-- Apply to EACH semester database (hw-grading AND
-- hw-grading-2027sp) before deploying Worker 2.9.0:
--   wrangler d1 execute hw-grading --remote --file=migrate_290.sql
--   wrangler d1 execute hw-grading-2027sp --remote --file=migrate_290.sql
-- Per-database copies of this file, with the target named in the
-- header, are kept beside it as migrate_290_hw-grading.sql and
-- migrate_290_hw-grading-2027sp.sql; the statements are identical.
--
-- What it does:
--   1. Adds jobs.run_id (the page's per-transcription run
--      identifier) and backfills existing rows to the empty
--      string — the value the Worker stores for a submission
--      that carries no identifier — so the handler's dedup
--      lookup and the step-4 index treat pre-2.9.0 jobs exactly
--      like identifier-less submissions (SQLite NULLs would
--      compare distinct from every value and silently exempt
--      existing jobs from dedup).
--   2. Creates spent_tokens (proof-of-work replay record) and
--      job_creation_counts (per-package daily creation ceiling).
--   3. Drops the jobs_one_final index (the one-final rule is
--      eliminated in 2.9.0) and the 2.6.0 jobs_one_per_recording
--      index on (pkg, audio_sha256).
--   4. Creates the replacement dedup backstop: one live job per
--      (pkg, audio_sha256, transcript_sha256, run_id).
--
-- Re-run safety: the ALTER in step 1 has no IF NOT EXISTS form
-- in SQLite, and it is the first statement in the file, so
-- re-running this file on an already-migrated database fails at
-- step 1, before any DROP has executed — a re-run can never
-- strip the step-4 unique index and then fail (the failure mode
-- of the original ordering, in which the DROPs came first).
-- Every later statement is IF EXISTS / IF NOT EXISTS or an
-- idempotent UPDATE, and the step-3 DROP of
-- jobs_one_per_recording sits immediately before the step-4
-- CREATE UNIQUE INDEX that replaces it, so the only failure
-- that can intervene between the drop and the recreation is the
-- CREATE itself. To re-run after a partial application, delete
-- the ALTER line first.
--
-- Step 4 can fail if the database already holds two live jobs
-- that agree on all four values (possible only for jobs created
-- before 2.9.0 with identical transcripts under one recording,
-- which the pre-2.9.0 dedup answered as duplicates rather than
-- creating — so in practice no such pair exists). If it fails,
-- the Worker still enforces dedup in its handler; create the
-- index once the older of the pair expires.

ALTER TABLE jobs ADD COLUMN run_id TEXT;
UPDATE jobs SET run_id = '' WHERE run_id IS NULL;
CREATE TABLE IF NOT EXISTS spent_tokens (
  token_key TEXT PRIMARY KEY,
  bucket INTEGER,
  created_at TEXT
);
CREATE TABLE IF NOT EXISTS job_creation_counts (
  pkg TEXT,
  day TEXT,
  n INTEGER,
  PRIMARY KEY (pkg, day)
);
DROP INDEX IF EXISTS jobs_one_final;
DROP INDEX IF EXISTS jobs_one_per_recording;
CREATE UNIQUE INDEX IF NOT EXISTS jobs_one_per_recording
  ON jobs (pkg, audio_sha256, transcript_sha256, run_id)
  WHERE status <> 'expired';
