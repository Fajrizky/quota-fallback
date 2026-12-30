> **Superseded status:** This is historical context, not the current behavior
> specification. Current implementation behavior is documented in
> [AUTO-FALLBACK-SPEC.md](AUTO-FALLBACK-SPEC.md); current gates and runtime
> evidence are tracked in [MVP-RELEASE-QA.md](MVP-RELEASE-QA.md).

# Strategi Implementasi — OpenCode Manual Model Fallback

> Scope MVP dipersempit setelah API spike dan keputusan pengguna. Implementasi
> sekarang hanya manual model switch per sesi. Quota ChatGPT unknown/unavailable;
> auto-switch threshold tidak termasuk MVP.

## Sasaran

Bangun plugin lokal OpenCode Desktop untuk mengatur urutan fallback dan
memindahkan sesi terpilih secara manual ke model yang sudah tersedia. Plugin
tidak mengelola credential, membaca database auth, menulis konfigurasi provider,
atau mengklaim mengetahui kuota OpenAI.

## Prinsip keputusan

1. **Bukti sebelum klaim.** Tidak menampilkan nilai kuota tanpa sumber publik
   yang bisa diverifikasi.
2. **Reuse pola, bukan salin seluruh proyek.** Rujuk adapter/status di
   `../../../_staging/archive/opencode-quota`; bangun kontrak kecil yang cocok untuk
   fallback. Arsip tetap read-only.
3. **Manual saja.** Model berubah hanya setelah aksi eksplisit pada sesi target.
4. **Scope sesi.** Jangan mengubah default model global. Setiap keputusan harus
   menyasar sesi tertentu dan dapat dijelaskan/di-rollback.
5. **Lintas-provider belum dijanjikan.** Hook model-resolve yang terdokumentasi
   hanya mengizinkan provider yang sama. Uji API `session.switchModel` untuk
   perpindahan lintas-provider pada versi desktop yang dipilih sebelum
   mengaktifkannya.

## Tahapan dan artefak

### Tahap 0 — API spike (selesai)

**Aktivitas**

- OpenCode plugin API tidak bisa membaca credential ChatGPT sign-in yang sudah
  tersimpan; adapter arsip mengakses internal auth dan tidak disalin.
- GUI contract 1.23 menyediakan `Sessions`, `Models`, `Server`, dan `Store`.
- `session.switchModel` menerima provider/model reference; desktop write perlu
  capability `server-write`.

**Artefak keluar**

- Pengguna memilih OpenAI utama, daftar fallback tersusun, manual switch, dan
  quota unknown; Building Gate revisi disetujui.

**Gagal jika** provider tidak menyediakan data kuota yang dapat diverifikasi
atau auth tidak dapat dipakai lewat API/plugin resmi. Dalam hal itu, provider
tersebut tidak masuk auto-switch MVP.

### Tahap 1 — Domain dan simulasi routing

**Aktivitas**

- Validasi pilihan model dari Store, key provider/model collision-safe, dan
  urutan kandidat terhadap inventory model aktif.
- Uji malformed persisted state, candidate unavailable, duplikat, dan request
  model session yang ditolak tanpa menyimpan primary palsu.

**Artefak keluar**

- Unit test deterministik untuk fallback ordering dan routing request.
- Tidak ada ketergantungan runtime ke proyek arsip.

### Tahap 2 — Quota status jujur

**Aktivitas**

Tidak ada quota adapter atau polling di MVP. UI menampilkan unavailable/unknown.

### Tahap 3 — Perpindahan manual per sesi

**Aktivitas**

- Daftarkan Desktop GUI plugin contract 1.23.
- Baca model yang tersedia dan session/model aktif.
- Tambahkan operasi manual “gunakan fallback untuk sesi ini” dan “kembali ke
  model utama”.
- Validasi target sebelum `session.switchModel`; tangani sesi yang sedang
  berjalan dan kegagalan switch secara aman.

**Artefak keluar**

- Unit/integration test untuk session scoping, model tidak tersedia, server
  read-only/offline, session busy, dan kegagalan switch.
- Smoke test Desktop membuktikan global default tidak berubah.

### Tahap 4 — Desktop UI

**Aktivitas**

- Buat panel GUI dengan model sesi, daftar fallback terurut, status kuota
  unavailable, switch dan return per sesi.
- Tampilkan state no-session, empty, busy, offline, unavailable model, dan
  sanitized request failure.

**Artefak keluar**

- UI smoke test untuk model tersedia, empty list, quota unavailable, dan error.
- Konfigurasi invalid atau target yang tidak tersedia diberi feedback dan tidak
  menyebabkan switch.

### Tahap 5 — Auto-switch (ditunda)

Di luar MVP. Membutuhkan quota source publik, auth yang didukung, spec baru,
security review, dan Building Gate baru.

### Tahap 6 — Hardening dan provider tambahan

- Jalankan typecheck, lint, unit test, build, serta smoke test di OpenCode
  Desktop target.
- Review diff dan scope; audit Paladin karena integrasi kredensial dan payload
  provider adalah trust boundary.
- Tambah auto-switch/provider hanya dengan bukti endpoint/auth dan gate baru.

## Struktur MVP

```text
gui/
  plugin.toml
  init.ts
  fallback-policy.ts
  session-routing.ts
  tsconfig.json
test/
  fallback-policy.test.ts
scripts/
  verify-package.mjs
```

GUI source memakai OpenCode Desktop contract 1.23. Tidak ada server part atau
provider quota adapter pada MVP.

## Kebijakan operasi dan data

- Tidak menyimpan API key/token di config plugin.
- Tidak menulis `opencode.json(c)`, provider settings, atau login state.
- Tidak menampilkan token, header auth, prompt, atau respons dalam log/UI.
- Tidak ada credential, provider payload, quota cache, atau prompt/response di
  storage/log plugin.
- Request error ditampilkan secara generik dengan HTTP status saja.

## Verifikasi minimum per tahap

Sebelum menutup setiap tahap:

1. Jalankan test/check spesifik tahap dengan exit code sukses.
2. Periksa diff dan pastikan proyek arsip tidak berubah.
3. Pastikan tidak ada secret, prompt, atau respons di artefak/log.
4. Uji fail-closed untuk kuota unknown/stale dan fallback tidak tersedia.

## Hal yang sengaja belum diputuskan

- Provider/model yang menjadi adapter pertama.
- Dukungan lintas-provider otomatis setelah spike.
- Refresh interval dan kebijakan konfirmasi final.
- Bentuk persistence konfigurasi yang sesuai API plugin Desktop V2.

Scope MVP sudah disepakati. Keputusan yang masih terbuka hanya quota API publik
masa depan dan versi minimum Desktop yang akan didukung rilis.
