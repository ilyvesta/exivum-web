#!/usr/bin/env python3
"""Bounded read-only MongoDB publisher; remote checkpoints survive ephemeral runners.
Only run for media the operator is authorized to distribute. No user/channel/message IDs.
"""
import argparse, json, os, re, time, sys
from collections import defaultdict
import sync_catalogue as base

Q=re.compile(r'^(?:\d{2,4}p|4[kK])$')
UID=re.compile(r'^[A-Za-z0-9_-]{1,62}$')
FILM_FIELDS='f n z r k s g x l t'.split()
SERIES_FIELDS='sid season episodes kind resolution ext special indexed_at ep_title'.split()

def quality(x):return x if isinstance(x,str) and Q.fullmatch(x) else 'unknown'
def string(x,n):return x[:n] if isinstance(x,str) else ''
def strings(x,n,k):return [string(y,n) for y in x[:k] if isinstance(y,str)] if isinstance(x,(list,tuple)) else []
def stamp(x):
    n=base.integer(x);return n//1_000_000_000 if n>10**12 else min(n,4102444800)
def size(x):return min(base.integer(x),2**53-1)
def movie_files(docs):
    out=[];seen=set();truncated=False
    for d in docs:
        uid=d.get('_id')
        if not isinstance(uid,str) or not UID.fullmatch(uid):truncated=True;continue
        if uid in seen:continue
        seen.add(uid)
        a=[uid,string(d.get('n'),500),size(d.get('z')),quality(d.get('r')),string(d.get('k'),30),string(d.get('s'),30),string(d.get('g'),60),string(d.get('x'),12),strings(d.get('l'),20,12),strings(d.get('t'),30,16)]
        out.append(a)
    out.sort(key=lambda a:(a[3],a[2],a[0]))
    # Rare very large titles fall back to the original full bot listing; never claim completeness.
    bounded=[];used=2
    for a in out:
        n=len(json.dumps(a,ensure_ascii=False,separators=(',',':')).encode())+1
        if len(bounded)>=1000 or used+n>300000:truncated=True;break
        bounded.append(a);used+=n
    return bounded,truncated

def series_summary(docs):
    seasons={};seen=set();truncated=False;latest=None;latest_key=None
    for d in docs:
        uid=d.get('_id')
        if uid is not None and uid in seen:continue
        if uid is not None:seen.add(uid)
        if str(d.get('ext') or '').lower() in base.SUBS:continue
        s=base.integer(d.get('season'))
        if s>9999 or (s not in seasons and len(seasons)>=200):truncated=True;continue
        item=seasons.setdefault(s,{'all':set(),'q':defaultdict(set),'pack':0,'special':0})
        if d.get('kind')=='pack':item['pack']+=1;continue
        if d.get('special'):item['special']+=1;continue
        eps={e for e in (d.get('episodes') or []) if type(e) is int and 0<=e<=99999}
        if not eps:continue
        q=quality(d.get('resolution'));item['all'].update(eps);item['q'][q].update(eps)
        ep=max(eps);key=(s,ep);ts=stamp(d.get('indexed_at'));date=string(d.get('ep_title'),10)
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}',date):date=''
        if latest_key is None or key>latest_key:latest_key=key;latest={'season':s,'episode':ep,'stamp':ts,'qualities':{q},'date':date}
        elif key==latest_key:latest['stamp']=max(latest['stamp'],ts);latest['qualities'].add(q)
    # Match SeriesBot's alias for absolute-numbered, unseasoned episodes.
    alias=(not any(s>0 for s in seasons) and 0 in seasons and bool(seasons[0]['all']))
    result=[]
    for s,item in sorted(seasons.items()):
        result.append({'season':1 if alias and s==0 else s,'total':len(item['all']),'qualities':[{'q':q,'count':len(e)} for q,e in sorted(item['q'].items(),key=lambda x:(x[0]=='unknown',-base.integer(x[0][:-1]),x[0]))],'pack':item['pack'],'special':item['special']})
    if latest:
        if alias:latest['season']=1
        latest['qualities']=sorted(latest['qualities'])
    return {'v':2,'seasons':result,'latest':latest,'truncated':truncated}

