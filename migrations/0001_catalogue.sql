CREATE TABLE IF NOT EXISTS titles (
 id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('movie','series')), title TEXT NOT NULL,
 year INTEGER, count INTEGER NOT NULL, hits INTEGER NOT NULL, added INTEGER NOT NULL,
 details TEXT NOT NULL DEFAULT '{}', digest TEXT NOT NULL,
 tmdb_id INTEGER, meta TEXT NOT NULL DEFAULT '{}', status TEXT NOT NULL DEFAULT 'pending',
 anime INTEGER NOT NULL DEFAULT 0, override INTEGER NOT NULL DEFAULT 0,
 checked INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS recent ON titles(added DESC,id);
CREATE INDEX IF NOT EXISTS kind_recent ON titles(kind,added DESC,id);
CREATE INDEX IF NOT EXISTS popular ON titles(hits DESC,id);
CREATE INDEX IF NOT EXISTS anime_recent ON titles(anime,added DESC,id);
CREATE INDEX IF NOT EXISTS kind_popular ON titles(kind,hits DESC,id);
CREATE INDEX IF NOT EXISTS anime_popular ON titles(anime,hits DESC,id);
CREATE INDEX IF NOT EXISTS review ON titles(status,checked,id);
CREATE VIRTUAL TABLE IF NOT EXISTS title_search USING fts5(id UNINDEXED,title, tokenize='unicode61 remove_diacritics 2');
CREATE TRIGGER IF NOT EXISTS title_insert AFTER INSERT ON titles BEGIN INSERT INTO title_search(rowid,id,title) VALUES(new.rowid,new.id,new.title); END;
CREATE TRIGGER IF NOT EXISTS title_rename AFTER UPDATE OF title ON titles WHEN old.title <> new.title BEGIN DELETE FROM title_search WHERE rowid=old.rowid; INSERT INTO title_search(rowid,id,title) VALUES(new.rowid,new.id,new.title); END;
CREATE TRIGGER IF NOT EXISTS title_delete AFTER DELETE ON titles BEGIN DELETE FROM title_search WHERE rowid=old.rowid; END;
CREATE INDEX IF NOT EXISTS year_recent ON titles(year,added DESC,id);
CREATE INDEX IF NOT EXISTS kind_year_recent ON titles(kind,year,added DESC,id);
