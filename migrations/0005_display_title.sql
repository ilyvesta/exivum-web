-- Cosmetic leading pipe removal does not change a verified film identity.
DROP TRIGGER IF EXISTS v2_title_identity;
CREATE TRIGGER v2_title_identity AFTER UPDATE OF title,year ON titles
WHEN ltrim(old.title,' |')<>ltrim(new.title,' |') OR old.year IS NOT new.year BEGIN
 DELETE FROM title_genres WHERE id=old.id AND new.override=0;
END;
