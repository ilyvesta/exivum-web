import os
import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock,patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"sync"))
from sync_v2 import newest_ids,recovery_channel,recent_recovery_ids,recent_pairs

class RecoveryPriorityTests(unittest.TestCase):
    def test_recency_beats_hash_order(self):
        self.assertEqual(newest_ids({"aaaa":1,"zzzz":9,"bbbb":9},2),["bbbb","zzzz"])

    def test_optional_configuration(self):
        with patch.dict(os.environ,{"FILM_RECOVERY_CHANNEL":""}):
            self.assertIsNone(recovery_channel())
        with patch.dict(os.environ,{"FILM_RECOVERY_CHANNEL":"-1001234567890"}):
            self.assertEqual(recovery_channel(),-1001234567890)
        with patch.dict(os.environ,{"FILM_RECOVERY_CHANNEL":"abc"}):
            with self.assertRaises(ValueError):recovery_channel()

    def test_recovery_dedup_and_bound(self):
        db=MagicMock()
        query=db.files.find.return_value
        query.sort.return_value.limit.return_value=iter([
            {"f":"aaaaaaaaaa","m":50},{"f":"bbbbbbbbbb","m":99},
            {"f":"aaaaaaaaaa","m":98},{"f":"invalid","m":100}])
        self.assertEqual(recent_recovery_ids([db],2,-1001234567890),["bbbbbbbbbb","aaaaaaaaaa"])
        db.files.find.assert_called_once_with({"c":-1001234567890},{"f":1,"m":1,"_id":0},max_time_ms=30000)
        query.sort.return_value.limit.assert_called_once_with(16)

    def test_disabled_recovery_does_not_read_files(self):
        db=MagicMock()
        self.assertEqual(recent_recovery_ids([db],20,None),[])
        db.files.find.assert_not_called()

    def test_recovered_historical_title_prioritized_without_expanding_cap(self):
        db=MagicMock()
        recent=MagicMock()
        recent.sort.return_value.limit.return_value=iter([
            {"_id":"aaaaaaaaaa","ts":100}])
        db["films"].find.side_effect=[recent,iter([
            {"_id":"aaaaaaaaaa","t":"Recent","n":1,"ts":100},
            {"_id":"bbbbbbbbbb","t":"Historical","n":1,"ts":1}])]
        with patch("sync_v2.recovery_channel",return_value=-1001234567890),patch("sync_v2.recent_recovery_ids",return_value=["bbbbbbbbbb"]):
            result=recent_pairs([db],"movie",1)
        self.assertEqual([k for k,_ in result],["bbbbbbbbbb","aaaaaaaaaa"])
        self.assertEqual(len(result),2)

if __name__=="__main__":unittest.main()
