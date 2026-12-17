ALTER TABLE admin_users ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE media_assets ADD COLUMN operation_at TEXT;
ALTER TABLE media_variants ADD COLUMN checksum TEXT CHECK (
  checksum IS NULL OR (length(checksum)=64 AND checksum NOT GLOB '*[^0-9a-f]*')
);

CREATE INDEX admin_users_by_role ON admin_users(role,active);
CREATE INDEX media_pending_operations ON media_assets(status,operation_at,created_at);
CREATE INDEX quote_status_events_by_quote ON quote_status_events(quote_id,id DESC);
CREATE INDEX revisions_by_entry ON revisions(entry_id,id DESC);
CREATE INDEX published_media_by_asset ON published_media(media_id,release_id);

CREATE TRIGGER retain_last_super_update
BEFORE UPDATE OF role,active ON admin_users
WHEN OLD.role='super_admin' AND OLD.active=1 AND (NEW.role<>'super_admin' OR NEW.active<>1)
  AND NOT EXISTS(SELECT 1 FROM admin_users WHERE role='super_admin' AND active=1 AND id<>OLD.id)
BEGIN
  SELECT RAISE(ABORT,'LAST_ACTIVE_SUPER_ADMIN');
END;

CREATE TRIGGER retain_last_super_delete
BEFORE DELETE ON admin_users
WHEN OLD.role='super_admin' AND OLD.active=1
  AND NOT EXISTS(SELECT 1 FROM admin_users WHERE role='super_admin' AND active=1 AND id<>OLD.id)
BEGIN
  SELECT RAISE(ABORT,'LAST_ACTIVE_SUPER_ADMIN');
END;
