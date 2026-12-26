"""Bounded read-only proof for popular unresolved series. No write API calls.
Require active canonical source identity, no competing key/alias, complete
bounded exact TMDB search, and two distinctive, explicitly named episode slots.
Never use popularity, file counts, or approximate episode numbers as identity.
"""
import hashlib
import json
import re
from collections import Counter, defaultdict
from pathlib import Path
import sync_catalogue as base
from metadata_seed import read_seeds

CANDIDATES = Path(__file__).with_name("series_review_candidates.json")
MAX_TITLES = 50
MAX_PAGES = 3
MAX_PROVIDERS = 4
# Explicitly observed F-D-labelled Attack on Titan files carry original
# episode titles before an official arc subtitle. No generic uploader strip.
AOT_ID = 'series:58054c1895c0'
FRIENDS_ID = 'series:3d9209c4598b'
VIDEO = {"mkv", "mp4", "avi", "mov", "m4v", "webm", "ts", "wmv", "flv", "mpg", "mpeg"}
MARKER = re.compile(r"(?i)(?<![A-Za-z0-9])S(\d{1,2})E(\d{1,4})(?![A-Za-z0-9])")
MULTI = re.compile(r"(?i)^\s*(?:[-+&]\s*E?\d|E\d|part\b|special\b|OVA\b)")
TECH = re.compile(r"(?i)(?:^|[ ._\[(\-])(?:\d{3,4}p|4k|x26[45]|h[ .]?26[45]|hevc|av1|web[ ._-]?(?:dl|rip)|web|bluray|b[dr]rip|hdrip|hdtv|dvdrip|remux|1080i|aac|ddp|dts|10bit|8bit)(?=$|[ ._\])\-])")
GENERIC = re.compile(r"(?i)^(?:pilot|episode\s*\d*|part\s*\d*|chapter\s*\d*|untitled|tba|tbd|the beginning|the end|finale|season finale|series finale)$")

def episode_evidence(row, f):
    """Strict raw filename proof, not a stored/guessed episode title."""
    name = f.get("name")
    if (not isinstance(name, str) or len(name)>500 or f.get("kind")!="episode"
        or f.get("special") or f.get("part") is not None or f.get("absolute")
        or not isinstance(f.get("episodes"),list) or len(f["episodes"])!=1):
        return None
    stem, dot, ext = name.rpartition(".")
    if not dot or ext.casefold() not in VIDEO or str(f.get("ext") or "").casefold() not in VIDEO:
        return None
    marks=list(MARKER.finditer(stem))
    if len(marks)!=1:return None
    m=marks[0];season,episode=map(int,m.groups())
    if season not in (1,2) or not 1<=episode<=(25 if row['id']==AOT_ID else 12) or f.get("season")!=season or f["episodes"]!=[episode]:return None
    prefix=stem[:m.start()]
    if row["id"]==AOT_ID:
        prefix=re.sub(r"(?i)^\s*(?:\[F-D\]|F_D)[ ._-]+","",prefix,count=1)
    prefix=prefix.strip(" ._-–—[]()")
    explicit_year=None
    if base.norm(prefix)!=base.norm(row["title"]):
        year_match=re.search(r"(?<!\d)[ ._(-]((?:19|20)\d{2})[)]?$",prefix)
        if not year_match or base.norm(prefix[:year_match.start()])!=base.norm(row["title"]):return None
        explicit_year=int(year_match.group(1))
        if row["year"] is not None and row["year"]!=explicit_year:return None
    suffix=stem[m.end():]
    if MULTI.match(suffix):return None
    # Observed F-D filenames glue Dual to a resolution, e.g. 480PDual.
    if row['id']==AOT_ID:suffix=re.sub(r'(?i)(\d{3,4}p)(?=dual(?:\b|_))',r'\1 ',suffix)
    m=TECH.search(suffix)
    ep=suffix[:m.start()] if m else suffix
    ep=ep.strip(" ._-–—[]()")
    words=re.findall(r"\w+",ep.replace("_"," "),re.UNICODE)
    key=base.norm(ep)
    if not 7<=len(key)<=100 or not any(c.isalpha() for c in key) or GENERIC.fullmatch(" ".join(words)):
        return None
    # Never count technical-only suffixes or opaque names as evidence.
    if TECH.search(ep) or any(x in key for x in ("x264","x265","1080p","720p","bluray","webrip","webdl")):return None
    return (season,episode,key,explicit_year)

