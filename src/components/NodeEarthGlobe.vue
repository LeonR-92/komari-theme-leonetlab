<script lang="ts">
// v1.2.8 起全程只有一个 cobe 实例：本组件的 DOM（含 canvas 与 WebGL 上下文）
// 由 App.vue 的 Teleport 在 intro 槽位、飞行壳与 dashboard 槽位之间迁移，
// 交接无需再共享朝向。回归探针位于 @/utils/globeIntroShared（模块级）。
</script>

<script setup lang="ts">
import type { COBEOptions, Globe, Marker } from 'cobe'
import type { ComponentPublicInstance } from 'vue'
import type { ColorPalette, EditorialAccent, UiStyle } from '@/stores/app'
import type { NodeData } from '@/stores/nodes'
import {
  useDocumentVisibility,
  useElementSize,
  useElementVisibility,
  useMediaQuery,
  useRafFn,
} from '@vueuse/core'
import createGlobe from 'cobe'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useAnnouncer } from '@/composables/useAnnouncer'
import { EDITORIAL_ACCENT_COLORS, EDITORIAL_THEME_COLORS, PALETTE_ACCENT_COLORS, PALETTE_THEME_COLORS, useAppStore } from '@/stores/app'
import { useNodesStore } from '@/stores/nodes'
import { getCoordByCode, getCountryCodeFromRegion } from '@/utils/geoHelper'
import { getGlobeProbe } from '@/utils/globeIntroShared'
import { formatBytesPerSecondWithConfig } from '@/utils/helper'
import { isMobileLike } from '@/utils/mobilePerf'
import { getRegionDisplayName, getRegionFlagUrl } from '@/utils/regionHelper'

const props = defineProps<{
  nodes?: NodeData[]
  variant?: 'dashboard' | 'intro'
  interactive?: boolean
  showMarkers?: boolean
  showStatus?: boolean
  motion?: 'auto' | 'static'
  introReleasing?: boolean
  handoffActive?: boolean
  dashboardPulseId?: number
  dashboardPulseOrigin?: 'landing' | 'route'
  suppressMarkerIntro?: boolean
}>()

// 无头浏览器回归探针：仅当页面预置 window.__lnlGlobeProbe 时记录朝向与
// 交接快照，生产环境不存在该全局变量，保持零开销。
const globeProbe = getGlobeProbe()

const appStore = useAppStore()
const { announce } = useAnnouncer()
const nodesStore = useNodesStore()

const displayNodes = computed(() => props.nodes ?? nodesStore.earthNodes)
const liveNodes = computed(() => props.nodes ?? nodesStore.nodes)

const containerRef = ref<HTMLDivElement>()
const canvasRef = ref<HTMLCanvasElement>()
const dragging = ref(false)
const themeTransitioning = ref(false)
const rafAnimating = ref(false)
const markerIntroSettled = ref(false)
let markerIntroSettleTimer: ReturnType<typeof window.setTimeout> | null = null
const { width: containerWidth, height: containerHeight } = useElementSize(containerRef)

const documentVisibility = useDocumentVisibility()
const elementVisible = useElementVisibility(containerRef)
// 单一实例全程渲染：可见性只受文档与元素自身可见性门控（后台/屏外暂停）。
const shouldRender = computed(() => documentVisibility.value === 'visible'
  && (props.handoffActive || elementVisible.value)
  && !themeTransitioning.value)
// Emerald exposes five layout modes. Only `earth` rotates automatically;
// `earth-stop` remains draggable but holds its orientation after release.
// 系统开启"减少动态效果"时地球仪不自动旋转，但保留用户拖拽。
const systemReducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')
const prefersReducedMotion = computed(() => systemReducedMotion.value || appStore.disablePageAnimation)
const hasFineHoverPointer = useMediaQuery('(hover: hover) and (pointer: fine)')
const lowPowerProfile = computed(() => isMobileLike || !hasFineHoverPointer.value)
const globeFpsLimit = computed(() => lowPowerProfile.value ? 30 : 45)
const shouldAutoRotate = computed(() => !prefersReducedMotion.value
  && (props.motion === 'auto'
    || (props.motion === undefined && appStore.earthViewMode === 'earth')))
const interactive = computed(() => props.interactive ?? props.variant !== 'intro')
const showMarkers = computed(() => props.showMarkers ?? props.variant !== 'intro')
const showStatus = computed(() => props.showStatus ?? props.variant !== 'intro')

let globe: Globe | null = null
let activeGlobeDpr = 1
let appliedGlobeWidth = 0
let appliedGlobeHeight = 0
let pendingGlobeDpr: number | null = null
let dprReconfigureTimer: ReturnType<typeof window.setTimeout> | null = null
const INITIAL_THETA = 0.22
const MIN_THETA = -0.65
const MAX_THETA = 0.65
const CHINA_COORD = getCoordByCode('CN') ?? [35.8617, 104.1954]
const DEFAULT_PHI = normalizePhi(-Math.PI / 2 - CHINA_COORD[1] * Math.PI / 180)
const GLOBE_RADIUS = 0.8
const GLOBE_SCALE = 1
const MARKER_ELEVATION = 0
const AUTO_ROTATION_RADIANS_PER_MS = 0.00015
type RgbTuple = [number, number, number]
let phi = DEFAULT_PHI
let targetPhi = phi
let theta = INITIAL_THETA
let targetTheta = INITIAL_THETA
let velocityPhi = 0
let velocityTheta = 0
let lastPointerMoveAt = 0
let isPointerDown = false
let activePointerId: number | null = null
let activePointerType = 'mouse'
let pointerStartX = 0
let pointerStartY = 0
let lastPointerX = 0
let lastPointerY = 0
let pointerDragged = false
let suppressRegionClickUntil = 0
let staticRedrawUntil = 0
let interactionRotationScale = 1
let targetInteractionRotationScale = 1
const POINTER_DRAG_THRESHOLD = 6
const MAX_INERTIA_VELOCITY = 0.0085
const INERTIA_VELOCITY_EPSILON = 2e-5
const ORIENTATION_DAMPING_TAU_MS = 48
const INERTIA_DECAY_TAU_MS = 210

function toggleRegionFilter(code: string, displayName?: string): void {
  const nextCode = appStore.nodeRegionFilter === code ? '' : code
  appStore.nodeRegionFilter = nextCode
  resetRegionInteraction()
  announce(nextCode ? `已筛选 ${displayName || code} 地区节点` : '已清除地区筛选')
  if (nextCode) {
    const section = document.querySelector('.ed-nodes-section, .node-info')
    section?.scrollIntoView({ behavior: prefersReducedMotion.value ? 'auto' : 'smooth', block: 'start' })
  }
}

function normalizePhi(value: number): number {
  const circle = Math.PI * 2
  let next = value % circle
  if (next <= -Math.PI)
    next += circle
  if (next > Math.PI)
    next -= circle
  return next
}

function clampTheta(value: number): number {
  return Math.min(Math.max(value, MIN_THETA), MAX_THETA)
}

function keepPhiPrecision() {
  const circle = Math.PI * 2
  if (Math.abs(targetPhi) < circle)
    return
  const offset = Math.trunc(targetPhi / circle) * circle
  targetPhi -= offset
  phi -= offset
}

function resetStoppedView() {
  phi = DEFAULT_PHI
  targetPhi = DEFAULT_PHI
  theta = INITIAL_THETA
  targetTheta = INITIAL_THETA
  velocityPhi = 0
  velocityTheta = 0
}

function triggerStaticRedrawWindow(duration = 1500) {
  if (typeof performance === 'undefined') {
    staticRedrawUntil = Date.now() + duration
    return
  }
  staticRedrawUntil = performance.now() + duration
}

function shouldKeepStaticRedraw(): boolean {
  const now = typeof performance === 'undefined' ? Date.now() : performance.now()
  return now < staticRedrawUntil
}

const DESKTOP_PIXEL_BUDGET = 820_000
const MOBILE_PIXEL_BUDGET = 480_000

// COBE 的填充成本取决于画布物理像素而非 CSS 尺寸。按实际地球尺寸
// 分配像素预算，并向下量化为 0.25 档，兼顾 Retina 清晰度与功耗上限。
function getAdaptiveDpr(width: number, height: number): number {
  if (typeof window === 'undefined')
    return 1
  const mobile = lowPowerProfile.value
  const hardCap = 2
  const pixelBudget = mobile ? MOBILE_PIXEL_BUDGET : DESKTOP_PIXEL_BUDGET
  const area = Math.max(1, width * height)
  const raw = Math.max(1, Math.min(window.devicePixelRatio || 1, hardCap, Math.sqrt(pixelBudget / area)))
  return Math.max(1, Math.floor(raw * 4) / 4)
}

interface RegionCluster {
  code: string
  coord: [number, number]
  displayName: string
  servers: number
  onlineServers: number
  cpuAverage: number
  memoryPercent: number
  throughput: number
}

function clusterKey(c: RegionCluster) {
  return `${c.code}:${c.servers}:${c.onlineServers}`
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value))
    return 0
  return Math.min(100, Math.max(0, value))
}

