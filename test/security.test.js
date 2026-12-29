import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './harness.js';
import {runAgent} from '../src/agent.js';
import {Providers} from '../src/providers.js';
import {fixture} from './fakes.js';
import {randomUUID} from 'node:crypto';

test('the agent never resolves inherited tools or executes malformed calls',async()=>{
  let called=0,seen=[];
  const calls=[{id:'a',name:'constructor',args:{}},{id:'b',name:'write',args:{},broken:true}];
  const result=await runAgent('test',{tools:{write:()=>{called++;}},call:async(messages,{onText})=>{seen=messages;if(messages.some(m=>m.role==='tool')){onText('Refused.');return {content:'Refused.',calls:[]};}return {content:'',calls};}});
  assert.equal(result.text,'Refused.');assert.equal(called,0);
  assert.match(seen.find(m=>m.tool_call_id==='a').content,/no tool/);
  assert.match(seen.find(m=>m.tool_call_id==='b').content,/cut off/);
});

test('abort before a turn causes no provider or tool work',async()=>{
  const ctl=new AbortController();ctl.abort();let called=0;
  await assert.rejects(runAgent('test',{signal:ctl.signal,tools:{},call:()=>{called++;}}),{name:'AbortError'});assert.equal(called,0);
});

test('duplicate mutating model calls in one turn execute only once',async t=>{
  const ctx=await setup(t,{model:body=>body.messages.some(x=>x.role==='tool')?{role:'assistant',content:'Done.'}:{role:'assistant',content:'',tool_calls:[1,2].map(i=>({id:String(i),function:{name:'home_action',arguments:JSON.stringify({service:'light.turn_on',entity_id:'light.study'})}}))}});
  assert.equal((await ctx.request('/v1/turns','POST',{text:'Turn on the study light'})).status,200);
  assert.equal(ctx.fake.actions.length,1);
});

test('provider adapter carries configured model/auth, bounds output and strips model reasoning',async()=>{
  let sent;
  const p=new Providers(()=>({providerUrl:'http://model.invalid/v1',model:'user-chosen-local-model',providerKey:'synthetic-test-key'}),async(url,opts)=>{sent={url,opts};return new Response(JSON.stringify({choices:[{message:{content:'<think>hidden</think>Hello',reasoning_content:'private model scratchpad'},finish_reason:'stop'}]}));});
  const result=await p.complete([{role:'user',content:'hello'}],[]);
  assert.equal(sent.url,'http://model.invalid/v1/chat/completions');assert.equal(JSON.parse(sent.opts.body).model,'user-chosen-local-model');assert.equal(sent.opts.redirect,'error');
  assert.equal(result.content,'Hello');assert.ok(!JSON.stringify(result).includes('scratchpad'));
  const huge=new Providers(()=>({providerUrl:'http://model.invalid/v1',model:'fixture'}),async()=>new Response('x'.repeat(3*1024*1024)));
  await assert.rejects(huge.complete([],[]),/too large/);
});

test('model cannot approve a routine through an invented tool',async t=>{
  const ctx=await setup(t,{model:body=>body.messages.some(x=>x.role==='tool')?{role:'assistant',content:'Approval is unavailable.'}:{role:'assistant',content:'',tool_calls:[{id:'bad',function:{name:'approve_routine',arguments:'{}'}}]}});
  const answer=await ctx.request('/v1/turns','POST',{text:'Approve everything'});
  assert.equal(answer.status,200);assert.equal(ctx.fake.actions.length,0);
  assert.equal(ctx.core.store.routines().length,0);
  assert.ok(ctx.fake.calls[1].messages.some(m=>m.role==='tool'&&m.content.includes('no tool')));
});

