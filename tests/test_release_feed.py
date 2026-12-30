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

if __name__=='__main__':unittest.main()
