PRAGMA foreign_keys = ON;

CREATE TABLE admin_users (
  id TEXT PRIMARY KEY,
  subject TEXT UNIQUE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('staff','admin','super_admin')),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  password_hash TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE local_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES admin_users(id),
  expires_at INTEGER NOT NULL
);
CREATE TABLE audit_events (
  id INTEGER PRIMARY KEY,
  actor_id TEXT REFERENCES admin_users(id),
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE media_assets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  bytes INTEGER NOT NULL CHECK (bytes > 0),
  status TEXT NOT NULL CHECK (status IN ('pending','ready','trash')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE media_variants (
  media_id TEXT NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
  size TEXT NOT NULL CHECK (size IN ('thumb','card','full')),
  object_key TEXT NOT NULL,
  bytes INTEGER NOT NULL CHECK (bytes > 0),
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  PRIMARY KEY (media_id, size)
);
CREATE INDEX media_variants_key ON media_variants(object_key);

CREATE TABLE content_entries (
  id TEXT PRIMARY KEY,
  section TEXT NOT NULL,
  group_key TEXT NOT NULL,
  title TEXT NOT NULL,
  fields TEXT NOT NULL CHECK (json_valid(fields)),
  media_id TEXT REFERENCES media_assets(id),
  alt TEXT NOT NULL DEFAULT '',
  base_index INTEGER,
  position INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TEXT,
  updated_by TEXT REFERENCES admin_users(id)
);
CREATE INDEX content_by_group ON content_entries(section,group_key,position);
CREATE INDEX content_by_media ON content_entries(media_id);
CREATE TABLE revisions (
  id INTEGER PRIMARY KEY,
  entry_id TEXT NOT NULL REFERENCES content_entries(id),
  values_json TEXT NOT NULL CHECK (json_valid(values_json)),
  actor_id TEXT REFERENCES admin_users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE publication_releases (
  id INTEGER PRIMARY KEY,
  snapshot TEXT NOT NULL CHECK (json_valid(snapshot)),
  actor_id TEXT REFERENCES admin_users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE publication_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  draft_version INTEGER NOT NULL DEFAULT 0,
  published_version INTEGER,
  submitted_version INTEGER,
  release_id INTEGER REFERENCES publication_releases(id)
);
INSERT INTO publication_state(id) VALUES(1);
CREATE TABLE published_media (
  release_id INTEGER NOT NULL REFERENCES publication_releases(id),
  media_id TEXT NOT NULL REFERENCES media_assets(id),
  PRIMARY KEY (release_id,media_id)
);
CREATE TRIGGER content_insert AFTER INSERT ON content_entries BEGIN
  UPDATE publication_state SET draft_version = draft_version + 1 WHERE id = 1;
END;
CREATE TRIGGER content_update AFTER UPDATE ON content_entries BEGIN
  UPDATE publication_state SET draft_version = draft_version + 1 WHERE id = 1;
END;

CREATE TABLE quote_requests (
  id TEXT PRIMARY KEY,
  request_key TEXT NOT NULL UNIQUE,
  body_digest TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  address TEXT NOT NULL,
  bill TEXT NOT NULL,
  need TEXT NOT NULL,
  note TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','working','contacted','closed')),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX quotes_status ON quote_requests(status,created_at DESC);
CREATE TABLE quote_status_events (
  id INTEGER PRIMARY KEY,
  quote_id TEXT NOT NULL REFERENCES quote_requests(id),
  status TEXT NOT NULL,
  actor_id TEXT REFERENCES admin_users(id),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE rate_limits (
  key TEXT PRIMARY KEY,
  hits INTEGER NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX expired_limits ON rate_limits(expires);
CREATE TABLE backup_runs (
  id INTEGER PRIMARY KEY,
  label TEXT NOT NULL,
  file_count INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