def candidate_search(row, tmdb):
    found={}
    for page in range(1,MAX_PAGES+1):
        params={"query":row["title"],"include_adult":"false","language":"en-US","page":page}
        # An explicit source year is reliable, but still require full exact
        # results and corroborating episodes rather than a fuzzy first result.
        if row["year"] is not None:params["first_air_date_year"]=row["year"]
        # A manually targeted provider-year search for Friends (1994) is
        # permitted only with much stronger episode proof below. The source
        # year stays null; no unproven catalogue identity rewrite.
        if row['id']==FRIENDS_ID:params['first_air_date_year']=1994
        data=tmdb("search/tv",**params)
        pages=data.get("total_pages")
        if type(pages) is not int or pages>MAX_PAGES or not isinstance(data.get("results"),list):return None
        for result in data["results"]:
            names={base.norm(result.get("name")),base.norm(result.get("original_name"))}
            day=result.get("first_air_date")
            if base.norm(row["title"]) not in names or result.get("adult") or not isinstance(day,str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}",day):continue
            if row["year"] is not None and int(day[:4])!=row["year"]:continue
            if row['id']==FRIENDS_ID and int(day[:4])!=1994:continue
            mid=result.get("id")
            if type(mid) is not int or mid<=0:return None
            if mid in found and found[mid]!=day:return None
            found[mid]=day
        if page>=pages:return found if len(found)<=MAX_PROVIDERS else None
    return None

def provider_evidence(hits,mid,day,tmdb,arc_titles=False):
    info=tmdb("tv/"+str(mid),language="en-US")
    if info.get("id")!=mid or info.get("first_air_date")!=day or not isinstance(info.get("seasons"),list):return None
    seasons={s.get("season_number") for s in info["seasons"] if isinstance(s,dict)}
    matches=set()
    for sn in sorted({h[0] for h in hits}&seasons):
        data=tmdb(f"tv/{mid}/season/{sn}",language="en-US")
        if data.get("season_number")!=sn or not isinstance(data.get("episodes"),list):return None
        eps={}
        for x in data["episodes"]:
            if not isinstance(x,dict) or not isinstance(x.get("name"),str):continue
            name=x["name"];names={base.norm(name)}
            if arc_titles and ":" in name:
                first=name.split(":",1)[0].strip()
                if len(first.split())>=2 and len(base.norm(first))>=9:names.add(base.norm(first))
            eps[x.get("episode_number")]=names
        for s,e,title,y in hits:
            if s==sn and (y is None or y==int(day[:4])) and title in eps.get(e,()):matches.add((s,e,title))
    return matches

def decide(row,hits,tmdb,known):
    if len({(s,e) for s,e,_,_ in hits})<2:return None,"insufficient_named_episodes"
    candidates=candidate_search(row,tmdb)
    if not candidates:return None,"provider_search_hold"
    results={}
    for mid,day in candidates.items():
        matched=provider_evidence(hits,mid,day,tmdb,arc_titles=row['id']==AOT_ID)
        if matched is None:return None,"provider_evidence_hold"
        results[mid]=matched
    positives=[mid for mid,matched in results.items() if matched]
    if len(positives)!=1:return None,"ambiguous_or_no_episode_match"
    mid=positives[0];matches=results[mid]
    # A shortened official arc name or a manually narrowed candidate search
    # requires substantially more independent episode-title corroboration.
    minimum=6 if row['id']==FRIENDS_ID else 4 if row['id']==AOT_ID else 2
    if len({(s,e) for s,e,_ in matches})<minimum or len({t for _,_,t in matches})<minimum:return None,"insufficient_provider_matches"
    if row['id']==FRIENDS_ID and len({sn for sn,_,_ in matches})<2:return None,"insufficient_provider_matches"
    # An explicit conflicting title-year in sampled files prevents a binding.
    if any(y is not None and y!=int(candidates[mid][:4]) for _,_,_,y in hits):return None,"conflicting_filename_year"
    if mid in known and known[mid]!=row["id"]:return None,"registry_conflict"
    return {"id":row["id"],"title":row["title"],"year":row["year"],"tmdb":mid,
            "premiere_year":int(candidates[mid][:4]),"episode_matches":len({(s,e) for s,e,_ in matches})},"verified"

