import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readFileSync} from 'node:fs';import worker,{cleanRow,searchQuery,metadata} from '../src/worker.mjs';
const schema=readFileSync(new URL('../migrations/0001_catalogue.sql',import.meta.url),'utf8');
const makeDB=()=>{const sql=new DatabaseSync(':memory:');sql.exec(schema);sql.exec(readFileSync(new URL('../migrations/0002_web_v2.sql',import.meta.url),'utf8'));sql.exec(readFileSync(new URL('../migrations/0003_release_snapshots.sql',import.meta.url),'utf8'));sql.exec(readFileSync(new URL('../migrations/0004_director_credits.sql',import.meta.url),'utf8'));sql.exec(readFileSync(new URL('../migrations/0005_display_title.sql',import.meta.url),'utf8'));const prepare=q=>{let a=[];const stmt={query:q,bind(...v){a=v;return stmt},async all(){return {results:sql.prepare(q).all(...a)}},async first(){return sql.prepare(q).get(...a)||null},async run(){const r=sql.prepare(q).run(...a);return {meta:{changes:Number(r.changes)}}}};return stmt};return {sql,prepare,async batch(stmts){sql.exec('BEGIN');try{const r=[];for(const s of stmts)r.push(await (/^SELECT\b/.test(s.query)?s.all():s.run()));sql.exec('COMMIT');return r}catch(e){sql.exec('ROLLBACK');throw e}}}};
const token='s'.repeat(48),admin='a'.repeat(48);const row={id:'movie:123456789a',title:'Sample Movie',year:2020,count:2,hits:5,added:1700000000,details:{qualities:['1080p']},digest:'1'.repeat(64)};const series={...row,id:'series:123456789abc',title:'Sample Show',details:{seasons:[{season:1,episodes:[2,1,2],pack:true}]},digest:'2'.repeat(64)};
const env=()=>({DB:makeDB(),SYNC_TOKEN:token,ADMIN_TOKEN:admin});
const call=(e,path,data,key)=>worker.fetch(new Request('https://example.test/api/'+path,{method:data===undefined?'GET':'POST',headers:key?{Authorization:'Bearer '+key,'content-type':'application/json'}:{},body:data===undefined?undefined:JSON.stringify(data)}),e);
async function add(e,rows=[row,series]){const r=await call(e,'sync/upsert',{rows},token);assert.equal(r.status,200);return r.json()}
test('valid IDs match both source algorithms; unsafe values removed',()=>{assert.equal(cleanRow(row).kind,'movie');assert.deepEqual(JSON.parse(cleanRow(series).details).seasons[0].episodes,[1,2]);assert.throws(()=>cleanRow({...row,id:'movie:abc'}));assert.equal(metadata({poster:'https://evil.test/a.jpg'}).poster,null);assert.equal(searchQuery('a" OR * b'),'"a"* AND "OR"* AND "b"*')});
test('protected import, separate admin credentials, malformed input',async()=>{const e=env();assert.equal((await call(e,'sync/upsert',{rows:[row]})).status,401);assert.equal((await call(e,'sync/upsert',{rows:[row]},admin)).status,401);assert.equal((await call(e,'admin/review',undefined,token)).status,401);assert.equal((await call(e,'sync/upsert',{rows:[{...row,id:'invalid'}]},token)).status,400);assert.equal((await call(e,'sync/upsert',{rows:[row]},token)).status,200)});
test('browse, detail, filter, FTS prefix and SQL injection resistance',async()=>{const e=env();await add(e);const list=await (await call(e,'titles?q=sam&kind=movie&year=2020')).json();assert.equal(list.items.length,1);assert.equal(list.items[0].id,row.id);assert.equal((await (await call(e,'titles?q=%22%20OR%20%2A')).json()).items.length,0);const d=await (await call(e,'title/'+encodeURIComponent(series.id))).json();assert.equal(d.details.seasons[0].pack,true);assert.equal((await call(e,'title/nope')).status,404)});
test('metadata match, stale digest guard, locked correction survives rename',async()=>{const e=env();await add(e);const m={id:row.id,digest:row.digest,status:'matched',tmdb_id:123,meta:{overview:'Description',poster:'/abc.jpg'}};assert.equal((await (await call(e,'sync/metadata',m,token)).json()).changed,1);assert.equal((await (await call(e,'sync/metadata',{...m,digest:'9'.repeat(64)},token)).json()).changed,0);await call(e,'admin/metadata',{...m,tmdb_id:456},admin);await add(e,[{...row,title:'Renamed',digest:'3'.repeat(64)}]);const d=await (await call(e,'title/'+row.id)).json();assert.equal(d.tmdb_id,456);assert.equal(d.title,'Renamed');assert.equal((await (await call(e,'titles?q=Renamed')).json()).items.length,1);assert.equal((await (await call(e,'titles?q=Movie')).json()).items.length,0)});
test('idempotent upsert, automatic metadata resets on identity change, deletion removes search',async()=>{const e=env();await add(e);await call(e,'sync/metadata',{id:row.id,digest:row.digest,status:'matched',tmdb_id:1},token);await add(e,[row]);assert.equal((await (await call(e,'title/'+row.id)).json()).status,'matched');await add(e,[{...row,year:2021,digest:'4'.repeat(64)}]);assert.equal((await (await call(e,'title/'+row.id)).json()).status,'pending');await call(e,'sync/delete',{ids:[row.id]},token);assert.equal((await call(e,'title/'+row.id)).status,404);assert.equal((await (await call(e,'titles?q=Movie')).json()).items.length,0)});
test('review queue, anime classification, no raw secrets returned',async()=>{const e=env();await add(e);await call(e,'sync/metadata',{id:row.id,digest:row.digest,status:'review'},token);await call(e,'sync/metadata',{id:series.id,digest:series.digest,status:'matched',tmdb_id:2,anime:true,meta:{overview:'A show'}},token);const r=await (await call(e,'admin/review',undefined,admin)).json();assert.equal(r.items[0].id,row.id);const a=await (await call(e,'titles?kind=anime')).json();assert.equal(a.items[0].id,series.id);assert.ok(!JSON.stringify(a).includes(token));assert.ok(!('digest' in a.items[0]))});
const v2env=()=>{const e=env();e.MOVIES=makeDB();e.MOVIES.sql.exec(readFileSync(new URL('../movie-migrations/0001_movie_files.sql',import.meta.url),'utf8'));return e};
const movie={id:row.id,digest:'4'.repeat(64),files:[['AgAD_test-1','Example.720p.mkv',735000000,'720p','x265','WEB-DL','Sample','mkv',['EN'],['ESub']]],truncated:false};
const v2series={...series,details:{v:2,seasons:[{season:1,total:4,qualities:[{q:'720p',count:3},{q:'unknown',count:1}],pack:1,special:0}],latest:{season:1,episode:4,stamp:Math.floor(Date.now()/1000),qualities:['720p']}},digest:'5'.repeat(64)};
const publish=(e,source,rows,movies,before='',after=rows.at(-1)?.id.split(':')[1]||'',recent=false)=>call(e,'sync/v2',{source,rows,movies,before,after,recent},token);
test('v2 exact movie file projection, durable checkpoint, replay and v1 protection',async()=>{const e=v2env();assert.equal((await publish(e,'movie',[row],[movie])).status,200);let c=await (await call(e,'sync/checkpoint?source=movie',undefined,token)).json();assert.equal(c.cursor,'123456789a');assert.equal((await publish(e,'movie',[row],[movie])).status,409);assert.equal((await call(e,'sync/upsert',{rows:[row]},token)).status,409);let files=await (await call(e,'files/'+row.id)).json();assert.deepEqual(files.files,movie.files);assert.equal(files.ready,true);assert.equal((await call(e,'files/'+series.id)).status,404);const replay=await (await publish(e,'movie',[row],[movie],'','123456789a',true)).json();assert.equal(replay.changed,0);assert.equal(replay.filesChanged,0);assert.equal((await publish(e,'movie',[],[],c.cursor,'')).status,200);c=await (await call(e,'sync/checkpoint?source=movie',undefined,token)).json();assert.equal(c.cycles,1)});
test('v2 rejects unsafe file identifiers and wrong associations',async()=>{const e=v2env();assert.equal((await publish(e,'movie',[row],[{...movie,files:[['bad&start=other']]}])).status,400);assert.equal((await publish(e,'movie',[row],[{...movie,id:'movie:aaaaaaaaaa'}])).status,400);assert.equal((await call(e,'sync/checkpoint?source=movie')).status,401)});
test('v2 season summary only, latest and compatibility flag, ended status exclusion',async()=>{const e=v2env();await publish(e,'series',[v2series],[]);let d=await (await call(e,'title/'+series.id)).json();assert.equal(d.seasonLinks,false);assert.equal(d.details.seasons[0].total,4);assert.equal('episodes' in d.details.seasons[0],false);assert.equal((await (await call(e,'latest')).json()).items[0].latest.episode,4);e.SERIES_WEB_LINKS='yes';d=await (await call(e,'title/'+series.id)).json();assert.equal(d.seasonLinks,true);await call(e,'sync/metadata',{id:series.id,digest:v2series.digest,status:'matched',tmdb_id:5,meta:{status:'Ended',genres:['Drama']}},token);assert.equal((await (await call(e,'latest')).json()).items.length,0);assert.equal((await (await call(e,'titles?genre=Drama&kind=series')).json()).items.length,1)});
test('metadata stale request must not erase genre mappings; rename clears automatic mapping',async()=>{const e=v2env();await publish(e,'movie',[row],[movie]);const meta={id:row.id,digest:row.digest,status:'matched',tmdb_id:1,meta:{genres:['Action','Drama']}};await call(e,'sync/metadata',meta,token);await call(e,'sync/metadata',{...meta,digest:'9'.repeat(64),meta:{genres:['Comedy']}},token);assert.equal((await (await call(e,'titles?genre=Action&q=Sample')).json()).items.length,1);assert.equal((await (await call(e,'titles?genre=Comedy')).json()).items.length,0);await publish(e,'movie',[{...row,title:'New Movie',digest:'8'.repeat(64)}],[movie],'','123456789a',true);assert.equal((await (await call(e,'titles?genre=Action')).json()).items.length,0)});
test('quota stops mutation before either database changes',async()=>{const e=v2env(),day=new Date().toISOString().slice(0,10);e.DB.sql.prepare('INSERT INTO sync_budget VALUES(?,95000)').run(day);assert.equal((await publish(e,'movie',[row],[movie])).status,423);assert.equal(e.MOVIES.sql.prepare('SELECT COUNT(*) n FROM movie_files').get().n,0);assert.equal(e.DB.sql.prepare('SELECT COUNT(*) n FROM titles').get().n,0)});
test('reconciliation requires two sightings and 24 hours, removes movie blob',async()=>{const e=v2env();await publish(e,'movie',[row],[movie]);const read=async()=> (await (await call(e,'sync/reconcile?source=movie',undefined,token)).json());let c=await read();const post=async(c,missing)=>call(e,'sync/reconcile',{source:'movie',before:c.cursor,ids:c.ids,missing},token);await post(c,c.ids);assert.equal(e.DB.sql.prepare('SELECT COUNT(*) n FROM titles').get().n,1);c=await read();await post(c,[]);e.DB.sql.exec('UPDATE sync_missing SET first_seen=0');c=await read();const result=await (await post(c,c.ids)).json();assert.equal(result.deleted,1);assert.equal(e.MOVIES.sql.prepare('SELECT COUNT(*) n FROM movie_files').get().n,0)});

