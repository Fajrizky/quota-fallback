> **Superseded status:** This is historical context, not the current behavior
> specification. Current implementation behavior is documented in
> [AUTO-FALLBACK-SPEC.md](AUTO-FALLBACK-SPEC.md); current gates and runtime
> evidence are tracked in [MVP-RELEASE-QA.md](MVP-RELEASE-QA.md).

# Konsep Implementasi — OpenCode Quota Fallback

## Tujuan

MVP plugin OpenCode Desktop yang menyimpan urutan model fallback dan membantu
pengguna mengganti model pada sesi terpilih secara manual. Model harus sudah
tersedia di OpenCode. Kuota OpenAI ChatGPT yang ada ditampilkan sebagai
`unknown/unavailable`, sebab plugin publik tidak dapat membaca sign-in yang
tersimpan; MVP tidak otomatis berpindah pada ambang 5%. Provider/model fallback
otomatis tetap menjadi tujuan lanjutan hanya jika ada sumber kuota publik yang
aman dan terverifikasi.

## Batas teknis penting

- Tidak semua provider menyediakan API publik untuk membaca kuota atau reset window.
  Tanpa sumber kuota resmi, status harus `unknown`; jangan menebak dari token
  yang dipakai atau menganggap HTTP 429 berarti sisa kuota tepat 0%.
- Proyek arsip `../../../_staging/archive/opencode-quota` membedakan data
  `provider_reported` dari `locally_derived`. Fallback berbasis ambang 5% hanya
  boleh memakai data `provider_reported`; usage/cost dari riwayat chat bukan
  sisa kuota resmi.
- Hook `experimental.model.resolve` di dokumentasi OpenCode V2 hanya
  mengizinkan penggantian model dalam provider yang sama. Ia tidak cukup untuk
  routing transparan lintas-provider.
- API sesi menyediakan `session.switchModel`, yang dapat menjadi jalur untuk
  mengubah model sesi bagi request berikutnya. Perilaku ketika sesi sedang
  berjalan dan lintas-provider harus divalidasi terhadap versi OpenCode target.
- OpenCode V2 plugin API tidak memberi plugin akses untuk membaca credential
  OpenAI ChatGPT yang sudah tersimpan. Adapter arsip quota memakai akses internal
  auth dan tidak boleh disalin. Karena itu MVP hanya melakukan perpindahan
  eksplisit yang diminta pengguna; kuota tidak dipakai sebagai trigger.

## Arsitektur yang disarankan

### 1. Desktop plugin

- Gunakan GUI plugin OpenCode Desktop V2 contract yang berlaku.
- Baca model dan session terpilih melalui service API Desktop.
- Simpan hanya daftar fallback dan model utama per sesi, bukan credential.
- Gunakan switch model untuk sesi yang dipilih setelah aksi manual pengguna.
- Kuota ditandai tidak tersedia dengan penjelasan; jangan memberi angka palsu.
- Jangan membaca SQLite auth/config atau menulis provider/login config.

### 2. Panel Desktop

- Tambahkan halaman Settings melalui GUI plugin Desktop (`gui-experimental`).
- Tampilkan model sesi, urutan fallback, dan status kuota `unknown`.
- Sediakan tindakan “Gunakan fallback untuk sesi ini”,
  serta “Kembali ke model utama”.
- Status yang terlihat: `available`, `below threshold`, `unknown`,
  `unauthorized`, dan `error`; sertakan timestamp, tanpa menampilkan credential.
- MVP tidak menawarkan auto-switch atau kontrol threshold.

### 3. Pemisahan modul

- `quota/`: tipe status, kontrak adapter, normalisasi persentase/reset window.
- `providers/`: adapter provider yang didukung, satu per satu.
- `routing/`: validasi kandidat, threshold, hysteresis, dan pemilihan fallback.
- `server/`: hook, event, status, dan operasi sesi OpenCode.
- `gui/`: manifest serta panel/settings Desktop.
- `config/`: validasi dan migrasi konfigurasi plugin, tanpa credential.

## Alur runtime

1. Plugin membaca session yang sedang dirutekan dan inventory model aktif.
2. GUI menampilkan kuota OpenAI sebagai tidak tersedia, tanpa polling credential.
3. Pengguna memilih salah satu fallback yang tersedia dan meminta switch.
4. Plugin menyimpan primary model untuk sesi itu, lalu meminta OpenCode
   mengganti model pada sesi terpilih saja.
5. Pengguna dapat kembali ke primary tersimpan; switch gagal tanpa mengubah
   global default atau sesi lain.

## Strategi fallback manual

- Konfigurasi berupa daftar terurut: provider/model utama, lalu 1..N fallback.
- Kandidat harus ada pada daftar OpenCode, status provider dapat digunakan, dan
  model cocok untuk kebutuhan sesi (misalnya tool calling bila agent memakai
  tools).
- Kuota tidak diketahui bukan trigger; pengguna memulai switch sendiri.
- Candidate dipastikan ada di inventory model aktif sebelum switch.
- Sediakan konfirmasi eksplisit, penjelasan model aktif/target, dan rollback.

## Tahapan implementasi

1. **MVP fallback manual:** urutan fallback dan perpindahan manual per sesi; uji
   kelanjutan percakapan, tools, compaction, dan pemilihan ulang model.
2. **Desktop QA:** uji UI dalam profil OpenCode terisolasi dan package smoke.
3. **Kuota/otomatisasi lanjutan:** hanya dengan public quota API, desain baru,
   audit, dan Building Gate tersendiri.

## Verifikasi dan acceptance criteria

- UI menyatakan quota `unknown/unavailable`, tanpa nilai persen.
- Tidak ada quota-triggered automatic switch.
- Fallback hanya menggunakan provider/model yang sudah terdaftar dan terhubung.
- Perpindahan tidak mengubah model global/default dan hanya memengaruhi sesi
  yang ditargetkan.
- Kegagalan kuota/API tidak mengganggu request normal atau mengunci sesi.
- Tidak ada token, prompt, atau respons dalam log/config; credential tetap
  dikelola OpenCode.
- GUI Desktop menampilkan status, alasan switch, model aktif, serta aksi kembali.

## Keputusan yang diperlukan sebelum coding

- Provider/model utama dan urutan fallback.
- Provider/model fallback dalam daftar konfigurasi; tidak ada ID hardcoded.
- Apakah ada API quota publik di masa depan untuk mendukung otomatisasi.
- Apakah dukungan lintas-provider tersedia dan stabil pada runtime target.

## Referensi teknis

- Proyek lokal read-only `../../../_staging/archive/opencode-quota`:
  `src/lib/entries.ts` (kontrak provider), `src/providers/contract.ts`
  (otoritas hasil), `src/plugin.ts` dan `src/lib/opencode-auth.ts`
  (integrasi credential), `src/rpc.ts` dan `src/client/gui-bridge.ts` (pola
  GUI/RPC). Proyek tersebut adalah observer kuota; tidak melakukan model/provider
  failover.
- OpenCode V2 plugin overview: https://opencode.ai/docs/build/plugins
- OpenCode V2 server plugin API/hooks: https://opencode.ai/docs/build/plugins/server
- OpenCode V2 Desktop GUI plugins: https://opencode.ai/docs/build/plugins/gui
- OpenCode V2 providers: https://opencode.ai/docs/providers

Dokumen ini adalah konsep manual fallback. Tidak mengklaim bahwa provider
mengekspos quota publik atau bahwa otomatisasi threshold tersedia.
