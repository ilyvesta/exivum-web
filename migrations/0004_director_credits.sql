-- A sparse catalogue-only relation. No bulk update or scan of existing titles.
CREATE TABLE IF NOT EXISTS title_directors (
 person_id INTEGER NOT NULL,
 title_id TEXT NOT NULL,
 name TEXT NOT NULL,
 PRIMARY KEY(person_id,title_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS title_directors_title ON title_directors(title_id);
-- Track only verified metadata. Old matched cards gain credits through the regular budget.
CREATE TRIGGER IF NOT EXISTS director_title_insert AFTER INSERT ON titles
WHEN new.kind='movie' AND new.status='matched' AND new.tmdb_id>0
BEGIN
 INSERT OR IGNORE INTO title_directors(person_id,title_id,name)
 SELECT json_extract(value,'$.id'),new.id,json_extract(value,'$.name')
 FROM json_each(new.meta,'$.directors')
 WHERE json_type(value,'$.id')='integer' AND json_extract(value,'$.id')>0
 AND length(json_extract(value,'$.name'))>0;
END;
CREATE TRIGGER IF NOT EXISTS director_title_update AFTER UPDATE OF meta,status,tmdb_id ON titles
WHEN new.kind='movie' AND (old.status IS NOT new.status OR old.tmdb_id IS NOT new.tmdb_id OR json_extract(old.meta,'$.directors') IS NOT json_extract(new.meta,'$.directors'))
BEGIN
 DELETE FROM title_directors WHERE title_id=new.id;
 INSERT OR IGNORE INTO title_directors(person_id,title_id,name)
 SELECT json_extract(value,'$.id'),new.id,json_extract(value,'$.name')
 FROM json_each(new.meta,'$.directors')
 WHERE new.status='matched' AND new.tmdb_id>0
 AND json_type(value,'$.id')='integer' AND json_extract(value,'$.id')>0
 AND length(json_extract(value,'$.name'))>0;
END;
CREATE TRIGGER IF NOT EXISTS director_title_delete AFTER DELETE ON titles
WHEN old.kind='movie'
BEGIN
 DELETE FROM title_directors WHERE title_id=old.id;
END;
