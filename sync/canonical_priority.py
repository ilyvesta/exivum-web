"""Publish reviewed canonical replacements first; never alter the main sweep."""
from pathlib import Path
import json
import sync_catalogue as base
import sync_v2 as sync

def publish(parts):
    rows=json.loads((Path(__file__).resolve().parents[1]/'src/catalogue-suppression.json').read_text())
    targets={r['target']:(r['target_title'],r['target_year']) for r in rows}
    if len(targets)>60:raise ValueError('Canonical priority batch exceeds 60 titles')
    found={}
    for db in parts:
        for d in db['films'].find({'_id':{'$in':list(targets)}},{'t':1,'y':1,'n':1,'h':1,'ts':1},max_time_ms=30000):
            if d['_id'] in targets and (d.get('t'),d.get('y'))==targets[d['_id']] and base.integer(d.get('n'))>=10:
                found[d['_id']]=d
    pairs=sorted(found.items())
    for i in range(0,len(pairs),10):
        sync.send_batch(parts,'movie',pairs[i:i+10],'',True,True)
    print(f'Canonical priority: {len(pairs)}/{len(targets)} verified source identities, title-only, no main cursor change')

def main():
    if not base.api('health').get('reviewedCatalogueSuppression'):
        raise SystemExit('Exivum suppression deployment is not live')
    parts=base.connect('movie')
    try:publish(parts)
    finally:
        for db in parts:db.client.close()

if __name__=='__main__':main()
