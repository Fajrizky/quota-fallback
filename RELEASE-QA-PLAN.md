# Rencana Rilis dan QA Otonom — OpenCode Quota Fallback

> Rencana ini adalah jalur masa depan untuk quota-aware auto-switch. Setelah
> API spike, MVP yang disetujui menjadi manual model fallback tanpa quota polling.
> Gate aktual MVP ada di `IMPLEMENTATION-SPEC.md`; rencana QA yang berlaku untuk
> scope tersebut ada di `MVP-RELEASE-QA.md`.

## Hasil akhir yang dituju

Rilis plugin Desktop yang:

- hanya memakai kuota berotoritas `provider_reported` untuk keputusan otomatis;
- memakai provider/model yang sudah dikonfigurasi dan terhubung di OpenCode;
- memindahkan model hanya pada sesi sasaran, tidak mengubah default global;
- fail-closed pada kuota `unknown`, stale, error, atau `locally_derived`;
- dapat dibangun, diuji, dipaketkan, dan diuji ulang dari artefak release di
  lingkungan terisolasi.

“Fully QA otonom” berarti seluruh skenario yang dapat disimulasikan berjalan
otomatis tanpa interaksi manusia. Klaim validasi terhadap kuota/provider asli
hanya boleh dibuat bila tersedia akun dan endpoint test khusus yang aman serta
otomatis. Fixture/mock tidak membuktikan bahwa provider live benar-benar
melaporkan nilai atau auth yang sama.

## Batas lingkungan dan keamanan

### Lingkungan terisolasi

- Jangan menguji dengan config, session DB, auth DB, keychain, atau kredensial
  OpenCode utama milik pengguna.
- Sediakan workspace disposable dan profil OpenCode terpisah. Tahap awal harus
  membuktikan mekanisme isolasi yang didukung versi OpenCode target:
  `--standalone`/config dir terpisah bila berlaku; untuk Desktop GUI gunakan
  profil macOS test terpisah jika aplikasi tidak mendukung data-dir override.
- Jalankan mock quota API hanya pada loopback dengan fixture deterministik.
  Gunakan port ephemeral dan fixture synthetic; tidak ada payload/prompt nyata.
- Jika membutuhkan credential untuk smoke test live, gunakan akun provider test
  khusus dengan scope minimum dari secret store CI. Credential tidak masuk repo,
  log, artifact, screenshot, atau report.
- Semua output, cache, build, dan OpenCode data uji diarahkan ke direktori
  disposable yang unik. Cleanup hanya menghapus direktori yang dibuat run ini
  setelah memastikan path berada di sandbox.
- Plugin tidak boleh membaca atau mengubah `~/.config/opencode`,
  `~/.local/share/opencode`, database auth/session, atau config provider host.

### Isolasi source

Project ini tercatat `git: false`; jangan `git init` dan jangan memakai
`git worktree` pada folder ini. Implementasi dilakukan di copy sandbox yang
dibuat eksplisit oleh runner, atau setelah pemilik memilih repository/remote.
Source asli hanya menerima perubahan yang disetujui pada tahap implementasi.
Proyek referensi `../../../_staging/archive/opencode-quota` selalu read-only.

## Dependency graph

```text
A. Scope/provider decision + plugin API spike
 ├── B. Disposable environment + mock provider harness
 ├── C. Quota domain contract + state-machine tests
 └── D. Package/GUI skeleton and RPC contract
      B + C + D → E. Provider adapter #1
      C + D + E → F. Session routing/manual fallback
      D + F     → G. Desktop GUI and end-to-end automation
      E + F + G → H. Security, resilience, and compatibility gates
      H         → I. Release package, package smoke, release candidate
```

Independent tasks may run concurrently only with disjoint file ownership.
Adapter, routing, and GUI integration must be serialized at their shared
contracts.

## Tahap 0 — Keputusan produk dan spike kompatibilitas

**Keputusan wajib**

- Provider/model utama dan satu fallback pertama.
- Mode MVP: notifikasi/manual switch atau auto-switch.
- Target versi OpenCode Desktop dan versi minimum yang didukung.
- API/provider quota source, definisi “remaining 5%”, reset window, serta model
  yang cocok sebagai fallback.

**Eksperimen**

