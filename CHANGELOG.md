# Changelog

## 1.7.2 — 2026-12-26

- **License Migration**:
  - Switched project license from MIT to **MIT + NO CLAUDE License (`MITNC-1.0` / `LicenseRef-MITNC-1.0`)** from [`the-shop/mitnc`](https://github.com/the-shop/mitnc) while preserving upstream Komari Emerald (MIT) and bundled font (SIL OFL 1.1) notices. Updated `package.json` (`"SEE LICENSE IN LICENSE"`), bundled root `LICENSE` into the release ZIP, and added `public/robots.txt` Claude/Anthropic crawler opt-out rules.
- **Chart Refresh Animations, Ping Probe Selection & Globe Region Filter**:
  - Added explicit high-DPI `devicePixelRatio` initialization (`min(dpr, 3)`) on `VChart` instances (`LoadChart.vue`, `PingChart.vue`, `NodeEarthMaps.vue`).
  - Enabled smooth ECharts draw & live-update animations across desktop, mobile, and tablet; added manual refresh `forceRefresh` cache bypass with left-to-right redraw sweep and independent realtime spinning feedback.
  - Drove `PingChart` ECharts series directly from `selectedTasks.value`, eliminating internal legend desync; auto-normalized full selection back to `'all'`, ignored double-click 2nd click in `toggleTask`, added `420ms` touch long-press Solo mode alongside double-click/Alt+Click/Shift+Click, added `独显`/`恢复全部` controls, kept `<ChartViewport v-show>` mounted to avoid Empty-state remount flash, and stabilized the `全选`/`清空` thumb on indeterminate states.
  - Prevented `NodeEarthGlobe.vue` pointer capture on `.lnl-earth-readout` clicks/taps so the region filter button fires reliably across mouse and touch devices. Added readout hover bridge, announcer feedback, clean readout close, persistent `.is-filtered` marker highlight, and sticky-header `scroll-margin-top` clearance.
- **Mobile & Tablet (iOS / Android) Retina Sharpness & Smooth Transitions**:
  - Raised COBE globe pixel budgets (`MOBILE_PIXEL_BUDGET = 480_000`, `DESKTOP_PIXEL_BUDGET = 820_000`, `hardCap = 2`, `mapSamples = 5600/7600`), snapped projected overlays to device pixels, disabled `backdrop-filter` readbacks on mobile `.lnl-earth-count`, paused `.lnl-background-ocean` animation on `isMobileLike`, disabled dark SVG gauge `drop-shadow` on coarse/tablet viewports, added `-webkit-text-size-adjust: 100%`, changed `lnl-ping-dialog-in` / `ping-chart-in` end keyframes to `transform: none`, lightened mobile/tablet frost, paused pulse dots during transitions, and capped mobile shell-morph VT slots to `4` with snappier `440ms` duration (keeping same-shell `680ms` reveal untouched).
- **Dual-Shell Connectivity, Shortcuts, WCAG AA Contrast & Stability Hardening**:
  - Added shared `useFilteredNodes` & `useAnnouncer` composables fixing emoji region filtering (`🇯🇵` → `JP`) and localized region search (`日本`), exact tag matching (`parseTags`), non-name list 3-state sort (`desc → asc → null`), unified card sort options with direction toggle, contextual zero-result empty states, and URL query sync.
  - Added `?` keyboard shortcuts dialog (`ShortcutHelpDialog.vue`), global `r`/`v`/`?` shortcuts, `k` quick node switcher and copy link/diagnostic snapshot on detail pages, context-aware `[`/`]` node navigation, multi-group/region drill-down links, PingDialog → detail jump, Editorial standalone finance popover, semantic `<RouterLink>` cards/rows & `role="columnheader"` `aria-sort`, non-nested globe markup, `VisitorInfoCard` copy IP, `DataTooltip` `aria-describedby`, `AppearancePopover` roving arrow keys, Skip-to-Main-Content link, and decoupled `BackTop`.
  - Lifted `--ed-subtle`, added `--ed-accent-text`, darkened Terracotta `--ed-accent-deep`, fixed dark `.ed-tag-hidden`, and darkened Observatory light `aurora`/`amber` accents for ≥ 4.5:1 WCAG AA contrast. Removed global `.node-info button { border-radius: ... !important; }`, added `tabular-nums` across live numeric readouts, and tuned asymmetric enter/leave curves and coarse-pointer 44px touch targets.
  - Fixed System Temperature X-axis alignment in `LoadChart.vue`, staggered Ping partial-loss phantom null rows, 5-second static history recomputes, `-32602` 60s fallback TTL, Go zero-time (`0001-01-01`) & sub-ULP interval guards (`recordHelper.ts`, `gpuHistory.ts`, `useNodePingStats.ts`), half-open WebSocket close & reconnect state clobbering (`rpc.ts`, `init.ts`), 3D globe mounting after direct `/instance/:id` → `/` navigation, `webglcontextlost` recovery, per-frame COBE `:root` thrashing, Vue scoped `@keyframes` hashing breaking fallback wipe `animationend`, and `AbortController` timeouts through `response.json()`.


## 1.7.1 — 2026-12-21

- **Komari `1.6.2` / `1.7.0+` Compatibility & Telemetry Fidelity**:
  - Added full Traffic Ledger support (`traffic_mode`, `traffic_fixed_days`, `traffic_cycle_anchor`, `traffic_cycle_mode`, `traffic_start`), timezone-aware cycle labels, burn forecasts (`computeTrafficBurnForecast`), quota warning/danger escalation (`>=80%`/`>=95%`), calibrated badges, live minute-clock countdown updates, and preserved runtime ledger fields across metadata refreshes.
  - Hardened multi-GPU telemetry (`#672`: negative sentinel clamping, session-cached `public:getRecordsByUUID` capability probes, `device_index` multi-GPU disambiguation, pre-alignment synthetic-zero filtering, and VRAM/temperature tooltips) plus conditional live GPU pills across Observatory and Editorial cards/details.
  - Added Ping task `weight` ordering (`public:getPublicPingTasks` cache with 30s transient retry), preserved `-1` loss sentinels, adaptive mixed-interval gap bridging, 5-minute minimum span clamping on 10-minute windows, nullable `avgLatency`/`avgLoss` (`-` on 100% loss), live 100% loss contradiction fixes with probe tooltip breakdowns, empty-window/cleared-probe recovery CTAs, `metric_retention_days` fallback when legacy retention is `0`, and a zero-RPC system temperature tab plus desktop `shift+wheel` `dataZoom`.
  - Surfaced `public_remark` tooltips/banners, `auto_renewal` and admin `hidden` badges, clickable tag filtering, and `2fa_enabled_at`/`step_up_expires_at` optional types.
- **Dual-Shell UX, 6 Full Editorial Palettes & Visual Polish**:
  - Expanded Warm Paper Editorial (`暖纸志`) from 3 accents to 6 full paper-and-ink palettes (`terracotta`, `sage`, `slate`, `amber`, `plum`, `crimson`) driving paper stock, surfaces, hairlines, ambient top wash, globe, map, ECharts, pre-hydration boot fallback, and managed setting #49 (`komari-theme.json`).
  - Scoped Observatory `:root[data-palette='...']` blocks with `:not([data-ui-style='editorial'])` and harmonized `PingChart`/`LoadChart` controls inside `editorial.css` so Observatory palettes never bleed into Warm Paper Editorial.
  - Replaced nested search inputs with a unified single-frame search bar across both shells (`16px` coarse-pointer inputs to prevent iOS auto-zoom), redesigned `.ed-telemetry-strip` and `.ed-spec-strip` as recessed warm-paper trays with rounded inner tiles (`11px`), equalized node card heights with uniform bottom tag/metadata footer slots across both shells (`grid-auto-rows: 1fr` / `auto-rows-fr`), and unified numeric typography on self-hosted **Google Sans Flex Variable** (`--font-num`, `tabular-nums`, preserving monospace technical kickers).
  - Achieved cross-shell feature parity: clickable WS/HTTP header status pills, lifted shared search/filter/sort state, Editorial interactive finance popover (`fin_exclude_free` + multi-currency), 3-state sortable lists synced with card sort (`tablist` arrow-key navigation + mobile/tablet sort rail), globe/map click-to-filter region links, detail live vitals strips (`Load 1/5/15`, temp, TCP/UDP, procs, IPv4/IPv6), Prev/Next node switching (`[`/`]` shortcuts), custom image/video backgrounds with frosted paper surfaces in Editorial, and `compact`/`comfortable` Editorial card density scaling.
- **Motion Craft, View Transition Layering & Interactive Controls**:
  - Unified `--lnl-z-*` stacking tokens (`header: 40` through `cursor: 2147483000`) and `--lnl-motion-*` / `--lnl-ease-in` / `--lnl-ease-spring` / `--lnl-ease-shell-morph` easing tokens; re-ordered `html.lnl-shell-morphing` depth so the COBE globe glides cleanly behind `lnl-summary-strip` (`16`), `lnl-node-toolbar` (`18`), `lnl-node-card-*`/`lnl-node-row-*` (`24`), and `lnl-brand-mark`/`lnl-detail-header` (`28`) while keeping the halo cursor elevated at `9998`/`9999` with smooth cross-fade instead of vanishing.
  - Synced `<CustomCursor>` halo ring and dot colors across all 6 light/dark Editorial palettes; fixed Tailwind v4 `translate-x-*` indicator animation inside `TabsList.vue` via explicit `transform: translate3d(...)` + `width` spring transitions; added sliding pill/thumb controls and mini inline switches across Editorial group tabs, `AppearancePopover` 2D palette grids, `PingChart` (`全选`/`清空` + `延迟`/`丢包`/`平滑`), and `BillingPeriodPicker`.
  - Added and refined `useStaggeredReveal` (`52ms` cards / `38ms` rows) so staggered rise-up animates on initial load and re-triggers cleanly on Card↔List and group switches across both shells.
  - Added frame-rate-independent COBE globe damping/inertia + `syncForShellSnapshot()`, upgraded `<DataTooltip>` (`touchMode`, rAF scroll tracking, auto-flip, capture-phase `Escape`), layered `Escape`/focus-trap handling across popovers/modals, `html.is-motion-reduced` global parity, and safe reactive `:name`/`:mode` bindings on all 8 `<Transition mode="out-in">` blocks to prevent Vue 3 `parentNode` crashes during runtime reduced-motion toggles.
- **RPC/WebSocket Resilience, Security, PWA Hardening & Compliance**:
  - Switched WS close tracking to per-socket `WeakSet`, cleared pending connect timers, deduplicated `init()` with pre-fetch `private_site` auth, paused offline/hidden reconnect loops, recovered WS after temporary HTTP fallback, blocked `__proto__` UUIDs, clamped numeric/blur/overlay settings, sanitized Markdown URLs (`sanitizeSafeUrl`), escaped ECharts tooltip HTML, added `credentials: 'include'`, `vite@7.3.8` (`GHSA-p4f5-76q4-ffq7`), and simplified `README.md`.
  - Hardened PWA boot: updated static `apple-touch-icon` to `/icons/pwa-192.png`, deferred cold-boot `syncPwaIdentity` until `publicSettings` hydrates (1.5s fallback), used opaque padded `maskable192` for iOS touch icons, checked `themeColor` before reusing the static manifest, added a 6s `AbortController` timeout on `/favicon.ico` fetches, and added standalone `overscroll-behavior-y: none`.
  - Bundled `public/THIRD_PARTY_FONT_LICENSES.txt` (`SIL OFL 1.1` for `Google Sans Flex` and `JetBrains Mono`) with attribution in `README.md`.


## 1.7.0 — 2026-12-07

- **Dual-Shell Architecture (`observatory` 观测台 ↔ `editorial` 暖纸志)**:
  - Introduced the independent **Warm Paper Editorial (`暖纸志`)** shell (`src/shells/editorial/`, `src/styles/editorial.css`) featuring warm paper `#FAF9F5` / `#141413` surfaces, three paper-ink accents (`terracotta`, `sage`, `slate`), unboxed architectural COBE globe framing, integrated 3×2 hero summary grid, warm contrast notice band, tabular horizontal-bar node cards with 10-bar latency & packet-loss panels, research-index node list, and print-palette ECharts themes.
  - Added Komari managed settings #48 (`defaultUiStyle`) and #49 (`defaultEditorialAccent`), clarified `defaultColorPalette` (`默认观测台配色`), and synchronized initial `localStorage` hydration (`readStoredEnum`, `writeDefaults: false`) alongside `index.html` boot fallback tokens to eliminate pre-hydration cold-boot flash.
  - Built live style switching inside `<AppearancePopover>` with lazy shell chunk preloading, dynamic UUID-matched View Transition pairing across up to 24 visible node cards/rows (`MAX_VT_NODE_SLOTS = 24`), `540ms` radial `clip-path` background morphing (`lnl-shell-morphing`), and zero-recreation COBE WebGL `<canvas>` continuity (`#lnl-globe-parking` & `#lnl-globe-editorial-slot`).
- **Google Sans Flex & JetBrains Mono Typography**:
  - Unified typography across both shells with self-hosted **Google Sans Flex Variable** (`@fontsource-variable/google-sans-flex`) paired with **JetBrains Mono Variable** and crisp Chinese sans fallbacks (`PingFang SC`, `HarmonyOS Sans SC`, `Noto Sans SC`, `Microsoft YaHei UI`).
- **Cohesive Interactive Transitions, Stacking & Search Polish**:
  - Upgraded the `/admin` console click transition across both shells (`Header.vue` and `EditorialHeader.vue`) with origin-aware reveal choreography, dynamic site logo emblem badge, rotating compass ring, staggered copy reveal, hairline track progress, `pageshow` bfcache cleanup, and `prefers-reduced-motion` bypass.
  - Established global semantic `--lnl-z-*` stacking tokens (popover `70` < Ping dialog `95` < admin cover `125`), auto-closed `<AppearancePopover>` on Ping modal open, added `ResizeObserver`-driven `.ed-group-indicator` tabs with `scrollIntoView` centering, `.ed-hero` `homeHeroLayout` (`compact`/`standard`/`hidden`) support, inline search clear button + `/` keyboard shortcut across both shells, and global `.lnl-ping-dialog` header styling (`src/styles/main.css`).
  - Enabled cached first-visit intro playback in non-PWA browsers, native warm-paper `.lnl-intro.is-editorial` styling (`LoadingCover.vue`), and a redesigned accent-tinted **"重播开场"** control inside `<AppearancePopover>`.
- **Mobile Status-Bar & Standalone PWA Safe-Area Adaptation**:
  - Added unified `--lnl-safe-top/right/bottom/left` (`env(safe-area-inset-*, 0px)`) insets across shells, headers, footers, `<AppearancePopover>`, `<LoadingCover>`, `<VisitorInfoCard>`, `<BackTop>`, Toast notifications, and mobile Ping dialogs, with `44px` icon/action touch targets and `-webkit-tap-highlight-color: transparent`.
- **Brand Identity & Hardened Site-Owned PWA Sync**:
  - Designed the dual-mode geometric `LA` monogram (`BrandMark.vue` + refreshed `public/favicon.ico` and `public/icons/pwa-*.png`) and upgraded `resolveSiteIcons()` (`src/utils/pwaIdentity.ts`) to inherit `brandLogoUrl` -> `custom_head` `<link rel~="icon">` -> `/favicon.ico` -> `<BrandMark />` with idle `canvas.toBlob` rasterization into `192×192` / `512×512` `any` + `maskable` manifest icons and `apple-touch-icon`.
- **Visitor Continuity, Ultrawide Alignment & Komari `1.6.2` Telemetry**:
  - Hoisted `<VisitorInfoCard>` into `App.vue` for continuous cross-shell persistence with `sessionStorage` GeoIP caching and sequential `9s` (`1.8s` per-provider) fallback, widened Editorial containers to `1520px`, anchored `.lnl-visitor` and `.lnl-back-top` symmetrically at `@media (min-width: 1800px)`, and aligned Komari `1.6.2` `traffic_cycle_*` ledger fields, binary base-1024 byte axes, network `/s` axis units, fractional GPU temperatures, extended `PingChart` presets (`1h`–`30d`), and loss-only Ping tooltips.

## 1.6.2 — 2026-11-27

- Aligned primary compatibility with Komari `1.6.2` and Traffic Ledger cycle metadata (`traffic_cycle_mode`, `traffic_reset_day`, `traffic_timezone`, `traffic_default_timezone`) across node cards, list traffic tooltips, and instance detail network cards, plus forward-looking `metric_retention_days` retention fallback while keeping explicit `0` disabled semantics and pre-1.6.2 server compatibility intact.
- Fixed custom and multi-day Ping observation windows (`3 天` / `7 天` / `30 天`, e.g., `ping_record_preserve_time = 72`) rendering blank lines when Komari returns coarse downsampled rollups or slightly staggered per-probe timestamps: derived adaptive timeline cadence from server `interval_seconds` + lower-median per-task sample intervals (`resolvePingTimelineCadenceMs`), scaled merge tolerance (`resolvePingMergeToleranceMs`), prevented same-task collision inside the merge window, kept isolated points visible (`getSparsePointSymbolSize`), and repaired `cutPeak` smoothing on staggered probes.
- Upgraded Ping chart visualization and interactions: replaced intrusive full-height red loss `markLine` slices with compact bottom loss bars (`yAxisIndex: 1`) paired with per-probe `丢包 X.X%` badges inside hover tooltips, reclaimed vertical canvas space by hiding the redundant bottom ECharts legend (while retaining legend API toggling), added active probe left accent indicators, added soft area fills when two or fewer probes are active, and added a top window-switching shimmer bar plus empty-window feedback.
- Added multi-GPU telemetry compatibility (`public:getRecordsByUUID` per-device GPU snapshots & `public:queryMetrics` fallback with `fill_empty: true`), staggered multi-GPU/memory per-series interval alignment (`alignGpuHistorySeries` & `optionalDisplayIntervalSeconds`), isolated `'realtime'` vs numeric window cache keys, 15s background polling in realtime GPU mode, independent cross-day X-axis date labels (`showDateInOptionalAxis`), and fallback retention notices (`.lnl-fallback-note`).
- Fixed visual and timeline fidelity across cards, lists, and detail pages: replaced lingering purple accents on network/process charts and offline card/list borders (`--lnl-offline-border`), filtered synthetic all-zero outage records to `null`, extended live/recent outage tails cleanly to `Date.now()` while preserving static fixtures, fixed 1-sample `buildPingHistory` start/end inversion and 10th-bar stale live-tail bleed on offline nodes, formatted Ping tooltip buckets as `HH:mm–HH:mm`, guarded `formatDateTime` and `getDaysUntilExpired` against Go zero-times (`0001-01-01`), hid the `0%` SVG gauge round-cap dot, and fixed the infinite-traffic conic-gradient seam.
- Completed configuration, security, and reduced-motion closures: bound `Footer.vue` dynamically to `__BUILD_VERSION__`, unified `appStore.dataUpdateIntervalMs` and numeric string config parsing (`readThemeNumber`), sanitized unsafe URL schemes (`sanitizeSafeUrl`) and quoted CSS `backgroundImage` `url(...)` values, closed remaining `disablePageAnimation` (`motionReduced`) paths across `NodeCard.vue` / `NodeList.vue` / `NodeEarthMaps.vue`, replaced heavy list/metric `filter: blur()` transitions with GPU transforms, and refreshed `docs/preview.png` to bright light-mode `graphite` (`曜石灰`).

## 1.6.1-d — 2026-11-11

- Upgraded primary compatibility target to Komari `1.6.1`, adding `public:getRecordsByUUID` multi-GPU historical device synthesis (`gpu_devices`), live multi-GPU detail tooltips (`gpu_detailed_info`), Ping `p50`/`p99`/`stddev`/protocol badges, and server commit hash display in the footer.
- Expanded light/dark color palettes from four to eight (`emerald`, `aurora`, `cobalt`, `amber`, `violet`, `crimson`, `glacier`, `graphite`) across CSS tokens, COBE WebGL markers, ECharts series, visitor card row icons, boot scripts, and managed theme settings.
- Added `<TabsIndicator>` sliding active pills across all `<TabsList>` bars (eliminating double active-background stacking and keeping extended telemetry tabs single-row scrollable) and `--segment-index` sliding thumbs inside the appearance panel (`#lnl-appearance-panel`), plus custom halo cursor hover/click physics and tactile feedback on interactive controls.
- Fixed rapid-click disappearance in `#lnl-appearance-panel` by disabling pointer interception on `::view-transition*` pseudo-elements, guarding outside pointer detection with `composedPath()` and bounding-box hit-testing, keeping `.lnl-palette-check` mounted, and committing cursor style updates immediately.
- Unified selected and unselected `.lnl-ping-probe` card dimensions (`14px × 14px` `.lnl-ping-probe-check`, `height: 100%`, `align-items: stretch`) and added `.lnl-ping-probes-skeleton` plus `<Spinner>` fade-out transitions so the Ping modal opens smoothly without layout height jumps, with full `disablePageAnimation` (`motionReduced`) coverage across all modal, chart, spinner, and appearance transitions.
- Eliminated `dayjs` wrapper allocations in hot chart/record loops (`PingChart.vue`, `LoadChart.vue`, `recordHelper.ts`), replaced $O(M)$ time-anchor scans with $O(1)$ backward cursor matching and $O(\log N)$ sorted binary-search insertion for loss timestamps, cached `useNodePingStats` per-client stats, and batched Pinia node status updates.
- Aligned frontend and backend managed settings (`defaultViewMode` non-destructive initialization and full reset on `restoreAppearanceDefaults()`), and hardened `.github/workflows/release-on-version-bump.yml` so any SemVer pre-release (`-`) is published as a GitHub pre-release rather than promoted to Latest Release.

## 1.6.0 — 2026-10-17

- Aligned with Komari 1.6.0 and additive 1.5 GPU snapshots while retaining legacy node normalization and controlled Ping fallbacks.
- Rebuilt Ping selection as compact two-line cards with two mobile columns, independent task identities, and full statistics in a scrollable popover.
- Restored short mobile line transitions for explicit interactions; kept background refresh quiet and stopped active animation when hidden or reduced motion is enabled.
- Preserved all/custom/cleared selection intent across refreshes and missing history, synchronized card/legend clearing, and restored charts after transient foreground errors.
- Indexed Ping samples and loss markers, normalized unavailable statistics, and escaped dynamic tooltip names.
- Improved appearance controls, focus/close behavior, short-screen scrolling, and rapid mode/palette/cursor requests without changing the 680ms reveal.
- Fixed final-intent card/list switching and cleaned up cached-route work, deferred focus, Ping polling and visitor requests.
- Kept HTTP deadlines active through response-body parsing and applied compatible dependency security updates without adding runtime dependencies.
- Retained browser/Komari-owned PWA installation with no theme Worker registration, install prompt, cache refresh flow or offline shell.

## 1.4.3-fix3 — 2026-08-31

- Completed runtime recovery after a transient initial node request failure so direct detail pages and the footer leave their loading gate as soon as metadata polling succeeds.
- Honored a zero Ping-history retention setting without silently substituting 168 hours or issuing unnecessary history requests, and exposed short custom load-history windows below four hours.

- Restored the formal chart-card surfaces and metric accent colors so the resource workspace keeps the established Observatory hierarchy in light and dark modes.
- Rebuilt long-range history rendering around the server's detected rollup cadence: regular sparse samples form readable lines, true outages stay broken and isolated samples remain visible.
- Anchored fixed history grids to the newest record and stopped empty grid slots from producing fabricated zero-value tooltips.

- Stopped the custom theme from registering a root-scoped Service Worker while retaining its stable manifest and icons; the remaining migration worker waits for old clients to close, removes only legacy theme caches and unregisters itself.
- Made the enabled intro deterministic on every installed-app load, including manual reloads, and prevented slow public settings from being mistaken for an explicit disabled value by using a bounded decision window and a non-sensitive last-known setting.
- Removed per-frame canvas dimension writes from the COBE render loop, limited physical resize work to real geometry changes and made adaptive DPR changes a deferred, interaction-safe reconfiguration.
- Batched regional-marker projection context and suppressed immaterial subpixel DOM writes without changing globe motion, telemetry or visual styling.
- Replaced repeated node-array searches with one UUID index per update batch while preserving legacy response normalization and controlled Ping fallbacks.
- Fixed sparse 7-day and 30-day resource history disappearing by keeping bounded time grids while rendering isolated rollup samples explicitly.
- Normalized array and UUID-keyed load-history responses, rejected malformed timestamps, deduplicated repeated samples and added stale-response-safe short-lived history reuse.
- Honored disabled or zero-retention history settings, enforced the documented five-second detail polling floor and reserved stable space for lazy chart workspaces.
- Staggered visible ECharts initialization, tightened mobile chart geometry and linked active history controls and primary chart accents to the selected palette.

## 1.4.3-fix2 — 2026-08-21

- Replaced the build-locked offline Service Worker with a network-only root worker that retires legacy theme caches without retaining HTML or hashed assets across Komari theme switches.
- Removed the theme-owned install prompt, background update checks, offline shell, explicit worker unregistration and destructive cache-repair path; installation is now left to the browser/Komari PWA surface.
- Removed the manifest's experimental `navigate-existing` launch handler and made installed-app launches replay the enabled intro deterministically, while manual reloads remain once-per-session.
- Restored Komari's `price`, `billing_cycle` and `currency` fields as the authoritative node-card payment source: `119 USD / year` now remains `$119` instead of being promoted to an approximate CNY headline.
- Derived monthly, quarterly and yearly views from recognized billing periods, preserved exact source amounts for matching periods, and limited day-based estimates to custom cycles.
- Reframed the existing managed card currency as a tooltip-only reference conversion, added one-time-payment handling, and moved the billing chevron into a true right-edge slot by making the trigger fill its finance cell.
- Kept runtime polling active after a transient startup request failure so node data can recover without reloading the page, while preserving private-site redirects.
- Guarded appearance override storage so restricted PWA/WebView storage cannot break theme, palette, cursor or restore interactions.

### Earlier 1.4.3-fix2b baseline (PWA behavior superseded above)

- Removed the conflicting in-page cache-refresh control; Service Worker updates now remain silent and activate naturally on the next launch, while the boot failure screen retains an explicit bounded recovery action.
- Fixed installed-app detection for standalone, minimal-UI and window-controls-overlay display modes, and discarded one-shot install prompts after every user choice.
- Hardened shell installation and navigation fallbacks against mismatched builds and invalid content while continuing to exclude RPC, API, telemetry and user data from caching.
- Closed long-running lifecycle gaps in request timeouts, post-unmount responses, animation-frame cleanup, hidden-page rendering and custom-background video playback.
- Tightened optional metric compatibility/error isolation and repaired visible-label accessibility for node, billing, Ping and globe interactions.

### Earlier 1.4.3-fix2a baseline (PWA behavior superseded above)

- Removed the full-screen animated DataOcean canvas and secondary depth plane, retaining one palette-aware, visibility-paused CSS dot plane.
- Capped the persistent COBE globe at 45 fps on desktops and 30 fps on mobile/coarse-pointer devices, with size-aware DPR pixel budgets and reduced map sampling.
- Removed per-frame computed-style and layout reads from regional markers, batched viewport measurements, and limited layer hints to active animation windows.
- Changed PWA updates to silent next-launch activation, made critical shell installation atomic, added a version-matched last-known-good shell and a built-in offline recovery page.
- Reworked startup recovery so its automatic retry does not unregister the Service Worker or delete caches; destructive recovery now requires an explicit user action.
- Added compact, standard and hidden managed homepage layouts, with compact spacing and type as the default.

## 1.4.3-fix1 — 2026-08-14

- Corrected finance semantics so homepage and detail summaries use the payment amount entered in Komari instead of depreciating it into a misleading remaining value.
- Renamed source-price tooltips to “backend payment” and added daily-average spending alongside payment total and monthly-average spending.
- Simplified the billing-period menu to direct monthly, quarterly and yearly choices, and rebuilt the compact trigger grid so its chevron stays centered while three-digit amounts remain readable.
- Made the first-visit cover, theme fallback texture, management handoff and the existing COBE globe inherit the active palette without recreating the WebGL instance.
- Added focused regression coverage for billing-menu readability, chevron geometry, intro palette inheritance, in-place globe recoloring and managed appearance defaults.
- Added a unified appearance panel with visitor-persisted brightness, four observatory palettes, native/halo cursor selection and restoration to managed site defaults.
- Added synchronized monthly, quarterly and yearly billing display with compact unambiguous currency symbols, precise tooltips and a portal-based keyboard menu.
- Fixed the Ping dialog transform so every animation frame remains centered, and rebuilt the mobile Ping workspace around readable horizontal probe cards and tighter chart spacing.
- Kept semantic health colors, legacy node normalization, controlled Ping fallback and Service Worker data-cache exclusions unchanged.

## 1.4.3 — 2026-08-13

- Replaced the full-page color interpolation with a single 680 ms circular View Transition reveal from the top-right theme control.
- Added a lightweight clip-path fallback, last-request queueing, reduced-motion settlement and early theme boot synchronization without rebuilding page state.
- Tightened the mobile visitor scan and compact-bar typography so the final shrink remains aligned without clipped or overflowing labels at 320–390 px.
- Centered the compact visitor location, masked address and detail action on one shared horizontal axis.
- Added focused desktop and mobile regression coverage for reveal geometry, both theme directions, rapid input and fallback cleanup.

## 1.4.3-pre.0 — 2026-08-13

- Refined the top-right light/dark circular wipe with a longer compositor-driven expansion, a smoother two-stage easing curve and a coverage-aligned theme commit.
- Preserved immediate reduced-motion settlement, single completion, hidden-render fallback and managed color-mode priority.
- Rechecked the Komari 1.4.3 settings contract, extended telemetry linkage and primary interface/transition paths before the release candidate stage.

## 1.4.3-beta.3 — 2026-08-13

- Aligned the primary runtime and fixture target with Komari 1.4.3 while preserving the legacy node normalization and controlled Ping fallbacks.
- Added backend-managed switches for the extended telemetry workspace and each connection, process, GPU utilization, GPU memory and GPU temperature view.
- Added capability-gated GPU memory and temperature charts using the official public metric definitions and query interface without introducing admin RPC access.
- Re-audited the intro handoff, visitor morph, theme transition, chart lifecycle and responsive interaction paths.

## 1.4.3-beta.2 — 2026-08-13

- Fixed a desktop/PWA startup deadlock where an invalid or stale entry asset could leave the pre-mount loading screen visible forever.
- Added one bounded, theme-only cache recovery attempt before presenting an actionable retry state; theme settings and user data are never cleared.
- Restricted Service Worker reads to the current version cache, removed superseded theme caches on activation, and rejected HTML fallback responses for JavaScript or CSS assets.

## 1.4.3-beta.1 — 2026-08-13

- Restored the visible single-instance globe flight by committing its source geometry across a real paint boundary without a forced synchronous layout.
- Isolated optional GPU telemetry states so unavailable, empty, stale or failed requests never block the connection and process charts.
- Improved first-render concurrency, animation lifecycle cleanup and intentional node-reorder transitions.
- Bundled the exact Iconify glyph set locally and expanded deterministic Windows PWA icon coverage.
- Added capability-gated metric definitions and lazy GPU telemetry without changing managed settings or legacy compatibility fallbacks.
- Consolidated optional connection, process and GPU charts into one viewport-lazy extended telemetry workspace.

## 1.4.2-fix1 — 2026-08-10

- Formalized the `1.4.2-opt.a` and `1.4.2-opt.b` optimization work as the stable `1.4.2-fix1` release.
- Fixed visitor-scan completion so the expanded card continuously transitions into the final clickable bar without an intermediate width snap.
- Moved rounded uptime into a fixed-width header status slot, balanced the remaining lifecycle metrics into three equal cells, and replaced false loading cards with one delayed sync status.
- Renamed the public theme to **Komari Observatory** while retaining the unique market short name `LeoNetLab` for update compatibility.
- Refreshed the public four-node preview, shortened the README, and removed obsolete one-off audit scripts.

## 1.4.2-opt.b — 2026-08-10

- Reworked the visitor scan finish into one continuous card-to-compact-bar geometry transition, removing the intermediate full-width strip and final snap.
- Moved rounded uptime into a fixed-width header status badge and redistributed upload, download, and monthly cost into three equal lifecycle cells to prevent truncation.
- Replaced the immediate three-card loading skeleton with one delayed semantic sync indicator so fast node responses no longer flash false empty cards.

## 1.4.2-opt.a — 2026-08-10

- Optimized motion lifecycle handling, reduced-motion responsiveness, browser and device detection, and animation cleanup without changing managed settings or Komari data contracts.
- Froze the production browser baseline across Chromium, Firefox, and WebKit and added reproducible Playwright coverage for the primary responsive interaction paths.
- Tightened TypeScript boundaries, removed confirmed dead transport code, separated lint checking from automatic fixes, and preserved the legacy node normalization and controlled Ping fallback layers.
- Refined observatory surfaces, focus treatment, safe-area behavior, and cross-device interaction details while retaining the established Soft Network Observatory identity.
- This version is a local candidate only. It is not committed, pushed, released, or installed on a live Komari instance.

## 1.4.2 — 2026-08-08

- Rebuilt the interface around softer rounded surfaces, compact visual telemetry, animated resource gauges, a refined dark-mode hierarchy, and consistent interaction motion.
- Aligned modern Ping metrics and compatibility behavior with Komari 1.4.2 while preserving legacy array and UUID-keyed node responses.
- Improved globe dragging, regional telemetry, search reordering, monthly finance presentation, first-visit handoff, PWA installation, offline fallback, and user-confirmed cache updates.
- Fixed the visitor scan completion path so it uses one serial state machine, never replays row-exit motion, and settles into the compact bar without a trailing size animation.
- Added regression coverage for visitor playback, mobile/desktop layout, theme settings, data interfaces, PWA startup, compatibility boundaries, and package privacy.

> 自 1.3.0 起，主题版本号跟随 Komari 官方版本号一并升级。1.3.0 之前的历史版本（1.0.x – 1.2.9）及其 Release 已随仓库清理移除，本日志从 1.3.0 重新开始记录。

## 1.4.2pre3（SemVer: 1.4.2-pre.3）— 2026-08-08

- 修复访客扫描收束到紧凑态后再次展开时内容层被错误隐藏、紧凑层继续覆盖详情的问题，并增加完整字段与已解析网络信息回归。
- 为搜索抽屉、内层容器、圆角输入框建立统一宽度和溢出边界，移除嵌套输入框的第二层描边，并覆盖 390px 与 1440px 几何回归。
- 重新压低暗色详情页、资源图表和 Ping 工作区的绿色亮度，明确基础、内层与抬升表面层级，保持边界与进度信息可读。
- 首屏公开设置超过有限等待时立即挂载安全默认外壳，HTML 同步提供明暗自适应启动占位，避免慢接口或首次 PWA 安装期间出现纯黑空页。
- Service Worker 更新改为用户确认后接管，不再激活即删除旧版本分包缓存；导航和静态资源加入超时与离线降级，手动清理后自动重建离线核心缓存。
- 本版本只生成本地预览包，不提交、不推送、不创建 Release，也不上传至 Komari。

## 1.4.2pre2（SemVer: 1.4.2-pre.2）— 2026-08-08

- 修复访客扫描解析状态、第三方网络信息与收束阶段的空白卡片；网络查询恢复为默认启用，访客动画继续独立于首访动画。
- 首访启动状态与唯一地球槽位重新同步，消除慢接口下封面迟到、进度已过半和主页槽位提前接管 canvas 的竞态。
- 节点卡统一使用“月付”短标签，列表视图改为圆角分层行、整合节点/系统/标签信息，并补充月付、到期与 Ping 质量信息。
- 搜索框限制桌面宽度并采用独立圆角抽屉，修复展开后横贯整页的双线观感；保留移动端全宽布局和 UUID 驱动的连续重排。
- 按测试要求回退 `1.4.2pre` 新增的 RPC 白名单、节点投影与 URL 拦截行为，仅保留常规代码、依赖、构建产物与敏感信息审计。
- 本版本只生成本地预览包，不提交、不推送、不创建 Release，也不上传至 Komari。

## 1.4.2pre（SemVer: 1.4.2-pre.0）— 2026-08-08

- Ping、地区遥测、搜索、缓存状态、访客卡和中断提示统一为 16/12/10px 圆角层级，并增强暗色模式的表面、文字、边界和质量轨道对比度。
- 搜索改为稳定的第二行抽屉并保留 UUID 驱动的 FLIP 重排；访客扫描使用同锚点交叉收束，且不再依赖首访动画开关。
- 节点卡费用精简为可配置币种的月付金额，30 种币种按需共享汇率；免费、未填写、异常周期和汇率失败均有明确降级。
- 首屏设置与健康检查并行，地球和骨架不再等待节点接口；PWA 更新改为空闲节流检查与用户确认，不缓存导航、RPC、API、访客、汇率或用户数据。
- Komari 1.4.2 优先读取脱敏公开节点接口；旧版回退数据进入 Store 前再次投影，RPC 仅允许已知访客只读方法，公开 URL 拒绝危险协议，访客地理外查默认关闭。
- 本版本只生成本地预览包，不提交、不推送、不创建 Release，也不上传至 Komari。

## 1.4.2b（SemVer: 1.4.2-beta.0）— 2026-08-08

- 光标改为内点快速跟随、外环缓动追随的双速结构，并在位置收敛后停止动画帧。
- 修复国旗图片原生拖拽打断地球指针捕获的问题，补齐取消、失焦和切页清理。
- 网络与生命周期整合为响应式信息轨道，资源环形仪表加入真实数值更新过渡。
- 修正详情卡片标题分隔线重叠，柔化详情折线图，并让访客扫描独立于可选的首访动画、每标签页至多自动播放一次。

## 1.4.2a（SemVer: 1.4.2-alpha.0）— 2026-08-08

- 将整体视觉重构为“柔和网络观测站”：统一圆角曲面、低对比度 1px 边框和中性灰阶，绿色仅承担在线、质量、进度与交互语义。
- 节点卡片改用四项 CSS 环形仪表与清晰的资源、网络生命周期、网络质量层级；紧凑型成为默认，长名称、缺失值、异常百分比和费用状态均保持稳定降级。
- 建立中英文可读的本地系统字体栈和等宽实时数字；新增仅用于精细指针设备的 Observatory 光标，并在输入、触摸、简化动效和文本选择时恢复系统光标。
- 重写地球拖动指针状态机，覆盖国旗、在线数字和详情边缘起拖、阈值判断、指针捕获丢失、窗口失焦及页面隐藏，避免地球偶发锁死和拖后误点。
- 对齐 Komari 1.4.2 的 `interval_seconds`、空采样、指标标签、真实丢包与 `loss_approximate`，继续保留旧节点响应兼容层和受控 Ping 回退。
- PWA 保留稳定静态清单，增加 maskable/Apple 图标、安全区域、安装引导、导航预加载及构建哈希静态预缓存；RPC、API、WebSocket、访客和用户数据仍不进入缓存。
- 本版本仅生成本地测试包，不提交、不推送、不创建 Release，也不上传至 Komari。

## 1.3.1-R — 2026-07-29

- 首访地球从封面开始即驻留于持久交接层，取消交接前的空等和二次搬运；涟漪、位移与缩放同帧启动，落位确认绘制后才释放飞行层。
- 地球国旗结合 COBE 原生正背面可见性信号：背面标记不可见、不可点击，已展开地区转入背面时自动收起；地区详情精简为 CPU、内存和实时吞吐并放大读数。
- 节点卡片补强下半部网络/生命周期与质量仪表层级，费用字段区分“未填写”“免费”和付费状态；访客来源独占首行，其余字段按响应式网格排列。
- 手机节点搜索改为可补间的第二行抽屉，避免打开/关闭时从 flex 瞬切 grid；卡片悬停、触摸反馈和弹窗内容统一使用主题动效变量。
- Ping 仅在 1–2 个采样周期的短缺口使用展示副本线性桥接，长断线仍断开、竖向丢包线保留；原始统计、Tooltip、平滑、节点质量色块不使用插值值。
- 对齐 Komari 1.3.1，并保留 1.2.5-fix1/fix2、1.2.6、1.2.7 回归边界；PWA 缓存升级至 `1.3.1-R`，首访沿用预览阶段已更新的动画会话键，避免重复播放。
- 更新公开预览封面与 README 双语介绍，补充主题市场要求的仓库、原始预览图和最新 Release 安装包说明。

## 1.3.1c（SemVer: 1.3.1-c.1）— 2026-07-29

- 修复地球国旗与在线数量重叠；桌面端保持悬停交互，触屏端改为单击展开地区遥测，再次单击收起。
- 首访动画移除卫星，改为主题色呼吸光环与涟漪释放；同一 WebGL 地球随后精确平移、缩放到主页，完成后再分层浮出界面内容。
- 明暗模式统一采用从右上角展开的全屏圆形遮罩，在完全覆盖后提交主题状态；移除移动端快照分支，降低地球和动态背景并存时的切换卡顿。
- 节点卡片强化资源、网络生命周期与网络质量分区，并将实时节点状态中的 Ping 延迟/丢包同步到读数和最后一个质量色块。
- 修复手机节点搜索遮挡分组按钮的问题；访客详情常驻显示时段问候；PWA 缓存键升级至 `1.3.1-c.1`。

## 1.3.1b（SemVer: 1.3.1-b.1）— 2026-07-29

- 修复地球地区详情被同级国旗与在线数量覆盖的问题；激活地区会提升整个定位层，标记平滑收束后再展开不透明遥测卡片，并放大卡片字号。
- PING 每 15 秒刷新改为无阻塞实时同步：保留现有折线与探针选择，不再周期性显示整页转圈；网络短暂失败时保留旧数据并显示重试状态。
- 明暗切换移植个人站已验证的双路径方案：桌面端使用仅变换与透明度的合成层光晕，移动端使用浏览器 View Transition 圆形揭示；切换期间暂停地球与 DataOcean 绘制，避免掉帧与国旗错位。
- 首访地球新增可关闭的卫星发射、信号扫描与回收动画，完成后仍由同一个 COBE 实例精确平移至主页。
- 访客扫描卡片改为不透明表面，增加本地时段问候与 ASN 展示；节点卡片借鉴清晰的信息层级，新增舒适/紧凑字号后台选项。
- 新增“首访卫星扫描”“地区遥测详情”“节点卡片字号”后台设置，所有开关均有明确前端消费者与回退默认值。
- PWA 缓存键升级至 `1.3.1-b.1`，继续支持页头一键检查更新和仅清理本主题缓存。

## 1.3.1 — 2026-07-29

- 对齐 Komari 1.3.1：PING 指标读取适配“最近 10 分钟精确样本 + 分钟汇总”语义，并读取公开 PING 任务新增的 `weight` 排序字段；旧版仍按受控白名单回退 `common:getRecords`。
- 首访动画新增后台开关。关闭或本会话已播放时不再弹出封面，改为地球、总览与节点卡片分层浮出；封面阶段只保留稳定旋转的地球，国旗在落位后依次出现。
- 基于 COBE 原生标记能力重绘地区标记：悬停、点击或键盘聚焦国旗可查看该地区在线节点、CPU、内存、累计流量与实时吞吐聚合信息。
- 修复 PING 平滑跨越丢包间隙的问题；缺测点现在会真正断开折线、重置 EWMA，并与丢包标记保持同一时间轴。窗口前台刷新缩短为 15 秒，实际新鲜度仍受探针任务周期约束。
- PING 信息提示改为视口级浮层，避免大屏被相邻板块裁切；搜索框开合、PING 内容入场与明暗切换改用更稳定的合成层过渡。
- 节点卡片字体小幅放大并同步调整卡片宽度与 PING 色块高度；移动端 DataOcean 恢复动态，以 24 fps、1x DPR、低密度网格运行。
- PWA 缓存升级至 1.3.1，并在页头新增“刷新主题缓存”操作，只清理 LeoNetLab 主题缓存后重新检查 Service Worker。

## 1.3.0 — 2026-07-25

首个跟随 Komari 版本号发布的版本，当前能力基线：

- 单 cobe 实例首访交接：全程只有一个地球引擎，经 Vue Teleport 从 intro 封面飞入仪表盘槽位，canvas、WebGL 上下文、旋转相位与拖拽状态全程连续，无瞬跳。
- 明暗双主题（北京时间自动模式）、PWA 离线回退、保守的 Service Worker 缓存策略。
- 后台 33 项托管设置全部生效：品牌、文案、刷新间隔、传输方式、默认视图、默认明暗、地球模式、访客信息卡等。
- 移动端性能基线：背景固定不随地址栏抖动、移动端静态背景帧、地球 DPR/帧率上限、轮询后台暂停、图表动画移动端关闭。
- 兼容 Komari `1.2.5-fix1` 至 `1.3.x`；Ping 指标 RPC 不可用时自动回退 `common:getRecords`。
- 仓库卫生：源码树与 git 历史零敏感信息，GitHub secret scanning 与 push protection 开启。