// 节点按地区聚合。位置来自低频地球快照，负载和流量始终使用实时节点状态。
const regionClusters = computed<RegionCluster[]>(() => {
  const locationMap = new Map(displayNodes.value.map(node => [node.uuid, node]))
  const map = new Map<string, RegionCluster & {
    cpuTotal: number
    memoryUsed: number
    memoryTotal: number
  }>()
  for (const node of liveNodes.value) {
    const locationNode = locationMap.get(node.uuid) ?? node
    const code = getCountryCodeFromRegion(locationNode.region)
    if (!code)
      continue
    const coord = getCoordByCode(code)
    if (!coord)
      continue

    let entry = map.get(code)
    if (!entry) {
      entry = {
        code,
        coord,
        displayName: getRegionDisplayName(locationNode.region),
        servers: 0,
        onlineServers: 0,
        cpuAverage: 0,
        cpuTotal: 0,
        memoryPercent: 0,
        memoryUsed: 0,
        memoryTotal: 0,
        throughput: 0,
      }
      map.set(code, entry)
    }
    entry.servers += 1
    if (node.online) {
      entry.onlineServers += 1
      entry.cpuTotal += node.cpu
      entry.memoryUsed += node.ram
      entry.memoryTotal += node.mem_total
      entry.throughput += node.net_in + node.net_out
    }
  }

  return Array.from(map.values()).map((entry) => {
    entry.cpuAverage = entry.onlineServers > 0
      ? clampPercent(entry.cpuTotal / entry.onlineServers)
      : 0
    entry.memoryPercent = entry.memoryTotal > 0
      ? clampPercent(entry.memoryUsed / entry.memoryTotal * 100)
      : 0
    return entry
  }).sort((a, b) => b.servers - a.servers)
})

const clusterOverlayEls = new Map<string, HTMLElement>()
const clusterOverlayRefBinders = new Map<string, (el: Element | ComponentPublicInstance | null) => void>()
const activeRegionCode = ref<string | null>(null)
const pinnedRegionCode = ref<string | null>(null)
const hoveredRegionCode = ref<string | null>(null)
let regionOpenTimer: ReturnType<typeof window.setTimeout> | null = null
let regionCloseTimer: ReturnType<typeof window.setTimeout> | null = null
const REGION_HOVER_OPEN_MS = 120
const REGION_HOVER_CLOSE_MS = 220
interface OverlayLayoutMetrics {
  containerLeft: number
  containerTop: number
  viewportWidth: number
  viewportHeight: number
  readoutHeight: number
}

interface OverlayProjectionContext {
  width: number
  height: number
  aspect: number
  cosTheta: number
  sinTheta: number
  cosPhi: number
  sinPhi: number
}

let overlayLayout: OverlayLayoutMetrics = {
  containerLeft: 0,
  containerTop: 0,
  viewportWidth: typeof window === 'undefined' ? 320 : window.innerWidth,
  viewportHeight: typeof window === 'undefined' ? 480 : window.innerHeight,
  readoutHeight: 188,
}
let overlayMeasureFrame = 0
let initialRedrawFrame = 0
const overlayPositionCache = new WeakMap<HTMLElement, { x: number, y: number }>()

function coordToGlobePoint([lat, lon]: [number, number]): [number, number, number] {
  const latRad = lat * Math.PI / 180
  const lonRad = lon * Math.PI / 180 - Math.PI
  const cosLat = Math.cos(latRad)
  return [
    -cosLat * Math.cos(lonRad),
    Math.sin(latRad),
    cosLat * Math.sin(lonRad),
  ]
}

function getRenderSize() {
  const width = containerWidth.value || canvasRef.value?.clientWidth || 320
  const height = containerHeight.value || canvasRef.value?.clientHeight || width
  return { width, height }
}

// iOS Safari 对 cobe 内部 marker anchor 的 DOM/style 行为不稳定，
// overlay 改为组件内自行投影定位，避免回落到容器左上角。
function setDatasetValue(el: HTMLElement, key: string, value: string) {
  if (el.dataset[key] !== value)
    el.dataset[key] = value
}

function setStyleValue(el: HTMLElement, property: string, value: string) {
  if (el.style.getPropertyValue(property) !== value)
    el.style.setProperty(property, value)
}

function createOverlayProjectionContext(): OverlayProjectionContext {
  const { width, height } = getRenderSize()
  return {
    width,
    height,
    aspect: height > 0 ? width / height : 1,
    cosTheta: Math.cos(theta),
    sinTheta: Math.sin(theta),
    cosPhi: Math.cos(phi),
    sinPhi: Math.sin(phi),
  }
}

function syncClusterOverlayPosition(
  cluster: RegionCluster,
  el: HTMLElement,
  projection: OverlayProjectionContext,
) {
  const { width, height, aspect, cosTheta, sinTheta, cosPhi, sinPhi } = projection
  if (width <= 0 || height <= 0) {
    el.dataset.front = 'false'
    el.style.pointerEvents = 'none'
    el.tabIndex = -1
    return
  }

  const markerRadius = GLOBE_RADIUS + MARKER_ELEVATION
  const [baseX, baseY, baseZ] = coordToGlobePoint(cluster.coord)
  const x = baseX * markerRadius
  const y = baseY * markerRadius
  const z = baseZ * markerRadius
  const screenX = cosPhi * x + sinPhi * z
  const screenY = sinPhi * sinTheta * x + cosTheta * y - cosPhi * sinTheta * z
  const cameraDepth = -sinPhi * cosTheta * x + sinTheta * y + cosPhi * cosTheta * z
  const isFrontFacing = cameraDepth > 0.04
  const markerVisibility = isFrontFacing ? 1 : 0
  const xPx = ((screenX / aspect) * GLOBE_SCALE + 1) * width / 2
  const yPx = ((-screenY) * GLOBE_SCALE + 1) * height / 2
  const previousSide = el.dataset.side
  // Keep a generous hysteresis band so a marker near the centre does not make
  // the readout flip sides every few frames while the globe is slowing down.
  const openToLeft = previousSide === 'left'
    ? xPx > width * 0.54
    : xPx > width * 0.64
  const side = openToLeft ? 'left' : 'right'

  const previousPosition = overlayPositionCache.get(el)
  const snapDpr = typeof window !== 'undefined' ? (window.devicePixelRatio || 1) : 1
  const snappedX = Math.round(xPx * snapDpr) / snapDpr
  const snappedY = Math.round(yPx * snapDpr) / snapDpr
  if (!previousPosition || Math.abs(previousPosition.x - snappedX) >= 0.25 || Math.abs(previousPosition.y - snappedY) >= 0.25) {
    el.style.transform = `translate3d(${snappedX}px, ${snappedY}px, 0)`
    overlayPositionCache.set(el, { x: snappedX, y: snappedY })
  }
  setStyleValue(el, '--lnl-cobe-visible', String(markerVisibility))
  setDatasetValue(el, 'visibilitySource', 'projection')
  setDatasetValue(el, 'front', isFrontFacing ? 'true' : 'false')
  const interactiveNow = interactive.value && isFrontFacing
  const pointerEvents = interactiveNow ? 'auto' : 'none'
  if (el.style.pointerEvents !== pointerEvents)
    el.style.pointerEvents = pointerEvents
  const tabIndex = interactiveNow ? 0 : -1
  if (el.tabIndex !== tabIndex)
    el.tabIndex = tabIndex
  const ariaHidden = isFrontFacing ? 'false' : 'true'
  if (el.getAttribute('aria-hidden') !== ariaHidden)
    el.setAttribute('aria-hidden', ariaHidden)
  setDatasetValue(el, 'side', side)

  if (activeRegionCode.value === cluster.code) {
    const readoutWidth = Math.min(260, Math.max(220, overlayLayout.viewportWidth - 42))
    const baseLeft = overlayLayout.containerLeft + xPx + (side === 'left' ? -25 - readoutWidth : 25)
    const clampedLeft = Math.min(
      Math.max(12, baseLeft),
      Math.max(12, overlayLayout.viewportWidth - readoutWidth - 12),
    )
    const baseTop = overlayLayout.containerTop + yPx - 44
    const clampedTop = Math.min(
      Math.max(12, baseTop),
      Math.max(12, overlayLayout.viewportHeight - overlayLayout.readoutHeight - 12),
    )
    setStyleValue(el, '--lnl-readout-shift-x', `${clampedLeft - baseLeft}px`)
    setStyleValue(el, '--lnl-readout-shift-y', `${clampedTop - baseTop}px`)
  }
  if (!isFrontFacing && activeRegionCode.value === cluster.code)
    resetRegionInteraction()
}

function syncClusterOverlayPositions() {
  const projection = createOverlayProjectionContext()
  for (const cluster of regionClusters.value) {
    const el = clusterOverlayEls.get(cluster.code)
    if (!el)
      continue
    syncClusterOverlayPosition(cluster, el, projection)
  }
}

function measureOverlayLayout() {
  overlayMeasureFrame = 0
  const container = containerRef.value
  if (!container)
    return
  const containerRect = container.getBoundingClientRect()
  const activeElement = activeRegionCode.value ? clusterOverlayEls.get(activeRegionCode.value) : undefined
  const readout = activeElement?.querySelector<HTMLElement>('.lnl-earth-readout')
  overlayLayout = {
    containerLeft: containerRect.left,
    containerTop: containerRect.top,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    readoutHeight: readout?.getBoundingClientRect().height || 188,
  }
  syncClusterOverlayPositions()
}

function scheduleOverlayLayoutMeasurement() {
  if (overlayMeasureFrame)
    return
  overlayMeasureFrame = window.requestAnimationFrame(measureOverlayLayout)
}

function handleViewportResize() {
  scheduleOverlayLayoutMeasurement()
  const { width, height } = getRenderSize()
  updateGlobeSurfaceSize(width, height)
}

function handleViewportScroll() {
  if (activeRegionCode.value)
    scheduleOverlayLayoutMeasurement()
}