test('compressed extended metadata restored only on detail',async()=>{const e=v2env();await publish(e,'movie',[row],[movie]);const cast=[{name:'Example Actor',character:'Hero',photo:'/person.jpg'}];const overview='A long description. '.repeat(30);const result=await call(e,'sync/metadata',{id:row.id,digest:row.digest,status:'matched',tmdb_id:1,meta:{overview,cast,genres:['Drama']}},token);assert.equal(result.status,200);const stored=JSON.parse(e.DB.sql.prepare('SELECT meta FROM titles WHERE id=?').get(row.id).meta);assert.ok(stored.extra);assert.equal(stored.cast,undefined);const detail=await (await call(e,'title/'+row.id)).json();assert.equal(detail.meta.overview,overview.trim());assert.deepEqual(detail.meta.cast,cast);assert.equal(detail.meta.extra,undefined);const list=await (await call(e,'titles')).json();assert.equal(list.items[0].meta.cast,undefined)});
test('storage threshold prevents writes when D1 reports size',async()=>{const e=v2env();const prepare=e.MOVIES.prepare;e.MOVIES.prepare=q=>{const st=prepare(q);if(q==='SELECT 1')st.all=async()=>({results:[{1:1}],meta:{size_after:430000000}});return st};assert.equal((await publish(e,'movie',[row],[movie])).status,507);assert.equal(e.DB.sql.prepare('SELECT COUNT(*) n FROM titles').get().n,0)});

test('seed shortlist is bounded, protected and only pending',async()=>{const e=v2env();await publish(e,'movie',[row],[movie]);await publish(e,'series',[v2series],[]);assert.equal((await call(e,'sync/pending?id='+row.id)).status,401);const pending=await (await call(e,'sync/pending?id='+row.id,undefined,token)).json();assert.deepEqual(pending.items.map(x=>x.id),[row.id]);assert.equal((await call(e,'sync/pending?id=bad',undefined,token)).status,400);await call(e,'sync/metadata',{id:row.id,digest:row.digest,status:'review'},token);assert.deepEqual((await (await call(e,'sync/pending?id='+row.id,undefined,token)).json()).items,[]);assert.ok((await (await call(e,'sync/pending?order=popular',undefined,token)).json()).items.some(x=>x.id===series.id))});
test('decade filter and exact year take precedence',async()=>{const e=env();await add(e,[row,{...series,year:2012}]);assert.deepEqual((await (await call(e,'titles?decade=2010')).json()).items.map(x=>x.id),[series.id]);assert.deepEqual((await (await call(e,'titles?decade=2010&year=2020')).json()).items.map(x=>x.id),[row.id])});
test('title-only import supports search without a release blob, retains full data on replay, then backfills',async()=>{
 const e=v2env(),titleOnly=(rows,before='',after=rows.at(-1)?.id.split(':')[1]||'',recent=false)=>call(e,'sync/v2',{source:'movie',rows,movies:[],before,after,recent,titleOnly:true},token);
 const thin={...row,details:undefined,digest:'9'.repeat(64)};
 assert.equal((await titleOnly([thin])).status,200);
 const f=await (await call(e,'files/'+row.id)).json();assert.deepEqual(f,{ready:false,files:[],truncated:false});
 assert.equal((await (await call(e,'titles?q=Sample')).json()).items[0].id,row.id);
 assert.equal((await (await titleOnly([thin],'','123456789a',true)).json()).changed,0);
 assert.equal((await publish(e,'movie',[row],[movie],'','123456789a',true)).status,200);
 assert.equal((await (await call(e,'files/'+row.id)).json()).ready,true);
 await call(e,'sync/metadata',{id:row.id,digest:row.digest,status:'matched',tmdb_id:1,meta:{genres:['Drama']}},token);
 assert.equal((await (await titleOnly([thin],'','123456789a',true)).json()).changed,0);
 assert.equal((await (await titleOnly([{...thin,hits:6,digest:'8'.repeat(64)}],'','123456789a',true)).json()).changed,1);
 const detail=await (await call(e,'title/'+row.id)).json();assert.equal(detail.tmdb_id,1);assert.deepEqual(detail.details.qualities,['1080p']);assert.deepEqual((await (await call(e,'files/'+row.id)).json()).files,movie.files);
 assert.equal((await titleOnly([], '123456789a','')).status,200);
 assert.equal((await (await call(e,'sync/checkpoint?source=movie',undefined,token)).json()).cycles,1);
});
test('title-only validation, quota, and checkpoint protection',async()=>{
 const e=v2env(),post=(source,rows,movies=[],extra={})=>call(e,'sync/v2',{source,rows,movies,before:'',after:rows.at(-1)?.id.split(':')[1]||'',titleOnly:true,...extra},token);
 assert.equal((await post('series',[v2series])).status,400);
 assert.equal((await post('movie',[row],[movie])).status,400);
 assert.equal((await post('movie',[row],[],{before:'0000000000'})).status,409);
 assert.equal((await post('movie',[row],[],{titleOnly:'yes'})).status,400);
 const day=new Date().toISOString().slice(0,10);e.DB.sql.prepare('INSERT INTO sync_budget VALUES(?,95000)').run(day);
 assert.equal((await post('movie',[row])).status,423);assert.equal(e.DB.sql.prepare('SELECT COUNT(*) n FROM titles').get().n,0);
});
test('title-only bounded pages of 40 can move the existing movie checkpoint',async()=>{
 const e=v2env(),rows=Array.from({length:40},(_,i)=>({...row,id:'movie:'+String(i+1).padStart(10,'0'),title:'Example '+i,digest:String(i%10).repeat(64)}));
 const batch={source:'movie',rows,movies:[],before:'',after:rows.at(-1).id.split(':')[1],titleOnly:true};
 assert.equal((await call(e,'sync/v2',{...batch,rows:[...rows,{...row,id:'movie:9999999999'}]},token)).status,400);
 assert.equal((await call(e,'sync/v2',batch,token)).status,200);assert.equal(e.DB.sql.prepare('SELECT COUNT(*) n FROM titles').get().n,40);assert.equal(e.MOVIES.sql.prepare('SELECT COUNT(*) n FROM movie_files').get().n,0);
});


