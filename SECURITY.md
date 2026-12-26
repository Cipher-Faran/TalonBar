# Security Policy

## Supported Versions

| Version | Supported |
| --- | --- |
| `v1.0.0` (`main`) | Yes |

## Local-First & Privacy Guarantees

TalonBar runs locally on Windows and does not include telemetry, analytics, crash-reporting beacons, or user accounts. All configuration, macros, scratchpad notes, and cached assets stay in `%APPDATA%\com.talonbar.app\`.

Outbound HTTPS requests only happen in three explicit, user-triggered situations:

1. **Public IP lookup (`>ip`):** Requests `https://api.ipify.org` (fallback: `https://ifconfig.me/ip`) strictly to display your public IP address.
2. **PDF rendering (`PDF → Images`):** Downloads `pdfium-win-x64.tgz` once from `https://github.com/bblanchon/pdfium-binaries/releases/latest/download/pdfium-win-x64.tgz` on first use and extracts `pdfium.dll` locally.
3. **Background-removal model fallback:** The `u2netp.onnx` model is bundled directly inside the executable; the download URL (`https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx`) is used only if the user triggers the fallback download.

### Process & Input Handling

- Target launching (`explorer.exe`), port checks (`netstat`), and process termination (`taskkill`) pass arguments directly as arrays with no `cmd /C` shell invocation.
- PowerShell helper calls (Recycle Bin cleanup, clipboard image copy, Office COM PDF export) use `-NoProfile -NonInteractive` and single-quote escaping (`'` → `''`).
- Process termination explicitly refuses PID `0` and TalonBar's own PID.
- The inline calculator uses a dedicated recursive-descent parser restricted to numeric and arithmetic tokens (`0-9 + - * / % ^ ( ) .`) with no `eval` or dynamic code execution.

## Verifying Release Binaries

Always verify downloaded release archives against the SHA-256 checksum published on the GitHub Release page before running them:

```powershell
Get-FileHash .\TalonBar-windows-x64.zip -Algorithm SHA256
```

`v1.0.0` (`TalonBar-windows-x64.zip`) SHA-256:

```text
9D6899BE9796232AC9F3D8B361A8C0B5146AC9CAA8D87B7BCE5AEB7CC9B21DC0
```

## Reporting a Vulnerability

If you find a security issue in TalonBar, please do not disclose it in a public issue before a fix is available.

1. Open a private report using **GitHub Security Advisories** on the repository (`Security` → `Report a vulnerability`).
2. Include the TalonBar version, Windows version, reproduction steps, and any relevant proof of concept or logs (redacted of personal data).
3. You should receive an initial response within 72 hours, followed by status updates as a fix and release are prepared.
