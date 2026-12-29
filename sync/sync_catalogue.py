#!/usr/bin/env python3
"""Read-only Exivum catalogue publisher. Run on a trusted machine, not the bot.
No Telegram message IDs, channel IDs, filenames, user data or secrets are exported.
"""
import argparse, hashlib, json, os, re, sqlite3, time, unicodedata
from collections import defaultdict
from urllib.request import Request, urlopen
from urllib.parse import urlencode
from urllib.error import HTTPError, URLError

ID = re.compile(r'^(movie:[a-f0-9]{10}|series:[a-f0-9]{12})$')
SUBS = {'srt','ass','ssa','vtt','sub','idx'}
def env(k,default=None):
    v=os.getenv(k,default)
    if not v: raise SystemExit(f'Missing environment variable: {k}')
    return v

def request(url, token, payload=None):
    data=None if payload is None else json.dumps(payload,ensure_ascii=False,separators=(',',':')).encode()
    req=Request(url,data=data,headers={'Authorization':'Bearer '+token,'Content-Type':'application/json','User-Agent':'ExivumWeb/1.0'})
    for attempt in range(4):
        try:
            with urlopen(req,timeout=35) as r: return json.load(r)
        except HTTPError as e:
            if e.code not in (429,500,502,503,504) or attempt==3: raise RuntimeError(f'HTTP {e.code} ({url.split("?")[0]})') from None
            time.sleep(min(60,max(2**attempt,int(e.headers.get('Retry-After','0')) if e.headers.get('Retry-After','').isdigit() else 0)))
        except (URLError,TimeoutError):
            if attempt==3: raise RuntimeError('Network failure') from None
            time.sleep(2**attempt)

def api(path,payload=None,admin=False):
    return request(env('EXIVUM_URL').rstrip('/')+'/api/'+path,env('ADMIN_TOKEN' if admin else 'SYNC_TOKEN'),payload)

class TMDBRequestError(RuntimeError):
    """Provider request failed; distinct from a catalogue or source failure."""

def tmdb(path,**params):
    try:
        return request('https://api.themoviedb.org/3/'+path+('?'+urlencode(params) if params else ''),env('TMDB_READ_TOKEN'))
    except RuntimeError as e:
        raise TMDBRequestError(str(e)) from None

def norm(x):
    x=unicodedata.normalize('NFKD',str(x or '')).casefold()
    return ''.join(c for c in x if c.isalnum() and not unicodedata.combining(c))

def integer(x):
    try:return max(0,int(x or 0))
    except (ValueError,TypeError,OverflowError):return 0

def identity(kind,d):
    key='movie' if kind=='movie' else 'series'
    ident=key+':'+str(d['_id']);title=d.get('t' if kind=='movie' else 'title');count=integer(d.get('n' if kind=='movie' else 'count'))
    if not ID.fullmatch(ident) or not isinstance(title,str) or not title.strip() or not count:return None
    return {'id':ident,'title':title.strip()[:240],'year':integer(d.get('y' if kind=='movie' else 'year')) or None,'count':count,'hits':integer(d.get('h' if kind=='movie' else 'hits')),'added':integer(d.get('ts' if kind=='movie' else 'added'))}

