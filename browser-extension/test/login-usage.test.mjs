import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createLoginUsage,matchesLoginOrigin} from '../login-usage.js';

test('successful fill counters survive worker restart, serialize concurrent writes and isolate owners and origins', async()=>{
 const data={};
 const storage={get:async key=>({[key]:data[key]}),set:async values=>Object.assign(data,values)};
 const logged=createLoginUsage(storage),origin='https://thingtime.com';
 await Promise.all([logged.record(origin,'owner','entry'),logged.record(origin,'owner','entry')]);
 const restarted=createLoginUsage(storage),entries=[{id:'entry',username:'private@example.test'},{id:'new'}];
 assert.deepEqual((await restarted.decorate(origin,'owner',entries)).map(entry=>entry.uses),[2,0]);
 assert.deepEqual((await restarted.decorate(origin,'different',entries)).map(entry=>entry.uses),[0,0]);
 assert.deepEqual((await restarted.decorate('https://another.test','owner',entries)).map(entry=>entry.uses),[0,0]);
 assert.equal(JSON.stringify(data).includes('private@example.test'),false);
});

test('autofill prioritization never expands the API-projected allowed origins',()=>{
 const entry={domains:['google.com'],origins:['https://google.com','https://accounts.google.com']};
 assert.ok(matchesLoginOrigin(entry,'https://accounts.google.com'));
 for(const origin of ['https://accounts.google.com:8443','https://accounts.google.com.evil.test','https://www.google.com']){
  assert.equal(matchesLoginOrigin(entry,origin),false);
 }
 assert.equal(matchesLoginOrigin({domains:['google.com'],origins:[]},'https://google.com'),false);
});
