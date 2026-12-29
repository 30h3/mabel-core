import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './harness.js';
import {Providers} from '../src/providers.js';
import {weather} from '../src/utilities.js';

test('household documents are searchable and only owners may ingest, delete or consolidate',async t=>{
  const ctx=await setup(t), {request}=ctx;
  const member=(await request('/v1/clients','POST',{name:'Fixture'})).body.token;
  const doc={title:'Library manual',text:'The fictional study uses a lavender shade.'};
  assert.equal((await request('/v1/documents','POST',doc,member)).status,403);
  const created=await request('/v1/documents','POST',doc);
  assert.equal(created.status,201);
  await ctx.restart();
  const result=(await request('/v1/search?q=lavender','GET',undefined,member)).body.passages[0];
  assert.equal(result.title,doc.title);
  assert.ok(result.citation);
  assert.equal((await request('/v1/memory-drafts','POST',{consent:true},member)).status,403);
  assert.equal((await request('/v1/documents/'+created.body.id,'DELETE',undefined,member)).status,403);
  assert.equal((await request('/v1/documents/'+created.body.id,'DELETE')).status,200);
  assert.deepEqual((await request('/v1/search?q=lavender')).body.passages,[]);
});

test('timers survive restarts, remain scoped and can be dismissed',async t=>{
  const ctx=await setup(t),{request}=ctx;
  const member=(await request('/v1/clients','POST',{name:'Fixture'})).body.token;
  const {body}=await request('/v1/timers','POST',{action:'start',seconds:90,label:'Tea'});
  await ctx.restart();
  assert.equal((await request('/v1/timers')).body.timers[0].label,'Tea');
  assert.deepEqual((await request('/v1/timers','GET',undefined,member)).body.timers,[]);
  assert.equal((await request('/v1/timers','POST',{action:'dismiss',id:body.id},member)).status,404);
  assert.equal((await request('/v1/timers','POST',{action:'dismiss',id:body.id})).status,200);
  assert.equal((await request('/v1/timers','POST',{action:'start',seconds:-1})).status,400);
});

test('weather reads only selected entities and returns a bounded data view',async()=>{
  const home={settings:()=>({entities:['weather.demo']}),request:async path=>{
    assert.equal(path,'states/weather.demo');
    return {entity_id:'weather.demo',state:'sunny',attributes:{temperature:22,coordinates:'omitted'}};
  }};
  await assert.rejects(weather(home,{entity_id:'weather.other'}));
  assert.deepEqual(await weather(home,{}),{entity_id:'weather.demo',condition:'sunny',temperature:'22'});
});

test('streamed model output handles split tags and assembles tool arguments without leaking reasoning',async()=>{
  const parts=[{content:'<thi'},{content:'nk>hidden</think>Hel'},{content:'lo',reasoning_content:'hidden'},
    {tool_calls:[{index:0,id:'one',function:{name:'recall',arguments:'{"qu'}}]},
    {tool_calls:[{index:0,function:{arguments:'ery":"lights"}'}}]}];
  const sse=parts.map(delta=>'data: '+JSON.stringify({choices:[{delta}]})+'\r\n\r\n').join('');
  const provider=ending=>new Providers(()=>({providerUrl:'http://example.invalid',model:'demo',stream:true}),async(_,opts)=>{
    assert.equal(JSON.parse(opts.body).stream,true);
    return new Response(sse+ending,{headers:{'content-type':'text/event-stream'}});
  });
  let text='';
  const out=await provider('data: {"choices":[{"finish_reason":"tool_calls"}]}\n\ndata: [DONE]\n').complete([],[],{onText:s=>text+=s});
  assert.equal(text,'Hello');
  assert.deepEqual(out.calls[0].args,{query:'lights'});
  await assert.rejects(provider('').complete([],[]),/Incomplete/);
});

test('owner mail commands stay out of model history and voice, search has no device authority',async t=>{
  const ctx=await setup(t);
  const envs={CORE_MAIL_SEARCH_URL:'http://mail.invalid/search',CORE_SEARCH_URL:'http://search.invalid/search'};
  for(const [key,value] of Object.entries(envs)){
    const old=process.env[key];
    process.env[key]=value;
    t.after(()=>{if(old===undefined)delete process.env[key];else process.env[key]=old;});
  }
  let external=0,model=0;
  ctx.core.providers.fetch=async(url,options)=>{
    if(url.startsWith('http://mail.invalid/')){
      external++;
      return Response.json({results:[{subject:'Reserved topic',from:'Synthetic'}]});
    }
    model++;
    const body=JSON.parse(options.body);
    assert.deepEqual(body.tools.map(t=>t.function.name),['search_web']);
    assert.ok(!JSON.stringify(body.messages).includes('Reserved topic'));
    return Response.json({choices:[{message:{content:'Demo result'}}]});
  };
  const turn=await ctx.request('/v1/turns','POST',{text:'/mail reservation'});
  assert.match(turn.body.text,/Reserved topic/);
  assert.deepEqual(ctx.core.store.history(turn.body.session_id),[]);
  const voice=await ctx.request('/v1/turns','POST',{text:'/mail reservation',channel:'voice'});
  assert.equal(voice.status,403);
  const search=await ctx.request('/v1/turns','POST',{text:'/web gardens',session_id:turn.body.session_id});
  assert.equal(search.status,200);
  assert.equal(model,1);
  assert.equal(external,1);
  assert.deepEqual(ctx.core.store.history(turn.body.session_id),[]);
});