test('quality guard hides suspicious discovery rows without removing explicit search, direct links or manual overrides',async()=>{
  const e=v2env(), entries=[
    {...row,id:'movie:0000000001',title:'Hezz Movies Kate',hits:999,added:1900000000},
    {...row,id:'movie:0000000002',title:'Loki #S01E03',hits:998},
    {...row,id:'movie:0000000003',title:'Avengers Endgame 2019720p',hits:997},
    {...row,id:'movie:0000000004',title:'720p',hits:996},
    {...row,id:'movie:0000000005',title:'R A R B G The Fire Within',hits:995},
    {...row,id:'movie:0000000006',title:'2001 A Space Odyssey',year:1968,hits:5},
    {...row,id:'movie:0000000007',title:'Tamil',hits:4},
    {...row,id:'movie:0000000008',title:'12 Angry Men',year:1957,hits:3},
  ];
  assert.equal((await call(e,'sync/v2',{source:'movie',rows:entries,movies:[],before:'',after:'0000000008',titleOnly:true},token)).status,200);
  const ids=async path=>(await(await call(e,path)).json()).items.map(r=>r.id);
  assert.deepEqual(await ids('titles?kind=movie&sort=popular'),entries.slice(5).map(r=>r.id));
  assert.equal((await ids('titles?q=Hezz%20Movies%20Kate'))[0],entries[0].id);
  assert.equal((await call(e,'title/'+entries[0].id)).status,200);
  assert.equal((await call(e,'sync/quality-audit?source=movie')).status,401);
  assert.equal((await call(e,'sync/quality-audit?source=movie&after=bad',undefined,token)).status,400);
  const audit=await(await call(e,'sync/quality-audit?source=movie',undefined,token)).json();
  assert.deepEqual(audit.ids,entries.slice(0,5).map(r=>r.id));assert.equal(audit.after,null);
  const pending=await(await call(e,'sync/pending',undefined,token)).json();
  assert.ok(pending.items.every(r=>entries.slice(5).some(x=>x.id===r.id)));
  // A manually approved exception is not hidden, nor does the guard destroy metadata.
  await call(e,'admin/metadata',{id:entries[0].id,status:'matched',tmdb_id:123,meta:{genres:['Drama']}},admin);
  assert.equal((await ids('titles?genre=Drama'))[0],entries[0].id);
  assert.equal((await ids('titles?sort=popular'))[0],entries[0].id);
  assert.equal(e.DB.sql.prepare('SELECT count(*) AS n FROM titles').get().n,8);
});
test('quality guard also filters latest episodes and genres before pagination',async()=>{
  const e=v2env(), now=Math.floor(Date.now()/1000);
  const bad={...v2series,id:'series:000000000001',title:'Bubblegum Crisis Tokyo',year:2040,digest:'a'.repeat(64),details:{...v2series.details,latest:{season:1,episode:26,stamp:now}}};
  const clean={...v2series,id:'series:000000000002',title:'Normal Show',year:2025,digest:'b'.repeat(64),details:{...v2series.details,latest:{season:1,episode:2,stamp:now-1}}};
  assert.equal((await publish(e,'series',[bad,clean],[])).status,200);
  await call(e,'sync/metadata',{id:bad.id,digest:bad.digest,status:'matched',tmdb_id:11,meta:{genres:['Drama']}},token);
  await call(e,'sync/metadata',{id:clean.id,digest:clean.digest,status:'matched',tmdb_id:12,meta:{genres:['Drama']}},token);
  const rows=async path=>(await(await call(e,path)).json()).items.map(r=>r.id);
  assert.deepEqual(await rows('latest'),[clean.id]);
  assert.deepEqual(await rows('titles?kind=series&genre=Drama'),[clean.id]);
  assert.deepEqual(await rows('titles?q=Bubblegum&kind=series&genre=Drama'),[bad.id]);
  assert.equal((await call(e,'title/'+bad.id)).status,200);
  assert.equal((await(await call(e,'health')).json()).catalogueQualityGuard,true);
});

test('new live uploader prefixes and dangling bracket years are review candidates, not deleted rows',async()=>{
  const e=v2env();
  const flagged=['Hellboy (2004','mature mm LelleBelle','Kichcha Creations Kotigobba 3','Movie collectionx Deadly Dance Competition','Jesseverse Maya The Bee: T H G','GD CS Lotawana','Movie Matrix Malik','Cinema Villa Pokkiri','Cine Beacon Joseph','Film Corner Tg Sura','MOHLK MG | Coma','12 12 12 12 12 12'];
  const valid=['Hellboy','12 Angry Men','2001 A Space Odyssey','12:12 The Day','Tamil','Film Corner','Movie Theater Massacre','Radhe Shyam Telugu'];
  const entries=[...flagged,...valid].map((title,i)=>({...row,title,id:'movie:'+String(i+1).padStart(10,'0'),hits:100-i}));
  assert.equal((await call(e,'sync/v2',{source:'movie',rows:entries,movies:[],before:'',after:entries.at(-1).id.split(':')[1],titleOnly:true},token)).status,200);
  const listing=await(await call(e,'titles?kind=movie&sort=popular')).json();
  assert.deepEqual(listing.items.map(x=>x.title),valid);
  const audit=await(await call(e,'sync/quality-audit?source=movie',undefined,token)).json();
  assert.deepEqual(audit.ids,entries.slice(0,flagged.length).map(x=>x.id));
  assert.equal((await call(e,'title/'+entries[0].id)).status,200);
  assert.equal((await(await call(e,'health')).json()).qualityGuardRevision,4);
});
test('briefing feed accepts only fresh verified local titles and date-confirmed episode slots',async()=>{
 const e=v2env(),now=Math.floor(Date.now()/1000),today=new Date((now+3600)*1000).toISOString().slice(0,10);
 const movie={...row,id:'movie:0000000055',title:'New Film',year:2026,hits:10};
 const episode={...v2series,id:'series:000000000055',title:'Airing Show',year:2026};
 const stale={...v2series,id:'series:000000000056',title:'MST3K',year:1958};
 assert.equal((await call(e,'sync/v2',{source:'movie',rows:[movie],movies:[],before:'',after:movie.id.split(':')[1],titleOnly:true},token)).status,200);
 assert.equal((await publish(e,'series',[episode,stale],[])).status,200);
 const entry=(r,released=today)=>({id:r.id,title:r.title,year:r.year,tmdb:11,popularity:9,trending:true,released});
 const feed={source:'movie',fetched:now,entries:[entry(movie)]};
 assert.equal((await call(e,'sync/releases',feed)).status,401);
 assert.equal((await call(e,'sync/releases',{...feed,fetched:now-90000},token)).status,400);
 assert.equal((await call(e,'sync/releases',{...feed,entries:[entry(movie,'2999-01-01')]},token)).status,400);
 assert.equal((await call(e,'sync/releases',feed,token)).status,200);
 assert.equal((await(await call(e,'sync/releases',feed,token)).json()).changed,0);
 assert.equal((await call(e,'sync/releases',{source:'series',fetched:now,entries:[{...entry(episode),season:2,episode:8},{...entry(stale),season:1,episode:1}]},token)).status,200);
 const items=async()=>await(await call(e,'releases')).json();
 let data=await items();
 assert.deepEqual(data.movies.map(x=>x.id),[movie.id]);assert.deepEqual(data.episodes.map(x=>x.latest.episode),[8]);assert.deepEqual(data.popularSeries.map(x=>x.id),[episode.id]);
 await call(e,'sync/releases',{...feed,fetched:now-1,entries:[]},token);assert.equal((await items()).movies.length,1);
 e.DB.sql.prepare('UPDATE titles SET title=? WHERE id=?').run('Changed identity',movie.id);
 assert.equal((await items()).movies.length,0);
 e.DB.sql.prepare('UPDATE release_snapshots SET fetched=?').run(now-90000);
 assert.equal((await items()).episodes.length,0);
 assert.equal((await(await call(e,'health')).json()).releaseFeed,true);
});

