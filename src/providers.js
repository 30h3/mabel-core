import {readCompletion} from './stream.js';
import { CoreError, requireValue } from './errors.js';
import { written } from './policy.js';

export async function bounded(response, max = 2*1024*1024) {
  requireValue(response.ok, `Upstream returned HTTP ${response.status}`, 502);
  const reader=response.body.getReader(); let size=0; const chunks=[];
  try { for (;;) { const {value,done}=await reader.read(); if(done)break; size+=value.length; requireValue(size<=max,'Upstream response too large',502); chunks.push(value); } }
  finally { await reader.cancel().catch(()=>{}); reader.releaseLock(); }
  return Buffer.concat(chunks);
}
export const combinedSignal = (signal,ms=90000) => signal ? AbortSignal.any([signal,AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);
const auth = key => key ? {authorization:`Bearer ${key}`} : {};
export class Providers {
  constructor(settings,fetchImpl=fetch) { this.settings=settings; this.fetch=fetchImpl; }
  async complete(messages,tools,{onText=()=>{},onCall=()=>{},onArgs=()=>{},choice='auto',signal,think}={}) {
    const s=this.settings();
    if(!s.providerUrl||!s.model)throw new CoreError(503,'model_not_configured','Configure a model URL and model name in Settings.');
    const response=await this.fetch(s.providerUrl+'/chat/completions',{
      method:'POST',redirect:'error',signal:combinedSignal(signal),headers:{'content-type':'application/json',...auth(s.providerKey)},
      body:JSON.stringify({model:s.model,messages,...(tools.length?{tools,tool_choice:choice}:{}),
        stream:s.stream===true,max_tokens:2048,
        ...(s.thinkingOption&&typeof think==='boolean'?{chat_template_kwargs:{enable_thinking:think}}:{})}),
    });
    const streamed=response.headers.get('content-type')?.includes('text/event-stream');
    const body=streamed?await readCompletion(response,onText):JSON.parse((await bounded(response)).toString());
    const message=body.choices?.[0]?.message;
    requireValue(message && (typeof message.content==='string'||Array.isArray(message.tool_calls)), 'Invalid model response',502);
    const content=written(message.content || '');
    const calls=(message.tool_calls||[]).map((c,i)=>{
      let args, broken=false;
      try { args=JSON.parse(c.function.arguments); if(!args||typeof args!=='object'||Array.isArray(args))broken=true; } catch {args={};broken=true;}
      return {id:c.id||`call_${i}`,name:String(c.function?.name||''),args,broken};
    });
    if(content&&!streamed)onText(content);
    for(const c of calls){onCall(c.name);onArgs(c.name,c.args);}
    return {content,calls,finish:body.choices[0].finish_reason};
  }
  async transcribe(bytes,type,signal) {
    const s=this.settings(); if(!s.sttUrl||!s.sttModel)throw new CoreError(503,'stt_not_configured');
    const form=new FormData(); const ext={'audio/wav':'wav','audio/webm':'webm','audio/ogg':'ogg','audio/mp4':'mp4'}[type];
    requireValue(ext,'Supported audio types: WAV, WebM, Ogg, MP4');
    form.set('file',new Blob([bytes],{type}),`speech.${ext}`);form.set('model',s.sttModel);
    const r=await this.fetch(s.sttUrl+'/audio/transcriptions',{method:'POST',redirect:'error',headers:auth(s.sttKey),body:form,signal:combinedSignal(signal)});
    const out=JSON.parse((await bounded(r,256000)).toString());requireValue(typeof out.text==='string','Invalid transcription',502);return {text:out.text};
  }
  async speak(text,signal) {
    const s=this.settings();if(!s.ttsUrl||!s.ttsModel||!s.ttsVoice)throw new CoreError(503,'tts_not_configured');
    const r=await this.fetch(s.ttsUrl+'/audio/speech',{method:'POST',redirect:'error',headers:{'content-type':'application/json',...auth(s.ttsKey)},body:JSON.stringify({model:s.ttsModel,voice:s.ttsVoice,input:text,response_format:'wav'}),signal:combinedSignal(signal)});
    return bounded(r,16*1024*1024);
  }
}
