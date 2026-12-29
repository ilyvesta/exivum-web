import {seedVotes} from './provider-ranks.mjs';
export function alternate(a,b,pattern) {
  const lists=[a,b],positions=[0,0],seen=new Set(),out=[];
  const take=side=>{
    while(positions[side]<lists[side].length){
      const row=lists[side][positions[side]++];
      if(!seen.has(row.id)){seen.add(row.id);out.push(row);return true}
    }
    return false;
  };
  for(let i=0;positions[0]<a.length||positions[1]<b.length;i++){
    const side=pattern[i%pattern.length];
    if(!take(side))take(1-side);
  }
  return out;
}
export function providerVotes(row){
  let meta={};try{meta=typeof row.meta==='string'?JSON.parse(row.meta):row.meta||{}}catch{}
  const v=Number(meta.votes);
  return Number.isFinite(v)&&v>0?v:seedVotes[row.kind]?.[row.tmdb_id]||0;
}
export function rankPopular(rows, current=[]){
  const by=new Map(rows.map(r=>[r.id,r]));
  const historical=rows.filter(r=>providerVotes(r)>0).sort((a,b)=>providerVotes(b)-providerVotes(a)||a.id.localeCompare(b.id));
  const timely=current.map(r=>by.get(r.id)).filter(Boolean);
  const provider=alternate(historical,timely,[0,0,1]);
  const local=rows.filter(r=>r.hits>0).sort((a,b)=>b.hits-a.hits||providerVotes(b)-providerVotes(a)||a.id.localeCompare(b.id));
  // 7 of every 10 discovery positions are reserved for provider rankings,
  // 3 for real local demand. Duplicates don't occupy two positions.
  const ranked=alternate(provider,local,[0,0,1,0,0,1,0,0,1,0]);
  const seen=new Set(ranked.map(r=>r.id));
  return ranked.concat(rows.filter(r=>!seen.has(r.id)));
}
