import { bounded,combinedSignal } from './providers.js';
import { CoreError,requireValue,fields,string,object } from './errors.js';

const SERVICES = new Set(['light.turn_on','light.turn_off','switch.turn_on','switch.turn_off','input_boolean.turn_on','input_boolean.turn_off','fan.turn_on','fan.turn_off','scene.turn_on','climate.set_temperature']);
export function action(input,settings) {
  fields(input,['service','entity_id','data']);
  const service=string(input.service,'service',80), entity_id=string(input.entity_id,'entity_id',120);
  requireValue(SERVICES.has(service),'Unsupported service');
  requireValue(/^[a-z_]+\.[a-z0-9_]+$/.test(entity_id) && service.split('.')[0]===entity_id.split('.')[0],'Service and entity domains must match');
  requireValue(settings.entities.includes(entity_id),'Entity is not allowed by the owner',403);
  const data=input.data ?? {};requireValue(object(data),'Action data must be an object');
  const keys=service==='light.turn_on'?['brightness_pct','color_temp_kelvin']:service==='climate.set_temperature'?['temperature']:[];
  fields(data,keys);
  for(const [k,v] of Object.entries(data)) {
    requireValue(typeof v==='number' && Number.isFinite(v),'Action values must be finite numbers');
    const [low,high]=k==='brightness_pct'?[0,100]:k==='color_temp_kelvin'?[1500,10000]:[-30,120];
    requireValue(v>=low&&v<=high,`Invalid ${k}`);
  }
  if(service==='climate.set_temperature')requireValue(Object.hasOwn(data,'temperature'),'Temperature is required');
  return {service,entity_id,data};
}
export class Home {
  constructor(settings,fetchImpl=fetch) {this.settings=settings;this.fetch=fetchImpl;}
  async request(path,body,signal) {
    const s=this.settings();if(!s.haUrl||!s.haToken)throw new CoreError(503,'home_not_configured');
    const r=await this.fetch(s.haUrl+'/api/'+path,{method:body===undefined?'GET':'POST',redirect:'error',headers:{authorization:`Bearer ${s.haToken}`,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:combinedSignal(signal,15000)});
    return JSON.parse((await bounded(r)).toString());
  }
  async states(signal) {
    const all=await this.request('states',undefined,signal);requireValue(Array.isArray(all),'Invalid Home Assistant states',502);
    const allow=this.settings().entities;
    return all.filter(x=>allow.includes(x.entity_id)).map(x=>({entity_id:x.entity_id,state:x.state,name:String(x.attributes?.friendly_name||x.entity_id).slice(0,200)}));
  }
  async validate(actions,signal) {
    const plan=actions.map(a=>action(a,this.settings()));
    const [states,services]=await Promise.all([this.states(signal),this.request('services',undefined,signal)]);
    requireValue(Array.isArray(services),'Invalid Home Assistant services',502);
    for(const step of plan) {
      requireValue(states.some(s=>s.entity_id===step.entity_id && !['unavailable','unknown'].includes(s.state)),`Entity is unavailable: ${step.entity_id}`);
      const [domain,name]=step.service.split('.');requireValue(services.some(s=>s.domain===domain && Object.hasOwn(s.services || {},name)),`Service is unavailable: ${step.service}`);
    }
    return plan;
  }
  async act(input,signal) {
    const step=action(input,this.settings());await this.request('services/'+step.service.replace('.','/'),{...step.data,entity_id:step.entity_id},signal);
    return {done:true,action:step};
  }
}
