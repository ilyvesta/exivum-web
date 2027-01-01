import {MOVIE,SERIES,reserve,settle} from './v2.mjs';
import {discoverableSQL,enrichableSQL} from './catalogue-quality.mjs';
import {collapseDisplay} from './duplicate-display.mjs';
export const MAX_AGE=86400;
const maxEntries=80;
const day=n=>new Date((n+3600)*1000).toISOString().slice(0,10);
const validDay=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
export function validateFeed(body,now){
 const {source,fetched,entries}=body||{},pattern=source==='movie'?MOVIE:source==='series'?SERIES:null;
 if(!pattern||!Number.isSafeInteger(fetched)||fetched>now||now-fetched>MAX_AGE||!Array.isArray(entries)||entries.length>maxEntries||new Set(entries.map(e=>e?.id)).size!==entries.length)return null;
 const out=[];
 for(const e of entries){
  if(!e||!pattern.test(e.id)||typeof e.title!=='string'||!e.title.trim()||e.title.length>240||!(e.year===null||Number.isInteger(e.year)&&e.year>=1870&&e.year<=2200)||!Number.isSafeInteger(e.tmdb)||e.tmdb<=0||typeof e.popularity!=='number'||!Number.isFinite(e.popularity)||e.popularity<0||e.popularity>1e9||typeof e.trending!=='boolean')return null;
  const r={id:e.id,title:e.title,year:e.year,tmdb:e.tmdb,popularity:e.popularity,trending:e.trending};
  if(e.weekRank!=null){if(!Number.isSafeInteger(e.weekRank)||e.weekRank<1||e.weekRank>20)return null;r.weekRank=e.weekRank;}
  if(e.animeRank!=null){if(source!=='series'||!Number.isSafeInteger(e.animeRank)||e.animeRank<1||e.animeRank>400)return null;r.animeRank=e.animeRank;}
  if(e.released!==null){
   if(!validDay(e.released)||e.released>day(now)||e.released<day(now-(source==='movie'?14:7)*86400))return null;
   r.released=e.released;
   if(source==='series'){
    if(!Number.isSafeInteger(e.season)||e.season<1||e.season>9999||!Number.isSafeInteger(e.episode)||e.episode<1||e.episode>99999)return null;
    r.season=e.season;r.episode=e.episode;
   }
  }
  out.push(r);
 }
 return {source,fetched,entries:out};
}
export async function writeFeed(db,data){
 const old=await db.prepare('SELECT fetched,payload FROM release_snapshots WHERE source=?').bind(data.source).first();
 const payload=JSON.stringify(data.entries);
 if(old&&(+old.fetched>data.fetched||(+old.fetched===data.fetched&&old.payload===payload)))return {ok:true,changed:0,entries:data.entries.length};
 const reservation=await reserve(db,8,{priority:true});if(!reservation)return null;
 const r=await db.prepare('INSERT INTO release_snapshots(source,fetched,payload) VALUES(?,?,?) ON CONFLICT(source) DO UPDATE SET fetched=excluded.fetched,payload=excluded.payload WHERE excluded.fetched>=release_snapshots.fetched AND (excluded.fetched<>release_snapshots.fetched OR excluded.payload<>release_snapshots.payload)').bind(data.source,data.fetched,payload).run();
 await settle(db,reservation,[r]);return {ok:true,changed:r.meta.changes||0,entries:data.entries.length};
}
export async function readFeed(db,now,fields,listRow){
 const snapshots=(await db.prepare('SELECT source,fetched,payload FROM release_snapshots WHERE fetched>=? AND fetched<=?').bind(now-MAX_AGE,now).all()).results;
 const result={movies:[],episodes:[],popularMovies:[],popularSeries:[],weeklyMovies:[],weeklySeries:[],weeklyAnime:[],fetched:{}};
 for(const s of snapshots){
  const entries=JSON.parse(s.payload).slice(0,maxEntries);
  result.fetched[s.source]=s.fetched;
  if(!entries.length)continue;
  const rows=(await db.prepare(`SELECT ${fields} FROM titles WHERE count>0 AND id IN (${entries.map(()=>'?').join(',')}) AND ${discoverableSQL()}`).bind(...entries.map(e=>e.id)).all()).results;
  const by=new Map(rows.map(r=>[r.id,r]));
  // Reject changed or conflicting identities. A pending TMDB match can still
  // participate if its exact local title/year agrees with the bot snapshot.
  const verified=entries.flatMap(e=>{const r=by.get(e.id);return r&&r.title===e.title&&r.year===e.year&&(r.tmdb_id===null||r.tmdb_id===e.tmdb)?[{e,r}]:[]});
  const popular=(await collapseDisplay(db,verified.slice().sort((a,b)=>Number(b.e.trending)-Number(a.e.trending)||b.e.popularity-a.e.popularity||a.e.id.localeCompare(b.e.id)).map(({r})=>r),fields)).slice(0,24).map(listRow);
  const recent=verified.filter(({e})=>e.released&&e.released<=day(now)&&e.released>=day(now-(s.source==='movie'?14:7)*86400)).sort((a,b)=>b.e.released.localeCompare(a.e.released)||(s.source==='series'?Number(b.e.trending)-Number(a.e.trending):0)||b.e.popularity-a.e.popularity||a.e.id.localeCompare(b.e.id)).slice(0,24).map(({e,r})=>({...listRow(r),releaseDate:e.released,...(s.source==='series'?{latest:{season:e.season,episode:e.episode,date:e.released}}:{})}));
  // A daily trending flag or a historical vote count is never a weekly rank.
  const weekly=verified.filter(({e,r})=>Number.isSafeInteger(e.weekRank)&&e.weekRank>=1&&e.weekRank<=20&&r.status==='matched'&&r.tmdb_id===e.tmdb&&listRow(r).meta?.poster)
    .sort((a,b)=>a.e.weekRank-b.e.weekRank||b.r.count-a.r.count||a.e.id.localeCompare(b.e.id));
  const seen=new Set(),weeklyRows=(await collapseDisplay(db,weekly.filter(({e,r})=>{const key=r.kind+":"+e.tmdb;if(seen.has(key))return false;seen.add(key);return true}).map(({e,r})=>({...r,weekRank:e.weekRank})),fields)).map(r=>({...listRow(r),weekRank:r.weekRank}));
  if(s.source==='movie'){result.movies=recent;result.popularMovies=popular;result.weeklyMovies=weeklyRows}
  else{result.episodes=recent;result.popularSeries=popular;result.weeklySeries=weeklyRows;
    const anime=verified.filter(({e,r})=>r.anime&&r.status==='matched'&&r.tmdb_id===e.tmdb&&listRow(r).meta?.poster&&(Number.isSafeInteger(e.animeRank)||Number.isSafeInteger(e.weekRank)))
      .sort((a,b)=>(a.e.animeRank??a.e.weekRank)-(b.e.animeRank??b.e.weekRank)||b.r.count-a.r.count);
    const seenAnime=new Set();result.weeklyAnime=(await collapseDisplay(db,anime.filter(({e})=>{if(seenAnime.has(e.tmdb))return false;seenAnime.add(e.tmdb);return true}).map(({e,r})=>({...r,weekRank:e.animeRank??e.weekRank})),fields)).slice(0,24).map(r=>({...listRow(r),weekRank:r.weekRank}));
  }
 }
 return result;
}

