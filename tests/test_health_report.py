import pathlib,sys,unittest
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'sync'))
import health_report as m
class HealthReportTests(unittest.TestCase):
    def test_snapshot_read_only_and_hides_cursors(self):
        called=[]
        def api(path):
            called.append(path)
            return {'health':{'ok':True,'version':'2.3.4','budgetStatus':True,'seasonLinks':True,'movieFiles':True},'sync/budget':{'used':74000},'sync/checkpoint?source=movie':{'cursor':'private-id','cycles':0},'sync/checkpoint?source=series':{'cursor':'','cycles':1},'releases':{'fetched':{'movie':98000,'series':99000},'movies':[{}],'episodes':[{}]}}[path]
        s=m.snapshot(api,100000)
        self.assertEqual(s['warnings'],[])
        self.assertNotIn('private-id',str(s))
        self.assertEqual(s['release_feeds']['series']['recent_cards'],1)
        self.assertEqual(called,['health','sync/budget','sync/checkpoint?source=movie','sync/checkpoint?source=series','releases'])
    def test_old_worker_and_missing_feed_are_explicit(self):
        def api(path):
            if path=='health':return {'ok':True}
            if path=='releases':return {'fetched':{'series':1}}
            if path.startswith('sync/checkpoint'):return {}
            raise AssertionError(path)
        s=m.snapshot(api,100000)
        self.assertIsNone(s['budget'])
        self.assertEqual(len(s['warnings']),4)
    def test_bad_health_is_failure(self):
        with self.assertRaises(RuntimeError):m.snapshot(lambda path:{'ok':False},100000)