- Buat spike minimal di copy sandbox, bukan di source utama.
- Verifikasi SDK V2 untuk GUI/server/RPC dan `session.switchModel`.
- Buktikan perpindahan lintas-provider bila dibutuhkan; hook
  `experimental.model.resolve` sendiri bukan bukti karena ia dibatasi ke provider
  yang sama.
- Uji mekanisme profil/config Desktop terisolasi dan bukti bahwa host config,
  session, auth, dan keychain tidak disentuh.

**Gate keluar**

- Keputusan tertulis dan Building Gate disetujui sebelum implementasi produk.
- Bila quota API/provider auth atau isolasi Desktop tidak dapat diverifikasi,
  batasi MVP ke status/notifikasi dan manual switch; jangan mengklaim auto route.

## Tahap 1 — Harness QA disposable

**Implementasi harness**

- Script bootstrap membuat sandbox unik, menulis config sintetis minimal,
  menyalakan mock HTTP provider, menjalankan OpenCode server terisolasi dan
  mencatat path serta PID milik run.
- Mock punya skenario: 100%, 6%, 5%, 4%, 0%, reset window berubah, 401, 403,
  429, 5xx, timeout, malformed JSON, stale response, serta concurrent calls.
- Stub credential selalu sintetis; tes memastikan plugin tidak meminta atau
  membaca credential host.
- Runner teardown menghentikan hanya proses dengan PID yang dibuat run dan
  menghapus hanya sandbox bertanda run ID.
- Simpan artefak diagnostik yang disanitasi: hasil test, screenshot lokal,
  log tersanitasi, versi aplikasi, dan manifest package. Jangan simpan prompt,
  response, header auth, key, atau DB asli.

**Gate keluar**

- Uji containment: sandbox berada pada root temp disposable yang disetujui,
  mock bind ke loopback, dan pemeriksaan sebelum/sesudah membuktikan config host
  tidak berubah.
- Tes cleanup idempotent dan tidak menerima path di luar sandbox.

## Tahap 2 — Kontrak domain dan routing deterministik

Bangun dan uji tanpa provider/network:

- Snapshot menyertakan provider/model, `authority`, status, persentase nullable,
  reset time, `fetchedAt`, dan error tersanitasi.
- Hanya `provider_reported`, fresh, provider/model yang cocok, dan nilai valid
  dapat memicu threshold.
- Batas: nilai `5%` memenuhi ambang `<= 5`; nilai invalid/stale/unknown tidak.
- Hysteresis default contoh: trigger `<=5%`, pulih `>=10%`; konfigurasi harus
  validasi rentang dan mencegah flapping.
- Cooldown, dedup, batas switch per session/turn, fallback ordering, model
  availability/capabilities, dan explicit rollback.
- Model provider error/429 hanya meminta refresh/menunjukkan error; tidak
  dianggap bukti kuota 0%.

**Gate keluar**

- Unit/property tests deterministik lulus untuk seluruh boundary dan state
  transition.
- Coverage domain ditetapkan dan diukur oleh runner; target awal 100% branch
  untuk policy/state machine, bukan klaim coverage seluruh aplikasi.

## Tahap 3 — Adapter kuota provider pertama

- Adaptasi ide kontrak proyek arsip quota (`QuotaProvider`, otoritas row,
  credential source) tanpa menyalin aplikasinya atau membaca database auth.
- Credential diperoleh hanya melalui OpenCode API resmi yang berlaku bagi
  provider tersebut; jika credential endpoint tidak tersedia lewat API aman,
  provider itu tidak didukung oleh auto-switch.
- Mock contract tests untuk respons normal, null/unknown, auth failure,
  throttling, timeout, API drift, reset window, dan cache.
- Live smoke test opsional hanya jika provider memiliki akun/sandbox test dan
  secret CI tersedia; log disensor dan limit pemanggilan kecil.
- Adapter harus memberikan metadata sumber/version dan membedakan data provider
  dari local estimate.

**Gate keluar**

- Seluruh fixture lulus; adapter menghasilkan unknown/error, bukan angka palsu.
- Tidak ada log atau artifact mengandung credential/payload sensitif.
- Jika live provider tidak punya sandbox, laporkan “contract-tested only”; jangan
  menandai live provider QA sebagai lulus.

## Tahap 4 — Server plugin, RPC, dan sesi

- Implementasi entrypoint server V2 dan RPC typed untuk konfigurasi, snapshot,
  refresh, status, dan fallback action.
