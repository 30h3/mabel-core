import assert from 'node:assert/strict';
import {test} from 'node:test';
import {digest} from '../src/routines.js';
import {hash} from '../src/store.js';
import {fixture} from './fakes.js';
import {setup} from './harness.js';

const onSwitch = {kind:'state', entity_id:'switch.desk', from:'off', to:'on'};
const lightOff = {entity_id:'light.study', state:'off'};

async function propose(ctx,patch={}) {
  const res = await ctx.request('/v1/routines','POST',{...fixture.routine,...patch});
  assert.equal(res.status,201);
  return res.body;
}

async function approve(ctx,patch) {
  const r = await propose(ctx,patch);
  const url = '/v1/routines/' + r.id;
  const dry = await ctx.request(url + '/test','POST',{});
  assert.equal(dry.status,200);
  assert.deepEqual(dry.body.test.actions,fixture.routine.actions);
  const res = await ctx.request(url + '/approve','POST',{revision:r.revision,digest:r.digest});
  assert.equal(res.status,200);
  return res.body;
}

test('pre-upgrade approved manual and daily documents retain their digest and daily slot',async t => {
  const ctx = await setup(t);
  for (const schedule of [{kind:'manual'},{kind:'daily',time:'23:00',timezone:'UTC'}]) {
    const {id,revision,name,description,actions,author} = await propose(ctx,{schedule});
    const original = hash(JSON.stringify({name,description,schedule,actions,revision}));
    const old = {id,revision,name,description,schedule,actions,author,state:'approved',digest:original,
      test:{passed:true,digest:original},approval:{by:'owner',digest:original,at:'2026-01-01T12:00:00Z'}};
    assert.equal(digest(old),original);
    ctx.core.store.saveRoutine(old);
    await ctx.restart();
    if (schedule.kind === 'manual') {
      assert.equal((await ctx.request('/v1/routines/' + id + '/run','POST',{})).status,200);
    } else {
      const when = new Date('2026-01-02T23:00:00Z');
      await ctx.core.routines.tick(when);
      assert.equal(ctx.core.store.runs(id)[0].slot,'2026-01-02/23:00/1');
      await ctx.restart();
      await ctx.core.routines.tick(when);
    }
  }
  assert.equal(ctx.fake.actions.length,2);
});

test('weekday schedules use local wall time, including repeated and missing DST hours',async t => {
  const ctx = await setup(t);
  const schedule = {kind:'daily',at:['02:30','01:30'],days:['sun'],timezone:'America/New_York'};
  const r = await approve(ctx,{schedule});
  assert.deepEqual(r.schedule.at,['01:30','02:30']);
  for (const instant of [
    '2026-03-08T07:30:00Z', // 03:30 after the spring gap
    '2026-10-31T05:30:00Z', // Saturday
    '2026-11-01T05:30:00Z', // first 01:30
    '2026-11-01T06:30:00Z', // repeated 01:30
    '2026-11-01T07:30:00Z'  // 02:30
  ]) await ctx.core.routines.tick(new Date(instant));
  assert.deepEqual(ctx.core.store.runs(r.id).map(x => x.slot).sort(),['2026-11-01/01:30/1','2026-11-01/02:30/1']);
  assert.equal(ctx.fake.actions.length,2);
});

test('intervals start at approval, suppress duplicate ticks across restart and skip downtime',async t => {
  const ctx = await setup(t);
  const r = await approve(ctx,{schedule:{kind:'every',minutes:15}});
  const tick = mins => ctx.core.routines.tick(new Date(Date.parse(r.approval.at) + mins * 60000));
  await tick(0);
  await tick(14);
  assert.equal(ctx.fake.actions.length,0);
  await Promise.all([tick(15),tick(15)]);
  await ctx.restart();
  await tick(15.5);
  await tick(48);
  assert.equal(ctx.fake.actions.length,1);
  await tick(60);
  assert.equal(ctx.fake.actions.length,2);
});

test('state detection needs a fresh edge after restart, unavailable readings and failed polling',async t => {
  const ctx = await setup(t);
  const r = await approve(ctx,{schedule:onSwitch});
  const sw = ctx.fake.states.find(s => s.entity_id === onSwitch.entity_id);
  let now = 0;
  async function sample(value) {
    sw.state = value;
    await ctx.core.routines.tick(new Date(now += 15000));
  }
  await sample('on');
  await sample('off');
  await ctx.restart();
  await sample('on');
  await sample('off');
  await sample('unavailable');
  await sample('on');
  await sample('off');
  const original = ctx.core.home.states;
  ctx.core.home.states = async () => { throw Error('synthetic outage'); };
  await sample('off');
  ctx.core.home.states = original;
  await sample('on');
  assert.equal(ctx.fake.actions.length,0);
  await sample('off');
  await sample('on');
  await sample('on');
  await sample('off');
  assert.equal(ctx.fake.actions.length,1);
  assert.equal(ctx.core.store.runs(r.id)[0].state,'succeeded');
});

test('the scheduler checks the state again before acting on an observed edge',async t => {
  const ctx = await setup(t);
  const r = await approve(ctx,{schedule:onSwitch});
  await ctx.core.routines.tick();
  const sw = ctx.fake.states.find(s => s.entity_id === onSwitch.entity_id);
  sw.state = 'on';
  const validate = ctx.core.home.validate.bind(ctx.core.home);
  ctx.core.home.validate = async (...args) => {
    sw.state = 'off';
    return validate(...args);
  };
  await ctx.core.routines.tick();
  assert.equal(ctx.fake.actions.length,0);
  assert.equal(ctx.core.store.runs(r.id)[0].detail.reason,'trigger_state_changed');
});

