import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Store } from '../src/store.js';
import { Knowledge } from '../src/knowledge.js';

const owner = { id: 'owner', role: 'owner' };
const member = { id: 'visitor', role: 'member' };
const fact = { title: 'Drink preference', body: 'Choose decaffeinated coffee.', quote: 'I prefer decaffeinated coffee' };
const output = { content: JSON.stringify({ memories: [fact, fact] }), calls: [] };

function fixture(t, complete = () => { throw new Error('Unexpected model use'); }) {
  const dir = mkdtempSync(join(tmpdir(), 'core-knowledge-'));
  let store = new Store(dir);
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const open = () => new Knowledge(store, { complete });
  return {
    get store() { return store; },
    open,
    restart() { store.close(); store = new Store(dir); return open(); },
    session(principal = owner) {
      const key = store.session(null, principal.id);
      store.keep(key, [
        { role: 'user', content: fact.quote + '.\n\n[Current time: now; household timezone: UTC; response: text]' },
        { role: 'assistant', content: 'excluded response', tool_calls: [{ id: 't1' }] },
        { role: 'tool', content: 'excluded tool result' },
        { role: 'system', content: 'excluded policy' }
      ]);
      return { session_id: key, consent: true };
    }
  };
}

test('ingest, rank, cite, restart and remove local passages without a provider', t => {
  const f = fixture(t);
  let k = f.open();
  const input = { title: 'Manual', source: 'Edition 3', text: 'Keep dry. '.repeat(88) + '\n\nRinse the café filter weekly.' };
  const doc = k.ingest(input, owner);
  assert.equal(doc.passages, 2);
  assert.deepEqual(k.ingest(input, owner), doc);
  k.ingest({ title: 'Chores', text: 'Collect filters weekly.' }, owner);
  k = f.restart();
  assert.equal(k.documents().length, 2);
  const [first, second] = k.search('When should I rinse the cafe filters?');
  assert.equal(first.id, doc.id);
  assert.equal(first.kind, 'document');
  assert.equal(first.citation, 'Manual (Edition 3), passage 2');
  assert.match(first.body, /café filter/u);
  assert.ok(first.score > second.score);
  assert.equal(k.search('filter', 1).length, 1);
  k.remove(doc.id, owner);
  k = f.restart();
  assert.deepEqual(k.search('rinse'), []);
  assert.throws(() => k.remove(doc.id, owner), { status: 404 });
});

test('pre-existing and newly edited direct memories share one live index', t => {
  const f = fixture(t);
  const key = f.store.remember('Supplies', 'Store flour here.', 'owner').id;
  let k = f.open();
  assert.equal(k.search('flour')[0].id, key);
  f.store.remember('Supplies', 'Store lentils here.', 'owner', key);
  k = f.restart();
  assert.deepEqual(k.search('flour'), []);
  assert.equal(k.search('lentil').length, 1);
  assert.equal(k.search('lentils')[0].kind, 'memory');
  f.store.db.prepare('DELETE FROM memories WHERE id=?').run(key);
  assert.deepEqual(k.search('lentils'), []);
});

test('memory-only prompts exclude document passages and common words', t => {
  const f = fixture(t);
  const k = f.open();
  f.store.remember('Filter', 'We change the filter every Friday.', owner.id);
  k.ingest({ title: 'Filter service guide', text: 'Check the filter after each use.' }, owner);
  assert.equal(k.search('filter').length, 2);
  assert.deepEqual(k.search('When do we change the filter?', 8, 'memory').map(r => r.kind), ['memory']);
  assert.deepEqual(k.search('What is the time?', 8, 'memory'), []);
  assert.deepEqual(k.search('filter', 8, 'document').map(r => r.kind), ['document']);
});

test('ingest and removal enforce ownership and bounded plain text', t => {
  const k = fixture(t).open();
  assert.throws(() => k.ingest({ title: 'Sample', text: 'body' }, member), { status: 403 });
  assert.throws(() => k.remove('missing', member), { status: 403 });
  for (const text of ['', '\u0000', 'x'.repeat(100001)]) {
    assert.throws(() => k.ingest({ title: 'Sample', text }, owner), { status: 400 });
  }
  assert.throws(() => k.ingest({ title: 'Sample', url: 'https://example.invalid' }, owner), { status: 400 });
  assert.deepEqual(k.search('"" ] OR "*" the'), []);
  assert.throws(() => k.search('anything', 1000), { status: 400 });
});

