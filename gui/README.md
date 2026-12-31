# Quota Fallback · GUI Panel

OpenCode Desktop sidebar panel (`id = "fallback"`, width `344px`, plus mobile
drawer) built against Desktop GUI contract `1.23` using `@opencode/plugin` and
`@opencode/ui`.

## Panel architecture

- **Full-height layout with pinned footer**: The active routing card,
  auto-switch toggle, and fallback queue scroll independently while the primary
  `Switch to <model>` button, inline error callout, and offline/busy notices
  stay pinned at the bottom.
- **Active routing card**: Displays the current model name and provider,
  session title (with session ID tooltip), live status badge (`Active`,
  `Fallback`, `Busy`, `Offline`), and an inline **Restore** action whenever a
  saved primary exists for the session.
- **Auto-switch card**: Per-session opt-in toggle (`auto-fallback-on-quota`,
  default off) paired with a live readiness badge (`Ready`, `Off`, `Busy`,
  `Offline`, `No model`, `Needs fallback`) and concise status copy.
- **Grouped fallback queue**: Ordered global list (`fallback-models`) inside a
  divided card with rank numbers, two-line model/provider rows, `Next` /
  `Current` badges, unavailability indicators, one-click direct switch per
  available row, drag-and-drop reordering (`ui.dragItem` + `ui.dropZone`), and
  keyboard-accessible up/down/remove controls.
- **Modular structure**: `init.ts` registers the window plugin, `controller.ts`
  wires services/events/state, `panel-view.ts` builds pure UI sections, and
  `fallback-policy.ts` / `auto-fallback-policy.ts` / `auto-fallback-runner.ts` /
  `session-routing.ts` isolate testable domain logic.
- **Icons and theming**: Uses OpenCode semantic color tokens so the panel
  follows the active light/dark theme, plus minimal `currentColor` SVG icons in
  `gui/icons/`.

## State and routing guarantees

- `fallback-models` (`Store.Value`, global): sanitized on load and update;
  malformed and duplicate entries are stripped while unavailable catalog entries
  remain visible so they can be removed.
- `saved-primary` (`Store.SessionValue`, per session): recorded only after a
  successful switch when not already set, and cleared on successful restore.
- `routeSessionModel` (`session-routing.ts`): POSTs to
  `/api/session/${encodeURIComponent(sessionId)}/model` and returns only
  `{ ok: true }` or `{ ok: false, message }` with sanitized error text.
- `consumeAutoFallbackEvent` (`auto-fallback-policy.ts`): enforces a shared
  process-memory execution gate keyed by `(serverId, sessionId)` so duplicate
  window events cannot cascade switches. Only `provider.quota`,
  `provider.chatgpt-limit`, and `provider.chatgpt-workspace-limit` trigger
  automatic routing; failed prompts are never retried.
