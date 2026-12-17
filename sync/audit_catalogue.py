#!/usr/bin/env python3
"""Read-only aggregate FilmBot catalogue checks; no media, IDs or credentials in logs."""
import json
import sys
from sync_catalogue import connect

TIME_MS=120000
# Short labels (CC/CK/WMR) are intentionally review-only, not parser rules.
PROMO=r'^(?:x265 E4E |E4E(?: Rockers)? |αнмα∂ ғαιвεяs |MM (?:New|Links|Linkz|Old) |Tamil LinkzZ |telugu moviez |TROLLDCOMPANY |CC |CK |WMR |HEVC Moviesz |mfmixdub |mfmixsouth )'

FILE_PIPELINE=[
    {"$group":{"_id":"$f","actual":{"$sum":1}}},
    {"$lookup":{"from":"films","localField":"_id","foreignField":"_id","as":"film"}},
    {"$project":{"actual":1,"exists":{"$size":"$film"},"stored":{"$arrayElemAt":["$film.n",0]}}},
    {"$group":{"_id":{"$switch":{"branches":[
        {"case":{"$eq":["$exists",0]},"then":"orphan"},
        {"case":{"$eq":["$actual","$stored"]},"then":"matching"}],"default":"mismatch"}},
        "identities":{"$sum":1},"files":{"$sum":"$actual"}}}
]
RETIRED_PIPELINE=[
    {"$match":{"_id":{"$regex":"^film-v6-retired:[0-9a-f]{10}$"}}},
    {"$project":{"oldId":{"$substrBytes":["$_id",16,10]}}},
    {"$lookup":{"from":"films","localField":"oldId","foreignField":"_id","as":"old"}},
    {"$unwind":"$old"},
    {"$match":{"old.n":{"$gt":0}}},
    {"$group":{"_id":None,"identities":{"$sum":1},"files":{"$sum":"$old.n"}}}
]
PROMO_PIPELINE=[
    {"$match":{"t":{"$regex":PROMO,"$options":"i"}}},
    {"$group":{"_id":None,"identities":{"$sum":1},"files":{"$sum":"$n"}}}
]

def audit(db):
    rows={r["_id"]:r for r in db.files.aggregate(FILE_PIPELINE,maxTimeMS=TIME_MS)}
    films=db.films.count_documents({},maxTimeMS=TIME_MS)
    populated=sum(rows.get(k,{}).get("identities",0) for k in ("matching","mismatch"))
    retired=next(iter(db.settings.aggregate(RETIRED_PIPELINE,maxTimeMS=TIME_MS)),{})
    promo=next(iter(db.films.aggregate(PROMO_PIPELINE,maxTimeMS=TIME_MS)),{})
    return {"film_identities":films,"indexed_files":sum(r["files"] for r in rows.values()),
        "orphan_files":rows.get("orphan",{}).get("files",0),
        "count_mismatches":rows.get("mismatch",{}).get("identities",0),
        "identities_without_files_estimate":max(0,films-populated),
        "revived_retired_identities":retired.get("identities",0),
        "revived_retired_files":retired.get("files",0),
        "suspect_promo_identities":promo.get("identities",0),
        "suspect_promo_file_counts":promo.get("files",0)}

def needs_review(result):
    return any(result.get(k,0) for k in ("orphan_files","count_mismatches",
        "identities_without_files_estimate","revived_retired_identities"))

def main():
    parts=connect("movie")
    try:
        result=audit(parts[0])
        print(json.dumps(result,sort_keys=True))
        print("Read-only, non-transactional observations; confirm discrepancies before repairs.")
        if result["suspect_promo_identities"]:
            print("::warning::Known promotional patterns remain; review evidence before any merge.")
        if needs_review(result):
            print("::error::Catalogue structural or retired-identity checks need review.")
            return 1
        return 0
    finally:
        for db in parts:db.client.close()

if __name__=="__main__":
    try:
        sys.exit(main())
    except Exception as exc:
        # Do not print a connection URI or credential-bearing exception text.
        print("::error::Catalogue audit failed ("+type(exc).__name__+").")
        sys.exit(2)
