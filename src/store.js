import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID, randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { CoreError, requireValue } from './errors.js';

export const id = () => randomUUID();
export const hash = value => createHash('sha256').update(value).digest('hex');
const json = value => JSON.stringify(value);
const parse = value => JSON.parse(value);
export class Store {
  constructor(dir) {
    mkdirSync(dir, {recursive:true, mode:0o700}); chmodSync(dir, 0o700);
    this.db = new DatabaseSync(join(dir, 'core.sqlite'));
    chmodSync(join(dir, 'core.sqlite'), 0o600);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS clients (id TEXT PRIMARY KEY, name TEXT NOT NULL, token_hash TEXT UNIQUE NOT NULL, role TEXT NOT NULL, revoked INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, principal TEXT NOT NULL, created TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS turns (id INTEGER PRIMARY KEY, session TEXT REFERENCES sessions(id), messages TEXT NOT NULL, created TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS memories (id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, author TEXT NOT NULL, updated TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS routines (id TEXT PRIMARY KEY, document TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, routine TEXT NOT NULL, slot TEXT, state TEXT NOT NULL, detail TEXT NOT NULL, created TEXT NOT NULL, UNIQUE(routine,slot));
      CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, principal TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL, created TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS extension_state (session TEXT PRIMARY KEY REFERENCES sessions(id), value TEXT NOT NULL);
    `);
    const version = this.get('schema');
    requireValue(version === null || version === 1, 'Unsupported database schema');
    this.set('schema', 1);
    this.db.prepare("UPDATE runs SET state='interrupted', detail=? WHERE state='running'").run(json({message:'Process stopped; actions may have happened. No automatic retry.'}));
  }
  get(key) { const r=this.db.prepare('SELECT value FROM meta WHERE key=?').get(key); return r ? parse(r.value) : null; }
  set(key,value) { this.db.prepare('INSERT OR REPLACE INTO meta VALUES (?,?)').run(key,json(value)); }
  audit(who,action,target='') { this.db.prepare('INSERT INTO audit(principal,action,target,created) VALUES (?,?,?,?)').run(who,action,target,new Date().toISOString()); }
  authenticate(token, config) {
    const equal = (a,b) => timingSafeEqual(Buffer.from(hash(a)),Buffer.from(hash(b)));
    if (token && equal(token,config.ownerToken)) return {id:'owner',role:'owner'};
    if (config.bridgeToken && token && equal(token,config.bridgeToken)) return {id:'bridge',role:'bridge'};
    const row=this.db.prepare('SELECT id,role FROM clients WHERE token_hash=? AND revoked=0').get(hash(token || ''));
    if (!row) throw new CoreError(401,'unauthorized');
    return {...row};
  }
  client(name) {
    const token=randomBytes(32).toString('base64url'), key=id();
    this.db.prepare('INSERT INTO clients(id,name,token_hash,role) VALUES (?,?,?,?)').run(key,name,hash(token),'member');
    return {id:key,name,token,role:'member'};
  }
  session(key,principal) {
    if (!key) { key=id(); this.db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(key,principal,new Date().toISOString()); return key; }
    const found=this.db.prepare('SELECT * FROM sessions WHERE id=?').get(key);
    if (!found || found.principal !== principal) throw new CoreError(404,'session_not_found');
    return key;
  }
  history(session) {
    const rows=this.db.prepare('SELECT messages FROM turns WHERE session=? ORDER BY id DESC LIMIT 12').all(session).reverse();
    // Retain whole turns, so tool calls and their responses cannot be separated.
    let size=0; return rows.reverse().filter(r => (size+=r.messages.length)<=48000).reverse().flatMap(r=>parse(r.messages));
  }
  keep(session,messages) {
    const safe=messages.map(({reasoning_content,...m})=>m);
    this.db.prepare('INSERT INTO turns(session,messages,created) VALUES (?,?,?)').run(session,json(safe),new Date().toISOString());
  }
  memories(query='') {
    const words=query.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
    return this.db.prepare('SELECT * FROM memories ORDER BY updated DESC LIMIT 1000').all()
      .map(m=>({...m,score:words.reduce((n,w)=>n+(m.title+' '+m.body).toLowerCase().includes(w),0)}))
      .filter(m=>!words.length||m.score>0).sort((a,b)=>b.score-a.score).slice(0,30);
  }
  remember(title,body,author,key=id()) {
    this.db.prepare('INSERT OR REPLACE INTO memories VALUES (?,?,?,?,?)').run(key,title,body,author,new Date().toISOString());
    this.audit(author,'memory.saved',key); return {id:key,title,body};
  }
  routine(key) { const r=this.db.prepare('SELECT document FROM routines WHERE id=?').get(key); if(!r)throw new CoreError(404,'routine_not_found');return parse(r.document); }
  routines() { return this.db.prepare('SELECT document FROM routines').all().map(r=>parse(r.document)); }
  saveRoutine(r) { this.db.prepare('INSERT OR REPLACE INTO routines VALUES (?,?)').run(r.id,json(r)); return r; }
  runs(key) { return this.db.prepare('SELECT * FROM runs WHERE routine=? ORDER BY created DESC LIMIT 30').all(key).map(r=>({...r,detail:parse(r.detail)})); }
  close() { this.db.close(); }
}
