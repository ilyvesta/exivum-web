-- A compact JSON list per film, not one indexed SQL row per release.
CREATE TABLE IF NOT EXISTS movie_files (
 id TEXT PRIMARY KEY, digest TEXT NOT NULL, files TEXT NOT NULL, truncated INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;
-- Extended metadata is stored here as compressed bytes; the catalogue holds compact card metadata.
CREATE TABLE IF NOT EXISTS title_extra (id TEXT PRIMARY KEY, version TEXT NOT NULL, payload BLOB NOT NULL) WITHOUT ROWID;
