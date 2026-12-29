import {id, hash} from './store.js';
import {requireValue, fields, string} from './errors.js';
import {action} from './home.js';
import {conditions, knownState, schedule, timedSlot, transition} from './triggers.js';

export {schedule};
const TICK = Symbol('scheduler');
const SCHEDULER = {id:'scheduler'};

export function digest(r) {
  // Existing manual and daily revisions had no conditions field.
  const plan = {name:r.name,description:r.description,schedule:r.schedule,actions:r.actions,revision:r.revision};
  if (r.conditions?.length) plan.conditions = r.conditions;
  return hash(JSON.stringify(plan));
}

function approved(r) {
  return r.state === 'approved' && r.approval?.digest === r.digest && r.digest === digest(r);
}

function checkAccess(r, settings) {
  const entities = (r.conditions || []).map(c => c.entity_id);
  if (r.schedule.kind === 'state') entities.push(r.schedule.entity_id);
  requireValue(entities.every(key => settings.entities.includes(key)),'Entity is not allowed by the owner',403);
  return entities;
}

export class Routines {
  constructor(store,home) {
    this.store = store;
    this.home = home;
    this.busy = new Set();
    this.observed = new Map();
  }

  propose(input,principal) {
    fields(input,['id','name','description','schedule','conditions','actions']);
    requireValue(Array.isArray(input.actions) && input.actions.length > 0 && input.actions.length <= 12,'A routine needs 1–12 actions');
    const previous = input.id ? this.store.routine(string(input.id,'id',200)) : null;
    requireValue(!previous || principal.role === 'owner' || previous.author === principal.id,'Only the author or owner can revise a routine',403);
    requireValue(!previous || !this.busy.has(previous.id),'Routine is running',409);
    const settings = this.home.settings();
    const r = {
      id:previous?.id || id(), revision:(previous?.revision || 0) + 1,
      name:string(input.name,'name',100), description:string(input.description,'description',2000),
      schedule:schedule(input.schedule,settings), conditions:conditions(input.conditions,settings),
      actions:input.actions.map(a => action(a,settings)),
      author:principal.id, state:'draft', test:null, approval:null, updated:new Date().toISOString()
    };
    r.digest = digest(r);
    this.observed.delete(r.id);
    this.store.audit(principal.id,'routine.proposed',r.id);
    return this.store.saveRoutine(r);
  }

  async checkStates(r,signal,observed) {
    const keys = checkAccess(r,this.home.settings());
    if (!keys.length) return null;
    const states = await this.home.states(signal);
    requireValue(keys.every(key => knownState(states,key)),'Trigger or condition entity is unavailable',409);
    if (observed && observed !== knownState(states,r.schedule.entity_id)) return 'trigger_state_changed';
    if (r.conditions?.some(c => knownState(states,c.entity_id) !== c.state)) return 'conditions_not_met';
    return null;
  }

  async test(key,signal) {
    const r = this.store.routine(key);
    const plan = await this.home.validate(r.actions,signal);
    const reason = await this.checkStates(r,signal);
    const current = this.store.routine(key);
    requireValue(current.digest === r.digest && digest(current) === r.digest,'Routine changed during test',409);
    current.test = {digest:r.digest,at:new Date().toISOString(),passed:true,mode:'dry_run',actions:plan,conditions_met:!reason};
    return this.store.saveRoutine(current);
  }

  approve(key,revision,expected,principal) {
    requireValue(principal.role === 'owner','owner_required',403);
    const r = this.store.routine(key);
    requireValue(r.revision === revision && r.digest === expected && digest(r) === expected,'Revision changed; review again',409);
    requireValue(r.test?.passed && r.test.digest === r.digest,'Test this revision first',409);
    checkAccess(r,this.home.settings());
    for (const step of r.actions) action(step,this.home.settings());
    if (approved(r)) return r;
    requireValue(!this.busy.has(key),'Routine is running',409);
    r.approval = {by:principal.id,at:new Date().toISOString(),digest:r.digest};
    r.state = 'approved';
    r.scheduled_failures = 0;
    this.observed.delete(key);
    this.store.audit(principal.id,'routine.approved',key);
    return this.store.saveRoutine(r);
  }

