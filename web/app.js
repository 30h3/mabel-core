// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// https://polyformproject.org/licenses/noncommercial/1.0.0
const $=s=>document.querySelector(s),el=(tag,text)=>{const x=document.createElement(tag);if(text!==undefined)x.textContent=text;return x;};
let token=sessionStorage.getItem('core-token')||'',me=null,session=null,pending=null,recorder=null,recordingStream=null;
const notice=text=>{$('#notice').textContent=text;};
async function api(path,method='GET',data,signal) {
  const binary=data instanceof Blob;
  const r=await fetch('/v1'+path,{method,headers:{authorization:'Bearer '+token,...(data!==undefined?{'content-type':binary?data.type:'application/json'}:{})},body:data===undefined?undefined:binary?data:JSON.stringify(data),signal});
  if(!r.ok){let e;try{e=await r.json();}catch{}throw new Error(e?.message||e?.error||`HTTP ${r.status}`);}
  return r.headers.get('content-type')?.startsWith('audio/')?r.blob():r.json();
}
const safe=fn=>async event=>{event?.preventDefault();notice('');try{await fn(event);}catch(e){notice(e.name==='AbortError'?'Stopped.':e.message);}};
function button(label,action,danger=false){const b=el('button',label);b.type='button';b.classList.toggle('danger',danger);b.onclick=safe(action);return b;}
async function connect(){me=await api('/me');sessionStorage.setItem('core-token',token);$('#token').value='';$('#login').hidden=true;$('#workspace').hidden=false;$('#logout').hidden=false;$('#settings-tab').hidden=me.role!=='owner';$('#connection').textContent=`Connected · ${me.role}`;await timers();}
$('#login-form').onsubmit=safe(async()=>{token=$('#token').value.trim();await connect();});
$('#logout').onclick=()=>{pending?.abort();recorder?.stop();sessionStorage.removeItem('core-token');location.reload();};
async function page(name){for(const p of document.querySelectorAll('.page'))p.hidden=p.id!==name;for(const b of document.querySelectorAll('[data-page]')){if(b.dataset.page===name)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');}if(name==='memory')await Promise.all([memories(),library()]);if(name==='routines')await routines();if(name==='settings')await settings();}
for(const b of document.querySelectorAll('[data-page]'))b.onclick=safe(()=>page(b.dataset.page));
function message(who,text){const p=el('p',`${who}: ${text}`);$('#messages').append(p);p.scrollIntoView({block:'nearest'});return p;}
$('#chat-form').onsubmit=safe(async()=>{
  const text=$('#message').value.trim();if(!text||pending)return;message('You',text);$('#message').value='';$('#send').disabled=true;pending=new AbortController();
  try {
    const r=await api('/turns','POST',{text,...(session?{session_id:session}:{})},pending.signal);session=r.session_id;if(r.used?.includes('timer'))await timers();
    const p=message('Mabel',r.text||'(No reply needed)');
    if(r.text&&!r.used?.includes('search_mail'))p.append(button('Read aloud',async()=>{const blob=await api('/audio/speech','POST',{text:r.text.slice(0,4000)});const url=URL.createObjectURL(blob),audio=new Audio(url);audio.onended=()=>URL.revokeObjectURL(url);audio.onerror=()=>URL.revokeObjectURL(url);await audio.play();}));
  } finally {pending=null;$('#send').disabled=false;}
});
$('#stop').onclick=()=>pending?.abort();
$('#new-chat').onclick=()=>{pending?.abort();session=null;$('#messages').replaceChildren();};
$('#record').onclick=safe(async()=>{
  if(recorder){recorder.stop();return;}
  if(!navigator.mediaDevices?.getUserMedia)throw new Error('Recording needs HTTPS or localhost and a compatible browser.');
  const stream=await navigator.mediaDevices.getUserMedia({audio:true});recordingStream=stream;
  const type=['audio/webm','audio/ogg','audio/mp4'].find(t=>MediaRecorder.isTypeSupported(t));
  recorder=new MediaRecorder(stream,type?{mimeType:type}:undefined);const chunks=[];
  const timer=setTimeout(()=>recorder?.stop(),60000);
  recorder.ondataavailable=e=>chunks.push(e.data);
  recorder.onstop=safe(async()=>{clearTimeout(timer);stream.getTracks().forEach(t=>t.stop());recordingStream=null;const mediaType=recorder.mimeType.split(';')[0];recorder=null;$('#record').textContent='Record voice';notice('Transcribing…');const r=await api('/audio/transcriptions','POST',new Blob(chunks,{type:mediaType}));$('#message').value=r.text;notice('Review the transcription, then send it.');});
  recorder.start();$('#record').textContent='Stop recording';
});
addEventListener('pagehide',()=>recordingStream?.getTracks().forEach(t=>t.stop()));
async function memories(){const {memories}=await api('/memories');$('#memories').replaceChildren();for(const m of memories){const a=el('article');a.append(el('h3',m.title),el('p',m.body));if(me.role==='owner')a.append(button('Delete note',async()=>{await api('/memories/'+m.id,'DELETE');await page('memory');},true));$('#memories').append(a);}}
$('#memory-form').onsubmit=safe(async()=>{await api('/memories','POST',{title:$('#memory-title').value,body:$('#memory-body').value});$('#memory-form').reset();await memories();});
async function routines(){const {routines}=await api('/routines');$('#routine-list').replaceChildren();if(!routines.length)$('#routine-list').append(el('p','No routines yet. Create one through conversation.'));for(const r of routines){const a=el('article');a.append(el('h3',r.name),el('p',`${r.state} · revision ${r.revision}`),el('p',r.description),el('pre',JSON.stringify({schedule:r.schedule,conditions:r.conditions??[],actions:r.actions},null,2)));const controls=el('div');controls.className='actions';controls.append(button('Test without running',async()=>{await api(`/routines/${r.id}/test`,'POST',{});await page('routines');}));if(r.test?.digest===r.digest){a.append(el('p',r.test.conditions_met===false?'Dry-run passed. Conditions currently prevent execution.':'Dry-run passed. No devices were changed.'));if(me.role==='owner'&&r.state!=='approved')controls.append(button('Approve this revision',async()=>{await api(`/routines/${r.id}/approve`,'POST',{revision:r.revision,digest:r.digest});await page('routines');}));}if(r.state==='approved'){controls.append(button('Run now',async()=>{const out=await api(`/routines/${r.id}/run`,'POST',{});notice(out.state==='skipped'?'Skipped because conditions were not met.':out.state==='succeeded'?'Routine completed.':'Check recent runs for the outcome.');}));if(me.role==='owner')controls.append(button('Pause',async()=>{await api(`/routines/${r.id}/pause`,'POST',{});await page('routines');}));}controls.append(button('Show recent runs',async()=>{const detail=await api(`/routines/${r.id}`);a.append(el('pre',JSON.stringify(detail.runs,null,2)));}));a.append(controls);$('#routine-list').append(a);}}
$('#refresh-routines').onclick=safe(routines);
async function settings(){const values=await api('/settings');for(const input of $('#settings-form').elements){if(!input.name)continue;const v=values[input.name];input.value=Array.isArray(v)?v.join(', '):typeof v==='boolean'?'':v||'';if(typeof v==='boolean')input.placeholder=v?'Saved for this URL':'Not configured';}await clients();}
$('#settings-form').onsubmit=safe(async()=>{const data=Object.fromEntries(new FormData($('#settings-form')));data.entities=data.entities.split(',').map(x=>x.trim()).filter(Boolean);await api('/settings','PUT',data);notice('Settings saved.');await settings();});
async function clients(){const list=await api('/clients');$('#clients').replaceChildren();for(const c of list){const a=el('p',`${c.name} · ${c.revoked?'revoked':'active'} `);if(!c.revoked)a.append(button('Revoke',async()=>{await api('/clients/'+c.id,'DELETE');await clients();},true));$('#clients').append(a);}}
$('#client-form').onsubmit=safe(async()=>{const c=await api('/clients','POST',{name:$('#client-name').value});$('#client-token').textContent=`Copy this token now; it is shown only once: ${c.token}`;$('#client-form').reset();await clients();});
if(token)connect().catch(()=>{token='';sessionStorage.removeItem('core-token');notice('Sign in again.');});

async function library(){
  const owner=me.role==='owner';
  $('#library-owner').hidden=!owner;
  $('#suggest').disabled=!session;
  const {documents}=await api('/documents');
  $('#documents').replaceChildren();
  for(const doc of documents){
    const a=el('article');
    a.append(el('h3',doc.title),el('p',doc.source||'Household document'));
    if(owner)a.append(button('Delete document',async()=>{
      await api('/documents/'+doc.id,'DELETE');
      $('#passages').replaceChildren();
      await library();
    },true));
    $('#documents').append(a);
  }
  if(!owner)return;
  const {drafts}=await api('/memory-drafts');
  $('#drafts').replaceChildren();
  for(const d of drafts){
    const a=el('article');
    const decide=decision=>async()=>{
      await api('/memory-drafts/'+d.id,'POST',{decision});
      await page('memory');
    };
    a.append(el('h3',d.title),el('p',d.body),el('blockquote',d.quote),
      button('Save as a household memory',decide('approve')),button('Discard',decide('reject'),true));
    $('#drafts').append(a);
  }
}
$('#document-form').onsubmit=safe(async()=>{
  const source=$('#doc-source').value.trim();
  await api('/documents','POST',{title:$('#doc-title').value,text:$('#doc-text').value,...(source?{source}:{})});
  $('#document-form').reset();
  await library();
});
$('#search-form').onsubmit=safe(async()=>{
  const {passages}=await api('/search?q='+encodeURIComponent($('#query').value));
  $('#passages').replaceChildren();
  if(!passages.length)$('#passages').append(el('p','No matching passages.'));
  for(const hit of passages){
    const a=el('article');
    a.append(el('h3',hit.title),el('p',hit.body),el('small',hit.citation));
    $('#passages').append(a);
  }
});
$('#suggest').onclick=safe(async()=>{
  $('#suggest').disabled=true;
  try{
    const {drafts}=await api('/memory-drafts','POST',{session_id:session,consent:true});
    if(!drafts.length)notice('No new suggestions from this conversation.');
    await library();
  }finally{$('#suggest').disabled=!session;}
});
let timerRefresh;
async function timers(){
  clearTimeout(timerRefresh);
  if(!me)return;
  const {timers:items}=await api('/timers');
  const list=$('#timer-list');
  list.replaceChildren();
  let next=30000;
  for(const item of items){
    const due=new Date(item.due);
    const a=el('p',item.label+' · '+(item.expired?'Time is up':due.toLocaleString())+' ');
    a.append(button('Dismiss',async()=>{await api('/timers','POST',{action:'dismiss',id:item.id});await timers();}));
    list.append(a);
    if(!item.expired)next=Math.min(next,Math.max(500,item.due-Date.now()+200));
  }
  timerRefresh=setTimeout(()=>timers().catch(()=>notice('Could not refresh timers.')),next);
}