def digest(x):return hashlib.sha256(json.dumps(x,sort_keys=True,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()

def read_titles(parts,kind):
    coll='films' if kind=='movie' else 'series_shows'; projection={k:1 for k in ('t','y','n','h','ts') if kind=='movie'} if kind=='movie' else {k:1 for k in ('title','year','count','hits','added')}
    rows={};conflicts=set()
    for db in parts:
        with db[coll].find({},projection,batch_size=250,max_time_ms=120000) as cur:
            for doc in cur:
                row=identity(kind,doc)
                if not row:continue
                old=rows.get(row['id'])
                if old:
                    if (old['title'],old['year'])!=(row['title'],row['year']):conflicts.add(row['id'])
                    # Same ID across clusters is anomalous. Primary wins title; counts are not summed.
                    old['count']=max(old['count'],row['count']);old['hits']=max(old['hits'],row['hits']);old['added']=max(old['added'],row['added'])
                else:rows[row['id']]=row
    if conflicts:print(f'Warning: {len(conflicts)} conflicting duplicate identities; primary identity retained.')
    return rows

def summarise(kind,docs):
    qualities=set();seasons={};truncated=False;total=0
    for d in docs:
        if str(d.get('x' if kind=='movie' else 'ext') or '').lower() in SUBS:continue
        q=str(d.get('r' if kind=='movie' else 'resolution') or '')
        if re.fullmatch(r'\d{3,4}p|4K',q,re.I):qualities.add(q.lower())
        if kind=='series':
            s=integer(d.get('season'))
            if s not in seasons and len(seasons)>=100:truncated=True;continue
            item=seasons.setdefault(s,{'season':s,'episodes':set(),'pack':False})
            if d.get('kind')=='pack':item['pack']=True
            for e in d.get('episodes') or []:
                if not isinstance(e,int) or e<0 or e>99999:continue
                if e not in item['episodes']:
                    if total>=4000:truncated=True;continue
                    item['episodes'].add(e);total+=1
    return {'qualities':sorted(qualities,key=lambda q:integer(q[:-1]),reverse=True),'seasons':[dict(v,episodes=sorted(v['episodes'])) for _,v in sorted(seasons.items())],'truncated':truncated}

def details(parts,kind,ids):
    coll='files' if kind=='movie' else 'series_files';field='f' if kind=='movie' else 'sid';fields=(field,'r','x') if kind=='movie' else (field,'season','episodes','kind','resolution','ext');by=defaultdict(list);oversize=set()
    for db in parts:
        with db[coll].find({field:{'$in':ids}},{k:1 for k in fields}|{'_id':0},batch_size=250,max_time_ms=120000) as cur:
            for d in cur:
                k=d.get(field)
                if len(by[k])<10000:by[k].append(d)
                else:oversize.add(k)
    out={k:summarise(kind,by[k]) for k in ids}
    for k in oversize:out[k]['truncated']=True
    return out

def connect(kind):
    from pymongo import MongoClient
    prefix='FILM' if kind=='movie' else 'SERIES'; default='moviebot' if kind=='movie' else 'seriesbot';parts=[]
    c=MongoClient(env(prefix+'_MONGO_URI'),serverSelectionTimeoutMS=15000,socketTimeoutMS=150000,appname='exivum-web-readonly');parts.append(c[env(prefix+'_DB',default)])
    if kind=='series':
        # Explicitly require the second cluster unless operator confirms single-cluster setup.
        if os.getenv('SERIES_MONGO_URI_2'):
            c=MongoClient(env('SERIES_MONGO_URI_2'),serverSelectionTimeoutMS=15000,socketTimeoutMS=150000,appname='exivum-web-readonly');parts.append(c[env('SERIES_DB_2',os.getenv('SERIES_DB','seriesbot'))])
        elif os.getenv('SERIES_SINGLE_CLUSTER')!='yes':raise SystemExit('Set SERIES_MONGO_URI_2 (both clusters) or SERIES_SINGLE_CLUSTER=yes if truly single-cluster.')
    return parts

def publish(state,kind,limit,refresh_days,prune=False):
    parts=connect(kind)
    try:
        rows=read_titles(parts,kind);print(f'{kind}: {len(rows)} active titles read')
        now=int(time.time());previous={r[0]:r[1:] for r in state.execute('SELECT id,base,details,refreshed,missing FROM synced WHERE id LIKE ?', (kind+':%',))}
        # New/revised titles first, then oldest stale detail rows. Bound write work per run.
        def due(row):
            p=previous.get(row['id']);return not p or p[0]!=digest(row) or p[2]<now-refresh_days*86400
        pending=sorted((r for r in rows.values() if due(r)),key=lambda r:(r['id'] in previous,previous.get(r['id'],('', '',0,0))[2],-r['added']))
        for off in range(0,min(limit,len(pending)),10):
            group=pending[off:min(off+10,limit)];ids=[r['id'].split(':')[1] for r in group];data=details(parts,kind,ids);payload=[];updates=[]
            for r in group:
                d=data[r['id'].split(':')[1]];row=dict(r,details=d);row['digest']=digest(row);payload.append(row);updates.append((r['id'],digest(r),json.dumps(d),now))
            # At most ten rows (each summary has at most 4000 episode numbers).
            api('sync/upsert',{'rows':payload});state.executemany('INSERT INTO synced(id,base,details,refreshed,missing) VALUES(?,?,?,?,0) ON CONFLICT(id) DO UPDATE SET base=excluded.base,details=excluded.details,refreshed=excluded.refreshed,missing=0',updates);state.commit();time.sleep(.25)
        # No automatic deletions. Explicit --prune, two successful full reads, safeguard large drops.
        if prune and previous and rows and len(rows)>=len(previous)*.90:
            absent=[i for i in previous if i not in rows];confirmed=[i for i in absent if previous[i][3]>=1]
            for off in range(0,min(len(confirmed),limit),25):
                batch=confirmed[off:min(off+25,limit)];api('sync/delete',{'ids':batch});state.executemany('DELETE FROM synced WHERE id=?',[(i,) for i in batch]);state.commit()
            state.executemany('UPDATE synced SET missing=missing+1 WHERE id=?',[(i,) for i in absent if i not in confirmed]);state.commit()
        state.executemany('UPDATE synced SET missing=0 WHERE id=? AND missing>0',[(i,) for i in rows]);state.commit()
        print(f'{kind}: published {min(limit,len(pending))}, {max(0,len(pending)-limit)} remaining/refresh due')
    finally:
        for db in parts:db.client.close()

def exact_match(row,results):
    is_movie=row['kind']=='movie';names=('title','original_title') if is_movie else ('name','original_name');date='release_date' if is_movie else 'first_air_date';key=norm(row['title']);year=row.get('year')
    if not key or not year:return None
    candidates={r['id']:r for r in results if r.get('id') and any(norm(r.get(k))==key for k in names) and str(r.get(date,'') or '')[:4]==str(year)}
    return next(iter(candidates)) if len(candidates)==1 else None

def director_credits(crew):
    # TMDB crew jobs identify actual directors, not producers or namesakes.
    result=[];seen=set()
    for person in crew:
        ident=person.get('id');name=person.get('name')
        if person.get('job')!='Director' or type(ident) is not int or not 0<ident<=2147483647 or not isinstance(name,str) or not name.strip() or ident in seen:continue
        result.append({'id':ident,'name':name.strip()[:120]});seen.add(ident)
        if len(result)==8:break
    return result

def get_director_credits(mid):
    d=tmdb('movie/'+str(mid)+'/credits',language='en-US')
    # Missing/malformed response is a retry, not a confirmed empty filmography.
    if d.get('id')!=mid or not isinstance(d.get('crew'),list):raise TMDBRequestError('Invalid movie credits response')
    return director_credits(d['crew'])

def get_metadata(kind,mid):
    d=tmdb(('movie' if kind=='movie' else 'tv')+'/'+str(mid),append_to_response='credits,videos',language='en-US');crew=d.get('credits',{}).get('crew',[]);cast=d.get('credits',{}).get('cast',[]);videos=d.get('videos',{}).get('results',[])
    trailer=next((v.get('key') for v in videos if v.get('site')=='YouTube' and v.get('type')=='Trailer' and v.get('official')),None)
    anime=kind=='series' and 'JP' in (d.get('origin_country') or []) and any(g.get('id')==16 for g in d.get('genres',[]))
    return {'tmdb_id':mid,'anime':anime,'status':'matched','meta':{'poster':d.get('poster_path'),'backdrop':d.get('backdrop_path'),'overview':d.get('overview'),'genres':[g['name'] for g in d.get('genres',[])],'runtime':d.get('runtime') or next(iter(d.get('episode_run_time') or [0]),0),'rating':d.get('vote_average'),'votes':d.get('vote_count'),'popularity':d.get('popularity'),'cast':[{'name':c.get('name'),'character':c.get('character'),'photo':c.get('profile_path')} for c in cast[:8]],'director':next((x.get('name') for x in crew if x.get('job')=='Director'),None),**({'directors':director_credits(crew)} if kind=='movie' and isinstance(d.get('credits',{}).get('crew'),list) else {}),'trailer':trailer,'status':d.get('status')}}

def enrich(limit):
    done=0
    while done<limit:
        rows=api('sync/pending')['items'][:min(25,limit-done)]
        if not rows:break
        for r in rows:
            params={'query':r['title'],'include_adult':'false','language':'en-US'}
            if r['year']:params['year' if r['kind']=='movie' else 'first_air_date_year']=r['year']
            result=tmdb('search/'+('movie' if r['kind']=='movie' else 'tv'),**params)
            mid=exact_match(r,result.get('results',[])) if result.get('total_pages',1)<=1 else None
            meta=get_metadata(r['kind'],mid) if mid else {'status':'review'}
            api('sync/metadata',dict(meta,id=r['id'],digest=r['digest']));done+=1;time.sleep(.25)
        print(f'Metadata processed: {done}')

def main():
    p=argparse.ArgumentParser();p.add_argument('--source',choices=['movie','series','both'],default='both');p.add_argument('--limit',type=int,default=1000,help='Maximum title writes per source per run');p.add_argument('--refresh-days',type=int,default=7);p.add_argument('--enrich',type=int,default=0,help='TMDB matches per run; requires permitted use');p.add_argument('--metadata-only',action='store_true');p.add_argument('--prune',action='store_true');p.add_argument('--state',default='exivum-sync.sqlite');p.add_argument('--match',nargs=2,metavar=('CATALOGUE_ID','TMDB_ID'));a=p.parse_args()
    if not env('EXIVUM_URL').startswith('https://'):raise SystemExit('HTTPS website required')
    if a.match:
        i,m=a.match
        if not ID.fullmatch(i):raise SystemExit('Invalid title ID')
        api('admin/metadata',dict(get_metadata(i.split(':')[0],int(m)),id=i),admin=True);return
    if not 1<=a.limit<=5000 or not 1<=a.refresh_days<=365 or not 0<=a.enrich<=2000:raise SystemExit('Invalid limits')
    if not a.metadata_only:
        with sqlite3.connect(a.state) as state:
            state.execute('CREATE TABLE IF NOT EXISTS synced(id TEXT PRIMARY KEY,base TEXT,details TEXT,refreshed INTEGER,missing INTEGER DEFAULT 0)');state.commit()
            # Exclusive local lock: prevents simultaneous publishers sharing this state.
            lock=sqlite3.connect(a.state+'.lock',timeout=1)
            try:
                lock.execute('BEGIN EXCLUSIVE')
                for k in ('movie','series') if a.source=='both' else (a.source,):publish(state,k,a.limit,a.refresh_days,a.prune)
            finally:lock.close()
    if a.enrich:enrich(a.enrich)
if __name__=='__main__':main()