  pause(key,principal) {
    requireValue(principal.role === 'owner','owner_required',403);
    const r = this.store.routine(key);
    r.state = 'paused';
    this.observed.delete(key);
    this.store.audit(principal.id,'routine.paused',key);
    return this.store.saveRoutine(r);
  }

  scheduledResult(key,failed) {
    const r = this.store.routine(key);
    if (!failed && !r.scheduled_failures) return;
    r.scheduled_failures = failed ? (r.scheduled_failures || 0) + 1 : 0;
    if (r.scheduled_failures >= 3 && r.state === 'approved') {
      r.state = 'paused';
      this.observed.delete(key);
      this.store.audit(SCHEDULER.id,'routine.auto_paused',key);
    }
    this.store.saveRoutine(r);
  }

  async run(key,principal,signal,slot=null,observed=null) {
    const r = this.store.routine(key);
    requireValue(approved(r),'Routine needs owner approval',409);
    requireValue(!this.busy.has(key),'Routine is already running',409);
    const timeout = AbortSignal.timeout(120000);
    signal = signal ? AbortSignal.any([signal,timeout]) : timeout;
    signal.throwIfAborted();
    const runId = id();
    const result = this.store.db.prepare(
      "INSERT INTO runs VALUES (?,?,?,?,?,?) ON CONFLICT(routine,slot) DO NOTHING"
    ).run(runId,key,slot,'running','[]',new Date().toISOString());
    if (!result.changes) return {skipped:true};
    this.busy.add(key);
    const done = [];
    try {
      await this.home.validate(r.actions,signal);
      const reason = await this.checkStates(r,signal,observed);
      if (reason) {
        this.store.db.prepare("UPDATE runs SET state='skipped', detail=? WHERE id=?").run(JSON.stringify({reason}),runId);
        this.store.audit(principal.id,'routine.skipped',key);
        return {run_id:runId,state:'skipped',reason,actions:[]};
      }
      for (const step of r.actions) {
        signal.throwIfAborted();
        const current = this.store.routine(key);
        requireValue(approved(current) && current.digest === r.digest,'Routine changed or paused while running',409);
        checkAccess(current,this.home.settings());
        done.push(await this.home.act(step,signal));
        this.store.db.prepare('UPDATE runs SET detail=? WHERE id=?').run(JSON.stringify(done),runId);
      }
      this.store.db.prepare("UPDATE runs SET state='succeeded' WHERE id=?").run(runId);
      if (slot) this.scheduledResult(key,false);
      this.store.audit(principal.id,'routine.ran',key);
      return {run_id:runId,state:'succeeded',actions:done};
    } catch (e) {
      const detail = {completed:done,message:'Execution stopped. An unconfirmed action may have happened; review before retrying.'};
      this.store.db.prepare("UPDATE runs SET state='failed', detail=? WHERE id=?").run(JSON.stringify(detail),runId);
      if (slot) this.scheduledResult(key,true);
      throw e;
    } finally { this.busy.delete(key); }
  }

  async tick(now=new Date()) {
    // Also count polling as busy so shutdown never closes SQLite mid-tick.
    if (this.busy.has(TICK)) return;
    this.busy.add(TICK);
    try {
      const routines = this.store.routines().filter(r => r.schedule.kind !== 'manual' && approved(r));
      let states = [];
      if (routines.some(r => r.schedule.kind === 'state')) {
        // A gap invalidates the sample. First valid readings after startup,
        // downtime, pause or a failed poll only establish a new baseline.
        try { states = await this.home.states(AbortSignal.timeout(10000)); }
        catch { this.observed.clear(); }
      }
      for (const r of routines) {
        const current = this.store.routine(r.id);
        if (!approved(current) || current.digest !== r.digest || current.approval.at !== r.approval.at) continue;
        let slot, observed;
        if (r.schedule.kind === 'state') {
          const previous = this.observed.get(r.id);
          observed = knownState(states,r.schedule.entity_id);
          this.observed.set(r.id,observed);
          if (!transition(r.schedule,previous,observed)) continue;
          slot = 'state/' + now.getTime() + '/' + r.revision;
        } else {
          slot = timedSlot(r,now);
          if (!slot) continue;
        }
        try { await this.run(r.id,SCHEDULER,undefined,slot,observed); }
        catch { /* Failed attempts are recorded. Do not repeat uncertain effects. */ }
      }
    } finally { this.busy.delete(TICK); }
  }
}
