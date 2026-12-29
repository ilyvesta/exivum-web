// Person identifiers come from a title's verified TMDB movie crew, never names.
export const MAX_DIRECTORS=8;
export function directorCredits(value){
 if(!Array.isArray(value))return undefined;
 const out=[],seen=new Set();
 for(const item of value.slice(0,MAX_DIRECTORS)){
   const id=item?.id,name=typeof item?.name==='string'?item.name.trim().slice(0,120):'';
   if(!Number.isSafeInteger(id)||id<1||id>2147483647||!name||seen.has(id))continue;
   seen.add(id);out.push({id,name});
 }
 return out;
}
