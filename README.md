# TalonBar

TalonBar is a lightweight, keyboard-first floating desktop bar and quick launcher for Windows 10 and Windows 11, built with Tauri 2, Rust, and React. It docks to the top, left, or right edge of your display, collapses into a slim pill when idle, and runs locally with low memory overhead and no background cloud services.

![Release](https://img.shields.io/badge/release-v1.0.0-2563eb)
![Platform](https://img.shields.io/badge/platform-Windows%2010%20%2F%2011-0f172a)
![License](https://img.shields.io/badge/license-MIT-16a34a)

![TalonBar Launcher](docs/screenshots/launcher.png)

## Core Features

- **Edge-docked floating bar & auto-hide:** Frameless, transparent, always-on-top window that docks to the top center, left edge, or right edge. Collapses into a minimal peek pill when idle; hover or press `Alt + Space` to expand.
- **Drag-and-drop shelf:** Drop files from Windows Explorer directly onto the bar to trigger context-aware actions:
  - Images (`.png`, `.jpg`, `.jpeg`, `.webp`, `.bmp`, `.ico`): remove background, convert format, combine into PDF.
  - PDFs (`.pdf`): merge, extract page ranges, render pages to images.
  - Documents (`.docx`, `.xlsx`): convert to PDF via installed Microsoft Office COM automation or LibreOffice fallback.
- **Fuzzy app & folder launcher:** Indexes Windows Start Menu shortcuts (`.lnk`, `.url`, `.exe`, `.appref-ms`, `.bat`, `.cmd`) and user-pinned items in Rust for instant filtering.
- **Developer & system commands (`>`):**
  - `>ip` — display local and public IP addresses with one-click copy.
  - `>port <num>` — inspect the process listening on a TCP/UDP port, with a terminate button.
  - `>kill <process>` — terminate running processes matching a name.
  - `>lock`, `>sleep`, `>empty-bin` — direct Windows session and shell actions.
- **Inline calculator (`=`):** Recursive-descent expression parser (no `eval`) supporting `+`, `-`, `*`, `/`, `%`, `^`, and parentheses. Press `Enter` to copy the result.
- **Live system telemetry:** Compact CPU %, RAM %, and network throughput pills updated every 2 seconds in Rust via `sysinfo`.
- **Workspace macros:** Group apps, folders, and URLs (e.g., `code`, `wt`, `https://github.com`) and launch them together in one click. Supports `%VAR%`, `$VAR`, `${VAR}`, and `~/` path expansion.
- **Scratchpad & Pomodoro timer:** Auto-saved local notes and a 25/5 focus timer with a progress ring integrated into the bar.
- **Offline file converter & PDF Studio:** Batch image conversion (PNG, JPG, WEBP, BMP, ICO with quality slider), Images → PDF, PDF merge and page extraction (pure Rust `lopdf`), and PDF → Images (on-demand `pdfium.dll` cached locally).
- **Offline background remover:** Runs `u2netp.onnx` (~4.4 MB, bundled inside the binary) locally via ONNX Runtime (`ort`) and outputs transparent PNGs with clipboard copy support.
- **Themes, tray & onboarding:** Three built-in themes (**Obsidian Glass**, **Cyber Emerald**, and **Minimal Slate**), a system tray menu (Show/Hide, Quick Tools, Settings, Quit), and a skippable shortcut walkthrough (`Ctrl + H`).

## Screenshots

| Tools Hub | Drop Shelf | File Converter |
| --- | --- | --- |
| ![Tools](docs/screenshots/tools.png) | ![Drop Shelf](docs/screenshots/drop-shelf.png) | ![Converter](docs/screenshots/converter.png) |

| Background Remover | Pomodoro | Themes |
| --- | --- | --- |
| ![Background Remover](docs/screenshots/background-remover.png) | ![Pomodoro](docs/screenshots/pomodoro.png) | ![Settings](docs/screenshots/settings-minimal-slate.png) |

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Alt + Space` | Expand or collapse TalonBar (global) |
| `Ctrl + H` | Toggle the shortcut guide |
| `↑` / `↓` / `Enter` | Navigate and launch results or commands |
| `= <expression>` | Inline calculator; `Enter` copies the result |
| `> <command>` | Developer and system commands |
| `Esc` | Clear search or close the active panel |

## Performance & Footprint

TalonBar uses Tauri 2 with a native Rust backend and Windows' built-in WebView2 runtime instead of shipping a bundled Chromium instance.

| Metric | TalonBar (Tauri 2 + Rust) | Electron-based launchers/bars | Full desktop widget suites |
| --- | --- | --- | --- |
| Runtime | System WebView2 + native Rust | Bundled Chromium + Node.js | Heavy resident shell / multiple helpers |
| Idle memory | Low (shared OS WebView2 process) | Typically 150–400+ MB | Often 200–500+ MB |
| Startup | Fast native launch | Slower cold start | Slower service + UI init |
| Background telemetry | None (local-only by default) | Varies by app | Often includes account/cloud sync |
| File & image tools | Built-in offline Rust / ONNX | Usually plugins or web APIs | Usually separate utilities |

## Installation & Quick Start

### Option 1: Prebuilt Windows x64 Package (GitHub Releases)

1. Download `TalonBar-windows-x64.zip` from the [Releases](https://github.com/Cipher-Faran/TalonBar/releases/tag/v1.0.0) page.
2. Verify the download checksum in PowerShell:

   ```powershell
   Get-FileHash .\TalonBar-windows-x64.zip -Algorithm SHA256
   ```

   Expected SHA-256 (`v1.0.0`):

   ```text
   9D6899BE9796232AC9F3D8B361A8C0B5146AC9CAA8D87B7BCE5AEB7CC9B21DC0
   ```

3. Extract the archive and run `TalonBar.exe`.
4. **Windows SmartScreen note:** Because this is an unsigned open-source build, Windows Defender SmartScreen may display a prompt on first launch. Click **More info → Run anyway** after verifying the SHA-256 hash above.

### Option 2: Run or Build from Source

**Prerequisites (Windows):**
- Windows 10 or Windows 11 with Microsoft Edge WebView2 Runtime (preinstalled on Windows 11 and current Windows 10).
- [Node.js](https://nodejs.org/) 20 or newer.
- [Rust](https://rustup.rs/) stable toolchain (`x86_64-pc-windows-msvc`) and Visual Studio Build Tools with **Desktop development with C++** (required by the `webp` crate).

```powershell
git clone https://github.com/Cipher-Faran/TalonBar.git
cd TalonBar
npm install

# Run desktop app in development mode
npm run tauri dev

# Build release executable + NSIS installer
npm run tauri build
```

You can also double-click `build-windows.bat`, which runs `npm install` followed by `npm run tauri build`. The first Rust build downloads ONNX Runtime binaries via the `ort` build script, so an internet connection is needed during compilation.

**Build outputs:**
- `src-tauri\target\release\talonbar.exe` — portable executable.
- `src-tauri\target\release\bundle\nsis\TalonBar_0.1.0_x64-setup.exe` — NSIS installer (Start Menu shortcut and uninstall entry).

**UI-only browser preview:**

```powershell
npm run dev
```

Opens `http://localhost:1420` using mock data (`src/lib/mock.ts`) for iterating on frontend layout and themes without launching Tauri.

## Configuration & Local Data

All user state is stored locally under `%APPDATA%\com.talonbar.app\`:

| File | Purpose |
| --- | --- |
| `settings.json` | Theme, dock edge, auto-hide toggle, pinned items, onboarding flag |
| `macros.json` | Saved workspace macro definitions |
| `scratchpad.txt` | Auto-saved scratchpad notes |
| `models/u2netp.onnx` | Local copy of the bundled background-removal model |
| `pdfium/pdfium.dll` | Cached PDF renderer (downloaded on first use of PDF → Images) |

## Project Structure

- `src-tauri/src/` — Rust backend modules: `bar.rs` (window shell), `tray.rs` (tray menu), `launcher.rs` (Start Menu index & fuzzy matcher), `commands.rs` (IP, port, kill, system actions, clipboard image), `telemetry.rs` (CPU/RAM/network), `converter.rs` (image/PDF/document conversions), `pdf_tools.rs` (merge/extract), `bg_remover.rs` (ONNX Runtime inference), `macros.rs`, and `settings.rs`.
- `src/` — React + TypeScript + Tailwind CSS frontend (`components/`, `panels/`, `hooks/`, `lib/`).
- `src-tauri/resources/u2netp.onnx` — bundled background-removal model embedded with `include_bytes!`.

## FAQ

**Does TalonBar work on both Windows 10 and Windows 11?**
Yes. It targets 64-bit Windows 10 and Windows 11 and uses the system WebView2 runtime.

**Does TalonBar send data to external servers?**
No analytics or telemetry are collected. Settings, macros, notes, launcher indexing, image conversions, PDF operations, and background removal run locally. Network requests only occur in three explicit cases:
1. Running `>ip` queries `api.ipify.org` (with `ifconfig.me/ip` fallback) to display your public IP.
2. Using **PDF → Images** for the first time downloads `pdfium.dll` from `github.com/bblanchon/pdfium-binaries` and caches it locally.
3. The background remover keeps a fallback download URL for `u2netp.onnx` (`github.com/danielgatis/rembg`) if the bundled model file cannot be restored.

**Why does Document → PDF say no converter was found?**
Converting `.docx` or `.xlsx` files delegates to a local Microsoft Office installation (Word/Excel COM) or falls back to headless LibreOffice. Install either to enable document-to-PDF conversion.

**Where can I change the theme, dock edge, or pinned apps?**
Open Settings from the bar icon or the system tray menu. Changes are written immediately to `%APPDATA%\com.talonbar.app\settings.json`.

**How do I uninstall or reset TalonBar?**
If running the portable zip, delete the extracted folder. To remove saved preferences, macros, notes, and cached models, delete `%APPDATA%\com.talonbar.app\`.

## Security & License

See [SECURITY.md](SECURITY.md) for verification steps, privacy notes, and vulnerability reporting. Released under the [MIT License](LICENSE).

## More Open-Source Tools by Cipher-Faran

- **[GapWhisper](https://github.com/Cipher-Faran/GapWhisper)** — Air-gapped acoustic data-transfer desktop utility (X25519 + AES-256-GCM over ultrasonic/audible sound)
- **[ZyphClip](https://github.com/Cipher-Faran/ZyphClip)** — Lightweight Rust & Tauri desktop clipboard manager with privacy vault & tracking-link warnings
- **[Vivex](https://github.com/Cipher-Faran/Vivex)** — Low-end-friendly university viva preparation studio with offline mode & dual-API question generation
- **[TalonBar](https://github.com/Cipher-Faran/TalonBar)** — Fast, minimalist desktop utility & quick-action bar for low-resource Windows workflows