function setClusterOverlayEl(code: string, el: Element | ComponentPublicInstance | null) {
  if (el instanceof HTMLElement) {
    el.style.setProperty('--lnl-cobe-visible', '0')
    clusterOverlayEls.set(code, el)

    const cluster = regionClusters.value.find(item => item.code === code)
    if (cluster) {
      syncClusterOverlayPosition(cluster, el, createOverlayProjectionContext())
    }
    else {
      el.dataset.front = 'false'
    }
    scheduleOverlayLayoutMeasurement()
    return
  }

  clusterOverlayEls.delete(code)
}

function bindClusterOverlayRef(code: string): (el: Element | ComponentPublicInstance | null) => void {
  const existingBinder = clusterOverlayRefBinders.get(code)
  if (existingBinder)
    return existingBinder

  const binder = (el: Element | ComponentPublicInstance | null) => setClusterOverlayEl(code, el)
  clusterOverlayRefBinders.set(code, binder)
  return binder
}

const markers = computed<Marker[]>(() => {
  return regionClusters.value.map(cluster => ({
    location: cluster.coord,
    size: showMarkers.value ? 0.018 : 0,
  }))
})

function hexToRgbTuple(hex: string): RgbTuple {
  const normalized = hex.replace('#', '')
  const value = Number.parseInt(normalized, 16)
  return [
    ((value >> 16) & 255) / 255,
    ((value >> 8) & 255) / 255,
    (value & 255) / 255,
  ]
}

function mixRgb(base: RgbTuple, accent: RgbTuple, accentWeight: number): RgbTuple {
  const baseWeight = 1 - accentWeight
  return [
    base[0] * baseWeight + accent[0] * accentWeight,
    base[1] * baseWeight + accent[1] * accentWeight,
    base[2] * baseWeight + accent[2] * accentWeight,
  ]
}

function resolveGlobePalette(
  palette: ColorPalette,
  mode: 'light' | 'dark',
  uiStyle: UiStyle = 'observatory',
  editorialAccent: EditorialAccent = 'terracotta',
) {
  if (uiStyle === 'editorial') {
    const edAccent = hexToRgbTuple((EDITORIAL_ACCENT_COLORS[editorialAccent]?.[mode] ?? EDITORIAL_ACCENT_COLORS.terracotta[mode]).primary)
    const paperColor = hexToRgbTuple(EDITORIAL_THEME_COLORS[editorialAccent]?.[mode] ?? EDITORIAL_THEME_COLORS.terracotta[mode])
    if (mode === 'dark') {
      return {
        dark: 0.88,
        mapBrightness: 6.2,
        mapBaseBrightness: 0.085,
        baseColor: mixRgb([0.5, 0.48, 0.45], edAccent, 0.26),
        markerColor: edAccent,
        glowColor: mixRgb(paperColor, edAccent, 0.3),
      }
    }
    return {
      dark: 0,
      mapBrightness: 5.2,
      mapBaseBrightness: 0.04,
      baseColor: mixRgb(paperColor, edAccent, 0.08),
      markerColor: edAccent,
      glowColor: mixRgb(paperColor, edAccent, 0.22),
    }
  }

  const markerColor = hexToRgbTuple(PALETTE_ACCENT_COLORS[palette][mode].primary)
  const backgroundColor = hexToRgbTuple(PALETTE_THEME_COLORS[palette][mode])
  if (mode === 'dark') {
    return {
      dark: 1,
      mapBrightness: 4,
      mapBaseBrightness: 0.055,
      baseColor: mixRgb([0.32, 0.33, 0.4], markerColor, 0.18),
      markerColor,
      glowColor: mixRgb(backgroundColor, markerColor, 0.14),
    }
  }
  return {
    dark: 0,
    mapBrightness: 5,
    mapBaseBrightness: 0.07,
    baseColor: [1, 1, 1] as RgbTuple,
    markerColor,
    glowColor: mixRgb(backgroundColor, markerColor, 0.06),
  }
}

const themeColors = computed(() => {
  return resolveGlobePalette(
    appStore.colorPalette,
    appStore.isDark ? 'dark' : 'light',
    appStore.uiStyle,
    appStore.editorialAccent,
  )
})

function buildInitialOptions(): COBEOptions {
  const colors = themeColors.value
  const { width, height } = getRenderSize()
  const devicePixelRatio = getAdaptiveDpr(width, height)
  activeGlobeDpr = devicePixelRatio
  appliedGlobeWidth = Math.max(1, Math.round(width))
  appliedGlobeHeight = Math.max(1, Math.round(height))
  return {
    devicePixelRatio,
    width: appliedGlobeWidth,
    height: appliedGlobeHeight,
    phi,
    theta,
    dark: colors.dark,
    diffuse: 1.2,
    mapSamples: lowPowerProfile.value ? 5600 : 7600,
    mapBrightness: colors.mapBrightness,
    mapBaseBrightness: colors.mapBaseBrightness,
    baseColor: colors.baseColor,
    markerColor: colors.markerColor,
    glowColor: colors.glowColor,
    markers: markers.value,
    markerElevation: MARKER_ELEVATION,
  }
}

function updateGlobeFrame() {
  if (!globe)
    return
  if (globeProbe) {
    globeProbe[props.variant === 'intro' ? 'intro' : 'dashboard'] = {
      phi,
      initialPhi: DEFAULT_PHI,
      theta,
      t: performance.now(),
      autoRotate: shouldAutoRotate.value,
      shouldRender: shouldRender.value,
    }
  }
  // COBE redraws when update() is called. Supplying width/height here also
  // rewrites canvas.width/canvas.height, which resets the WebGL drawing buffer.
  // Per-frame animation therefore updates orientation only; the resize watcher
  // owns all physical surface changes.
  globe.update({ phi, theta })
  syncClusterOverlayPositions()
}

function unwrapCobeCanvas() {
  if (!canvasRef.value || !containerRef.value)
    return
  const cobeWrapper = canvasRef.value.parentElement
  if (cobeWrapper && cobeWrapper !== containerRef.value) {
    containerRef.value.appendChild(canvasRef.value)
    cobeWrapper.remove()
  }
}

function clearDprReconfigureTimer() {
  if (dprReconfigureTimer !== null)
    window.clearTimeout(dprReconfigureTimer)
  dprReconfigureTimer = null
}

function canReconfigureGlobeDpr(): boolean {
  return Boolean(
    globe
    && props.variant === 'dashboard'
    && !props.handoffActive
    && !isPointerDown
    && !themeTransitioning.value
    && shouldRender.value,
  )
}

function recreateGlobeForPendingDpr() {
  dprReconfigureTimer = null
  if (pendingGlobeDpr === null || !canReconfigureGlobeDpr() || !canvasRef.value)
    return

  pauseRaf()
  globe?.destroy()
  globe = null
  unwrapCobeCanvas()
  globe = createGlobe(canvasRef.value, buildInitialOptions())
  pendingGlobeDpr = null
  syncClusterOverlayPositions()
  syncRafState()
}

function scheduleGlobeDprReconfigure() {
  if (pendingGlobeDpr === null || dprReconfigureTimer !== null || !canReconfigureGlobeDpr())
    return
  dprReconfigureTimer = window.setTimeout(recreateGlobeForPendingDpr, 180)
}

function updateGlobeSurfaceSize(width: number, height: number) {
  if (!globe || width <= 0 || height <= 0)
    return

  const nextWidth = Math.max(1, Math.round(width))
  const nextHeight = Math.max(1, Math.round(height))
  const nextDpr = getAdaptiveDpr(nextWidth, nextHeight)
  if (nextWidth !== appliedGlobeWidth || nextHeight !== appliedGlobeHeight) {
    appliedGlobeWidth = nextWidth
    appliedGlobeHeight = nextHeight
    globe.update({ phi, theta, width: nextWidth, height: nextHeight })
  }

  pendingGlobeDpr = Math.abs(nextDpr - activeGlobeDpr) > 0.3 ? nextDpr : null
  if (pendingGlobeDpr === null)
    clearDprReconfigureTimer()
  else
    scheduleGlobeDprReconfigure()
}

// phi 收敛/静止时整帧跳过 globe.update，WebGL + overlay 位置更新双双归零
const ORIENTATION_IDLE_EPSILON = 1e-5
const INTERACTION_ROTATION_EPSILON = 0.002

function interactionRotationSettling(): boolean {
  return Math.abs(targetInteractionRotationScale - interactionRotationScale) > INTERACTION_ROTATION_EPSILON
}

function updateInteractionRotationScale(delta: number) {
  if (!interactionRotationSettling()) {
    interactionRotationScale = targetInteractionRotationScale
    return
  }
  const duration = targetInteractionRotationScale < interactionRotationScale ? 180 : 260
  const progress = 1 - Math.exp(-Math.min(delta, 34) * 5 / duration)
  interactionRotationScale += (targetInteractionRotationScale - interactionRotationScale) * progress
  if (!interactionRotationSettling())
    interactionRotationScale = targetInteractionRotationScale
}

function hasPendingOrientationMotion(): boolean {
  return Math.abs(targetPhi - phi) > ORIENTATION_IDLE_EPSILON
    || Math.abs(targetTheta - theta) > ORIENTATION_IDLE_EPSILON
    || Math.abs(velocityPhi) > INERTIA_VELOCITY_EPSILON
    || Math.abs(velocityTheta) > INERTIA_VELOCITY_EPSILON
}

