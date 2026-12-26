import pathlib,sys,unittest
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/"sync"))
import verify_series_metadata as v

ROW={"id":"series:123456789abc","title":"Family Guy","year":None}
def f(name,**kw):return {"name":name,"ext":"MKV","kind":"episode","season":1,"episodes":[1],**kw}
def provider(ambiguous=False,other_hit=False):
 def lookup(path,**params):
  if path=="search/tv":
   rows=[{"id":1,"name":"Family Guy","first_air_date":"1999-01-31"}]
   if ambiguous:rows.append({"id":2,"name":"Family Guy","first_air_date":"2020-01-01"})
   return {"total_pages":1,"results":rows}
  if path.startswith("tv/") and "/season/" not in path:
   mid=int(path.split("/")[1]);return {"id":mid,"first_air_date":"1999-01-31" if mid==1 else "2020-01-01","seasons":[{"season_number":1}]}
  mid=int(path.split("/")[1])
  names=["Death Has a Shadow","I Never Met the Dead Man"] if mid==1 else ["Death Has a Shadow" if other_hit else "Different Story","Something Else"]
  return {"season_number":1,"episodes":[{"episode_number":i+1,"name":name} for i,name in enumerate(names)]}
 return lookup

class ProofTest(unittest.TestCase):
 def test_distinct_named_episode_filenames(self):
  h=v.episode_evidence(ROW,f("Family_Guy_S01E01_Death_has_a_Shadow_720p_DVDRip.mkv"))
  self.assertEqual(h,(1,1,"deathhasashadow",None))
  self.assertEqual(v.episode_evidence(ROW,f("Family Guy - S01E01 - Death Has A Shadow.mkv")),h)
  for x in [f("Family Guy S01E01 1080p WEB-DL.mkv"),f("Other Show S01E01 Death Has A Shadow.mkv"),
            f("Family Guy S01E01E02 Death Has A Shadow.mkv"),f("Family Guy S01E01-E02 Death Has A Shadow.mkv"),
            f("Family Guy S01E01 Pilot.mkv"),f("Family Guy S01E01 Death Has A Shadow.mkv",part=1),
            f("Family Guy S01E02 Death Has A Shadow.mkv")]:
   self.assertIsNone(v.episode_evidence(ROW,x))
 def test_two_slots_required_and_competing_edition_held(self):
  hits={(1,1,"deathhasashadow",None),(1,2,"inevermetthedeadman",None)}
  item,reason=v.decide(ROW,hits,provider(),{})
  self.assertEqual((item["tmdb"],item["episode_matches"],reason),(1,2,"verified"))
  self.assertEqual(v.decide(ROW,hits,provider(True,False),{})[1],"verified")
  self.assertEqual(v.decide(ROW,hits,provider(True,True),{})[1],"ambiguous_or_no_episode_match")
  self.assertEqual(v.decide(ROW,hits,provider(),{1:"series:other"})[1],"registry_conflict")
  self.assertEqual(v.decide(ROW,{(1,1,"deathhasashadow",None)},provider(),{})[1],"insufficient_named_episodes")
  self.assertEqual(v.decide(ROW,hits|{(1,3,"othername",2020)},provider(),{})[1],"conflicting_filename_year")
 def test_incomplete_provider_search_holds(self):
  self.assertIsNone(v.candidate_search(ROW,lambda *a,**k:{"total_pages":4,"results":[]}))

 def test_explicit_aot_uploader_and_arc_title_requires_four_slots(self):
  row={"id":v.AOT_ID,"title":"Attack on Titan","year":None}
  h=v.episode_evidence(row,f("F_D_Attack_on_Titan_S01E01_A_Small_Blade_480PDual_Audio.mkv"))
  self.assertEqual(h,(1,1,"asmallblade",None))
  self.assertIsNone(v.episode_evidence(row,f("Unknown_Attack_on_Titan_S01E01_A_Small_Blade_480PDual.mkv")))
  def lookup(path,**params):
   if path=="search/tv":return {"total_pages":1,"results":[{"id":1,"name":"Attack on Titan","first_air_date":"2013-04-07"}]}
   if path=="tv/1":return {"id":1,"first_air_date":"2013-04-07","seasons":[{"season_number":1}]}
   return {"season_number":1,"episodes":[{"episode_number":i+1,"name":name+": Arc Subtitle"} for i,name in enumerate(["A Small Blade","First Battle","Erwin Smith","Special Ops Squad"])]}
  hits={(1,i+1,name,None) for i,name in enumerate(["asmallblade","firstbattle","erwinsmith","specialopssquad"])}
  self.assertEqual(v.decide(row,hits,lookup,{})[1],"verified")
  self.assertEqual(v.decide(row,set(list(hits)[:3]),lookup,{})[1],"insufficient_provider_matches")
 def test_friends_year_hint_requires_two_seasons(self):
  row={"id":v.FRIENDS_ID,"title":"Friends","year":None}
  def lookup(path,**params):
   if path=="search/tv":
    self.assertEqual(params["first_air_date_year"],1994)
    return {"total_pages":1,"results":[{"id":1,"name":"Friends","first_air_date":"1994-09-22"}]}
   if path=="tv/1":return {"id":1,"first_air_date":"1994-09-22","seasons":[{"season_number":1},{"season_number":2}]}
   sn=int(path.rsplit("/",1)[1])
   return {"season_number":sn,"episodes":[{"episode_number":i,"name":f"Unique title {sn} {i}"} for i in range(1,7)]}
  hits={(s,e,f"uniquetitle{s}{e}",None) for s in (1,2) for e in (1,2,3)}
  self.assertEqual(v.decide(row,hits,lookup,{})[1],"verified")
  self.assertEqual(v.decide(row,{(1,e,f"uniquetitle1{e}",None) for e in range(1,7)},lookup,{})[1],"insufficient_provider_matches")
if __name__=="__main__":unittest.main()