test('latest episode feed prioritizes currently trending titles on the same release day',async()=>{
 const e=v2env(),now=Math.floor(Date.now()/1000),today=new Date((now+3600)*1000).toISOString().slice(0,10);
 const premiere={...v2series,id:'series:000000000061',title:'New Premiere',year:null},other={...v2series,id:'series:000000000062',title:'Established Show',year:2024};
 assert.equal((await publish(e,'series',[premiere,other],[])).status,200);
 const entries=[{id:premiere.id,title:premiere.title,year:null,tmdb:21,popularity:72,trending:true,released:today,season:1,episode:1},{id:other.id,title:other.title,year:other.year,tmdb:22,popularity:120,trending:false,released:today,season:2,episode:5}];
 assert.equal((await call(e,'sync/releases',{source:'series',fetched:now,entries},token)).status,200);
 const data=await(await call(e,'releases')).json();
 assert.deepEqual(data.episodes.map(x=>x.id),[premiere.id,other.id]);
});

test('release enrichment queue is private, current, unique and unresolved only',async()=>{
 const e=env(),now=Math.floor(Date.now()/1000),today=new Date((now+3600)*1000).toISOString().slice(0,10);
 const m={...row,title:'Fresh Film',year:2026},s={...series,title:'Fresh Show',year:2026};
 const popular={...row,id:'movie:123456789e',title:'Popular Film',year:2026};
 const wrong={...row,id:'movie:123456789b',title:'Changed Film',year:2026},dup={...row,id:'movie:123456789c',title:'Duplicate Film',year:2026};
 const duptwo={...row,id:'movie:123456789d',title:'Second Film',year:2026};
 await add(e,[m,s,wrong,dup,duptwo,popular]);
 const entry=(r,tmdb)=>({id:r.id,title:r.title,year:r.year,tmdb,popularity:9,trending:true,released:today});
 await call(e,'sync/releases',{source:'movie',fetched:now,entries:[entry(m,11),{...entry(wrong,12),title:'Old Film'},entry(dup,13),entry(duptwo,13),{...entry(popular,14),released:null}]},token);
 await call(e,'sync/releases',{source:'series',fetched:now,entries:[{...entry(s,11),season:1,episode:2}]},token);
 const pending=async()=>await(await call(e,'sync/pending?order=release',undefined,token)).json();
 assert.equal((await call(e,'sync/pending?order=release')).status,401);
 let q=await pending();assert.equal(q.priority,'release');assert.deepEqual(q.items.map(x=>[x.id,x.releaseTmdb]),[[m.id,11],[s.id,11],[popular.id,14]]);
 const match={id:m.id,digest:m.digest,status:'matched',tmdb_id:11,releasePriority:true};
 assert.equal((await(await call(e,'sync/metadata',{...match,tmdb_id:99},token)).json()).changed,0);
 assert.equal((await(await call(e,'sync/metadata',match,token)).json()).changed,1);
 assert.equal((await(await call(e,'sync/metadata',match,token)).json()).changed,0);
 e.DB.sql.prepare('UPDATE titles SET override=1 WHERE id=?').run(s.id);
 assert.deepEqual((await pending()).items.map(x=>x.id),[popular.id]);
 e.DB.sql.prepare('UPDATE titles SET override=0 WHERE id=?').run(s.id);
 e.DB.sql.prepare('UPDATE release_snapshots SET fetched=?').run(now-90000);
 assert.deepEqual((await pending()).items,[]);
});

test('verified catalogue discovery excludes pending and posterless rows but normal search remains intact',async()=>{
 const e=v2env(),pending={...row,id:'movie:123456789b',title:'Raw Recovery Title',added:1800000000},posterless={...row,id:'movie:123456789c',title:'Posterless Film'};
 assert.equal((await call(e,'sync/v2',{source:'movie',before:'',after:posterless.id.split(':')[1],titleOnly:true,rows:[row,pending,posterless],movies:[]},token)).status,200);
 await call(e,'sync/metadata',{id:row.id,digest:row.digest,tmdb_id:100,status:'matched',meta:{poster:'/poster.jpg',genres:['Drama']}},token);
 await call(e,'sync/metadata',{id:posterless.id,digest:posterless.digest,tmdb_id:101,status:'matched'},token);
 const verified=await(await call(e,'titles?verified=1')).json();
 assert.deepEqual(verified.items.map(x=>x.id),[row.id]);
 assert.deepEqual((await(await call(e,'titles?verified=1&genre=Drama')).json()).items.map(x=>x.id),[row.id]);
 assert.deepEqual((await(await call(e,'titles?q=Raw+Recovery')).json()).items.map(x=>x.id),[pending.id]);
});

test('metadata shortlist, release shortlist and title search use primary-key lookups instead of scanning pending titles',async()=>{
 const e=v2env();await publish(e,'movie',[row],[movie]);const plans=[],prepare=e.DB.prepare;
 e.DB.prepare=q=>{const st=prepare(q);if(q.includes('INDEXED BY sqlite_autoindex_titles_1')){
 const record=args=>plans.push({q,detail:e.DB.sql.prepare('EXPLAIN QUERY PLAN '+q).all(...args).map(x=>x.detail)});const bind=st.bind;st.bind=(...args)=>{record(args);return bind(...args)};if(!q.includes('?')){const all=st.all;st.all=()=>{record([]);return all()}};}return st};
 const pending=await(await call(e,'sync/pending?id='+row.id,undefined,token)).json();assert.equal(pending.items[0].id,row.id);
 await call(e,'sync/pending?order=popular',undefined,token);await call(e,'titles?q=Movie');await call(e,'suggest?q=Movie');
 const now=Math.floor(Date.now()/1000),today=new Date((now+3600)*1000).toISOString().slice(0,10);
 await call(e,'sync/releases',{source:'movie',fetched:now,entries:[{id:row.id,title:row.title,year:row.year,tmdb:11,popularity:9,trending:true,released:today}]},token);
 await call(e,'sync/pending?order=release',undefined,token);
 assert.ok(plans.length>=5,JSON.stringify(plans));
 for(const {q,detail} of plans){assert.ok(detail.some(d=>d.includes('SEARCH titles USING INDEX sqlite_autoindex_titles_1')),JSON.stringify({q,detail}));assert.ok(!detail.some(d=>/SCAN titles USING INDEX (review|pending_recent|kind_year_recent)/.test(d)),JSON.stringify(detail));}
});

test('new source-confirmed labels stay out of unresolved film discovery but retain search and legitimate titles',async()=>{
 const e=v2env();
 const flagged=['MoviezzClub Jack Reacher Never Go Back','ML Anugraheethan Antony','TM LMO Deep Impact','Cinematic world Notebook','Mc Media Bachelor Party','Horror Box Cabin Fever','Rarefilms The Wind Will Carry Us','PM Linkz Annabelle','TamilDubbed Toy Story 2','Dvdd World Seventh Son','Moviez Time 211','SF Links The Guardians','cinemaathattakam chanel Rigodon','a2z moviez Danny','Movies Trigger Interstellar','Mallu Rockers Decoys','bb movie Outside the Wire','Sinhala Movies Pitasakwala','CinemaBucket Nenjam Marappathillai','PM Mallu Love Action Drama','ACF movies Anjani Putra','Avengers Infinity War 2018-Bluray-RiPFLIX','Alpha 2018[BDRip MultiAudio x','www 1TamilMV art The Fate of the Furious','www TamilBlasters me Kala','© Sky High'];
 const valid=['Tamil Padam','Hindi Medium','Horror Box','12 Angry Men','The Wind Will Carry Us','Notebook','Cinematic World'];
 const entries=[...flagged,...valid].map((title,i)=>({...row,title,id:'movie:'+String(i+1).padStart(10,'0'),hits:100-i}));
 assert.equal((await call(e,'sync/v2',{source:'movie',rows:entries,movies:[],before:'',after:entries.at(-1).id.split(':')[1],titleOnly:true},token)).status,200);
 const first=await(await call(e,'titles?kind=movie&sort=popular')).json();
 assert.deepEqual(first.items.map(r=>r.title),valid);
 assert.deepEqual((await(await call(e,'sync/quality-audit?source=movie',undefined,token)).json()).ids,entries.slice(0,flagged.length).map(x=>x.id));
 assert.equal((await(await call(e,'titles?q=MoviezzClub')).json()).items[0].id,entries[0].id);
 assert.equal((await call(e,'title/'+entries[0].id)).status,200);
 assert.deepEqual((await(await call(e,'suggest?q=MoviezzClub')).json()).items,[]);
 await call(e,'sync/metadata',{id:entries[1].id,digest:entries[1].digest,status:'matched',tmdb_id:987,meta:{poster:'/a.jpg'}},token);
 assert.equal((await(await call(e,'titles?kind=movie&sort=popular')).json()).items[0].id,entries[1].id);
 assert.equal(e.DB.sql.prepare('SELECT count(*) n FROM titles').get().n,entries.length);
});
test('fresh release evidence can resolve reviewed identities without touching conflicts or locks',async()=>{
 const e=v2env(),now=Math.floor(Date.now()/1000),today=new Date((now+3600)*1000).toISOString().slice(0,10);
 const cases=['reviewed','conflict','locked','matched','changed','ambiguous','other','old'].map((title,i)=>({...v2series,id:'series:'+String(i+101).padStart(12,'0'),title,year:null,digest:String(i+1).repeat(64)}));
 assert.equal((await publish(e,'series',cases,[])).status,200);
 const [good,conflict,locked,matched,changed,duplicate,other,old]=cases;
 for(const r of cases)e.DB.sql.prepare("UPDATE titles SET status='review' WHERE id=?").run(r.id);
 e.DB.sql.prepare("UPDATE titles SET tmdb_id=300 WHERE id=?").run(conflict.id);
 e.DB.sql.prepare("UPDATE titles SET override=1 WHERE id=?").run(locked.id);
 e.DB.sql.prepare("UPDATE titles SET status='matched',tmdb_id=104 WHERE id=?").run(matched.id);
 const entries=cases.slice(0,7).map((r,i)=>({id:r.id,title:r===changed?'Earlier title':r.title,year:null,tmdb:r===other?106:101+i,popularity:60,trending:true,released:today,season:1,episode:1}));
 assert.equal((await call(e,'sync/releases',{source:'series',fetched:now,entries},token)).status,200);
 const pending=async()=>await(await call(e,'sync/pending?order=release',undefined,token)).json();
 assert.deepEqual((await pending()).items.map(x=>x.id),[good.id]);
 const payload={id:good.id,digest:good.digest,status:'matched',tmdb_id:101,releasePriority:true,meta:{poster:'/ok.jpg',genres:['Drama']}};
 assert.equal((await(await call(e,'sync/metadata',{...payload,digest:'9'.repeat(64)},token)).json()).changed,0);
 assert.equal((await(await call(e,'sync/metadata',{...payload,tmdb_id:900},token)).json()).changed,0);
 assert.equal((await(await call(e,'sync/metadata',payload,token)).json()).changed,1);
 assert.equal((await(await call(e,'sync/metadata',payload,token)).json()).changed,0);
 assert.deepEqual((await(await call(e,'titles?kind=series&genre=Drama')).json()).items.map(x=>x.id),[good.id]);
 assert.equal(e.DB.sql.prepare('SELECT status FROM titles WHERE id=?').get(conflict.id).status,'review');
 assert.deepEqual((await pending()).items,[]);
});

