import {directorCredits,MAX_DIRECTORS} from './directors.mjs';
import {rankPopular} from './popularity.mjs';
import {collections,matchingAward,awardKey} from './awards.mjs';
import {cinemaCollections} from './cinema.mjs';
import {editorialRotation,editorialCandidates} from './editorial.mjs';
import {collapseDisplay,alternateVersions} from './duplicate-display.mjs';
import {validateFeed,writeFeed,readFeed,releasePending} from './release-feed.mjs';
import {discoverableSQL,suspiciousTitleSQL,enrichableSQL,knownMisidentifiedSQL,reviewedNonfilmSQL} from './catalogue-quality.mjs';
import {reviewedSearchIdsSQL,reviewedWriteGuardSQL} from './catalogue-suppression.mjs';
import {verifiedSeriesPending} from './verified-series.mjs';
import {MOVIE,SERIES,seriesDetails,movieList,cursorOK,budgetStatus,reserve,settle,latestStatement,packMetadata,unpackMetadata} from './v2.mjs';
const ID=/^(movie:[a-f0-9]{10}|series:[a-f0-9]{12})$/;
const imagePath=/^\/[a-zA-Z0-9_.-]+\.(jpg|jpeg|png|webp)$/i;
const text=(x,n=300)=>typeof x==='string'?x.trim().slice(0,n):'';
const number=(x,max=2147483647)=>Number.isSafeInteger(x)&&x>=0&&x<=max?x:0;
const arr=(x,n)=>Array.isArray(x)?x.slice(0,n):[];
const paths=x=>typeof x==='string'&&imagePath.test(x)?x:null;
export function metadata(m={}) {
  return {poster:paths(m.poster),backdrop:paths(m.backdrop),overview:text(m.overview,2400),genres:arr(m.genres,12).map(x=>text(x,60)).filter(Boolean),runtime:number(m.runtime,2000),votes:number(m.votes,100000000),popularity:typeof m.popularity==='number'&&Number.isFinite(m.popularity)&&m.popularity>=0?Math.min(m.popularity,100000000):0,rating:typeof m.rating==='number'&&m.rating>=0&&m.rating<=10?m.rating:null,cast:arr(m.cast,8).map(x=>({name:text(x?.name,100),character:text(x?.character,120),photo:paths(x?.photo)})),director:text(m.director,120),...(Array.isArray(m.directors)?{directors:directorCredits(m.directors)}:{}),status:text(m.status,40),trailer:typeof m.trailer==='string'&&/^[\w-]{11}$/.test(m.trailer)?m.trailer:null};
}
export function cleanRow(r){
 if(!r||!ID.test(r.id)||typeof r.title!=='string'||!r.title.trim()||!/^[a-f0-9]{64}$/.test(r.digest)) throw Error('Invalid catalogue row');
 const kind=r.id.split(':')[0],d=r.details||{};
 const seasons=arr(d.seasons,200).map(s=>({season:number(s.season,9999),episodes:[...new Set(arr(s.episodes,3000).filter(x=>Number.isSafeInteger(x)&&x>=0&&x<=99999))].sort((a,b)=>a-b),pack:!!s.pack}));
 const qualities=arr(d.qualities,20).filter(x=>typeof x==='string'&&/^\d{3,4}p$|^4K$/i.test(x));
 return {id:r.id,kind,title:text(r.title,240),year:number(r.year,2200)||null,count:number(r.count),hits:number(r.hits),added:number(r.added,4102444800),details:JSON.stringify(kind==='series'&&d.v===2?seriesDetails(d):{qualities,seasons,truncated:!!d.truncated}),digest:r.digest};
}
export function searchQuery(q){return (q.normalize('NFKC').match(/[\p{L}\p{N}]+/gu)||[]).slice(0,8).map(t=>'"'+t.slice(0,40)+'"*').join(' AND ');}
const json=(data,status=200,cache=false)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':cache?'public, max-age=60':'no-store','x-content-type-options':'nosniff'}});
const parse=(s)=>{try{return JSON.parse(s)}catch{return {}}};
const publicRow=r=>({id:r.id,kind:r.kind,title:r.title.replace(/^\s*\|[|\s]*/,'').trim()||r.title,year:r.year,count:r.count,added:r.added,anime:!!r.anime,meta:parse(r.meta),details:parse(r.details),tmdb_id:r.tmdb_id,status:r.status});
const listRow=r=>{const x=publicRow(r);delete x.meta.extra;delete x.meta.cast;delete x.meta.director;delete x.meta.directors;return x;};
async function auth(req,env,key){if(!env[key]||env[key].length<32)return false; const given=req.headers.get('Authorization')||''; if(given.length>1024)return false; const enc=new TextEncoder(); const a=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(given))),b=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode('Bearer '+env[key])));let diff=0;for(let i=0;i<a.length;i++)diff|=a[i]^b[i];return diff===0;}
async function body(req){const len=Number(req.headers.get('content-length')||0);if(len>500000)throw Error('Payload too large');const reader=req.body?.getReader();if(!reader)throw Error('Body required');let total=0,chunks=[];while(true){const {value,done}=await reader.read();if(done)break;total+=value.length;if(total>500000){await reader.cancel();throw Error('Payload too large');}chunks.push(value);}const all=new Uint8Array(total);let off=0;for(const c of chunks){all.set(c,off);off+=c.length;}return JSON.parse(new TextDecoder().decode(all));}
const storageFull=async db=>{const r=await db.prepare('SELECT 1').all();return Number(r.meta?.size_after||0)>=430000000;};
const fields='id,kind,title,year,count,added,anime,meta,tmdb_id,status';
// Exact title beats recency and hit count. Within the same title, a verified
// provider binding beats unresolved years; related/technical rows remain searchable.
// The FTS tokenizer treats punctuation as word boundaries. Rank the same
// spelling equally when a user types spaces rather than colons/hyphens.
function searchSpellingSQL(value){
 let v=`lower(${value})`;
 for(const char of ['-',':','.', '_','/','(',')','[',']','–','—','’',"'","|"]){
   const quoted="'"+char.replaceAll("'","''")+"'";
   v=`replace(${v},${quoted},' ')`;
 }
 for(let i=0;i<3;i++)v=`replace(${v},'  ',' ')`;
 return `trim(${v})`;
}
function searchOrder(alias=''){
 const title=searchSpellingSQL(alias+'title'), query=searchSpellingSQL('?');
 // Search WHERE already excludes the reviewed non-title identities. Do not
 // repeat their large CASE expression in ranking, which can exceed D1's SQL limit.
 const suspect=`(${suspiciousTitleSQL(alias,false,false)} OR (${alias}status<>'matched' AND (instr(' '||${title}||' ',' trailer ')>0 OR (${alias}year IS NULL AND ${title} GLOB '* part[0-9]*'))))`;
 return `CASE WHEN ${title}=${query} THEN 0 WHEN ${suspect} THEN 3 WHEN instr(${title},${query})=1 THEN 1 ELSE 2 END,CASE WHEN ${alias}status='matched' AND ${alias}tmdb_id>0 THEN 0 WHEN ${alias}year IS NOT NULL THEN 1 ELSE 2 END,${alias}count DESC`;
}