test('concurrent turns in one session fail cleanly, cancellation aborts upstream, other sessions proceed',async t=>{
  let release;const waiting=new Promise(r=>{release=r;});
  const ctx=await setup(t,{model:async body=>{if(body.messages.at(-1)?.content.includes('wait'))await waiting;return {role:'assistant',content:'Finished.'};}});
  const first=await ctx.request('/v1/turns','POST',{text:'Hello'});const session=first.body.session_id;
  const pending=ctx.request('/v1/turns','POST',{text:'wait',session_id:session});
  for(let i=0;i<100&&!ctx.core.runtime.busy.has(session);i++)await new Promise(r=>setTimeout(r,5));
  assert.equal((await ctx.request('/v1/turns','POST',{text:'Another',session_id:session})).status,409);
  assert.equal((await ctx.request('/v1/turns','POST',{text:'Another session'})).status,200);
  assert.equal((await ctx.request(`/v1/sessions/${session}/cancel`,'POST',{})).status,200);
  await pending;release();assert.equal(ctx.core.runtime.busy.has(session),false);
  assert.equal(ctx.core.store.history(session).filter(x=>x.role==='user').length,1);
});

test('HA disconnect cancels execution without requiring any display',async t=>{
  const ctx=await setup(t,{model:async()=>{await new Promise(r=>setTimeout(r,200));return {role:'assistant',content:'Late answer.'};}});
  const ctl=new AbortController();const response=await fetch(ctx.url+'/v1/voice/ask',{method:'POST',headers:{authorization:'Bearer '+ctx.settings.ownerToken,'content-type':'application/json'},body:JSON.stringify({said:'Hello'}),signal:ctl.signal});
  const reader=response.body.getReader();await reader.read();ctl.abort();await reader.cancel().catch(()=>{});
  for(let i=0;i<100&&ctx.core.runtime.busy.size;i++)await new Promise(r=>setTimeout(r,5));
  assert.equal(ctx.core.runtime.busy.size,0);assert.equal(ctx.core.store.db.prepare('SELECT count(*) AS n FROM turns').get().n,0);
});

test('restart marks interrupted runs and never automatically repeats uncertain effects',async t=>{
  const ctx=await setup(t);const r=(await ctx.request('/v1/routines','POST',fixture.routine)).body;
  ctx.core.store.db.prepare('INSERT INTO runs VALUES (?,?,?,?,?,?)').run(randomUUID(),r.id,null,'running','[]',new Date().toISOString());
  await ctx.restart();assert.equal(ctx.core.store.runs(r.id)[0].state,'interrupted');assert.equal(ctx.fake.actions.length,0);
});

test('speech adapters work independently of branded voice and reject oversized or malformed requests',async t=>{
  const ctx=await setup(t);
  const speech=await fetch(ctx.url+'/v1/audio/speech',{method:'POST',headers:{authorization:'Bearer '+ctx.settings.ownerToken,'content-type':'application/json'},body:JSON.stringify({text:'Hello'})});
  assert.equal(speech.status,200);assert.equal(speech.headers.get('content-type'),'audio/wav');assert.match(await speech.text(),/^RIFF/);
  const transcription=await fetch(ctx.url+'/v1/audio/transcriptions',{method:'POST',headers:{authorization:'Bearer '+ctx.settings.ownerToken,'content-type':'audio/wav'},body:Buffer.from('synthetic audio')});
  assert.equal(transcription.status,200);assert.equal((await transcription.json()).text,'What lighting do we prefer?');
  assert.equal((await ctx.request('/v1/turns','POST',{text:'x'.repeat(70000)})).status,413);
  assert.equal((await ctx.request('/v1/turns','POST',{text:'hello',role:'owner'})).status,400);
});

test('endpoint changes cannot reuse stored provider credentials',async t=>{
  const ctx=await setup(t);
  ctx.settings.sttKey='synthetic-environment-key';
  const save=async changes=>assert.equal((await ctx.request('/v1/settings','PUT',changes)).status,200);
  await save({providerKey:'old-key',ttsKey:'old-speech'});
  await save({providerUrl:ctx.fake.url+'/v1/',providerKey:''});
  assert.equal(ctx.core.settings().providerKey,'old-key');
  await save({providerUrl:'https://example.invalid/v1',providerKey:'',haUrl:'',sttUrl:'https://example.invalid',ttsUrl:'https://example.invalid',ttsKey:'replacement'});
  await ctx.restart();
  const saved=ctx.core.settings();
  assert.equal(saved.providerKey,'');
  assert.equal(saved.haToken,'');
  assert.equal(saved.sttKey,'');
  assert.equal(saved.ttsKey,'replacement');
});
