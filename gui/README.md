# Quota Fallback · GUI panel

## Design rationale

Design Read: a compact session utility for OpenCode users choosing a model for
the current run, with native Desktop controls and a predictable information
order. Dials: ENERGY 1 / RHYTHM 1 / MOTION 1. The calm hierarchy keeps session
identity, fallback order, and actions easy to scan; no decorative motion is
needed for this task.

The panel keeps manual fallback as a deliberate routing decision and offers a
separate, default-off “Auto-switch on quota limit” opt-in per session. Automatic
routing only reacts to normalized OpenCode quota failure types; it does not
inspect provider response text or retry the failed prompt. The routed session is
identified before the controls; the ordered fallback list stays scannable with
numbered rows and keyboard-focusable up/down/remove buttons. Primary and
fallback actions are explicit, full-width native buttons, with disabled,
loading, empty, offline/read-only, missing-primary, and request-error states
described in place. All colors use OpenCode semantic tokens so the panel follows
the user's active system theme.

The list is global and ordered (`Store.Value("fallback-models")`); malformed
entries are ignored and the persisted list is repaired on setup. Configured
models remain visible when absent from the current catalog, marked unavailable
so they can still be removed. The saved primary is per session
(`Store.SessionValue("saved-primary")`) and is saved only after a successful
switch. Manual requests target `PanelProps.sessionId`; automatic requests target
the `sessionID` from the matching quota-failure event and its emitting server.
Both session IDs are encoded as one path component. Quota is always stated as
unknown; there is no quota polling or authentication logic.

`routeSessionModel` accepts a structural server request interface and a session
plus model ids. It POSTs the encoded session route and model payload, returning
only `{ ok: true }` or `{ ok: false, message }`; HTTP and transport failures
use generic user-facing text and never expose response bodies or exception
details. Switching chooses the first configured model present in the catalog
that differs from the routed session's current model. Automatic routing is
limited to the failed session, requires a live writable server and idle session,
and consumes one execution failure before routing so duplicate window delivery
cannot cascade to another fallback. One shared process-memory gate, keyed by
server and session, requires a matching execution start and resets on app
restart; success and interruption also clear the armed state. Only `provider.quota`,
`provider.chatgpt-limit`, and `provider.chatgpt-workspace-limit` trigger routing;
quota polling, percentage thresholds, HTTP 429, and `provider.rate-limit` do
not. The failed prompt is never retried or replayed.

## Contract references

Implemented against Desktop GUI contract 1.23:

- `defineWindow`, `AddPanel`, `PanelSpec.render`: `api.md` §§ Modules and globals,
  Contexts, Contributions, `PanelSpec` (lines 20–27, 61–93, 113–138, 4639–4668).
- `Sessions.Routed`, `Models.List`, `Server.RequestAsync` and
  `Server.IsLive`/`CanWrite`: `api.md` lines 144–185.
- `Store.Value`, `SessionValue`, `Memory`, `StoreValue.Version`: `api.md`
  lines 219–227 and 3829–3848.
- Native `ui.*` layout, buttons, select, and semantic tokens: `api.md`
  lines 805–860, 898–943, 2245–2282, 2664–2682, 2812–2825.
- Model/session fields and response shape: `api.md` lines 3457–3487,
  3501–3513, 3582–3591.

The GUI-only source uses `@opencode/plugin` and `@opencode/ui`; no legacy
Electron surface is used.
