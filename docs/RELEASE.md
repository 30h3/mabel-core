# Initial release status

Mabel Core is a 0.2.0 alpha, source-available and free for noncommercial
use under [PolyForm Noncommercial 1.0.0](../LICENSE). See the
[commercial licensing guide](../COMMERCIAL.md). The package is marked private
to prevent accidental npm publication.

Implemented and exercised: display-free conversations, configurable compatible
providers, HA REST actions, explicit persistent memory, routine proposal and
dry-run, revision-bound owner approvals, time and state triggers, restart recovery,
separate client tokens, basic web setup/review, optional audio adapters, and a
conversation-only HA bridge. Synthetic fixtures contain no real household data.

## Known limitations and follow-up work

- Track provenance and contributions for both licensing paths. Review OEM
  rights separately from ordinary community uses.
- Review exact runtime notices and corresponding source obligations before
  distributing any built image. See [third-party notices](../THIRD_PARTY_NOTICES.md).
- Complete a clean-computer test using a real local tool-capable model and an
  independent HA installation. Synthetic providers verify protocols and state
  handling, not model quality or every HA release's integration lifecycle.
- Exercise real microphone/TTS providers, HA follow-up listening and network
  interruptions with supported clients. Incremental text is optional.
  The voice adapter currently returns a complete spoken response.
- Establish versioned migrations, backup/restore drills, retention/pagination,
  single-process ownership enforcement and long-running scheduler monitoring.
- Expand routine triggers and supported actions deliberately. This release does
  not claim parity with arbitrary-code automations or every HA domain.
- Add native provider adapters only as needed; no claim of compatibility with
  every OpenAI-like service, provider-specific reasoning control or context size.
- Review authentication UX for broader use. This initial token model has owner
  and member roles, shared household memory, and per-principal chat isolation;
  it is not an internet-facing multi-user account system.

The automated acceptance workflow and real browser checks use fictional devices
and a deterministic model fixture. A successful demo is not a real-model evaluation.
Source tests cover isolation, authorization, stale approvals, interrupted runs,
duplicate calls, cancellation, body limits and provider/speech contracts. The
HA parser is tested separately. Do not describe these as a live-household test.
