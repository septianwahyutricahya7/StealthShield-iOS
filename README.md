# StealthShield — Custom iOS Safari AdBlocker (AdGuard Pro–Class)

Aplikasi iOS native buatan sendiri dengan **tampilan minimalis khusus toggle** yang berjalan langsung di **Safari bawaan iPhone**, dirancang khusus untuk:
1. **Memblokir iklan buka new-tab / popunder** saat memutar video streaming (tap Play langsung jalan tanpa dilempar ke tab iklan).
2. **Mode Stealth Anti-AdBlock** — menyembunyikan keberadaan pemblokir iklan agar website **tidak** menampilkan pesan *"Please disable AdBlock"* (berbeda dengan browser seperti Opera yang mudah terdeteksi).
3. **100% Lokal di Safari Bawaan iPhone** — tanpa VPN, tanpa konsumsi baterai berlebih, tanpa pelacakan.

---

## Arsitektur 3-Layer (Hanya 3 App ID — Ramah Free Apple ID / Sideload!)

Apple membatasi akun Apple ID gratis ke **3 App ID**. Oleh karena itu, StealthShield dirancang secara presisi menjadi tepat **3 target**:

1. **`StealthShieldApp` (SwiftUI Minimalist Toggle App)**
   - Antarmuka bersih berisi tombol perisai utama (ON/OFF) + 4 toggle inti + daftar Whitelist + deteksi otomatis status ekstensi Safari.
   - Menyimpan pengaturan bersama lewat **App Group** (`group.com.stealthshield.app`) dan otomatis mengompilasi ulang aturan Content Blocker (`RuleCompiler.swift`).
2. **`ContentBlockerExtension` (WebKit Native `SFContentBlocker`)**
   - Menjalankan 247 aturan native C++ WebKit yang memblokir jaringan popunder (PopAds, PopCash, ExoClick, Adsterra, PropellerAds, HilltopAds, Clickadu, JuicyAds, TrafficJunky, dll.), jaringan iklan banner/VAST, dan domain SaaS anti-adblock (Admiral, AdDefend, BlockThrough).
   - **Rahasia Anti-Deteksi:** Sengaja *tidak* menyembunyikan elemen umpan generik seperti `.adsbox` / `.ad-banner` yang dipakai skrip anti-adblock untuk mengecek `offsetHeight === 0`.
3. **`SafariWebExtension` (Manifest V3 — `stealth-engine.js` di `world: "MAIN"`, `document_start`, `all_frames: true`)**
   - **Blokir New-Tab / Popunder Multi-Vektor:** Mencegat `window.open`, klik sintetis `<a target="_blank">.click()`, `dispatchEvent`, `<form target="_blank">.submit()`, dan `window.blur()`.
   - **Fake `WindowProxy`:** Ketika `window.open` popunder diblokir, skrip mengembalikan objek *Fake Window* yang tampak terbuka normal (`closed: false`), sehingga skrip situs streaming mengira iklan berhasil terbuka dan langsung memutar video tanpa error!
   - **Overlay Click-Trap Killer:** Mendeteksi & menghapus lapisan `div`/`a` transparan dengan `z-index` tinggi yang menutupi `<video>` sebelum Anda mengetuk tombol Play.
   - **Stealth Anti-AdBlock Defuser:** Memalsukan `canRunAds = true`, menjinakkan `BlockAdBlock`/`FuckAdBlock`, memalsukan respons `200 OK` untuk `fetch`/`XMLHttpRequest` umpan iklan (`adsbygoogle.js`, `/ads.js`), menyediakan stub **Google IMA SDK** agar video langsung melompati iklan pre-roll, serta menyamarkan `.toString()` semua fungsi agar mengembalikan `[native code]`.

---

## Cara Install ke iPhone Anda

Karena iOS memerlukan kompilasi di macOS/Xcode, tersedia **2 jalur mudah**:

### Jalur A: Jika Anda Punya Windows (Tanpa Mac) — via GitHub Actions + Sideloadly
1. Upload folder `StealthShield-iOS` ini ke repository GitHub pribadi Anda.
2. Buka tab **Actions** di GitHub → pilih workflow **Build StealthShield iOS IPA** → tunggu ~3 menit selesai.
3. Download artifact **`StealthShield-iOS-IPA`** (berisi file `StealthShield-unsigned.ipa`).
4. Di Windows, install **[Sideloadly](https://sideloadly.io/)** (atau **AltStore / SideStore**).
5. Hubungkan iPhone ke PC Windows dengan kabel USB → drag & drop `StealthShield-unsigned.ipa` ke Sideloadly → masukkan Apple ID Anda → klik **Start**.
6. Di iPhone, buka **Pengaturan → Umum → VPN & Manajemen Perangkat** → percaya (Trust) profil Apple ID Anda.

### Jalur B: Jika Anda Punya Mac + Xcode
1. Install XcodeGen: `brew install xcodegen`
2. Di dalam folder proyek, jalankan:
   ```bash
   xcodegen generate
   open StealthShield.xcodeproj
   ```
3. Pilih target `StealthShieldApp`, `ContentBlockerExtension`, dan `SafariWebExtension` → di tab **Signing & Capabilities**, pilih **Team** (Apple ID Anda) dan sesuaikan prefix Bundle ID bila diperlukan (pastikan App Group sama di ketiga target).
4. Hubungkan iPhone lalu tekan **Cmd + R** (Run).

---

## Cara Mengaktifkan di Safari Bawaan iPhone

Setelah aplikasi terpasang di iPhone:
1. Buka aplikasi **StealthShield** sekali (pastikan toggle utama **ON**).
2. Buka **Pengaturan (Settings) iPhone → Apps → Safari → Ekstensi (Extensions)**.
3. Aktifkan **StealthShield Blocker**.
4. Aktifkan **StealthShield** lalu ubah izin **Semua Situs Web (All Websites)** menjadi **Izinkan (Allow)**.
5. Buka Safari bawaan iPhone dan coba putar video streaming — iklan new-tab langsung terblokir tanpa memicu pesan *"Please disable AdBlock"*!

---

## Menjalankan Pengujian Otomatis (Windows / Mac / Linux)

```bash
# 1. Regenerasi aturan Content Blocker
node scripts/build-rules.mjs

# 2. Jalankan seluruh suite pengujian (Schema WebKit + Simulasi Popunder & Anti-AdBlock + Integritas Proyek)
node --test tests/*.test.mjs
```

Anda juga dapat membuka [testbed/streaming-simulator.html](testbed/streaming-simulator.html) langsung di browser untuk melihat simulasi blokir popunder & stealth anti-adblock secara interaktif.
