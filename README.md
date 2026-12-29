# Mabel Core

Mabel is free to run in your home. Build with it, change it, make it yours. If you're building a business around Mabel, let's talk.

A self-hosted household assistant that works with **zero proprietary displays**.
Core runs the conversation agent, calls your chosen model and Home Assistant,
remembers household notes, and creates routines that a human owner tests and approves.
It includes a basic web client and a versioned API for other clients.

Mabel Core is **source-available and free for noncommercial use** under the
[PolyForm Noncommercial License 1.0.0](LICENSE). This local alpha runs without
a vendor account, purchase, proprietary display or mandatory cloud service.
You supply a model. For a completely local installation, use a local model and
Home Assistant's local voice pipeline.

## What you can build

- Give a kitchen tablet or your own voice client a [conversation API](docs/API.md).
- Import a manual, ask for a cited passage and review suggested household
  memories before saving them. See [household knowledge](docs/KNOWLEDGE.md).
- Test a routine for specific weekdays, intervals or changes in an allowed
  HA entity. Review its conditions before approving it. See [routines](docs/ROUTINES.md).
- Use the [local calculation, time and conversation modules](docs/TOOLS.md)
  from your own assistant, or enable [optional web and mail search](docs/CONNECTORS.md).
- Start a timer and check its expiry in the conversation tab. Timers survive
  restarts. This alpha has no alarm when your client is closed.

Hosted services may charge for their own usage. The demo needs no account
or network connection. Use Node 24 or later with SQLite FTS5.

## Community use and commercial licensing

For noncommercial purposes you can run Core at home on your own hardware,
connect local or hosted models, change the software, build displays and
integrations, share permitted modifications and participate in development.
The license also covers the personal uses and organizations it lists, including
educational and government institutions regardless of funding. These examples
leave all other permissions and fair use intact.

