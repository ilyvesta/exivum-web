import pathlib,sys,unittest
from unittest.mock import MagicMock,patch
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'sync'))
import award_import as a

DOC={'_id':'123456789a','t':'The Godfather','y':1972,'n':2}
ENTRY={'title':'The Godfather','year':1972}
SEEDS={'movie:123456789a':{'title':'The Godfather','year':1972,'tmdb':238}}

class AwardImportTests(unittest.TestCase):
    def part(self,docs):
        db=MagicMock()
        db['films'].find.return_value=docs
        return db

    def test_pinned_exact_match_and_source_duplicates(self):
        with patch.object(a.base,'tmdb') as provider:
            rows=list(a.candidates([self.part([DOC])],[ENTRY],SEEDS,60))
            self.assertEqual([(r['id'],mid) for r,_,mid in rows],[('movie:123456789a',238)])
            self.assertEqual(list(a.candidates([self.part([DOC,dict(DOC,_id='123456789b')])],[ENTRY],SEEDS,60)),[])
            self.assertEqual(list(a.candidates([self.part([dict(DOC,y=1974)])],[ENTRY],SEEDS,60)),[])
            provider.assert_not_called()

    def test_unpinned_requires_unique_provider_match(self):
        result={'results':[{'id':238,'title':'The Godfather','release_date':'1972-01-01'}]}
        with patch.object(a.base,'tmdb',return_value=result):
            self.assertEqual(len(list(a.candidates([self.part([DOC])],[ENTRY],{},60))),1)
        with patch.object(a.base,'tmdb',return_value=dict(result,total_pages=2)):
            self.assertEqual(list(a.candidates([self.part([DOC])],[ENTRY],{},60)),[])

    def test_skip_existing_and_leave_checkpoint(self):
        part=self.part([DOC]);send=MagicMock(return_value={'changed':1,'accounting':{}})
        with patch.object(a,'missing_awards',return_value=[ENTRY]),patch.object(a,'read_seeds',return_value=SEEDS),patch.object(a.base,'connect',return_value=[part]),patch.object(a.base,'api',return_value={'existingIds':['movie:123456789a'],'existingTmdb':[]}):
            a.publish_awards(60,None,send)
            send.assert_not_called()
        with patch.object(a,'missing_awards',return_value=[ENTRY]),patch.object(a,'read_seeds',return_value=SEEDS),patch.object(a.base,'connect',return_value=[part]),patch.object(a.base,'api',return_value={'existingIds':[],'existingTmdb':[]}):
            a.publish_awards(60,None,send)
            send.assert_called_once_with([part],'movie',[(DOC['_id'],DOC)],'',recent=True,title_only=True)

    def test_curated_alias_is_exact_and_duplicate_aliases_hold(self):
        entry={'title':'Breathless','year':1960,'aliases':['À bout de souffle']}
        doc=dict(DOC,t='À bout de souffle',y=1960)
        seeds={'movie:123456789a':{'title':doc['t'],'year':1960,'tmdb':269}}
        with patch.object(a.base,'tmdb') as provider:
            self.assertEqual(len(list(a.candidates([self.part([doc])],[entry],seeds,60))),1)
            self.assertEqual(list(a.candidates([self.part([doc,dict(doc,_id='123456789b',t='Breathless')])],[entry],seeds,60)),[])
            provider.assert_not_called()

    def test_curated_pages_share_existing_award_lane(self):
        def api(path):
            if 'best-picture' in path:return {'catalogueAvailable':True,'items':[ENTRY],'more':False}
            if 'french-new-wave' in path:return {'catalogueAvailable':True,'items':[{'title':'Breathless','year':1960,'aliases':['À bout de souffle']}],'more':False}
            return {'catalogueAvailable':True,'items':[],'more':False}
        with patch.object(a.base,'api',side_effect=api):
            self.assertEqual([e['title'] for e in a.missing_awards(True)],['The Godfather','Breathless'])
