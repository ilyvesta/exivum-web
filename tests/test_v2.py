import pathlib,sys,unittest
from unittest.mock import patch
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'sync'))
import sync_v2 as m
class V2Tests(unittest.TestCase):
 def test_movie_projection(self):
  rows,truncated=m.movie_files([{'_id':'AgAD123','n':'Film.720p.mkv','z':735000000,'r':'720p','k':'x265','c':-100,'m':45,'cap':'private caption'},{'_id':'AgAD123','n':'duplicate'},{'_id':'bad&uid'}]);self.assertEqual(len(rows),1);self.assertTrue(truncated);self.assertEqual(rows[0][:5],['AgAD123','Film.720p.mkv',735000000,'720p','x265']);self.assertNotIn('private caption',str(rows))
 def test_series_distinct_and_subs_special_pack(self):
  d=m.series_summary([{'_id':'one','season':1,'episodes':[1,2],'resolution':'720p','indexed_at':1700000000000000000},{'_id':'two','season':1,'episodes':[2,3],'resolution':'720p'},{'_id':'one','season':1,'episodes':[8],'resolution':'1080p'},{'_id':'three','season':1,'episodes':[3,4],'resolution':'1080p','indexed_at':1700000010},{'season':1,'episodes':[4],'ext':'srt'},{'season':1,'episodes':[5],'special':True},{'season':1,'kind':'pack'},{'season':1,'episodes':[2]}]);s=d['seasons'][0];self.assertEqual(s['total'],4);self.assertEqual({q['q']:q['count'] for q in s['qualities']},{'720p':3,'1080p':2,'unknown':1});self.assertEqual(s['pack'],1);self.assertEqual(s['special'],1);self.assertEqual(d['latest']['episode'],4);self.assertEqual(d['latest']['stamp'],1700000010);self.assertNotIn('episodes',s)
 def test_absolute_alias(self):
  d=m.series_summary([{'season':0,'episodes':[500],'resolution':'540p','indexed_at':1700000000000000000}]);self.assertEqual(d['seasons'][0]['season'],1);self.assertEqual(d['latest']['season'],1);self.assertEqual(d['latest']['stamp'],1700000000)
 def test_mixed_numbered_seasons(self):
  d=m.series_summary([{'season':0,'episodes':[800],'resolution':'720p'},{'season':2,'episodes':[3],'resolution':'480p'}]);self.assertEqual([x['season'] for x in d['seasons']],[0,2]);self.assertEqual(d['latest']['season'],2)
 def test_sweep_resume(self):
  fake=[('123456789a',{'_id':'123456789a','t':'Example','n':1})];db=type('DB',(),{'client':type('C',(),{'close':lambda s:None})()})();
  with patch.object(m.base,'connect',return_value=[db]),patch.object(m.base,'api',return_value={'cursor':'1234567890'}),patch.object(m,'title_page',side_effect=[fake,[]]) as page,patch.object(m,'send_batch') as send,patch.object(m,'push') as push:
   m.publish('movie',2,0);self.assertEqual(page.call_args_list[0].args[2],'1234567890');self.assertEqual(page.call_args_list[1].args[2],'123456789a');self.assertEqual(push.call_args.args,('movie','123456789a','',[],[]));self.assertFalse(push.call_args.kwargs['title_only'])
 def test_balanced_pages(self):
  seen=[]
  def pages(kind,limit,recent,first_sweep_only=False,title_only=False):
   for i in range(limit):seen.append((kind,i));yield
  with patch.object(m,'publish_pages',side_effect=pages),patch.object(m.time,'time',return_value=0):
   m.publish_balanced(3,2,0)
  self.assertEqual(seen,[('movie',0),('series',0),('movie',1),('series',1),('movie',2)])
 def test_file_cap(self):
  rows,trunc=m.movie_files([{'_id':f'ID_{i}','n':'x'*500,'z':10} for i in range(1200)]);self.assertTrue(trunc);self.assertLess(len(rows),1000)
 def test_completed_initial_sweep_preserves_recent_updates(self):
  db=type('DB',(),{'client':type('C',(),{'close':lambda s:None})()})();
  with patch.object(m.base,'connect',return_value=[db]),patch.object(m.base,'api',return_value={'cursor':'','cycles':1}),patch.object(m,'recent_pairs',return_value=[('123456789a',{})]),patch.object(m,'send_batch') as send,patch.object(m,'title_page') as page:
   list(m.publish_pages('movie',200,1,True))
   send.assert_called_once();page.assert_not_called()
 def test_title_only_never_loads_file_details(self):
  pairs=[('123456789a',{'_id':'123456789a','t':'Example','n':3,'y':2020})]
  with patch.object(m,'load_details',side_effect=AssertionError('Unexpected file read')):
   rows,movies=m.build([], 'movie',pairs,True)
  self.assertEqual(movies,[]);self.assertEqual(rows[0]['count'],3);self.assertNotIn('details',rows[0]);self.assertEqual(len(rows[0]['digest']),64)
 def test_reviewed_source_not_imported_and_canonical_loss_restores(self):
  from types import SimpleNamespace
  from unittest.mock import Mock
  src={'_id':'d0e73f5dc1','t':'Interstellar','y':None,'n':7}
  target={'_id':'75961a0440','t':'Interstellar','y':2014,'n':161}
  db={'films':SimpleNamespace(find=Mock(return_value=[target]))}
  pairs=[(src['_id'],src)]
  self.assertEqual(m.build([db],'movie',pairs,True),([],[]))
  target['n']=2
  self.assertEqual(len(m.build([db],'movie',pairs,True)[0]),1)
  target['n']=161;src['locked']=True
  self.assertEqual(len(m.build([db],'movie',pairs,True)[0]),1)
 def test_title_only_resume_and_wider_batches(self):
  db=type('DB',(),{'client':type('C',(),{'close':lambda s:None})()})();pairs=[('123456789a',{'_id':'123456789a','t':'Example','n':1})]
  with patch.object(m.base,'connect',return_value=[db]),patch.object(m.base,'api',return_value={'cursor':'1234567890'}),patch.object(m,'title_page',side_effect=[pairs,[]]) as page,patch.object(m,'send_batch') as send,patch.object(m,'push') as push:
   list(m.publish_pages('movie',100,0,True,True))
   self.assertEqual(page.call_args_list[0].args[2:],('1234567890',40));self.assertTrue(send.call_args.kwargs['title_only']);self.assertTrue(push.call_args.kwargs['title_only'])
if __name__=='__main__':unittest.main()
