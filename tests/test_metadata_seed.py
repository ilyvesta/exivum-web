import json,pathlib,sys,tempfile,unittest
from unittest.mock import patch
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/"sync"))
import metadata_seed as m
class MetadataSeedTests(unittest.TestCase):
 def test_verified_seed_only_matches_exact_identity_and_year(self):
  with tempfile.TemporaryDirectory() as path:
   p=pathlib.Path(path)
   (p/"movie-metadata.json").write_text(json.dumps({"123456789a":{"title":"Amélie","year":2001,"tmdb":1},"123456789b":{"title":"Other","year":2002,"tmdb":2},"123456789c":{"title":"Also Other","year":2003,"tmdb":2}}))
   seeds=m.read_seeds(path)
   self.assertEqual(set(seeds),{"movie:123456789a"})
   row={"id":"movie:123456789a","title":"Amelie","year":2001}
   self.assertEqual(m.verified_id(row,seeds),1)
   self.assertIsNone(m.verified_id(dict(row,year=2002),seeds))
   self.assertIsNone(m.verified_id(dict(row,title="Another title"),seeds))
 def test_verified_id_bypasses_search_but_not_digest_guard(self):
  row={"id":"movie:123456789a","kind":"movie","year":2020,"title":"Film","digest":"x"}
  seed={row["id"]:{"title":"Film","year":2020,"tmdb":4}}
  with patch.object(m.base,"tmdb") as search,patch.object(m.base,"get_metadata",return_value={"status":"matched","tmdb_id":4}) as meta,patch.object(m.base,"api",return_value={"changed":1}) as api,patch.object(m.time,"sleep"):
   self.assertEqual(m.enrich_one(row,seed),(True,True))
   search.assert_not_called();meta.assert_called_once_with("movie",4)
   self.assertEqual(api.call_args.args[1]["digest"],"x")
 def test_missing_seed_dir_is_safe(self):
  self.assertEqual(m.read_seeds(None),{})

 def test_release_priority_budget_and_conflicting_seed(self):
  good={"id":"movie:123456789a","kind":"movie","year":2026,"title":"Current","digest":"x","releaseTmdb":4}
  bad={"id":"movie:123456789b","kind":"movie","year":2026,"title":"Conflicted","digest":"y","releaseTmdb":5}
  seeds={bad["id"]:{"title":"Conflicted","year":2026,"tmdb":6}}
  def api(path,*args):
   if path=="sync/pending?order=release":return {"priority":"release","items":[bad,good]}
   return {"items":[good,bad]}
  with patch.object(m,"read_seeds",return_value=seeds),patch.object(m.base,"api",side_effect=api),patch.object(m,"enrich_one",return_value=(True,True)) as enrich:
   result=m.enrich_priority(4)
   self.assertEqual(result["attempted"],1)
   self.assertEqual(result["release_conflicts"],1)
   self.assertEqual(result["release_written"],1)
   enrich.assert_called_once_with(good,seeds,release_id=4)

 def test_verified_series_priority_respects_shared_limit_and_registry(self):
  good={"id":"series:123456789abc","kind":"series","year":None,"title":"Proof Show","digest":"x","reviewTmdb":4,"proofMethod":"episode_titles"}
  known={"id":"series:123456789abd","kind":"series","year":None,"title":"Known Show","digest":"y","reviewTmdb":5,"proofMethod":"pinned_registry"}
  bad={"id":"series:123456789abe","kind":"series","year":None,"title":"Conflicting Show","digest":"z","reviewTmdb":5,"proofMethod":"episode_titles"}
  seeds={known["id"]:{"title":known["title"],"year":None,"tmdb":5,"votes":1}}
  def api(path,*args):
   if path=="sync/pending?order=release":return {"priority":"release","items":[]}
   if path=="sync/pending?order=verified-series":return {"priority":"verified-series","items":[bad,good,known]}
   return {"items":[]}
  with patch.object(m,"read_seeds",return_value=seeds),patch.object(m.base,"api",side_effect=api),patch.object(m,"enrich_one",return_value=(True,True)) as enrich:
   result=m.enrich_priority(10)
   self.assertEqual(result["attempted"],2)
   self.assertEqual(result["verified_series_conflicts"],1)
   self.assertEqual(result["verified_series_written"],2)
   self.assertEqual([c.kwargs["review_id"] for c in enrich.call_args_list],[4,5])
 def test_verified_series_payload_is_guarded(self):
  row={"id":"series:123456789abc","kind":"series","year":None,"title":"Proof Show","digest":"x"}
  with patch.object(m.base,"get_metadata",return_value={"status":"matched","tmdb_id":4}),patch.object(m.base,"api",return_value={"changed":1}) as api,patch.object(m.time,"sleep"):
   self.assertEqual(m.enrich_one(row,{},review_id=4),(True,True))
   self.assertTrue(api.call_args.args[1]["verifiedSeriesPriority"])
   self.assertNotIn("releasePriority",api.call_args.args[1])

 def test_provider_candidate_is_not_identity_proof(self):
  row={"id":"movie:123456789a","kind":"movie","title":"The Name","year":2020,"digest":"x"}
  with patch.object(m.base,"tmdb",return_value={"results":[{"id":42,"title":"The Name","release_date":"2020-05-01"}]}),patch.object(m.base,"api") as api,patch.object(m.base,"get_metadata") as details:
   self.assertEqual(m.enrich_one(row,{},expected_mid=41),(False,False))
   details.assert_not_called()
   api.assert_not_called()

 def test_awards_have_independent_allowance_and_recent_is_capped(self):
  award=[{"id":"movie:"+str(i).zfill(10),"kind":"movie","title":str(i),"year":2020,"digest":"x"} for i in range(1,56)]
  recent=[{"id":"movie:"+str(i).zfill(10),"kind":"movie","title":str(i),"year":2020,"digest":"x"} for i in range(61,86)]
  def api(path,*args):
   if path=="sync/pending":return {"items":recent}
   return {"items":[]}
  with patch.object(m,"_award_rows",return_value=iter(award)),patch.object(m.base,"api",side_effect=api),patch.object(m,"enrich_one",return_value=(True,True)):
   r=m.enrich_priority(100)
   self.assertEqual(r["award_attempted"],50)
   self.assertEqual(r["recent_attempted"],5)


 def test_curated_and_awards_share_half_of_metadata_allowance(self):
  awards=[{"id":"movie:"+str(i).zfill(10),"kind":"movie","title":str(i),"year":2020,"digest":"x"} for i in range(1,60)]
  cinema=[{"id":"movie:"+str(i).zfill(10),"kind":"movie","title":str(i),"year":1960,"digest":"x"} for i in range(100,160)]
  def api(path,*args):
   return {"cinemaCollections":True} if path=="health" else {"items":[]}
  with patch.object(m,"_award_rows",return_value=iter(awards)),patch.object(m,"_cinema_rows",return_value=iter(cinema)),patch.object(m.base,"api",side_effect=api),patch.object(m,"enrich_one",return_value=(True,True)):
   r=m.enrich_priority(50)
   self.assertEqual(r["award_attempted"]+r["cinema_attempted"],25)
   self.assertGreater(r["cinema_attempted"],0)

