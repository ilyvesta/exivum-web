import re
import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"sync"))
from audit_catalogue import audit,needs_review,TIME_MS,PROMO,RETIRED_PIPELINE

class CatalogueAuditTests(unittest.TestCase):
    def test_clean_structural_counts_and_promo_warning(self):
        db=MagicMock()
        db.files.aggregate.return_value=iter([{"_id":"matching","identities":3,"files":9}])
        db.films.count_documents.return_value=3
        db.settings.aggregate.return_value=iter([])
        db.films.aggregate.return_value=iter([{"identities":1,"files":2}])
        result=audit(db)
        self.assertEqual(result["indexed_files"],9)
        self.assertEqual(result["suspect_promo_identities"],1)
        self.assertEqual(result["identities_without_files_estimate"],0)
        self.assertFalse(needs_review(result))
        self.assertEqual(db.files.aggregate.call_args.kwargs["maxTimeMS"],TIME_MS)

    def test_monitoring_covers_nonredirect_retirements_and_review_labels(self):
        # Every archived source is checked, even when its historical redirect is null.
        self.assertEqual(RETIRED_PIPELINE[0],{"$match":{"_id":{"$regex":"^film-v6-retired:[0-9a-f]{10}$"}}})
        for title in ("CC Raya and the Last Dragon","CK ™ June","WMR The Godfather",
                      "HEVC Moviesz Gully Boy","x265 E4E Deadpool 2","mfmixdub Tube"):
            self.assertIsNotNone(re.match(PROMO,title,re.I),title)
        for title in ("I'm Still Here","IM Your Venus","The E4E Story","CC"):
            self.assertIsNone(re.match(PROMO,title,re.I),title)

    def test_anomalies_reported(self):
        db=MagicMock()
        db.files.aggregate.return_value=iter([
            {"_id":"matching","identities":3,"files":9},
            {"_id":"mismatch","identities":1,"files":2},
            {"_id":"orphan","identities":1,"files":4}])
        db.films.count_documents.return_value=5
        db.settings.aggregate.return_value=iter([{"identities":1,"files":2}])
        db.films.aggregate.return_value=iter([])
        result=audit(db)
        self.assertEqual(result["orphan_files"],4)
        self.assertEqual(result["count_mismatches"],1)
        self.assertEqual(result["identities_without_files_estimate"],1)
        self.assertEqual(result["revived_retired_identities"],1)
        self.assertTrue(needs_review(result))
        for coll in (db.files,db.films,db.settings):
            coll.update_many.assert_not_called()
            coll.delete_many.assert_not_called()

if __name__=="__main__":unittest.main()