When distributing any part, give recipients the license text or its
[official URL](https://polyformproject.org/licenses/noncommercial/1.0.0)
and pass on any applicable `Required Notice:` lines. Keep third-party notices.
The [license](LICENSE) controls. See [commercial licensing](COMMERCIAL.md)
for OEMs, paid hosting, redistribution and independent clients.

The terms cover the first-party Core software in this distribution, including
the basic web UI, Home Assistant connector, scripts, tests, examples and
accompanying documentation and synthetic data. The official display software,
signature visual design, hardware, provisioning and device management,
proprietary voice and brand assets, managed services, private configuration and
household data are outside this distribution. Use the [client API](docs/API.md)
to build your own interface. See [third-party notices](THIRD_PARTY_NOTICES.md),
[name and logo guidance](TRADEMARKS.md) and [contributing](CONTRIBUTING.md).

## Install with Docker

Requirements: Docker with Compose, a computer that can reach your chosen model
server and Home Assistant. Core itself does not require a GPU. A model running
on the same computer has its own hardware requirements.

From this directory:

```sh
sh scripts/configure.sh
docker compose up --build -d
```

Open **http://localhost:8137**. Open the generated `.env` locally and copy its
`CORE_OWNER_TOKEN` into the sign-in form. Keep that file private. The bootstrap
needs Docker only; it does not install Node on your computer. It never replaces
an existing `.env`. Compose stores application state in the `core-data` volume.

In **Settings**:

1. Enter an OpenAI-compatible model base URL including `/v1`, and the exact model
   name your provider serves. Enter a key only if that provider requires one.
2. Enter your Home Assistant base URL and a long-lived access token created in
   your own HA user profile. Choose a user with only the permissions you need.
3. Enter the exact entity IDs Core may read or control, and your timezone.
4. Save. Ask about those devices, then teach a preference or propose a routine.

For a local Ollama server, a typical Docker-side model URL is
`http://host.docker.internal:11434/v1`. Use an installed model that supports
function tools; no particular model is mandated. Ollama documents its
[OpenAI-compatible local endpoint](https://docs.ollama.com/api/openai-compatibility).
For a hosted provider, use its compatible base URL and your own key. Household
conversation and relevant notes are sent to the model you configure.

`localhost` inside the container means the container, not your computer. The
Compose file supplies `host.docker.internal` on Linux as well as Docker Desktop.
A provider listening only on host loopback may need a reachable bind address
and an appropriate firewall rule. Core follows no provider redirects.

The default published port is **loopback only**. For HA on another machine,
place Core behind your own HTTPS reverse proxy and add its exact origin to
`CORE_ORIGINS` in `.env`. Change the Compose port binding only for a trusted
network. Core does not configure routers, certificates or remote access for you.

## Connect Home Assistant voice

Copy `integrations/home_assistant/custom_components/mabel_core` into your own
HA `config/custom_components/` directory, then restart your HA instance. In
Core Settings, create a client token named Home Assistant. Add the **Mabel Core**
integration in HA, giving it Core's reachable URL and that client token. Select
Mabel Core as your Assist conversation agent.

Use HA's existing local or third-party STT/TTS providers. No custom wake word,
satellite firmware, display pairing or branded voice is required. The integration
also accepts typed HA conversations. It forwards HA conversation IDs for follow-ups.
Its entity API follows the current
[HA conversation contract](https://contributors.home-assistant.io/core/entities/conversation/).
The bridge parser is tested; a full live HA installation remains a release gate.

Optional browser recording and Read aloud use compatible transcription and
speech endpoints configured in Core Settings. Recording needs localhost or HTTPS
and microphone permission. No browser vendor speech-recognition service is used.

## First household workflow

1. Tell Core: “Remember that we prefer warm, dim lights in the evening.”
2. Ask: “Create an evening routine for my study light at 18:30 each day.” Core
   should discover the entity from your allowlist; clarify ambiguous requests.
3. Open **Routines**. Check the entity IDs, service calls, values, time and timezone.
4. Select **Test without running**, then **Approve this revision**. Testing checks
   current HA states and available services; it does not change a device.
5. Restart with `docker compose restart core`. Ask what lighting you prefer and
   ask it to run the approved routine. Notes, sessions, tests, approvals and run
   records survive the restart.

The model cannot approve a routine. A new revision invalidates approval. An
owner's entity allowlist is checked again at execution. Supported actions are
bounded light, switch, input_boolean, fan, scene and temperature operations;
unsupported actions are refused. The scheduler also supports weekday, interval
and entity-state triggers, with optional conditions. It never runs user code.
Immediate device commands for allowed entities do not require routine approval.
Choose a minimal entity list and avoid safety-critical devices.

## Try it without any services

With Node 24 or later:

```sh
npm run demo
```

Read `data/demo/owner-token` locally to sign in. This is a deterministic **synthetic
protocol fixture**, not an AI model. It understands the example phrases printed
at startup. Use “Remember our evening lighting preference”, “Create an evening
lights routine”, and “Run evening lights”. It changes only fictional device state.
Its SQLite state survives restarts; its simulated physical devices reset on restart.

For a normal native install: `npm run setup`, then `npm start`. There are no
external npm runtime dependencies and no install step. Native default binding is
loopback. The service uses Node's built-in SQLite support.

## Development and checks

```sh
npm test
python3 -B -m unittest discover -s test -p '*_test.py'
docker build --target test -t mabel-core-test .
docker run --rm --network none mabel-core-test
```

Tests use synthetic HTTP model/HA services. The acceptance test covers teaching,
conversation-driven creation, dry-run, owner review, restart and voice use with
no display. Optional real-browser check: install Playwright as a development
tool, install its Chromium, then `node test/web.smoke.mjs`. It tests the same
workflow through the web interface and checks a narrow viewport.

See [architecture](docs/ARCHITECTURE.md), [API](docs/API.md),
[operations and configuration](docs/OPERATIONS.md), and [release limits](docs/RELEASE.md).
