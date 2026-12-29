// Timers belong to a client. Polling reads the clock instead of relying on an in-memory timeout.
import {fields, requireValue, string} from './errors.js';
import {id} from './store.js';

export class Timers {
  constructor(store) {
    this.store=store;
    store.db.exec('CREATE TABLE IF NOT EXISTS timers (id TEXT PRIMARY KEY, principal TEXT NOT NULL, label TEXT NOT NULL, due INTEGER NOT NULL)');
  }
  call(input,principal,now=Date.now()) {
    fields(input,['action','seconds','label','id']);
    const db=this.store.db;
    if(input.action==='start'){
      fields(input,['action','seconds','label']);
      const seconds=input.seconds;
      requireValue(Number.isSafeInteger(seconds)&&seconds>=1&&seconds<=604800,'Choose one second through seven days');
      const label=string(input.label??'Timer','label',100);
      requireValue(db.prepare('SELECT COUNT(*) AS count FROM timers WHERE principal=?').get(principal.id).count<64,'Dismiss old timers before adding more');
      const timer={id:id(),label,due:now+seconds*1000};
      db.prepare('INSERT INTO timers VALUES (?,?,?,?)').run(timer.id,principal.id,label,timer.due);
      return timer;
    }
    if(input.action==='dismiss'){
      fields(input,['action','id']);
      const result=db.prepare('DELETE FROM timers WHERE principal=? AND id=?').run(principal.id,string(input.id,'id',100));
      requireValue(result.changes===1,'Timer not found',404);
      return {dismissed:true};
    }
    fields(input,['action']);
    requireValue(input.action==='list','Unknown timer action');
    return {timers:db.prepare('SELECT id,label,due FROM timers WHERE principal=? ORDER BY due').all(principal.id)
      .map(t=>({...t,expired:t.due<=now,remaining:Math.max(0,Math.ceil((t.due-now)/1000))}))};
  }
}

export async function weather(home,input,signal) {
  fields(input,['entity_id']);
  const allowed=home.settings().entities.filter(x=>x.startsWith('weather.'));
  const entity=input.entity_id??(allowed.length===1?allowed[0]:null);
  requireValue(allowed.includes(entity),'Choose a weather entity allowed by the owner',403);
  const observation=await home.request('states/'+encodeURIComponent(entity),undefined,signal);
  requireValue(observation.entity_id===entity,'Unexpected observation',502);
  const attributes={};
  for(const key of ['temperature','temperature_unit','humidity','pressure','pressure_unit','wind_speed','wind_speed_unit','wind_bearing','visibility','visibility_unit']){
    const value=observation.attributes?.[key];
    if(typeof value==='number'||typeof value==='string')attributes[key]=String(value).slice(0,80);
  }
  return {entity_id:entity,condition:String(observation.state).slice(0,100),...attributes};
}
