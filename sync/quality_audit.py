"""Read-only website quality audit. No catalogue, D1, or cursor writes."""
import json
import time
from collections import Counter
from pathlib import Path
import sync_catalogue as base

MAX_PAGES = 50  # 5,000 candidates per source per run

def classify(parts, kind, keys, redirects=None):
    coll, files, field = ('films', 'files', 'f') if kind == 'movie' else ('series_shows', 'series_files', 'sid')
    count_field = 'n' if kind == 'movie' else 'count'
    populated, documents, file_ids = set(), set(), set()
    for db in parts:
        for row in db[coll].find({'_id': {'$in': keys}}, {'_id': 1, count_field: 1}, max_time_ms=30000):
            documents.add(row['_id'])
            if base.integer(row.get(count_field)):
                populated.add(row['_id'])
        file_ids.update(db[files].distinct(field, {field: {'$in': keys}}, maxTimeMS=30000))
    result = Counter()
    result['source_present_with_files'] = len(populated & file_ids)
    result['source_files_with_missing_or_empty_identity'] = len(file_ids - populated)
    result['source_positive_count_without_files'] = len(populated - file_ids)
    absent = set(keys) - documents - file_ids
    result['source_empty_identity'] = len(documents - populated - file_ids)
    result['source_absent'] = len(absent)
    if kind == 'movie' and absent:
        db = parts[0]
        archive_prefix = 'film-v6-retired:'
        archives = list(db.settings.find({'_id': {'$in': [archive_prefix + k for k in absent]}},
                                         {'_id': 1, 'target': 1}, max_time_ms=30000))
        targets = {r['target'] for r in archives if isinstance(r.get('target'), str)
                   and base.ID.fullmatch('movie:' + r['target']) and r['target'] not in absent}
        live = {r['_id'] for r in db.films.find({'_id': {'$in': list(targets)}, 'n': {'$gt': 0}}, {'_id':1}, max_time_ms=30000)}
        with_files = set(db.files.distinct('f', {'f': {'$in': list(live)}}, maxTimeMS=30000)) if live else set()
        verified = {r['_id'][len(archive_prefix):]: r['target'] for r in archives if isinstance(r.get('target'), str) and r['target'] in with_files}
        result['archived_redirect_to_populated_target'] = len(verified)
        if redirects is not None:
            redirects.update(verified)
    return result

def check_website_targets(redirects):
    # Count old identities, not distinct replacement IDs. Missing targets must
    # be held until the existing publisher catches up; never delete old rows.
    result = Counter()
    states = {}
    for target in set(redirects.values()):
        try:
            item = base.api('title/movie:' + target)
        except RuntimeError as exc:
            if not str(exc).startswith('HTTP 404 ('):
                raise
            states[target] = False
        else:
            states[target] = item.get('id') == 'movie:' + target and base.integer(item.get('count')) > 0
    if redirects:
        result['archived_redirect_target_on_website'] = sum(states[target] for target in redirects.values())
        result['archived_redirect_target_not_ready'] = len(redirects) - result['archived_redirect_target_on_website']
    return result

def audit(kind):
    parts = base.connect(kind)
    try:
        for db in parts:
            db.command('ping')
            expected = {'films', 'files'} if kind == 'movie' else {'series_shows', 'series_files'}
            if not expected.issubset(db.list_collection_names()):
                raise RuntimeError('Source collections missing; no absence inference')
        totals, after, redirects = Counter(), '', {}
        for _ in range(MAX_PAGES):
            page = base.api('sync/quality-audit?source=' + kind + '&after=' + after)
            ids = page['ids']
            if len(ids) > 100 or any(not base.ID.fullmatch(i) or not i.startswith(kind + ':') for i in ids):
                raise RuntimeError('Invalid audit page')
            keys = [i.split(':')[1] for i in ids]
            if keys != sorted(set(keys)) or any(k <= after for k in keys):
                raise RuntimeError('Invalid audit order')
            totals['examined'] += len(keys)
            if keys:
                totals.update(classify(parts, kind, keys, redirects))
            nxt = page['after']
            if nxt is None:
                totals.update(check_website_targets(redirects))
                return dict(totals), True
            if not keys or nxt != keys[-1]:
                raise RuntimeError('Audit cursor mismatch')
            after = nxt
        totals.update(check_website_targets(redirects))
        return dict(totals), False
    finally:
        for db in parts:
            db.client.close()

def main():
    # The Cloudflare Git deployment can start just after the workflow.
    for attempt in range(24):
        if base.api('health').get('qualityGuardRevision', 0) >= 2:
            break
        time.sleep(15)
    else:
        raise RuntimeError('Quality guard deployment not ready')
    result = {}
    for kind in ('movie', 'series'):
        counts, complete = audit(kind)
        result[kind] = {**counts, 'complete': complete}
    result['catalogue_writes'] = 0
    result['website_writes'] = 0
    print(json.dumps(result, sort_keys=True), flush=True)
    Path('quality-audit.json').write_text(json.dumps(result, indent=2) + '\n')

if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        print('Quality audit failed (' + type(exc).__name__ + ')')
        raise SystemExit(1)
