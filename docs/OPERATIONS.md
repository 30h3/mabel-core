# Configuration and operation

Start with `sh scripts/configure.sh` and `docker compose up --build -d`, or with
Node 24+: `npm run setup` and `npm start`. No global package install is required.
The Docker runtime runs as an unprivileged user, with a read-only root filesystem,
dropped capabilities and a writable named data volume. Its build context is an
allowlist; `.env`, application data and Git metadata cannot enter the image.

## Configuration

Environment values provide initial settings. Owner changes made through the UI
are stored in SQLite and override those defaults. Blank secret fields keep saved
values only for unchanged endpoints. Changing or clearing a URL clears its
saved credential unless you enter a replacement at the same time. This also
overrides any credential for that provider supplied by the environment.

| Environment | Settings field | Meaning |
| --- | --- | --- |
| `CORE_OWNER_TOKEN` | — | Required, at least 32 characters; generated locally |
| `CORE_HOST`, `CORE_PORT` | — | Native defaults: `127.0.0.1`, `8137` |
| `CORE_DATA_DIR` | — | Native `./data`, Docker `/data` |
| `CORE_ORIGINS` | — | Comma-separated exact HTTP(S) origins for reverse proxies/LAN clients |
| `CORE_TIMEZONE` | `zone` | IANA timezone; default UTC |
| `CORE_MODEL_URL` | `providerUrl` | OpenAI-compatible base URL including `/v1` |
| `CORE_MODEL` | `model` | Provider's exact model identifier |
| `CORE_MODEL_KEY` | `providerKey` | Optional provider bearer key |
| `CORE_HA_URL` | `haUrl` | Home Assistant base URL, without `/api` |
| `CORE_HA_TOKEN` | `haToken` | Your own HA long-lived token |
| `CORE_HA_ENTITIES` | `entities` | Comma-separated allowed entity IDs (array in Settings API) |
| `CORE_STT_URL`, `CORE_STT_MODEL`, `CORE_STT_KEY` | `sttUrl`, `sttModel`, `sttKey` | Optional transcription provider |
| `CORE_TTS_URL`, `CORE_TTS_MODEL`, `CORE_TTS_VOICE`, `CORE_TTS_KEY` | corresponding camel-case fields | Optional speech provider and voice |
| `CORE_EXTENSION`, `CORE_BRIDGE_TOKEN` | — | Optional trusted extension module and isolated bridge credential |

No endpoint has a household-specific default. Missing optional services remain
disabled. Only operators configure network targets; model output cannot supply
provider URLs or arbitrary HA service paths. Redirects are disabled for authenticated
upstream requests. Docker operators can inspect environment variables and mounted
data: treat access to the Docker engine as access to this assistant's credentials.

The provider must support chat completions and function-tool calls. Core does
not infer capabilities from a model's name. Choosing a hosted model sends the
conversation, relevant household notes and tool results to that provider. Choose
a local model and local HA speech engines to keep that processing on your machines.

## Restart, backup and recovery

`docker compose restart core` preserves all SQLite state. `docker compose down`
also keeps the named volume. **Do not use `down -v` on household data** unless
you intend to delete it. For a consistent backup, stop Core, copy the entire data
volume (including SQLite WAL files), and protect the copy like credentials.
Restore into an empty volume while Core is stopped. Never run two Core replicas
against one database; horizontal scaling is not supported.

Routine occurrences are claimed before execution. A crash changes a running
record to `interrupted` on startup; it is never replayed automatically. A network
failure can occur after HA has acted but before Core receives confirmation. Check
the device and run record before manually retrying. Actions in a routine are
sequential, not a transaction across physical devices.

For a compatible provider, set `CORE_MODEL_STREAM=1` for incremental text
responses. Set `CORE_MODEL_THINKING_OPTION=1` only when using an adapter
that supports the chat template thinking switch. See [search connectors](CONNECTORS.md)
to opt in to a separately operated web or mail service.

Daily schedules use the routine's explicit timezone. A local date/time occurrence
runs at most once, including a repeated DST minute. Skipped DST times and missed
times while Core was stopped are not caught up. The scheduler checks every 15
seconds. Routine edits reset approval and scheduling to the new revision.

To recover owner access, stop Core, replace `CORE_OWNER_TOKEN` with a new random
token in `.env`, and recreate/restart the service. Client tokens remain separately
revocable through Settings. No remote recovery account exists.

## Troubleshooting

- **Model not configured:** check the full base URL and model name. A compatible
  URL ends in `/v1`, not `/chat/completions`.
- **Host not allowed:** add the exact external origin, including port, to
  `CORE_ORIGINS` and recreate the container. Forward the external Host header.
- **No devices:** the owner must list exact entity IDs. Core intentionally does
  not expose every household device by default.
- **Routine test fails:** check allowed entities, their availability and services.
  Testing is validation, not a guarantee of the model's interpretation of intent.
- **HA cannot connect:** its URL must reach Core from HA's network namespace.
  `localhost` on HA means HA itself. Check your HTTPS proxy or trusted-LAN binding.
- **Voice unavailable:** choose HA-native STT/TTS, or configure both endpoint and
  model names (plus voice for TTS). No proprietary voice files are bundled.
- **Lost output after disconnect:** the request is cancelled. Inspect device state
  before retrying a mutation. Core does not claim that generated speech was played.

## Compatibility and current verification

Runtime checks cover Node 24 in Linux Docker and Node 26 on macOS. Python 3.12+
is needed only inside Home Assistant or for bridge tests, not to run Core.
The bridge uses the current HA conversation entity/chat-log interface. Installation
in an actual HA instance and real-provider model quality are pending release gates.
The Docker image uses the Node 24 Debian slim tag; record/pin a reviewed digest
and establish update/vulnerability review policy before publishing a release.
