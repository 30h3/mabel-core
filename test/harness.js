import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createCore} from '../src/server.js';
import {config} from '../src/config.js';
import {startFake,fixture} from './fakes.js';

export async function setup(t,{model}={}) {
  const dir=await mkdtemp(join(tmpdir(),'mabel-core-test-')),fake=await startFake({model});
  const settings=config({CORE_OWNER_TOKEN:'synthetic-owner-token-for-tests-only-000',CORE_DATA_DIR:dir,CORE_PORT:'0'});
  let core=createCore(settings),url;
  const start=async()=>{const address=await core.listen();url=`http://127.0.0.1:${address.port}`;};await start();
  async function request(path,method='GET',data,token=settings.ownerToken,headers={}) {
    const response=await fetch(url+path,{method,headers:{authorization:'Bearer '+token,...(data!==undefined?{'content-type':'application/json'}:{}),...headers},body:data===undefined?undefined:JSON.stringify(data)});
    const text=await response.text();let body;try{body=JSON.parse(text);}catch{body=text;}return {status:response.status,body,headers:response.headers};
  }
  t.after(async()=>{await core.close();await fake.close();await rm(dir,{recursive:true,force:true});});
  const configured=await request('/v1/settings','PUT',{providerUrl:fake.url+'/v1',model:'synthetic-fixture',haUrl:fake.url,haToken:'synthetic-ha-token',entities:['light.study','switch.desk'],sttUrl:fake.url+'/v1',sttModel:'synthetic',ttsUrl:fake.url+'/v1',ttsModel:'synthetic',ttsVoice:'synthetic'});assert.equal(configured.status,200);
  return {request,fake,settings,get core(){return core;},get url(){return url;},async restart(){await core.close();core=createCore(settings);await start();}};
}

