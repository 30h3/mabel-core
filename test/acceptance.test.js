import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './harness.js';
import {fixture} from './fakes.js';

test('stranger flow: configure, learn, converse a routine, test, owner approve, restart, use through HA with zero displays',async t=>{
  const ctx=await setup(t),{request,fake}=ctx;
  const client=(await request('/v1/clients','POST',{name:'Synthetic Home Assistant'})).body;
  let answer=await request('/v1/turns','POST',{text:'Remember that we prefer warm, dim lights in the evening.'},client.token);
  assert.equal(answer.status,200);assert.match(answer.body.text,/Remembered/);
  const session=answer.body.session_id;
  answer=await request('/v1/turns','POST',{text:'Create an evening lights routine.',session_id:session},client.token);
  assert.equal(answer.status,200);assert.equal(fake.actions.length,0);
  const r=(await request('/v1/routines')).body.routines[0];assert.deepEqual(r.actions,fixture.routine.actions);
  assert.equal((await request(`/v1/routines/${r.id}/run`,'POST',{},client.token)).status,409);
  assert.equal((await request(`/v1/routines/${r.id}/approve`,'POST',{revision:r.revision,digest:r.digest},client.token)).status,403);
  assert.equal((await request(`/v1/routines/${r.id}/approve`,'POST',{revision:r.revision,digest:r.digest})).status,409);
  assert.equal((await request(`/v1/routines/${r.id}/test`,'POST',{},client.token)).status,200);assert.equal(fake.actions.length,0);
  assert.equal((await request(`/v1/routines/${r.id}/approve`,'POST',{revision:r.revision,digest:r.digest})).status,200);
  await ctx.restart();
  answer=await request('/v1/turns','POST',{text:'What lighting do we prefer?',session_id:session},client.token);
  assert.equal(answer.status,200);assert.match(answer.body.text,/warm, dim/);
  const spoken=await request('/v1/voice/ask','POST',{said:'Run evening lights.',conversation_id:'ha-synthetic-one',satellite:''},client.token);
  assert.equal(spoken.status,200);const events=spoken.body.trim().split('\n').map(JSON.parse);
  assert.match(events.find(e=>e.type==='sentence').text,/ran successfully/);assert.equal(events.at(-1).type,'done');
  assert.equal(fake.actions.length,1);assert.equal(fake.states[0].state,'on');
  assert.equal((await request(`/v1/routines/${r.id}`)).body.runs[0].state,'succeeded');
  assert.ok(fake.calls.some(c=>c.messages.some(m=>m.role==='tool'&&m.content.includes('warm, dim'))));
});

test('sessions and owner actions are isolated; tokens can be revoked',async t=>{
  const {request}=await setup(t);
  const a=(await request('/v1/clients','POST',{name:'A'})).body,b=(await request('/v1/clients','POST',{name:'B'})).body;
  const result=await request('/v1/turns','POST',{text:'Hello'},a.token);
  assert.equal((await request('/v1/turns','POST',{text:'Read previous chat',session_id:result.body.session_id},b.token)).status,404);
  assert.equal((await request('/v1/settings','GET',undefined,a.token)).status,403);
  assert.equal((await request('/v1/clients','POST',{name:'escalate'},a.token)).status,403);
  assert.equal((await request('/v1/settings')).body.haToken,true);
  await request('/v1/clients/'+a.id,'DELETE');assert.equal((await request('/v1/me','GET',undefined,a.token)).status,401);
  assert.equal((await request('/v1/me','GET',undefined,'wrong')).status,401);
  assert.equal((await request('/v1/settings','PUT',{},undefined,{origin:'https://untrusted.invalid'})).status,403);
});

test('revising invalidates approval; stale review cannot approve new actions',async t=>{
  const {request,fake}=await setup(t);
  let r=(await request('/v1/routines','POST',fixture.routine)).body;
  await request(`/v1/routines/${r.id}/test`,'POST',{});
  await request(`/v1/routines/${r.id}/approve`,'POST',{revision:r.revision,digest:r.digest});
  const next=(await request('/v1/routines','POST',{...fixture.routine,id:r.id,description:'Revised plan'})).body;
  assert.equal(next.state,'draft');assert.equal(next.approval,null);
  assert.equal((await request(`/v1/routines/${r.id}/approve`,'POST',{revision:r.revision,digest:r.digest})).status,409);
  assert.equal((await request(`/v1/routines/${r.id}/run`,'POST',{})).status,409);assert.equal(fake.actions.length,0);
  assert.equal((await request('/v1/routines','POST',{...fixture.routine,actions:[{service:'shell.exec',entity_id:'light.study'}]})).status,400);
  assert.equal((await request('/v1/routines','POST',{...fixture.routine,actions:[{service:'light.turn_on',entity_id:'light.unapproved'}]})).status,403);
  assert.equal((await request('/v1/routines','POST',{...fixture.routine,actions:[{service:'light.turn_on',entity_id:'light.study',data:{entity_id:'light.unapproved'}}]})).status,400);
});

test('daily scheduler persists deduplication across restart and refuses removed permissions',async t=>{
  const ctx=await setup(t),{request,fake}=ctx;
  const r=(await request('/v1/routines','POST',{...fixture.routine,schedule:{kind:'daily',time:'18:30',timezone:'UTC'}})).body;
  await request(`/v1/routines/${r.id}/test`,'POST',{});await request(`/v1/routines/${r.id}/approve`,'POST',{revision:r.revision,digest:r.digest});
  const time=new Date('2026-01-01T18:30:00Z');await ctx.core.routines.tick(time);assert.equal(fake.actions.length,1);
  await ctx.restart();await ctx.core.routines.tick(time);assert.equal(fake.actions.length,1);
  await request('/v1/settings','PUT',{entities:[]});await ctx.core.routines.tick(new Date('2026-01-02T18:30:00Z'));
  assert.equal(fake.actions.length,1);assert.equal((await request(`/v1/routines/${r.id}`)).body.runs[0].state,'failed');
});