test('verified popular series queue is private, exact and cannot overwrite changed, protected, or resolved identities',async()=>{
 const {verifiedSeries}=await import('../src/verified-series.mjs');
 const e=v2env(),p=verifiedSeries.slice(0,5);
 const rows=p.map((x,i)=>({...v2series,id:x.id,title:x.title,year:x.year,digest:String(i+1).repeat(64),hits:100-i}));
 rows.sort((a,b)=>a.id.localeCompare(b.id));assert.equal((await publish(e,'series',rows,[])).status,200);
 const [good,changed,locked,conflict,already]=p.map(x=>rows.find(r=>r.id===x.id));
 for(const r of rows)e.DB.sql.prepare("UPDATE titles SET status='review' WHERE id=?").run(r.id);
 e.DB.sql.prepare("UPDATE titles SET title='Changed name' WHERE id=?").run(changed.id);
 e.DB.sql.prepare("UPDATE titles SET override=1 WHERE id=?").run(locked.id);
 e.DB.sql.prepare("UPDATE titles SET tmdb_id=999999 WHERE id=?").run(conflict.id);
 e.DB.sql.prepare("UPDATE titles SET status='matched' WHERE id=?").run(already.id);
 assert.equal((await call(e,'sync/pending?order=verified-series')).status,401);
 const queue=async()=>await(await call(e,'sync/pending?order=verified-series',undefined,token)).json();
 const q=await queue();assert.equal(q.priority,'verified-series');assert.deepEqual(q.items.map(x=>x.id),[good.id]);
 const body={id:good.id,digest:good.digest,status:'matched',tmdb_id:p[0].tmdb,verifiedSeriesPriority:true,meta:{poster:'/verified.jpg',genres:['Comedy']}};
 assert.equal((await(await call(e,'sync/metadata',{...body,tmdb_id:999},token)).json()).changed,0);
 assert.equal((await(await call(e,'sync/metadata',{...body,digest:'a'.repeat(64)},token)).json()).changed,0);
 assert.equal((await call(e,'sync/metadata',{...body,releasePriority:true},token)).status,400);
 assert.equal((await(await call(e,'sync/metadata',body,token)).json()).changed,1);
 assert.equal((await(await call(e,'sync/metadata',body,token)).json()).changed,0);
 assert.deepEqual((await queue()).items,[]);
 assert.deepEqual((await(await call(e,'titles?kind=series&genre=Comedy')).json()).items.map(x=>x.id),[good.id]);
 assert.equal(e.DB.sql.prepare('SELECT status FROM titles WHERE id=?').get(conflict.id).status,'review');
});

test('private budget check and stale or repeated metadata never use additional budget',async()=>{
 const e=v2env();await publish(e,'movie',[row],[movie]);
 const read=async()=>{const r=await call(e,'sync/budget',undefined,token);assert.equal(r.status,200);return r.json()};
 assert.equal((await call(e,'sync/budget')).status,401);
 const initial=await read();assert.equal(initial.dailyCeiling,95000);assert.equal(initial.bulkRemaining,Math.max(0,initial.bulkCeiling-initial.used));assert.deepEqual(await read(),initial);
 const m={id:row.id,digest:row.digest,status:'matched',tmdb_id:246,meta:{genres:['Drama']}};
 assert.equal((await(await call(e,'sync/metadata',{...m,digest:'9'.repeat(64)},token)).json()).changed,0);
 assert.deepEqual(await read(),initial);
 assert.equal((await(await call(e,'sync/metadata',m,token)).json()).changed,1);
 const matched=await read();assert.ok(matched.used>initial.used);
 assert.equal((await(await call(e,'sync/metadata',{...m,tmdb_id:999},token)).json()).changed,0);
 assert.deepEqual(await read(),matched);
 assert.equal((await(await call(e,'title/'+row.id)).json()).tmdb_id,246);
 await call(e,'admin/metadata',{...m,tmdb_id:444},admin);
 const locked=await read();
 assert.equal((await(await call(e,'sync/metadata',m,token)).json()).changed,0);
 assert.deepEqual(await read(),locked);
});

test('provider discovery is read only, exact title/year, unique and authenticated',async()=>{
 const e=v2env();
 const good={...row,title:'Exactly This Movie',year:2022};
 const dup={...row,id:'movie:123456789b',title:'Ambiguous Name',year:2022};
 const dup2={...dup,id:'movie:123456789c'};
 const wrong={...row,id:'movie:123456789d',title:'Wrong Year',year:2021};
 assert.equal((await call(e,"sync/v2",{source:"movie",before:"",after:wrong.id.split(":")[1],titleOnly:true,rows:[good,dup,dup2,wrong],movies:[]},token)).status,200);
 const entries=[{kind:'movie',title:good.title,year:2022,tmdb:41},{kind:'movie',title:dup.title,year:2022,tmdb:42},{kind:'movie',title:wrong.title,year:2022,tmdb:43}];
 assert.equal((await call(e,'sync/priority-candidates',{entries})).status,401);
 const list=await(await call(e,'sync/priority-candidates',{entries},token)).json();
 assert.deepEqual(list.items.map(r=>[r.id,r.expectedTmdb]),[[good.id,41]]);
 assert.equal(e.DB.sql.prepare("SELECT count(*) n FROM titles WHERE status='matched'").get().n,0);
});


test('award import identity check is authenticated and read-only',async()=>{
 const e=v2env();await publish(e,'movie',[row],[movie]);
 await call(e,'sync/metadata',{id:row.id,digest:row.digest,status:'matched',tmdb_id:238},token);
 const before=e.DB.sql.prepare('SELECT * FROM sync_budget').all();
 const entries=[{id:row.id,tmdb:999},{id:'movie:9999999999',tmdb:238}];
 assert.equal((await call(e,'sync/award-import-state',{entries})).status,401);
 assert.deepEqual(await(await call(e,'sync/award-import-state',{entries},token)).json(),{existingIds:[row.id],existingTmdb:[238]});
 assert.deepEqual(e.DB.sql.prepare('SELECT * FROM sync_budget').all(),before);
 assert.equal((await call(e,'sync/award-import-state',{entries:[{id:'bad',tmdb:238}]},token)).status,400);
});

