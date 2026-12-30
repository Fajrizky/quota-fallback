# OpenCode Rune Web access

This GUI plugin can be served to a compatible OpenCode Rune Web client when it
is installed on the **OpenCode server**. A Web client does not load a plugin
from your Desktop machine. Desktop and server installation are separate.

## Install on the server

Deploy the plugin package/directory on the OpenCode server in its discovered
plugin directory, `~/.config/opencode/plugins/<plugin-dir>`, or use a
configured local plugin path on that server. Ensure the deployed directory
contains the plugin's GUI bundle. Do not treat Desktop's one-launch
`opencode-desktop --plugin-dir "$PWD"` development command as server deployment.

Reload or restart the OpenCode server so it discovers the plugin. Approve the
plugin's `server-write` capability when prompted; it is required for the
explicit session model switch.

## Verify and use

Against the server's normal base URL, verify that the active plugin GUI bundle
is served:

```text
GET /api/plugin/gui?id=quota-fallback&include=files
```

Use the server's normal authorized access path if required; do not place auth
credentials in shared commands, logs, or reports. Then connect a compatible
Rune Web client to that server and look for the fallback panel.

Web runtime compatibility depends on the Rune Web build having embedded plugin
support. The API response confirms the active server bundle, not successful
Web rendering or operation. Actual Web click-through remains **unverified until
tested** against that server and client. This is not a claim that all legacy or
third-party OpenCode web clients support GUI plugins.

## Local Desktop development

The existing local Desktop workflow remains:

```sh
opencode-desktop --plugin-dir "$PWD"
```

This loads the plugin for that Desktop launch only; it does not install it on a
remote or local OpenCode server.
