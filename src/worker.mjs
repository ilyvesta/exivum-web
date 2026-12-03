const ID=/^(movie:[a-f0-9]{10}|series:[a-f0-9]{12})$/;
const imagePath=/^\/[a-zA-Z0-9_.-]+\.(jpg|jpeg|png|webp)$/i;
const text=(x,n=300)=>typeof x==='string'?x.trim().slice(0,n):'';
const number=(x,max=2147483647)=>Number.isSafeInteger(x)&&x>=0&&x<=max?x:0;
const arr=(x,n)=>Array.isArray(x)?x.slice(0,n):[];
const paths=x=>typeof x==='string'&&imagePath.test(x)?x:null;
export function metadata(m={}) {
  return {poster:paths(m.poster),backdrop:paths(m.backdrop),overview:text(m.overview,2400),genres:arr(m.genres,12).map(x=>text(x,60)).filter(Boolean),runtime:number(m.runtime,2000),rating:typeof m.rating==='number'&&m.rating>=0&&m.rating<=10?m.rating:null,cast:arr(m.cast,8).map(x=>({name:text(x?.name,100),character:text(x?.character,120),photo:paths(x?.photo)})),director:text(m.director,120),trailer:typeof m.trailer==='string'&&/^[\w-]{11}$/.test(m.trailer)?m.trailer:null};
}
export function cleanRow(r){
 if(!r||!ID.test(r.id)||typeof r.title!=='string'||!r.title.trim()||!/^[a-f0-9]{64}$/.test(r.digest)) throw Error('Invalid catalogue row');
 const kind=r.id.split(':')[0],d=r.details||{};
 const seasons=arr(d.seasons,200).map(s=>({season:number(s.season,9999),episodes:[...new Set(arr(s.episodes,3000).filter(x=>Number.isSafeInteger(x)&&x>=0&&x<=99999))].sort((a,b)=>a-b),pack:!!s.pack}));
 const qualities=arr(d.qualities,20).filter(x=>typeof x==='string'&&/^\d{3,4}p$|^4K$/i.test(x));
 return {id:r.id,kind,title:text(r.title,240),year:number(r.year,2200)||null,count:number(r.count),hits:number(r.hits),added:number(r.added,4102444800),details:JSON.stringify({qualities,seasons,truncated:!!d.truncated}),digest:r.digest};
}
export function searchQuery(q){return (q.normalize('NFKC').match(/[\p{L}\p{N}]+/gu)||[]).slice(0,8).map(t=>'"'+t.slice(0,40)+'"*').join(' AND ');}
const json=(data,status=200,cache=false)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':cache?'public, max-age=60':'no-store','x-content-type-options':'nosniff'}});
const parse=(s)=>{try{return JSON.parse(s)}catch{return {}}};
const publicRow=r=>({id:r.id,kind:r.kind,title:r.title,year:r.year,count:r.count,added:r.added,anime:!!r.anime,meta:parse(r.meta),details:parse(r.details),tmdb_id:r.tmdb_id,status:r.status});
async function auth(req,env,key){if(!env[key]||env[key].length<32)return false; const given=req.headers.get('Authorization')||''; if(given.length>1024)return false; const enc=new TextEncoder(); const a=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(given))),b=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode('Bearer '+env[key])));let diff=0;for(let i=0;i<a.length;i++)diff|=a[i]^b[i];return diff===0;}
async function body(req){const len=Number(req.headers.get('content-length')||0);if(len>500000)throw Error('Payload too large');const reader=req.body?.getReader();if(!reader)throw Error('Body required');let total=0,chunks=[];while(true){const {value,done}=await reader.read();if(done)break;total+=value.length;if(total>500000){await reader.cancel();throw Error('Payload too large');}chunks.push(value);}const all=new Uint8Array(total);let off=0;for(const c of chunks){all.set(c,off);off+=c.length;}return JSON.parse(new TextDecoder().decode(all));}
const fields='id,kind,title,year,count,added,anime,meta,tmdb_id,status';
const upsert=`INSERT INTO titles(id,kind,title,year,count,hits,added,details,digest,updated) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,year=excluded.year,count=excluded.count,hits=excluded.hits,added=excluded.added,details=excluded.details,digest=excluded.digest,updated=excluded.updated, status=CASE WHEN titles.override=0 AND (titles.title<>excluded.title OR titles.year IS NOT excluded.year) THEN 'pending' ELSE titles.status END, meta=CASE WHEN titles.override=0 AND (titles.title<>excluded.title OR titles.year IS NOT excluded.year) THEN '{}' ELSE titles.meta END, tmdb_id=CASE WHEN titles.override=0 AND (titles.title<>excluded.title OR titles.year IS NOT excluded.year) THEN NULL ELSE titles.tmdb_id END, anime=CASE WHEN titles.override=0 AND (titles.title<>excluded.title OR titles.year IS NOT excluded.year) THEN 0 ELSE titles.anime END WHERE titles.digest<>excluded.digest`;
export async function route(req,env){
 const u=new URL(req.url),p=u.pathname,db=env.DB,now=Math.floor(Date.now()/1000);
 if(p==='/api/health'&&req.method==='GET')return json({ok:!!(await db.prepare('SELECT 1 AS ok').first()),version:'1.0.0'});
 if(p==='/api/titles'&&req.method==='GET'){
   const kind=u.searchParams.get('kind')||'',sort=u.searchParams.get('sort')==='popular'?'hits':'added',q=searchQuery((u.searchParams.get('q')||'').slice(0,120));
   const page=Math.min(100,Math.max(0,Number.parseInt(u.searchParams.get('page')||'0',10)||0));let where=[],args=[];
   if(kind==='anime')where.push('anime=1');else if(['movie','series'].includes(kind)){where.push('kind=?');args.push(kind);}
   const year=Number(u.searchParams.get('year'));if(Number.isInteger(year)&&year>=1870&&year<=2200){where.push('year=?');args.push(year);}
   if(q){where.push('id IN (SELECT id FROM title_search WHERE title_search MATCH ? LIMIT 2000)');args.push(q);}
   const sql=`SELECT ${fields} FROM titles ${where.length?'WHERE '+where.join(' AND '):''} ORDER BY ${sort} DESC,id LIMIT 25 OFFSET ?`;
   const rows=(await db.prepare(sql).bind(...args,page*24).all()).results;return json({items:rows.slice(0,24).map(publicRow),more:rows.length>24},200,true);
 }
 if(p.startsWith('/api/title/')&&req.method==='GET'){
   const id=decodeURIComponent(p.slice(11));if(!ID.test(id))return json({error:'Not found'},404);
   const r=await db.prepare('SELECT '+fields+',details FROM titles WHERE id=?').bind(id).first();return r?json(publicRow(r),200,true):json({error:'Not found'},404);
 }
 if(p.startsWith('/api/sync/')||p.startsWith('/api/admin/')){
   const admin=p.startsWith('/api/admin/');if(!await auth(req,env,admin?'ADMIN_TOKEN':'SYNC_TOKEN'))return json({error:'Unauthorized'},401);
   if(p==='/api/sync/upsert'&&req.method==='POST'){
     const b=await body(req);if(!Array.isArray(b.rows)||b.rows.length<1||b.rows.length>25)return json({error:'1–25 rows required'},400);
     const rows=b.rows.map(cleanRow);await db.batch(rows.map(r=>db.prepare(upsert).bind(r.id,r.kind,r.title,r.year,r.count,r.hits,r.added,r.details,r.digest,now)));return json({ok:true,accepted:rows.length});
   }
   if(p==='/api/sync/delete'&&req.method==='POST'){
     const b=await body(req);if(!Array.isArray(b.ids)||!b.ids.length||b.ids.length>25||!b.ids.every(x=>ID.test(x)))return json({error:'Invalid IDs'},400);await db.batch(b.ids.map(id=>db.prepare('DELETE FROM titles WHERE id=?').bind(id)));return json({ok:true});
   }
   if((p==='/api/sync/pending'||p==='/api/admin/review')&&req.method==='GET'){
     const status=admin?'review':'pending';return json({items:(await db.prepare('SELECT id,kind,title,year,digest,checked FROM titles WHERE status=? AND override=0 ORDER BY checked,id LIMIT 25').bind(status).all()).results});
   }
   if((p==='/api/sync/metadata'||p==='/api/admin/metadata')&&req.method==='POST'){
     const b=await body(req);if(!ID.test(b.id)||!['matched','review','pending'].includes(b.status)||(!admin&&!/^[a-f0-9]{64}$/.test(b.digest||'')))return json({error:'Invalid metadata'},400);
     const mid=number(b.tmdb_id);if(b.status==='matched'&&!mid)return json({error:'TMDB ID required'},400);
     const statement=db.prepare(`UPDATE titles SET tmdb_id=?,meta=?,status=?,anime=?,override=?,checked=? WHERE id=? ${admin?'':'AND override=0 AND digest=?'}`);
     const args=[mid||null,JSON.stringify(b.status==='matched'?metadata(b.meta):{}),b.status,b.id.startsWith('series:')&&b.status==='matched'&&b.anime?1:0,admin&&b.status==='matched'?1:0,now,b.id];if(!admin)args.push(b.digest);
     const result=await statement.bind(...args).run();return json({ok:true,changed:result.meta.changes});
   }
 }
 return json({error:'Not found'},404);
}
export default {async fetch(req,env){if(!new URL(req.url).pathname.startsWith('/api/'))return env.ASSETS.fetch(req);try{return await route(req,env);}catch(e){console.error('API error',e.name);return json({error:e instanceof SyntaxError||e.message==='Invalid catalogue row'||e.message==='Payload too large'?'Invalid request':'Service temporarily unavailable'},e instanceof SyntaxError||e.message==='Invalid catalogue row'||e.message==='Payload too large'?400:503);}}};
