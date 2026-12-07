# Komari Observatory

<p align="center">
  <a href="https://raw.githubusercontent.com/LeonR-92/komari-theme-leonetlab/main/docs/preview.png">
    <img src="https://raw.githubusercontent.com/LeonR-92/komari-theme-leonetlab/main/docs/preview.png" alt="Komari Observatory preview" width="100%">
  </a>
</p>

A dual-shell responsive observatory theme for [Komari](https://github.com/komari-monitor/komari), derived from [Komari Emerald](https://github.com/Tokinx/komari-theme-emerald). Switch seamlessly between two independent UI designs—**Observatory (`观测台`)** telemetry workspace and **Warm Paper Editorial (`暖纸志`)**—with continuous COBE globe migration, Google Sans Flex + JetBrains Mono typography, live GPU and Traffic Ledger telemetry, adaptive Ping charts, dynamic site-owned PWA installation, and mobile status-bar / PWA safe-area support.

Version: `1.7.0` · Primary target: Komari `1.6.2`

## Features

- **Dual-Shell Architecture (`observatory` ↔ `editorial`)**: Switch live between two complete UI designs with View Transition shared elements and zero WebGL canvas teardown, or configure `defaultUiStyle` and `defaultEditorialAccent` in Komari managed settings (`49` settings) alongside eight Observatory palettes (`defaultColorPalette`) and three Editorial paper-ink accents (`terracotta`, `sage`, `slate`)
- **Responsive Node Telemetry**: Cards and lists covering CPU, memory, swap, disk, Traffic Ledger reset cycles, uptime, billing, expiry, and Ping latency + packet-loss quality bars
- **Interactive Globe & Analytics**: Draggable COBE globe with regional telemetry overlays, optional multi-GPU/process/connection charts, and compact Ping probe cards with bottom packet-loss bars and `丢包` tooltip badges
- **Adaptive Long-Window Timelines**: `1h`–`30d` Ping and resource timeline cadence resolution preserving real outages without blank rollup gaps
- **Cohesive Motion & Mobile PWA Polish**: First-visit intro handoff & replay, continuous cross-shell visitor scan, smooth admin handoff, `/` search shortcut & inline clear, ultrawide container alignment, mobile status-bar & standalone PWA safe-area insets, and full reduced-motion support (`disablePageAnimation` / `prefers-reduced-motion`)
- **Site-Owned PWA & Compatibility**: Automatic `/favicon.ico` / custom logo manifest & `apple-touch-icon` inheritance, Go zero-time guarding, safe URL sanitization, and legacy `Client[]` through Komari `1.6.2` compatibility

## Installation

In **Komari → Settings → Theme management**, add this repository:

```text
https://github.com/LeonR-92/komari-theme-leonetlab
```

Komari resolves the latest public GitHub Release automatically. Alternatively, upload `komari-theme-leonetlab-build-v1.7.0.zip` directly, then select **Komari Observatory**.

## Configuration and privacy

All options are available through Komari managed theme settings. Blank branding fields inherit the Komari site configuration.

Theme settings are public. Never place passwords, API keys, node tokens, private endpoints, or personal data in them. The optional visitor panel uses public IP-geolocation providers; disable it when that lookup is not appropriate. Installation remains browser-controlled through the manifest. The theme does not register a Service Worker or cache pages, assets, RPC, API, WebSocket, visitor, exchange-rate, Ping-history, telemetry, or user data; the bundled migration worker only retires explicitly named legacy theme caches for existing installations.

## Compatibility

- Primary: Komari `1.6.2`
- Regression coverage: `1.2.5-fix1`, `1.2.5-fix2`, `1.2.6`, `1.2.7`, `1.3.2`, `1.4.2`, `1.4.3`, `1.5.0/fix1`, `1.5.1`, `1.6.0`, and `1.6.1`
- `src/utils/nodeResponse.ts` normalizes legacy arrays and UUID-keyed objects
- Modern Ping methods use a controlled `common:getRecords` fallback only for documented compatibility failures
- Komari `1.5+` live GPU averages, `1.6.1` `public:getRecordsByUUID` per-device GPU history snapshots, and `1.6.2` optional Traffic Ledger cycle metadata (`traffic_cycle_mode`, `traffic_reset_day`, `traffic_timezone`) are consumed without changing older-server behavior

Future upgrades follow the public read-only API and capability responses. Test builds use `target-version-beta.N`; optional metrics stay capability-gated, while Agent credentials, notification administration and removed visitor-audit methods are outside the theme.

## Development

```powershell
npm install
npm run lint
npm run build
npm run validate
npm run smoke:1.2.5
npm run smoke:1.3.2
npm run smoke:1.4.2
npm run smoke:1.4.3
npm run smoke:1.5.0
npm run smoke:1.6.0
npm run smoke:1.6.1
npm run smoke:1.6.2
npm run test:browsers
npm audit --audit-level=high
npm audit --omit=dev --audit-level=high
```

The production build creates `komari-theme-leonetlab-build-v1.7.0.zip` with only the root manifest, root preview, and compiled `dist/` tree. During maintenance, use focused tests for affected behavior rather than repeating every fixture and browser after each edit.

## Theme Market

- Unique short name: `LeoNetLab` (retained for existing market update compatibility)
- Preview: `https://raw.githubusercontent.com/LeonR-92/komari-theme-leonetlab/main/docs/preview.png`
- Package: the single ZIP asset attached to the latest Release

## Credits

Komari Observatory retains the original MIT attribution for Tokinx's [Komari Emerald](https://github.com/Tokinx/komari-theme-emerald). It also uses [Vue](https://vuejs.org/), [Vite](https://vite.dev/), [COBE](https://cobe.vercel.app/), and [ECharts](https://echarts.apache.org/).

Released under the [MIT License](LICENSE). Copyright © 2026 LeoNetLab ([LeonR-92](https://github.com/LeonR-92)).
