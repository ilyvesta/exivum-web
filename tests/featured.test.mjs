import test from 'node:test';
import assert from 'node:assert/strict';
import {featuredSelection,MAX_FEATURED} from '../public/featured.js';
const film=(id,kind='movie',extra={})=>({id,kind,tmdb_id:id,status:'matched',count:1,meta:{backdrop:'/good.jpg'},...extra});
test('trending first, distinct new release second, series and anime then one film from each editorial row',()=>{
 const m=film(1),r=film(2),s=film(3,'series'),a=film(4,'series',{anime:true});
 const collections=[5,6,7,8].map(id=>({catalogueAvailable:true,items:[m,film(id)]}));
 const result=featuredSelection({weeklyMovies:[m],releases:[m,r],weeklySeries:[s],weeklyAnime:[a],editorial:collections,popularMovies:[film(9),film(10)]});
 assert.equal(result.length,MAX_FEATURED);
 assert.deepEqual(result.map(r=>r.id),[1,2,3,4,5,6,7,8,9]);
});
test('skips unavailable, unresolved and duplicate provider identities',()=>{
 const m=film(1),duplicate=film(2,'movie',{tmdb_id:1}),pending=film(3,'movie',{status:'pending'}),noArt=film(4,'movie',{meta:{}});
 assert.deepEqual(featuredSelection({weeklyMovies:[m,duplicate,pending,noArt],editorial:[{catalogueAvailable:false,items:[film(5)]},{catalogueAvailable:true,items:[film(6)]}]}).map(r=>r.id),[1,6]);
});
