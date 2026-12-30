# Audit Finding Remediation — Building Gate

## Goal

Address the findings from the comprehensive project audit without widening the
product beyond the approved session-scoped quota-error fallback.

## Planned changes

1. Make a shared, process-memory execution arm the single authoritative gate.
   Remove redundant per-window and persistent gate state. Key it by server and
   session, consume synchronously before any asynchronous route, and rely on
   `Store.Memory` being shared across windows but reset on app restart.
2. Add deterministic integration-level tests for event lifecycle, per-session
   opt-in, exactly one route under duplicate delivery, ordered candidate choice,
   saved-primary preservation, no-candidate, and route failure. Use fake stores,
   sessions, models, and routing; do not invoke real providers or user data.
3. Correct active documentation so the current behavior is consistent:
   optional structured quota-error switching is present; quota polling,
   percentage thresholds, prompt retry, and remote Web runtime proof are absent.
   Mark obsolete historical specifications as superseded rather than silently
   rewriting their original decisions.
4. Clarify the panel's title/description/status label so it accurately covers
   both manual controls and the optional automatic action.
5. Update audit follow-up and release evidence to distinguish build/unit-test
   proof from unperformed Desktop/Web click-through.
6. Close the remaining findings from the first UI audit: key the panel memo on
   model identities and displayed metadata rather than inventory count alone,
   add a regression test for same-count catalog changes, and record an explicit
   Design Read with ENERGY/RHYTHM/MOTION dials in the GUI rationale.

## Boundaries

- Preserve off-by-default per-session opt-in.
- Trigger only on `provider.quota`, `provider.chatgpt-limit`, and
  `provider.chatgpt-workspace-limit`.
- Never use raw HTTP status, error message/body, or provider payload for
  classification.
- Never retry the failed prompt or modify another session/provider config.
- Do not access credentials, auth/session databases, `.env`, archived source, or
  remote Web installations.
- Do not claim Desktop/Web click-through as passed without observable evidence.

## Verification

- `bun run build` (typecheck, full unit suite, package allowlist verification).
- Add tests that exercise duplicate event delivery through shared fake
  process-memory storage across two simulated windows and distinct server IDs.
- Inspect all changed files and compare the installed GUI bundle to source.
- Desktop/Web click-through remains explicitly unverified unless the user
  provides a visible compatible panel and isolated runtime.

## Files in scope

- `gui/init.ts`
- `gui/auto-fallback-policy.ts`
- `gui/fallback-policy.ts`
- New focused controller/helper module only if required for deterministic
  integration tests
- `test/fallback-policy.test.ts`
- `test/auto-fallback-policy.test.ts`
- New focused auto-fallback orchestration test
- `README.md`, `gui/README.md`, `MVP-RELEASE-QA.md`
- `CONCEPT.md`, `IMPLEMENTATION-SPEC.md`, `IMPLEMENTATION-STRATEGY.md`,
  `WEB-ACCESS-SPEC.md` (historical status markers only)
- `anti-slop/audit-002-followup.md`
- Installed plugin files under `~/.config/opencode/plugins/quota-fallback/gui/`
