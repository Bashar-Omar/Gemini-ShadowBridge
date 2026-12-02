CREATE TABLE context_packets(
 id TEXT PRIMARY KEY,chat_id TEXT NOT NULL REFERENCES chats(id),
 instruction_version_id TEXT NOT NULL REFERENCES instruction_versions(id),
 through_sequence INTEGER NOT NULL CHECK(through_sequence>=0),
 schema_version INTEGER NOT NULL DEFAULT 1,
 content TEXT NOT NULL,sha256 TEXT NOT NULL CHECK(length(sha256)=64),
 omitted INTEGER NOT NULL CHECK(omitted>=0),created_at TEXT NOT NULL
);
CREATE TABLE jobs(
 id TEXT PRIMARY KEY,chat_id TEXT NOT NULL REFERENCES chats(id),
 account_id TEXT NOT NULL REFERENCES accounts(id),account_label TEXT NOT NULL,
 surface TEXT NOT NULL CHECK(surface IN ('gemini','flow')),
 context_packet_id TEXT NOT NULL REFERENCES context_packets(id),
 mode TEXT NOT NULL CHECK(mode='manual_google'),
 operation TEXT NOT NULL CHECK(operation IN ('text','image','video')),
 prompt TEXT NOT NULL,settings_json TEXT NOT NULL CHECK(json_valid(settings_json)),
 draft_version INTEGER NOT NULL CHECK(draft_version>=0),
 state TEXT NOT NULL CHECK(state IN ('prepared','blocked_quota','user_submitted','needs_reconciliation','succeeded','failed','cancelled')),
 idempotency_key TEXT NOT NULL,request_hash TEXT NOT NULL CHECK(length(request_hash)=64),
 created_at TEXT NOT NULL,updated_at TEXT NOT NULL,
 UNIQUE(chat_id,idempotency_key)
);
CREATE TABLE job_events(
 id TEXT PRIMARY KEY,job_id TEXT NOT NULL REFERENCES jobs(id),
 from_state TEXT,to_state TEXT NOT NULL,reason TEXT NOT NULL,created_at TEXT NOT NULL
);
ALTER TABLE messages ADD COLUMN job_id TEXT REFERENCES jobs(id);
ALTER TABLE messages ADD COLUMN account_id TEXT REFERENCES accounts(id);
ALTER TABLE messages ADD COLUMN source TEXT NOT NULL DEFAULT 'manual_note' CHECK(source IN ('manual_note','handoff','imported_text'));
CREATE INDEX jobs_chat ON jobs(chat_id,created_at);
CREATE INDEX jobs_account_state ON jobs(account_id,state);
CREATE INDEX job_events_job ON job_events(job_id,created_at);
CREATE UNIQUE INDEX job_message_role ON messages(job_id,role) WHERE job_id IS NOT NULL;