const { pause: pauseRaf, resume: resumeRaf } = useRafFn(
  ({ delta }) => {
    try {
      if (globeProbe) {
        const key = props.variant === 'intro' ? 'introLoopFrames' : 'dashLoopFrames'
        ;(globeProbe as Record<string, unknown>)[key] = ((globeProbe as Record<string, number>)[key] ?? 0) + 1
      }
      if (!globe)
        return
      const dt = Math.min(delta, 34)
      const prevPhi = phi
      const prevTheta = theta
      updateInteractionRotationScale(dt)
      if (!isPointerDown) {
        if (!activeRegionCode.value && (Math.abs(velocityPhi) > INERTIA_VELOCITY_EPSILON || Math.abs(velocityTheta) > INERTIA_VELOCITY_EPSILON)) {
          const decay = Math.exp(-dt / INERTIA_DECAY_TAU_MS)
          targetPhi += velocityPhi * dt
          targetTheta = clampTheta(targetTheta + velocityTheta * dt)
          velocityPhi *= decay
          velocityTheta *= decay
          if (Math.abs(velocityPhi) <= INERTIA_VELOCITY_EPSILON)
            velocityPhi = 0
          if (Math.abs(velocityTheta) <= INERTIA_VELOCITY_EPSILON)
            velocityTheta = 0
          keepPhiPrecision()
        }
        if (shouldAutoRotate.value) {
          targetPhi += AUTO_ROTATION_RADIANS_PER_MS * Math.min(delta, 34) * interactionRotationScale
          keepPhiPrecision()
        }
      }
      const tau = activeRegionCode.value && !isPointerDown ? 20 : ORIENTATION_DAMPING_TAU_MS
      const alpha = prefersReducedMotion.value ? 1 : 1 - Math.exp(-dt / tau)
      phi += (targetPhi - phi) * alpha
      theta += (targetTheta - theta) * alpha
      if (Math.abs(targetPhi - phi) < ORIENTATION_IDLE_EPSILON)
        phi = targetPhi
      if (Math.abs(targetTheta - theta) < ORIENTATION_IDLE_EPSILON)
        theta = targetTheta

      if (
        Math.abs(phi - prevPhi) < ORIENTATION_IDLE_EPSILON
        && Math.abs(theta - prevTheta) < ORIENTATION_IDLE_EPSILON
      ) {
        if (!shouldAutoRotate.value && shouldKeepStaticRedraw())
          updateGlobeFrame()
        if (!isPointerDown && !shouldAnimateAutoRotation() && !hasPendingOrientationMotion())
          syncRafState()
        return
      }
      updateGlobeFrame()
    }
    catch (error) {
      if (globeProbe)
        (globeProbe as Record<string, unknown>).loopError = String((error as Error)?.stack || error)
      throw error
    }
  },
  { immediate: false, fpsLimit: globeFpsLimit },
)

function shouldAnimateAutoRotation(): boolean {
  return shouldAutoRotate.value
    && (interactionRotationScale > INTERACTION_ROTATION_EPSILON || interactionRotationSettling())
}

function syncRafState() {
  if (!globe)
    return

  const shouldAnimateRotation = shouldAnimateAutoRotation()
  const shouldSettleMotion = shouldRender.value && hasPendingOrientationMotion()
  if ((documentVisibility.value === 'visible' && isPointerDown) || (shouldRender.value && shouldAnimateRotation) || shouldSettleMotion) {
    rafAnimating.value = true
    resumeRaf()
    return
  }

  rafAnimating.value = false
  pauseRaf()
  if (globeProbe) {
    globeProbe.lastPause = {
      variant: props.variant ?? 'dashboard',
      t: performance.now(),
      shouldRender: shouldRender.value,
      autoRotate: shouldAutoRotate.value,
      documentVisibility: documentVisibility.value,
      elementVisible: elementVisible.value,
    }
  }
  if (shouldRender.value)
    updateGlobeFrame()
}

function startGlobe() {
  if (!canvasRef.value)
    return
  if (appStore.earthViewMode === 'earth-stop') {
    resetStoppedView()
    triggerStaticRedrawWindow()
  }
  globe = createGlobe(canvasRef.value, buildInitialOptions())
  syncClusterOverlayPositions()
  // 静止地球没有自转帧，首帧需要在实际尺寸稳定后主动重绘一次。
  window.cancelAnimationFrame(initialRedrawFrame)
  initialRedrawFrame = window.requestAnimationFrame(() => {
    initialRedrawFrame = 0
    updateGlobeFrame()
  })
  // documentVisibility 同步可读；useElementVisibility 需等 IntersectionObserver 首回调
  // 先按"前台"启动，若实际不可见，shouldRender 的 watch 会在下一帧 pause
  syncRafState()
}

// cobe 不会清理自己创建的 wrapper，这里手动收尾。
function stopGlobe() {
  window.cancelAnimationFrame(initialRedrawFrame)
  initialRedrawFrame = 0
  pauseRaf()
  clearDprReconfigureTimer()
  pendingGlobeDpr = null
  if (globeProbe) {
    (globeProbe as Record<string, unknown>)[props.variant === 'intro' ? 'introStoppedAt' : 'dashStoppedAt'] = {
      t: performance.now(),
      stack: new Error('stopGlobe').stack?.split('\n').slice(1, 5).join('|'),
    }
  }
  globe?.destroy()
  globe = null
  unwrapCobeCanvas()
}

function handleWebglContextLost(event: Event) {
  event.preventDefault()
  pauseRaf()
}

function handleWebglContextRestored() {
  if (!canvasRef.value)
    return
  stopGlobe()
  startGlobe()
}

onMounted(() => {
  canvasRef.value?.addEventListener('webglcontextlost', handleWebglContextLost)
  canvasRef.value?.addEventListener('webglcontextrestored', handleWebglContextRestored)
  window.addEventListener('leonetlab:theme-transition-start', handleThemeTransitionStart)
  window.addEventListener('leonetlab:theme-transition-end', handleThemeTransitionEnd)
  window.addEventListener('blur', handleInteractionInterrupted)
  document.addEventListener('pointerdown', handleDocumentPointerDown)
  document.addEventListener('keydown', handleDocumentKeydown)
  document.addEventListener('visibilitychange', handleDocumentVisibilityChange)
  window.addEventListener('resize', handleViewportResize, { passive: true })
  window.addEventListener('scroll', handleViewportScroll, { passive: true })
  window.visualViewport?.addEventListener('resize', handleViewportResize)
  startGlobe()
  scheduleOverlayLayoutMeasurement()
})

onBeforeUnmount(() => {
  canvasRef.value?.removeEventListener('webglcontextlost', handleWebglContextLost)
  canvasRef.value?.removeEventListener('webglcontextrestored', handleWebglContextRestored)
  window.removeEventListener('leonetlab:theme-transition-start', handleThemeTransitionStart)
  window.removeEventListener('leonetlab:theme-transition-end', handleThemeTransitionEnd)
  window.removeEventListener('blur', handleInteractionInterrupted)
  document.removeEventListener('pointerdown', handleDocumentPointerDown)
  document.removeEventListener('keydown', handleDocumentKeydown)
  document.removeEventListener('visibilitychange', handleDocumentVisibilityChange)
  window.removeEventListener('resize', handleViewportResize)
  window.removeEventListener('scroll', handleViewportScroll)
  window.visualViewport?.removeEventListener('resize', handleViewportResize)
  window.cancelAnimationFrame(overlayMeasureFrame)
  overlayMeasureFrame = 0
  if (markerIntroSettleTimer !== null) {
    window.clearTimeout(markerIntroSettleTimer)
    markerIntroSettleTimer = null
  }
  finishPointerInteraction()
  clearRegionTimers()
  stopGlobe()
})

function scheduleMarkerIntroSettle() {
  if (markerIntroSettleTimer !== null) {
    window.clearTimeout(markerIntroSettleTimer)
    markerIntroSettleTimer = null
  }
  if (props.variant === 'intro' || props.suppressMarkerIntro) {
    markerIntroSettled.value = false
    return
  }
  if (prefersReducedMotion.value) {
    markerIntroSettled.value = true
    return
  }
  markerIntroSettleTimer = window.setTimeout(() => {
    markerIntroSettleTimer = null
    markerIntroSettled.value = true
  }, 950)
}

watch(
  [() => props.variant, () => props.suppressMarkerIntro, () => showMarkers.value],
  scheduleMarkerIntroSettle,
  { immediate: true },
)

function syncForShellSnapshot() {
  if (!globe || !containerRef.value)
    return
  const rect = containerRef.value.getBoundingClientRect()
  const width = Math.max(1, Math.round(rect.width || containerWidth.value || 320))
  const height = Math.max(1, Math.round(rect.height || containerHeight.value || width))
  appliedGlobeWidth = width
  appliedGlobeHeight = height
  const colors = themeColors.value
  globe.update({
    phi,
    theta,
    width,
    height,
    dark: colors.dark,
    mapBrightness: colors.mapBrightness,
    mapBaseBrightness: colors.mapBaseBrightness,
    baseColor: colors.baseColor,
    markerColor: colors.markerColor,
    glowColor: colors.glowColor,
    markers: markers.value,
  })
  overlayLayout = {
    ...overlayLayout,
    containerLeft: rect.left,
    containerTop: rect.top,
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
  }
  syncClusterOverlayPositions()
  updateGlobeFrame()
}

defineExpose({
  syncForShellSnapshot,
})

function handleThemeTransitionStart() {
  themeTransitioning.value = true
  syncRafState()
}

function handleThemeTransitionEnd() {
  themeTransitioning.value = false
  const { width, height } = getRenderSize()
  updateGlobeSurfaceSize(width, height)
  scheduleOverlayLayoutMeasurement()
  triggerStaticRedrawWindow(900)
  updateGlobeFrame()
  syncRafState()
  scheduleGlobeDprReconfigure()
}