// Only fresh, unique briefing bindings for unchanged pending or reviewed identities.
// A previously unresolved match may be retried only with this stronger evidence.
// The authenticated queue is bounded to two snapshots and their exact IDs.
export async function releasePending(db,now,columns){
 const snapshots=(await db.prepare('SELECT source,fetched,payload FROM release_snapshots WHERE fetched>=? AND fetched<=?').bind(now-MAX_AGE,now).all()).results;
 const queues=[];
 for(const s of snapshots){
  // The stored compact snapshot omits released on popularity-only entries.
  // As the local date rolls forward, an expired release remains a popularity
  // candidate; it must not invalidate the whole otherwise-fresh snapshot.
  const cutoff=day(now-(s.source==='movie'?14:7)*86400);
  const entriesWithDates=JSON.parse(s.payload).map(e=>({...e,released:e.released==null||validDay(e.released)&&e.released<cutoff?null:e.released}));
  const feed=validateFeed({source:s.source,fetched:s.fetched,entries:entriesWithDates},now);
  if(!feed?.entries.length)continue;
  const entries=feed.entries, mids=new Map();
  for(const e of entries)mids.set(e.tmdb,(mids.get(e.tmdb)||0)+1);
  const rows=(await db.prepare(`SELECT ${columns},tmdb_id FROM titles INDEXED BY sqlite_autoindex_titles_1 WHERE count>0 AND status IN ('pending','review') AND override=0 AND kind=? AND id IN (${entries.map(()=>'?').join(',')}) AND ${enrichableSQL()}`).bind(s.source,...entries.map(e=>e.id)).all()).results;
  const by=new Map(rows.map(r=>[r.id,r]));
  const queue=entries.flatMap(e=>{
   const r=by.get(e.id);
   return r&&mids.get(e.tmdb)===1&&r.title===e.title&&r.year===e.year&&(r.tmdb_id===null||r.tmdb_id===e.tmdb)?[{e,r}]:[];
  }).sort((a,b)=>Number(!!b.e.released)-Number(!!a.e.released)||(b.e.released||'').localeCompare(a.e.released||'')||Number(b.e.trending)-Number(a.e.trending)||b.e.popularity-a.e.popularity||a.e.id.localeCompare(b.e.id));
  queues.push(queue);
 }
 const items=[];
 // Round-robin so current films don't starve current series or vice versa.
 for(let i=0;items.length<25&&queues.some(q=>i<q.length);i++){
  for(const q of queues){
   if(i>=q.length||items.length>=25)continue;
   const {r,e}=q[i];const {tmdb_id,...row}=r;
   items.push({...row,releaseTmdb:e.tmdb});
  }
 }
 return {priority:'release',items};
}