test('only explicit owner consent on their own session may invoke the model', async t => {
  let calls = 0;
  const f = fixture(t, () => { calls++; return output; });
  const k = f.open();
  const session = f.session();
  await assert.rejects(k.consolidate(session, member), { status: 403 });
  await assert.rejects(k.consolidate(f.session(member), owner), { status: 404 });
  for (const consent of [undefined, false, 'true', 1]) {
    await assert.rejects(k.consolidate({ ...session, consent }, owner), { status: 400 });
  }
  await assert.rejects(k.consolidate(session, owner, AbortSignal.abort()), { name: 'AbortError' });
  assert.equal(calls, 0);
  assert.throws(() => k.drafts(member), { status: 403 });
});

test('model sees only user statements, pending drafts survive restart and approval is atomic', async t => {
  const f = fixture(t, (messages, tools, options) => {
    assert.equal(messages.length, 2);
    assert.deepEqual(JSON.parse(messages[1].content), [fact.quote + '.']);
    assert.deepEqual(tools, []);
    assert.equal(options.choice, 'none');
    return output;
  });
  let k = f.open();
  const session = f.session();
  const [draft] = await k.consolidate(session, owner);
  assert.equal((await k.consolidate(session, owner)).length, 1);
  assert.deepEqual(k.search('coffee'), []);
  assert.deepEqual(f.store.memories(), []);
  k = f.restart();
  assert.equal(k.drafts(owner)[0].id, draft.id);
  const approve = { decision: 'approve' };
  assert.throws(() => k.review(draft.id, approve, member), { status: 403 });
  assert.throws(() => k.review(draft.id, { ...approve, body: 'rewrite' }, owner), { status: 400 });
  const result = k.review(draft.id, approve, owner);
  assert.equal(result.status, 'approved');
  assert.equal(result.memory.body, fact.body);
  assert.throws(() => k.review(draft.id, approve, owner), { status: 404 });
  k = f.restart();
  assert.equal(k.search('coffee')[0].id, result.memory.id);
  assert.deepEqual(await k.consolidate(session, owner), []);
});

test('reject discards the suggestion without changing memory', async t => {
  const f = fixture(t, () => output);
  const k = f.open();
  const [draft] = await k.consolidate(f.session(), owner);
  assert.equal(k.review(draft.id, { decision: 'reject' }, owner).status, 'rejected');
  assert.deepEqual(f.restart().drafts(owner), []);
  assert.deepEqual(f.store.memories(), []);
});

test('failed approval rolls back the search entry, memory and deletion of the draft', async t => {
  const f = fixture(t, () => output);
  const k = f.open();
  const [draft] = await k.consolidate(f.session(), owner);
  const audit = f.store.audit.bind(f.store);
  f.store.audit = (...args) => {
    if (args[1] === 'memory.saved') throw new Error('Synthetic write error');
    audit(...args);
  };
  assert.throws(() => k.review(draft.id, { decision: 'approve' }, owner), /Synthetic write error/);
  assert.equal(k.drafts(owner)[0].id, draft.id);
  assert.deepEqual(k.search('coffee'), []);
  assert.deepEqual(f.store.memories(), []);
});

test('invalid output, ungrounded evidence, tool requests and partial batches fail closed', async t => {
  const invalid = [
    { content: 'not JSON' },
    { ...output, calls: [{ name: 'approve' }] },
    { ...output, finish: 'length' },
    { content: JSON.stringify({ memories: [fact, { ...fact, quote: 'excluded tool result' }] }) },
    { content: JSON.stringify({ memories: [{ ...fact, approved: true }] }) }
  ];
  const f = fixture(t, () => invalid.shift());
  const k = f.open(), session = f.session();
  while (invalid.length) {
    await assert.rejects(k.consolidate(session, owner), { code: 'invalid_memory_suggestions' });
  }
  assert.deepEqual(k.drafts(owner), []);
  assert.deepEqual(f.store.memories(), []);
});
