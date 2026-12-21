import sys
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'sync'))
from quality_audit import classify, check_website_targets
from unittest.mock import patch

class Collection:
    def __init__(self, docs=()):
        self.docs=list(docs)
    def find(self, query, projection, **kwargs):
        def match(row):
            for key, cond in query.items():
                if '$in' in cond and row.get(key) not in cond['$in']:return False
                if '$gt' in cond and row.get(key,0)<=cond['$gt']:return False
            return True
        return [row for row in self.docs if match(row)]
    def distinct(self, field, query, **kwargs):
        return list({row[field] for row in self.find(query,{}) if field in row})

class DB(dict):
    @property
    def settings(self):return self['settings']
    @property
    def films(self):return self['films']
    @property
    def files(self):return self['files']

class QualityAuditTests(unittest.TestCase):
    def test_only_empty_archived_source_with_live_target_counts_as_redirect(self):
        keys=['0000000001','0000000002','0000000003','0000000004','0000000005']
        target='0000000006'
        db=DB(films=Collection([{'_id':keys[0],'n':2},{'_id':keys[1],'n':0},{'_id':keys[2],'n':1},{'_id':target,'n':1}]),
              files=Collection([{'f':keys[0]},{'f':keys[1]},{'f':target}]),
              settings=Collection([{'_id':'film-v6-retired:'+keys[3],'target':target},
                                   {'_id':'film-v6-retired:'+keys[4],'target':'0000000007'}]))
        redirects={}
        out=classify([db],'movie',keys,redirects)
        self.assertEqual(redirects,{keys[3]:target})
        self.assertEqual(out['source_present_with_files'],1)
        self.assertEqual(out['source_files_with_missing_or_empty_identity'],1)
        self.assertEqual(out['source_positive_count_without_files'],1)
        self.assertEqual(out['source_absent'],2)
        self.assertEqual(out['archived_redirect_to_populated_target'],1)
    def test_federated_series_presence_across_either_cluster(self):
        key='000000000001'
        a=DB(series_shows=Collection([]),series_files=Collection([]))
        b=DB(series_shows=Collection([{'_id':key,'count':1}]),series_files=Collection([{'sid':key}]))
        out=classify([a,b],'series',[key])
        self.assertEqual(out['source_present_with_files'],1)
        self.assertEqual(out['source_absent'],0)

    def test_website_redirect_counts_require_positive_replacement(self):
        redirects={'a':'0000000001','b':'0000000001','c':'0000000002','d':'0000000003'}
        def read(path):
            if path.endswith('2'):raise RuntimeError('HTTP 404 (website)')
            return {'id':path.split('/')[-1], 'count': 5 if path.endswith('1') else 0}
        with patch('quality_audit.base.api',side_effect=read) as api:
            out=check_website_targets(redirects)
            self.assertEqual(api.call_count,3)
        self.assertEqual(out['archived_redirect_target_on_website'],2)
        self.assertEqual(out['archived_redirect_target_not_ready'],2)
        with patch('quality_audit.base.api',side_effect=RuntimeError('HTTP 503 (website)')):
            with self.assertRaises(RuntimeError):check_website_targets(redirects)