test('cinema collections use exact year and explicit aliases; duplicate aliases are held',async()=>{
 const e=env();
 const film={...row,id:'movie:123456789a',title:'À bout de souffle',year:1960};
 const wrong={...row,id:'movie:123456789b',title:'Breathless',year:1983};
 await add(e,[film,wrong]);
 const get=async()=> (await(await call(e,'collections?collection=french-new-wave')).json()).items.find(x=>x.title==='Breathless');
 assert.equal((await get()).film.id,film.id);
 await add(e,[{...row,id:'movie:123456789c',title:'Breathless',year:1960}]);
 assert.equal((await get()).ambiguous,true);
 assert.equal((await get()).film,null);
 assert.equal((await call(e,'collections?collection=__proto__')).status,404);
 const index=await(await call(e,'collections')).json();
 assert.deepEqual(index.items.slice(0,7).map(x=>[x.id,x.count]),[['french-new-wave',31],['italian-neorealism',19],['new-hollywood',36],['japanese-new-wave',23],['german-expressionism',16],['hong-kong-new-wave',24],['sight-and-sound',100]]);
 const poll=await(await call(e,'collections?collection=sight-and-sound&page=1')).json();
 assert.equal(poll.items[2].rank,21);assert.equal(poll.items[3].rank,21);
 assert.equal(poll.items.length,18);
});

test('weekly rank is explicit, verified and not inferred from daily popularity',async()=>{
 const e=env(),a={...row,id:'movie:aaaaaaaaaa',title:'Weekly Film'},b={...row,id:'movie:bbbbbbbbbb',title:'Daily Film'};
 await add(e,[a,b]);for(const [r,mid] of [[a,101],[b,102]])await call(e,'sync/metadata',{id:r.id,digest:r.digest,status:'matched',tmdb_id:mid,meta:{poster:'/poster.jpg'}},token);
 const now=Math.floor(Date.now()/1000),entry=(r,tmdb)=>({id:r.id,title:r.title,year:r.year,tmdb,popularity:100,trending:true,released:null});
 const feed={source:'movie',fetched:now,entries:[entry(a,101),entry(b,102)]};
 assert.equal((await call(e,'sync/releases',feed,token)).status,200);
 assert.equal((await(await call(e,'releases')).json()).weeklyMovies.length,0);
 assert.equal((await call(e,'sync/releases',{...feed,entries:[{...entry(a,101),weekRank:21}]},token)).status,400);
 assert.equal((await call(e,'sync/releases',{...feed,entries:[{...entry(a,101),weekRank:3},entry(b,102)]},token)).status,200);
 const result=await(await call(e,'releases')).json();assert.deepEqual(result.weeklyMovies.map(r=>[r.id,r.weekRank]),[[a.id,3]]);
 assert.deepEqual((await(await call(e,'titles?sort=weekly&kind=movie')).json()).items.map(r=>r.id),[a.id]);
});
test('verified duplicate alias search preserves both direct details and stops collapsing when identity changes',async()=>{
 const e=env(),a={...row,id:'movie:2ae5ef6aa7',title:'Forrest Gump',year:1994,count:57},b={...row,id:'movie:548b9b5f01',title:'ForrestGump',year:1994,count:1};
 await add(e,[a,b]);await call(e,'sync/metadata',{id:a.id,digest:a.digest,status:'matched',tmdb_id:13,meta:{poster:'/poster.jpg'}},token);
 // Simulate an existing duplicate enriched before the reviewed exclusion shipped.
 e.DB.sql.prepare("UPDATE titles SET tmdb_id=13,status='matched',meta=? WHERE id=?").run(JSON.stringify({poster:'/poster.jpg'}),b.id);
 const found=await(await call(e,'titles?q=ForrestGump')).json();assert.deepEqual(found.items.map(r=>r.id),[a.id]);
 assert.deepEqual((await(await call(e,'suggest?q=ForrestGump')).json()).items.map(r=>r.id),[a.id]);
 const detail=await(await call(e,'title/'+a.id)).json();assert.deepEqual(detail.alternates.map(r=>r.id),[b.id]);
 assert.equal((await(await call(e,'title/'+b.id)).json()).id,b.id);
 // A recovered file increases source count without changing its TMDB binding.
 await add(e,[{...b,count:2,digest:'7'.repeat(64)}]);
 assert.deepEqual((await(await call(e,'titles?q=ForrestGump')).json()).items.map(r=>r.id),[b.id]);
 assert.deepEqual((await(await call(e,'title/'+a.id)).json()).alternates,[]);
 await add(e,[{...b,count:1,digest:'6'.repeat(64)}]);
 assert.deepEqual((await(await call(e,'title/'+a.id)).json()).alternates.map(r=>r.id),[b.id]);
 await add(e,[{...b,year:1995,digest:'8'.repeat(64)}]);assert.deepEqual((await(await call(e,'title/'+a.id)).json()).alternates,[]);
});
test('reviewed search aliases return the live canonical title, including suggestions, and revert on target loss',async()=>{
 const e=env(),a={...row,id:'movie:efc40f080c',title:'Avengers Infinity War',year:2018,count:100},b={...row,id:'movie:056fb8cfbf',title:'AvengersInfinityWar2018720pBrRip2CHx265PSA',year:null,count:1};
 await add(e,[a,b]);
 const ids=async path=>(await(await call(e,path)).json()).items.map(r=>r.id);
 assert.deepEqual(await ids('titles?q=AvengersInfinityWar2018720pBrRip2CHx265PSA'),[a.id]);
 assert.deepEqual(await ids('suggest?q=AvengersInfinityWar2018720pBrRip2CHx265PSA'),[a.id]);
 assert.equal((await(await call(e,'title/'+b.id)).json()).id,b.id);
 await add(e,[{...a,count:9,digest:'9'.repeat(64)}]);
 assert.deepEqual(await ids('titles?q=AvengersInfinityWar2018720pBrRip2CHx265PSA'),[b.id]);
});
test('festival pages resolve exact title and release year; tied awards remain distinct',async()=>{
 const e=env(),r={...row,title:'Spirited Away',year:2001};await add(e,[r]);
 const result=await(await call(e,'awards?collection=berlin&page=1')).json();
 assert.ok(result.items.some(x=>x.title==='Spirited Away'&&x.awardYear===2002&&x.film?.id===r.id));
 assert.ok(result.items.some(x=>x.title==='Bloody Sunday'&&x.awardYear===2002));
 const v=await(await call(e,'awards?collection=venice')).json();assert.equal(v.items[0].award,'Golden Lion');
});