- Manual switch adalah default MVP: aksi eksplisit untuk sesi terpilih.
- Validasi bahwa model target ada/tersedia, koneksi provider siap, kemampuan
  model cocok, dan session ID milik server/location yang benar.
- Pengujian: session A switch, session B tidak berubah; default global tetap;
  target hilang; provider disconnect; session busy; API switch reject; retry
  tidak menggandakan perpindahan; rollback.
- Tidak melakukan transform/write provider config sebagai efek samping.

**Gate keluar**

- Integration tests dengan OpenCode server disposable lulus.
- Bukti state sebelum/sesudah menunjukkan hanya sesi target berubah.

## Tahap 5 — Desktop GUI dan E2E

- GUI menunjukkan model/provider aktif, status kuota, authority, umur snapshot,
  reset time jika ada, alasan fallback, serta model berikutnya.
- Pilihan settings: primary, fallback berurutan, threshold, refresh, manual vs
  auto, dan opsi recovery. Validasi input dan preview dampak.
- Interaksi berbahaya (auto-switch/cross-provider) default off dan memerlukan
  enable eksplisit. Unknown/stale/local estimate tetap memblokir otomatisasi.
- Jalankan Desktop test profile disposable dengan fixture mock:
  setup → quota 4% → notification/action → switch session → verify request
  berikut memakai fallback → return to primary → verify host state unchanged.
- Automasi UI memilih tool yang benar-benar kompatibel dengan Desktop target.
  Bila tidak ada driver stabil, siapkan harness GUI resmi yang tersedia; jangan
  menyamakan unit test dengan UI E2E.

**Gate keluar**

- E2E lulus pada build Desktop target dan setidaknya satu ukuran/window state
  yang relevan; screenshot/artifact disimpan tersanitasi.
- Uji startup/reload, plugin disabled, RPC disconnect/reconnect, dan app close.

## Tahap 6 — Auto-switch (opsional, terpisah dari MVP)

Auto-switch baru dibuka setelah routing spike membuktikan perilaku request
berikut pada versi target:

- Hanya fresh `provider_reported <= threshold`.
- Hanya sesi yang opt-in; tidak mengubah default global dan tidak silently
  pindah sesi lain.
- Menangani provider/model berbeda sesuai kemampuan API terbukti.
- Cooldown, hysteresis, maksimum perpindahan, dedup, circuit breaker, dan
  rollback bekerja saat provider gagal.
- Ada pemberitahuan sebelum/ketika switch, beserta tombol kembali.

Jika batas API OpenCode tidak dapat mengarahkan request berikut secara konsisten,
hapus auto-switch dari rilis; tawarkan manual switch atau gateway yang memang
menyediakan routing sebagai produk terpisah, bukan workaround diam-diam.

## Tahap 7 — Quality, security, dan compatibility

**Pemeriksaan otomatis**

- Formatting/lint, typecheck, unit tests, integration tests, GUI E2E, build.
- Package analysis: hanya file allowlisted, entrypoint benar, tidak ada source
  test, local path absolut, `.env`, auth DB, token, atau fixture sensitif.
- Dependency audit/SBOM jika toolchain project mendukung; pin versi runtime/API
  yang diuji dan cek lisensi/dependency.
- Resilience: restart server, plugin reload, offline provider, malformed
  response, event loop, timer cleanup, concurrency, memory/cache bounded.
- Compatibility: versi minimum dan versi target desktop; uji backward/forward
  config migration.

**Security review wajib**

- Paladin audit karena trust boundary meliputi credential, provider response,
  RPC, filesystem/config, dan session model mutation.
- Verifikasi TLS/host allowlist, SSRF protection untuk custom endpoint, timeout,
  response size limit, log redaction, least privilege, credential lifetime,
  permission boundary, dan config injection.
- Temuan severity tinggi/blocker harus diperbaiki dan dites ulang sebelum RC.

## Tahap 8 — Release candidate dan package QA

1. Bersihkan hanya output sandbox buatan runner; tidak melakukan clean pada
   workspace host atau folder dependency pengguna.
2. Build dengan lockfile dan toolchain yang tercatat.
3. Buat package release; simpan checksum dan manifest file.
4. Instal package hasil packing ke OpenCode sandbox baru—bukan memakai symlink
   source development.
5. Jalankan ulang smoke server + Desktop GUI + test matrix inti terhadap package
   itu.
