"""Bounded priority enrichment using the bots' verified identity registries.

Exact local ID, normalized title and year must agree. Duplicate TMDB bindings
are held. The registry provides an ID, not permission to bypass TMDB licensing.
No catalogue writes or external requests when the workflow's opt-in is off.
"""
import json,time,re
from collections import Counter
from itertools import zip_longest
from pathlib import Path
from urllib.parse import urlencode
import sync_catalogue as base

EDITORIAL_COLLECTIONS=(
    "iranian-new-wave","essential-iranian-cinema","essential-hong-kong-cinema",
    "essential-korean-cinema","essential-japanese-cinema","essential-taiwanese-cinema",
    "romantic-dramas","cinema-of-longing","psychological-thrillers","coming-of-age","women-directors",
)
MAX_BYTES=8_000_000
MAX_SEED=5003
def read_seeds(directory):
    out={}
    if not directory:return out
    for kind,name in (("movie","movie-metadata.json"),("series","series-metadata.json")):
        path=Path(directory)/name
        if not path.is_file():continue
        if path.stat().st_size>MAX_BYTES:raise ValueError("Seed exceeds size limit")
        raw=json.loads(path.read_text(encoding="utf-8"))
        if kind=="series":
            if not isinstance(raw,dict) or raw.get("schema")!=1:raise ValueError("Invalid series seed")
            raw=raw.get("entries")
        if not isinstance(raw,dict) or len(raw)>MAX_SEED:raise ValueError("Invalid seed")
        ids=Counter(r.get("tmdb") for r in raw.values() if isinstance(r,dict) and type(r.get("tmdb")) is int)
        for key,r in raw.items():
            ident=kind+":"+key
            if not base.ID.fullmatch(ident) or not isinstance(r,dict):continue
            mid=r.get("tmdb");year=r.get("year")
            if type(mid) is not int or mid<=0 or ids[mid]!=1 or not base.norm(r.get("title")):continue
            if year is None:
                if kind!="series" or type(r.get("premiere_year")) is not int:continue
            elif type(year) is not int or not 1888<=year<=2100:continue
            out[ident]=r
    return out

def verified_id(row,seeds):
    r=seeds.get(row["id"])
    if r and row.get("year")==r.get("year") and base.norm(row["title"])==base.norm(r["title"]):
        return r["tmdb"]
    return None

def enrich_one(row,seeds,release_id=None,review_id=None,expected_mid=None):
    mid=review_id if review_id is not None else release_id if release_id is not None else verified_id(row,seeds)
    if mid is None:
        params={"query":row["title"],"include_adult":"false","language":"en-US"}
        if row["year"]:params["year" if row["kind"]=="movie" else "first_air_date_year"]=row["year"]
        result=base.tmdb("search/"+("movie" if row["kind"]=="movie" else "tv"),**params)
        mid=base.exact_match(row,result.get("results",[])) if result.get("total_pages",1)<=1 else None
    # A globally ranked provider ID is discovery evidence, not proof of identity.
    if expected_mid is not None and mid!=expected_mid:return False,False
    meta=base.get_metadata(row["kind"],mid) if mid else {"status":"review"}
    result=base.api("sync/metadata",dict(meta,id=row["id"],digest=row["digest"],**({"releasePriority":True} if release_id is not None else {"verifiedSeriesPriority":True} if review_id is not None else {})))
    if result.get("accounting") is not None:print("METADATA_ACCOUNTING",json.dumps(result["accounting"],sort_keys=True),flush=True)
    time.sleep(.25)
    return bool(result.get("changed")),bool(mid)

def _award_rows(extended=False):
    """Use the same independently curated exact title/year matches as the awards pages."""
    for page in range(6):
        for collection in ("best-picture","cannes")+(("venice","berlin") if extended else ()):
            result=base.api(f"awards?collection={collection}&page={page}")
            if result.get("catalogueAvailable") is not True:continue
            ids=[r["film"]["id"] for r in result.get("items",[]) if r.get("film") and r["film"].get("status")=="pending"]
            if ids:
                yield from base.api("sync/pending?"+urlencode([("id",i) for i in dict.fromkeys(ids)]))["items"]