test('director pages use person ids not names, support co-directors, and only list available matched movies',async()=>{
 const e=env(),a={...row,id:'movie:aaaaaaaaaa',title:'First Film',year:2020,count:3},b={...row,id:'movie:bbbbbbbbbb',title:'Second Film',year:2021},c={...row,id:'movie:cccccccccc',title:'Other Film',year:2022},d={...row,id:'movie:dddddddddd',title:'Missing Film',year:2023,count:0};
 await add(e,[a,b,c,d,series]);
 const credit=(id,name='Same Name')=>({id,name});
 for(const [r,mid,credits] of [[a,101,[credit(8),credit(9,'Co-director')]],[b,102,[credit(8)]],[c,103,[credit(10)]],[d,104,[credit(8)]],[series,105,[credit(8)]]])await call(e,'sync/metadata',{id:r.id,digest:r.digest,status:'matched',tmdb_id:mid,meta:{directors:credits}},token);
 const films=async id=>(await(await call(e,'director/'+id)).json()).items.map(r=>r.id);
 assert.deepEqual(await films(8),[b.id,a.id]);assert.deepEqual(await films(9),[a.id]);assert.deepEqual(await films(10),[c.id]);assert.equal((await call(e,'director/77')).status,404);
 const detail=await(await call(e,'title/'+a.id)).json();assert.deepEqual(detail.meta.directors,[credit(8),credit(9,'Co-director')]);
 await add(e,[{...b,count:0,digest:'3'.repeat(64)}]);assert.deepEqual(await films(8),[a.id]);
 await add(e,[{...b,count:2,digest:'4'.repeat(64)}]);assert.deepEqual(await films(8),[b.id,a.id]);
 await add(e,[{...b,title:'New Identity',digest:'5'.repeat(64)}]);assert.deepEqual(await films(8),[a.id]);
 await call(e,'sync/delete',{ids:[a.id]},token);assert.equal((await call(e,'director/8')).status,404);
});
test('legacy director credit backfill is authenticated, exact, idempotent, and preserves full metadata',async()=>{
 const e=v2env();await publish(e,'movie',[row],[movie]);await call(e,'sync/metadata',{id:row.id,digest:row.digest,status:'matched',tmdb_id:11,meta:{director:'Original Name',overview:'Preserved description',genres:['Drama'],poster:'/poster.jpg'}},token);
 const pending=await(await call(e,'sync/directors/pending',undefined,token)).json();assert.equal(pending.items[0].id,row.id);
 assert.equal((await call(e,'sync/directors/pending')).status,401);
 const payload={id:row.id,digest:row.digest,tmdb_id:11,directors:[{id:100,name:'Verified Director'}]};
 assert.equal((await call(e,'sync/directors',payload)).status,401);
 assert.equal((await(await call(e,'sync/directors',{...payload,tmdb_id:12},token)).json()).changed,0);
 assert.equal((await(await call(e,'sync/directors',{...payload,digest:'9'.repeat(64)},token)).json()).changed,0);
 assert.equal((await call(e,'sync/directors',{...payload,directors:[{id:'100',name:'Wrong'}]},token)).status,400);
 assert.equal((await(await call(e,'sync/directors',payload,token)).json()).changed,1);
 assert.equal((await(await call(e,'sync/directors',payload,token)).json()).changed,0);
 const detail=await(await call(e,'title/'+row.id)).json();assert.equal(detail.meta.overview,'Preserved description');assert.equal(detail.tmdb_id,11);assert.deepEqual(detail.meta.directors,payload.directors);assert.deepEqual(detail.meta.genres,['Drama']);
 assert.equal((await(await call(e,'sync/directors/pending',undefined,token)).json()).items.length,0);
 assert.deepEqual((await(await call(e,'director/100')).json()).items.map(x=>x.id),[row.id]);
});
test('director pages deduplicate exact provider identities before pagination and empty credits are complete',async()=>{
 const e=env(),a={...row,id:'movie:aaaaaaaaaa',title:'First Film',count:2},b={...row,id:'movie:bbbbbbbbbb',title:'FirstFilm',count:10},c={...row,id:'movie:cccccccccc',title:'No Director'};
 await add(e,[a,b,c]);
 for(const r of [a,b])await call(e,'sync/metadata',{id:r.id,digest:r.digest,status:'matched',tmdb_id:101,meta:{directors:[{id:88,name:'A Director'}]}},token);
 await call(e,'sync/metadata',{id:c.id,digest:c.digest,status:'matched',tmdb_id:102,meta:{directors:[]}},token);
 assert.deepEqual((await(await call(e,'director/88')).json()).items.map(x=>x.id),[b.id]);
 assert.deepEqual((await(await call(e,'sync/directors/pending',undefined,token)).json()).items,[]);
});

test('weekly anime may rank outside the top 20 TV list and never admits non-anime series',async()=>{
 const e=env(),a={...series,id:'series:aaaaaaaaaaaa',title:'Verified Anime'},b={...series,id:'series:bbbbbbbbbbbb',title:'Verified Drama'};
 await add(e,[a,b]);
 for(const [r,tmdb,anime] of [[a,101,true],[b,102,false]])await call(e,'sync/metadata',{id:r.id,digest:r.digest,status:'matched',tmdb_id:tmdb,anime,meta:{poster:'/poster.jpg'}},token);
 assert.equal((await call(e,'sync/weekly-anime',{ids:[101,102]})).status,401);
 assert.deepEqual((await(await call(e,'sync/weekly-anime',{ids:[101,102]},token)).json()).items.map(r=>r.id),[a.id]);
 const now=Math.floor(Date.now()/1000),entry=(r,tmdb)=>({id:r.id,title:r.title,year:r.year,tmdb,popularity:100,trending:true,released:null,animeRank:242});
 assert.equal((await call(e,'sync/releases',{source:'series',fetched:now,entries:[entry(a,101),entry(b,102)]},token)).status,200);
 assert.equal((await call(e,'sync/releases',{source:'series',fetched:now,entries:[{...entry(a,101),animeRank:401}]},token)).status,400);
 const data=await(await call(e,'releases')).json();
 assert.deepEqual(data.weeklyAnime.map(r=>r.id),[a.id]);assert.equal(data.weeklySeries.length,0);
 assert.deepEqual((await(await call(e,'titles?sort=weekly&kind=anime')).json()).items.map(r=>r.id),[a.id]);
});

test('leading pipe cleanup preserves verified metadata, genre and director mappings',async()=>{
 const e=env(),a={...row,title:'| Sample Movie'};
 await add(e,[a]);await call(e,'sync/metadata',{id:a.id,digest:a.digest,status:'matched',tmdb_id:101,meta:{poster:'/poster.jpg',genres:['Drama'],directors:[{id:12,name:'Test Director'}]}},token);
 assert.equal((await(await call(e,'title/'+a.id)).json()).title,'Sample Movie');
 e.DB.sql.prepare('INSERT OR IGNORE INTO title_genres(genre,id,added,hits) VALUES(?,?,?,?)').run('Drama',a.id,a.added,a.hits);
 await add(e,[{...a,title:'Sample Movie',digest:'9'.repeat(64)}]);
 assert.equal(e.DB.sql.prepare('SELECT status FROM titles WHERE id=?').get(a.id).status,'matched');
 assert.equal(e.DB.sql.prepare('SELECT COUNT(*) n FROM title_genres WHERE id=?').get(a.id).n,1);
 assert.equal(e.DB.sql.prepare('SELECT COUNT(*) n FROM title_directors WHERE title_id=?').get(a.id).n,1);
});

test('editorial previews are bounded, exact, verified local films only',async()=>{
 const {editorialRotation,editorialCandidates}=await import('../src/editorial.mjs');
 const selection=editorialRotation(Math.floor(Date.now()/1000)).find(x=>x.slot==='theme');
 const [a,b,c]=editorialCandidates(selection);
 const e=env(),rows=[{...row,id:'movie:aaaaaaaaaa',title:a.title,year:a.year},{...row,id:'movie:bbbbbbbbbb',title:b.title,year:b.year},{...row,id:'movie:cccccccccc',title:c.title,year:c.year+1}];
 await add(e,rows);
 for(const [r,mid] of [[rows[0],101],[rows[2],103]])assert.equal((await call(e,'sync/metadata',{id:r.id,digest:r.digest,status:'matched',tmdb_id:mid,meta:{poster:'/poster.jpg'}},token)).status,200);
 const data=await(await call(e,'editorial?slot=theme')).json();
 assert.equal(data.id,selection.id);assert.equal(data.catalogueAvailable,true);
 assert.deepEqual(data.items.map(x=>x.id),[rows[0].id]);
 assert.equal((await call(e,'editorial?slot=__proto__')).status,404);
});

test('exact verified title outranks recent and popular variants in search and suggestions',async()=>{
 const e=env(),a={...row,title:'The Dark Knight',year:2008,count:147,hits:1,added:1},
 b={...row,id:'movie:bbbbbbbbbb',title:'The Dark Knight',year:2026,count:6,hits:999,added:999},
 c={...row,id:'movie:cccccccccc',title:'The Dark Knight Rises',year:2012,count:500,hits:9999,added:1000},
 d={...row,id:'movie:dddddddddd',title:'The Dark Knight Official Trailer',year:null,count:1,hits:99999,added:1001};
 await add(e,[a,b,c,d]);
 await call(e,'sync/metadata',{id:a.id,digest:a.digest,status:'matched',tmdb_id:155,meta:{poster:'/poster.jpg',genres:['Drama']}},token);
 await call(e,'sync/metadata',{id:c.id,digest:c.digest,status:'matched',tmdb_id:49026,meta:{poster:'/poster.jpg',genres:['Drama']}},token);
 for(const r of [a,c])e.DB.sql.prepare('INSERT OR IGNORE INTO title_genres(genre,id,added,hits) VALUES(?,?,?,?)').run('Drama',r.id,r.added,r.hits);
 for(const query of ['titles?q=The%20Dark%20Knight','titles?q=The%20Dark%20Knight&sort=popular','suggest?q=The%20Dark%20Knight','titles?q=The%20Dark%20Knight&year=2008','titles?q=The%20Dark%20Knight&genre=Drama']){
   const data=await(await call(e,query)).json();assert.equal(data.items?.[0]?.id,a.id,query);
 }
 const exact=await(await call(e,'titles?q=The%20Dark%20Knight%20Official%20Trailer')).json();
 assert.equal(exact.items[0].id,d.id);
});

