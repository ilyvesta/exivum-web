"""Project existing bot briefing snapshots, not raw recovery/upload timestamps.

Reads two operational caches and only bounded exact source identities. No
Telegram access, catalogue writes, or source file exports. Bounded TMDB reads verify first home dates and weekly anime ranks.
"""
from datetime import datetime,timedelta,timezone,date
from collections import defaultdict
import math
import os
import time
import sync_catalogue as base

LAGOS=timezone(timedelta(hours=1))
MAX_AGE=86400
MAX_ENTRIES=80
EXCLUDED={'runningman','doraemon','kamenrider','goodmythicalmorning','menonamission','howdoyouplay','kbsdramaspecial','jeopardy','criticalrole','wwemainevent','deslimstemens terwereld'.replace(' ',''),'werweissdennsowas','alfondohaysitio','amadrasta','aiboutokyodetectiveduo','chibimarukochan','sokostuttgart'}
EXCEPTIONS={'thegrahamnortonshow','grahamnortonshow','saturdaynightlive'}
UNSCRIPTED={10763,10764,10766,10767}
VERIFIED_REALITY={249522}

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
        events=[d for e in row.get('events',[]) if e.get('kind') in ('digital','physical') and (d:=parsed_day(e.get('date'))) and d<=today]
        first=min(events) if events else None
        release=first if first and today-timedelta(days=14)<=first<=today and premiere and today-timedelta(days=365)<=premiere<=today else None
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
            genres=set(show.get('genre_ids') or [])
            reality=10764 in genres and not genres&{10766,10767} and (show.get('tmdb') in VERIFIED_REALITY or trending(show))
            if title in EXCLUDED or genres&UNSCRIPTED and title not in EXCEPTIONS and not reality:continue
            if max((r.get('episode',0) for r in items),default=0)>200 or len({r.get('air_date') for r in items})>6 and len(items)>8:continue
            if max((r.get('season',0) for r in items),default=0)>15 and not trending(show):continue
        if len({r['sid'] for r in active})!=1:continue
        due=[(d,r) for r in active if (d:=parsed_day(r.get('air_date'))) and today-timedelta(days=7)<=d<=today and type(r.get('season')) is int and 1<=r['season']<=9999 and type(r.get('episode')) is int and 1<=r['episode']<=99999]
        latest=max(due,key=lambda x:(x[0],x[1]['season'],x[1]['episode'])) if due else None
        r=candidate('series',active[0]['sid'],show,latest[0] if latest else None,**({'season':latest[1]['season'],'episode':latest[1]['episode']} if latest else {}))
        if r:out.append(r)
    return out

def verified_entries(parts,kind,candidates,*,defer_selection=False):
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
    return out if defer_selection else select_entries(out)

def select_entries(out):
    # Confirm dates before spending snapshot capacity. Within real releases,
    # keep the newest dates first; trending and popularity break ties.
    out=sorted(out,key=lambda r:(r['released'] is None,-(parsed_day(r['released']).toordinal() if r['released'] else 0),not r['trending'],-r['popularity'],r['id']))
    weekly=sorted((r for r in out if r.get('weekRank')),key=lambda r:(r['weekRank'],r['id']))
    chosen=out[:MAX_ENTRIES-len(weekly)]
    seen={r['id'] for r in chosen}
    chosen.extend(r for r in weekly if r['id'] not in seen)
    seen={r['id'] for r in chosen}
    return (chosen+[r for r in out if r['id'] not in seen])[:MAX_ENTRIES]

def first_home_date(data):
    dates=[d for region in data.get('results',[]) for event in region.get('release_dates',[]) if event.get('type') in (4,5) and (d:=parsed_day(str(event.get('release_date') or '')[:10]))]
    return min(dates) if dates else None

def confirm_home_dates(entries,today,enabled):
    # Bot digest only contains a rolling +/-14-day slice. Use the complete
    # provider release-date history before declaring a first home release.
    # Failed/missing evidence is held, not replaced by a later regional date.
    for r in entries:
        if not r.get('released'):continue
        r['released']=None
        if not enabled:continue
        try:first=first_home_date(base.tmdb('movie/'+str(r['tmdb'])+'/release_dates'))
        except base.TMDBRequestError:
            print('Home release verification unavailable; holding unconfirmed dates',flush=True);enabled=False;continue
        if first and today-timedelta(days=14)<=first<=today:r['released']=first.isoformat()
    return entries

