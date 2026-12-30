# OpenCode Session Fallback

OpenCode GUI plugin for manual, per-session model switching and optional
quota-error-triggered fallback to a configured model. It targets Desktop
contract 1.23 and compatible Rune Web clients.

For deployment to a compatible OpenCode Rune Web client, see
[WEB-ACCESS.md](WEB-ACCESS.md). Web use requires installing the plugin on the
OpenCode server; Desktop's `--plugin-dir` launch option is not server
installation.

## Run locally

From this folder, launch Desktop with the plugin for that launch:

```sh
opencode-desktop --plugin-dir "$PWD"
```

Approve the plugin's `server-write` capability when OpenCode asks. This
capability is needed for session model switching, whether requested manually or
triggered by an opted-in structured quota error. The plugin does not edit
provider configuration or the global default model.

## Develop and verify

```sh
bun install
bun run typecheck
bun test
bun run verify:package
bun run build
```

The Desktop GUI contract is `1.23`, matching OpenCode `2.6.7`.

## Behavior and limits

- Fallback models are selected from the active OpenCode model catalog and kept
  in an ordered list.
- Switch and return actions affect only the session routed to the open panel.
- The primary model is saved per session after a successful switch.
- ChatGPT quota remains **unknown/unavailable**. The plugin does not access the
  stored sign-in credential, poll quota, estimate remaining quota, or switch at
  a percentage threshold.
- Optional automatic fallback is off by default and can be enabled per session.
  It reacts only to `provider.quota`, `provider.chatgpt-limit`, and
  `provider.chatgpt-workspace-limit` structured errors for that session—not
  generic HTTP 429 or `provider.rate-limit`. It switches the session model for a
  later run; it does not retry or replay the failed prompt.
- No API key or other provider credential is requested or stored.

## Release validation

`bun run build` runs typecheck, unit tests, and package verification. These
checks do not prove Desktop or remote Web runtime behavior. Desktop and Web
click-through are **not run** unless a release report records isolated runtime
evidence. Security review is a release gate, not implied by a successful build;
see [MVP-RELEASE-QA.md](MVP-RELEASE-QA.md).

## Disable

In Desktop, disable or reload under Settings > Extensions > Plugins. For Web,
disable/remove the plugin on the OpenCode server and restart or reload it.
The one-launch `--plugin-dir` option does not add the path to global OpenCode
configuration or install the plugin on a remote server.