class DirectorCreditsTests(unittest.TestCase):
 def test_directors_distinguish_person_ids_and_jobs(self):
  crew=[{"id":1,"name":"Same Name","job":"Director"},{"id":2,"name":"Same Name","job":"Director"},{"id":1,"name":"Same Name","job":"Director"},{"id":3,"name":"Producer","job":"Producer"},{"id":True,"name":"Bad","job":"Director"}]
  self.assertEqual(m.base.director_credits(crew),[{"id":1,"name":"Same Name"},{"id":2,"name":"Same Name"}])
  with patch.object(m.base,"tmdb",return_value={"id":123,"crew":crew}):
   self.assertEqual(len(m.base.get_director_credits(123)),2)
  with patch.object(m.base,"tmdb",return_value={"id":124,"crew":crew}):
   with self.assertRaises(m.base.TMDBRequestError):m.base.get_director_credits(123)

 def test_credit_backfill_shares_enrichment_limit(self):
  rows=[{"id":"movie:"+str(i).zfill(10),"digest":"x","tmdb_id":i} for i in range(1,21)]
  def api(path,*args):
   if path=="health":return {"directorFilmographies":True}
   if path=="sync/directors/pending":return {"items":rows}
   if path=="sync/directors":return {"changed":1}
   return {"items":[]}
  with patch.object(m.base,"api",side_effect=api),patch.object(m.base,"get_director_credits",return_value=[{"id":1,"name":"Director"}]) as credits:
   result=m.enrich_priority(50)
   self.assertEqual(result["director_attempted"],5)
   self.assertEqual(result["attempted"],5)
   self.assertEqual(credits.call_count,5)
