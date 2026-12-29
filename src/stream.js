// Bounded OpenAI-compatible SSE. Only completed tool arguments reach execution.
import {requireValue} from './errors.js';
import {written} from './policy.js';

export async function readCompletion(response,onText) {
  requireValue(response.ok && response.body, 'Invalid model stream',502);
  let size=0, buffer='', content='', shown='', finish=null, done=false, events=0;
  const calls=new Map(), decoder=new TextDecoder(), reader=response.body.getReader();
  function display(final=false) {
    // Hold a possible split tag. Never stream provider reasoning or tool markup.
    const safe=written(final ? content : content.replace(/<[^>]*$/,''));
    if (safe.startsWith(shown) && safe.length>shown.length) {
      onText(safe.slice(shown.length));
      shown=safe;
    }
  }
  function line(raw) {
    if(!raw.startsWith('data:')||done)return;
    const data=raw.slice(5).trim();
    if(!data)return;
    if(data==='[DONE]'){done=true;return;}
    requireValue(++events<=20000,'Too many stream events',502);
    const part=JSON.parse(data);
    requireValue(!part.error,'Model stream failed',502);
    const choice=part.choices?.[0];
    if(!choice)return;
    const delta=choice.delta||{};
    if(typeof delta.content==='string'){
      content+=delta.content;
      requireValue(content.length<=128000,'Response too long',502);
      display();
    }
    for (const patch of delta.tool_calls||[]) {
      const index=patch.index??0;
      requireValue(Number.isInteger(index)&&index>=0&&index<16,'Invalid tool index',502);
      const call=calls.get(index)||{id:'',type:'function',function:{name:'',arguments:''}};
      if(patch.id)call.id=patch.id;
      call.function.name+=patch.function?.name||'';
      call.function.arguments+=patch.function?.arguments||'';
      calls.set(index,call);
    }
    if(choice.finish_reason)finish=choice.finish_reason;
  }
  try{
    while(!done){
      const part=await reader.read();
      if(part.done){line(buffer+decoder.decode());break;}
      size+=part.value.length;
      requireValue(size<=2*1024*1024,'Upstream response too large',502);
      buffer+=decoder.decode(part.value,{stream:true});
      let end;
      while((end=buffer.indexOf('\n'))!==-1){
        line(buffer.slice(0,end));
        buffer=buffer.slice(end+1);
      }
    }
  } finally { await reader.cancel().catch(()=>{});reader.releaseLock(); }
  requireValue(events>0 && (done||finish),'Incomplete model stream',502);
  requireValue(!calls.size||['stop','tool_calls'].includes(finish),'Incomplete tool calls',502);
  display(true);
  return {choices:[{message:{content,tool_calls:[...calls].sort(([a],[b])=>a-b).map(([,call])=>call)},finish_reason:finish}]};
}
