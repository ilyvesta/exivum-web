"""Bounded, verified award title imports, independent of the sweep checkpoint."""
from collections import defaultdict
from datetime import datetime, timezone
import sync_catalogue as base
from metadata_seed import read_seeds, verified_id

FIELDS={k:1 for k in ('t','y','n','h','ts')}

def missing_awards():
    seen=set()
    for collection in ('best-picture','cannes'):
        for page in range(12):
            result=base.api(f'awards?collection={collection}&page={page}')
            if result.get('catalogueAvailable') is not True:break
            for e in result.get('items',[]):
                key=(base.norm(e['title']),e['year'])
                if not e.get('film') and not e.get('ambiguous') and key not in seen:
                    seen.add(key);yield e
            if not result.get('more'):break

def candidates(parts,entries,seeds,limit):
    by_key=defaultdict(list)
    for ident,r in seeds.items():
        if ident.startswith('movie:'):by_key[(base.norm(r['title']),r['year'])].append((ident,r))
    pinned=[];other=[]
    for e in entries:
        key=(base.norm(e['title']),e['year'])
        matches=by_key.get(key,[])
        if len(matches)==1:pinned.append((e,matches[0]))
        elif not matches:other.append(e)
    # Rotate unverified candidates so missing/ambiguous names cannot starve later awards.
    if other:
        offset=(int(datetime.now(timezone.utc).timestamp())//14400*20)%len(other)
        other=(other[offset:]+other[:offset])[:20]
    selected=pinned+[(e,None) for e in other]
    # Verify all exact normalized source identities in each selected year, not just the
    # pinned ID. Reject duplicate titles, conflicting years and missing source records.
    keys={(base.norm(e['title']),e['year']) for e,_ in selected}
    if not keys:return
    years=sorted({y for _,y in keys})
    docs=defaultdict(list)
    for db in parts:
        for d in db['films'].find({'y':{'$in':years},'n':{'$gt':0}},FIELDS,max_time_ms=60000,batch_size=500):
            key=(base.norm(d.get('t')),d.get('y'))
            if key in keys:docs[key].append(d)
    known_mids={r['tmdb']:i for i,r in seeds.items() if i.startswith('movie:')}
    for e,proof in selected:
        key=(base.norm(e['title']),e['year'])
        matches=docs[key]
        if len(matches)!=1:continue
        doc=matches[0];row=base.identity('movie',doc)
        if not row or row['year']!=e['year']:continue
        if proof:
            if row['id']!=proof[0]:continue
            mid=verified_id(row,seeds)
        else:
            result=base.tmdb('search/movie',query=e['title'],year=e['year'],include_adult='false',language='en-US')
            mid=base.exact_match(dict(row,kind='movie'),result.get('results',[])) if result.get('total_pages',1)<=1 else None
        if not mid or known_mids.get(mid,row['id'])!=row['id'] or (row['id'] in seeds and verified_id(row,seeds)!=mid):continue
        yield row,doc,mid
        limit-=1
        if limit<=0:return

def publish_awards(limit,directory,send_batch):
    entries=list(missing_awards())
    if not entries:return
    seeds=read_seeds(directory)
    parts=base.connect('movie')
    try:
        selected=list(candidates(parts,entries,seeds,limit))
        if not selected:return
        state=base.api('sync/award-import-state',{'entries':[{'id':r['id'],'tmdb':mid} for r,_,mid in selected]})
        ids=set(state['existingIds']);mids=set(state['existingTmdb'])
        pairs=[]
        for row,doc,mid in selected:
            if row['id'] in ids or mid in mids:continue
            ids.add(row['id']);mids.add(mid);pairs.append((doc['_id'],doc))
        for start in range(0,len(pairs),40):
            group=sorted(pairs[start:start+40])
            result=send_batch(parts,'movie',group,'',recent=True,title_only=True)
            print('AWARD_IMPORT_ACCOUNTING',{'changed':result.get('changed',0),'accounting':result.get('accounting')},flush=True)
        print(f'Award priority: {len(pairs)} verified missing titles submitted; regular sweep checkpoint unchanged.',flush=True)
    finally:
        for db in parts:db.client.close()
