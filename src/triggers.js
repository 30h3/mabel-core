import {fields, requireValue, string} from './errors.js';

const DAYS = ['mon','tue','wed','thu','fri','sat','sun'];
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const text = {type:'string'};
const state = {type:'string',minLength:1,maxLength:64};
const time = {type:'string',pattern:CLOCK.source};

// Tool schemas are hints. Check each kind's exact fields and permissions below,
// including for proposals arriving directly through the HTTP API.
export const scheduleSchema = {
  type:'object', additionalProperties:false, required:['kind'],
  description:'manual, every (minutes), daily (timezone and either time or at, optional days), or state (entity_id, optional from and to).',
  properties:{
    kind:{type:'string',enum:['manual','daily','every','state']},
    time, timezone:text, at:{type:'array',items:time,minItems:1,maxItems:24},
    days:{type:'array',items:{type:'string',enum:DAYS},minItems:1,maxItems:7},
    minutes:{type:'integer',minimum:1,maximum:1440},
    entity_id:text, from:state, to:state
  }
};
export const conditionsSchema = {
  type:'array', maxItems:12,
  description:'All specified Home Assistant states must match when execution begins.',
  items:{type:'object',additionalProperties:false,required:['entity_id','state'],properties:{entity_id:text,state}}
};

function entity(value, settings) {
  const key = string(value,'entity_id',200);
  requireValue(/^[a-z_]+\.[a-z0-9_]+$/.test(key),'Invalid entity ID');
  requireValue(settings.entities.includes(key),'Entity is not allowed by the owner',403);
  return key;
}

function reading(value) {
  const result = string(value,'state',64);
  requireValue(!['unknown','unavailable'].includes(result),'Expected a known state');
  return result;
}

export function conditions(input=[], settings) {
  requireValue(Array.isArray(input) && input.length <= 12,'Expected up to 12 conditions');
  const seen = new Set();
  return input.map(item => {
    fields(item,['entity_id','state']);
    const entity_id = entity(item.entity_id,settings);
    requireValue(!seen.has(entity_id),'Provide one condition per entity');
    seen.add(entity_id);
    return {entity_id,state:reading(item.state)};
  });
}

export function schedule(value={kind:'manual'}, settings) {
  const kind = value?.kind;
  if (kind === 'manual') {
    fields(value,['kind']);
    return {kind};
  }
  if (kind === 'every') {
    fields(value,['kind','minutes']);
    const {minutes} = value;
    requireValue(Number.isInteger(minutes) && minutes >= 1 && minutes <= 1440,'Expected 1–1440 minutes');
    return {kind,minutes};
  }
  if (kind === 'state') {
    fields(value,['kind','entity_id','from','to']);
    const result = {kind,entity_id:entity(value.entity_id,settings)};
    if (value.from !== undefined) result.from = reading(value.from);
    if (value.to !== undefined) result.to = reading(value.to);
    requireValue(!result.from || result.from !== result.to,'A transition needs different states');
    return result;
  }
  requireValue(kind === 'daily','Schedule must be manual, daily, every or state');
  fields(value,['kind','time','at','timezone','days']);
  requireValue((value.time === undefined) !== (value.at === undefined),'Specify either time or at');
  const times = value.at === undefined ? [value.time] : value.at;
  requireValue(Array.isArray(times) && times.length >= 1 && times.length <= 24 &&
    times.every(t => typeof t === 'string' && CLOCK.test(t)),'Expected 1–24 HH:MM times');
  const timezone = string(value.timezone,'timezone',80);
  try { new Intl.DateTimeFormat('en',{timeZone:timezone}); }
  catch { requireValue(false,'Invalid timezone'); }
  // Retain the original single-time shape and property order for signed revisions.
  const result = value.at === undefined ? {kind,time:value.time,timezone} : {kind,at:[...new Set(times)].sort(),timezone};
  if (value.days !== undefined) {
    const {days} = value;
    requireValue(Array.isArray(days) && days.length >= 1 && days.length <= 7 &&
      days.every(d => DAYS.includes(d)),'Expected weekdays from mon to sun');
    result.days = DAYS.filter(d => days.includes(d));
  }
  return result;
}

// Each slot is unique per routine. Never replay a backlog after downtime.
export function timedSlot({schedule:s,revision,approval}, now) {
  if (s.kind === 'every') {
    const elapsed = now.getTime() - Date.parse(approval.at);
    const period = s.minutes * 60_000;
    if (elapsed >= period && elapsed % period < 60_000)
      return 'every/' + approval.at + '/' + Math.floor(elapsed / period) + '/' + revision;
    return null;
  }
  if (s.kind !== 'daily') return null;
  const formatter = new Intl.DateTimeFormat('en-US',{
    timeZone:s.timezone,year:'numeric',month:'2-digit',day:'2-digit',weekday:'short',
    hour:'2-digit',minute:'2-digit',hourCycle:'h23'
  });
  const p = Object.fromEntries(formatter.formatToParts(now).map(x => [x.type,x.value]));
  const clock = p.hour + ':' + p.minute;
  if (s.days && !s.days.includes(p.weekday.toLowerCase())) return null;
  if (!(s.at || [s.time]).includes(clock)) return null;
  // The original daily key also collapses a repeated hour at the end of DST.
  return [p.year,p.month,p.day].join('-') + '/' + clock + '/' + revision;
}

export function knownState(states, entity_id) {
  const value = states.find(s => s.entity_id === entity_id)?.state;
  return typeof value === 'string' && value && !['unknown','unavailable'].includes(value) ? value : null;
}

export function transition({from,to}, previous, current) {
  return !!previous && !!current && previous !== current &&
    (!from || previous === from) && (!to || current === to);
}
