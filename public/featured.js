// The hero is a discovery surface, not another release list. Use only distinct
// verified catalogue titles with landscape art, in audience/editorial order.
export const MAX_FEATURED=9;
export function featuredSelection({weeklyMovies=[],releases=[],weeklySeries=[],weeklyAnime=[],popularMovies=[],popularSeries=[],anime=[],editorial=[]}){
 const result=[],seen=new Set();
 const key=r=>r.tmdb_id?r.kind+':'+r.tmdb_id:r.id;
 const valid=r=>r?.status==='matched'&&r.count>0&&typeof r.meta?.backdrop==='string'&&/^\/[a-zA-Z0-9_.-]+\.(jpg|jpeg|png|webp)$/i.test(r.meta.backdrop);
 const take=rows=>{
   const r=rows.find(r=>valid(r)&&!seen.has(key(r)));
   if(r&&result.length<MAX_FEATURED){seen.add(key(r));result.push(r);}
 };
 take([...weeklyMovies,...popularMovies]);
 take(releases);
 take([...weeklySeries,...popularSeries.filter(r=>!r.anime)]);
 take([...weeklyAnime,...anime]);
 for(const collection of editorial)if(collection?.catalogueAvailable)take(collection.items||[]);
 const fallbacks=[...weeklyMovies,...releases,...weeklySeries,...weeklyAnime,...popularMovies,...popularSeries,...anime];
 while(result.length<MAX_FEATURED){const n=result.length;take(fallbacks);if(result.length===n)break;}
 return result;
}
