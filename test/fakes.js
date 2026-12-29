// Deterministic protocol fixtures, never a production model or real household.
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
export const fixture=JSON.parse(readFileSync(new URL('../demo/household.json',import.meta.url)));
export function scriptedModel(body) {
  const messages=body.messages,last=messages.at(-1),said=messages.findLast(x=>x.role==='user')?.content.toLowerCase()||'';
  const call=(name,args)=>({role:'assistant',content:'',tool_calls:[{id:'fixture-call',type:'function',function:{name,arguments:JSON.stringify(args)}}]});
  if(last.role==='tool') {
    const result=JSON.parse(last.content);
    if(result.notes)return {role:'assistant',content:result.notes.map(n=>n.body).join(' ')||'No household preference is saved.'};
    if(said.includes('run')&&Array.isArray(result)) {
      const one=result.find(r=>r.name==='Evening lights');return one?call('run_routine',{id:one.id}):{role:'assistant',content:'No routine found.'};
    }
    if(result.state==='succeeded')return {role:'assistant',content:'The approved evening lights routine ran successfully.'};
    return {role:'assistant',content:result.error||'Done.'};
  }
  if(said.includes('remember'))return call('remember',{title:'Evening lighting preference',body:'We prefer warm, dim lights in the evening.'});
  if(said.includes('create')&&said.includes('routine'))return call('propose_routine',fixture.routine);
  if(said.includes('run')&&said.includes('evening'))return call('list_routines',{});
  if(said.includes('prefer')||said.includes('remembered'))return call('recall',{query:'evening lighting'});
  return {role:'assistant',content:'Hello from the synthetic demo household.'};
}
export async function startFake({host='127.0.0.1',port=0,model=scriptedModel}={}) {
  const actions=[],calls=[],states=structuredClone(fixture.states);
  const server=createServer(async(req,res)=>{
    let raw='';for await(const chunk of req)raw+=chunk;
    const json=(value,status=200)=>{res.writeHead(status,{'content-type':'application/json'});res.end(JSON.stringify(value));};
    if(req.url==='/v1/chat/completions') {
      const body=JSON.parse(raw);calls.push(body);return json({choices:[{message:await model(body),finish_reason:'stop'}]});
    }
    if(req.url==='/v1/audio/transcriptions')return json({text:'What lighting do we prefer?'});
    if(req.url==='/v1/audio/speech'){res.writeHead(200,{'content-type':'audio/wav'});return res.end(Buffer.from('RIFFfixture-WAVE'));}
    if(req.url==='/api/states')return json(states);
    if(req.url==='/api/services')return json([{domain:'light',services:{turn_on:{},turn_off:{}}},{domain:'switch',services:{turn_on:{},turn_off:{}}}]);
    if(req.url?.startsWith('/api/services/')){
      const input=JSON.parse(raw);actions.push({path:req.url,body:input});const entity=states.find(s=>s.entity_id===input.entity_id);if(entity)entity.state=req.url.endsWith('turn_off')?'off':'on';return json([]);
    }
    return json({error:'not_found'},404);
  });
  await new Promise((ok,no)=>{server.once('error',no);server.listen(port,host,ok);});
  return {server,url:`http://127.0.0.1:${server.address().port}`,actions,calls,states,close:()=>new Promise(ok=>{server.closeAllConnections();server.close(ok);})};
}
