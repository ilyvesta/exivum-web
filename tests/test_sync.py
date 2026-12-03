import importlib.util, pathlib, unittest
p=pathlib.Path(__file__).resolve().parents[1]/'sync'/'sync_catalogue.py';s=importlib.util.spec_from_file_location('sync',p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Tests(unittest.TestCase):
 def test_identity(self):
  self.assertEqual(m.identity('movie',{'_id':'123456789a','t':'Film','n':2,'y':2021})['id'],'movie:123456789a')
  self.assertEqual(m.identity('series',{'_id':'123456789abc','title':'Show','count':3})['id'],'series:123456789abc')
  self.assertIsNone(m.identity('movie',{'_id':'123456789a','t':'Film','n':0}))
 def test_match(self):
  row={'kind':'movie','title':'Amélie','year':2001};results=[{'id':1,'title':'Amelie','release_date':'2001-01-01'},{'id':2,'title':'Amelie','release_date':'2002-01-01'}]
  self.assertEqual(m.exact_match(row,results),1);self.assertIsNone(m.exact_match(dict(row,year=None),results));self.assertIsNone(m.exact_match(row,results+[dict(results[0],id=3)]))
 def test_summary(self):
  x=m.summarise('series',[{'season':1,'episodes':[3,2],'resolution':'1080p'},{'season':1,'episodes':[2,4],'kind':'pack'},{'season':1,'episodes':[5],'ext':'srt'}]);self.assertEqual(x['seasons'][0]['episodes'],[2,3,4]);self.assertTrue(x['seasons'][0]['pack']);self.assertEqual(x['qualities'],['1080p'])
 def test_bounds(self):
  x=m.summarise('series',[{'season':1,'episodes':list(range(5000))}]);self.assertEqual(len(x['seasons'][0]['episodes']),4000);self.assertTrue(x['truncated'])
 def test_digest(self):
  self.assertEqual(m.digest({'a':1,'b':2}),m.digest({'b':2,'a':1}))
if __name__=='__main__':unittest.main()
