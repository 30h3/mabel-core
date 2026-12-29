// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// https://polyformproject.org/licenses/noncommercial/1.0.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {connectorTools, connectors, isMailSearch, mailSearch} from '../src/connectors.js';

const owner = {id:'owner',role:'owner'};
const member = {id:'synthetic-client',role:'member'};
const env = {
  CORE_SEARCH_URL:'https://search.invalid/search',
  CORE_MAIL_SEARCH_URL:'https://mail.invalid/lookup',
  CORE_MAIL_SEARCH_TOKEN:'synthetic-test-only'
};
const web = '/web desk lamps & shade';
const mail = 'Search my mail for lamp warranty';

test('disabled and unrelated searches cannot start a network request',async () => {
  assert.deepEqual(connectorTools(owner,web,{}),[]);
  assert.deepEqual(connectors(member,null,web,{}),{});
  assert.deepEqual(connectors(owner,null,'Show my notes',env),{});
  assert.deepEqual(connectors(owner,null,mail,env),{});
  assert.deepEqual(connectorTools({role:'bridge'},web,env),[]);
  assert.equal(await mailSearch('Hello',owner,null,{}),null);
  assert.equal(isMailSearch('/mail lamps'),true);
  await assert.rejects(mailSearch(mail,owner,null,{}),{status:503});
});

test('web search sends only the explicit query once, with no mail credentials or page retrieval',async () => {
  const calls = [];
  const lookup = async (url,options) => {
    calls.push({url:new URL(url),options});
    return Response.json({results:[
      {url:'javascript:bad',title:'invalid'},
      {url:'file:///tmp/fictional'},
      {url:'https://user@invalid.invalid/test'},
      {url:'https://results.invalid/one',title:'Desk\nlamp',content:'Synthetic description'},
      {url:'https://results.invalid/one',title:'duplicate'},
      ...Array.from({length:10},(_,i) => ({url:'https://results.invalid/item/' + i,content:'x'.repeat(600)}))
    ]});
  };
  assert.deepEqual(connectorTools(member,web,env).map(t => t.function.name),['search_web']);
  const {search_web} = connectors(member,null,web,env,lookup);
  await assert.rejects(search_web({query:'model generated'}),{status:400});
  await assert.rejects(search_web({url:'https://other.invalid'}),{status:400});
  assert.equal(calls.length,0);
  const [a,b] = await Promise.all([search_web({}),search_web({})]);
  assert.deepEqual(a,b);
  assert.equal(calls.length,1);
  const [{url,options}] = calls;
  assert.equal(url.origin + url.pathname,env.CORE_SEARCH_URL);
  assert.deepEqual(Object.fromEntries(url.searchParams),{q:'desk lamps & shade',format:'json'});
  assert.equal(options.method,'GET');
  assert.equal(options.redirect,'error');
  assert.equal(options.credentials,'omit');
  assert.deepEqual(options.headers,{accept:'application/json'});
  assert.equal(a.results.length,5);
  assert.equal(a.results[0].title,'Desk lamp');
  assert.equal(a.results[1].snippet.length,400);
});

test('mail is owner-only and read-only, discloses limited headers and has no model tool',async () => {
  const calls = [];
  const lookup = async (url,options) => {
    calls.push({url:new URL(url),options});
    return Response.json({results:Array(7).fill({
      from:'Synthetic sender',subject:'Lamp\nwarranty',date:'2026-02-03',
      body:'DO-NOT-RETURN',preview:'DO-NOT-RETURN',attachments:['DO-NOT-RETURN']
    })});
  };
  for (const who of [member,{id:'bridge',role:'bridge'},{id:'extension:owner',role:'owner'}]) {
    await assert.rejects(mailSearch(mail,who,null,env,lookup),{status:403});
  }
  assert.equal(calls.length,0);
  const answer = await mailSearch(mail,owner,null,env,lookup);
  assert.equal(answer.split('\n').length,5);
  assert.match(answer,/Synthetic sender — Lamp warranty — 2026-02-03/);
  assert.doesNotMatch(answer,/DO-NOT-RETURN/);
  assert.equal(calls.length,1);
  const [{url,options}] = calls;
  assert.equal(url.origin + url.pathname,env.CORE_MAIL_SEARCH_URL);
  assert.deepEqual(Object.fromEntries(url.searchParams),{q:'lamp warranty',limit:'5'});
  assert.equal(options.method,'GET');
  assert.equal(options.headers.authorization,'Bearer ' + env.CORE_MAIL_SEARCH_TOKEN);
  assert.equal(options.redirect,'error');
  assert.equal(options.cache,'no-store');
  assert.equal(options.body,undefined);
  assert.equal(connectors(owner,null,web,env,lookup).search_mail,undefined);
  assert.deepEqual(connectorTools(owner,mail,env),[]);
});

test('operator endpoints and user queries are validated before requests',async () => {
  let calls = 0;
  const lookup = async () => { calls++; return Response.json({results:[]}); };
  for (const bad of ['file:///tmp/example','https://user@search.invalid','https://search.invalid/?q=x','invalid']) {
    const tools = connectors(owner,null,web,{CORE_SEARCH_URL:bad},lookup);
    await assert.rejects(tools.search_web({}),{code:'invalid_connector'});
    await assert.rejects(mailSearch(mail,owner,null,{CORE_MAIL_SEARCH_URL:bad},lookup),{code:'invalid_connector'});
  }
  for (const cmd of ['/mail','/mail one\ntwo','/mail ' + 'm'.repeat(301)]) {
    await assert.rejects(mailSearch(cmd,owner,null,env,lookup),{status:400});
  }
  const ctl = new AbortController();
  ctl.abort();
  await assert.rejects(mailSearch(mail,owner,ctl.signal,env,lookup),{name:'AbortError'});
  assert.equal(calls,0);
});

test('redirects, malformed JSON, oversized payloads and sensitive errors fail without forwarding data',async () => {
  for (const lookup of [
    async () => Response.redirect('https://other.invalid'),
    async () => new Response('<html>'),
    async () => new Response('broken',{headers:{'content-type':'application/json'}}),
    async () => Response.json({results:'untrusted'}),
    async () => Response.json({results:[],ignored:'x'.repeat(256 * 1024)}),
    async () => { throw Error('DO-NOT-RETURN'); }
  ]) {
    await assert.rejects(mailSearch(mail,owner,null,env,lookup),{status:502,message:'connector_unavailable'});
    await assert.rejects(connectors(member,null,web,env,lookup).search_web({}),{status:502,message:'connector_unavailable'});
  }
});
