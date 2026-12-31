# AxonView Remote Desktop

Remote desktop and screen sharing by Darius Q. Cumpio. AxonView Remote Desktop supports one incoming viewer at a time across Internet and LAN modes.

## Start a session

Select **Start guide** on your first visit for an illustrated walkthrough. The book icon in the toolbar reopens it when the workspace is idle. The examples use fictional devices. Finishing takes you to the screen picker or connection form without starting a session.

1. On the host PC, open **Screen sharing** and select a source under **Screens** or **Windows**. Only a shared Windows display supports remote mouse and keyboard input. Mac hosts and individual windows are view only.
2. On a viewer, choose **Internet ID**, enter the host’s nine-digit ID and six-digit session PIN, then select **Connect**. Mobile apps and browsers only act as viewers. Keep the host app open in Remote Desktop.
3. Check the viewer, source and control permission on the host before accepting. Approval is on by default. Requests expire after 45 seconds. A pending request also reserves the viewer slot.
4. Use **Disconnect** on the host or **End session** on the viewer. If capture fails or a shared window closes, sharing stops. Select a source again and reconnect.

The host PIN starts hidden. Use the eye to reveal it for up to 30 seconds, or the copy button to copy it without displaying it. Share it only with a trusted viewer. **File transfer**, **Chat** and **History** are in the toolbar. The cloud button checks for updates. On Mac it opens a download link for the newest available DMG when an update is ready.

Internet mode uses PeerJS signaling and WebRTC. Networks that block direct connections may require a TURN relay under **Relay settings**. Relay configuration, including credentials, is saved in local app storage. Use short-lived relay credentials on shared machines.

After approval, the viewer waits up to 15 seconds for video. A dropped live connection can trigger one retry with fresh authentication and the normal host approval setting. **Cancel** stops a pending connection or retry.

## LAN pairing and migration

Update both devices before using LAN. Version 1.3.0 requires verified secure WebSockets (WSS) and serves the health check over HTTPS. Older plaintext clients cannot connect. The default port is 47890. Set `VELOXDESK_PORT` to override it.

**Desktop to desktop**

1. On the host, select the settings icon next to **LAN address**, open **This PC’s LAN certificate** and export the public certificate. Transfer only that file to the viewing computer through a trusted channel.
2. On the viewer, select **LAN IP**, enter the host’s IPv4 address or DNS name and port, and choose **Pair a PC or choose a trusted device**. Import the public certificate.
3. Compare the full SHA-256 fingerprints on both PCs. Confirm only a match. Enter the session PIN and connect. A saved pairing applies to that address and port only and can be removed with **Forget**.

The host creates a local certificate when no managed certificate is configured. Its private key stays in `lan-identity.json` in the Electron user data directory. Keep this file private. The host can generate a new identity at startup if the certificate expires or a new LAN address is needed. Verify and pair again when the fingerprint changes.

**Browsers and phones**

Use Internet ID for the simplest setup. For LAN, configure the desktop host with a certificate chain trusted by the viewing device. Set `VELOXDESK_TLS_CERT` to the PEM chain file and `VELOXDESK_TLS_KEY` to the matching PEM private key file, then restart the app. The certificate must cover the address entered by the viewer. Desktop pairing does not modify browser or operating system trust.

