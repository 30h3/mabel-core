# Architecture

```mermaid
flowchart LR
  HA[Home Assistant conversation bridge] --> API[Core HTTP API]
  Web[Basic web client] --> API
  Client[Third-party client] --> API
  API --> Runtime[Conversation runtime]
  Runtime --> Agent[Shared agent loop]
  Agent --> Model[Configured model provider]
  Agent --> Tools[Core tool registry]
  Tools --> Home[Home Assistant REST adapter]
  Tools --> Memory[Household notes]
  Tools --> Routines[Versioned routines]
  Runtime --> SQLite[(SQLite)]
  Memory --> SQLite
  Routines --> SQLite
  API --> Speech[Optional STT and TTS providers]
```

The server owns execution and history. Clients supply text, a channel and an
optional session ID, then receive text or NDJSON events. No UI imports, device
registration, hardware identities or display listeners are needed to execute a
turn. A disconnected client cancels its request. Clients report their own playback
state; Core completion means generation and tools have finished, not audio playback.

`src/agent.js` is the shared policy-injected loop. It accepts model and tool
functions, serializes mutations, supports parallel reads, limits rounds, rejects
malformed calls and avoids inherited-property tool dispatch. It does not know
any display, product prompt or network endpoint. `policy.js` supplies neutral
household behavior. `runtime.js` owns session isolation and the reusable tool
registry; repeated identical mutating calls in a turn reuse one result.

`providers.js` implements the OpenAI-compatible chat-completion, transcription
and speech protocols, with configurable URLs, models and credentials. Responses are buffered by default. With `CORE_MODEL_STREAM=1`, compatible
providers can deliver incremental text over SSE. Only completed tool requests
are eligible to execute. The voice bridge still sends the spoken sentence at
completion. Automatic provider failover is outside this release.

SQLite stores client-token hashes, sessions, complete turn groups, notes,
routine revisions, tests, approvals, runs and a small audit log. Credentials set
through Settings are in the protected local database; they are never returned
by settings reads. The owner token stays in local configuration. Storage is not
encrypted; use host disk encryption and protect backups.

[Knowledge](KNOWLEDGE.md) indexes notes and document passages with SQLite
FTS5. Relevant notes can accompany a model request. Document search returns
cited snippets on demand. Owners can request a memory review of their own
recent messages. No background model reads household conversations. A
suggestion becomes a shared note only when approved. Optional search connectors
isolate external results from device controls and chat history.

Routines are declarative documents, never generated Python or shell code. Testing
validates the plan against currently reachable HA entities and services. Human
approval binds the exact revision and digest. Updates return to draft. Execution
rechecks the entity allowlist. A daily occurrence is claimed durably before acting;
ambiguous interrupted or failed actions are not retried automatically.

Core is a single-process, single-household service. Every client has isolated
conversation sessions but shares household notes and routines. It is not a
multi-tenant hosting platform. Only owners configure providers, create/revoke
client tokens, delete notes, pause or approve routines. Members can converse,
save notes, propose/test routines, and run already approved ones. Entity permissions
apply to every Home Assistant action.

An optional trusted local extension can add product policies and tools through
the same agent loop and registry. `CORE_EXTENSION` is an operator-installed module;
it is not loadable by a model or ordinary client. The extension route additionally
requires a distinct bridge token. Core ships without an extension and has no
dependency on any proprietary product. See the API document for the host contract.
