# Premium IPTV

A Windows desktop IPTV player built with Electron, React and Shaka Player.

## Latest Windows build

Download the currently published installer from the [GitHub Releases page](https://github.com/MoonDevil1/IPTV/releases).

## Features

- Multiple M3U/M3U8 playlists, with local playlist management and refresh.
- Channel browsing with category filters, search, grid/list layouts and favourites.
- Shaka Player playback for HLS and DASH, plus native progressive MP4 playback where appropriate.
- Per-channel HTTP headers, cookies, User-Agent, Referer, ClearKey and manifest metadata preservation.
- Fresh LiveTGTV stream resolution before playback and periodic playlist metadata refresh while watching.
- Audio language, subtitle, quality, fullscreen and mouse-wheel volume controls.
- Keyboard shortcuts: Space (play/pause), M (mute), F (fullscreen), Up/Down (volume), Page Up/Down (previous/next channel), Escape (close overlays).
- EPG now/next information when a matching XMLTV ID is available.
- App-level DNS-over-HTTPS configuration with Cloudflare, Google, Quad9 and custom HTTPS resolver support.
- Background update checks and Windows installer packaging.

## DNS settings

Open **Settings → DNS resolution** in the Windows app.

| Mode | Behaviour |
| --- | --- |
| System DNS | Uses the Windows/system resolver, as before. |
| Automatic DoH | Tries the selected encrypted DNS-over-HTTPS endpoint and can fall back to the system resolver. |
| Secure DoH only | Uses the selected encrypted endpoint without insecure DNS fallback. |

Supported presets are Cloudflare, Google Public DNS and Quad9. You can also enter a custom HTTPS DoH endpoint.

DNS configuration is persisted in the app's user-data folder and applied through Electron's Chromium host resolver. It affects hostname resolution for this application only; it does **not** modify Windows adapter DNS settings or other applications. Secure-only mode can prevent playback and playlist loading if the selected DoH endpoint is blocked or unavailable. Use Automatic mode when fallback is preferred.

The **Test lookup** control runs a fresh resolver lookup without using a cached result.

## Development

Requirements: Node.js 20+ and npm.

```bash
npm install
npm run electron:dev
```

Create a production renderer build:

```bash
npm run build
```

Build the Windows NSIS installer:

```bash
npm run electron:build
```

The installer is written to the `release/` directory.

## Automatic updates

The packaged app checks GitHub Releases shortly after startup and then every six hours. Updates download in the background. When ready, the app offers **Restart now** or **Later**; choosing Later installs the update when the app exits.

Automatic updates are delivered from GitHub pre-releases. Install a published installer once; subsequent published versions can be delivered through the in-app updater.

## Design and engineering references

The interface takes visual craft guidance from [unslop by Damir Sokolovsky](https://github.com/heydamir/unslop) (CC BY 4.0): quiet application chrome, deliberate spacing, product-specific detail and restrained motion.

The implementation follows the lean engineering principles in [Ponytail by Dietrich Gebert](https://github.com/DietrichGebert/ponytail) (MIT): reuse existing functionality, avoid needless dependencies, and keep validation, accessibility and error handling where they matter. No Ponytail runtime code is included.