def _cinema_rows(extended=False,editorial=False):
    for page in range(6):
        for collection in ('french-new-wave','italian-neorealism','new-hollywood','sight-and-sound')+ (('japanese-new-wave','german-expressionism','hong-kong-new-wave') if extended else ())+(EDITORIAL_COLLECTIONS if editorial else ()):
            result=base.api(f'collections?collection={collection}&page={page}')
            if result.get('catalogueAvailable') is not True:continue
            ids=[r['film']['id'] for r in result.get('items',[]) if r.get('film') and r['film'].get('status')=='pending']
            if ids:
                yield from base.api('sync/pending?'+urlencode([('id',i) for i in dict.fromkeys(ids)]))['items']

def _provider_rows():
    """Bounded direct TMDB current and historical rankings; lookup is read-only."""
    seen=set()
    # Two pages per list, both kinds; the seed registry provides wider history.
    for page in (1,2):
        for kind,api_kind in (("movie","movie"),("series","tv")):
            for historical in (False,True):
                path=f"discover/{api_kind}" if historical else f"trending/{api_kind}/week"
                params={"language":"en-US","page":page}
                if historical:params.update(sort_by="vote_count.desc",include_adult="false")
                result=base.tmdb(path,**params)
                entries=[]
                for r in result.get("results",[]):
                    if r.get("adult") or type(r.get("id")) is not int or r["id"]<=0:continue
                    title=r.get("title" if kind=="movie" else "name")
                    year=str(r.get("release_date" if kind=="movie" else "first_air_date") or "")[:4]
                    key=(kind,r["id"])
                    if not title or not year.isdigit() or key in seen:continue
                    seen.add(key)
                    entries.append(dict(kind=kind,title=title,year=int(year),tmdb=r["id"]))
                if entries:
                    yield from base.api("sync/priority-candidates",{"entries":entries[:25]}).get("items",[])

def _prominent_seed_ids(seeds):
    groups=[]
    for kind in ("movie","series"):
        ids=[i for i,r in seeds.items() if i.startswith(kind+":") and (base.integer(r.get("votes"))>=100 or 0<base.integer(r.get("trend_rank"))<=100)]
        groups.append(sorted(ids,key=lambda i:(-base.integer(seeds[i].get("votes")),i)))
    return [group[n] for n in range(max(map(len,groups),default=0)) for group in groups if n<len(group)]