// Theme changes must update the existing WebGL instance in place. Recreating
// cobe briefly detaches its canvas wrapper and desynchronizes the DOM flags.
function updateGlobeAppearance() {
  if (!globe)
    return
  const colors = themeColors.value
  globe.update({
    dark: colors.dark,
    mapBrightness: colors.mapBrightness,
    mapBaseBrightness: colors.mapBaseBrightness,
    baseColor: colors.baseColor,
    markerColor: colors.markerColor,
    glowColor: colors.glowColor,
  })
  triggerStaticRedrawWindow(900)
  if (!themeTransitioning.value) {
    updateGlobeFrame()
    syncRafState()
  }
}

watch(
  () => [appStore.isDark, appStore.colorPalette, appStore.uiStyle, appStore.editorialAccent] as const,
  updateGlobeAppearance,
)

watch(
  [containerWidth, containerHeight, lowPowerProfile],
  ([width, height]) => {
    if (themeTransitioning.value)
      return
    updateGlobeSurfaceSize(width, height)
    scheduleOverlayLayoutMeasurement()
  },
)

watch([() => props.variant, () => props.handoffActive], () => {
  if (!globe)
    return
  const { width, height } = getRenderSize()
  updateGlobeSurfaceSize(width, height)
  scheduleGlobeDprReconfigure()
})

watch(
  () => appStore.earthViewMode,
  (mode) => {
    if (mode === 'earth-stop')
      resetStoppedView()
    triggerStaticRedrawWindow()
    syncRafState()
  },
)

// 系统"减少动态效果"偏好在运行时切换时同步 rAF：停止或恢复自动旋转。
watch(shouldAutoRotate, () => {
  if (globe)
    syncRafState()
})

watch(() => appStore.regionalTelemetryEnabled, (enabled) => {
  if (!enabled)
    resetRegionInteraction()
})

watch(() => regionClusters.value.map(cluster => cluster.code).join(','), () => {
  const activeCode = activeRegionCode.value
  if (activeCode && !regionClusters.value.some(cluster => cluster.code === activeCode))
    resetRegionInteraction()
})

// 仅地区集合或在线状态变化时才推送 markers；速率推送不触发
watch(
  () => `${showMarkers.value}:${regionClusters.value.map(clusterKey).join(',')}`,
  async () => {
    if (!globe)
      return
    globe.update({ markers: markers.value })
    if (showMarkers.value) {
      const { width, height } = getRenderSize()
      updateGlobeSurfaceSize(width, height)
      syncClusterOverlayPositions()
    }
    await nextTick()
    syncClusterOverlayPositions()
    scheduleOverlayLayoutMeasurement()
    if (!shouldAutoRotate.value)
      triggerStaticRedrawWindow(600)
  },
)

watch(shouldRender, () => {
  if (!globe)
    return
  syncRafState()
  scheduleGlobeDprReconfigure()
})

// 槽位迁移（Teleport 移动 DOM）后容器尺寸变化由 useElementSize 的 watch
// 触发 updateGlobeFrame；元素可见性变化由 shouldRender 的 watch 恢复/暂停，
// 无需额外的交接期朝向接管逻辑。

function onPointerDown(e: PointerEvent) {
  if (!interactive.value || activePointerId !== null || (e.pointerType === 'mouse' && e.button !== 0))
    return
  if ((e.target as HTMLElement | null)?.closest('.lnl-earth-readout'))
    return

  activePointerId = e.pointerId
  activePointerType = e.pointerType || 'mouse'
  isPointerDown = true
  pointerDragged = false
  velocityPhi = 0
  velocityTheta = 0
  lastPointerMoveAt = performance.now()
  pointerStartX = e.clientX
  pointerStartY = e.clientY
  lastPointerX = e.clientX
  lastPointerY = e.clientY
  const target = e.currentTarget as HTMLElement
  // 触控端在确认横向拖动意图后再捕获指针，避免垂直页面滚动被地球锁死
  if (activePointerType !== 'touch') {
    try {
      target.setPointerCapture(e.pointerId)
    }
    catch {
      // Synthetic events and older WebViews may not expose an active pointer to capture.
    }
  }
  syncRafState()
}
function onPointerMove(e: PointerEvent) {
  if (!interactive.value || !isPointerDown || e.pointerId !== activePointerId)
    return

  const deltaX = e.clientX - lastPointerX
  const deltaY = e.clientY - lastPointerY
  lastPointerX = e.clientX
  lastPointerY = e.clientY

  let startedDrag = false
  if (!pointerDragged) {
    const totalDx = e.clientX - pointerStartX
    const totalDy = e.clientY - pointerStartY
    const distance = Math.hypot(totalDx, totalDy)
    if (distance < POINTER_DRAG_THRESHOLD)
      return
    if (activePointerType === 'touch' && Math.abs(totalDy) > Math.abs(totalDx) * 1.15) {
      finishPointerInteraction(e.pointerId, e.currentTarget as HTMLElement)
      return
    }
    if (activePointerType === 'touch') {
      try {
        ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
      }
      catch {
        // Synthetic events and older WebViews may not expose an active pointer to capture.
      }
    }
    pointerDragged = true
    dragging.value = true
    startedDrag = true
    resetRegionInteraction()
  }

  e.preventDefault()
  const now = performance.now()
  const dtMs = Math.max(8, Math.min(60, now - lastPointerMoveAt))
  lastPointerMoveAt = now
  const dPhi = deltaX / 200
  const dTheta = deltaY / 300
  targetPhi += dPhi
  targetTheta = clampTheta(targetTheta + dTheta)
  const instPhi = Math.max(-MAX_INERTIA_VELOCITY, Math.min(MAX_INERTIA_VELOCITY, dPhi / dtMs))
  const instTheta = Math.max(-MAX_INERTIA_VELOCITY, Math.min(MAX_INERTIA_VELOCITY, dTheta / dtMs))
  velocityPhi = velocityPhi * 0.45 + instPhi * 0.55
  velocityTheta = velocityTheta * 0.45 + instTheta * 0.55
  if (startedDrag) {
    phi = targetPhi
    theta = targetTheta
    updateGlobeFrame()
  }
  // Pointer input updates the target only; the same 30/45fps loop performs the
  // following WebGL draws so high-frequency pointer events cannot bypass the
  // GPU budget. The first accepted move is rendered immediately for feedback.
  syncRafState()
}
function onPointerUp(e: PointerEvent) {
  if (e.pointerId !== activePointerId)
    return

  const didDrag = pointerDragged
  finishPointerInteraction(e.pointerId, e.currentTarget as HTMLElement)
  if (didDrag)
    suppressRegionClickUntil = performance.now() + 80
}

function onPointerCancel(e: PointerEvent) {
  if (e.pointerId !== activePointerId)
    return

  const didDrag = pointerDragged
  finishPointerInteraction(e.pointerId, e.currentTarget as HTMLElement)
  if (didDrag)
    suppressRegionClickUntil = performance.now() + 120
}

function finishPointerInteraction(
  pointerId: number | null = activePointerId,
  target: HTMLElement | undefined = containerRef.value,
) {
  if (pointerId !== null && target?.hasPointerCapture(pointerId)) {
    try {
      target.releasePointerCapture(pointerId)
    }
    catch {
      // Some embedded WebViews release capture before dispatching cancellation.
    }
  }
  const wasDragged = pointerDragged
  activePointerId = null
  isPointerDown = false
  dragging.value = false
  pointerDragged = false
  if (!wasDragged || prefersReducedMotion.value || performance.now() - lastPointerMoveAt > 90) {
    velocityPhi = 0
    velocityTheta = 0
  }
  syncRafState()
  scheduleGlobeDprReconfigure()
}

function onLostPointerCapture(e: PointerEvent) {
  if (e.pointerId === activePointerId)
    finishPointerInteraction(e.pointerId, e.currentTarget as HTMLElement)
}

function handleInteractionInterrupted() {
  finishPointerInteraction()
}

function handleDocumentVisibilityChange() {
  if (document.visibilityState !== 'visible')
    finishPointerInteraction()
}

watch(interactive, (enabled) => {
  if (!enabled) {
    finishPointerInteraction()
    resetRegionInteraction()
  }
})

function handleFlagError(event: Event) {
  const image = event.currentTarget as HTMLImageElement
  if (image.dataset.retry !== '1') {
    image.dataset.retry = '1'
    try {
      const retryUrl = new URL(image.src, window.location.href)
      retryUrl.searchParams.set('retry', '1')
      image.src = retryUrl.href
      return
    }
    catch {
      // Malformed URL falls through to hiding the flag image.
    }
  }
  image.hidden = true
}

function handleFlagLoad(event: Event) {
  const image = event.currentTarget as HTMLImageElement
  image.hidden = false
}

function clearRegionTimers() {
  if (regionOpenTimer !== null) {
    window.clearTimeout(regionOpenTimer)
    regionOpenTimer = null
  }
  if (regionCloseTimer !== null) {
    window.clearTimeout(regionCloseTimer)
    regionCloseTimer = null
  }
}

function syncRegionRotationState() {
  if (activeRegionCode.value) {
    velocityPhi = 0
    velocityTheta = 0
    targetPhi = phi
    targetTheta = theta
  }
  targetInteractionRotationScale = activeRegionCode.value ? 0 : 1
  syncRafState()
}

function activateRegion(code: string) {
  if (!appStore.regionalTelemetryEnabled)
    return
  activeRegionCode.value = code
  syncRegionRotationState()
  void nextTick(scheduleOverlayLayoutMeasurement)
}

function resetRegionInteraction() {
  clearRegionTimers()
  hoveredRegionCode.value = null
  pinnedRegionCode.value = null
  activeRegionCode.value = null
  syncRegionRotationState()
}

