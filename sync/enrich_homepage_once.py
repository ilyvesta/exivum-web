"""One bounded current-release-only run, no general sync or catalogue import."""
import argparse
from collections import Counter
import sync_catalogue as base
import metadata_seed as m

def run(limit,directory):
    if not 1<=limit<=35:raise ValueError('One-off homepage budget exceeded')
    if not base.api('health').get('releaseEnrichment'):raise RuntimeError('Priority worker not deployed')
    seeds=m.read_seeds(directory)
    known={(i.split(':')[0],r['tmdb']):i for i,r in seeds.items()}
    counts=Counter();seen=set()
    while counts['attempted']<limit:
        feed=base.api('sync/pending?order=release')
        if feed.get('priority')!='release':raise RuntimeError('Priority queue not available')
        before=counts['attempted']
        for row in feed['items']:
            if counts['attempted']>=limit:break
            ident=row['id'];mid=row.get('releaseTmdb')
            if type(mid) is not int or mid<=0 or ident in seen:continue
            seen.add(ident)
            if (ident in seeds and m.verified_id(row,seeds)!=mid) or known.get((row['kind'],mid),ident)!=ident:
                counts['conflicts']+=1;continue
            counts['attempted']+=1
            try:changed,matched=m.enrich_one(row,seeds,release_id=mid)
            except Exception:
                print('HOMEPAGE_ENRICHMENT_PARTIAL',dict(counts),flush=True)
                raise
            counts['written']+=changed;counts['matched']+=changed and matched
            print('Homepage metadata attempts:',counts['attempted'],'verified writes:',counts['written'],flush=True)
        if counts['attempted']==before:break
    print('HOMEPAGE_ENRICHMENT',dict(counts),flush=True)

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('--limit',type=int,default=25);p.add_argument('--seed-dir',required=True)
    a=p.parse_args()
    if base.env('TMDB_ENABLED')!='yes':raise SystemExit('TMDB opt-in is disabled')
    try:run(a.limit,a.seed_dir)
    except Exception as e:
        print('Homepage enrichment stopped:',type(e).__name__,flush=True)
        raise SystemExit(1)
