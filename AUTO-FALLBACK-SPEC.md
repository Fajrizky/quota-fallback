# Explicit Quota-Limit Auto-Fallback — Building Gate

## Goal

Add an opt-in per-session behavior that switches to the next configured,
available fallback only after OpenCode reports a structured quota-exhaustion
error for that session. Preserve the current manual switch and return actions.

## Verified signal contract

- The GUI `Server.OnEvent(prefix)` service receives server event records with
  `type` and `data`; the active server is the default subscription scope.
- `session.execution.failed` carries `sessionID` and a structured `error`.
- OpenCode normalizes `provider.quota` separately from `provider.rate-limit`.
  ChatGPT-specific limit types include `provider.chatgpt-limit` and
  `provider.chatgpt-workspace-limit`.
- A raw HTTP 429 is not sufficient evidence: it may represent rate limiting.
  The plugin must inspect only the normalized `error.type`, never status,
  message, response body, or provider payload.

Source basis: `packages/desktop/crates/opencode-plugin-spec/docs/api.md`
(Server.OnEvent / ServerEvent), `packages/schema/src/session-event.ts`,
`packages/schema/src/session-error.ts`, and
`packages/core/src/session/to-session-error.ts` in the local OpenCode source.

## Behavior

1. Add an **Auto-switch on quota limit** opt-in for each session. It is off by
   default and stored per session.
2. Observe `session.execution.failed`. Trigger only when its `data.sessionID`
   has auto-switch enabled and `data.error.type` is exactly one of:
   `provider.quota`, `provider.chatgpt-limit`, or
   `provider.chatgpt-workspace-limit`.
3. Do not trigger on `provider.rate-limit`, arbitrary 429 status, message text,
   or any unrecognized/malformed event.
4. Select the first configured model that is available and differs from the
   session's current model. Switch only the event's session through the
   existing session model endpoint.
5. Save the primary model only after a successful automatic switch. Preserve
   any already saved primary. A failed switch leaves saved state unchanged and
   shows a sanitized UI notification.
6. Perform at most one automatic switch per execution failure. Do **not**
   automatically retry or replay the failed prompt; the new model applies to a
   later user-submitted run. A later, distinct quota failure may move to the
   next configured fallback.
7. If no fallback is available, the server is offline/read-only, the session is
   still busy, or the event cannot be scoped safely, do nothing and report the
   reason without exposing provider response data.
8. Keep quota percentage/status unavailable. This is response-triggered
   fallback, not quota polling or a 5% threshold.

## Non-goals

- Reading credentials, auth databases, quota endpoints, provider messages, or
  response bodies.
- Triggering on transient rate limits or general provider errors.
- Retrying the failed prompt, silently editing the global default, or changing
  another session.
- Automatic behavior enabled by default.
- OpenCode host source/API changes.

## Verification and security

- Unit tests for allowlisted structured types, rate-limit/429/malformed
  rejection, per-session opt-in, ordered candidate selection, one-switch-per-
  execution guard, and saved-primary behavior on route success/failure.
- Typecheck and package/build verification: `bun run build`.
- Review the exact GUI event envelope and scope; ensure one session event routes
  only that session and duplicate delivery cannot cascade across fallbacks.
- Paladin review is mandatory because external provider-derived error data can
  trigger a privileged session model write.
- Actual Desktop/Web runtime click-through remains unverified unless performed
  on an isolated compatible host/client.
- Run the requested Anti-slop AFTER audit once the feature is complete; do not
  fix its findings until the owner approves specific items.