def title_page(parts,kind,cursor,n):
    coll='films' if kind=='movie' else 'series_shows';fields=('t','y','n','h','ts','locked') if kind=='movie' else ('title','year','count','hits','added')
    merged={}
    for db in parts:
        with db[coll].find({'_id':{'$gt':cursor}},{k:1 for k in fields},max_time_ms=30000).sort('_id',1).limit(n) as docs:
            for d in docs:
                k=d['_id'];old=merged.get(k)
                if old is None:merged[k]=d
                else:
                    for f in ('n','h','ts') if kind=='movie' else ('count','hits','added'):old[f]=max(base.integer(old.get(f)),base.integer(d.get(f)))
    return [(k,merged[k]) for k in sorted(merged)[:n]]

def detail_filter(kind, field, ids):
    query={field:{'$in':ids}}
    if kind=='movie':
        # Same conservative policy as FilmBot's media_reference.selectable:
        # unknown is not failure; a missing/mismatched source may have a saved ID.
        # Filter on MongoDB, so reusable Telegram IDs never enter the web publisher.
        query['$or']=[{'source_state':{'$nin':['missing','mismatch']}},
                      {'tg_file_id':{'$type':'string','$ne':''}}]
    return query

def load_details(parts,kind,ids):
    by=defaultdict(list);overflow=set();coll,field,fields=('files','f',FILM_FIELDS) if kind=='movie' else ('series_files','sid',SERIES_FIELDS)
    for db in parts:
        with db[coll].find(detail_filter(kind,field,ids),{k:1 for k in fields},batch_size=250,max_time_ms=60000) as cur:
            for d in cur:
                k=d[field]
                if len(by[k])<20000:by[k].append(d)
                else:overflow.add(k)
    return by,overflow

def reviewed_hidden(parts,pairs):
    # Only query targets if this page contains an exact reviewed source.
    # Do not count a withheld title as deleted, or alter the keyset cursor.
    from pathlib import Path
    rules={r['source']:r for r in json.loads((Path(__file__).resolve().parents[1]/'src/catalogue-suppression.json').read_text())}
    candidates={k:rules[k] for k,d in pairs if k in rules and d.get('t')==rules[k]['title'] and d.get('y')==rules[k]['year'] and not d.get('locked') and ('max_source_files' not in rules[k] or base.integer(d.get('n'))<=rules[k]['max_source_files'])}
    if not candidates:return set()
    targets={}
    for db in parts:
        for d in db['films'].find({'_id':{'$in':list({r['target'] for r in candidates.values()})}},{'t':1,'y':1,'n':1},max_time_ms=30000):
            targets[d['_id']]=d
    return {k for k,r in candidates.items() if (t:=targets.get(r['target'])) and t.get('t')==r['target_title'] and t.get('y')==r['target_year'] and base.integer(t.get('n'))>=10}

def build(parts,kind,pairs,title_only=False):
    if kind=='movie':
        hidden=reviewed_hidden(parts,pairs)
        pairs=[(k,d) for k,d in pairs if k not in hidden]
    rows=[];movies=[];ids=[k for k,d in pairs if base.identity(kind,d)]
    if not ids:return rows,movies
    if title_only:
        if kind!='movie':raise ValueError('Title-only is for movies')
        for _,d in pairs:
            row=base.identity(kind,d)
            if row:
                row['added']=stamp(row['added']);row['digest']=base.digest(row);rows.append(row)
        return rows,movies
    by,overflow=load_details(parts,kind,ids)
    for k,d in pairs:
        row=base.identity(kind,d)
        if not row:continue
        if kind=='movie':
            files,truncated=movie_files(by[k]);truncated=truncated or k in overflow
            obj={'id':row['id'],'files':files,'truncated':truncated};obj['digest']=base.digest(obj);movies.append(obj)
            row['details']={'qualities':sorted({a[3] for a in files if a[3]!='unknown'}),'truncated':truncated}
        else:
            row['details']=series_summary(by[k]);row['details']['truncated']|=k in overflow
        row['added']=stamp(row['added']);row['digest']=base.digest(row);rows.append(row)
    return rows,movies