If a connection fails, check the certificate, port, private network firewall profile and local network permission. On a device that trusts the host certificate, open `https://<host>:47890/health` to check reachability. Do not bypass certificate warnings. See [OWASP WebSocket transport guidance](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html#always-use-wss-websocket-secure).

## Control a Windows PC from your phone

On the PC, choose the full display under **Screens**, enable **Full control** in **Permissions** and approve the expected viewer. **Allow incoming files** is independent. App windows and Mac hosts remain view only.

On your phone, check that **Control on** appears above the live video. Tap directly to click, drag with one finger or scroll with two. For a right, middle or double click, select **Right-click**, **Middle** or **2× Click**, then tap the target. Open **Keys** to type. A host can revoke control at any time.

## Phone updates

Install v2.0.2 or later once to enable automatic checks. AxonView checks GitHub after opening while idle, then every six hours while visible. A check that falls due while the app is in the background waits until you return. You can also tap the cloud button while disconnected.

- **Android** prepares the signed APK in the app cache on an unmetered connection. On mobile data, tap **Update now** to fetch it. AxonView verifies the GitHub checksum, package ID, version and signing identity. Tap **Install update** and confirm in Android. The first time, Android may ask you to allow installs from AxonView. No file manager is needed.
- **iPhone and iPad** use **Update in AltStore Classic** to send the official IPA link directly to AltStore Classic. Set up AltStore Classic and AltServer first, and keep using the same Apple ID for signing. Approve signing and installation there. Users of other sideloading tools must update through those tools. The unsigned IPA cannot silently replace the installed app.

The Android installer permission is for direct GitHub distribution. A Google Play build must omit this permission and use Play's update mechanism.

## During a session

- **Video** uses WebRTC with capture up to 1920 × 1080 at 30 fps. The host adapts the video bitrate when supported. The viewer shows available live resolution, frame rate, bitrate and round-trip time.
- **Connection details** below the video show recent packet loss, jitter and whether the video uses a direct path or a relay. Quality is an estimate from the latest sample. A dash means that the device did not report a value or there was too little traffic to measure it.
- **Files** use the selected session. Browse and drag-and-drop use the same Internet sender. The recipient determines the limit.
- **Clipboard** sends plain text only after you choose **Send clipboard text**. The recipient can review it and choose **Copy to this device** or dismiss it. Each transfer is limited to 8,192 characters. Clipboard access depends on app and browser permissions.
- **History** is off by default. Enabling it stores up to 20 device names and connection times locally. Turning it off clears the list. History contains no PIN, clipboard text or chat contents.
- **Appearance** follows the system by default. Choose Light or Dark from the navigation bar to override it.

| Receiver | Maximum per file | Destination |
| --- | --- | --- |
| Desktop using LAN | 4 GiB | Downloads / AxonView Received |
| Desktop using Internet ID | 512 MiB | App download |
| Browser | 512 MiB | Browser download |
| Android or iOS app | Send only | Incoming transfers unavailable |

Internet and browser receivers hold the file in memory until download. Use a desktop LAN connection for larger files. The host can disable incoming files independently of remote control.

## Development

Use Node.js 24 and npm. From the project root, run `npm ci`, then `npm test` and `npm run build`. The tests use simulated media and a local, loopback-only WSS server.

After changing screenshots in `public/images/guides`, run `npx electron scripts/guide-thumbnails.cjs` and commit the matching JPEGs in `thumbs`. The gallery uses these small files for navigation and keeps the full PNGs for viewing and zoom.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Vite website and viewer |
| `npm run electron:start` | Desktop host and viewer |
| `npm run electron:build` | Windows NSIS package in `release/` |
| `npm run electron:build:mac` | macOS universal DMG on a Mac |
| `npm run android:debug` | Local Windows debug APK for development |
| `npm run android:build` | Signed Android release APK on Windows |
| `npm run ios:sync` and `npm run ios:open` | iOS 16+ project on macOS with Xcode |

## Android signing and releases

Use JDK 21 and Android SDK 37. Production builds require a stable release signing identity. Keep the keystore outside the repository and supply credentials through the environment or CI secret store.

| Local environment variable | GitHub Actions secret |
| --- | --- |
| `ANDROID_KEYSTORE_PATH` (absolute path) | `ANDROID_KEYSTORE_BASE64` (keystore content encoded as Base64) |
| `ANDROID_KEYSTORE_PASSWORD` | `ANDROID_KEYSTORE_PASSWORD` |
| `ANDROID_KEY_ALIAS` | `ANDROID_KEY_ALIAS` |
| `ANDROID_KEY_PASSWORD` | `ANDROID_KEY_PASSWORD` |

Without these settings the Android release build fails. The workflow runs `apksigner verify` on the release APK before uploading it. Previously installed debug builds may require a backup and uninstall before moving to the release signature. Test upgrades on a separate device and retain the same release signing key for future versions. See [Android app signing](https://developer.android.com/studio/publish/app-signing).

The CI workflow tests and builds the web app on branch pushes and pull requests. **Build Installers** runs manually or for a version tag matching `package.json`. A matching tag publishes successful platform builds to GitHub Releases. Windows and Android can arrive before Apple builds. The download page looks for a usable installer per platform across the latest 100 releases. It excludes older Android debug packages. CI produces an unsigned iOS IPA for sideloading.

## Windows and macOS code signing

Desktop installers are signed only when certificates are configured. Without them, **Build Installers** still publishes unsigned builds and adds a warning to the run. Windows SmartScreen and macOS Gatekeeper then warn users on first launch.

| GitHub Actions secret | Purpose |
| --- | --- |
| `WIN_CSC_LINK` | Windows code-signing certificate (`.pfx`) encoded as Base64, or an HTTPS link to it |
| `WIN_CSC_KEY_PASSWORD` | Password for the `.pfx` |
| `MAC_CSC_LINK` | **Developer ID Application** certificate (`.p12`) encoded as Base64 |
| `MAC_CSC_KEY_PASSWORD` | Password for the `.p12` |
| `APPLE_ID` | Apple ID used for notarization |
| `APPLE_APP_SPECIFIC_PASSWORD` | App-specific password for that Apple ID |
| `APPLE_TEAM_ID` | Apple Developer Team ID |

When the Windows secrets are present, the workflow signs the installer and fails unless `Get-AuthenticodeSignature` reports `Valid`. When the macOS secrets are present, it signs with the hardened runtime (`build/entitlements.mac.plist`), notarizes with Apple, and checks the app with `codesign`, `spctl` and `stapler`. A partially configured set of secrets fails the build instead of silently producing an unsigned installer. Certificates from an OV/EV certificate authority or Azure Trusted Signing (Windows) and an Apple Developer Program membership (macOS) are required. Never commit certificates or passwords to the repository.

```powershell
# Encode a certificate for a GitHub secret (do not print it)
[Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\path\to\certificate.pfx")) | gh secret set WIN_CSC_LINK --repo dcquijano/AxonView
gh secret set WIN_CSC_KEY_PASSWORD --repo dcquijano/AxonView
```

If GitHub cannot allocate an Apple Silicon runner, rerun the failed Mac job to use an Intel runner. Both build a universal DMG. For a release that predates this workflow change, run **Build Installers** from the updated branch with `target_tag` set to the existing release tag. This rebuilds the Mac installer from that tag and publishes it to the release.
