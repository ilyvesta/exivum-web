import {createServer} from 'node:http';import {readFileSync,existsSync} from 'node:fs';import {join,extname} from 'node:path';import {DatabaseSync} from 'node:sqlite';import worker from '../src/worker.mjs';
const root=new URL('../',import.meta.url).pathname;
function makeDB(paths){const sql=new DatabaseSync(':memory:');for(const path of paths)sql.exec(readFileSync(join(root,path),'utf8'));return {prepare(q){let a=[];const stmt={query:q,bind(...v){a=v;return stmt},async all(){return {results:sql.prepare(q).all(...a)}},async first(){return sql.prepare(q).get(...a)||null},async run(){const r=sql.prepare(q).run(...a);return {meta:{changes:Number(r.changes)}}}};return stmt},async batch(stmts){sql.exec('BEGIN');try{const out=[];for(const st of stmts)out.push(await (/^SELECT\b/i.test(st.query.trim())?st.all():st.run()));sql.exec('COMMIT');return out}catch(e){sql.exec('ROLLBACK');throw e}}};}
const token='x'.repeat(48),env={DB:makeDB(['migrations/0001_catalogue.sql','migrations/0002_web_v2.sql','migrations/0003_release_snapshots.sql','migrations/0004_director_credits.sql']),MOVIES:makeDB(['movie-migrations/0001_movie_files.sql']),SYNC_TOKEN:token,SERIES_WEB_LINKS:'yes'};
const now=Math.floor(Date.now()/1000),movie={id:'movie:abcdef1234',title:'Synthetic Cinema',year:2026,count:3,hits:100,added:now,details:{qualities:['720p','1080p']},digest:'a'.repeat(64)},series={id:'series:abcdef123456',title:'Synthetic Series',year:2026,count:5,hits:50,added:now,details:{v:2,seasons:[{season:1,total:3,qualities:[{q:'720p',count:3},{q:'1080p',count:2}],pack:0,special:0},{season:2,total:2,qualities:[{q:'unknown',count:2}],pack:0,special:0}],latest:{season:2,episode:2,stamp:now,qualities:['unknown']}},digest:'b'.repeat(64)};
const files={id:movie.id,digest:'c'.repeat(64),truncated:false,files:[['uid_1','Synthetic.Cinema.2026.720p.x265.mkv',735000000,'720p','x265','WEB-DL','Sample','mkv',['EN'],['ESub']],['uid_2','Synthetic.Cinema.2026.1080p.x264.mp4',1800000000,'1080p','x264','WEBRip','Sample','mp4',['EN'],[]],['uid_3','Synthetic.Cinema.2026.720p.x264.mkv',1010000000,'720p','x264','WEB-DL','Sample','mkv',['EN'],[]]]};
for(const [source,row,movies] of [['movie',movie,[files]],['series',series,[]]]){const r=await worker.fetch(new Request('http://local/api/sync/v2',{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify({source,before:'',after:row.id.split(':')[1],rows:[row],movies})}),env);if(!r.ok)throw Error(await r.text());await worker.fetch(new Request('http://local/api/sync/metadata',{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify({id:row.id,digest:row.digest,status:'matched',tmdb_id:1,meta:{overview:'Illustrative test data, not a real indexed title.',...(source==='movie'?{director:'Test Director',directors:[{id:12345,name:'Test Director'}]}:{}),genres:['Drama'],poster:'/synthetic-test-poster.jpg',rating:7.5,status:'Returning Series'}})}),env);}
const thin={...movie,id:'movie:abcdef1235',title:'Synthetic Title Only',details:undefined,digest:'d'.repeat(64)};
const thinRes=await worker.fetch(new Request('http://local/api/sync/v2',{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify({source:'movie',before:'',after:'abcdef1235',rows:[thin],movies:[],recent:true,titleOnly:true})}),env);if(!thinRes.ok)throw Error(await thinRes.text());
// Extra fixture-only titles keep the popularity rails distinct from current releases.
for (const [kind,id,title,year,hits,anime] of [
 ['movie','movie:abcdef1236','Oppenheimer',2023,80,false],
 ['series','series:abcdef123457','Synthetic Mystery',2025,40,false],
 ['series','series:abcdef123458','Synthetic Anime',2025,35,true]
]) {
 const row={...(kind==='movie'?movie:series),id,title,year,hits,digest:'e'.repeat(64)};
 const res=await worker.fetch(new Request('http://local/api/sync/v2',{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify({source:kind,before:'',after:'',rows:[row],movies:[],recent:true,...(kind==='movie'?{titleOnly:true}:{})})}),env);
 if(!res.ok)throw Error(await res.text());
 const metaRes=await worker.fetch(new Request('http://local/api/sync/metadata',{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify({id,digest:row.digest,status:'matched',tmdb_id:kind==='movie'?872585:2,anime,meta:{poster:'/synthetic-test-poster.jpg',rating:8.1,genres:['Mystery']}})}),env);
 if(!metaRes.ok)throw Error(await metaRes.text());
}
const today=new Date((now+3600)*1000).toISOString().slice(0,10);
for(const [source,row,slots] of [['movie',movie,{}],['series',series,{season:2,episode:2}]]){
 const res=await worker.fetch(new Request('http://local/api/sync/releases',{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify({source,fetched:now,entries:[{id:row.id,title:row.title,year:row.year,tmdb:1,popularity:100,trending:true,released:today,...slots}]})}),env);
 if(!res.ok)throw Error(await res.text());
}
const mime={'.js':'text/javascript','.css':'text/css','.jpg':'image/jpeg','.svg':'image/svg+xml','.html':'text/html'};
createServer(async(req,res)=>{try{const url=new URL(req.url,'http://127.0.0.1:8789');if(url.pathname.startsWith('/api/')){const r=await worker.fetch(new Request(url),env);res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));return;}const path=join(root,'public',url.pathname),f=existsSync(path)&&extname(path)?path:join(root,'public/index.html');res.writeHead(200,{'content-type':mime[extname(f)]||'application/octet-stream'});res.end(readFileSync(f))}catch(e){res.writeHead(500);res.end(String(e))}}).listen(8789,'127.0.0.1');

