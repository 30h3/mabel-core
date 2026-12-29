// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// https://polyformproject.org/licenses/noncommercial/1.0.0
// CORE_CLIENT_TOKEN is a member token created by the owner, not an account credential.
const base=process.env.CORE_URL || 'http://127.0.0.1:8137';
const token=process.env.CORE_CLIENT_TOKEN;
if(!token)throw new Error('Set CORE_CLIENT_TOKEN to your client token.');
async function turn(text,session_id) {
  const response=await fetch(base+'/v1/turns',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({text,...(session_id?{session_id}:{})})});
  if(!response.ok)throw new Error(`Core returned HTTP ${response.status}`);
  return response.json();
}
const first=await turn(process.argv[2] || 'What lighting do we prefer?');
console.log(first.text);
console.log('Session:',first.session_id);