function scheduleRegionClose(code: string, delay = REGION_HOVER_CLOSE_MS) {
  if (pinnedRegionCode.value === code)
    return
  if (regionCloseTimer !== null)
    window.clearTimeout(regionCloseTimer)
  regionCloseTimer = window.setTimeout(() => {
    regionCloseTimer = null
    if (pinnedRegionCode.value || hoveredRegionCode.value === code)
      return
    if (activeRegionCode.value === code) {
      activeRegionCode.value = null
      syncRegionRotationState()
    }
  }, delay)
}

function handleRegionPointerEnter(event: PointerEvent, code: string) {
  if (event.pointerType === 'touch')
    return
  if (regionCloseTimer !== null) {
    window.clearTimeout(regionCloseTimer)
    regionCloseTimer = null
  }
  hoveredRegionCode.value = code
  if (pinnedRegionCode.value)
    return
  if (regionOpenTimer !== null)
    window.clearTimeout(regionOpenTimer)
  regionOpenTimer = window.setTimeout(() => {
    regionOpenTimer = null
    if (hoveredRegionCode.value === code && !pinnedRegionCode.value)
      activateRegion(code)
  }, REGION_HOVER_OPEN_MS)
}

function handleRegionPointerLeave(event: PointerEvent, code: string) {
  if (event.pointerType === 'touch')
    return
  if (hoveredRegionCode.value === code)
    hoveredRegionCode.value = null
  if (regionOpenTimer !== null) {
    window.clearTimeout(regionOpenTimer)
    regionOpenTimer = null
  }
  scheduleRegionClose(code)
}

function handleRegionClick(event: MouseEvent, code: string) {
  if (!appStore.regionalTelemetryEnabled || performance.now() < suppressRegionClickUntil) {
    event.preventDefault()
    return
  }

  if (pinnedRegionCode.value === code) {
    pinnedRegionCode.value = null
    if (hasFineHoverPointer.value && hoveredRegionCode.value === code)
      activateRegion(code)
    else
      resetRegionInteraction()
    return
  }

  clearRegionTimers()
  pinnedRegionCode.value = code
  activateRegion(code)
}

function handleRegionFocus(code: string) {
  if (!pinnedRegionCode.value)
    activateRegion(code)
}

function handleRegionBlur(event: FocusEvent, code: string) {
  const root = event.currentTarget as HTMLElement | null
  if (root?.contains(event.relatedTarget as Node | null))
    return
  hoveredRegionCode.value = null
  scheduleRegionClose(code, 100)
}

function handleDocumentPointerDown(event: PointerEvent) {
  const root = containerRef.value
  if (!root || root.contains(event.target as Node))
    return
  resetRegionInteraction()
}

function handleDocumentKeydown(event: KeyboardEvent) {
  if (
    event.key === 'Escape'
    && !event.defaultPrevented
    && activeRegionCode.value
    && !document.querySelector('[role="dialog"][data-state="open"]')
    && !document.getElementById('lnl-appearance-panel')
  ) {
    event.preventDefault()
    event.stopImmediatePropagation()
    resetRegionInteraction()
  }
}

function handleGlobeKeydown(event: KeyboardEvent) {
  if (!interactive.value || event.target !== containerRef.value)
    return
  const stepPhi = 0.22
  const stepTheta = 0.14
  if (event.key === 'ArrowLeft') {
    targetPhi = normalizePhi(targetPhi - stepPhi)
  }
  else if (event.key === 'ArrowRight') {
    targetPhi = normalizePhi(targetPhi + stepPhi)
  }
  else if (event.key === 'ArrowUp') {
    targetTheta = clampTheta(targetTheta - stepTheta)
  }
  else if (event.key === 'ArrowDown') {
    targetTheta = clampTheta(targetTheta + stepTheta)
  }
  else if (event.key === 'Home') {
    resetStoppedView()
  }
  else {
    return
  }
  event.preventDefault()
  velocityPhi = 0
  velocityTheta = 0
  if (prefersReducedMotion.value || event.key === 'Home') {
    phi = targetPhi
    theta = targetTheta
    updateGlobeFrame()
  }
  triggerStaticRedrawWindow(600)
  syncRafState()
}

function formatThroughput(value: number): string {
  return formatBytesPerSecondWithConfig(value, appStore.byteDecimals)
}

const totalServers = computed(() => displayNodes.value.length)
const onlineServers = computed(() => displayNodes.value.filter(node => node.online).length)
const offlineServers = computed(() => totalServers.value - onlineServers.value)
</script>

<template>
  <div
    ref="containerRef" class="node-earth-globe relative aspect-square w-full mx-auto"
    :class="[
      {
        'is-dragging': dragging,
        'is-rendering': rafAnimating,
        'is-intro': variant === 'intro',
        'is-motion-reduced': prefersReducedMotion,
        'is-marker-intro-suppressed': props.suppressMarkerIntro,
        'is-marker-intro-settled': markerIntroSettled,
        'has-region-readout': activeRegionCode !== null,
      },
      variant === 'intro' ? '' : '-translate-y-6 md:-translate-y-12',
      interactive ? 'lnl-globe-interactive cursor-grab active:cursor-grabbing' : '',
    ]"
    :data-globe-palette="appStore.colorPalette"
    :data-globe-style="appStore.uiStyle"
    :data-globe-accent="appStore.editorialAccent"
    :data-globe-mode="appStore.isDark ? 'dark' : 'light'"
    :role="interactive ? 'region' : undefined"
    :tabindex="interactive ? 0 : undefined"
    :aria-label="interactive ? '可拖动或使用方向键旋转的全球节点地球' : undefined"
    @pointerdown.capture="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerCancel"
    @lostpointercapture="onLostPointerCapture"
    @keydown="handleGlobeKeydown"
    @dragstart.capture.prevent
  >
    <canvas
      ref="canvasRef"
      class="earth-globe-canvas pointer-events-none absolute inset-0 w-full h-full select-none"
    />

    <div
      v-if="variant === 'dashboard' && dashboardPulseId && !appStore.disablePageAnimation && !prefersReducedMotion"
      :key="dashboardPulseId"
      class="lnl-dashboard-halo"
      :class="`is-${dashboardPulseOrigin || 'landing'}`"
      aria-hidden="true"
    >
      <span class="lnl-dashboard-halo-aura" />
      <span class="lnl-dashboard-halo-ring is-one" />
      <span class="lnl-dashboard-halo-ring is-two" />
    </div>

    <div
      v-if="variant === 'intro'"
      class="lnl-intro-halo"
      :class="{ 'is-releasing': introReleasing }"
      aria-hidden="true"
    >
      <span class="lnl-intro-halo-ring is-one" />
      <span class="lnl-intro-halo-ring is-two" />
      <span class="lnl-intro-halo-ring is-three" />
      <span class="lnl-intro-halo-wave" />
    </div>

    <template v-for="(cluster, clusterIndex) in showMarkers ? regionClusters : []" :key="cluster.code">
      <div
        :ref="bindClusterOverlayRef(cluster.code)"
        role="button"
        tabindex="0"
        class="lnl-earth-overlay absolute -top-3.5 left-0"
        :class="{ 'is-active': activeRegionCode === cluster.code, 'is-filtered': appStore.nodeRegionFilter === cluster.code }"
        :style="{ '--lnl-marker-index': clusterIndex }"
        :aria-label="`${cluster.displayName}（${cluster.code}）：${cluster.onlineServers}/${cluster.servers} 台在线，查看地区负载`"
        :aria-expanded="activeRegionCode === cluster.code"
        @pointerenter="handleRegionPointerEnter($event, cluster.code)"
        @pointerleave="handleRegionPointerLeave($event, cluster.code)"
        @focus="handleRegionFocus(cluster.code)"
        @blur="handleRegionBlur($event, cluster.code)"
        @click.stop="handleRegionClick($event, cluster.code)"
        @keydown.enter.self.prevent="handleRegionClick($event as unknown as MouseEvent, cluster.code)"
        @keydown.space.self.prevent="handleRegionClick($event as unknown as MouseEvent, cluster.code)"
      >
        <span class="lnl-earth-flag absolute -bottom-2 -left-2 z-3" aria-hidden="true">
          <span>{{ cluster.code }}</span>
          <img
            :src="getRegionFlagUrl(cluster.code)" alt=""
            draggable="false"
            @load="handleFlagLoad"
            @error="handleFlagError"
          >
        </span>
        <div class="lnl-earth-count relative z-2 items-start justify-center text-nowrap" aria-hidden="true">
          <div v-if="cluster.onlineServers > 0" class="flex items-center gap-1">
            <span class="inline-block size-1.5 rounded-full bg-green-600" />
            <span class="text-green-600">{{ cluster.onlineServers }}</span>
          </div>
          <div v-if="(cluster.servers - cluster.onlineServers) > 0" class="flex items-center gap-1">
            <span class="inline-block size-1.5 rounded-full bg-yellow-600" />
            <span class="text-yellow-600">{{ cluster.servers - cluster.onlineServers }}</span>
          </div>
        </div>
        <Transition name="region-readout" :css="!prefersReducedMotion">
          <div v-if="appStore.regionalTelemetryEnabled && activeRegionCode === cluster.code" class="lnl-earth-readout" role="status">
            <div class="lnl-earth-readout-head">
              <span>{{ cluster.code }} / REGION TELEMETRY</span>
              <strong>{{ cluster.displayName }}</strong>
              <small>{{ cluster.onlineServers }} / {{ cluster.servers }} ONLINE</small>
            </div>
            <dl>
              <div>
                <dt><span>CPU 总体负载</span><b>{{ cluster.cpuAverage.toFixed(1) }}%</b></dt>
                <dd><i :style="{ transform: `scaleX(${Math.min(1, Math.max(0, cluster.cpuAverage / 100))})` }" /></dd>
              </div>
              <div>
                <dt><span>内存占用</span><b>{{ cluster.memoryPercent.toFixed(1) }}%</b></dt>
                <dd><i :style="{ transform: `scaleX(${Math.min(1, Math.max(0, cluster.memoryPercent / 100))})` }" /></dd>
              </div>
            </dl>
            <div class="lnl-earth-readout-rate">
              <span>LIVE THROUGHPUT</span><b>{{ formatThroughput(cluster.throughput) }}</b>
            </div>
            <button
              type="button"
              class="lnl-earth-readout-filter"
              :class="{ 'is-active': appStore.nodeRegionFilter === cluster.code }"
              @pointerdown.stop
              @click.stop="toggleRegionFilter(cluster.code, cluster.displayName)"
            >
              <span>{{ appStore.nodeRegionFilter === cluster.code ? '清除该地区筛选' : '筛选该地区节点' }}</span>
              <span aria-hidden="true">{{ appStore.nodeRegionFilter === cluster.code ? '×' : '→' }}</span>
            </button>
          </div>
        </Transition>
      </div>
    </template>

    <div
      v-if="showStatus && totalServers > 0"
      class="absolute top-6 md:top-12 left-0 z-[2] text-[10px] text-muted-foreground pointer-events-none flex gap-2 items-center backdrop-blur-lg bg-background/60 rounded px-2 py-0.5"
    >
      <div v-if="onlineServers > 0" class="flex items-center gap-1">
        <span class="inline-block size-1.5 rounded-full bg-green-600 motion-reduce:animate-none" :class="!prefersReducedMotion && 'animate-pulse'" />
        <span class="text-green-600">{{ onlineServers }}</span>
      </div>
      <div v-if="offlineServers > 0" class="flex items-center gap-1">
        <span class="inline-block size-1.5 rounded-full bg-yellow-600 motion-reduce:animate-none" :class="!prefersReducedMotion && 'animate-pulse'" />
        <span class="text-yellow-600">{{ offlineServers }}</span>
      </div>
      <!-- <div v-if="totalServers > 0" class="flex items-center gap-1">
        <span class="inline-block size-1.5 rounded-full bg-blue-600 animate-pulse motion-reduce:animate-none" />
        <span class="text-blue-600">{{ totalServers }}</span>
      </div> -->
    </div>
  </div>
