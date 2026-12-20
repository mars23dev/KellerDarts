# KellerDarts

Minimalist, ad-free Darts Scorer designed for **tablets (1024×768 landscape, zero scrolling, legacy ES5 browser support)** — and playable **locally without any LAN server** on both **Windows** and **Android**.

---

## Navigation Flow (WebApp)

- **Home**: Two clean buttons: **`New Game`** and **`Players`** (Settings/History/Backup hidden behind the `⚙` icon).
- **New Game** (step-by-step):
  1. Choose **`301`**, **`501`**, or **`Clock`**
  2. For **`301`/`501`**: pick **Legs / Set**, **Sets to Win**, and **Double Out / Single Out** → **`Next →`**  
     For **`Clock`**: pick direction **`1 → 20 → Bull`** or **`20 → 1 → Bull`**
  3. Select players (create new inline if needed), arrange playing order, and tap **`START GAME`**
- **Players**: List of existing profiles + add new player. Tap any player to view full statistics.
- **Settings (`⚙`)**: Recent match history and JSON backup/restore.

---

## Game Modes & Smart Advice

- **501 & 301** (**Double Out** or **Single Out**) with configurable Sets & Legs and automatic starter rotation.
- **Clock (`1 → 20 → Bull` & `20 → 1 → Bull`)**: Single = +1, Double skips 1 number (+2), Triple skips 2 numbers (+3). Bull (`25`/`50`) may be skipped (e.g., `T19` or `T2` = instant win).
- **Live Checkout & Setup Advisor**:
  - Gold **`Finish:`** badge when a checkout is reachable with remaining darts.
  - Blue **`No finish · Setup:`** badge when no checkout is possible (`<= 230`), recommending the best target(s) to leave your strongest double (`D16`, `D20`, `D18`, `D12`, etc.) and avoiding bogey numbers.
- **Full Undo**: `↶ UNDO` reverts any dart, bust, turn change, or winning dart.

---

## Windows App (`KellerDarts.exe`)

Download **`KellerDarts-windows.zip`** from the latest **GitHub Release** (compiled binaries are built automatically by CI and are not checked into the repository), extract it, and run **`KellerDarts.exe`** (standalone — no Node.js needed):
- **`Play Locally`**: Opens KellerDarts directly on this PC using a loopback-only connection (not shared on Wi-Fi).
- **`Start Server` / `Stop Server`**: Hosts the WebApp for tablets and phones on your local Wi-Fi.
- **`Copy URL`** & **`Open in Browser`**: Appears while the server is running.
- **`⚙` Settings**: Port, network adapter, player/match count, JSON backup/restore, and data folder shortcut.

*(Build from source anytime with `powershell -ExecutionPolicy Bypass -File windows-app\build-windows-app.ps1` → outputs `dist\KellerDarts.exe`. CLI alternative: `start-windows.bat`.)*

---

## Android App (`android-app/`)

Download **`KellerDarts-android.apk`** from the latest **GitHub Release** (built automatically on release) — or open `android-app` in **Android Studio** (SDK 35) and run **Build → Build Bundle(s) / APK(s) → Build APK(s)**:
- **`Play Locally`**: Opens the WebApp full-screen inside the app with zero LAN server running (shared data store!).
- **`Start Server` / `Stop Server`**: Foreground service with Wi-Fi lock and persistent notification.
- **`Copy URL`** & **`Open in Browser`**: Appears while the server is running.
- **`⚙` Settings**: Google Drive JSON backup/restore, auto-backup switch, server port, and battery optimization shortcut.

---

## Releases & CI

- **CI** (`.github/workflows/ci.yml`): Runs `node tests/run-tests.js` on every push and pull request.
- **Releases** (`.github/workflows/release.yml`): Publishing a GitHub Release or pushing a `v*` tag automatically builds and attaches `KellerDarts-windows.zip` and `KellerDarts-android.apk`.

---

## Automated Tests

```powershell
node tests/run-tests.js
```

Verifies strict ES5 compatibility, legacy CSS compatibility, Double/Single Out checkouts, Setup Shot Advisor, Game Engine, Windows Node.js API, byte-for-byte Android asset sync, Android project files, and live `KellerDarts.exe` integration tests.

---

## License

This project is licensed under the [MIT License](LICENSE).
