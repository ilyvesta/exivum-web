// Read-only proof 2026-12-26: exact catalogue IDs, title/year and provider ID.
// Episode-title proof and pinned registry bindings were cross-checked against
// both source clusters/registry and existing website TMDB assignments.
// No title rewrite, merge, or implicit alias. Bounded, immutable candidates.
import {discoverableSQL} from './catalogue-quality.mjs';
export const verifiedSeries = Object.freeze([
  {
    "id": "series:a9466e5984c6",
    "title": "Family Guy",
    "year": null,
    "tmdb": 1434,
    "premiere_year": 1999,
    "episode_matches": 17,
    "method": "episode_titles"
  },
  {
    "id": "series:bac004a7e815",
    "title": "Greys Anatomy",
    "year": null,
    "tmdb": 1416,
    "premiere_year": 2005,
    "episode_matches": 20,
    "method": "episode_titles"
  },
  {
    "id": "series:82553d1179a1",
    "title": "Smallville",
    "year": null,
    "tmdb": 4604,
    "premiere_year": 2001,
    "episode_matches": 12,
    "method": "episode_titles"
  },
  {
    "id": "series:cd66d1b751fe",
    "title": "Prison Break",
    "year": null,
    "tmdb": 2288,
    "premiere_year": 2005,
    "episode_matches": 17,
    "method": "episode_titles"
  },
  {
    "id": "series:58054c1895c0",
    "title": "Attack on Titan",
    "year": null,
    "tmdb": 1429,
    "premiere_year": 2013,
    "episode_matches": 6,
    "method": "episode_titles"
  },
  {
    "id": "series:bdd50b0a4d57",
    "title": "The Sopranos",
    "year": null,
    "tmdb": 1398,
    "premiere_year": 1999,
    "episode_matches": 21,
    "method": "episode_titles"
  },
  {
    "id": "series:93a8179ed5f9",
    "title": "Demon Slayer Kimetsu no Yaiba",
    "year": null,
    "tmdb": 85937,
    "premiere_year": 2019,
    "episode_matches": 8,
    "method": "episode_titles"
  },
  {
    "id": "series:b1c1aa127da9",
    "title": "Boy Meets World",
    "year": null,
    "tmdb": 1777,
    "premiere_year": 1993,
    "episode_matches": 23,
    "method": "episode_titles"
  },
  {
    "id": "series:7073d0fab1ea",
    "title": "Merlin",
    "year": null,
    "tmdb": 7225,
    "premiere_year": 2008,
    "episode_matches": 21,
    "method": "episode_titles"
  },
  {
    "id": "series:048c610c5f10",
    "title": "Abbott Elementary",
    "year": null,
    "tmdb": 125935,
    "premiere_year": 2021,
    "episode_matches": 11,
    "method": "episode_titles"
  },
  {
    "id": "series:e443f0ebe5d4",
    "title": "Miraculous Tales of Ladybug and Cat Noir",
    "year": null,
    "tmdb": 65334,
    "premiere_year": 2015,
    "method": "pinned_registry"
  },
  {
    "id": "series:ea37465fb521",
    "title": "Homeland",
    "year": null,
    "tmdb": 1407,
    "premiere_year": 2011,
    "episode_matches": 21,
    "method": "episode_titles"
  },
  {
    "id": "series:c46ea1b58967",
    "title": "Jujutsu Kaisen",
    "year": null,
    "tmdb": 95479,
    "premiere_year": 2020,
    "episode_matches": 12,
    "method": "episode_titles"
  },
  {
    "id": "series:ba91a0192087",
    "title": "American Dad",
    "year": null,
    "tmdb": 1433,
    "premiere_year": 2005,
    "episode_matches": 18,
    "method": "episode_titles"
  },
  {
    "id": "series:3d9209c4598b",
    "title": "Friends",
    "year": null,
    "tmdb": 1668,
    "premiere_year": 1994,
    "episode_matches": 22,
    "method": "episode_titles"
  },
  {
    "id": "series:ec26cdce3f6a",
    "title": "Boardwalk Empire",
    "year": null,
    "tmdb": 1621,
    "premiere_year": 2010,
    "episode_matches": 22,
    "method": "episode_titles"
  },
  {
    "id": "series:ed3eb25d5754",
    "title": "Beauty in Black",
    "year": null,
    "tmdb": 246246,
    "premiere_year": 2024,
    "method": "pinned_registry"
  },
  {
    "id": "series:e654745f446f",
    "title": "Fire Force",
    "year": null,
    "tmdb": 88046,
    "premiere_year": 2019,
    "method": "pinned_registry"
  },
  {
    "id": "series:8b7dc142ed91",
    "title": "The Good Wife",
    "year": null,
    "tmdb": 1435,
    "premiere_year": 2009,
    "episode_matches": 17,
    "method": "episode_titles"
  },
  {
    "id": "series:e56b751c077c",
    "title": "Love Death and Robots",
    "year": null,
    "tmdb": 86831,
    "premiere_year": 2019,
    "method": "pinned_registry"
  },
  {
    "id": "series:90d512c23e9d",
    "title": "East of Eden",
    "year": null,
    "tmdb": 258165,
    "premiere_year": 2026,
    "episode_matches": 5,
    "method": "episode_titles"
  },
  {
    "id": "series:e67aa97bef58",
    "title": "True Detective",
    "year": 2014,
    "tmdb": 46648,
    "premiere_year": 2014,
    "method": "pinned_registry"
  },
  {
    "id": "series:e56a05d04de2",
    "title": "Billions",
    "year": null,
    "tmdb": 62852,
    "premiere_year": 2016,
    "method": "pinned_registry"
  },
  {
    "id": "series:e1d11ab5eb56",
    "title": "Lanterns",
    "year": null,
    "tmdb": 95350,
    "premiere_year": 2026,
    "episode_matches": 5,
    "method": "episode_titles"
  }
]);
export async function verifiedSeriesPending(db,columns){
 const proofs=verifiedSeries;
 const by=new Map(proofs.map(p=>[p.id,p]));
 const rows=(await db.prepare(`SELECT ${columns},tmdb_id FROM titles INDEXED BY sqlite_autoindex_titles_1 WHERE kind='series' AND count>0 AND status IN ('pending','review') AND override=0 AND id IN (${proofs.map(()=>'?').join(',')}) AND ${discoverableSQL()} ORDER BY hits DESC,id LIMIT 60`).bind(...proofs.map(p=>p.id)).all()).results;
 const items=rows.flatMap(r=>{
   const p=by.get(r.id);
   if(!p||r.title!==p.title||r.year!==p.year||(r.tmdb_id!==null&&r.tmdb_id!==p.tmdb))return [];
   const {tmdb_id,...row}=r;
   return [{...row,reviewTmdb:p.tmdb,proofMethod:p.method}];
 });
 return {priority:'verified-series',items};
}