def push(kind,before,after,rows,movies,recent=False,title_only=False):
    b={'source':kind,'before':before,'after':after,'rows':rows,'movies':movies,'recent':recent}
    if title_only:b['titleOnly']=True
    if len(json.dumps(b,ensure_ascii=False,separators=(',',':')).encode())>450000:raise ValueError('Split the batch before upload')
    return base.api('sync/v2',b)

def send_batch(parts,kind,pairs,before,recent=False,title_only=False):
    rows,movies=build(parts,kind,pairs,title_only);after=pairs[-1][0] if pairs else ''
    payload={'rows':rows,'movies':movies}
    if len(json.dumps(payload,ensure_ascii=False,separators=(',',':')).encode())>440000 and len(pairs)>1:
        half=len(pairs)//2;send_batch(parts,kind,pairs[:half],before,recent,title_only);return send_batch(parts,kind,pairs[half:],pairs[half-1][0],recent,title_only)
    result=push(kind,before,after,rows,movies,recent,title_only)
    if isinstance(result,dict):
        print(f'{kind} {"recent" if recent else "sweep"}: accepted={result.get("accepted",0)} changed={result.get("changed",0)} files_changed={result.get("filesChanged",0)} accounting={result.get("accounting")} cursor={after}',flush=True)
    return result

def newest_ids(scores,limit):
    return sorted(scores,key=lambda k:(-scores[k],k))[:limit]

def recovery_channel():
    # Private configuration only; never publish or log the channel identifier.
    value=os.getenv('FILM_RECOVERY_CHANNEL','').strip()
    if not value:return None
    if not re.fullmatch(r'-100\d{7,12}',value):
        raise ValueError('Invalid FILM_RECOVERY_CHANNEL configuration')
    return int(value)

def recent_recovery_ids(parts,n,channel):
    if channel is None or n<=0:return []
    scores={}
    # Use FilmBot's existing (c,m) index. At most 800 file rows per cluster.
    # This is a recent sample, not a complete change feed; full sweep remains.
    for db in parts:
        for d in db.files.find({'c':channel},{'f':1,'m':1,'_id':0},max_time_ms=30000).sort('m',-1).limit(min(n*8,800)):
            fid=d.get('f')
            if isinstance(fid,str) and re.fullmatch(r'[a-f0-9]{10}',fid):
                scores[fid]=max(scores.get(fid,0),base.integer(d.get('m')))
    return newest_ids(scores,n)

def recent_pairs(parts,kind,n):
    # Preserve recency instead of truncating lexicographically sorted hash IDs.
    coll='films' if kind=='movie' else 'series_shows';field='ts' if kind=='movie' else 'added';scores={};now=time.time()
    for db in parts:
        for d in db[coll].find({field:{'$gte':int(now-7*86400)}},{'_id':1,field:1},max_time_ms=30000).sort(field,-1).limit(n):
            k=d['_id'];scores[k]=max(scores.get(k,0),stamp(d.get(field)))
        if kind=='series':
            for low,high in [(int(now-2*86400),int(now)+1),(int((now-2*86400)*1e9),int((now+1)*1e9))]:
                for d in db.series_files.find({'indexed_at':{'$gte':low,'$lte':high}},{'sid':1,'indexed_at':1,'_id':0},max_time_ms=30000).sort('indexed_at',-1).limit(n*4):
                    if d.get('sid'):
                        k=d['sid'];scores[k]=max(scores.get(k,0),stamp(d.get('indexed_at')))
    recovered=recent_recovery_ids(parts,n,recovery_channel()) if kind=='movie' else []
    # Reserve up to n slots for recovered historical titles, then fill remaining
    # slots with ordinary recent titles. Never increase the existing 2*n cap.
    ids=list(dict.fromkeys(recovered+newest_ids(scores,n*2)))[:n*2];merged={}
    for db in parts:
        for d in db[coll].find({'_id':{'$in':ids}},max_time_ms=30000):
            k=d['_id'];old=merged.setdefault(k,d)
            for f in ('n','h','ts') if kind=='movie' else ('count','hits','added'):old[f]=max(base.integer(old.get(f)),base.integer(d.get(f)))
    return [(k,merged[k]) for k in ids if k in merged]