</template>

<style scoped>
.earth-globe-canvas {
  contain: layout paint;
  z-index: 1;
}

.node-earth-globe {
  width: min(100%, clamp(360px, 32vw, 500px));
  max-width: 500px;
  isolation: isolate;
}

.node-earth-globe.has-region-readout {
  z-index: 15;
}

.node-earth-globe.lnl-globe-interactive {
  touch-action: pan-y;
}

@media (hover: hover) and (pointer: fine) {
  .node-earth-globe.lnl-globe-interactive {
    touch-action: none;
  }
}

.node-earth-globe:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--lnl-green) 48%, transparent);
  outline-offset: 4px;
  border-radius: 50%;
}

.node-earth-globe.is-intro {
  width: 100%;
  max-width: none;
}

.lnl-dashboard-halo,
.lnl-dashboard-halo > span {
  position: absolute;
  pointer-events: none;
}

.lnl-dashboard-halo {
  z-index: 0;
  inset: 5%;
  border-radius: 50%;
}

.lnl-dashboard-halo > span {
  inset: 0;
  border-radius: 50%;
  opacity: 0;
}

.lnl-dashboard-halo-aura {
  background: radial-gradient(
    circle,
    transparent 56%,
    color-mix(in srgb, var(--lnl-green) 11%, transparent) 72%,
    color-mix(in srgb, var(--lnl-cyan) 18%, transparent) 88%,
    transparent 100%
  );
  animation: dashboard-halo-aura 1.2s cubic-bezier(0.16, 1, 0.3, 1) both;
}

.lnl-dashboard-halo-ring {
  border: 1px solid color-mix(in srgb, var(--lnl-green) 54%, transparent);
  box-shadow: 0 0 20px color-mix(in srgb, var(--lnl-green) 12%, transparent);
  animation: dashboard-halo-ripple 1.2s cubic-bezier(0.16, 1, 0.3, 1) both;
}

.lnl-dashboard-halo-ring.is-two {
  border-color: color-mix(in srgb, var(--lnl-cyan) 38%, transparent);
  animation-delay: 110ms;
}

.lnl-dashboard-halo.is-route .lnl-dashboard-halo-aura,
.lnl-dashboard-halo.is-route .lnl-dashboard-halo-ring {
  animation-duration: 900ms;
}

.lnl-dashboard-halo.is-route .lnl-dashboard-halo-ring.is-two {
  animation-delay: 80ms;
}

.lnl-intro-halo,
.lnl-intro-halo-ring,
.lnl-intro-halo-wave {
  position: absolute;
  pointer-events: none;
}

.lnl-intro-halo {
  z-index: 1;
  inset: 3%;
  border-radius: 50%;
  contain: layout style;
}

.lnl-intro-halo-ring,
.lnl-intro-halo-wave {
  inset: 0;
  border-radius: 50%;
  border: 1px solid color-mix(in srgb, var(--lnl-green) 42%, transparent);
  box-shadow:
    inset 0 0 28px color-mix(in srgb, var(--lnl-green) 6%, transparent),
    0 0 28px color-mix(in srgb, var(--lnl-green) 10%, transparent);
  opacity: 0;
  will-change: transform, opacity;
}

.lnl-intro-halo-ring.is-one {
  animation: intro-halo-breathe 2.8s 0.18s ease-in-out infinite;
}

.lnl-intro-halo-ring.is-two {
  inset: 5%;
  border-color: color-mix(in srgb, var(--lnl-cyan) 30%, transparent);
  animation: intro-halo-breathe 2.8s 0.82s ease-in-out infinite;
}

.lnl-intro-halo-ring.is-three {
  inset: -4%;
  border-style: dashed;
  border-color: color-mix(in srgb, var(--lnl-green) 20%, transparent);
  animation: intro-halo-breathe 3.3s 1.35s ease-in-out infinite;
}

.lnl-intro-halo.is-releasing .lnl-intro-halo-ring {
  animation: intro-halo-release 440ms cubic-bezier(0.2, 0.72, 0.2, 1) both;
}

.lnl-intro-halo.is-releasing .lnl-intro-halo-ring.is-two {
  animation-delay: 45ms;
}

.lnl-intro-halo.is-releasing .lnl-intro-halo-ring.is-three {
  animation-delay: 90ms;
}

.lnl-intro-halo.is-releasing .lnl-intro-halo-wave {
  border-color: color-mix(in srgb, var(--lnl-green) 58%, transparent);
  animation: intro-halo-wave 480ms cubic-bezier(0.16, 1, 0.3, 1) both;
}

@media (max-width: 760px) {
  .node-earth-globe {
    width: calc(100vw - 32px);
    max-width: calc(100vw - 32px);
  }
}

.lnl-earth-flag {
  display: grid;
  width: 20px;
  height: 20px;
  place-items: center;
  overflow: hidden;
  border: 1px solid color-mix(in srgb, var(--lnl-line) 75%, transparent);
  background: color-mix(in srgb, var(--background) 94%, var(--lnl-surface));
  color: var(--muted-foreground);
  font: 7px/1 var(--font-mono);
  box-shadow: 0 2px 8px rgb(0 0 0 / 24%);
}

.lnl-earth-flag > * {
  grid-area: 1 / 1;
}

.lnl-earth-flag img {
  width: 100%;
  height: 100%;
  user-select: none;
  object-fit: contain;
  transform: translateZ(0);
  -webkit-user-drag: none;
}

.node-earth-globe,
.node-earth-globe canvas,
.node-earth-globe button,
.node-earth-globe img {
  user-select: none;
  -webkit-user-drag: none;
}

.lnl-earth-overlay {
  z-index: 5;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
  opacity: var(--lnl-cobe-visible, 0);
  backface-visibility: hidden;
  transition:
    opacity var(--lnl-motion-fast, 180ms) ease,
    visibility 0s linear var(--lnl-motion-fast, 180ms);
}

.node-earth-globe.is-rendering .lnl-earth-overlay[data-front='true']:not(.is-active) {
  will-change: transform, opacity;
}

.node-earth-globe.is-rendering .lnl-earth-overlay.is-active {
  will-change: auto;
}

.lnl-earth-overlay::before {
  content: '';
  position: absolute;
  z-index: 0;
  inset: -13px -11px;
  background: transparent;
}

.lnl-earth-overlay[data-front='false'] {
  visibility: hidden;
  opacity: 0 !important;
  pointer-events: none !important;
}

.lnl-earth-overlay[data-front='true'] {
  visibility: visible;
  transition-delay: 0s;
}

.lnl-earth-overlay.is-active {
  z-index: 30;
}

.lnl-earth-overlay.is-filtered .lnl-earth-flag,
.lnl-earth-overlay.is-filtered .lnl-earth-count {
  border-color: var(--lnl-green);
  box-shadow:
    0 0 0 1px color-mix(in srgb, var(--lnl-green) 42%, transparent),
    0 6px 20px color-mix(in srgb, var(--lnl-green) 20%, rgb(0 0 0 / 16%));
}

.node-earth-globe.has-region-readout .lnl-earth-overlay:not(.is-active) {
  opacity: 0.34 !important;
}

.lnl-earth-overlay:focus-visible {
  outline: none;
}

.lnl-earth-overlay:focus-visible .lnl-earth-flag {
  outline: 1px solid var(--lnl-green);
  outline-offset: 3px;
}

