import sys
import unittest
from datetime import date
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'sync'))
from release_feed import movie_candidates,series_candidates,verified_entries,fresh
from test_quality_audit import DB,Collection

TODAY=date(2026,12,21)

class ReleaseFeedTests(unittest.TestCase):
    def test_movies_use_only_available_recent_home_releases_not_indexing(self):
        def row(fid,**kw):
            return dict(tmdb=int(fid),fid=fid,available=True,premiere='2026-11-01',events=[{'date':'2026-12-20','kind':'digital'}],popularity=90,**kw)
        movies=[row('0000000001'),row('0000000002'),row('0000000003'),row('0000000004'),row('0000000005')]
        movies[1]['events']=[{'date':'2026-12-22','kind':'digital'}]
        movies[2]['events']=[{'date':'2026-12-20','kind':'theatrical'}]
        movies[3]['premiere']='1995-01-01'
        movies[4]['available']=False
        out=movie_candidates({'movies':movies},TODAY)
        self.assertEqual(len(out),4)
        self.assertEqual([r['id'] for r in out if r['released']],['movie:0000000001'])
    def test_series_due_available_episode_only_and_excludes_daily_shows(self):
        shows=[{'tmdb':1,'title':'Drama','popularity':5},{'tmdb':2,'title':'Running Man','popularity':100},{'tmdb':3,'title':'Another show','popularity':10}]
        rows=[{'tmdb':1,'sid':'000000000001','status':'available','season':2,'episode':9,'air_date':'2026-12-20'},{'tmdb':1,'sid':'000000000001','status':'available','season':2,'episode':10,'air_date':'2026-12-23'},{'tmdb':2,'sid':'000000000002','status':'available','season':1,'episode':821,'air_date':'2026-12-20'},{'tmdb':3,'sid':'000000000003','status':'missing','season':1,'episode':2,'air_date':'2026-12-20'}]
        out=series_candidates({'shows':shows,'availability':rows},TODAY)
        self.assertEqual([(r['id'],r['episode']) for r in out],[('series:000000000001',9)])
    def test_live_identity_conflicts_held(self):
        c=[{'id':'movie:0000000001','tmdb':1,'released':'2026-12-20','popularity':1,'trending':True},{'id':'movie:0000000002','tmdb':2,'released':None,'popularity':2,'trending':False}]
        a=DB(films=Collection([{'_id':'0000000001','t':'Example','y':2026,'n':2},{'_id':'0000000002','t':'Conflicting','n':4}]))
        b=DB(films=Collection([{'_id':'0000000002','t':'Other','n':1}]))
        out=verified_entries([a,b],'movie',c)
        self.assertEqual([(r['id'],r['title'],r['year']) for r in out],[('movie:0000000001','Example',2026)])
    def test_freshness(self):
        self.assertTrue(fresh({'schema':1,'fetched_at':1000},1500))
        self.assertFalse(fresh({'schema':1,'fetched_at':1000},90000))
        self.assertFalse(fresh({'schema':1,'fetched_at':1501},1500))
