# VeloxDesk

**Fast, Secure & High-Performance Remote Desktop** — view and control a Windows PC from another PC, an Android phone, an iPhone/iPad, or a browser, and transfer files directly over your LAN.

Created by **Darius Q. Cumpio**.

## Features

- **Internet Mode (No Same Wi-Fi Needed!)** — connect from 4G/5G mobile data, another Wi-Fi network, or the Vercel web viewer using a 9-digit **Internet ID** + 6-digit **Session PIN** (WebRTC P2P via WSS signaling + STUN, with optional custom TURN relay for strict carrier NAT)
- **LAN Mode (Same Wi-Fi)** — ultra-low-latency direct connection using the PC's LAN IP and port (`47890`)
- Live screen streaming (WebRTC) of a whole display or a single application window
- Remote mouse and keyboard control (Windows host), with touch control, right-click toggle, and a virtual keyboard on phones
- **Accept / Reject connection approval** — when a device enters your valid 6-digit PIN, the host PC prompts you to Accept or Reject (with a 45-second auto-reject countdown; can be toggled off for unattended access)
- **Session Chat** — real-time encrypted messaging directly inside the remote session (desktop, mobile, and web)
- **File transfer** in both directions: drag & drop or browse, live progress bars, cancel, safe file names, and **Allow File Transfer** toggle
- **Windows installer, uninstaller & auto-updater** — NSIS setup wizard with Start Menu/Desktop shortcuts, Windows Firewall rules (added on install, removed on uninstall), and `electron-updater` checks against GitHub Releases
- **LAN health check** — open `http://<PC-IP>:47890` in a phone browser to verify Wi-Fi/firewall reachability
- Apps for **Windows** (Electron), **Android** (Capacitor), **macOS** (Electron via GitHub Actions/Mac), and **iOS** (Capacitor Xcode via GitHub Actions/Mac), plus a product landing page

## File Transfer

Files travel over the same PIN-authenticated WebSocket link as the remote session (LAN only, no cloud servers).

- Received files on Windows are saved to `Downloads\VeloxDesk Received`. Existing files are never overwritten (`name (1).ext`).
- Turn receiving off anytime with **Allow File Transfer**.
- Limits: 4 GB per file. Browser receives are capped at 512 MB. The Android app can send files to the PC.

## Run Locally

```bash
npm install
npm run dev              # website + web viewer on http://localhost:5173
npm run electron:start   # desktop app (host + viewer)
```

The desktop app listens on port `47890` (override with the `VELOXDESK_PORT` environment variable).

## Build Installers

| Platform | Command | Notes |
|---|---|---|
| Windows `.exe` | `npm run electron:build` | Output in `release/` (NSIS installer, uninstaller, `latest.yml`, `.blockmap`) |
| Android `.apk` | `npm run android:build` | Needs Android SDK Platform 37 + JDK 21 |
| macOS `.dmg` | `npm run electron:build:mac` | Must be built on a Mac (or via GitHub Actions) |
| iOS `.ipa` | `npm run ios:sync && npm run ios:open` | Must be built on a Mac with Xcode (or via GitHub Actions for unsigned `.ipa` sideloading) |

### Automated Multi-Platform Builds (GitHub Actions)

`.github/workflows/build-installers.yml` builds **Windows `.exe`**, **macOS `.dmg`**, **Android `.apk`**, and an unsigned **iOS `.ipa`** (for AltStore / Sideloadly) on GitHub runners.

- Trigger manually from the **Actions** tab → **Build Installers** → **Run workflow**, or
- Push a version tag like `v1.0.0` to publish all 4 installers to **GitHub Releases** automatically.

> Note: Apple requires Xcode on macOS to compile macOS/iOS apps, and iPhones require TestFlight/App Store (paid Apple Developer account) or sideloading (AltStore / Sideloadly) to install an `.ipa`.

## Troubleshooting Phone → PC Timeouts

If a phone says **"Connection timed out reaching `<IP>:47890`"**:

1. Open `http://<PC-IP>:47890` in the phone's browser.
   - If it shows `{"ok":true,"app":"VeloxDesk"...}`, the network and firewall are working.
   - If it times out, the router or firewall is blocking traffic between the phone and PC.
2. Confirm both devices are on the **same Wi-Fi / LAN subnet** (not Guest Wi-Fi or mobile data).
3. Check your router settings for **AP / Client Isolation** (many ISP routers isolate Wi-Fi clients from Ethernet PCs or other Wi-Fi devices).
4. Make sure Windows sets your network profile to **Private** (Settings → Network & Internet) and allows `VeloxDesk.exe` through Windows Defender Firewall.

## Tech Stack

React 19, Vite, Tailwind CSS 4, Electron, `electron-updater`, Capacitor, `ws`.
