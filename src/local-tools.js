// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0
// https://polyformproject.org/licenses/noncommercial/1.0.0
import {fields, requireValue, string} from './errors.js';

const schema = (name, description, field, maxLength, required = true) => ({
  type: 'function',
  function: {name, description, parameters: {
    type: 'object', properties: {[field]: {type: 'string', maxLength}},
    required: required ? [field] : [], additionalProperties: false,
  }},
});

export const LOCAL_TOOLS = [
  schema('calculate', 'Compute arithmetic using decimal numbers, parentheses, + - * / and ^. Use 0.15 * 80 for 15% of 80.', 'expression', 256),
  schema('get_time', 'Get the current date and time in the configured timezone or a specified IANA timezone.', 'zone', 80, false),
  schema('spell', 'Spell a word or short phrase letter by letter.', 'word', 100),
];

/** Decimal arithmetic with explicit operator precedence. Never evaluate source code. */
export function calculate(expression) {
  const input = string(expression, 'expression', 256).replaceAll('×', '*').replaceAll('÷', '/').replaceAll('**', '^');
  let cursor = 0, count = 0;
  const next = () => {
    while (/\s/.test(input[cursor] ?? '')) cursor++;
    return input[cursor];
  };
  function take(ch) {
    if (next() !== ch) return false;
    cursor++;
    return true;
  }
  const finite = n => {
    requireValue(Number.isFinite(n), 'Arithmetic result is outside the supported range');
    return n;
  };
  function primary() {
    requireValue(++count <= 80, 'Expression too complex');
    if (take('(')) {
      const value = sum();
      requireValue(take(')'), 'Missing closing parenthesis');
      return value;
    }
    const literal = /^(?:\d+(?:\.\d*)?|\.\d+)/.exec(input.slice(cursor));
    requireValue(literal, 'Expected a decimal number');
    cursor += literal[0].length;
    return finite(Number(literal[0]));
  }
  function power() {
    if (take('-')) return -power();
    if (take('+')) return power();
    const value = primary();
    return take('^') ? finite(value ** power()) : value;
  }
  function product() {
    let value = power();
    for (;;) {
      if (take('*')) value = finite(value * power());
      else if (take('/')) value = finite(value / power());
      else return value;
    }
  }
  function sum() {
    let value = product();
    for (;;) {
      if (take('+')) value = finite(value + product());
      else if (take('-')) value = finite(value - product());
      else return value;
    }
  }
  const value = sum();
  requireValue(next() === undefined, 'Unexpected character in arithmetic expression');
  return value;
}

export function timeIn(now, zone = 'UTC', defaultZone = 'UTC') {
  const format = options => new Intl.DateTimeFormat('en-US', {timeZone: zone, ...options}).format(now);
  const result = {
    time: format({hour: 'numeric', minute: '2-digit'}),
    date: format({weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'}),
    zone,
  };
  if (zone !== defaultZone) result.place = zone.split('/').at(-1).replaceAll('_', ' ');
  return result;
}

const punctuation = {"'": 'apostrophe', '’': 'apostrophe', '-': 'hyphen', ' ': 'space', '.': 'full stop'};
export function spell(word) {
  const text = String(word ?? '').trim().replace(/^["“‘']+|["”’'?.!,;:]+$/g, '').replace(/\s+/g, ' ');
  if (!text) return '';
  const letters = [...text].map(c => punctuation[c] || c.toLocaleUpperCase('en-GB'));
  return text[0].toLocaleUpperCase('en-GB') + text.slice(1) + ' is spelled ' + letters.join(', ') + '.';
}

export function localTools({zone = 'UTC', now = () => new Date()} = {}) {
  return {
    calculate(args) {
      fields(args, ['expression']);
      const value = calculate(args.expression);
      return {value, said: 'The result is ' + Number(value.toPrecision(15)) + '.'};
    },
    get_time(args) {
      fields(args, ['zone']);
      const time = timeIn(now(), args.zone === undefined ? zone : string(args.zone, 'zone', 80), zone);
      return {...time, said: 'It is ' + time.time + (time.place ? ' in ' + time.place : '') + ' on ' + time.date + '.'};
    },
    spell(args) {
      fields(args, ['word']);
      const said = spell(string(args.word, 'word', 100));
      requireValue(said, 'Expected a word');
      return {spelt: said, said};
    },
  };
}
