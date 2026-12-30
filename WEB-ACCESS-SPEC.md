> **Superseded status:** This is historical context, not the current behavior
> specification. Current implementation behavior is documented in
> [AUTO-FALLBACK-SPEC.md](AUTO-FALLBACK-SPEC.md); current gates and runtime
> evidence are tracked in [MVP-RELEASE-QA.md](MVP-RELEASE-QA.md).

# Web Access Extension — Building Gate

## Goal

Make the existing manual fallback panel available to OpenCode Web clients
connected to the server where this plugin is installed, while preserving the
current Desktop panel and per-session-only model routing.

## API/source basis

- The OpenCode protocol exposes `GET /api/plugin/gui`; with `include=files`, its
  contract explicitly returns GUI source for “web and remote clients”
  (`dev-tools/opencode/packages/protocol/src/groups/plugin.ts`).
- The server handler returns the active plugin GUI bundle
  (`packages/server/src/handlers/plugin.ts`).
- The Rune browser app (`packages/desktop/apps/web`) depends on
  `opencode-desktop` with `embed-plugins`; its build embeds plugins for wasm
  (`packages/desktop/apps/web/Cargo.toml`,
  `packages/desktop/apps/desktop/build.rs`).
- The panel already routes actions through the selected session’s server
  endpoint. It does not use Desktop-only local filesystem or native services.

These source facts support the shared GUI-plugin path, but do not prove that a
particular remote deployment has a compatible Web build or that the plugin is
installed on its server.

## Scope

1. Preserve the existing GUI contract and fallback/switch behavior.
2. Document installation on the **OpenCode server** so its active GUI bundle is
   available to connected Web clients. Keep local Desktop development steps.
3. Document capability approval, server restart/reload, and how to confirm the
   panel appeared in the Web client.
4. Add a reproducible isolated-server smoke check, if the local CLI supports a
   disposable config/data directory without reading or mutating the host
   profile. Otherwise record the limitation and do not claim runtime proof.
5. Update the release QA matrix to distinguish package/build proof from an
   actual remote-Web click-through.

## Out of scope

- No OpenCode host/server source changes.
- No quota polling, credential access, auto-switch, or global model changes.
- No deployment or modification of the user’s live remote server/config.
- No separate companion web application.

## Acceptance

- Local Desktop usage remains supported.
- A user can follow the documented server-side installation to expose the
  plugin’s GUI bundle to a compatible Web client.
- Web switch and return actions still target only the routed session; existing
  unit and package tests pass.
- `server-write` remains the sole privileged capability and must be approved by
  the user.
- The release report clearly marks actual Web runtime click-through as
  **not run** unless tested against an isolated compatible Web server/client.

## Verification

- `bun run build` in this project.
- Package smoke in a disposable directory.
- Verify the host Web build with
  `pwsh scripts/web.ps1 -Check` from
  `dev-tools/opencode/packages/desktop`, if the wasm target/toolchain is
  available.
- No live remote server, profile, credentials, or session database is used.