def publish_pages(kind,limit,recent,first_sweep_only=False,title_only=False):
    parts=base.connect(kind)
    try:
        if recent:
            pairs=recent_pairs(parts,kind,recent)
            for off in range(0,len(pairs),10):
                send_batch(parts,kind,pairs[off:off+10],'',True,title_only)
                yield
        checkpoint=base.api('sync/checkpoint?source='+kind)
        if first_sweep_only and checkpoint.get('cycles',0)>0:
            print(kind,'initial sweep complete; recent updates maintained');return
        cursor=checkpoint['cursor'];done=0
        while done<limit:
            pairs=title_page(parts,kind,cursor,min(40 if title_only else 20,limit-done))
            if not pairs:push(kind,cursor,'',[],[],title_only=title_only);print(kind,'completed sweep');break
            send_batch(parts,kind,pairs,cursor,title_only=title_only);cursor=pairs[-1][0];done+=len(pairs)
            print(kind,'scanned',done,'titles; durable cursor',cursor,flush=True)
            yield
    finally:
        for db in parts:db.client.close()

def publish(kind,limit,recent):
    for _ in publish_pages(kind,limit,recent):pass

def publish_balanced(movies,series,recent,first_sweep_only=False,movie_title_only=False):
    # Alternate pages; alternate first source each UTC day to avoid persistent priority.
    specs=[('movie',movies),('series',series)]
    if int(time.time()//86400)%2:specs.reverse()
    active=[publish_pages(kind,limit,recent,first_sweep_only,movie_title_only and kind=='movie') for kind,limit in specs if limit]
    generators=active[:]
    try:
        while active:
            for g in active[:]:
                try:next(g)
                except StopIteration:active.remove(g)
    finally:
        for g in generators:g.close()

def reconcile(kind,batches):
    parts=base.connect(kind)
    try:
        coll,field,fc=('films','f','files') if kind=='movie' else ('series_shows','sid','series_files')
        for _ in range(batches):
            page=base.api('sync/reconcile?source='+kind);ids=page['ids'];keys=[i.split(':')[1] for i in ids];present=set()
            if keys:
                for db in parts:
                    for d in db[coll].find({'_id':{'$in':keys}},{'_id':1,'n':1,'count':1},max_time_ms=30000):
                        if base.integer(d.get('n' if kind=='movie' else 'count')):present.add(d['_id'])
                    # Verify underlying files too: orphaned or stale title counters must not cause deletion.
                    remaining=[k for k in keys if k not in present]
                    if remaining:
                        present.update(db[fc].distinct(field,{field:{'$in':remaining}},maxTimeMS=30000))
            missing=[i for i in ids if i.split(':')[1] not in present]
            result=base.api('sync/reconcile',{'source':kind,'before':page['cursor'],'ids':ids,'missing':missing})
            if result.get('blocked'):
                print(f'{kind}: reconciliation blocked by large source drop; investigate manually');break
            print(f'{kind}: verified {len(ids)}, deleted {result.get("deleted",0)}')
            if not ids:break
    finally:
        for db in parts:db.client.close()

def main():
    p=argparse.ArgumentParser();p.add_argument('--movies',type=int,default=10);p.add_argument('--series',type=int,default=10);p.add_argument('--recent',type=int,default=0);p.add_argument('--enrich',type=int,default=0);p.add_argument('--match',nargs=2);p.add_argument('--reconcile',type=int,default=0,help='Reconciliation pages of 100 titles per source; opt in after validation');p.add_argument('--first-sweep-only',action='store_true');p.add_argument('--seed-dir');p.add_argument('--award-priority',type=int,default=0);p.add_argument('--movie-title-first',action='store_true',help='Import movie titles without releases until both initial title sweeps finish');a=p.parse_args()
    if not base.env('EXIVUM_URL').startswith('https://'):p.error('HTTPS required')
    if not (0<=a.movies<=8000 and 0<=a.series<=2000 and 0<=a.recent<=100 and 0<=a.enrich<=1000 and 0<=a.reconcile<=20 and 0<=a.award_priority<=60):p.error('Invalid limits')
    try:
        if a.match:
            i,m=a.match
            if not base.ID.fullmatch(i):p.error('Invalid ID')
            base.api('admin/metadata',dict(base.get_metadata(i.split(':')[0],int(m)),id=i),admin=True);return
        health=base.api('health')
        if a.movie_title_first and a.movies and not health.get('movieTitleOnly'):
            # Deployment can lag a main-branch workflow push. Do not fall back
            # to reading/uploading releases against an older Worker.
            print('Title-first Worker deployment pending; no import performed.');return
        if health.get('budgetStatus'):
            budget=base.api('sync/budget')
            print('SYNC_BUDGET',json.dumps(budget,sort_keys=True),flush=True)
            remaining=budget['bulkRemaining']
            if remaining<=0:
                print('Bulk write window exhausted; no provider or source queries. Checkpoints retained.',flush=True);return
            if a.enrich and remaining<120:
                print('Insufficient available budget for metadata reservation; enrichment deferred.',flush=True);a.enrich=0
        if a.award_priority and a.movies and health.get('awardPriorityImport') and health.get('budgetStatus') and remaining>=3000:
            from award_import import publish_awards
            try:
                publish_awards(a.award_priority,a.seed_dir,send_batch,include_cinema=health.get('cinemaCollections') is True,extended=health.get('extendedCinemaCollections') is True,editorial=health.get('editorialCollections') is True)
            except base.TMDBRequestError:
                print('::warning::Award provider lookup unavailable; continuing normal import.',flush=True)
            remaining=base.api('sync/budget')['bulkRemaining']
        if a.enrich and health.get('budgetStatus') and a.movies:
            # At most 20% of a small remaining bulk window; preserve room for import.
            a.enrich=min(a.enrich,max(0,remaining//600))
        if a.enrich:
            from metadata_seed import enrich_priority
            try:
                enrich_priority(a.enrich,a.seed_dir)
            except base.TMDBRequestError:
                if not (a.movies or a.series or a.reconcile):raise
                # A provider outage must not block the independent title import.
                # Do not catch catalogue failures, quota stops or source errors here.
                print('::warning::TMDB request failed; metadata paused for this run, continuing catalogue import.',flush=True)
        first_only=False
        if a.first_sweep_only or a.movie_title_first:
            checkpoints=[base.api('sync/checkpoint?source='+kind) for kind in ('movie','series')]
            first_only=not all(c.get('cycles',0)>0 for c in checkpoints)
        title_only=a.movie_title_first and first_only
        if title_only:print('Title-first phase: movie release lists deferred; existing releases preserved.',flush=True)
        elif a.movie_title_first:print('Title coverage sweeps complete: release backfill and maintenance phase.',flush=True)
        publish_balanced(a.movies,a.series,a.recent,first_only,title_only)
        if a.reconcile:
            for kind in ('movie','series'):reconcile(kind,a.reconcile)
    except RuntimeError as e:
        if 'HTTP 423' in str(e):print('Daily budget reached; checkpoints retained.');return
        raise
if __name__=='__main__':main()

