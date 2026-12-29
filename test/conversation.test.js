// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// https://polyformproject.org/licenses/noncommercial/1.0.0
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {runAgent} from '../src/agent.js';
import {History, cutShort, readyAnswer, fill, fastPath, written, toolText} from '../src/conversation.js';
import {LOCAL_TOOLS, calculate, localTools} from '../src/local-tools.js';
import {defaultPolicy} from '../src/policy.js';

test('history preserves complete tool exchanges, removes internal reasoning and expires context', () => {
  let now = 0;
  const history = new History({now: () => now, budget: 16, quietMs: 10});
  const first = {role: 'user', content: 'question'};
  const call = {role: 'assistant', reasoning_content: 'hidden', tool_calls: [{id: 'first'}]};
  const result = {role: 'tool', tool_call_id: 'first', content: '{"pending":"item"}'};
  const complete = [first, call, result];
  history.card = 'context';
  history.keep(complete);
  assert.equal(history.messages().length, 3);
  assert.ok(!('reasoning_content' in history.messages()[1]));
  assert.deepEqual(cutShort([first, call]), [first]);
  assert.deepEqual(cutShort([first, call, {...result, tool_call_id: 'wrong'}]), [first]);
  assert.equal(cutShort(complete, 'partial').at(-1).content, 'partial');
  now = 11;
  assert.deepEqual(history.messages(), []);
  assert.equal(history.card, null);
  history.remember([{role: 'system', content: 'ignored'}, first]);
  assert.deepEqual(history.messages(), [first]);
});

test('only complete direct answers are emitted, with bounded tool data and no inherited placeholders', async () => {
  assert.equal(readyAnswer([{result: {said: 'Hi.'}}, {result: {said: 'Hi.'}}]), 'Hi.');
  assert.equal(readyAnswer([{result: {said: 'Hi.'}}, {result: {}}]), null);
  assert.equal(fill('It is {time}', {time: 'noon'}, ['time']), 'It is noon.');
  assert.equal(fill('{constructor}', {}), null);
  assert.equal(toolText('abcdef', 3), 'abc…');
  assert.equal(written('<think>hidden</think>ok<tool_call>hidden'), 'ok');
  assert.equal(await fastPath('hi', async () => ({handled: true, speech: 'yes'})), 'yes');
  assert.equal(await fastPath('hi', async () => {throw new Error('offline');}), null);
  await assert.rejects(fastPath('hi', async () => {throw new DOMException('stopped', 'AbortError');}), {name: 'AbortError'});
});

test('bounded decimal parser handles precedence and rejects executable, non-finite and trailing input', () => {
  assert.equal(calculate(' 2 × (4 + .5) ÷ 3 '), 3);
  assert.equal(calculate('-2^2'), -4);
  assert.equal(calculate('2 ** 3 ^ 2'), 512);
  assert.equal(calculate('2^-3'), 0.125);
  for (const invalid of ['1/0', '0/0', '10^9999', '1;1', '2 3', '(1+2', 'Math.sqrt(9)', '4%', '1+'.repeat(90)+'0', '1'.repeat(257)]) {
    assert.throws(() => calculate(invalid));
  }
});

test('local tools perform deterministic offline operations in the configured timezone', () => {
  const tools = localTools({zone: 'UTC', now: () => new Date('2026-01-01T12:12:00Z')});
  assert.equal(tools.get_time({}).time, '12:12 PM');
  assert.equal(tools.get_time({zone: 'Asia/Tokyo'}).time, '9:12 PM');
  assert.throws(() => tools.get_time({zone: 'invalid/zone'}));
  assert.equal(tools.spell({word: 'co-op'}).said, 'Co-op is spelled C, O, hyphen, O, P.');
  assert.throws(() => tools.calculate({expression: '1', unknown: 1}));
  assert.equal(tools.calculate({expression: '0.1 + 0.2'}).said, 'The result is 0.3.');
  for (const {function: {name}} of LOCAL_TOOLS) {
    assert.ok(defaultPolicy.names.has(name) && defaultPolicy.reads.has(name));
    assert.equal(typeof tools[name], 'function');
  }
});

test('the Core agent answers from calculator results without a second provider request', async () => {
  let calls = 0;
  const answer = await runAgent('calculate five times four', {
    tools: localTools(),
    call: async () => {
      calls++;
      return {content: '', calls: [{id: '1', name: 'calculate', args: {expression: '5*4'}}]};
    },
  });
  assert.equal(calls, 1);
  assert.equal(answer.text, 'The result is 20.');
  assert.equal(answer.direct, true);
});
