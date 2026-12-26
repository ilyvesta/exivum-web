"""Read-only operations snapshot. No bot connections, catalogue mutations or provider calls."""
import json,time
import sync_catalogue as base

def snapshot(api=base.api,now=None):
    now=int(time.time()) if now is None else int(now)
    health=api('health')
    if health.get('ok') is not True:raise RuntimeError('Website health check failed')
    result={'version':health.get('version'),'season_links':bool(health.get('seasonLinks')),
            'movie_files':bool(health.get('movieFiles')),'budget':None,'sweeps':{},
            'release_feeds':{},'warnings':[]}
    if health.get('budgetStatus'):result['budget']=api('sync/budget')
    for kind in ('movie','series'):
        cp=api('sync/checkpoint?source='+kind)
        result['sweeps'][kind]={'completed_cycles':cp.get('cycles',0),'cursor_present':bool(cp.get('cursor'))}
    feed=api('releases')
    for kind,rail,max_age in (('movie','movies',24*3600),('series','episodes',12*3600)):
        fetched=feed.get('fetched',{}).get(kind)
        age=now-fetched if type(fetched) is int and 0<fetched<=now else None
        result['release_feeds'][kind]={'age_hours':round(age/3600,1) if age is not None else None,'recent_cards':len(feed.get(rail,[]))}
        if age is None or age>=max_age:result['warnings'].append(kind+' release feed absent or stale')
    if not result['season_links']:result['warnings'].append('Season links disabled')
    if not result['movie_files']:result['warnings'].append('Movie files binding unavailable')
    return result

if __name__=='__main__':
    result=snapshot()
    print('VESTA_HEALTH',json.dumps(result,sort_keys=True),flush=True)
    for message in result['warnings']:print('::warning::'+message,flush=True)
