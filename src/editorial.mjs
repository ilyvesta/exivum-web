import {cinemaCollections} from './cinema.mjs';
import {collections} from './awards.mjs';

export const editorialGroups=[
 {id:'awards',offset:0,entries:['best-picture','cannes','venice','berlin','sight-and-sound']},
 {id:'national',offset:1,entries:['essential-hong-kong-cinema','essential-iranian-cinema','essential-korean-cinema','essential-japanese-cinema','essential-taiwanese-cinema']},
 {id:'movement',offset:2,entries:['french-new-wave','italian-neorealism','new-hollywood','japanese-new-wave','german-expressionism','hong-kong-new-wave','iranian-new-wave']},
 {id:'theme',offset:3,entries:['romantic-dramas','cinema-of-longing','psychological-thrillers','coming-of-age','women-directors']},
];
export function editorialRotation(now){
 const day=Math.floor((now+3600)/86400); // Africa/Lagos (UTC+1, no DST)
 return editorialGroups.map(g=>{
  const id=g.entries[((day+g.offset)%g.entries.length+g.entries.length)%g.entries.length];
  const award=Object.hasOwn(collections,id),collection=award?collections[id]:cinemaCollections[id];
  return {slot:g.id,id,award,collection,day};
 });
}
// Cover picks first, then spread remaining candidates throughout the entire list.
export function editorialCandidates({collection,day},max=24){
 const {entries,cover=[]}=collection,chosen=new Set(cover);
 const offset=((day%entries.length)+entries.length)%entries.length;
 const stride=Math.max(1,Math.floor(entries.length/max));
 for(let i=0;i<entries.length&&chosen.size<max;i++)chosen.add((offset+i*stride)%entries.length);
 for(let i=0;i<entries.length&&chosen.size<max;i++)chosen.add((offset+i)%entries.length);
 return [...chosen].map(i=>entries[i]).filter(Boolean);
}