def weekly_anime(parts,entries,rank_max=400):
    # TMDB has no anime-only weekly endpoint. Scan its first twenty weekly TV
    # pages, filter Japanese animation by provider genre/origin, then intersect
    # verified catalogue IDs. Rank is the real TV weekly position, not a
    # historical popularity score or an invented anime rank.
    ranked={}
    try:
        for page in range(1,1+min(20,max(1,rank_max//20))):
            data=base.tmdb('trending/tv/week',page=page,language='en-US')
            for i,r in enumerate(data.get('results',[])):
                mid=r.get('id')
                if type(mid) is int and mid>0 and not r.get('adult') and 16 in (r.get('genre_ids') or []) and 'JP' in (r.get('origin_country') or []):
                    ranked.setdefault(mid,((page-1)*20+i+1,score(r)))
            if page>=int(data.get('total_pages') or 1):break
    except base.TMDBRequestError:
        print('Weekly anime provider unavailable; existing TV weekly ranks retained',flush=True);return entries
    if not ranked:return entries
    ids=list(ranked)
    rows=[r for start in range(0,len(ids),100) for r in base.api('sync/weekly-anime',{'ids':ids[start:start+100]})['items']]
    candidates=[{'id':r['id'],'tmdb':r['tmdb_id'],'popularity':ranked[r['tmdb_id']][1],'trending':True,'weekRank':None,'animeRank':ranked[r['tmdb_id']][0],'released':None} for r in rows if r['tmdb_id'] in ranked]
    verified=verified_entries(parts,'series',candidates)
    by_id={r['id']:r for r in entries}
    for r in verified:
        if r['id'] in by_id:by_id[r['id']]['animeRank']=r['animeRank']
        else:by_id[r['id']]=r
    anime=sorted((r for r in by_id.values() if r.get('animeRank')),key=lambda r:r['animeRank'])[:24]
    primary=[r for r in entries if r.get('weekRank') or r.get('released')]
    # Keep the dedicated anime allowance even when a busy release day fills
    # the regular TV snapshot. 56 remaining slots cover the 24 visible
    # latest episodes and up to 20 weekly TV ranks.
    selected={r['id']:r for r in [*anime,*primary,*entries]}
    return list(selected.values())[:MAX_ENTRIES]

def refresh(kind,enabled=False,anime_enabled=False,rank_max=100):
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
        entries=verified_entries(parts,kind,candidates,defer_selection=kind=='movie')
        if kind=='movie':entries=select_entries(confirm_home_dates(entries,today,enabled))
        elif enabled and anime_enabled:entries=weekly_anime(parts,entries,rank_max)
        result=base.api('sync/releases',{'source':kind,'fetched':int(data['fetched_at']),'entries':entries})
        print(kind,'candidate identities',len(candidates),'verified entries',len(entries),'dated releases',sum(r['released'] is not None for r in entries),'website snapshot changed',result.get('changed'),flush=True)
    finally:
        for db in parts:db.client.close()

def main():
    for _ in range(24):
        health=base.api('health')
        if health.get('releaseFeed') and health.get('weeklyAnime'):break
        time.sleep(15)
    else:raise RuntimeError('Release feed deployment not ready')
    enabled=os.getenv('TMDB_ENABLED','yes')!='no' and bool(os.getenv('TMDB_READ_TOKEN'))
    for kind in ('movie','series'):refresh(kind,enabled,health.get('weeklyAnime') is True,health.get('weeklyAnimeRankMax',100))
    counts=base.api('releases')
    print('Visible website feed:',{k:len(counts[k]) for k in ('movies','episodes','popularMovies','popularSeries','weeklyAnime')},flush=True)

if __name__=='__main__':
    try:main()
    except Exception as exc:
        print('Release feed failed ('+type(exc).__name__+')',flush=True)
        raise SystemExit(1)
