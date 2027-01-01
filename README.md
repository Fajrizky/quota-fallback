# OpenCode Quota Fallback

OpenCode Desktop GUI plugin for manual, per-session model switching and optional
auto-switching on explicit structured quota errors. Targets OpenCode Desktop GUI
contract `1.23` (`@opencode/plugin 2.6.7`). Rune Web compatibility is unverified;
see [WEB-ACCESS.md](WEB-ACCESS.md) for server setup and verification steps.

## Features

- **Per-session model switching**: Switch the active routed session to the next
  available model in your fallback queue, and restore the saved primary model in
  one click.
- **Ordered fallback queue**: Add models from the active server catalog,
  reorder with drag-and-drop or up/down buttons, and keep unavailable models
  visible for easy cleanup.
- **Optional auto-switch on quota errors**: Off by default per session. Reacts
  only to structured OpenCode quota errors (`provider.quota`,
  `provider.chatgpt-limit`, `provider.chatgpt-workspace-limit`), never generic
  HTTP 429 or `provider.rate-limit`.
- **Zero credential handling**: Requests only the `server-write` capability for
  session model routing. Does not read credentials, poll quota, or replay failed
  prompts.

## Install

### OpenCode Desktop (persistent)

Copy the plugin files into your OpenCode Desktop plugins directory:

```sh
mkdir -p ~/.config/opencode/plugins/quota-fallback
cp package.json README.md LICENSE WEB-ACCESS.md ~/.config/opencode/plugins/quota-fallback/
cp -R gui ~/.config/opencode/plugins/quota-fallback/
```

Then reload or enable **Quota Fallback** under **Settings > Extensions > Plugins**
(or restart OpenCode Desktop) and approve the `server-write` capability when
prompted.

### OpenCode Desktop (single launch / development)

From this repository root:

```sh
opencode-desktop --plugin-dir "$PWD"
```

This loads the plugin for that launch only without modifying your global
OpenCode configuration.

### OpenCode Rune Web

Web use requires installing the plugin on the OpenCode server. See
[WEB-ACCESS.md](WEB-ACCESS.md) for server deployment and verification steps.

## Develop and verify

```sh
bun install
bun run typecheck
bun test
bun run verify:package
bun run build
```

## Behavior and limits

- Fallback models are chosen from the active OpenCode model catalog in your
  configured order.
- Switch and restore actions apply only to the session routed to the open panel.
- The primary model is saved per session only after a successful switch.
- Quota usage is **not monitored or estimated**. There is no quota polling or
  percentage-threshold switching.
- Automatic fallback switches the session model for subsequent runs; it never
  retries or replays a failed prompt.

## Disable or uninstall

- **Desktop**: Disable or reload under **Settings > Extensions > Plugins**, or
  remove `~/.config/opencode/plugins/quota-fallback`.
- **Web**: Remove the plugin from the OpenCode server and restart or reload it.

## License

[MIT](LICENSE)
