"""Project existing bot briefing snapshots, not raw recovery/upload timestamps.

Reads two operational caches and only bounded exact source identities. No
Telegram access, TMDB requests, catalogue writes, or source file exports.
"""
from datetime import datetime,timedelta,timezone,date
from collections import defaultdict
import math
import time
import sync_catalogue as base

LAGOS=timezone(timedelta(hours=1))
MAX_AGE=86400
MAX_ENTRIES=80
EXCLUDED={'runningman','doraemon','kamenrider','goodmythicalmorning','menonamission','howdoyouplay','kbsdramaspecial','jeopardy','criticalrole','wwemainevent','deslimstemens terwereld'.replace(' ',''),'werweissdennsowas','alfondohaysitio','amadrasta','aiboutokyodetectiveduo','chibimarukochan','sokostuttgart'}
EXCEPTIONS={'thegrahamnortonshow','grahamnortonshow','saturdaynightlive'}
UNSCRIPTED={10763,10764,10766,10767}

def parsed_day(value):
    try:return date.fromisoformat(value)
    except (ValueError,TypeError):return None

def score(r):
    try:
        v=float(r.get('popularity') or 0)
        return v if math.isfinite(v) and 0<=v<=1e9 else 0
    except (ValueError,TypeError):return 0

def trending(r):
    return any(type(n) is int and 1<=n<=20 for n in (r.get('trending') or {}).values())

def week_rank(r):
    rank=(r.get("trending") or {}).get("week")
    return rank if type(rank) is int and 1<=rank<=20 else None

def fresh(data,now):
    ts=data.get('fetched_at',0) if isinstance(data,dict) else 0
    return isinstance(ts,(float,int)) and math.isfinite(ts) and data.get('schema')==1 and 0<=now-ts<=MAX_AGE

def candidate(kind,key,row,released=None,**extra):
    ident=kind+':'+str(key or '')
    if not base.ID.fullmatch(ident) or type(row.get('tmdb')) is not int or row['tmdb']<=0:return None
    return {'id':ident,'tmdb':row['tmdb'],'popularity':score(row),'trending':trending(row),'weekRank':week_rank(row),'released':released.isoformat() if released else None,**extra}

def movie_candidates(data,today):
    out=[]
    for row in data.get('movies',[]):
        if row.get('available') is not True:continue
        premiere=parsed_day(row.get('premiere'))
        events=[d for e in row.get('events',[]) if e.get('kind') in ('digital','physical') and (d:=parsed_day(e.get('date'))) and today-timedelta(days=14)<=d<=today]
        release=max(events) if events and premiere and today-timedelta(days=365)<=premiere<=today else None
        r=candidate('movie',row.get('fid'),row,release)
        if r:out.append(r)
    return out

def series_candidates(data,today):
    grouped=defaultdict(list)
    for e in data.get('availability',[]):grouped[e.get('tmdb')].append(e)
    out=[]
    for show in data.get('shows',[]):
        items=grouped[show['tmdb']];title=base.norm(show.get('title'));pinned=show.get('pinned') is True
        if not items:continue
        active=[r for r in items if r.get('sid') and r.get('status')=='available']
        if not active:continue
        if not pinned:
            if title in EXCLUDED or set(show.get('genre_ids') or [])&UNSCRIPTED and title not in EXCEPTIONS:continue
            if max((r.get('episode',0) for r in items),default=0)>200 or len({r.get('air_date') for r in items})>6 and len(items)>8:continue
            if max((r.get('season',0) for r in items),default=0)>15 and not trending(show):continue
        if len({r['sid'] for r in active})!=1:continue
        due=[(d,r) for r in active if (d:=parsed_day(r.get('air_date'))) and today-timedelta(days=7)<=d<=today and type(r.get('season')) is int and 1<=r['season']<=9999 and type(r.get('episode')) is int and 1<=r['episode']<=99999]
        latest=max(due,key=lambda x:(x[0],x[1]['season'],x[1]['episode'])) if due else None
        r=candidate('series',active[0]['sid'],show,latest[0] if latest else None,**({'season':latest[1]['season'],'episode':latest[1]['episode']} if latest else {}))
        if r:out.append(r)
    return out

def verified_entries(parts,kind,candidates):
    # Conflicting provider bindings and same local ID with different titles/years
    # are held. Limit to the existing snapshot pool (180 films/160 shows).
    by_id=defaultdict(list)
    for e in candidates:by_id[e['id']].append(e)
    mids=defaultdict(set)
    for e in candidates:mids[e['tmdb']].add(e['id'])
    keys=[i.split(':')[1] for i,rows in by_id.items() if len(rows)==1 and len(mids[rows[0]['tmdb']])==1]
    docs=defaultdict(list)
    coll='films' if kind=='movie' else 'series_shows'
    fields={'t':1,'y':1,'n':1} if kind=='movie' else {'title':1,'year':1,'count':1}
    for db in parts:
        for d in db[coll].find({'_id':{'$in':keys}},fields,max_time_ms=30000):
            row=base.identity(kind,d)
            if row:docs[row['id']].append(row)
    out=[]
    for ident,rows in docs.items():
        if len({(r['title'],r['year']) for r in rows})!=1:continue
        r=rows[0]
        out.append({**by_id[ident][0],'title':r['title'],'year':r['year']})
    # Reserve capacity for real dated releases before filling with currently popular titles.
    out.sort(key=lambda r:(r['released'] is None,not r['trending'],-r['popularity'],r['id']))
    weekly=sorted((r for r in out if r.get('weekRank')),key=lambda r:(r['weekRank'],r['id']))
    chosen=out[:MAX_ENTRIES-len(weekly)]
    seen={r['id'] for r in chosen}
    chosen.extend(r for r in weekly if r['id'] not in seen)
    seen={r['id'] for r in chosen}
    return (chosen+[r for r in out if r['id'] not in seen])[:MAX_ENTRIES]

def refresh(kind):
    parts=base.connect(kind)
    try:
        now=time.time();today=datetime.fromtimestamp(now,LAGOS).date()
        collection='film_digest_control' if kind=='movie' else 'series_digest_control'
        # SeriesBot's durable schedule is on the secondary physical database.
        source=parts[-1] if kind=='series' else parts[0]
        data=(source[collection].find_one({'_id':'schedule'},{'data':1},max_time_ms=30000) or {}).get('data') or {}
        if not fresh(data,now):
            print(kind,'snapshot missing/stale; previous feed expires automatically',flush=True);return
        candidates=(movie_candidates if kind=='movie' else series_candidates)(data,today)
        entries=verified_entries(parts,kind,candidates)
        result=base.api('sync/releases',{'source':kind,'fetched':int(data['fetched_at']),'entries':entries})
        print(kind,'candidate identities',len(candidates),'verified entries',len(entries),'dated releases',sum(r['released'] is not None for r in entries),'website snapshot changed',result.get('changed'),flush=True)
    finally:
        for db in parts:db.client.close()

def main():
    for _ in range(24):
        if base.api('health').get('releaseFeed'):break
        time.sleep(15)
    else:raise RuntimeError('Release feed deployment not ready')
    for kind in ('movie','series'):refresh(kind)
    counts=base.api('releases')
    print('Visible website feed:',{k:len(counts[k]) for k in ('movies','episodes','popularMovies','popularSeries')},flush=True)

if __name__=='__main__':
    try:main()
    except Exception as exc:
        print('Release feed failed ('+type(exc).__name__+')',flush=True)
        raise SystemExit(1)
