import sys, unittest
from pathlib import Path
from datetime import date
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'sync'))
import release_feed as feed

class ReleaseFeedTests(unittest.TestCase):
    def test_first_home_release_across_regions(self):
        data={'results':[{'release_dates':[{'type':3,'release_date':'2025-01-01T00:00:00.000Z'},{'type':4,'release_date':'2026-06-01T00:00:00.000Z'}]},{'release_dates':[{'type':5,'release_date':'2026-12-27T00:00:00.000Z'}]}]}
        self.assertEqual(feed.first_home_date(data),date(2026,6,1))
        entries=[{'tmdb':1,'released':'2026-12-27'}]
        with patch.object(feed.base,'tmdb',return_value=data):
            self.assertIsNone(feed.confirm_home_dates(entries,date(2026,12,30),True)[0]['released'])
    def test_confirm_recent(self):
        data={'results':[{'release_dates':[{'type':4,'release_date':'2026-12-26T00:00:00Z'}]}]}
        with patch.object(feed.base,'tmdb',return_value=data):
            self.assertEqual(feed.confirm_home_dates([{'tmdb':1,'released':'2026-12-29'}],date(2026,12,30),True)[0]['released'],'2026-12-26')
    def test_disabled_provider_never_falls_back_to_late_event(self):
        self.assertIsNone(feed.confirm_home_dates([{'tmdb':1,'released':'2026-12-29'}],date(2026,12,30),False)[0]['released'])

    def test_weekly_anime_scans_deeper_but_requires_verified_ids(self):
        def provider(path,**params):
            page=params['page']
            return {'total_pages':20,'results':[{'id':320,'adult':False,'genre_ids':[16],'origin_country':['JP'],'popularity':5}] if page==16 else []}
        with patch.object(feed.base,'tmdb',side_effect=provider) as tmdb,patch.object(feed.base,'api',return_value={'items':[{'id':'series:one','tmdb_id':320}]}),patch.object(feed,'verified_entries',side_effect=lambda parts,kind,rows:rows):
            result=feed.weekly_anime([],[],400)
        self.assertEqual(tmdb.call_count,20)
        self.assertEqual(result[0]['animeRank'],301)
        busy=[{'id':f'series:{i}','released':'2026-12-30','weekRank':None} for i in range(feed.MAX_ENTRIES)]
        with patch.object(feed.base,'tmdb',side_effect=provider),patch.object(feed.base,'api',return_value={'items':[{'id':'series:one','tmdb_id':320}]}),patch.object(feed,'verified_entries',side_effect=lambda parts,kind,rows:rows):
            result=feed.weekly_anime([],busy,400)
        self.assertEqual(len(result),feed.MAX_ENTRIES)
        self.assertTrue(any(r.get('animeRank')==301 for r in result))

    def test_reality_exception_and_quality_filters(self):
        show={'tmdb':249522,'title':'Beast Games','genre_ids':[10764],'popularity':10}
        row={'tmdb':249522,'sid':'53bd3c6f1ef3','status':'available','season':3,'episode':7,'air_date':'2026-12-31'}
        data={'shows':[show],'availability':[row]}
        self.assertEqual(feed.series_candidates(data,date(2027,1,1))[0]['episode'],7)
        self.assertEqual(feed.series_candidates({**data,'availability':[{**row,'status':'missing'}]},date(2027,1,1)),[])
        self.assertEqual(feed.series_candidates({**data,'availability':[{**row,'episode':801}]},date(2027,1,1)),[])
        show['title']='Running Man'
        self.assertEqual(feed.series_candidates(data,date(2027,1,1)),[])

    def test_confirm_then_select_keeps_recent_lower_popularity_movie(self):
        entries=[{'id':str(i),'tmdb':i+1,'released':'2026-12-27','trending':False,'popularity':100-i,'weekRank':None} for i in range(90)]
        entries[-1]['released']='2026-12-31'
        def provider(path):
            mid=int(path.split('/')[1])
            day='2026-12-31' if mid==90 else '2026-01-01'
            return {'results':[{'release_dates':[{'type':4,'release_date':day}]}]}
        with patch.object(feed.base,'tmdb',side_effect=provider):
            chosen=feed.select_entries(feed.confirm_home_dates(entries,date(2027,1,1),True))
        self.assertEqual(len(chosen),80)
        self.assertEqual(chosen[0]['id'],'89')
        self.assertEqual(sum(bool(r['released']) for r in chosen),1)

if __name__=='__main__':unittest.main()
