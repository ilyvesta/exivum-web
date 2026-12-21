"""Prioritize proven canonical movie titles, not stale-row deletes or redirects."""
from collections import Counter,defaultdict
import sync_catalogue as base
from quality_audit import classify,MAX_PAGES
from sync_v2 import build,push,detail_filter

CAP=25

def run():
    parts=base.connect('movie')
    counts=Counter()
    try:
        if not base.api('health').get('movieTitleOnly'):raise RuntimeError('Title-first publisher unavailable')
        if len(parts)!=1:raise RuntimeError('Unexpected film database topology')
        db=parts[0];db.command('ping')
        if not {'films','files','settings'}.issubset(db.list_collection_names()):
            raise RuntimeError('Source collections missing')
        after='';redirects={}
        for _ in range(MAX_PAGES):
            page=base.api('sync/quality-audit?source=movie&after='+after)
            ids=page['ids']
            if len(ids)>100 or any(not base.ID.fullmatch(i) or not i.startswith('movie:') for i in ids):raise RuntimeError('Invalid audit page')
            keys=[i.split(':')[1] for i in ids]
            if keys!=sorted(set(keys)) or any(k<=after for k in keys):raise RuntimeError('Invalid cursor order')
            if keys:classify(parts,'movie',keys,redirects)
            nxt=page['after']
            if nxt is None:break
            if not keys or nxt!=keys[-1]:raise RuntimeError('Invalid audit checkpoint')
            after=nxt
        else:raise RuntimeError('Incomplete audit; not publishing')
        by_target=defaultdict(list)
        for old,target in redirects.items():by_target[target].append(old)
        counts['archive_proven_old_identities']=len(redirects)
        for target,olds in sorted(by_target.items()):
            try:
                web=base.api('title/movie:'+target)
            except RuntimeError as exc:
                if not str(exc).startswith('HTTP 404 ('):raise
            else:
                if web.get('id')=='movie:'+target and base.integer(web.get('count'))>0:counts['already_present_old_identities']+=len(olds)
                else:counts['held_website_identity']+=len(olds)
                continue
            if counts['attempted']>=CAP:
                counts['held_limit']+=len(olds);continue
            # Archive and both sides are checked anew immediately before the
            # title-only publisher. Never retire the old website row here.
            valid=[]
            for old in olds:
                archive=db.settings.find_one({'_id':'film-v6-retired:'+old,'target':target},{'_id':1})
                if archive and not db.films.find_one({'_id':old},{'_id':1}) and not db.files.find_one({'f':old},{'_id':1}):valid.append(old)
            d=db.films.find_one({'_id':target},{'t':1,'y':1,'n':1,'h':1,'ts':1,'locked':1})
            if not valid or not d or d.get('locked') or not base.identity('movie',d) or not db.files.find_one(detail_filter('movie','f',[target]),{'_id':1}):
                counts['held_changed_source']+=len(olds);continue
            rows,movies=build(parts,'movie',[(target,d)],title_only=True)
            if len(rows)!=1 or movies:raise RuntimeError('Invalid title-only projection')
            counts['attempted']+=1
            try:result=push('movie','',target,rows,[],recent=True,title_only=True)
            except RuntimeError as exc:
                if str(exc).startswith(('HTTP 423 (','HTTP 507 (')):
                    counts['budget_or_storage_stop']+=1;break
                raise
            web=base.api('title/movie:'+target)
            if web.get('id')!='movie:'+target or web.get('title')!=rows[0]['title'] or web.get('year')!=rows[0]['year'] or not base.integer(web.get('count')):
                raise RuntimeError('Published target verification failed')
            counts['canonical_titles_verified']+=1;counts['canonical_titles_changed']+=result.get('changed',0);counts['old_identities_with_ready_target']+=len(valid)
        print('ARCHIVED_REPLACEMENTS',dict(counts),flush=True)
        print('No source mutation, stale-row deletion, redirects, or initial sweep checkpoint changes.',flush=True)
    finally:
        for db in parts:db.client.close()
if __name__=='__main__':
    try:run()
    except Exception as e:
        print('Canonical title priority stopped:',type(e).__name__,flush=True)
        raise SystemExit(1)
