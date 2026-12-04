-- Safe to run against the existing v1 catalogue. Do not drop titles.
CREATE TABLE IF NOT EXISTS sync_cursor (source TEXT PRIMARY KEY, cursor TEXT NOT NULL, cycles INTEGER NOT NULL DEFAULT 0) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS sync_budget (day TEXT PRIMARY KEY, units INTEGER NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS series_latest (id TEXT PRIMARY KEY, stamp INTEGER NOT NULL, season INTEGER NOT NULL, episode INTEGER NOT NULL) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS series_latest_stamp ON series_latest(stamp DESC,id);
CREATE TABLE IF NOT EXISTS title_genres (genre TEXT NOT NULL, id TEXT NOT NULL, added INTEGER NOT NULL, hits INTEGER NOT NULL, PRIMARY KEY(genre,id)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS title_genres_id ON title_genres(id);
CREATE INDEX IF NOT EXISTS title_genres_recent ON title_genres(genre,added DESC,id);
CREATE INDEX IF NOT EXISTS title_genres_popular ON title_genres(genre,hits DESC,id);
CREATE INDEX IF NOT EXISTS pending_recent ON titles(status,added DESC,id);
CREATE TRIGGER IF NOT EXISTS v2_title_rank AFTER UPDATE OF added,hits ON titles WHEN old.added<>new.added OR old.hits<>new.hits BEGIN
 UPDATE title_genres SET added=new.added,hits=new.hits WHERE id=new.id;
END;
-- Cleanup after explicitly confirmed removals, including old v1 API calls.
CREATE TRIGGER IF NOT EXISTS v2_title_delete AFTER DELETE ON titles BEGIN
 DELETE FROM series_latest WHERE id=old.id;
 DELETE FROM title_genres WHERE id=old.id;
END;
CREATE TRIGGER IF NOT EXISTS v2_title_identity AFTER UPDATE OF title,year ON titles WHEN old.title<>new.title OR old.year IS NOT new.year BEGIN
 DELETE FROM title_genres WHERE id=old.id AND new.override=0;
END;
CREATE TABLE IF NOT EXISTS reconcile_cursor (source TEXT PRIMARY KEY, cursor TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS sync_missing (id TEXT PRIMARY KEY, first_seen INTEGER NOT NULL) WITHOUT ROWID;
CREATE TRIGGER IF NOT EXISTS v2_clear_missing AFTER DELETE ON titles BEGIN DELETE FROM sync_missing WHERE id=old.id; END;
