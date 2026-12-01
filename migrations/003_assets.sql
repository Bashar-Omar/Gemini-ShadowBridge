CREATE TABLE asset_blobs(
 sha256 TEXT PRIMARY KEY CHECK(length(sha256)=64),
 bytes INTEGER NOT NULL CHECK(bytes>0),
 mime TEXT NOT NULL CHECK(mime IN ('image/png','image/jpeg','image/webp','video/mp4','video/webm')),
 created_at TEXT NOT NULL
);
CREATE TABLE assets(
 id TEXT PRIMARY KEY,project_id TEXT NOT NULL REFERENCES projects(id),
 sha256 TEXT NOT NULL REFERENCES asset_blobs(sha256),
 filename TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('reference','output')),
 job_id TEXT REFERENCES jobs(id),account_id TEXT REFERENCES accounts(id),
 review TEXT NOT NULL DEFAULT 'unreviewed' CHECK(review IN ('unreviewed','approved','rejected')),
 note TEXT NOT NULL DEFAULT '',archived_at TEXT,created_at TEXT NOT NULL,
 CHECK((role='reference' AND job_id IS NULL AND account_id IS NULL) OR
       (role='output' AND job_id IS NOT NULL AND account_id IS NOT NULL))
);
CREATE UNIQUE INDEX asset_job_output ON assets(job_id) WHERE role='output';
CREATE UNIQUE INDEX asset_project_reference ON assets(project_id,sha256) WHERE role='reference';
CREATE INDEX assets_project ON assets(project_id,created_at,id);
ALTER TABLE context_packets ADD COLUMN manifest_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(manifest_json));
CREATE TABLE packet_assets(
 packet_id TEXT NOT NULL REFERENCES context_packets(id),
 asset_id TEXT NOT NULL REFERENCES assets(id),
 sha256 TEXT NOT NULL REFERENCES asset_blobs(sha256),
 PRIMARY KEY(packet_id,asset_id)
);