const upsert=`INSERT INTO titles(id,kind,title,year,count,hits,added,details,digest,updated) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,year=excluded.year,count=excluded.count,hits=excluded.hits,added=excluded.added,details=excluded.details,digest=excluded.digest,updated=excluded.updated, status=CASE WHEN titles.override=0 AND (ltrim(titles.title,' |')<>ltrim(excluded.title,' |') OR titles.year IS NOT excluded.year) THEN 'pending' ELSE titles.status END, meta=CASE WHEN titles.override=0 AND (ltrim(titles.title,' |')<>ltrim(excluded.title,' |') OR titles.year IS NOT excluded.year) THEN '{}' ELSE titles.meta END, tmdb_id=CASE WHEN titles.override=0 AND (ltrim(titles.title,' |')<>ltrim(excluded.title,' |') OR titles.year IS NOT excluded.year) THEN NULL ELSE titles.tmdb_id END, anime=CASE WHEN titles.override=0 AND (ltrim(titles.title,' |')<>ltrim(excluded.title,' |') OR titles.year IS NOT excluded.year) THEN 0 ELSE titles.anime END WHERE titles.digest<>excluded.digest`;
async function cinemaLookup(db,entries){
 // Exact FTS terms (no broad prefix matching); one bounded query per entry.
 // Alias terms can widen discovery, but only exact normalized title/year is accepted.
 const statements=entries.map(e=>{
   const names=[e.title,...(e.aliases||[])],query=[...new Set(names.map(n=>searchQuery(n).replace(/\*/g,'')).filter(Boolean))].map(q=>'('+q+')').join(' OR ');
   return db.prepare(`SELECT ${fields} FROM titles INDEXED BY sqlite_autoindex_titles_1 WHERE kind='movie' AND year=? AND count>0 AND id IN (SELECT id FROM title_search WHERE title_search MATCH ? LIMIT 400) AND ${discoverableSQL()} LIMIT 30`).bind(e.year,query);
 });
 let results=[],catalogueAvailable=true;
 try{if(statements.length)results=await db.batch(statements)}catch{catalogueAvailable=false;}
 const items=await Promise.all(entries.map(async(e,i)=>{
   const candidates=results[i]?.results||[],keys=new Set([e.title,...(e.aliases||[])].map(awardKey));
   const exact=candidates.filter(r=>Number(r.year)===e.year&&keys.has(awardKey(r.title)));
   const unique=await collapseDisplay(db,exact,fields);const ambiguous=candidates.length>=30||unique.length>1;
   return {...e,ambiguous,film:!ambiguous&&unique.length===1?listRow(unique[0]):null};
 }));
 return {items,catalogueAvailable};
}
export async function route(req,env){
 const u=new URL(req.url),p=u.pathname,db=env.DB,now=Math.floor(Date.now()/1000);
 if(p==='/api/health'&&req.method==='GET'){await db.prepare('SELECT source FROM sync_cursor LIMIT 1').first();if(env.MOVIES){await env.MOVIES.prepare('SELECT id FROM movie_files LIMIT 1').first();await env.MOVIES.prepare('SELECT id FROM title_extra LIMIT 1').first();}const directorReady=!!await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='title_directors'").first();return json({ok:true,version:'2.10.0',editorialCollections:true,weeklyAnimeRankMax:400,weeklyAnime:true,directorFilmographies:directorReady,weeklyTrending:true,extendedCinemaCollections:true,festivalCollections:true,cinemaCollections:true,awardPriorityImport:true,metadataAccounting:true,prominenceRanking:true,budgetStatus:true,releaseFeed:true,releaseEnrichment:true,catalogueQualityGuard:true,qualityGuardRevision:4,reviewedCatalogueSuppression:true,verifiedSeriesEnrichment:true,movieTitleOnly:true,movieFiles:!!env.MOVIES,seasonLinks:env.SERIES_WEB_LINKS==='yes'});}
 if(p.startsWith('/api/director/')&&req.method==='GET'){
   const raw=p.slice('/api/director/'.length),id=Number(raw);
   if(!/^\d{1,10}$/.test(raw)||!Number.isSafeInteger(id)||id<1||id>2147483647)return json({error:'Not found'},404);
   const page=Math.min(100,Math.max(0,Number.parseInt(u.searchParams.get('page')||'0',10)||0)),size=24;
   const columns=fields.split(',').map(f=>'t.'+f).join(',');
   const eligible="t.kind='movie' AND t.status='matched' AND t.count>0 AND t.tmdb_id>0 AND "+discoverableSQL('t.');
   // Primary key lookup by person, then exact linked catalogue rows only; collapse
   // duplicate provider identities before pagination, not after it.
   const rows=(await db.prepare(`SELECT * FROM (SELECT ${columns},d.name director_name,ROW_NUMBER() OVER(PARTITION BY t.tmdb_id ORDER BY t.count DESC,t.id) AS duplicate_rank FROM title_directors d CROSS JOIN titles t INDEXED BY sqlite_autoindex_titles_1 ON t.id=d.title_id WHERE d.person_id=? AND ${eligible}) WHERE duplicate_rank=1 ORDER BY year DESC,title COLLATE NOCASE,id LIMIT ? OFFSET ?`).bind(id,size+1,page*size).all()).results;
   const name=rows[0]?.director_name||(page?(await db.prepare(`SELECT d.name FROM title_directors d CROSS JOIN titles t INDEXED BY sqlite_autoindex_titles_1 ON t.id=d.title_id WHERE d.person_id=? AND ${eligible} LIMIT 1`).bind(id).first())?.name:null);
   if(!name)return json({error:'Not found'},404);
   return json({id,name,items:rows.slice(0,size).map(listRow),more:rows.length>size},200,true);
 }
 if(p==='/api/releases'&&req.method==='GET'){return json(await readFeed(db,now,fields,listRow),200,true);}
 if(p==='/api/awards'&&req.method==='GET'){
   const name=u.searchParams.get('collection')||'',c=Object.hasOwn(collections,name)?collections[name]:null;if(!c)return json({error:'Not found'},404);
   const page=Math.min(20,Math.max(0,Number.parseInt(u.searchParams.get('page')||'0',10)||0)),size=18,entries=c.entries.slice(page*size,(page+1)*size);
   if(name==='venice'||name==='berlin'){const result=await cinemaLookup(db,entries);return json({title:c.title,description:c.description,source:c.source,...result,more:(page+1)*size<c.entries.length},200,result.catalogueAvailable);}
   const statements=entries.map(e=>db.prepare(`SELECT ${fields} FROM titles INDEXED BY sqlite_autoindex_titles_1 WHERE kind='movie' AND year=? AND count>0 AND id IN (SELECT id FROM title_search WHERE title_search MATCH ? LIMIT 200) AND ${discoverableSQL()} LIMIT 30`).bind(e.year,searchQuery(e.title)));
   let results=[],catalogueAvailable=true;
   try{if(statements.length)results=await db.batch(statements)}catch(e){catalogueAvailable=false;console.warn('Award catalogue lookup unavailable');}
   return json({title:c.title,description:c.description,source:c.source,catalogueAvailable,items:await Promise.all(entries.map(async(e,i)=>{const candidates=results[i]?.results||[];const exact=candidates.filter(r=>Number(r.year)===e.year&&awardKey(r.title)===awardKey(e.title));const unique=await collapseDisplay(db,exact,fields);const ambiguous=candidates.length>=30||unique.length>1;const r=ambiguous?null:matchingAward(e,unique);return {...e,ambiguous,film:r?listRow(r):null}})),more:(page+1)*size<c.entries.length},200,catalogueAvailable);
 }
 if(p==='/api/editorial'&&req.method==='GET'){
   const selection=editorialRotation(now).find(s=>s.slot===u.searchParams.get('slot'));
   if(!selection)return json({error:'Not found'},404);
   const {id,award,collection,slot}=selection;
   const result=await cinemaLookup(db,editorialCandidates(selection));
   const seen=new Set(),items=[];
   for(const e of result.items){
     const r=e.film;
     if(!r||r.status!=='matched'||!r.tmdb_id||!r.meta?.poster||seen.has(r.tmdb_id))continue;
     seen.add(r.tmdb_id);items.push(r);
     if(items.length>=12)break;
   }
   return json({id,slot,title:collection.title,href:(award?'/awards/':'/discover/')+id,items,catalogueAvailable:result.catalogueAvailable},200,result.catalogueAvailable);
 }
 if(p==='/api/collections'&&req.method==='GET'){
   const name=u.searchParams.get('collection');
   if(!name){
     const entries=Object.values(cinemaCollections).flatMap(c=>c.cover.map(i=>c.entries[i]));
     const result=await cinemaLookup(db,entries);let offset=0;
     const items=Object.entries(cinemaCollections).map(([id,c])=>{
       const covers=result.items.slice(offset,offset+c.cover.length).map(e=>e.film).filter(r=>r?.status==='matched'&&r.meta?.poster);offset+=c.cover.length;
       return {id,title:c.title,period:c.period,description:c.description,count:c.entries.length,covers};
     });
     return json({items,catalogueAvailable:result.catalogueAvailable},200,result.catalogueAvailable);
   }
   const c=Object.hasOwn(cinemaCollections,name)?cinemaCollections[name]:null;if(!c)return json({error:'Not found'},404);
   const page=Math.min(20,Math.max(0,Number.parseInt(u.searchParams.get('page')||'0',10)||0)),size=18;
   const result=await cinemaLookup(db,c.entries.slice(page*size,(page+1)*size));
   return json({title:c.title,description:c.description,period:c.period,source:c.source||null,count:c.entries.length,...result,more:(page+1)*size<c.entries.length},200,result.catalogueAvailable);
 }
 if(p==='/api/suggest'&&req.method==='GET'){
   const raw=(u.searchParams.get('q')||'').trim().slice(0,120),q=searchQuery(raw);
   if(raw.length<3||!q)return json({items:[]},200,true);
   // FTS bounds the candidate set. Exact title and leading title-prefix matches
   // take precedence over catalogue hits; suspicious names remain out of suggestions.
   const rows=(await db.prepare(`SELECT ${fields} FROM titles INDEXED BY sqlite_autoindex_titles_1 WHERE id IN (${reviewedSearchIdsSQL()}) AND count>0 AND NOT ${suspiciousTitleSQL()} ORDER BY ${searchOrder()},hits DESC,id LIMIT 7`).bind(q,raw,raw).all()).results;
   return json({items:(await collapseDisplay(db,rows,fields)).map(listRow)},200,true);
 }
 if(p==='/api/titles'&&req.method==='GET'){
   const raw=(u.searchParams.get('q')||'').trim().slice(0,120),kind=u.searchParams.get('kind')||'',sort=u.searchParams.get('sort')==='popular'?'hits':'added',q=searchQuery(raw);
   const page=Math.min(100,Math.max(0,Number.parseInt(u.searchParams.get('page')||'0',10)||0));let where=[],args=[];
   if(kind==='anime')where.push('anime=1');else if(['movie','series'].includes(kind)){where.push('kind=?');args.push(kind);}
   const year=Number(u.searchParams.get('year')),decade=Number(u.searchParams.get('decade'));if(Number.isInteger(year)&&year>=1870&&year<=2200){where.push('year=?');args.push(year);}else if(Number.isInteger(decade)&&decade>=1870&&decade<=2190&&decade%10===0){where.push('year BETWEEN ? AND ?');args.push(decade,decade+9);}
   const genre=(u.searchParams.get('genre')||'').slice(0,60);
   if(u.searchParams.get('sort')==='weekly'){
     const feed=await readFeed(db,now,fields,listRow);
     const term=raw.toLowerCase();
     const rows=(kind==='movie'?feed.weeklyMovies:kind==='series'?feed.weeklySeries.filter(r=>!r.anime):kind==='anime'?feed.weeklyAnime:[...feed.weeklyMovies,...feed.weeklySeries].sort((a,b)=>a.weekRank-b.weekRank))
       .filter(r=>(!term||r.title.toLowerCase().includes(term))&&(!year||r.year===year)&&(!decade||r.year>=decade&&r.year<=decade+9)&&(!genre||r.meta?.genres?.includes(genre)));
     return json({items:rows.slice(page*24,page*24+24),more:rows.length>(page+1)*24},200,true);
   }
   // The unfiltered popular destination is editorial discovery, not a raw
   // upload or hit counter. Search and filtered catalogue browsing keep their
   // original behaviour. Match/art evidence is mandatory for this rail.
   if(sort==='hits'&&!q&&!genre&&!u.searchParams.get('year')&&!u.searchParams.get('decade')&&['movie','series','anime'].includes(kind)){
     const condition=kind==='anime'?'anime=1':"kind=?";
     const rows=(await db.prepare(`SELECT ${fields},hits FROM titles INDEXED BY pending_recent WHERE status='matched' AND count>0 AND tmdb_id>0 AND json_extract(meta,'$.poster') IS NOT NULL AND ${condition} AND ${discoverableSQL()} ORDER BY added DESC,id LIMIT 6000`).bind(...(kind==='anime'?[]:[kind])).all()).results;
     const feed=await readFeed(db,now,fields,listRow);
     const current=kind==='movie'?feed.popularMovies:feed.popularSeries;
     const ranked=await collapseDisplay(db,rankPopular(rows,current),fields+',hits'),start=page*24;
     const items=ranked.slice(start,start+25);
     // Popular discovery is verified-first. The ordinary catalogue route
     // still exposes clean unverified titles after the curated pool.
     if(u.searchParams.get('verified')!=='1'&&items.length<25){
       const fallback=(await db.prepare(`SELECT ${fields} FROM titles WHERE ${condition} AND ${discoverableSQL()} AND NOT (status='matched' AND count>0 AND COALESCE(tmdb_id,0)>0 AND json_extract(meta,'$.poster') IS NOT NULL) ORDER BY hits DESC,id LIMIT ? OFFSET ?`).bind(...(kind==='anime'?[]:[kind]),25-items.length,Math.max(0,start-ranked.length)).all()).results;
       items.push(...fallback);
     }
     return json({items:(await collapseDisplay(db,items,fields)).slice(0,24).map(listRow),more:items.length>24},200,true);
   }

   if(u.searchParams.get('verified')==='1'){const a=genre?'t.':'';where.push(`${a}status='matched' AND ${a}tmdb_id>0 AND json_extract(${a}meta,'$.poster') IS NOT NULL`);}
   if(q){where.push(`id IN (${reviewedSearchIdsSQL()})`,`NOT ${knownMisidentifiedSQL(genre?'t.':'')}`,`NOT ${reviewedNonfilmSQL(genre?'t.':'')}`);args.push(q);}else where.push(discoverableSQL(genre?'t.':''));
   const sql=genre?`SELECT ${fields.split(',').map(f=>'t.'+f).join(',')} FROM title_genres g JOIN titles t ON t.id=g.id WHERE g.genre=? ${where.length?'AND '+where.map(w=>w.replace(/^(id|kind|anime|year)/,'t.$1')).join(' AND '):''} ORDER BY ${q?searchOrder('t.')+',':''}g.${sort} DESC,g.id LIMIT 25 OFFSET ?`:`SELECT ${fields} FROM titles ${q?'INDEXED BY sqlite_autoindex_titles_1':''} ${where.length?'WHERE '+where.join(' AND '):''} ORDER BY ${q?searchOrder()+',':''}${sort} DESC,id LIMIT 25 OFFSET ?`;
   const rows=(await db.prepare(sql).bind(...(genre?[genre,...args]:args),...(q?[raw,raw]:[]),page*24).all()).results;return json({items:(await collapseDisplay(db,rows,fields)).slice(0,24).map(listRow),more:rows.length>24},200,true);
 }
 if(p==='/api/latest'&&req.method==='GET'){
   const rows=(await db.prepare(`SELECT ${fields.split(',').map(f=>'t.'+f).join(',')},l.season AS latest_season,l.episode AS latest_episode,l.stamp AS latest_stamp FROM series_latest l JOIN titles t ON t.id=l.id WHERE l.stamp>=? AND ${discoverableSQL('t.')} AND (json_extract(t.meta,'$.status') IS NULL OR json_extract(t.meta,'$.status') NOT IN ('Ended','Canceled')) ORDER BY l.stamp DESC,l.id LIMIT 24`).bind(now-30*86400).all()).results;
   return json({items:rows.map(r=>({...listRow(r),latest:{season:r.latest_season,episode:r.latest_episode,stamp:r.latest_stamp}}))},200,true);
 }
 if(p.startsWith('/api/files/')&&req.method==='GET'){
   const id=decodeURIComponent(p.slice(11));if(!MOVIE.test(id))return json({error:'Not found'},404);
   if(!env.MOVIES)return json({ready:false,files:[]});
   const parent=await db.prepare('SELECT id FROM titles WHERE id=?').bind(id).first();if(!parent)return json({error:'Not found'},404);
   const r=await env.MOVIES.prepare('SELECT files,truncated FROM movie_files WHERE id=?').bind(id).first();
   return json({ready:!!r,files:r?parse(r.files):[],truncated:!!r?.truncated},200,true);
 }
 if(p.startsWith('/api/title/')&&req.method==='GET'){
   const id=decodeURIComponent(p.slice(11));if(!ID.test(id))return json({error:'Not found'},404);
   const r=await db.prepare('SELECT '+fields+',details FROM titles WHERE id=? AND NOT '+knownMisidentifiedSQL()).bind(id).first();if(!r)return json({error:'Not found'},404);const out=publicRow(r);if(env.MOVIES&&out.meta?.extra){try{const e=await env.MOVIES.prepare('SELECT payload FROM title_extra WHERE id=? AND version=?').bind(id,out.meta.extra).first();if(e)Object.assign(out.meta,await unpackMetadata(e.payload));}catch{console.warn('Extended metadata unavailable');}}delete out.meta.extra;const alternates=await alternateVersions(db,r,fields);return json({...out,alternates,seasonLinks:env.SERIES_WEB_LINKS==='yes'},200,true);
 }
 if(p.startsWith('/api/sync/')||p.startsWith('/api/admin/')){
   const admin=p.startsWith('/api/admin/');if(!await auth(req,env,admin?'ADMIN_TOKEN':'SYNC_TOKEN'))return json({error:'Unauthorized'},401);
   if(p==='/api/sync/budget'&&req.method==='GET')return json(await budgetStatus(db));
   if(p==='/api/sync/releases'&&req.method==='POST'){const data=validateFeed(await body(req),now);if(!data)return json({error:'Invalid or stale release snapshot'},400);const result=await writeFeed(db,data);return result?json(result):json({error:'Daily sync budget reserved'},423);}
   if(p==='/api/sync/checkpoint'&&req.method==='GET'){
     const source=u.searchParams.get('source');if(!cursorOK(source,''))return json({error:'Invalid source'},400);
     return json(await db.prepare('SELECT cursor,cycles FROM sync_cursor WHERE source=?').bind(source).first()||{cursor:'',cycles:0});
   }
   // Read-only audit keyset; independent of the production sync/reconcile cursors.
   if(p==='/api/sync/quality-audit'&&req.method==='GET'){
     const source=u.searchParams.get('source'),after=u.searchParams.get('after')||'';
     if(!cursorOK(source,after))return json({error:'Invalid audit cursor'},400);
     const rows=(await db.prepare(`SELECT id FROM titles WHERE id>? AND id<? AND ${suspiciousTitleSQL()} ORDER BY id LIMIT 100`).bind(source+':'+after,source+':g').all()).results;
     return json({ids:rows.map(r=>r.id),after:rows.length===100?rows.at(-1).id.split(':')[1]:null});
   }
   if(p==='/api/sync/reconcile'&&req.method==='GET'){
     const source=u.searchParams.get('source');if(!cursorOK(source,''))return json({error:'Invalid source'},400);
     const old=await db.prepare('SELECT cursor FROM reconcile_cursor WHERE source=?').bind(source).first(),cursor=old?.cursor||'';
     const rows=(await db.prepare('SELECT id FROM titles WHERE id>? AND id<? ORDER BY id LIMIT 100').bind(source+':'+cursor,source+':g').all()).results;
     return json({cursor,ids:rows.map(r=>r.id)});
   }
   if(p==='/api/sync/reconcile'&&req.method==='POST'){
     const b=await body(req),source=b.source;
     if(!cursorOK(source,b.before)||!Array.isArray(b.ids)||!Array.isArray(b.missing)||b.ids.length>100||new Set(b.ids).size!==b.ids.length||new Set(b.missing).size!==b.missing.length||b.ids.some(id=>!ID.test(id)||!id.startsWith(source+':'))||b.missing.some(id=>!b.ids.includes(id)))return json({error:'Invalid reconciliation'},400);
     const old=await db.prepare('SELECT cursor FROM reconcile_cursor WHERE source=?').bind(source).first();if((old?.cursor||'')!==b.before)return json({error:'Checkpoint changed'},409);
     const expected=(await db.prepare('SELECT id FROM titles WHERE id>? AND id<? ORDER BY id LIMIT 100').bind(source+':'+b.before,source+':g').all()).results.map(r=>r.id);
     if(JSON.stringify(expected)!==JSON.stringify(b.ids))return json({error:'Candidates changed; retry'},409);
     const after=b.ids.length?b.ids.at(-1).split(':')[1]:'';
     // A large drop stops reconciliation; do not delete or advance. Investigate source configuration first.
     if(b.missing.length>Math.max(2,Math.floor(b.ids.length*.1)))return json({ok:false,blocked:true,missing:b.missing.length});
     const present=b.ids.filter(id=>!b.missing.includes(id));const confirmed=[];
     if(b.missing.length){const oldMissing=(await db.prepare(`SELECT id,first_seen FROM sync_missing WHERE id IN (${b.missing.map(()=>'?').join(',')})`).bind(...b.missing).all()).results;for(const r of oldMissing)if(r.first_seen<=now-86400)confirmed.push(r.id);}
     const reservation=await reserve(db,120*confirmed.length+present.length+b.missing.length+8);if(!reservation)return json({error:'Daily sync budget reserved'},423);
     const writes=[];
     const filmDeletes=confirmed.filter(id=>MOVIE.test(id));if(confirmed.length){if(!env.MOVIES)return json({error:'Movie database missing'},503);writes.push(...await env.MOVIES.batch([...filmDeletes.map(id=>env.MOVIES.prepare('DELETE FROM movie_files WHERE id=?').bind(id)),...confirmed.map(id=>env.MOVIES.prepare('DELETE FROM title_extra WHERE id=?').bind(id))]));}
     const statements=[];if(present.length)statements.push(db.prepare(`DELETE FROM sync_missing WHERE id IN (${present.map(()=>'?').join(',')})`).bind(...present));
     for(const id of b.missing)if(!confirmed.includes(id))statements.push(db.prepare('INSERT OR IGNORE INTO sync_missing(id,first_seen) VALUES(?,?)').bind(id,now));
     for(const id of confirmed)statements.push(db.prepare('DELETE FROM titles WHERE id=?').bind(id));
     statements.push(db.prepare('INSERT INTO reconcile_cursor(source,cursor) VALUES(?,?) ON CONFLICT(source) DO UPDATE SET cursor=excluded.cursor').bind(source,after));
     writes.push(...await db.batch(statements));await settle(db,reservation,writes);return json({ok:true,deleted:confirmed.length,cursor:after});
   }
   if(p==='/api/sync/v2'&&req.method==='POST'){
     const b=await body(req),source=b.source,titleOnly=b.titleOnly===true;
     if((b.titleOnly!==undefined&&typeof b.titleOnly!=='boolean')||(titleOnly&&source!=='movie')||!cursorOK(source,b.before)||!cursorOK(source,b.after)||!Array.isArray(b.rows)||b.rows.length>(titleOnly?40:20)||!Array.isArray(b.movies)||b.movies.length>20||(!b.recent&&b.after!==''&&b.after<=b.before))return json({error:'Invalid checkpoint batch'},400);
     const rows=b.rows.map(cleanRow),movies=b.movies.map(movieList);
     if(rows.some(r=>r.kind!==source)||new Set(rows.map(r=>r.id)).size!==rows.length||(source==='series'||titleOnly)&&movies.length||source==='movie'&&!titleOnly&&(movies.length!==rows.length||new Set(movies.map(r=>r.id)).size!==movies.length||movies.some(m=>!rows.some(r=>r.id===m.id))))return json({error:'Invalid source batch'},400);
     if(!b.recent&&rows.some(r=>r.id.split(':')[1]<=b.before||r.id.split(':')[1]>b.after))return json({error:'Invalid row range'},400);
     const old=await db.prepare('SELECT cursor FROM sync_cursor WHERE source=?').bind(source).first();
     if(!b.recent&&(old?.cursor||'')!==b.before)return json({error:'Checkpoint changed; restart sync'},409);
     if(source==='movie'&&!titleOnly&&!env.MOVIES)return json({error:'Movie database missing'},503);
     const changed=rows.length?(await db.prepare(`SELECT id,digest,title,year,count,hits,added,override,COALESCE(json_array_length(meta,'$.directors'),0) AS director_count FROM titles WHERE id IN (${rows.map(()=>'?').join(',')})`).bind(...rows.map(r=>r.id)).all()).results:[];
     const oldRows=new Map(changed.map(r=>[r.id,r]));const updates=rows.filter(r=>{const old=oldRows.get(r.id);return !old||(titleOnly?['title','year','count','hits','added'].some(k=>old[k]!==r[k]):old.digest!==r.digest);});
     const mOld=movies.length?(await env.MOVIES.prepare(`SELECT id,digest FROM movie_files WHERE id IN (${movies.map(()=>'?').join(',')})`).bind(...movies.map(r=>r.id)).all()).results:[];const mDig=new Map(mOld.map(r=>[r.id,r.digest]));const mUpdates=movies.filter(r=>mDig.get(r.id)!==r.digest);
     const ranked=updates.length?(await db.prepare(`SELECT id,COUNT(*) AS n FROM title_genres WHERE id IN (${updates.map(()=>'?').join(',')}) GROUP BY id`).bind(...updates.map(r=>r.id)).all()).results:[];
     if((updates.length&&await storageFull(db))||(mUpdates.length&&await storageFull(env.MOVIES)))return json({error:'Storage safety threshold reached; review D1 size'},507);
     const missing=rows.length?(await db.prepare(`SELECT id FROM sync_missing WHERE id IN (${rows.map(()=>'?').join(',')})`).bind(...rows.map(r=>r.id)).all()).results:[];
     if(b.recent&&!updates.length&&!mUpdates.length&&!missing.length)return json({ok:true,accepted:rows.length,changed:0,filesChanged:0,cursor:b.after,accounting:{measured:0,charged:0,reserved:0}});
     const reservation=await reserve(db,32*updates.length+updates.reduce((n,r)=>{const old=oldRows.get(r.id);return n+(old&&!old.override&&(old.title!==r.title||old.year!==r.year)?Math.min(MAX_DIRECTORS,old.director_count)*4:0)},0)+6*ranked.reduce((n,r)=>n+r.n,0)+4*mUpdates.length+4);if(!reservation)return json({error:'Daily sync budget reserved'},423);
     const writeResults=[];if(mUpdates.length)writeResults.push(...await env.MOVIES.batch(mUpdates.map(m=>env.MOVIES.prepare('INSERT INTO movie_files(id,digest,files,truncated) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET digest=excluded.digest,files=excluded.files,truncated=excluded.truncated WHERE digest<>excluded.digest').bind(m.id,m.digest,m.files,m.truncated))));
     const statements=updates.flatMap(r=>[db.prepare(titleOnly?upsert.replace('details=excluded.details','details=titles.details'):upsert).bind(r.id,r.kind,r.title,r.year,r.count,r.hits,r.added,titleOnly?'{}':r.details,r.digest,now),latestStatement(db,r)].filter(Boolean));
     if(missing.length)statements.push(db.prepare(`DELETE FROM sync_missing WHERE id IN (${missing.map(()=>'?').join(',')})`).bind(...missing.map(r=>r.id)));
     if(!b.recent)statements.push(db.prepare('INSERT INTO sync_cursor(source,cursor,cycles) VALUES(?,?,?) ON CONFLICT(source) DO UPDATE SET cursor=excluded.cursor,cycles=cycles+excluded.cycles').bind(source,b.after,b.after===''?1:0));
     if(statements.length)writeResults.push(...await db.batch(statements));const accounting=await settle(db,reservation,writeResults);
     return json({ok:true,accepted:rows.length,changed:updates.length,filesChanged:mUpdates.length,cursor:b.after,accounting:accounting||null});
   }
   if(p==='/api/sync/upsert'&&req.method==='POST'){
     if(env.MOVIES)return json({error:'Use v2 sync'},409);const b=await body(req);if(!Array.isArray(b.rows)||b.rows.length<1||b.rows.length>25)return json({error:'1–25 rows required'},400);
     const rows=b.rows.map(cleanRow);await db.batch(rows.map(r=>db.prepare(upsert).bind(r.id,r.kind,r.title,r.year,r.count,r.hits,r.added,r.details,r.digest,now)));return json({ok:true,accepted:rows.length});
   }
   if(p==='/api/sync/delete'&&req.method==='POST'){
     const b=await body(req);if(!Array.isArray(b.ids)||!b.ids.length||b.ids.length>25||!b.ids.every(x=>ID.test(x)))return json({error:'Invalid IDs'},400);if(env.MOVIES){if(!await reserve(db,120*b.ids.length+4))return json({error:'Daily sync budget reserved'},423);const deletes=b.ids.filter(id=>MOVIE.test(id));await env.MOVIES.batch([...deletes.map(id=>env.MOVIES.prepare('DELETE FROM movie_files WHERE id=?').bind(id)),...b.ids.map(id=>env.MOVIES.prepare('DELETE FROM title_extra WHERE id=?').bind(id))]);}await db.batch(b.ids.map(id=>db.prepare('DELETE FROM titles WHERE id=?').bind(id)));return json({ok:true});
   }
   if(p==='/api/sync/weekly-anime'&&req.method==='POST'&&!admin){
     const b=await body(req),ids=b.ids;
     if(!Array.isArray(ids)||ids.length>100||new Set(ids).size!==ids.length||ids.some(id=>!Number.isSafeInteger(id)||id<=0))return json({error:'Invalid anime identities'},400);
     if(!ids.length)return json({items:[]});
     // Only previously verified catalogue identities, no imports or name searches.
     const rows=(await db.prepare(`SELECT id,title,year,tmdb_id,count FROM titles INDEXED BY anime_recent WHERE status='matched' AND kind='series' AND anime=1 AND count>0 AND tmdb_id IN (${ids.map(()=>'?').join(',')}) AND ${discoverableSQL()} ORDER BY count DESC,id`).bind(...ids).all()).results;
     const seen=new Set();return json({items:rows.filter(r=>{if(seen.has(r.tmdb_id))return false;seen.add(r.tmdb_id);return true})});
   }
   if(p==='/api/sync/award-import-state'&&req.method==='POST'){
     const b=await body(req),entries=b.entries;
     if(!Array.isArray(entries)||!entries.length||entries.length>60||entries.some(e=>!e||!MOVIE.test(e.id)||!Number.isSafeInteger(e.tmdb)||e.tmdb<=0))return json({error:'Invalid award candidates'},400);
     const marks=entries.map(()=>'?').join(',');
     const found=await db.batch([db.prepare(`SELECT id FROM titles WHERE id IN (${marks})`).bind(...entries.map(e=>e.id)),db.prepare(`SELECT DISTINCT tmdb_id FROM titles WHERE kind='movie' AND tmdb_id IN (${marks})`).bind(...entries.map(e=>e.tmdb))]);
     return json({existingIds:found[0].results.map(r=>r.id),existingTmdb:found[1].results.map(r=>r.tmdb_id)});
   }
   if(p==='/api/sync/priority-candidates'&&req.method==='POST'){
     const b=await body(req),entries=b.entries;
     if(!Array.isArray(entries)||entries.length>25||entries.some(e=>!e||!['movie','series'].includes(e.kind)||typeof e.title!=='string'||!e.title.trim()||e.title.length>240||!Number.isInteger(e.year)||e.year<1870||e.year>2200||!Number.isSafeInteger(e.tmdb)||e.tmdb<=0))return json({error:'Invalid provider candidates'},400);
     if(!entries.length)return json({items:[]});
     const found=await db.batch(entries.map(e=>db.prepare(`SELECT id,kind,title,year,digest,checked,status,override,tmdb_id FROM titles INDEXED BY sqlite_autoindex_titles_1 WHERE kind=? AND year=? AND count>0 AND id IN (SELECT id FROM title_search WHERE title_search MATCH ? LIMIT 200) AND ${enrichableSQL()} LIMIT 30`).bind(e.kind,e.year,searchQuery(e.title))));
     const items=entries.flatMap((e,i)=>{
       const candidates=found[i]?.results||[];
       const r=candidates.length<30?matchingAward(e,candidates):null;
       // All competing local identities were included in the lookup.
       return r&&r.status==='pending'&&!r.override&&(r.tmdb_id===null||r.tmdb_id===e.tmdb)?[{...r,expectedTmdb:e.tmdb}]:[];
     });
     return json({items});
   }
   if((p==='/api/sync/pending'||p==='/api/admin/review')&&req.method==='GET'){
     const status=admin?'review':'pending';
     const ids=u.searchParams.getAll('id');
     if(ids.length&&(admin||ids.length>60||ids.some(id=>!ID.test(id))||new Set(ids).size!==ids.length))return json({error:'Invalid seed candidates'},400);
     const order=u.searchParams.get('order');
     const columns='id,kind,title,year,digest,checked';
     // Force the primary-key lookup: otherwise SQLite may scan the entire pending-status index for a 60-ID seed batch.
     // No schema changes; sqlite_autoindex_titles_1 is the existing TEXT PRIMARY KEY index.
     if(ids.length)return json({items:(await db.prepare(`SELECT ${columns} FROM titles INDEXED BY sqlite_autoindex_titles_1 WHERE status='pending' AND override=0 AND ${enrichableSQL()} AND id IN (${ids.map(()=>'?').join(',')}) ORDER BY hits DESC,id LIMIT 60`).bind(...ids).all()).results});
     if(!admin&&order==='release')return json(await releasePending(db,now,columns));
     if(!admin&&order==='verified-series')return json(await verifiedSeriesPending(db,columns));
     if(!admin&&order==='popular')return json({items:(await db.prepare(`SELECT ${columns} FROM titles INDEXED BY sqlite_autoindex_titles_1 WHERE status='pending' AND override=0 AND ${enrichableSQL()} AND id IN (SELECT id FROM titles INDEXED BY popular ORDER BY hits DESC,id LIMIT 2000) ORDER BY hits DESC,id LIMIT 25`).all()).results});
     return json({items:(await db.prepare(`SELECT ${columns} FROM titles WHERE status=? AND override=0 ${admin?'':'AND '+enrichableSQL()} ORDER BY ${admin?'checked,id':'added DESC,id'} LIMIT 25`).bind(status).all()).results});
   }
   if(p==='/api/sync/directors/pending'&&req.method==='GET'&&!admin){
     // Existing matched titles only, most prominent first. Empty verified arrays
     // are complete too; no repeat fetches for films without director credits.
     return json({items:(await db.prepare(`SELECT id,kind,title,year,digest,tmdb_id FROM titles INDEXED BY review WHERE status='matched' AND kind='movie' AND count>0 AND tmdb_id>0 AND json_type(meta,'$.directors') IS NULL AND ${enrichableSQL()} ORDER BY COALESCE(json_extract(meta,'$.votes'),0) DESC,checked,id LIMIT 20`).all()).results});
   }
   if(p==='/api/sync/directors'&&req.method==='POST'&&!admin){
     const b=await body(req),credits=directorCredits(b.directors),mid=number(b.tmdb_id);
     if(!MOVIE.test(b.id||'')||!mid||!/^[a-f0-9]{64}$/.test(b.digest||'')||!credits||b.directors.length>MAX_DIRECTORS||b.directors.length!==credits.length)return json({error:'Invalid director credits'},400);
     const guard="id=? AND kind='movie' AND status='matched' AND count>0 AND tmdb_id=? AND digest=? AND json_type(meta,'$.directors') IS NULL AND "+reviewedWriteGuardSQL(b.id)+" AND NOT "+knownMisidentifiedSQL()+" AND NOT "+reviewedNonfilmSQL('',true);
     const args=[b.id,mid,b.digest];
     if(!await db.prepare(`SELECT id FROM titles WHERE ${guard}`).bind(...args).first())return json({ok:true,changed:0});
     if(await storageFull(db))return json({error:'Storage safety threshold reached; review D1 size'},507);
     const reservation=env.MOVIES?await reserve(db,32):null;if(env.MOVIES&&!reservation)return json({error:'Daily sync budget reserved'},423);
     // Modify only the small card's credit field. Never rematch the film, alter
     // a lock, rewrite genre mappings or replace compressed metadata.
     const r=await db.prepare(`UPDATE titles SET meta=json_set(meta,'$.directors',json(?)) WHERE ${guard}`).bind(JSON.stringify(credits),...args).run();
     const accounting=reservation?await settle(db,reservation,[r]):null;
     return json({ok:true,changed:r.meta.changes,accounting:accounting||null});
   }
   if((p==='/api/sync/metadata'||p==='/api/admin/metadata')&&req.method==='POST'){
     const b=await body(req);if(!ID.test(b.id)||!['matched','review','pending'].includes(b.status)||(!admin&&!/^[a-f0-9]{64}$/.test(b.digest||'')))return json({error:'Invalid metadata'},400);
     const mid=number(b.tmdb_id);if(b.status==='matched'&&!mid)return json({error:'TMDB ID required'},400);
     const release=!admin&&b.releasePriority===true,verified=!admin&&b.verifiedSeriesPriority===true,priorityMatch=release||verified;
     if(release&&verified)return json({error:'Conflicting metadata priority'},400);
     if(verified){
       if(b.status!=='matched'||!SERIES.test(b.id))return json({error:'Verified series match required'},400);
       const queue=await verifiedSeriesPending(db,'id,kind,title,year,digest,checked');
       if(!queue.items.some(r=>r.id===b.id&&r.digest===b.digest&&r.reviewTmdb===mid))return json({ok:true,changed:0});
     }
     if(release){
       if(b.status!=='matched')return json({error:'Release enrichment requires a verified match'},400);
       const queue=await releasePending(db,now,'id,kind,title,year,digest,checked');
       if(!queue.items.some(r=>r.id===b.id&&r.digest===b.digest&&r.releaseTmdb===mid))return json({ok:true,changed:0});
     }
     const guard=admin?'id=?':'id=? AND override=0 AND digest=?'+(priorityMatch?" AND status IN ('pending','review') AND (tmdb_id IS NULL OR tmdb_id=?)":" AND status='pending'")+" AND "+reviewedWriteGuardSQL(b.id)+" AND NOT "+knownMisidentifiedSQL()+" AND NOT "+reviewedNonfilmSQL('',true);
     const statement=db.prepare(`UPDATE titles SET tmdb_id=?,meta=?,status=?,anime=?,override=?,checked=? WHERE ${guard}`);
     const full=b.status==='matched'?metadata(b.meta):{};const args=[mid||null,JSON.stringify(full),b.status,b.id.startsWith('series:')&&b.status==='matched'&&b.anime?1:0,admin&&b.status==='matched'?1:0,now,b.id];if(!admin)args.push(b.digest);if(priorityMatch)args.push(mid);
     if(!env.MOVIES){const result=await statement.bind(...args).run();return json({ok:true,changed:result.meta.changes});}
     // Check the identity and status before charging any budget. Retries,
     // stale digests and locked/already-matched rows must be free no-ops.
     const ga=admin?[b.id]:[b.id,b.digest,...(priorityMatch?[mid]:[])];
     const current=await db.prepare(`SELECT id FROM titles WHERE ${guard}`).bind(...ga).first();if(!current){return json({ok:true,changed:0});}
     if(await storageFull(db)||(b.status==='matched'&&await storageFull(env.MOVIES)))return json({error:'Storage safety threshold reached; review D1 size'},507);
     const reservation=await reserve(db,120+(b.id.startsWith('movie:')?4*MAX_DIRECTORS:0));if(!reservation)return json({error:'Daily sync budget reserved'},423);
     const extraResults=[];
     if(b.status==='matched'){
       const packed=await packMetadata(full);args[1]=JSON.stringify(packed.card);
       extraResults.push(await env.MOVIES.prepare('INSERT INTO title_extra(id,version,payload) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET version=excluded.version,payload=excluded.payload WHERE version<>excluded.version').bind(b.id,packed.version,packed.payload).run());
     }else{extraResults.push(await env.MOVIES.prepare('DELETE FROM title_extra WHERE id=?').bind(b.id).run());}
     const statements=[db.prepare(`DELETE FROM title_genres WHERE id IN (SELECT id FROM titles WHERE ${guard})`).bind(...ga),statement.bind(...args)];
     if(b.status==='matched')for(const genre of new Set(metadata(b.meta).genres))statements.push(db.prepare(`INSERT OR IGNORE INTO title_genres(genre,id,added,hits) SELECT ?,id,added,hits FROM titles WHERE ${admin?'id=?':'id=? AND override=0 AND digest=?'} AND status='matched'${priorityMatch?' AND tmdb_id=? AND checked=?':''}`).bind(genre,...(admin?[b.id]:[b.id,b.digest]),...(priorityMatch?[mid,now]:[])));
     const result=await db.batch(statements);const accounting=await settle(db,reservation,[...extraResults,...result]);return json({ok:true,changed:result[1].meta.changes,accounting:accounting||null});
   }
 }
 return json({error:'Not found'},404);
}
export default {async fetch(req,env,ctx){const p=new URL(req.url).pathname;if(!p.startsWith('/api/'))return env.ASSETS.fetch(req);try{const canCache=ctx&&globalThis.caches?.default&&req.method==='GET'&&!req.headers.has('Authorization')&&(p==='/api/titles'||p==='/api/suggest'||p==='/api/awards'||p==='/api/collections'||p==='/api/editorial'||p==='/api/releases'||p==='/api/latest'||p.startsWith('/api/title/')||p.startsWith('/api/director/')||p.startsWith('/api/files/'));if(canCache){const cache=globalThis.caches.default,hit=await cache.match(req);if(hit)return hit;const response=await route(req,env);if(response.ok&&response.headers.get('cache-control')?.startsWith('public'))ctx.waitUntil(cache.put(req,response.clone()).catch(()=>{}));return response;}return await route(req,env);}catch(e){console.error('API error',e.name);return json({error:e instanceof SyntaxError||e.message==='Invalid catalogue row'||e.message==='Payload too large'?'Invalid request':'Service temporarily unavailable'},e instanceof SyntaxError||e.message==='Invalid catalogue row'||e.message==='Payload too large'?400:503);}}};


