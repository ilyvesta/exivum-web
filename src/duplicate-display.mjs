// Read-only aliases observed as exact normalized title/year-compatible matches
// with identical provider IDs. Never delete, redirect, or merge source files.
// Recheck the live rows: a repaired/renamed/withdrawn identity is not hidden.
import {awardKey} from './awards.mjs';
import reviewed from './catalogue-suppression.json' with {type:'json'};
const reviewedMovies=new Map(reviewed.map(r=>['movie:'+r.source,r]));
const pairs=[
 ['movie:2ae5ef6aa7','movie:548b9b5f01',13],
 ['movie:27ede7aca2','movie:2ecc0681d9',510],
 ['movie:25d48dd5ed','movie:d9b4ad1c32',36668],
 ['movie:3480140483','movie:e1a035fbb1',127585],
 ['movie:4279bc4388','movie:87305ca0e8',1384528],
 ['series:7633bad06521','series:c7493f868a6b',93405],
 ['series:df1f4aab30c3','series:d452aeb4f534',97951],
 ['series:5e8f45bd5b0a','series:0f0e863fed69',133174]
];
export function equivalent(a,b,mid){
 if(a?.kind==='movie'){
   const rule=reviewedMovies.get(b?.id);
   // A recovered source may have gained different releases. Never let the
   // older provider-pair display layer bypass the newer recovery ceiling.
   if(!rule||a.id!=='movie:'+rule.target||a.title!==rule.target_title||a.year!==rule.target_year||
      b.title!==rule.title||b.year!==rule.year||a.count<10||b.count>rule.max_source_files)return false;
 }
 return a&&b&&!a.override&&!b.override&&a.id!==b.id&&a.kind===b.kind&&a.count>0&&b.count>0&&a.status==='matched'&&b.status==='matched'&&
   a.tmdb_id===mid&&b.tmdb_id===mid&&awardKey(a.title)===awardKey(b.title)&&
   (a.year===b.year||a.kind==='series'&&(a.year==null||b.year==null));
}
export async function verifiedPairs(db,rows,fields){
 const ids=new Set(rows.map(r=>r.id)), relevant=pairs.filter(([a,b])=>ids.has(a)||ids.has(b));
 if(!relevant.length)return [];
 const keys=[...new Set(relevant.flatMap(([a,b])=>[a,b]))];
 const live=(await db.prepare(`SELECT ${fields},override FROM titles WHERE id IN (${keys.map(()=>'?').join(',')})`).bind(...keys).all()).results;
 const by=new Map(live.map(r=>[r.id,r]));
 return relevant.flatMap(([a,b,mid])=>equivalent(by.get(a),by.get(b),mid)?[[by.get(a),by.get(b)]]:[]);
}
export async function collapseDisplay(db,rows,fields){
 const groups=await verifiedPairs(db,rows,fields),mapped=new Map();
 for(const [a,b] of groups){const canonical={...a,year:a.year??b.year};mapped.set(a.id,canonical);mapped.set(b.id,canonical);}
 const seen=new Set();
 return rows.flatMap(r=>{const primary=mapped.get(r.id);const result=primary?{...r,...primary,...(r.weekRank?{weekRank:r.weekRank}:{}),...(r.releaseDate?{releaseDate:r.releaseDate}:{}),...(r.latest?{latest:r.latest}:{})}:r;
 if(seen.has(result.id))return [];seen.add(result.id);return [result];});
}
export async function alternateVersions(db,row,fields){
 const groups=await verifiedPairs(db,[row],fields);
 return groups.flatMap(g=>g.filter(r=>r.id!==row.id).map(r=>({id:r.id,kind:r.kind,title:r.title,year:r.year})));
}
