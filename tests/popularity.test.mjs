import test from 'node:test';
import assert from 'node:assert/strict';
import {rankPopular,alternate,providerVotes} from '../src/popularity.mjs';
test('seven of ten slots use TMDB ranking, three use independent local demand',()=>{
 const historic=Array.from({length:10},(_,i)=>({id:'tmdb'+i,kind:'movie',tmdb_id:9900000+i,meta:JSON.stringify({votes:1000-i}),hits:0}));
 const local=Array.from({length:10},(_,i)=>({id:'local'+i,kind:'movie',tmdb_id:9990000+i,meta:'{}',hits:100-i}));
 const r=rankPopular([...local,...historic]);
 assert.equal(r.slice(0,10).filter(x=>x.id.startsWith('tmdb')).length,7);
 assert.equal(r.slice(0,10).filter(x=>x.id.startsWith('local')).length,3);
 assert.equal(new Set(r.map(x=>x.id)).size,r.length);
 assert.equal(r[0].id,'tmdb0');
});
test('current rankings, historical votes and local interest stay distinct',()=>{
 const a={id:'a',meta:{votes:5000},kind:'movie',hits:1},b={id:'b',meta:{votes:4700},kind:'movie',hits:0},c={id:'c',meta:{votes:1},kind:'movie',hits:2};
 const r=rankPopular([a,b,c],[c]);
 assert.equal(new Set(r.map(x=>x.id)).size,3);
 assert.equal(r[0].id,'a');
 assert.equal(providerVotes({kind:'movie',meta:'{}',tmdb_id:872585})>0,true);
 assert.deepEqual(alternate([a,b],[a,c],[0,1]).map(x=>x.id),['a','c','b']);
});