test('reviewed sequel alias returns the right production and reappears if its files grow',async()=>{
 const e=env(),a={...row,id:'movie:74f1529dcb',title:'The Matrix Reloaded',year:2003,count:64},b={...row,id:'movie:6976340fed',title:'The Matrix 2 Reloaded',year:2003,count:5},c={...row,id:'movie:de63e14dea',title:'The Matrix Revolutions',year:2003,count:58};
 await add(e,[a,b,c]);
 const ids=async path=>(await(await call(e,path)).json()).items.map(r=>r.id);
 assert.deepEqual(await ids('titles?q=The%20Matrix%202%20Reloaded'),[a.id]);
 assert.deepEqual(await ids('suggest?q=The%20Matrix%202%20Reloaded'),[a.id]);
 assert.equal((await(await call(e,'title/'+b.id)).json()).id,b.id);
 const pending=async()=> (await(await call(e,'sync/pending?id='+b.id,undefined,token)).json()).items.map(r=>r.id);
 assert.deepEqual(await pending(),[]);
 await add(e,[{...b,count:6,digest:'8'.repeat(64)}]);
 assert.deepEqual(await ids('titles?q=The%20Matrix%202%20Reloaded'),[b.id]);
 assert.deepEqual(await pending(),[]);
 assert.equal((await(await call(e,"sync/metadata",{id:b.id,digest:"8".repeat(64),status:"matched",tmdb_id:123,meta:{poster:"/poster.jpg"}},token)).json()).changed,0);
});

test('punctuation-insensitive exact title precedes popular title extensions',async()=>{
 const e=env(),a={...row,title:'Spider-Man: Homecoming',year:2017,count:12,hits:1},
 b={...row,id:'movie:bbbbbbbbbb',title:'Spider Man Homecoming Documentary',year:2026,count:100,hits:9999},
 c={...row,id:'movie:cccccccccc',title:'Spider Man Homecoming',year:null,count:1,hits:9999};
 await add(e,[a,b,c]);
 await call(e,'sync/metadata',{id:a.id,digest:a.digest,status:'matched',tmdb_id:315635,meta:{poster:'/poster.jpg'}},token);
 for(const query of ['titles?q=Spider%20Man%20Homecoming','suggest?q=Spider%20Man%20Homecoming','titles?q=Spider-Man%3A%20Homecoming']){
  const data=await(await call(e,query)).json();assert.equal(data.items[0].id,a.id,query);
 }
});

test('confirmed mixed film does not surface or receive automated metadata; override is explicit',async()=>{
 const e=env(),bad={...row,id:'movie:0f5fcacb2d',title:'Mj',year:2013},legit={...row,id:'movie:00000000ab',title:'Mj',year:2014};
 await add(e,[bad,legit]);
 // Simulate historic bad enrichment rather than trying to create it through the guarded endpoint.
 e.DB.sql.prepare("UPDATE titles SET status='matched',tmdb_id=346169 WHERE id=?").run(bad.id);
 assert.equal((await call(e,'title/'+bad.id)).status,404);
 assert.deepEqual((await(await call(e,'titles?q=Mj')).json()).items.map(r=>r.id),[legit.id]);
 assert.deepEqual((await(await call(e,'titles')).json()).items.map(r=>r.id),[legit.id]);
 e.DB.sql.prepare("UPDATE titles SET status='pending',tmdb_id=NULL WHERE id=?").run(bad.id);
 const m={id:bad.id,digest:bad.digest,status:'matched',tmdb_id:346169};
 assert.equal((await(await call(e,'sync/metadata',m,token)).json()).changed,0);
 assert.equal((await(await call(e,'admin/metadata',m,admin)).json()).changed,1);
 assert.equal((await call(e,'title/'+bad.id)).status,200);
});

test('reviewed Dragon Ball episode is hidden from film discovery and not enriched; growth restores visibility',async()=>{
 const e=env(),bad={...row,id:'movie:1e79c4b781',title:'Dragon Ball Super 86',year:null,count:1},good={...row,id:'movie:60d896c9bb',title:'Dragon Ball Super: Broly',year:2018,count:26};
 await add(e,[bad,good]);
 const ids=async path=>(await(await call(e,path)).json()).items.map(r=>r.id);
 assert.deepEqual(await ids('titles?q=Dragon%20Ball'),[good.id]);
 assert.deepEqual(await ids('suggest?q=Dragon%20Ball'),[good.id]);
 assert.equal((await(await call(e,'sync/metadata',{id:bad.id,digest:bad.digest,status:'matched',tmdb_id:999},token)).json()).changed,0);
 await add(e,[{...bad,count:2,digest:'7'.repeat(64)}]);
 assert.ok((await ids('titles?q=Dragon%20Ball')).includes(bad.id));
 assert.equal((await(await call(e,'sync/metadata',{id:bad.id,digest:'7'.repeat(64),status:'matched',tmdb_id:999},token)).json()).changed,0);
});

test('retired archive volumes cannot appear as films or consume enrichment, while recovered growth reopens review',async()=>{
 const e=env(),bad={...row,id:'movie:04f65f9ac7',title:'Interstellar part11',year:null,count:1},good={...row,id:'movie:75961a0440',title:'Interstellar',year:2014,count:161};
 await add(e,[bad,good]);
 const ids=async path=>(await(await call(e,path)).json()).items.map(r=>r.id);
 assert.ok(!(await ids('titles?q=Interstellar')).includes(bad.id));
 assert.ok(!(await ids('suggest?q=Interstellar')).includes(bad.id));
 assert.ok(!(await ids('titles?kind=movie')).includes(bad.id));
 assert.ok((await ids('titles?q=Interstellar')).includes(good.id));
 assert.equal((await call(e,'title/'+bad.id)).status,200);
 assert.equal((await(await call(e,'sync/metadata',{id:bad.id,digest:bad.digest,status:'matched',tmdb_id:999},token)).json()).changed,0);
 assert.ok(!(await(await call(e,'sync/pending?id='+bad.id,undefined,token)).json()).items.length);
 await add(e,[{...bad,count:2,digest:'8'.repeat(64)}]);
 assert.ok((await ids('titles?q=Interstellar')).includes(bad.id));
 assert.equal((await(await call(e,'sync/metadata',{id:bad.id,digest:'8'.repeat(64),status:'matched',tmdb_id:999},token)).json()).changed,0);
 assert.equal(e.DB.sql.prepare('SELECT count(*) n FROM titles').get().n,2);
});

test('confirmed retired alias is not a standalone search result while its canonical title awaits import',async()=>{
 const {default:retired}=await import('../src/catalogue-retired-identities.json',{with:{type:'json'}});
 const rule=retired.find(r=>r.title==='Dragon Ball Evolution');
 assert.ok(rule);
 const e=env(),bad={...row,id:'movie:'+rule.source,title:rule.title,year:rule.year,count:rule.max_source_files};
 await add(e,[bad]);
 const ids=async path=>(await(await call(e,path)).json()).items.map(r=>r.id);
 assert.deepEqual(await ids('titles?q=Dragon%20Ball%20Evolution'),[]);
 assert.deepEqual(await ids('suggest?q=Dragon%20Ball%20Evolution'),[]);
 assert.equal((await call(e,'title/'+bad.id)).status,200);
 assert.equal((await(await call(e,'sync/metadata',{id:bad.id,digest:bad.digest,status:'matched',tmdb_id:999},token)).json()).changed,0);
 const canonical={...row,id:'movie:'+rule.target,title:rule.target_title,year:rule.target_year,count:20};
 await add(e,[canonical]);
 assert.deepEqual(await ids('titles?q=Dragon%20Ball%20Evolution'),[canonical.id]);
});

test('quality guard SQL retains headroom below the D1 statement size limit',async()=>{
 const {discoverableSQL,enrichableSQL,suspiciousTitleSQL}=await import('../src/catalogue-quality.mjs');
 const {reviewedSearchIdsSQL}=await import('../src/catalogue-suppression.mjs');
 for(const sql of [discoverableSQL(),discoverableSQL('t.'),enrichableSQL(),reviewedSearchIdsSQL()+suspiciousTitleSQL()]){
  assert.ok(Buffer.byteLength(sql)<95000,'keep 5KB for surrounding SQL');
 }
});

test('full live-style search, suggestion and enrichment statements fit D1 SQL limits',async()=>{
 const e=env();await add(e);
 const sql=[];const old=e.DB.prepare;
 e.DB.prepare=q=>{sql.push(q);return old(q)};
 for(const path of ['titles?q=Sample','titles?q=Sample&genre=Drama','suggest?q=Sample','titles?kind=movie&sort=popular','sync/pending?order=popular','sync/pending?id='+row.id,'sync/pending?order=recent']){
  const result=await call(e,path,undefined,path.startsWith('sync/')?token:undefined);assert.equal(result.status,200,path);
 }
 assert.ok(Math.max(...sql.map(q=>Buffer.byteLength(q)))<95000,'complete SQL statements fit within D1 limit');
});
