"""Bounded, verified award and cinema collection imports, independent of the sweep checkpoint."""
from collections import defaultdict
from datetime import datetime, timezone
from itertools import zip_longest
import sync_catalogue as base
from metadata_seed import read_seeds, verified_id, EDITORIAL_COLLECTIONS

FIELDS={k:1 for k in ('t','y','n','h','ts')}

def entry_keys(e):
    return {(base.norm(title),e['year']) for title in [e['title'],*e.get('aliases',[])] if base.norm(title)}

def _missing_pages(endpoint,collection):
    for page in range(12):
        result=base.api(f'{endpoint}?collection={collection}&page={page}')
        if result.get('catalogueAvailable') is not True:break
        for e in result.get('items',[]):
            if not e.get('film') and not e.get('ambiguous'):yield e
        if not result.get('more'):break

def missing_awards(include_cinema=False,extended=False,editorial=False):
    seen=set()
    groups=[_missing_pages('awards',c) for c in ('best-picture','cannes')]
    if extended:
        groups.extend(_missing_pages('awards',c) for c in ('venice','berlin'))
        groups.extend(_missing_pages('collections',c) for c in ('japanese-new-wave','german-expressionism','hong-kong-new-wave'))
    if include_cinema:
        groups.extend(_missing_pages('collections',c) for c in ('french-new-wave','italian-neorealism','new-hollywood','sight-and-sound'))
    if editorial:
        groups.extend(_missing_pages('collections',c) for c in EDITORIAL_COLLECTIONS)
    # Round-robin collections, with the same shared limit and no extra reservations.
    for group in zip_longest(*groups):
        for e in group:
            if not e:continue
            keys=entry_keys(e)
            if seen.intersection(keys):continue
            seen.update(keys);yield e

def trending_movies():
    # Provider identity is an extra check, never a replacement for exact source evidence.
    try:
        result=base.tmdb('trending/movie/week',page=1,language='en-US')
    except base.TMDBRequestError:
        return []
    out=[]
    for r in result.get('results',[]):
        title=r.get('title');year=str(r.get('release_date') or '')[:4];mid=r.get('id')
        if r.get('adult') or not title or not year.isdigit() or type(mid) is not int or mid<=0:continue
        out.append({'title':title,'year':int(year),'aliases':[r['original_title']] if r.get('original_title') else [],'expectedTmdb':mid})
    return out[:20]

