# Release readiness snapshot

**Status: CONDITIONAL — not approved for release.** This records current
evidence; it is not a runtime-QA sign-off. No publish, global activation, or
user-config mutation has been performed.

## Target

- Package: `opencode-quota-fallback@0.1.0`
- GUI contract: `1.23`; SDK dependency: `@opencode/plugin 2.6.7`

## Completed checks

| Check | Result |
|---|---|
| `bun run build` | Exit 0: typecheck passed, 22 tests passed, package verifier passed |
| `bun run verify:package` | Passed; package contains 10 allowlisted files |
| `npm pack` smoke | Passed; 10 files; SHA-256 `cfdefe5d66bca9fd541ce75498078d3e250cf25f2fbef5d86e1438613ff0eddf` |
| Configured plugin copy parity | `diff -rq gui ~/.config/opencode/plugins/quota-fallback/gui` exit 0 |
| Paladin source review | No supported security blocker found; runtime behavior not covered |

The package archive used for the checksum was created in the approved temporary
directory and removed after inspection. Recreate the archive to reproduce the
checksum before distributing a release artifact.

## Open release gates

- **Desktop smoke: NOT RUN.** Requires an isolated Desktop profile and a
  confirmed safe launch procedure. Do not use the primary profile.
- **Rune Web click-through: NOT RUN.** Requires an isolated server and compatible
  Rune Web client. A successful build or GUI-bundle API response is not a
  click-through result.
- **Test host details: pending.** Fill these in only when supplied; do not put
  credentials, tokens, or API keys in this report:
  - Isolated server base URL: pending
  - Rune Web build/version: pending
  - Desktop build/version and isolated profile procedure: pending
  - Test session and isolation evidence: pending

Until both runtime gates have recorded results, release status remains
**CONDITIONAL**. ChatGPT quota is not read or estimated, so there is no
percentage-based (including 5%) fallback.