6. Verifikasi uninstall/disable dan reload tanpa mengubah provider/account.
7. Produce release report otomatis: commit/source snapshot ID, versi runtime,
   test commands, exit codes, hasil live-vs-mock, checksum, dependency audit,
   dan daftar batasan.

**Release gate**

- Semua required checks hijau dari clean sandbox dan package yang akan dirilis.
- Tidak ada test flaky yang diabaikan; retry dicatat dan root cause diselesaikan.
- Tidak ada blocker/high security finding.
- Tidak ada secret, data personal, config host, atau file arsip berubah.
- Scope MVP dan batas provider didokumentasikan di README/release notes.
- Jika live test tidak tersedia, rilis menyebutnya sebagai keterbatasan eksplisit.

## Perintah QA yang akan diwajibkan

Script konkret ditentukan setelah scaffold/toolchain dipilih. Kontrak package
script yang diharapkan:

```text
npm run format:check
npm run lint
npm run typecheck
npm test
npm run test:integration
npm run test:e2e
npm run build
npm run verify:package
npm run smoke:package
npm run verify:isolated
```

CI/release runner harus menjalankan semua required scripts secara berurutan,
mengumpulkan exit code tiap command, berhenti saat required gate gagal, lalu
mengeluarkan satu report mesin yang memuat ringkasan tanpa raw secret/log.
Script yang belum didukung toolchain tidak boleh dibuat sebagai no-op; tentukan
alternatif yang dapat dibuktikan sebelum gate disetujui.

## Matriks skenario minimum

| Area | Skenario positif | Skenario negatif/boundary |
|---|---|---|
| Kuota | 100%, 6%, 5%, 4%, 0%, reset | unknown, stale, local estimate, invalid %, clock skew |
| API | response valid, refresh, cache hit | 401/403, 429, 5xx, timeout, malformed, response besar |
| Routing | fallback urutan pertama sehat, manual rollback | unavailable, wrong capability, cross-provider unsupported |
| Session | sesi target berubah | sesi lain/default global tidak berubah; session busy/deleted |
| UI | status dan alasan tampil | plugin off, RPC hilang, state stale, invalid config |
| Security | sanitized provider response | credential leak, SSRF, hostile URL, config injection |
| Lifecycle | start/reload/close/reconnect | timer bocor, duplicate event, crash/restart |
| Release | packed artifact install/smoke | missing export/file, dev-only path, unexpected package content |

## Runbook otonom

```text
1. Validasi runner berada di sandbox dan project reference read-only.
2. Rekam versi toolchain/OpenCode; pastikan tidak ada host credential dipakai.
3. Buat sandbox unik + mock provider + disposable OpenCode config/profile.
4. Jalankan format/lint/typecheck/unit/integration.
5. Jalankan build dan GUI E2E dengan fixture synthetic.
6. Package, inspeksi isi/checksum, instal package pada sandbox kedua.
7. Jalankan package smoke dan regression subset.
8. Jalankan secret scan pada diff/artifact tanpa mencetak temuan sensitif.
9. Jalankan security/dependency checks dan validasi cleanup containment.
10. Keluarkan report JSON/Markdown tersanitasi; cleanup proses/data sandbox saja.
11. Tandai live provider QA terpisah: passed / unavailable / not run.
```

Jika runner crash, jangan otomatis menghapus folder tanpa memeriksa marker/path
run dan memastikan tidak ada proses lain yang menggunakan folder tersebut.
Tidak ada command cleanup yang boleh menerima root workspace sebagai target.

## Artefak rilis

- Source/plugin package dan checksum.
- QA report mesin + ringkasan manusia, berisi exit code per gate.
- Test matrix hasil pass/fail dan mock/live classification.
- Desktop screenshots/video pendek yang bebas data sensitif.
- SBOM/dependency report bila tersedia.
- README install/config/disable/uninstall, daftar provider yang benar-benar
  didukung, compatibility matrix, privacy/security note, serta known limitations.
- Release notes dengan perilaku fallback dan perbedaan manual vs otomatis.

## Hal yang masih harus diputuskan

Rencana ini belum menyatakan bahwa semua provider atau semua setup Desktop dapat
diuji live secara otonom. Sebelum coding, pemilik perlu memilih provider/model
pertama, versi OpenCode target, dan apakah ada akun/sandbox provider test.
Keputusan tersebut tidak menghalangi pembuatan fixture/mock harness, tetapi
menentukan apakah live provider QA dan auto-switch dapat menjadi release gate.
