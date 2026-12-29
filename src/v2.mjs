export const MOVIE=/^movie:[a-f0-9]{10}$/;
export const SERIES=/^series:[a-f0-9]{12}$/;
export const QUALITY=/^(?:\d{2,4}p|4[kK]|unknown)$/;
const UID=/^[A-Za-z0-9_-]{1,62}$/;
const int=(x,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(x)&&x>=0&&x<=max?x:0;
const str=(x,max)=>typeof x==='string'?x.slice(0,max):'';
const strs=(x,max,n)=>Array.isArray(x)?x.slice(0,n).map(y=>str(y,max)).filter(Boolean):[];
export function seriesDetails(d){
 const seasons=(Array.isArray(d.seasons)?d.seasons:[]).slice(0,200).map(s=>{
  const total=int(s.total,100000);return {season:int(s.season,9999),total,qualities:(Array.isArray(s.qualities)?s.qualities:[]).slice(0,32).filter(q=>q&&QUALITY.test(q.q)).map(q=>({q:q.q,count:Math.min(total,int(q.count,100000))})),pack:int(s.pack,100000),special:int(s.special,100000)};
 });
 const l=d.latest;const latest=l&&Number.isSafeInteger(l.episode)&&l.episode>=0&&l.episode<=99999?{season:int(l.season,9999),episode:l.episode,stamp:int(l.stamp,4102444800),qualities:strs(l.qualities,12,32).filter(q=>QUALITY.test(q)),date:/^\d{4}-\d{2}-\d{2}$/.test(l.date||'')?l.date:''}:null;
 return {v:2,seasons,latest,truncated:!!d.truncated};
}
// Compact wire format: uid, name, bytes, resolution, codec, source, release group, extension, languages, tags.
export function movieList(r){
 if(!MOVIE.test(r?.id)||!Array.isArray(r.files)||r.files.length>1000||!/^[a-f0-9]{64}$/.test(r.digest||''))throw Error('Invalid catalogue row');
 const seen=new Set(),files=[];
 for(const a of r.files){if(!Array.isArray(a)||!UID.test(a[0]||'')||seen.has(a[0]))throw Error('Invalid catalogue row');seen.add(a[0]);files.push([a[0],str(a[1],500),int(a[2]),QUALITY.test(a[3]||'')?a[3]:'unknown',str(a[4],30),str(a[5],30),str(a[6],60),str(a[7],12),strs(a[8],20,12),strs(a[9],30,16)]);}
 return {id:r.id,digest:r.digest,files:JSON.stringify(files),truncated:r.truncated?1:0};
}
export function cursorOK(source,cursor){return ['movie','series'].includes(source)&&typeof cursor==='string'&&(cursor===''||new RegExp(source==='movie'?'^[a-f0-9]{10}$':'^[a-f0-9]{12}$').test(cursor));}
// Shared conservative UTC-day budget. Unlock six equal windows over the day,
// retaining headroom for the scheduled release briefings.
export const DAILY_WRITE_BUDGET = 95000;
export function writeCeiling(now = new Date(), priority = false) {
 const unlocked = Math.floor((Math.floor(now.getUTCHours() / 4) + 1) * DAILY_WRITE_BUDGET / 6);
 return priority ? DAILY_WRITE_BUDGET : unlocked - 1000;
}
// Read-only diagnostic; the reservation below remains the sole authority.
export async function budgetStatus(db, now = new Date()) {
 const day=now.toISOString().slice(0,10);
 const row=await db.prepare('SELECT units FROM sync_budget WHERE day=?').bind(day).first();
 const used=row?.units??0, bulkCeiling=writeCeiling(now), dailyCeiling=DAILY_WRITE_BUDGET;
 return {day,used,bulkCeiling,dailyCeiling,bulkRemaining:Math.max(0,bulkCeiling-used),priorityRemaining:Math.max(0,dailyCeiling-used)};
}
export async function reserve(db, units, {priority = false, now = new Date()} = {}) {
 const ceiling = writeCeiling(now, priority);
 if (!Number.isSafeInteger(units) || units <= 0 || units > ceiling) return null;
 const day = now.toISOString().slice(0,10);
 const result = await db.prepare('INSERT INTO sync_budget(day,units) VALUES(?,?) ON CONFLICT(day) DO UPDATE SET units=units+excluded.units WHERE units+excluded.units<=? RETURNING units').bind(day,units,ceiling).first();
 return result ? {day,units} : null;
}
export function latestStatement(db,row){const d=JSON.parse(row.details);const l=d.latest;if(row.kind!=='series'||d.v!==2)return null;
 return l?.stamp?db.prepare('INSERT INTO series_latest(id,stamp,season,episode) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET stamp=excluded.stamp,season=excluded.season,episode=excluded.episode WHERE stamp<>excluded.stamp OR season<>excluded.season OR episode<>excluded.episode').bind(row.id,l.stamp,l.season,l.episode):db.prepare('DELETE FROM series_latest WHERE id=?').bind(row.id);
}

// The reservation is pessimistic. Refund only when Cloudflare returns complete measured write counters.
// On errors/missing counters, keep the entire reservation. Include a 30% margin and bookkeeping.
export async function settle(db, reservation, results){
 if(!reservation||!results.length||results.some(r=>!Number.isSafeInteger(r?.meta?.rows_written)||r.meta.rows_written<0))return;
 const measured=results.reduce((n,r)=>n+r.meta.rows_written,0),used=Math.ceil(measured*1.3)+6;
 if(used!==reservation.units)await db.prepare('UPDATE sync_budget SET units=MAX(0,units+?) WHERE day=?').bind(used-reservation.units,reservation.day).run();
 return {measured,charged:used,reserved:reservation.units};
}
export async function packMetadata(full){
 const extra=JSON.stringify({overview:full.overview,cast:full.cast,director:full.director});
 const bytes=new TextEncoder().encode(extra),hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
 const version=Array.from(hash,x=>x.toString(16).padStart(2,'0')).join('').slice(0,32);
 const payload=new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
 const {cast,director,overview,...rest}=full;return {card:{...rest,overview:overview.slice(0,140),extra:version},version,payload};
}
export async function unpackMetadata(payload){
 const bytes=payload instanceof Uint8Array?payload:new Uint8Array(payload);
 const out=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();return JSON.parse(out);
}

