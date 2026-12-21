-- One bounded, independently refreshed snapshot per source. No existing title writes.
CREATE TABLE IF NOT EXISTS release_snapshots (
 source TEXT PRIMARY KEY CHECK(source IN ('movie','series')),
 fetched INTEGER NOT NULL,
 payload TEXT NOT NULL
) WITHOUT ROWID;
