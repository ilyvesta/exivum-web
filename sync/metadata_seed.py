"""Bounded priority enrichment using the bots' verified identity registries.

Exact local ID, normalized title and year must agree. Duplicate TMDB bindings
are held. The registry provides an ID, not permission to bypass TMDB licensing.
No catalogue writes or external requests when the workflow's opt-in is off.
"""
import json,time,re
from collections import Counter
from pathlib import Path
from urllib.parse import urlencode
import sync_catalogue as base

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

def enrich_one(row,seeds,release_id=None,review_id=None):
    mid=review_id if review_id is not None else release_id if release_id is not None else verified_id(row,seeds)
    if mid is None:
        params={"query":row["title"],"include_adult":"false","language":"en-US"}
        if row["year"]:params["year" if row["kind"]=="movie" else "first_air_date_year"]=row["year"]
        result=base.tmdb("search/"+("movie" if row["kind"]=="movie" else "tv"),**params)
        mid=base.exact_match(row,result.get("results",[])) if result.get("total_pages",1)<=1 else None
    meta=base.get_metadata(row["kind"],mid) if mid else {"status":"review"}
    result=base.api("sync/metadata",dict(meta,id=row["id"],digest=row["digest"],**({"releasePriority":True} if release_id is not None else {"verifiedSeriesPriority":True} if review_id is not None else {})))
    time.sleep(.25)
    return bool(result.get("changed")),bool(mid)

def enrich_priority(limit,directory=None):
    if not 1<=limit<=1000:raise ValueError("Invalid enrichment limit")
    seeds=read_seeds(directory)
    ordered=sorted(seeds,key=lambda i:(-base.integer(seeds[i].get("votes")),i))
    counts=Counter();seen=set()
    def process(rows,cap,seed_only=False):
        for row in rows:
            if counts["attempted"]>=limit or cap<=0:return
            if row["id"] in seen or (seed_only and verified_id(row,seeds) is None):continue
            seen.add(row["id"]);cap-=1
            changed,matched=enrich_one(row,seeds);counts["attempted"]+=1
            counts["written"]+=changed;counts["matched"]+=matched and changed
    # First reserve up to a quarter of the existing budget for currently
    # airing/available releases. Never increase the configured TMDB workload.
    # A stale worker may ignore order=release: require its explicit marker.
    feed=base.api("sync/pending?order=release")
    if feed.get("priority")=="release":
        release_cap=max(1,limit//4)
        known_mids={(i.split(":")[0],r["tmdb"]):i for i,r in seeds.items()}
        for row in feed.get("items",[]):
            mid=row.get("releaseTmdb");ident=row["id"]
            if type(mid) is not int or mid<=0 or ident in seen:continue
            seen.add(ident)
            seed=seeds.get(ident)
            if (seed and verified_id(row,seeds)!=mid) or known_mids.get((row["kind"],mid),ident)!=ident:
                counts["release_conflicts"]+=1;continue
            if counts["attempted"]>=release_cap:
                seen.discard(ident);break
            changed,matched=enrich_one(row,seeds,release_id=mid)
            counts["attempted"]+=1;counts["written"]+=changed;counts["matched"]+=matched and changed
            counts["release_attempted"]+=1;counts["release_written"]+=changed
    # Independently verified popular catalogue IDs get part of the existing
    # enrichment allowance; not an additional job or higher D1 write ceiling.
    # Require the pinned series registry to be available for conflict checks.
    proof=base.api("sync/pending?order=verified-series")
    known_series={r["tmdb"]:i for i,r in seeds.items() if i.startswith("series:")}
    if proof.get("priority")=="verified-series" and known_series:
        cap=min(12,max(1,limit//5),limit-counts["attempted"])
        for row in proof.get("items",[]):
            if counts["verified_series_attempted"]>=cap or counts["attempted"]>=limit:break
            ident=row["id"];mid=row.get("reviewTmdb");method=row.get("proofMethod")
            if ident in seen or not ident.startswith("series:") or type(mid) is not int or mid<=0 or method not in ("episode_titles","pinned_registry"):continue
            seen.add(ident)
            if (known_series.get(mid,ident)!=ident or (ident in seeds and verified_id(row,seeds)!=mid)
                    or (method=="pinned_registry" and verified_id(row,seeds)!=mid)):
                counts["verified_series_conflicts"]+=1;continue
            changed,matched=enrich_one(row,seeds,review_id=mid)
            counts["attempted"]+=1;counts["written"]+=changed;counts["matched"]+=matched and changed
            counts["verified_series_attempted"]+=1;counts["verified_series_written"]+=changed
    # Seed pass bounded to 100 source queries per run; matched/review rows are excluded server-side.
    seed_cap=max(1,limit//2)
    for start in range(0,min(len(ordered),6000),60):
        if counts["attempted"]>=seed_cap:break
        ids=ordered[start:start+60]
        rows=base.api("sync/pending?"+urlencode([("id",i) for i in ids]))["items"]
        process(rows,seed_cap-counts["attempted"],True)
    popular_target=min(limit,counts["attempted"]+max(1,limit//4))
    while counts["attempted"]<popular_target:
        before=counts["attempted"]
        process(base.api("sync/pending?order=popular")["items"],popular_target-before)
        if counts["attempted"]==before:break
    while counts["attempted"]<limit:
        before=counts["attempted"]
        process(base.api("sync/pending")["items"],limit-before)
        if counts["attempted"]==before:break
    print("Metadata priority run:",dict(counts),"verified registry entries:",len(seeds),flush=True)
    return dict(counts)
