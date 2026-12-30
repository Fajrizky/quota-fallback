# QA dan Rilis MVP — Manual Model Fallback

## Scope

Plugin GUI OpenCode Desktop/Rune contract 1.23: menyimpan urutan fallback,
menampilkan model pada session yang dirutekan, melakukan switch manual hanya
pada session tersebut, dan menyediakan return-to-primary. Auto-switch opsional
dan off secara default per sesi; hanya error terstruktur `provider.quota`,
`provider.chatgpt-limit`, atau `provider.chatgpt-workspace-limit` yang
memicunya. Tidak ada quota polling/threshold, trigger HTTP 429 atau
`provider.rate-limit`, maupun retry/replay prompt gagal. Lihat
[AUTO-FALLBACK-SPEC.md](AUTO-FALLBACK-SPEC.md).

## Isolasi

- Project ini non-git. Tidak menggunakan `git init`/worktree.
- Unit tests berjalan lokal tanpa server/provider/auth.
- Uji package dijalankan di direktori temporary disposable, bukan dengan
  mengubah config atau database OpenCode host.
- Jangan membuka Desktop terhadap profil pengguna utama untuk validasi.
  Live Desktop E2E hanya setelah tersedia profil macOS test terpisah atau
  mekanisme data-dir override yang terverifikasi.
- `node_modules/` sudah dibuat oleh `bun install`; jangan hapus otomatis.
- Arsip `../../../_staging/archive/opencode-quota` read-only.

## DAG QA

```text
domain tests ───────┐
GUI contract check ─┼──> package allowlist check ──> release candidate review
manual route review ┘                                  └─> security audit
```

## Gate wajib sebelum release

1. **Static/type gate**
   - `bun run typecheck`
   - Memeriksa source GUI terhadap SDK Desktop yang dipatok.
2. **Policy unit gate**
   - `bun test`
   - Uji urutan fallback, inventory mismatch, duplikat, current exclusion,
     invalid persisted entries, empty list, serta collision-safe model key.
   - Uji event `session.execution.failed`: hanya error quota terstruktur yang
     di-allowlist memicu kandidat; HTTP 429/rate-limit, event malformed, dan
     duplikat dalam satu eksekusi harus diabaikan.
    - Pastikan `succeeded` dan `interrupted` membersihkan gate eksekusi.
   - Pastikan auto mode opt-in per sesi dan error turn tidak di-retry otomatis.
3. **Package gate**
   - `bun run verify:package`
    - Hanya `package.json`, `README.md`, dan `gui/**` boleh dipaketkan;
      `gui/plugin.toml`, GUI entry, dan helper routing harus ada.
    - Verifier memastikan auto-fallback policy dan runner ikut terpaket.
   - Tidak ada tests, node_modules, env, credential, auth/session DB, absolute
     workspace schema path, atau file arsip.
4. **Build gate**
   - `bun run build` wajib menjalankan typecheck + tests + package verification.
5. **Manual contract review**
   - Verifikasi model switch memakai `POST /api/session/{sessionID}/model` dengan
     `Model.Ref`; `sessionID` di-encode sebagai satu path segment.
   - Manual UI request hanya dilakukan setelah aksi pengguna dan hanya pada
     routed session; kontrol manual disabled ketika server offline/read-only atau
     session busy.
   - Kegagalan switch tidak menampilkan raw response body/provider payload.
   - Tidak ada provider credential/auth read, quota request, provider config
     write, atau perubahan global default model.
   - Auto mode hanya mengklasifikasikan `error.type`; tidak menyimpan atau
     menampilkan message, `response.body`, atau provider payload.
6. **Security review**
   - Paladin memeriksa batas RPC/API session mutation, path/session scoping,
     persisted Store values, error display, dan package contents.
   - Tidak ada unresolved blocker/high finding.
7. **Desktop runtime smoke (dibatasi)**
   - Dijalankan hanya pada OpenCode Desktop test profile terisolasi.
   - Klik-through: panel buka, tambahkan/reorder/remove fallback, switch,
     return, disabled/read-only, no-session, busy session, unavailable quota,
     serta auto-switch opt-in dan perilaku trigger.
   - Pastikan session lain/default tetap sama dan reload tidak merusak settings.
   - Jika tidak tersedia isolated Desktop profile, tandai **not run**; jangan
     mengklaim fully Desktop-QA.
8. **Remote Web runtime (terpisah dari build/package)**
   - Package verification dan `bun run build` membuktikan pemeriksaan paket dan
     host/build, bukan Web client remote berhasil memuat atau menjalankan GUI.
   - Untuk Web smoke, plugin harus terpasang pada OpenCode server (lihat
     `WEB-ACCESS.md`), server di-reload/restart, dan `server-write` disetujui.
     Verifikasi bundle aktif melalui
     `GET /api/plugin/gui?id=quota-fallback&include=files`.
   - Runtime click-through **not run** kecuali diuji pada server terisolasi dan
     Rune Web build kompatibel yang memiliki embedded plugin support. Jika
     belum diuji, laporkan **not run / unverified**. Jangan menggeneralisasi
     dukungan ke semua klien Web legacy atau pihak ketiga.

## Package smoke di temporary directory

```sh
set -eu
TMP_BASE="/private/var/folders/lm/jd9p0ry91l90lcxy1rv9fnqh0000gp/T/opencode"
SANDBOX="$(mktemp -d "$TMP_BASE/quota-fallback-release.XXXXXX")"
trap 'case "$SANDBOX" in "$TMP_BASE"/quota-fallback-release.*) rm -rf "$SANDBOX";; *) exit 90;; esac' EXIT
npm pack --pack-destination "$SANDBOX" >/dev/null
tar -tzf "$SANDBOX"/*.tgz
```

Inspect the archive against the allowlist. This tests package creation only;
it does not claim the Desktop host loaded the plugin. Do not run this command
against a path outside the approved temp root.

## Test matrix

| Area | Pass case | Failure case |
|---|---|---|
| Models | configured available candidates retain order | missing, duplicate, malformed, current model |
| Session | only target session changes | other session/default changes, busy session, rejected request |
| Persistence | fallback list and saved primary survive reload | malformed or stale Store value crashes UI |
| Auto trigger | opted-in session switches on explicit quota type once | 429/rate-limit or duplicate event cascades through fallbacks |
| UI | no-session, empty, ready, busy, offline, error | inaccessible/dead control or stale route |
| Quota honesty | unknown/unavailable text | fabricated percent or automatic quota trigger |
| Security | generic sanitized switch failure | response body, credentials, or host config exposed |
| Package | allowlisted package contents | missing GUI export, workspace path, tests, secret |

Current evidence: automated checks and security review must be recorded with
commands/results in the release report; this document alone does not establish
that they passed. Desktop and remote Web click-through are **not run** absent
recorded isolated-runtime evidence.

## Release report

The current evidence snapshot is in [RELEASE-REPORT.md](RELEASE-REPORT.md);
it is conditional and does not constitute runtime sign-off.

Produce a short report containing:

- OpenCode/SDK target and package version;
- command + exit code for typecheck, unit tests, package verification, build;
- package manifest/checksum;
- security review result;
- Desktop runtime smoke result: pass / not run, with isolation evidence;
- remote Web runtime click-through: pass / not run, naming the compatible
  server/client tested; bundle/API or build checks alone are not click-through;
- explicit limitation: ChatGPT quota is not read, so no automatic 5% fallback.

No publish, global plugin activation, or user-config mutation is part of this MVP.