def enrich_priority(limit,directory=None):
    if not 1<=limit<=1000:raise ValueError("Invalid enrichment limit")
    seeds=read_seeds(directory);ordered=_prominent_seed_ids(seeds)
    counts=Counter();seen=set()
    known_mids={(i.split(":")[0],r["tmdb"]):i for i,r in seeds.items()}
    def cap(percent):return max(1,limit*percent//100)
    def attempt(row,bucket,**kwargs):
        if row["id"] in seen or counts["attempted"]>=limit:return False
        seen.add(row["id"])
        changed,matched=enrich_one(row,seeds,**kwargs)
        counts["attempted"]+=1;counts["written"]+=changed;counts["matched"]+=matched and changed
        counts[bucket+"_attempted"]+=1;counts[bucket+"_written"]+=changed
        return True
    def process(rows,bucket,maximum,seed_only=False):
        for row in rows:
            if counts["attempted"]>=limit or counts[bucket+"_attempted"]>=maximum:return
            if seed_only and verified_id(row,seeds) is None:continue
            attempt(row,bucket)

    feed=base.api("sync/pending?order=release")
    if feed.get("priority")=="release":
        for row in feed.get("items",[]):
            mid=row.get("releaseTmdb");ident=row["id"]
            if type(mid) is not int or mid<=0 or ident in seen:continue
            if (ident in seeds and verified_id(row,seeds)!=mid) or known_mids.get((row["kind"],mid),ident)!=ident:
                seen.add(ident);counts["release_conflicts"]+=1;continue
            if counts["release_attempted"]>=cap(10) or counts["attempted"]>=limit:break
            attempt(row,"release",release_id=mid)
    proof=base.api("sync/pending?order=verified-series")
    known_series={r["tmdb"]:i for i,r in seeds.items() if i.startswith("series:")}
    if proof.get("priority")=="verified-series" and known_series:
        for row in proof.get("items",[]):
            if counts["verified_series_attempted"]>=min(12,max(1,limit//5)) or counts["attempted"]>=limit:break
            ident=row["id"];mid=row.get("reviewTmdb");method=row.get("proofMethod")
            if ident in seen or not ident.startswith("series:") or type(mid) is not int or mid<=0 or method not in ("episode_titles","pinned_registry"):continue
            if (known_series.get(mid,ident)!=ident or (ident in seeds and verified_id(row,seeds)!=mid)
                    or (method=="pinned_registry" and verified_id(row,seeds)!=mid)):
                seen.add(ident);counts["verified_series_conflicts"]+=1;continue
            attempt(row,"verified_series",review_id=mid)
    # Protect award winners and historically prominent titles from the recent-upload queue.
    capabilities=base.api("health") if counts["attempted"]<limit else {}
    if counts["attempted"]<limit:
        if capabilities.get("cinemaCollections"):
            for award,cinema in zip_longest(_award_rows(capabilities.get("festivalCollections") is True),_cinema_rows(capabilities.get("extendedCinemaCollections") is True,capabilities.get("editorialCollections") is True)):
                for row,bucket in ((award,"award"),(cinema,"cinema")):
                    if row and counts["award_attempted"]+counts["cinema_attempted"]<cap(50):
                        attempt(row,bucket)
                if counts["attempted"]>=limit or counts["award_attempted"]+counts["cinema_attempted"]>=cap(50):break
        else:process(_award_rows(),"award",cap(50))
    if counts["attempted"]<limit and capabilities.get("prominenceRanking"):
        for row in _provider_rows():
            if counts["provider_attempted"]>=cap(15) or counts["attempted"]>=limit:break
            mid=row.get("expectedTmdb");ident=row["id"]
            if type(mid) is not int or mid<=0 or ident in seen:continue
            if (ident in seeds and verified_id(row,seeds)!=mid) or known_mids.get((row["kind"],mid),ident)!=ident:
                seen.add(ident);counts["provider_conflicts"]+=1;continue
            attempt(row,"provider",expected_mid=mid)
    # Small, budgeted legacy credit lane; no title import or full metadata rewrite.
    # The same total enrichment limit includes these lookups, and priority
    # releases/awards/provider matches have already been served.
    if capabilities.get("directorFilmographies") and counts["attempted"]<limit:
        for row in base.api("sync/directors/pending")["items"]:
            if counts["attempted"]>=limit or counts["director_attempted"]>=min(10,cap(10)):break
            if row["id"] in seen or type(row.get("tmdb_id")) is not int or row["tmdb_id"]<=0:continue
            seen.add(row["id"])
            credits=base.get_director_credits(row["tmdb_id"])
            result=base.api("sync/directors",{"id":row["id"],"digest":row["digest"],"tmdb_id":row["tmdb_id"],"directors":credits})
            changed=result.get("changed",0)
            counts["attempted"]+=1;counts["written"]+=changed;counts["director_attempted"]+=1;counts["director_written"]+=changed
    # Reserve up to 10% of the remaining allowance for real local demand and
    # at most 5% for general recent titles. Unused award/provider slots go
    # back into the independently verified historical seed pool, not recency.
    seed_target=max(0,limit-counts["attempted"]-cap(5)-cap(5))
    for start in range(0,min(len(ordered),6000),60):
        if counts["seed_attempted"]>=seed_target or counts["attempted"]>=limit:break
        rows=base.api("sync/pending?"+urlencode([("id",i) for i in ordered[start:start+60]]))["items"]
        process(rows,"seed",seed_target,True)
    popular_target=cap(5)
    while counts["popular_attempted"]<popular_target and counts["attempted"]<limit:
        before=counts["attempted"]
        process(base.api("sync/pending?order=popular")["items"],"popular",popular_target)
        if counts["attempted"]==before:break
    while counts["recent_attempted"]<cap(5) and counts["attempted"]<limit:
        before=counts["attempted"]
        process(base.api("sync/pending")["items"],"recent",cap(5))
        if counts["attempted"]==before:break
    print("Metadata priority run:",dict(counts),"verified registry entries:",len(seeds),flush=True)
    return dict(counts)