def source_evidence(parts,row):
    sid=row["id"].split(":")[1]
    docs=[]
    for db in parts:
        d=db.series_shows.find_one({"_id":sid},{"title":1,"year":1,"key":1,"count":1})
        if d:docs.append(d)
        alias=db.series_show_aliases.find_one({"_id":sid},{"sid":1})
        if alias and alias.get("sid")!=sid:return None,"alias_hold"
    if not docs or not any(d.get("count",0)>0 for d in docs):return None,"source_absent"
    keys={d.get("key") for d in docs}
    if len(keys)!=1 or not all(isinstance(k,str) and k for k in keys):return None,"source_key_conflict"
    key=next(iter(keys))
    if any(d.get("title")!=row["title"] or d.get("year")!=row["year"] for d in docs):return None,"source_identity_changed"
    if hashlib.sha1((key+(f"-{row['year']}" if row["year"] else "")).encode()).hexdigest()[:12]!=sid:return None,"noncanonical_source"
    for db in parts:
        if db.series_shows.find_one({"key":key,"count":{"$gt":0},"_id":{"$ne":sid}},{"_id":1}):return None,"competing_source_identity"
    hits=set()
    fields={"_id":0,"name":1,"ext":1,"kind":1,"season":1,"episodes":1,"special":1,"part":1,"absolute":1}
    for db in parts:
        for season in (1,2):
            # Uses the existing (sid, season, episodes) index. Bound each read
            # to early episodes and avoid loading thousands of video variants.
            query={"sid":sid,"season":season,"episodes":{"$in":list(range(1,26 if sid==AOT_ID.split(":")[1] else 13))},"kind":"episode"}
            for f in db.series_files.find(query,fields,max_time_ms=15000).sort("episodes",1).limit(300 if sid==AOT_ID.split(":")[1] else 160):
                e=episode_evidence(row,f)
                if e:hits.add(e)
    return hits,None

def audit(candidates,parts,seeds):
    counts=Counter();verified=[];held=[]
    known={v["tmdb"]:k for k,v in seeds.items() if k.startswith("series:")}
    if not known:raise RuntimeError("Pinned series registry unavailable")
    for row in candidates:
        ident=row["id"]
        if ident in seeds:
            counts["existing_registry"]+=1;continue
        live=base.api("title/"+ident)
        if live.get("id")!=ident or live.get("title")!=row["title"] or live.get("year")!=row["year"] or live.get("status") not in ("pending","review") or live.get("tmdb_id") is not None:
            reason="website_identity_changed";item=None
        else:
            hits,reason=source_evidence(parts,row)
            item=None
            if reason is None:item,reason=decide(row,hits,base.tmdb,known)
        counts[reason]+=1
        if item:verified.append(item)
        else:held.append({"title":row["title"],"reason":reason})
    duplicates=Counter(x["tmdb"] for x in verified)
    conflict=[x for x in verified if duplicates[x["tmdb"]]>1]
    for x in conflict:held.append({"title":x["title"],"reason":"cross_candidate_conflict"})
    counts["verified"]-=len(conflict);counts["cross_candidate_conflict"]+=len(conflict)
    return {"checked":len(candidates),"counts":dict(counts),"verified":[x for x in verified if duplicates[x["tmdb"]]==1],"held":held,"catalogue_writes":0,"website_writes":0}

def main():
    raw=json.loads(CANDIDATES.read_text())
    candidates=raw.get("entries")
    if raw.get("schema")!=1 or not isinstance(candidates,list) or not 1<=len(candidates)<=MAX_TITLES or len({r["id"] for r in candidates})!=len(candidates):
        raise ValueError("Invalid audit candidates")
    for row in candidates:
        if not base.ID.fullmatch(row["id"]) or not row["id"].startswith("series:") or not isinstance(row["title"],str) or not base.norm(row["title"]) or not (row["year"] is None or type(row["year"]) is int and 1888<=row["year"]<=2100):raise ValueError("Invalid candidate identity")
    parts=base.connect("series")
    try:
        if len(parts)!=2:raise RuntimeError("Both series clusters required")
        for db in parts:db.command("ping")
        result=audit(candidates,parts,read_seeds(".metadata-seeds"))
        print("SERIES_REVIEW_PROOF "+json.dumps(result,ensure_ascii=False,separators=(",",":")),flush=True)
    finally:
        for db in parts:db.client.close()

if __name__=="__main__":
    try:main()
    except Exception as exc:
        print("Series review proof failed ("+type(exc).__name__+")",flush=True)
        raise SystemExit(1)
