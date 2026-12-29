import test from 'node:test';
import assert from 'node:assert/strict';
import {cinemaCollections} from '../src/cinema.mjs';
import {awardKey} from '../src/awards.mjs';
test('cinema primers unique per collection; poll contains 100 entries and real shared ranks',()=>{
 for(const c of Object.values(cinemaCollections)){
  assert.ok(c.cover.every(i=>c.entries[i]));
  for(const e of c.entries)assert.ok(e.title&&e.year>=1888&&e.year<=2022);
  assert.equal(new Set(c.entries.map(e=>awardKey(e.title)+':'+e.year)).size,c.entries.length);
 }
 const rows=cinemaCollections['sight-and-sound'].entries;
 assert.equal(rows.length,100);
 assert.equal(rows[0].rank,1);
 for(let i=0;i<rows.length;i++)if(i===0||rows[i].rank!==rows[i-1].rank)assert.equal(rows[i].rank,i+1);
 assert.equal(rows.filter(e=>e.rank===95).length,6);
});
