# Komari Observatory

<p align="center">
  <a href="https://raw.githubusercontent.com/LeonR-92/komari-theme-leonetlab/main/docs/preview.png">
    <img src="https://raw.githubusercontent.com/LeonR-92/komari-theme-leonetlab/main/docs/preview.png" alt="Komari Observatory preview" width="100%">
  </a>
</p>

A server monitor theme for [Komari](https://github.com/komari-monitor/komari), built on top of [Komari Emerald](https://github.com/Tokinx/komari-theme-emerald). It ships two built-in styles — **Observatory (`观测台`)** and **Editorial (`暖纸志`)** — that you can switch directly in the UI or configure as the site default in Komari settings.

Version: `1.7.1` · Target: Komari `1.7.0` / `1.6.2` (compatible back to `1.2.5`)

## What's included

- Two UI styles (`Observatory` / `Editorial`), light/dark/auto color modes, 8 Observatory palettes, and 6 Editorial paper-ink palettes
- Card and sortable list views with CPU, memory, swap, disk, Traffic Ledger reset cycles, billing/expiry info, and Ping latency/loss bars
- Interactive 3D COBE globe with regional status popups, plus resource, multi-GPU, process, connection, and Ping charts (`1h`–`30d`)
- Mobile safe-area support, PWA manifest/icon inheritance from Komari's site favicon/logo, and full reduced-motion support

## Installation

In **Komari → Settings → Theme management**, add this repository:

```text
https://github.com/LeonR-92/komari-theme-leonetlab
```

Or upload the release ZIP (`komari-theme-leonetlab-build-v1.7.1.zip`) manually and select **Komari Observatory**.

## Settings & Privacy

All options live in Komari's managed theme settings (blank branding fields fall back to your Komari site settings). Theme settings are public — do not put secrets or private URLs in them.

The optional visitor info card queries public IP-geolocation APIs and can be turned off in settings. The theme does not register a Service Worker or cache your API/RPC data.

## Development

```powershell
npm install
npm run lint
npm run build
npm run validate
npm run smoke:1.6.2
```

## Theme Market

- Short name: `LeoNetLab`
- Preview: `https://raw.githubusercontent.com/LeonR-92/komari-theme-leonetlab/main/docs/preview.png`

## Credits & License

Derived from Tokinx's [Komari Emerald](https://github.com/Tokinx/komari-theme-emerald) (MIT). Built with [Vue](https://vuejs.org/), [Vite](https://vite.dev/), [COBE](https://cobe.vercel.app/), and [ECharts](https://echarts.apache.org/). Bundled fonts ([Google Sans Flex](https://fontsource.org/fonts/google-sans-flex), [JetBrains Mono](https://fontsource.org/fonts/jetbrains-mono)) are under [SIL OFL 1.1](public/THIRD_PARTY_FONT_LICENSES.txt).

Released under the [MIT License](LICENSE). © 2026 LeoNetLab ([LeonR-92](https://github.com/LeonR-92)).
