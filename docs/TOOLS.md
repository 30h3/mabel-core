# Building with Core tools

The local helpers work without a server, account, model, or network connection. To try them in a checkout, save this example as an ES module at the project root and run it with Node.js 24 or newer.

```js
import {localTools} from './src/local-tools.js';
import {History, readyAnswer} from './src/conversation.js';

const tools = localTools({zone: 'UTC'});
const history = new History();
const result = tools.calculate({expression: '(18 + 6) / 3'});
const answer = readyAnswer([{result}]);
history.keep([
  {role: 'user', content: 'Split 18 plus 6 three ways.'},
  {role: 'assistant', content: answer},
]);
console.log(history.messages());
```

Applications that install a local copy of the package can import the same modules as `mabel-core/local-tools` and `mabel-core/conversation`.

## Local capabilities

| Tool | Arguments | Behavior |
| --- | --- | --- |
| `calculate` | `expression` | Parses decimal arithmetic, parentheses, unary signs and powers. Use `0.15 * 80` for 15% of 80. |
| `get_time` | Optional `zone` | Returns the current time and date for an IANA timezone. Defaults to the configured zone. |
| `spell` | `word` | Spells a word or short phrase aloud in English, including common punctuation. |

The calculator accepts up to 256 characters and 80 numbers or parenthesized groups. It rejects executable expressions, trailing input, and non-finite results. It uses JavaScript floating-point arithmetic. The spoken answer rounds to 15 significant digits. Use a decimal arithmetic library for exact accounting.

`LOCAL_TOOLS` contains the matching function schemas for a model provider. `localTools({zone, now})` returns the implementations. For deterministic tests, pass a function returning a fixed Date as `now`.

## Conversation handling

Create one `History` per authenticated conversation. Keep completed turns with `keep` and pass `messages()` to the next request. This in-memory helper drops internal reasoning fields and expires after ten quiet minutes by default. It compacts long histories to the last exchange, preserving pending tool actions. Its character budget is a compaction threshold. Enforce any hard input limits separately. The server's persistent conversation store has its own retention rules.

Use `cutShort` after an interrupted response to retain complete tool exchanges and the words already spoken. Use `readyAnswer` when every tool can supply a finished response. It returns null when a model needs to interpret any result. `fill` substitutes known fields and can require at least one named result. Treat tool output as untrusted data when rendering it.

## Integrating an agent

The `runAgent` export from `mabel-core/agent` accepts a provider callback, a map of tool functions and a policy. Keep authorization checks in the actual functions. Schema descriptions alone cannot enforce permissions. Only classify a tool as a parallel read when it has no side effects. Pass an AbortSignal through to network operations and keep sensitive values out of logs. The tests in [conversation.test.js](../test/conversation.test.js) show how to exercise a complete turn with a synthetic provider.
