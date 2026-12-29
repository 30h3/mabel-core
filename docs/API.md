# API v1

Independent clients can speak this HTTP protocol without bundling Core.
See [interoperability and commercial licensing](../COMMERCIAL.md) for the
distinction between writing your own client and copying Core code.

Base URL: your Core server. Requests use `Authorization: Bearer <token>`.
JSON writes require `Content-Type: application/json`. No cookies or CORS are used.
The same-origin web client stores its token in session storage. A configured
Origin/Host allowlist prevents foreign browser origins and unexpected hosts.

The owner token comes from local configuration. Owners mint one member token
per integration with `POST /v1/clients {"name":"My assistant"}`. The response
includes the new token once. Store it securely. Members cannot approve routines
or change model/HA configuration. Tokens can be revoked immediately.

## Conversations

```http
POST /v1/turns
Authorization: Bearer <client token>
Content-Type: application/json

{"text":"What lighting do we prefer?"}
```

Response: `{"session_id":"...","text":"...","aside":false,"used":["recall"]}`.
Send the returned `session_id` on later turns. The server rejects sessions owned
by another principal. Unknown IDs are not silently created. A turn in progress
locks its session; a simultaneous turn returns 409. New sessions have no shared
conversation history. Up to eight normal turns may execute concurrently.

Optional input fields: `channel` (`text` or `voice`), `language`, `follow_up`,
`satellite`, `conversation_id`. HA's conversation ID plus source and principal
map to a persistent Core session; they do not grant access to other sessions.
The text limit is 8,000 characters. Recent whole turns, including complete tool
call/result groups, are used as context. A model request is capped at 90 seconds;
a complete turn at 150 seconds.

Use `Accept: application/x-ndjson` for events, or `POST /v1/voice/ask` with
`{"said":"...","conversation_id":"..."}` for HA-compatible voice output.
The legacy spelling `/api/voice/ask` is an alias. A satellite is optional.

Events are newline-delimited JSON (blank heartbeat lines are allowed):

| Type | Fields | Meaning |
| --- | --- | --- |
| `session` | `session_id` | Session established |
| `text` | `text` | Growing answer text; replace the displayed text |
| `tool` | `name` | Tool execution status; never internal reasoning |
| `sentence` | `text` | Voice output; emitted once at completion in this initial adapter |
| `done` | `session_id`, `text`, `aside`, `used` | Completed generation and tools |
| `error` | `error`, `say` | Turn did not complete |

Do not speak both `text` and `sentence`. No `done` means an interrupted response.
HTTP disconnect aborts model and tool I/O, though a request already delivered to
HA may have changed a device. `POST /v1/sessions/{id}/cancel` explicitly cancels
the caller's active turn. A generation completion does not claim audio was heard.

## Resources

| Route | Methods | Access / body |
| --- | --- | --- |
| `/healthz` | GET | Public readiness; no configuration details |
| `/v1/me` | GET | Any ordinary token; principal ID and role |
| `/v1/settings` | GET, PUT | Owner; fields in OPERATIONS; secrets are booleans on GET |
| `/v1/clients` | GET, POST | Owner; POST `{name}` returns token once |
| `/v1/clients/{id}` | DELETE | Owner; revoke token |
| `/v1/memories?q=words` | GET | Household notes matching keywords |
| `/v1/memories` | POST | `{title,body}`; explicit shared note |
| `/v1/memories/{id}` | DELETE | Owner |
| `/v1/documents` | GET, POST | Household reference list, owner import of `{title,text,source?}` |
| `/v1/documents/{id}` | DELETE | Owner removes document and search entries |
| `/v1/search?q=term` | GET | Ranked note and document passages with citations |
| `/v1/memory-drafts` | GET, POST | Owner list or request with `{session_id,consent:true}` |
| `/v1/memory-drafts/{id}` | POST | Owner review with `{"decision":"approve"}` or `{"decision":"reject"}` |
| `/v1/timers` | GET, POST | Per-client list, `{"action":"start","label":"Tea","seconds":180}` or `{"action":"dismiss","id":"…"}` |
| `/v1/home/states` | GET | Current allowlisted entities |
| `/v1/routines` | GET, POST | List or propose a declarative document |
| `/v1/routines/{id}` | GET | Document and recent execution records |
| `/v1/routines/{id}/test` | POST | `{}`; validate with zero physical effects |
| `/v1/routines/{id}/approve` | POST | Owner; `{revision,digest}` matching a tested document |
| `/v1/routines/{id}/pause` | POST | Owner; `{}` |
| `/v1/routines/{id}/run` | POST | `{}`; approved revision only |
| `/v1/audio/transcriptions` | POST | Raw WAV/WebM/Ogg/MP4, audio content type, max 16 MiB; returns `{text}` |
| `/v1/audio/speech` | POST | `{text}` up to 4,000 characters; WAV response |
| `/v1/audit` | GET | Owner; most recent 100 activity records |

Typical errors: 400 invalid input, 401 missing/revoked token, 403 forbidden role,
origin, host or entity, 404 missing/session not visible, 409 busy or unapproved,
413 body limit, 429 rate limit, 502 upstream failure, 503 provider not configured.
Error bodies are `{error,message}`. Ordinary JSON bodies are at most 64 KiB.
Limits are per principal (120 requests/minute). No automatic mutation retry exists.

## Routine document

```json
{
  "name": "Evening lights",
  "description": "Dim the study light for the evening.",
  "schedule": {"kind":"daily","time":"18:30","timezone":"UTC"},
  "actions": [{"service":"light.turn_on","entity_id":"light.study","data":{"brightness_pct":30}}]
}
```

Use `{"kind":"manual"}` for on-demand execution. Include an existing `id` to
propose a new revision; previous approval is invalidated. The author or owner may
revise it. The response includes `id`, `revision`, `digest`, `state`, `test` and
`approval`. One to twelve actions are accepted. Allowed services: `light.turn_on`,
`light.turn_off`, corresponding on/off services for `switch`, `input_boolean`
and `fan`, `scene.turn_on`, and `climate.set_temperature`. Domain must match the
entity. Light-on data permits brightness percent and color temperature in kelvin;
climate requires a numeric temperature in HA's configured unit. Other action data
is refused. No templates, URLs, shell commands or arbitrary service names.

See [routines](ROUTINES.md) for daily time lists, weekday filters, intervals,
entity changes, conditions and skipped results. Inspect the returned state
before reporting success. Timer due times are Unix milliseconds. Expired
timers stay visible until dismissed. See [knowledge](KNOWLEDGE.md) for
document and draft schemas and [connectors](CONNECTORS.md) for optional
search commands and their privacy boundaries.

## Optional local extension host

An operator may configure `CORE_EXTENSION=/absolute/module.mjs` and a distinct
`CORE_BRIDGE_TOKEN`. The module's default export receives
`{input,principal,state,core,signal,emit,session_id}` and returns `{response,state?}`.
Its trusted bridge calls `POST /v1/extension/turn` with `client_id`, `client_role`,
`text`, and optional conversation context. Only the bridge token can use this
route; that token cannot use normal owner APIs. The bridge must authenticate and
authorize its clients before forwarding. Extension code has server privileges;
never install an untrusted module. State returned by the extension is persisted
per session. Omit it for volatile or private context. Core has no built-in
proprietary extension and needs none to run.

See [the minimal client example](../examples/client.mjs).
