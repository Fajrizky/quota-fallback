> **Superseded status:** This is historical context, not the current behavior
> specification. Current implementation behavior is documented in
> [AUTO-FALLBACK-SPEC.md](AUTO-FALLBACK-SPEC.md); current gates and runtime
> evidence are tracked in [MVP-RELEASE-QA.md](MVP-RELEASE-QA.md).

# Implementation Spec — OpenCode Model Fallback MVP

## Status

Updated after API spike and user selection of manual fallback. This revision
must pass the updated Building Gate before implementation.

## User decisions captured

- Primary provider: OpenAI.
- Authentication: existing OpenAI ChatGPT sign-in in OpenCode (not API key).
- Fallback models: configured as an ordered list in plugin settings; no model
  IDs or credentials hardcoded in the package.
- Project reference: `../../../_staging/archive/opencode-quota`, read-only.

## Goal

Build a local OpenCode V2 Desktop plugin that lets the user switch a selected
session from its current OpenAI model to the first configured usable fallback,
and return it to the saved primary model. The GUI reports ChatGPT quota as
`unknown/unavailable` because a public plugin cannot read the existing
OpenAI ChatGPT sign-in credential. Provider/account config and global default
model remain unchanged.

## Hard prerequisite / stop condition

The public OpenCode plugin API cannot enumerate/read the existing OpenAI
ChatGPT sign-in credential. The archived `src/providers/openai.ts` relies on
internal auth access and must not be copied. Therefore this MVP does not query
OpenAI quota and does not implement automatic threshold-triggered switching.
Show a clear unavailable/unknown explanation instead of a percentage.

If a supported public quota API becomes available in the future, it is a
separate scope requiring a new spec/gate. Do not create another OAuth login,
read internal auth SQLite, scrape secrets, or silently infer quota.

## MVP behavior

1. A settings UI reads available provider/model entries from OpenCode and lets
   the user configure an ordered fallback list; primary is the selected or
   explicitly saved session model.
2. A session view displays the active model and an honest quota state:
   unavailable/unknown for the existing ChatGPT sign-in. No percentage or
   threshold control is displayed while there is no authoritative source.
3. Candidate models must exist in OpenCode's active model inventory. The first
   configured usable candidate wins; user explicitly invokes the switch.
4. Use `session.switchModel` on the selected session only. Keep global/default
   model and provider configuration unchanged. If the API rejects the switch,
   notify and leave the session unchanged.
5. Provide a manual return-to-primary action and explain the current model and
   reason for each switch.
6. Do not log prompt/response contents, API tokens, auth headers, or raw
   provider payloads.

## Non-goals for MVP

- OpenAI quota polling or API-key billing/quota calculation.
- Historical token/cost estimation as remaining quota.
- Provider/login/config mutation, auto-login, or credential storage.
- Automatic threshold-triggered switching; there is no safe public quota source
  for the existing OpenAI ChatGPT sign-in.
- Multiple live quota providers, account merge, gateway routing, or quota
  prediction.
- Silent global model changes.
- Publishing to npm or enabling the plugin in the user's global OpenCode config.

## Target files (new project files)

```text
package.json
gui/
    plugin.toml
  init.ts
  fallback-policy.ts
  session-routing.ts
  tsconfig.json
test/
  fallback-policy.test.ts
scripts/
  verify-package.mjs
README.md
```

Exact Desktop GUI export and RPC pattern must follow the installed/verified
OpenCode V2 SDK and the local plugin precedent. Do not add dependencies until
the API spike demonstrates they are required. Keep project archived source
unmodified.

## Test contract

- Unit: fallback ordering, unavailable model, collision-safe keys, malformed
  persisted values, encoded session path/body, sanitized request error, and
  failure-safe saved-primary behavior.
- Desktop integration: session A switches, session B/default do not; switch
  rejection leaves state safe; unavailable fallback does not mutate provider.
- Desktop E2E on a disposable profile: settings, quota-unavailable status,
  session selection, manual switch, rollback, app reload and disabled mode.
- Package QA: packed artifact contains only allowlisted runtime files, installs
  in a second disposable OpenCode profile, and passes smoke tests.
- No live quota test is claimed in this MVP because it does not query quota.

## Isolation and security requirements

- Project is currently non-git; do not run `git init`. Implement only in this
  approved project after the gate.
- Run tests against a unique disposable OpenCode config/data profile and a
  loopback mock. Validate the isolation mechanism before opening Desktop.
- Never read or mutate the host auth/session databases or global config.
- Do not put any credential in source, settings, fixture, log or test output.
- Paladin security audit is required before release due to credential and
  provider-payload boundaries.

## Verification commands expected after scaffold

```text
bun run typecheck
bun test
bun run verify:package
bun run build
```

These scripts must execute real checks (no no-op scripts). The isolated test
runner reports each exit code and cleans only its own marked sandbox.

## Acceptance

- Quota is shown as unavailable/unknown, never as a fabricated percentage.
- No quota state automatically changes a model.
- User action switches only the selected session to a configured usable model.
- Fallback model is already registered/available; no credentials are added.
- Global model/provider settings and unrelated sessions are unchanged.
- UI clearly reports the source and status and can return the target session to
  primary.
- Required checks pass from clean sandbox and from the packed package.
- Security audit has no unresolved blocker/high finding.
- If cross-provider `session.switchModel` is rejected by the target runtime,
  release is restricted to a tested same-provider fallback list or blocked.

## Required gate decisions

Approve or request changes to:

1. OpenAI as the primary model provider; existing ChatGPT sign-in remains
   managed by OpenCode and is not read by this plugin.
2. Ordered user-configured fallback list; no built-in default fallback IDs.
3. Manual switch for the explicitly selected session, with manual rollback.
4. Automatic quota trigger is deferred until a public supported quota source
   exists and receives a separate Building Gate.
