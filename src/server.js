import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {Store} from './store.js';
import {Providers} from './providers.js';
import {Home} from './home.js';
import {Routines} from './routines.js';
import {Runtime} from './runtime.js';
import {CoreError,requireValue,fields,string} from './errors.js';
import {endpoint} from './config.js';

const settingKeys=['providerUrl','model','providerKey','haUrl','haToken','entities','zone','sttUrl','sttModel','sttKey','ttsUrl','ttsModel','ttsVoice','ttsKey'];
const secretKeys=['providerKey','haToken','sttKey','ttsKey'];
const assets=new Map([['/',['index.html','text/html']],['/app.js',['app.js','text/javascript']],['/style.css',['style.css','text/css']]]);
async function body(req,max=65536) {
  let size=0;const chunks=[];
  for await(const part of req){size+=part.length;if(size>max)throw new CoreError(413,'body_too_large');chunks.push(part);}
  return Buffer.concat(chunks);
}
async function jsonBody(req,max=65536) {
  requireValue(req.headers['content-type']?.split(';')[0]==='application/json','Expected application/json',415);
  try {return JSON.parse((await body(req,max)).toString());} catch(e){if(e instanceof CoreError)throw e;throw new CoreError(400,'invalid_json');}
}
function json(res,value,status=200){res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(value));}
export function createCore(config,{fetchImpl=fetch,extension=null}={}) {
  const store=new Store(config.dataDir),settings=()=>({...config,...store.get('settings')});
  const providers=new Providers(settings,fetchImpl),home=new Home(settings,fetchImpl),routines=new Routines(store,home),runtime=new Runtime(store,providers,home,routines,settings);
  const extensionBusy=new Set(),requests=new Set(),rates=new Map();
  const core={config,store,settings,providers,home,routines,runtime};
  const server=createServer(async(req,res)=>{
    res.setHeader('x-content-type-options','nosniff');res.setHeader('cache-control','no-store');res.setHeader('referrer-policy','no-referrer');res.setHeader('x-frame-options','DENY');
    res.setHeader('content-security-policy',"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; media-src 'self' blob:; img-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
    const ctl=new AbortController();requests.add(ctl);res.on('close',()=>{requests.delete(ctl);if(!res.writableEnded)ctl.abort();});
    const owner=p=>requireValue(p.role==='owner','owner_required',403);
    try {
      const address=server.address();const allowed=new Set([`http://localhost:${address?.port}`,`http://127.0.0.1:${address?.port}`,...config.origins]);
      const hosts=new Set([...allowed].map(x=>new URL(x).host));
      requireValue(hosts.has(req.headers.host),'host_not_allowed',403);
      if(req.headers.origin)requireValue(allowed.has(req.headers.origin),'origin_not_allowed',403);
      const url=new URL(req.url,'http://localhost'),path=url.pathname,method=req.method;
      if(path==='/healthz'&&method==='GET')return json(res,{ok:true,product:'mabel-core',version:'0.2.0-alpha.1'});
      if(assets.has(path)&&method==='GET'){const [file,type]=assets.get(path);res.writeHead(200,{'content-type':type});return res.end(await readFile(new URL('../web/'+file,import.meta.url)));}
      const match=/^Bearer ([^\s]+)$/.exec(req.headers.authorization||'');
      const principal=store.authenticate(match?.[1],config);
      const now=Date.now(),rate=rates.get(principal.id)||{at:now,count:0};if(now-rate.at>60000){rate.at=now;rate.count=0;}rate.count++;rates.set(principal.id,rate);
      requireValue(rate.count<=120,'rate_limited',429);
      if(path==='/v1/extension/turn'&&method==='POST'){
        requireValue(principal.role==='bridge' && extension,'extension_unavailable',403);
        const input=await jsonBody(req,1024*1024);const who='extension:'+string(input.client_id,'client_id',200);
        string(input.text,'text');requireValue(extensionBusy.size<8,'Core is busy',429);
        const session=runtime.session(input,{id:who});requireValue(!extensionBusy.has(session),'Session has an active turn',409);
        extensionBusy.add(session);
        const streaming=req.headers.accept==='application/x-ndjson';
        if(streaming)res.writeHead(200,{'content-type':'application/x-ndjson','x-accel-buffering':'no'});
        const emit=e=>{if(streaming&&!res.destroyed)res.write(JSON.stringify(e)+'\n');};
        try {
          const row=store.db.prepare('SELECT value FROM extension_state WHERE session=?').get(session);
          const result=await extension({input,principal:{id:who,role:input.client_role==='owner'?'owner':'member'},state:row?JSON.parse(row.value):null,core,signal:ctl.signal,emit,session_id:session});
          ctl.signal.throwIfAborted();
          if(result.state!==undefined)store.db.prepare('INSERT OR REPLACE INTO extension_state VALUES (?,?)').run(session,JSON.stringify(result.state));
          if(streaming){emit({type:'done',response:{...result.response,session_id:session}});return res.end();}
          return json(res,{...result.response,session_id:session});
        } catch(e) {
          if(streaming){emit({type:'error',say:'Core could not complete the private turn.'});return res.end();}throw e;
        } finally {extensionBusy.delete(session);}
      }
      requireValue(principal.role!=='bridge','bridge_scope_only',403);
      const {knowledge,timers}=runtime;
      if(path==='/v1/documents'){
        if(method==='GET')return json(res,{documents:knowledge.documents()});
        if(method==='POST'){owner(principal);return json(res,knowledge.ingest(await jsonBody(req,1024*1024),principal),201);}
      }
      const doc=/^\/v1\/documents\/([^/]+)$/.exec(path);
      if(doc&&method==='DELETE'){owner(principal);return json(res,knowledge.remove(doc[1],principal));}
      if(path==='/v1/search'&&method==='GET')return json(res,{passages:knowledge.search(string(url.searchParams.get('q'),'q',500))});
      if(path==='/v1/memory-drafts'){
        owner(principal);
        if(method==='GET')return json(res,{drafts:knowledge.drafts(principal)});
        if(method==='POST')return json(res,{drafts:await knowledge.consolidate(await jsonBody(req),principal,ctl.signal)});
      }
      const draft=/^\/v1\/memory-drafts\/([^/]+)$/.exec(path);
      if(draft&&method==='POST'){owner(principal);return json(res,knowledge.review(draft[1],await jsonBody(req),principal));}
      if(path==='/v1/timers'){
        if(method==='GET')return json(res,timers.call({action:'list'},principal));
        if(method==='POST')return json(res,timers.call(await jsonBody(req),principal));
      }
      if(path==='/v1/me'&&method==='GET')return json(res,principal);
      if(path==='/v1/settings'&&method==='GET'){
        owner(principal);const s=settings(),out={};for(const k of settingKeys)out[k]=secretKeys.includes(k)?Boolean(s[k]):s[k];return json(res,out);
      }
      if(path==='/v1/settings'&&method==='PUT'){
        owner(principal);const input=await jsonBody(req);fields(input,settingKeys);const next={...store.get('settings')};
        for(const [key,value] of Object.entries(input)) {
          if(secretKeys.includes(key)&&value==='')continue;
          if(key==='entities'){requireValue(Array.isArray(value)&&value.length<=500&&value.every(x=>typeof x==='string'&&/^[a-z_]+\.[a-z0-9_]+$/.test(x)),'Invalid entity allowlist');next[key]=value;}
          else {requireValue(typeof value==='string'&&value.length<=4096,'Invalid setting');if(key.endsWith('Url'))next[key]=endpoint(value,key);else next[key]=value;}
        }
        // Never forward an existing key to a replacement endpoint, including a key from the environment.
        const current=settings();
        for (const [url,credential] of [['providerUrl','providerKey'],['haUrl','haToken'],['sttUrl','sttKey'],['ttsUrl','ttsKey']]) {
          if (Object.hasOwn(input,url) && next[url]!==current[url] && !input[credential]) next[credential]='';
        }
        try {new Intl.DateTimeFormat('en',{timeZone:next.zone||config.zone});}catch{throw new CoreError(400,'invalid_timezone');}
        store.set('settings',next);store.audit(principal.id,'settings.updated');return json(res,{saved:true});
      }
      if(path==='/v1/clients'&&method==='POST'){owner(principal);const input=await jsonBody(req);fields(input,['name']);const made=store.client(string(input.name,'name',100));store.audit(principal.id,'client.created',made.id);return json(res,made,201);}
      if(path==='/v1/clients'&&method==='GET'){owner(principal);return json(res,store.db.prepare('SELECT id,name,role,revoked FROM clients').all());}
      if(/^\/v1\/clients\/[^/]+$/.test(path)&&method==='DELETE'){owner(principal);const key=path.split('/').at(-1);store.db.prepare('UPDATE clients SET revoked=1 WHERE id=?').run(key);return json(res,{revoked:true});}
      if(['/v1/turns','/v1/voice/ask','/api/voice/ask'].includes(path)&&method==='POST'){
        const input=await jsonBody(req);fields(input,['text','said','session_id','conversation_id','satellite','channel','language','follow_up','listened_ms']);
        if(path!=='/v1/turns')input.channel='voice';
        const stream=path!=='/v1/turns'||req.headers.accept==='application/x-ndjson';
        if(!stream)return json(res,await runtime.turn(input,principal,{signal:ctl.signal}));
        // Validate before headers so malformed/auth/session errors remain ordinary HTTP errors.
        string(input.text??input.said,'text');input.session_id=runtime.session(input,principal);
        requireValue(!runtime.busy.has(input.session_id),'Session has an active turn',409);
        res.writeHead(200,{'content-type':'application/x-ndjson','x-accel-buffering':'no'});
        const heartbeat=setInterval(()=>{if(!res.destroyed)res.write('\n');},10000);
        const send=event=>{if(!res.destroyed)res.write(JSON.stringify(event)+'\n');};
        try {
          await runtime.turn(input,principal,{signal:ctl.signal,emit:event=>{
            if(event.type==='done'&&input.channel==='voice'&&event.text)send({type:'sentence',text:event.text});
            send(event);
          }});
        } catch(e) {send({type:'error',error:e.code||'turn_failed',say:'The request did not finish. Check Core settings or try again.'});}
        finally {clearInterval(heartbeat);res.end();}return;
      }
      const cancel=/^\/v1\/sessions\/([^/]+)\/cancel$/.exec(path);
      if(cancel&&method==='POST'){runtime.cancel(cancel[1],principal);return json(res,{cancelled:true});}
      if(path==='/v1/memories'&&method==='GET')return json(res,{memories:store.memories(url.searchParams.get('q')||'')});
      if(path==='/v1/memories'&&method==='POST'){const input=await jsonBody(req);fields(input,['title','body']);return json(res,store.remember(string(input.title,'title',200),string(input.body,'body',8000),principal.id),201);}
      const memory=/^\/v1\/memories\/([^/]+)$/.exec(path);
      if(memory&&method==='DELETE'){owner(principal);store.db.prepare('DELETE FROM memories WHERE id=?').run(memory[1]);store.audit(principal.id,'memory.deleted',memory[1]);return json(res,{deleted:true});}
      if(path==='/v1/home/states'&&method==='GET')return json(res,{states:await home.states(ctl.signal)});
      if(path==='/v1/routines'&&method==='GET')return json(res,{routines:store.routines()});
      if(path==='/v1/routines'&&method==='POST')return json(res,routines.propose(await jsonBody(req),principal),201);
      const routine=/^\/v1\/routines\/([^/]+)(?:\/(test|approve|pause|run))?$/.exec(path);
      if(routine){
        const [,key,act]=routine;
        if(method==='GET'&&!act)return json(res,{routine:store.routine(key),runs:store.runs(key)});
        if(method==='POST'&&act){
          const input=await jsonBody(req);
          if(act==='approve'){fields(input,['revision','digest']);return json(res,routines.approve(key,input.revision,input.digest,principal));}
          fields(input,[]);
          if(act==='test')return json(res,await routines.test(key,ctl.signal));
          if(act==='pause')return json(res,routines.pause(key,principal));
          if(act==='run')return json(res,await routines.run(key,principal,ctl.signal));
        }
      }
      if(path==='/v1/audio/transcriptions'&&method==='POST'){const type=req.headers['content-type']?.split(';')[0];return json(res,await providers.transcribe(await body(req,16*1024*1024),type,ctl.signal));}
      if(path==='/v1/audio/speech'&&method==='POST'){const input=await jsonBody(req);fields(input,['text']);const wav=await providers.speak(string(input.text,'text',4000),ctl.signal);res.writeHead(200,{'content-type':'audio/wav'});return res.end(wav);}
      if(path==='/v1/audit'&&method==='GET'){owner(principal);return json(res,{events:store.db.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT 100').all()});}
      throw new CoreError(404,'not_found');
    } catch(e) {
      if(!res.headersSent)json(res,{error:e.code||'internal_error',message:e instanceof CoreError?e.message:'Request failed. Check configuration.'},e.status||500);
      else if(!res.writableEnded)res.end();
    }
  });
  server.requestTimeout=30000;server.headersTimeout=10000;
  let timer;
  return {...core,server,async listen(){await new Promise((ok,no)=>{server.once('error',no);server.listen(config.port,config.host,ok);});timer=setInterval(()=>routines.tick(),15000);timer.unref();return server.address();},async close(){clearInterval(timer);for(const ctl of requests)ctl.abort();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));while(runtime.busy.size||extensionBusy.size||routines.busy.size)await new Promise(r=>setTimeout(r,10));store.close();}};
}
