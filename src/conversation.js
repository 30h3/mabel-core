// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// https://polyformproject.org/licenses/noncommercial/1.0.0

/** In-memory context for one conversation. Keep persistence and access control in the caller. */
export const QUIET_MS = 600000;
export const BUDGET = 8000;
export const withoutReasoning = turn => turn.map(({reasoning_content, ...message}) => message);

function compact(turn) {
  // Retain any unresolved action and its complete tool exchange.
  if (turn.some(m => m.role === 'tool' && /"pending"\s*:/.test(m.content))) return turn;
  return [
    turn.find(m => m.role === 'user'),
    turn.findLast(m => m.role === 'assistant' && !m.tool_calls?.length && m.content),
  ].filter(Boolean);
}

export class History {
  turns = [];
  card = null;
  at = 0;
  constructor({quietMs = QUIET_MS, budget = BUDGET, now = Date.now} = {}) {
    Object.assign(this, {quietMs, budget, now});
  }
  messages() {
    if (this.turns.length && this.now() - this.at > this.quietMs) this.forget();
    const length = this.turns.flat().reduce((n, m) =>
      n + String(m.content ?? '').length + (m.tool_calls ? JSON.stringify(m.tool_calls).length : 0), 0);
    if (length > this.budget && this.turns.length) this.turns = [compact(this.turns.at(-1))];
    return this.turns.flat();
  }
  keep(turn) {
    if (!turn?.length) return;
    this.turns.push(withoutReasoning(turn));
    this.at = this.now();
  }
  forget() { this.turns = []; this.card = null; this.at = 0; }
  amendLast(change) {
    if (this.turns.length) this.turns[this.turns.length - 1] = change(this.turns.at(-1));
  }
  remember(messages) {
    this.forget();
    this.keep(messages.filter(m => ['user', 'assistant'].includes(m.role)).slice(-4)
      .map(({role, content}) => ({role, content})));
  }
}

/** Preserve completed exchanges when speech is interrupted. Never keep an orphan tool call. */
export function cutShort(turn, said = '') {
  const out = [];
  for (let i = 0; i < turn.length; i++) {
    const message = turn[i];
    if (message.role === 'assistant' && message.tool_calls?.length) {
      const ids = new Set(message.tool_calls.map(c => c.id));
      const results = turn.slice(i + 1, i + 1 + message.tool_calls.length);
      if (results.some(r => r.role !== 'tool' || !ids.delete(r.tool_call_id)) || ids.size) break;
      out.push(message, ...results);
      i += results.length;
    } else if (message.role !== 'tool') out.push(message);
  }
  if (String(said).trim()) out.push({role: 'assistant', content: String(said).trim()});
  return withoutReasoning(out);
}

/** Keep formatting for readers and collapse paragraph breaks for speech. */
export const written = text => String(text ?? '')
  .replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '').replace(/<\/?think>/gi, '')
  .replace(/<tool_call>[\s\S]*?(?:<\/tool_call>|$)/gi, '').replace(/<\/?tool_call>/gi, '')
  .replace(/\n{3,}/g, '\n\n');
export const spoken = text => written(text).replace(/\s*\n\s*\n\s*/g, ' ');
export const sentence = text => {
  const s = String(text ?? '').trim();
  return !s || /[.!?…]["')\]]*$/.test(s) ? s : s + '.';
};

export function fill(template, values, required = []) {
  const s = spoken(template).replace(/\s+/g, ' ').trim();
  if (!s || s.length > 300) return null;
  const pattern = /\{\s*(\w+)\s*\}/g;
  const names = [...s.matchAll(pattern)].map(m => m[1]);
  if (required.length && !names.some(n => required.includes(n))) return null;
  if (names.some(n => !values || !Object.hasOwn(values, n) || values[n] == null || values[n] === '')) return null;
  return sentence(s.replace(pattern, (_, n) => String(values[n])));
}

export function toolText(result, limit = 16000) {
  const s = typeof result === 'string' ? result : JSON.stringify(result ?? null);
  return s.length > limit ? s.slice(0, limit) + '…' : s;
}

/** A direct answer is valid only if all tools can give a complete response. */
export function readyAnswer(done, render = ({result}) => result?.said) {
  const parts = new Set();
  for (const item of done) {
    const text = render(item);
    if (typeof text !== 'string' || !text.trim()) return null;
    parts.add(text);
  }
  return parts.size ? [...parts].join(' ') : null;
}

export async function fastPath(said, match) {
  try {
    const result = await match(said);
    return result?.handled ? String(result.speech || '').trim() || 'Done.' : null;
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    return null;
  }
}