def candidates(parts,entries,seeds,limit):
    by_key=defaultdict(list)
    for ident,r in seeds.items():
        if ident.startswith('movie:'):by_key[(base.norm(r['title']),r['year'])].append((ident,r))
    pinned=[];other=[]
    for e in entries:
        keys=entry_keys(e)
        matches=list({i:(i,r) for key in keys for i,r in by_key.get(key,[])}.values())
        if len(matches)==1:pinned.append((e,matches[0]))
        elif not matches:other.append(e)
    # Rotate unverified candidates so missing/ambiguous names cannot starve later awards.
    trending=[e for e in other if e.get('expectedTmdb')]
    other=[e for e in other if not e.get('expectedTmdb')]
    if other:
        offset=(int(datetime.now(timezone.utc).timestamp())//14400*20)%len(other)
        other=(other[offset:]+other[:offset])[:20-min(8,len(trending))]
    other=trending[:8]+other
    selected=[(e,p) for e,p in pinned if e.get("expectedTmdb")][:8]+[(e,None) for e in other if e.get("expectedTmdb")]+[(e,p) for e,p in pinned if not e.get("expectedTmdb")]+[(e,None) for e in other if not e.get("expectedTmdb")]
    # Verify all exact normalized source identities in each selected year, not just the
    # pinned ID. Reject duplicate titles, conflicting years and missing source records.
    keys=set().union(*(entry_keys(e) for e,_ in selected))
    if not keys:return
    years=sorted({y for _,y in keys})
    docs=defaultdict(list)
    for db in parts:
        for d in db['films'].find({'y':{'$in':years},'n':{'$gt':0}},FIELDS,max_time_ms=60000,batch_size=500):
            key=(base.norm(d.get('t')),d.get('y'))
            if key in keys:docs[key].append(d)
    known_mids={r['tmdb']:i for i,r in seeds.items() if i.startswith('movie:')}
    for e,proof in selected:
        matches=[d for key in entry_keys(e) for d in docs[key]]
        if len(matches)!=1:continue
        doc=matches[0];row=base.identity('movie',doc)
        if not row or row['year']!=e['year']:continue
        if proof:
            if row['id']!=proof[0]:continue
            mid=verified_id(row,seeds)
        else:
            result=base.tmdb('search/movie',query=row['title'],year=e['year'],include_adult='false',language='en-US')
            mid=base.exact_match(dict(row,kind='movie'),result.get('results',[])) if result.get('total_pages',1)<=1 else None
        if not mid or (e.get('expectedTmdb') and mid!=e['expectedTmdb']) or known_mids.get(mid,row['id'])!=row['id'] or (row['id'] in seeds and verified_id(row,seeds)!=mid):continue
        yield row,doc,mid
        limit-=1
        if limit<=0:return

# Verified source IDs for reported failures receive first consideration, then
# the highest-vote identities from the existing independently verified registry.
REPORTED_SEARCHES=(
    ('movie:75961a0440','Interstellar',2014,157336),
    ('movie:9d30c2ec6f','The Godfather',1972,238),
    ('movie:55d61773bb','The Dark Knight',2008,155),
)

def prominent_seed_candidates(parts,seeds,limit):
    if limit<=0:return []
    reported={i:(title,year,mid) for i,title,year,mid in REPORTED_SEARCHES}
    ranked=sorted(((i,r) for i,r in seeds.items() if i.startswith('movie:')),
                  key=lambda pair:(-base.integer(pair[1].get('votes')),pair[0]))
    # A rotating slice prevents a fixed set of unavailable records blocking the
    # long tail. Read-only check, same title-import allowance as curated films.
    head=ranked[:120];tail=ranked[120:1000]
    offset=(int(datetime.now(timezone.utc).timestamp())//14400*120)%len(tail) if tail else 0
    pool=dict(head+(tail[offset:]+tail[:offset])[:120])
    pool={**{i:seeds[i] for i in reported if i in seeds},**pool}
    checks=[(i,r) for i,r in pool.items() if i not in reported or
            (base.norm(r['title']),r['year'],r['tmdb'])==(base.norm(reported[i][0]),reported[i][1],reported[i][2])]
    missing=[]
    for start in range(0,len(checks),60):
        group=checks[start:start+60]
        state=base.api('sync/award-import-state',{'entries':[{'id':i,'tmdb':r['tmdb']} for i,r in group]})
        seen=set(state['existingIds']);mids=set(state['existingTmdb'])
        missing.extend((i,r) for i,r in group if i not in seen and r['tmdb'] not in mids)
        if len(missing)>=limit*3:break
    if not missing:return []
    by_id=defaultdict(list)
    for db in parts:
        for d in db['films'].find({'_id':{'$in':[i.split(':')[1] for i,_ in missing]},'n':{'$gt':0}},FIELDS,max_time_ms=30000):
            by_id['movie:'+d['_id']].append(d)
    result=[]
    for ident,r in missing:
        docs=by_id[ident]
        if len(docs)!=1:continue
        row=base.identity('movie',docs[0])
        if not row or verified_id(row,seeds)!=r['tmdb']:continue
        result.append((row,docs[0],r['tmdb']))
        if len(result)>=limit:break
    return result

def publish_awards(limit,directory,send_batch,include_cinema=False,extended=False,editorial=False):
    curated=list(missing_awards(include_cinema,extended,editorial))
    trending=trending_movies() if editorial else []
    if editorial:trending=[{'title':title,'year':year,'expectedTmdb':mid} for _,title,year,mid in REPORTED_SEARCHES]+trending
    seen=set().union(*(entry_keys(e) for e in trending))
    entries=trending+[e for e in curated if not entry_keys(e).intersection(seen)]
    if not entries:return
    seeds=read_seeds(directory)
    parts=base.connect('movie')
    try:
        # Oversample the read-only candidates because an existing provider binding
        # may hold one even when its display title does not link on the public list.
        selected=(prominent_seed_candidates(parts,seeds,min(20,limit)) if editorial else [])+list(candidates(parts,entries,seeds,limit*2))
        if not selected:return
        ids=set();mids=set()
        for start in range(0,len(selected),60):
            group=selected[start:start+60]
            state=base.api('sync/award-import-state',{'entries':[{'id':r['id'],'tmdb':mid} for r,_,mid in group]})
            ids.update(state['existingIds']);mids.update(state['existingTmdb'])
        pairs=[]
        for row,doc,mid in selected:
            if row['id'] in ids or mid in mids:continue
            ids.add(row['id']);mids.add(mid);pairs.append((doc['_id'],doc))
            if len(pairs)>=limit:break
        for start in range(0,len(pairs),40):
            group=sorted(pairs[start:start+40])
            result=send_batch(parts,'movie',group,'',recent=True,title_only=True)
            print('CURATED_IMPORT_ACCOUNTING' if include_cinema else 'AWARD_IMPORT_ACCOUNTING',{'changed':result.get('changed',0),'accounting':result.get('accounting')},flush=True)
        print(f'Curated priority: {len(pairs)} verified missing titles submitted; regular sweep checkpoint unchanged.',flush=True)
    finally:
        for db in parts:db.client.close()
