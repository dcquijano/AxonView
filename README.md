# VeloxDesk

Remote desktop and screen sharing by Darius Q. Cumpio. Version 1.3.0 supports one incoming viewer at a time, across both Internet and LAN modes.

## Start a session

1. Open the desktop app on the host PC. Select a display or one app window. Only a shared Windows display supports remote mouse and keyboard input. Mac hosts and individual windows are view only.
2. On a viewer, choose **Internet ID**, enter the host’s nine-digit ID and six-digit session PIN, then select **Connect**. Mobile apps and browsers only act as viewers. Keep the host app open in Remote Desktop.
3. Check the viewer, source and control permission on the host before accepting. Approval is on by default. Requests expire after 45 seconds. A pending request also reserves the viewer slot.
4. Use **Disconnect** on the host or **End** on the viewer. If capture fails or a shared window closes, sharing stops. Select a source again and reconnect.

Internet mode uses PeerJS signaling and WebRTC. Networks that block direct connections may require a TURN relay under **Relay settings**. Relay configuration, including credentials, is saved in local app storage. Use short-lived relay credentials on shared machines.

After approval, the viewer waits up to 15 seconds for video. A dropped live connection can trigger one retry with fresh authentication and the normal host approval setting. **Cancel** stops a pending connection or retry.

## LAN pairing and migration

Update both devices before using LAN. Version 1.3.0 requires verified secure WebSockets (WSS) and serves the health check over HTTPS. Older plaintext clients cannot connect. The default port is 47890. Set `VELOXDESK_PORT` to override it.

**Desktop to desktop**

1. On the host, open **This PC’s LAN certificate** and export the public certificate. Transfer only that file to the viewing computer through a trusted channel.
2. On the viewer, select **LAN IP**, enter the host’s IPv4 address or DNS name and port, and choose **Pair a PC or choose a trusted device**. Import the public certificate.
3. Compare the full SHA-256 fingerprints on both PCs. Confirm only a match. Enter the session PIN and connect. A saved pairing applies to that address and port only and can be removed with **Forget**.

The host creates a local certificate when no managed certificate is configured. Its private key stays in `lan-identity.json` in the Electron user data directory. Keep this file private. The host can generate a new identity at startup if the certificate expires or a new LAN address is needed. Verify and pair again when the fingerprint changes.

**Browsers and phones**

Use Internet ID for the simplest setup. For LAN, configure the desktop host with a certificate chain trusted by the viewing device. Set `VELOXDESK_TLS_CERT` to the PEM chain file and `VELOXDESK_TLS_KEY` to the matching PEM private key file, then restart the app. The certificate must cover the address entered by the viewer. Desktop pairing does not modify browser or operating system trust.

If a connection fails, check the certificate, port, private network firewall profile and local network permission. On a device that trusts the host certificate, open `https://<host>:47890/health` to check reachability. Do not bypass certificate warnings. See [OWASP WebSocket transport guidance](https://cheatsheetseries.owasp.org/cheatsheets/WebSocket_Security_Cheat_Sheet.html#always-use-wss-websocket-secure).

## During a session

- **Video** uses WebRTC with capture up to 1920 × 1080 at 30 fps. The host adapts the video bitrate when supported. The viewer shows available live resolution, frame rate, bitrate and round-trip time.
- **Files** use the selected session. Browse and drag-and-drop use the same Internet sender. The recipient determines the limit.
- **Clipboard** sends plain text only after you choose **Send clipboard text**. The recipient can review it and choose **Copy to this device** or dismiss it. Each transfer is limited to 8,192 characters. Clipboard access depends on app and browser permissions.
- **History** is off by default. Enabling it stores up to 20 device names and connection times locally. Turning it off clears the list. History contains no PIN, clipboard text or chat contents.
- **Appearance** follows the system by default. Choose Light or Dark from the navigation bar to override it.

| Receiver | Maximum per file | Destination |
| --- | --- | --- |
| Desktop using LAN | 4 GiB | Downloads / VeloxDesk Received |
| Desktop using Internet ID | 512 MiB | App download |
| Browser | 512 MiB | Browser download |
| Android or iOS app | Send only | Incoming transfers unavailable |

Internet and browser receivers hold the file in memory until download. Use a desktop LAN connection for larger files. The host can disable incoming files independently of remote control.

## Development

Use Node.js 24 and npm. From the project root, run `npm ci`, then `npm test` and `npm run build`. The tests use simulated media and a local, loopback-only WSS server.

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

The CI workflow tests and builds the web app on branch pushes and pull requests. **Build Installers** runs manually or for a version tag matching `package.json`. A matching tag publishes successful platform builds to GitHub Releases. Windows and Android can arrive before Apple builds. The download page looks for a usable installer per platform across the latest 100 releases. It excludes older Android debug packages. Windows builds remain unsigned, macOS builds are not notarized, and CI produces an unsigned iOS IPA for sideloading.
