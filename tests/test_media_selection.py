import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"sync"))
from sync_v2 import detail_filter, load_details, movie_files

class MediaAvailabilityTests(unittest.TestCase):
    def test_movie_query_keeps_unknown_and_cached_sources(self):
        query=detail_filter("movie","f",["abc"])
        self.assertEqual(query,{"f":{"$in":["abc"]},"$or":[
            {"source_state":{"$nin":["missing","mismatch"]}},
            {"tg_file_id":{"$type":"string","$ne":""}}]})

    def test_series_query_unchanged(self):
        self.assertEqual(detail_filter("series","sid",["abc"]),{"sid":{"$in":["abc"]}})

    def test_database_filter_applied_without_reading_reusable_ids(self):
        db=MagicMock()
        cursor=db["files"].find.return_value
        cursor.__enter__.return_value=iter([{"_id":"abc","f":"film","n":"Fixture.mkv"}])
        by,overflow=load_details([db],"movie",["film"])
        query,projection=db["files"].find.call_args.args
        self.assertEqual(query,detail_filter("movie","f",["film"]))
        self.assertNotIn("tg_file_id",projection)
        self.assertNotIn("c",projection)
        self.assertNotIn("m",projection)
        self.assertEqual(len(by["film"]),1)
        self.assertFalse(overflow)

    def test_wire_format_never_contains_cached_id(self):
        files,_=movie_files([{"_id":"abc","n":"Fixture.mkv","tg_file_id":"private-value","source_state":"verified"}])
        self.assertEqual(len(files[0]),10)
        self.assertNotIn("private-value",str(files))

if __name__=="__main__":
    unittest.main()
