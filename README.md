# Premium IPTV

A Windows desktop IPTV player built with Electron, React, TypeScript and Shaka Player.

## Latest Windows build

Download the latest published installer from the [GitHub Releases page](https://github.com/MoonDevil1/IPTV/releases).

## Features

- The original Home screen and playlist add/remove/refresh flow are kept intact.
- Channel browser with category filters, search, favourites, grid/list layouts and resilient logo fallbacks.
- Black, Vega-inspired player with a slide-in channel list, previous/next channel controls and a dedicated server/source drawer.
- Source selection displays server, quality/tags, active source and failed-source state.
- HLS and DASH playback through Shaka, plus native progressive MP4 playback where appropriate.
- Stream URLs without a reliable extension are handed to Shaka for manifest auto-detection instead of being assumed to be MP4.
- M3U entries with repeated channel names are grouped into one channel while retaining every unique URL as an alternative source.
- LiveTGTV V1 sources and V2 verified relay servers are collected; playback tries available sources sequentially and falls back to playlist entries.
- Fresh signed stream URLs are requested at playback time, rather than saving temporary URLs to the library.
- Per-source HTTP headers, cookies, User-Agent, Referer, ClearKey and manifest metadata are preserved; Electron applies protected headers only to requests for the active source origin.
- Audio language, subtitle, quality, fullscreen, mouse-wheel volume and EPG now/next controls.
- Keyboard shortcuts: Space (play/pause), M (mute), F (fullscreen), Up/Down (volume), Page Up/Down (previous/next channel), Escape (close overlays).
- App-level DNS-over-HTTPS configuration with Cloudflare, Google, Quad9 and custom HTTPS resolver support.
- Background update checks and Windows installer packaging.

### Playback limitations

Multiple sources and fallbacks improve resilience, but they cannot make an upstream source available when the provider has no working relay, a stream is geo-restricted, the URL has expired and cannot be refreshed, or the required DRM system is unavailable in the installed Electron runtime. The player reports failed sources instead of silently dropping the channel from the library.

## DNS settings

Open **Settings → DNS resolution** from the Home screen or the player's settings menu.

| Mode | Behaviour |
| --- | --- |
| System DNS | Uses the Windows/system resolver. |
| Automatic DoH | Tries the selected encrypted DNS-over-HTTPS endpoint and can fall back to system DNS. |
| Secure DoH only | Uses the selected encrypted endpoint without insecure DNS fallback. |

Supported presets are Cloudflare, Google Public DNS and Quad9. You can also enter a custom HTTPS DoH endpoint.

DNS configuration is persisted in the app's user-data folder and applied through Electron's Chromium host resolver. It affects hostname resolution for this application only; it does **not** modify Windows adapter DNS settings or other applications. Secure-only mode can prevent playback and playlist loading if the selected DoH endpoint is blocked or unavailable. Use Automatic mode when fallback is preferred.

The **Test lookup** control runs a fresh resolver lookup without using a cached result.

## Playlist parser regression test

Run the focused LiveTGTV M3U regression test:

```bash
npm run test:parser
```

The test verifies escaped `manifest_type` / `license_key` metadata, cookies, signed URLs and duplicate channel entries with multiple sources.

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

The installer is written to the `release/` directory. The Windows GitHub Actions workflow runs the parser regression test, TypeScript/Vite build and NSIS packaging before uploading the installer artifact.

## Automatic updates

The packaged app checks GitHub Releases shortly after startup and then every six hours. Updates download in the background. When ready, the app offers **Restart now** or **Later**; choosing Later installs the update when the app exits.

Automatic updates are delivered from GitHub pre-releases. Install a published installer once; subsequent published versions can be delivered through the in-app updater.

## Design and engineering references

The player takes visual craft guidance from [unslop by Damir Sokolovsky](https://github.com/heydamir/unslop) (CC BY 4.0): quiet application chrome, deliberate spacing, restrained colour and product-specific details. The Home screen remains unchanged.

The implementation follows the lean engineering principles in [Ponytail by Dietrich Gebert](https://github.com/DietrichGebert/ponytail) (MIT): reuse existing functionality, avoid needless dependencies, and keep validation, accessibility and error handling where they matter. No Ponytail runtime code is included.

The player interaction patterns are inspired by [Vega Desktop](https://github.com/vega-org/vega-desktop) and [Vega App](https://github.com/vega-org/vega-app); no Vega code is copied into this project.
