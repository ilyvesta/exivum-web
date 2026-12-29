import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {reserve,writeCeiling,DAILY_WRITE_BUDGET} from '../src/v2.mjs';

const at=(t)=>new Date('2026-12-26T'+t+'Z');
test('daily budget unlocks across six UTC windows and protects release headroom',()=>{
 assert.equal(writeCeiling(at('00:00:00')),14833);
 assert.equal(writeCeiling(at('03:59:59'),true),DAILY_WRITE_BUDGET);
 assert.equal(writeCeiling(at('04:00:00')),30666);
 assert.equal(writeCeiling(at('20:00:00')),94000);
 assert.equal(writeCeiling(at('23:59:59'),true),DAILY_WRITE_BUDGET);
});
test('reservations are atomic, honor UTC pacing, and resume with next window/day',async()=>{
 const sql=new DatabaseSync(':memory:');
 sql.exec('CREATE TABLE sync_budget(day TEXT PRIMARY KEY,units INTEGER NOT NULL)');
 const db={prepare(q){return {bind(...args){return {async first(){return sql.prepare(q).get(...args)}}}}}};
 const reserveAt=(units,time,priority=false)=>reserve(db,units,{now:at(time),priority});
 assert.equal(await reserveAt(14834,'00:01:00'),null); // also enforce ceiling on first insert
 assert.ok(await reserveAt(14833,'00:01:00'));
 assert.equal(await reserveAt(1,'03:59:59'),null);
 assert.ok(await reserveAt(1000,'03:59:59',true));
 assert.equal(await reserveAt(79168,'03:59:59',true),null);
 assert.ok(await reserveAt(14833,'04:00:00'));
 assert.equal(sql.prepare('SELECT units FROM sync_budget').get().units,30666);
 assert.ok(await reserve(db,1,{now:new Date('2026-12-27T00:00:00Z')}));
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM sync_budget').get().n,2);
 sql.close();
});