.lnl-earth-count {
  display: flex;
  min-width: 24px;
  min-height: 17px;
  flex-direction: column;
  margin-left: 15px;
  padding: 2px 7px;
  border: 1px solid color-mix(in srgb, var(--lnl-line) 72%, transparent);
  background: color-mix(in srgb, var(--background) 82%, transparent);
  box-shadow: 0 6px 20px rgb(0 0 0 / 12%);
  font: 8px/1.25 var(--font-mono);
  backdrop-filter: blur(7px);
  transform: translate3d(0, 0, 0);
  transition:
    opacity 160ms ease,
    transform 240ms cubic-bezier(0.22, 1, 0.36, 1),
    border-color 180ms ease,
    background-color 180ms ease;
}

.lnl-earth-flag {
  transition:
    opacity 160ms ease,
    transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
}

.lnl-earth-overlay.is-active > :is(.lnl-earth-flag, .lnl-earth-count) {
  opacity: 0;
  transform: translate3d(-5px, 3px, 0) scale(0.78);
}

.lnl-earth-overlay:focus-visible .lnl-earth-count {
  border-color: color-mix(in srgb, var(--lnl-green) 54%, var(--lnl-line));
  background: color-mix(in srgb, var(--background) 94%, transparent);
}

@media (hover: hover) and (pointer: fine) {
  .lnl-earth-overlay:hover .lnl-earth-count {
    border-color: color-mix(in srgb, var(--lnl-green) 54%, var(--lnl-line));
    background: color-mix(in srgb, var(--background) 94%, transparent);
  }
}

.node-earth-globe.is-dragging .lnl-earth-overlay {
  transition: none;
}

.node-earth-globe:not(.is-intro):not(.is-marker-intro-suppressed):not(.is-marker-intro-settled)
  .lnl-earth-overlay
  > :not(.lnl-earth-readout) {
  animation: dashboard-marker-in 520ms calc(90ms + var(--lnl-marker-index, 0) * 45ms) cubic-bezier(0.16, 1, 0.3, 1)
    backwards;
}

@media (pointer: coarse), (max-width: 1024px) {
  .lnl-earth-count {
    background: color-mix(in srgb, var(--background) 93%, transparent);
    backdrop-filter: none;
  }
}

.lnl-earth-readout::before {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: -28px;
  width: 28px;
  background: transparent;
}

.lnl-earth-overlay[data-side='left'] .lnl-earth-readout::before {
  right: -28px;
  left: auto;
}

.lnl-earth-readout {
  position: absolute;
  z-index: 8;
  top: calc(-30px + var(--lnl-readout-shift-y, 0px));
  left: calc(25px + var(--lnl-readout-shift-x, 0px));
  width: min(260px, calc(100vw - 42px));
  padding: 14px;
  border: 1px solid color-mix(in srgb, var(--lnl-green) 42%, var(--lnl-line));
  border-radius: var(--lnl-radius-card);
  background:
    linear-gradient(135deg, color-mix(in srgb, var(--lnl-green) 7%, transparent), transparent 52%),
    var(--lnl-surface-raised, var(--background));
  box-shadow:
    0 18px 48px rgb(0 0 0 / 26%),
    0 0 28px color-mix(in srgb, var(--lnl-green) 5%, transparent);
  text-align: left;
  transform-origin: top left;
}

.lnl-earth-overlay[data-side='left'] .lnl-earth-readout {
  right: calc(25px - var(--lnl-readout-shift-x, 0px));
  left: auto;
  transform-origin: top right;
}

.lnl-earth-readout-head {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 3px 10px;
  padding-bottom: 9px;
  border-bottom: 1px solid var(--lnl-line);
}

.lnl-earth-readout-head > span {
  grid-column: 1 / -1;
  color: var(--lnl-green);
  font: 9px/1.3 var(--font-mono);
  letter-spacing: 0.12em;
}

.lnl-earth-readout-head strong {
  overflow: hidden;
  font: 650 15px/1.3 var(--font-sans);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.lnl-earth-readout-head small {
  align-self: center;
  color: var(--muted-foreground);
  font: 9px/1 var(--font-mono);
}

.lnl-earth-readout dl {
  display: grid;
  gap: 11px;
  margin: 12px 0 0;
}

.lnl-earth-readout dt {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  color: var(--muted-foreground);
  font: 500 11px/1.35 var(--font-num);
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum' 1;
}

.lnl-earth-readout dt b {
  overflow: hidden;
  max-width: 154px;
  color: var(--foreground);
  font-size: 12px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.lnl-earth-readout dd {
  height: 4px;
  margin: 5px 0 0;
  overflow: hidden;
  background: color-mix(in srgb, var(--lnl-line) 72%, transparent);
  border-radius: 999px;
}

.lnl-earth-readout dd i {
  display: block;
  width: 100%;
  height: 100%;
  background: linear-gradient(90deg, var(--lnl-green), var(--lnl-cyan));
  border-radius: inherit;
  box-shadow: 0 0 10px color-mix(in srgb, var(--lnl-green) 36%, transparent);
  transform-origin: left center;
  transition: transform 420ms cubic-bezier(0.22, 1, 0.36, 1);
}

.lnl-earth-readout-rate {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px solid var(--lnl-line);
  font: 500 10px/1.25 var(--font-num);
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum' 1;
}

.lnl-earth-readout-rate span {
  color: var(--muted-foreground);
  letter-spacing: 0.1em;
}

.lnl-earth-readout-rate b {
  color: var(--lnl-green);
  font-weight: 500;
}

.lnl-earth-readout-filter {
  pointer-events: auto;
  display: flex;
  width: 100%;
  margin-top: 8px;
  padding: 5px 8px;
  align-items: center;
  justify-content: space-between;
  border: 1px solid color-mix(in srgb, var(--lnl-green) 32%, var(--lnl-line));
  border-radius: 7px;
  background: color-mix(in srgb, var(--lnl-green) 9%, transparent);
  color: var(--lnl-green);
  font: 600 10px/1.2 var(--font-mono);
  letter-spacing: 0.04em;
  cursor: pointer;
  transition:
    background-color 150ms var(--lnl-ease-out),
    border-color 150ms var(--lnl-ease-out),
    transform 120ms var(--lnl-ease-out);
}

.lnl-earth-readout-filter:hover,
.lnl-earth-readout-filter.is-active {
  background: color-mix(in srgb, var(--lnl-green) 16%, transparent);
  border-color: var(--lnl-green);
}

.lnl-earth-readout-filter:active {
  transform: scale(0.97);
}

.region-readout-enter-active {
  transition:
    opacity 220ms var(--lnl-ease-out),
    clip-path 320ms var(--lnl-ease-emphasis),
    transform 340ms var(--lnl-ease-emphasis);
}

.region-readout-leave-active {
  transition:
    opacity 160ms var(--lnl-ease-in),
    clip-path 180ms var(--lnl-ease-in),
    transform 180ms var(--lnl-ease-in);
}

.region-readout-enter-from,
.region-readout-leave-to {
  opacity: 0;
  clip-path: inset(0 100% 0 0);
  transform: translate3d(-9px, 5px, 0) scale(0.965);
}

.lnl-earth-overlay[data-side='left'] .region-readout-enter-from,
.lnl-earth-overlay[data-side='left'] .region-readout-leave-to {
  clip-path: inset(0 0 0 100%);
  transform: translate3d(9px, 5px, 0) scale(0.965);
}

@keyframes dashboard-halo-aura {
  0% {
    opacity: 0;
    transform: scale(0.94);
  }
  24% {
    opacity: 0.72;
  }
  100% {
    opacity: 0;
    transform: scale(1.18);
  }
}

@keyframes dashboard-halo-ripple {
  0% {
    opacity: 0;
    transform: scale(0.93);
  }
  18% {
    opacity: 0.78;
  }
  100% {
    opacity: 0;
    transform: scale(1.3);
  }
}

@keyframes intro-halo-breathe {
  0%,
  100% {
    opacity: 0.18;
    transform: scale(0.965);
  }
  50% {
    opacity: 0.68;
    transform: scale(1.025);
  }
}

@keyframes intro-halo-release {
  from {
    opacity: 0.62;
    transform: scale(1);
  }
  to {
    opacity: 0;
    transform: scale(1.24);
  }
}

@keyframes intro-halo-wave {
  from {
    opacity: 0.78;
    transform: scale(0.92);
  }
  to {
    opacity: 0;
    transform: scale(1.48);
  }
}

@keyframes dashboard-marker-in {
  from {
    opacity: 0;
    transform: translateY(5px) scale(0.86);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .node-earth-globe:not(.is-intro) .lnl-earth-overlay > :not(.lnl-earth-readout) {
    animation: none;
    opacity: 1;
    transform: none;
  }

  .region-readout-enter-active,
  .region-readout-leave-active,
  .lnl-earth-readout dd i,
  .lnl-dashboard-halo-aura,
  .lnl-dashboard-halo-ring,
  .lnl-intro-halo-ring,
  .lnl-intro-halo-wave {
    transition: none;
    animation: none;
  }
}

.node-earth-globe.is-motion-reduced .lnl-earth-overlay > :not(.lnl-earth-readout),
.node-earth-globe.is-motion-reduced .lnl-earth-readout dd i,
.node-earth-globe.is-motion-reduced .lnl-dashboard-halo-aura,
.node-earth-globe.is-motion-reduced .lnl-dashboard-halo-ring,
.node-earth-globe.is-motion-reduced .lnl-intro-halo-ring,
.node-earth-globe.is-motion-reduced .lnl-intro-halo-wave {
  transition: none;
  animation: none;
}
</style>
