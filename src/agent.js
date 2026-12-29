// Shared, policy-injected agent loop. No browser, service or display dependency.
import {defaultPolicy} from "./policy.js";

export async function runAgent(said, { history = [], followUp = false, typed = false, preamble = [], now = new Date(), zone = "UTC", call, tools, onText = () => {}, onTool = () => {}, onFirstTool = () => {}, onAnswering = () => {}, onRound = () => {}, rounds = 4, policy = defaultPolicy, signal }) {
  const {userLine, written, spoken, names:NAMES, argued:ARGUED, roundMessages, system:SYSTEM, reads:READS, searches:SEARCHES, readyAnswer, toolText, cutShort, answers} = policy;
  signal?.throwIfAborted();
  const turn = [{ role: "user", content: userLine(said, now, zone, followUp, typed) }];
  const used = [];
  const asked = new Map();
  const words = typed ? written : spoken;
  let text = "", shown = "";
  const show = () => { const t = words(text); if (t !== shown && t.startsWith(shown)) { shown = t; onText(t); } };
  try {
    return await rounds_();
  } catch (e) {
    if (e?.name === "AbortError") e.turn = cutShort(turn, words(text));
    throw e;
  }
  async function rounds_() {
  let holding = followUp;
  let answering = false;
  const answer = () => { if (!answering) { answering = true; onAnswering(); } };
  const add = (piece) => { text += piece; if (!answering && !followUp && answers(text)) answer(); if (!holding) show(); };
  let called = false;
  const first = (name, args, ended = false) => {
    if (called || (!ended && !NAMES.has(name))) return;
    if (name !== "ignore") answer();
    if (!args && !ended && ARGUED.has(name)) return;
    called = true;
    if (name !== "ignore" && !spoken(text).trim()) onFirstTool(name, args || {});
  };
  for (let round = 0; round < rounds; round++) {
    signal?.throwIfAborted();
    const last = round === rounds - 1;
    const sep = text && !/\s$/.test(text) ? " " : "";
    let started = false;
    const r = await call(roundMessages([{ role: "system", content: SYSTEM }, ...preamble, ...history, ...turn], last), {
      choice: last ? "none" : "auto",
      onText: (piece) => { if (!started) { started = true; if (sep) add(sep); } add(piece); },
      onCall: round === 0 ? (name) => first(name) : () => {},
      onArgs: round === 0 ? (name, args) => first(name, args) : () => {},
    });
    if (!Array.isArray(r.calls) || r.calls.length > 16) throw new Error("Too many or invalid tool calls");
    onRound({ round, timings: r.timings || null, calls: r.calls.map((c) => c.name), finish: r.finish });
    const ignored = r.calls.some((c) => c.name === "ignore") || (!r.calls.length && /^\W*ignore\W*$/i.test(spoken(r.content)));
    if (ignored && round === 0) return { text: "", aside: true, used: [...used, "ignore"], turn: [] };
    if (ignored && !last) { round = rounds - 2; continue; }
    holding = false;
    answer();
    show();
    if (!r.calls.length || last) return { text: words(text).trim(), aside: false, used, turn: [...turn, { role: "assistant", content: words(r.content) }], direct: false };
    if (round === 0) first(r.calls[0].name, r.calls[0].args, true);
    if (spoken(r.content).trim() && !/\s$/.test(text)) add(" ");
    turn.push({ role: "assistant", content: r.content || "", ...(r.reasoning ? { reasoning_content: r.reasoning } : {}), tool_calls: r.calls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: JSON.stringify(c.args) } })) });
    const done = [];
    let batch = [];
    const flush = async () => { if (batch.length) { done.push(...(await Promise.all(batch.map(run)))); batch = []; } };
    for (const c of r.calls) {
      used.push(c.name);
      onTool(c.name, c.args);
      if (READS.has(c.name)) { batch.push(c); continue; }
      await flush();
      done.push(await run(c));
    }
    await flush();
    for (const { call: c, result } of done) turn.push({ role: "tool", tool_call_id: c.id, content: toolText(result) });
    const ready = readyAnswer(done);
    if (ready) {
      if (!spoken(text).includes(ready)) add((text && !/\s$/.test(text) ? " " : "") + ready);
      show();
      turn.push({ role: "assistant", content: ready });
      return { text: words(text).trim(), aside: false, used, turn, direct: true };
    }
  }
  return { text: words(text).trim(), aside: false, used, turn, direct: false };
  }
  async function run(c) {
    let result;
    const key = SEARCHES.has(c.name) ? `${c.name}:${JSON.stringify(c.args)}` : "";
    try {
      if (c.broken) result = { error: "That call was cut off before it was whole. Try again, shorter." };
      else if (key && asked.has(key)) result = asked.get(key);
      else {
        if (!Object.hasOwn(tools, c.name) || typeof tools[c.name] !== "function") throw new Error(`There is no tool called ${c.name}.`);
        signal?.throwIfAborted();
        result = await tools[c.name](c.args || {});
        if (key) asked.set(key, result);
      }
    } catch (e) {
      if (e?.name === "AbortError") throw e;
      result = { error: String(e?.message || e || "It failed.") };
    }
    return { call: c, result };
  }
}
