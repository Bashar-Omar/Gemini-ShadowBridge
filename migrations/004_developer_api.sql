ALTER TABLE accounts ADD COLUMN api_only INTEGER NOT NULL DEFAULT 0 CHECK(api_only IN (0,1));
CREATE UNIQUE INDEX single_developer_api_alias ON accounts(api_only) WHERE api_only=1;
CREATE TABLE api_runs(
 job_id TEXT PRIMARY KEY REFERENCES jobs(id),
 model TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('ready','dispatching','pending','unknown','completed','failed','cancelled')),
 interaction_id TEXT,
 key_fingerprint TEXT,
 error_code TEXT,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX unique_api_interaction ON api_runs(interaction_id) WHERE interaction_id IS NOT NULL;