test('manual runs honor all conditions, expose dry-run results and bind conditions to owner approval',async t => {
  const ctx = await setup(t);
  const conditions = [lightOff,{entity_id:'switch.desk',state:'on'}];
  const r = await approve(ctx,{conditions});
  assert.equal(r.test.conditions_met,false);
  assert.equal(ctx.fake.actions.length,0);
  const run = () => ctx.request('/v1/routines/' + r.id + '/run','POST',{});
  const skipped = (await run()).body;
  assert.equal(skipped.state,'skipped');
  assert.equal(skipped.reason,'conditions_not_met');
  assert.deepEqual(skipped.actions,[]);
  ctx.fake.states.find(s => s.entity_id === 'switch.desk').state = 'on';
  assert.equal((await run()).body.state,'succeeded');
  assert.equal((await run()).body.state,'skipped');
  assert.equal(ctx.fake.actions.length,1);
  const tampered = {...r,conditions:[]};
  assert.notEqual(digest(tampered),r.digest);
  ctx.core.store.saveRoutine(tampered);
  assert.equal((await run()).status,409);
  const revised = await propose(ctx,{id:r.id,conditions:[lightOff]});
  assert.equal(revised.state,'draft');
  assert.equal(revised.test,null);
  assert.equal(revised.approval,null);
});

test('scheduled guard skips consume their slot and a removed permission fails closed',async t => {
  const ctx = await setup(t);
  const r = await approve(ctx,{schedule:{kind:'daily',time:'18:30',timezone:'UTC'},
    conditions:[{entity_id:'switch.desk',state:'on'}]});
  const when = new Date('2026-01-01T18:30:00Z');
  await ctx.core.routines.tick(when);
  assert.equal(ctx.core.store.runs(r.id)[0].state,'skipped');
  ctx.fake.states.find(s => s.entity_id === 'switch.desk').state = 'on';
  await ctx.restart();
  await ctx.core.routines.tick(when);
  assert.equal(ctx.fake.actions.length,0);
  await ctx.request('/v1/settings','PUT',{entities:['light.study']});
  assert.equal((await ctx.request('/v1/routines/' + r.id + '/run','POST',{})).status,403);
  assert.equal(ctx.fake.actions.length,0);
});

test('invalid schedules, unapproved reads and arbitrary code cannot enter a plan',async t => {
  const ctx = await setup(t);
  const post = patch => ctx.request('/v1/routines','POST',{...fixture.routine,...patch});
  for (const schedule of [
    {kind:'manual',time:'18:00'}, {kind:'every',minutes:true}, {kind:'every',minutes:0},
    {kind:'every',minutes:1441}, {kind:'every',minutes:1.5},
    {kind:'daily',time:'24:00',timezone:'UTC'}, {kind:'daily',time:'10:00',at:['11:00'],timezone:'UTC'},
    {kind:'daily',at:[],timezone:'UTC'}, {kind:'daily',at:Array(25).fill('06:00'),timezone:'UTC'},
    {kind:'daily',time:'19:00',days:['Monday'],timezone:'UTC'}, {kind:'daily',time:'19:00',timezone:'Not/AZone'},
    {...onSwitch,to:'off'}, {...onSwitch,to:'unavailable'}, {...onSwitch,code:'no'}
  ]) assert.equal((await post({schedule})).status,400);
  for (const conditions of [[lightOff,lightOff], [{...lightOff,script:'no'}],Array(13).fill(lightOff),null])
    assert.equal((await post({conditions})).status,400);
  assert.equal((await post({conditions:[{...lightOff,entity_id:'light.other'}]})).status,403);
  assert.equal((await post({schedule:{...onSwitch,entity_id:'switch.other'}})).status,403);
  const r = await propose(ctx,{schedule:onSwitch});
  ctx.fake.states.find(s => s.entity_id === 'switch.desk').state = 'unknown';
  assert.equal((await ctx.request('/v1/routines/' + r.id + '/test','POST',{})).status,409);
  assert.equal(ctx.fake.actions.length,0);
});

test('three failed scheduled attempts pause the routine across restarts and require an owner to resume',async t => {
  const ctx = await setup(t);
  const r = await approve(ctx,{schedule:{kind:'every',minutes:1}});
  const tick = minute => ctx.core.routines.tick(new Date(Date.parse(r.approval.at) + minute * 60000));
  ctx.fake.states[0].state = 'unavailable';
  await tick(1);
  await tick(2);
  await ctx.restart();
  await tick(3);
  assert.equal(ctx.core.store.routine(r.id).state,'paused');
  assert.equal(ctx.core.store.runs(r.id).length,3);
  ctx.fake.states[0].state = 'off';
  await tick(4);
  assert.equal(ctx.fake.actions.length,0);
  const url = '/v1/routines/' + r.id + '/approve';
  const body = {revision:r.revision,digest:r.digest};
  const member = (await ctx.request('/v1/clients','POST',{name:'Synthetic'})).body;
  assert.equal((await ctx.request(url,'POST',body,member.token)).status,403);
  const resumed = (await ctx.request(url,'POST',body)).body;
  assert.equal(resumed.scheduled_failures,0);
  await ctx.core.routines.tick(new Date(Date.parse(resumed.approval.at) + 60000));
  assert.equal(ctx.fake.actions.length,1);
});
