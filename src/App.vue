<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import NodeEarthGlobe from '@/components/NodeEarthGlobe.vue'
import ShortcutHelpDialog from '@/components/ShortcutHelpDialog.vue'
import { Toaster } from '@/components/ui/sonner'
import { useAnnouncer } from '@/composables/useAnnouncer'
import { registerShellSwapHooks } from '@/composables/useAppearanceController'
import { isEditableElement, isOverlayBlockingShortcuts } from '@/composables/useFilteredNodes'
import { useMotionPreference } from '@/composables/useMotionPreference'
import { useAppStore } from '@/stores/app'
import { useNodesStore } from '@/stores/nodes'
import { destroyInitManager, getInitManager, initApp } from '@/utils/init'
import AppearancePopover from './components/AppearancePopover.vue'
import Background from './components/Background.vue'
import Footer from './components/Footer.vue'
import Header from './components/Header.vue'
import LoadingCover from './components/LoadingCover.vue'
import Provider from './components/Provider.vue'
import VisitorInfoCard from './components/VisitorInfoCard.vue'

const EditorialHeader = defineAsyncComponent(() => import('@/shells/editorial/EditorialHeader.vue'))
const EditorialFooter = defineAsyncComponent(() => import('@/shells/editorial/EditorialFooter.vue'))

const appStore = useAppStore()
const nodesStore = useNodesStore()
const route = useRoute()
const router = useRouter()
const { motionReduced } = useMotionPreference()
const { announcement, announce } = useAnnouncer()
const shortcutHelpOpen = ref(false)

// Bump this key only when a release intentionally needs to present the intro
// again. The value still keeps the animation to once per browser session.
// 1.2.8 重构为单 cobe 实例交接（Teleport 迁移同一 DOM，WebGL 上下文不重建），
// 让老用户重放重构后的 intro。
const INTRO_SESSION_KEY = `komari-observatory:intro:${__BUILD_VERSION__}`
const INTRO_ENABLED_CACHE_KEY = 'komari-observatory:intro-enabled:v1'
const INSTALLED_APP_DISPLAY_MODES = ['standalone', 'minimal-ui', 'window-controls-overlay'] as const
// Public settings normally arrive immediately. A broken proxy or cold PWA must
// never leave #app empty for the API client's full timeout, so mount the safe
// default shell after a bounded decision window. Late settings still hydrate
// the dashboard, but cannot start an intro halfway through the user's session.
const INITIAL_SHELL_DECISION_TIMEOUT_MS = 900
// 飞行壳的 transform 过渡时长；交接收尾以 transitionend 为准，固定计时器只作
// 兜底：主线程长任务会推迟 CSS 过渡起点，按点击时刻计时会提前撤壳闪跳。
const INTRO_HANDOFF_DURATION_MS = 1080
const INTRO_HANDOFF_FALLBACK_MS = INTRO_HANDOFF_DURATION_MS + 900
// 无交接目标（非 earth 模式或槽位始终未挂载）时封面纯淡出的兜底时长。
const INTRO_FADE_FALLBACK_MS = 800
// 慢服务器上 dashboard 可能在数据就绪后才完成挂载：飞行前最多等目标槽位
// 1.5s，避免朝一个尚未挂载的目标交接（几何失准同样表现为闪跳）。
const INTRO_HANDOFF_TARGET_WAIT_MS = 1500
function detectInstalledApp(): boolean {
  return INSTALLED_APP_DISPLAY_MODES.some(mode => window.matchMedia(`(display-mode: ${mode})`).matches)
    || ('standalone' in navigator && (navigator as Navigator & { standalone?: boolean }).standalone === true)
}

function readCachedIntroSetting(): boolean | undefined {
  try {
    const value = localStorage.getItem(INTRO_ENABLED_CACHE_KEY)
    return value === '1' ? true : value === '0' ? false : undefined
  }
  catch {
    return undefined
  }
}

function writeCachedIntroSetting(value: boolean) {
  try {
    localStorage.setItem(INTRO_ENABLED_CACHE_KEY, value ? '1' : '0')
  }
  catch {
    // Storage can be blocked in private or hardened contexts; fresh settings
    // remain authoritative and the dashboard still uses the built-in default.
  }
}

const installedApp = detectInstalledApp()

function shouldPlayIntro(): boolean {
  if (motionReduced.value)
    return false
  // Installed apps intentionally present the launch sequence on every top-level
  // load, including manual reloads. Browsers cannot reliably distinguish a
  // restored app window from a reload across all Windows process-lifetime paths.
  if (installedApp)
    return true
  try {
    return sessionStorage.getItem(INTRO_SESSION_KEY) !== 'seen'
  }
  catch {
    return true
  }
}

const introSessionEligible = shouldPlayIntro()
const managedIntroSetting = computed<boolean | undefined>(() => {
  const value = appStore.publicSettings?.theme_settings?.introAnimationEnabled
  if (typeof value === 'boolean')
    return value
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase()
    if (normalized === 'true')
      return true
    if (normalized === 'false')
      return false
  }
  return undefined
})
watch(managedIntroSetting, (value) => {
  if (typeof value === 'boolean')
    writeCachedIntroSetting(value)
}, { immediate: true })
appStore.introActive = false
type IntroPhase = 'idle' | 'cover' | 'finishing' | 'settled'
const introPhase = ref<IntroPhase>('idle')
const introWillPlay = computed(() => introPhase.value === 'cover' || introPhase.value === 'finishing')
const showLaunch = computed(() => introWillPlay.value)
const introComplete = computed(() => introPhase.value === 'settled')
const appShellMounted = ref(false)
// Direct detail navigation starts before the node collection is hydrated.
// Keep the footer out of the first layout until the detail body has its final
// branch, otherwise the false empty state pushes a visible footer after mount.
const footerReady = computed(() => route.name !== 'instance-detail' || nodesStore.initialized)
const ambientAnimationReady = ref(false)
const introRevealActive = ref(false)
const introLeaving = computed(() => introPhase.value === 'finishing')
const introHandoffReady = ref(false)
let launchStartedAt = 0
const INTRO_VISUAL_DURATION_MS = 3150
let introFinalizeTimer: ReturnType<typeof window.setTimeout> | null = null
let introRevealTimer: ReturnType<typeof window.setTimeout> | null = null
let ambientStartTimer: ReturnType<typeof window.setTimeout> | null = null
let handoffResizeRaf = 0
let componentUnmounting = false
const pendingFrameResolvers = new Map<number, () => void>()
const pendingWaitResolvers = new Map<number, () => void>()
let initialShellPromise: Promise<void> | null = null
let resolveInitialShellDecision: (() => void) | null = null
const initialShellDecision = new Promise<void>((resolve) => {
  resolveInitialShellDecision = resolve
})
function wait(duration: number): Promise<void> {
  return new Promise<void>((resolve) => {
    if (componentUnmounting) {
      resolve()
      return
    }
    const timer = window.setTimeout(() => {
      pendingWaitResolvers.delete(timer)
      resolve()
    }, duration)
    pendingWaitResolvers.set(timer, resolve)
  })
}

function nextFrame(): Promise<void> {
  return new Promise<void>((resolve) => {
    if (componentUnmounting) {
      resolve()
      return
    }
    const frame = window.requestAnimationFrame(() => {
      pendingFrameResolvers.delete(frame)
      resolve()
    })
    pendingFrameResolvers.set(frame, resolve)
  })
}

const globeTargetSelector = computed(() =>
  appStore.isEditorial ? '#lnl-globe-editorial-slot' : '#lnl-globe-dashboard-slot',
)

type DashboardPulseOrigin = 'landing' | 'route'
const dashboardPulseId = ref(0)
const dashboardPulseOrigin = ref<DashboardPulseOrigin>('landing')
let dashboardPulseScheduled = false
let dashboardPulseIssued = false

async function requestDashboardPulse(preferredOrigin: DashboardPulseOrigin) {
  if (componentUnmounting || dashboardPulseScheduled || motionReduced.value || !isEarthMode())
    return

  dashboardPulseScheduled = true
  const origin: DashboardPulseOrigin = dashboardPulseIssued ? preferredOrigin : 'landing'
  const deadline = performance.now() + 1600
  try {
    while (performance.now() < deadline) {
      if (componentUnmounting)
        return
      await nextTick()
      const slot = document.querySelector<HTMLElement>(globeTargetSelector.value)
      const canvas = slot?.querySelector<HTMLCanvasElement>('canvas')
      if (slot && canvas && slot.getBoundingClientRect().width > 0) {
        // Let COBE paint once at the dashboard geometry before the compositor-only
        // halo begins. This keeps the ripple visually attached to the landed globe.
        await nextFrame()
        dashboardPulseOrigin.value = origin
        dashboardPulseId.value += 1
        dashboardPulseIssued = true
        return
      }
      await nextFrame()
    }
  }
  finally {
    dashboardPulseScheduled = false
  }
}

// ---------------------------------------------------------------------------
// v1.2.8 单实例地球交接
// 全程只有一个 cobe 引擎（NodeEarthGlobe）。它的 DOM 由下方 Teleport 在三个
// 宿主之间迁移：intro 槽位（封面内）→ 飞行壳（fixed，transform 过渡）→
// dashboard 槽位（NodeGeneralCards 内）。Teleport 目标变化时 Vue 移动同一个
// DOM 子树，canvas 与 WebGL 上下文原样保留，相位、拖拽状态全程连续。
// ---------------------------------------------------------------------------
type GlobePhase = 'intro-stage' | 'flight' | 'slot' | 'none'
const globeRef = ref<InstanceType<typeof NodeEarthGlobe> | null>(null)
const globePhase = ref<GlobePhase>('none')
const shellGlobeParked = ref(false)
const suppressMarkerIntro = ref(false)
let suppressMarkerIntroTimer: ReturnType<typeof window.setTimeout> | null = null
let pendingShellEndHandler: (() => void) | null = null

function clearSuppressMarkerIntroTimer() {
  if (suppressMarkerIntroTimer !== null) {
    window.clearTimeout(suppressMarkerIntroTimer)
    suppressMarkerIntroTimer = null
  }
}

function clearPendingShellEndHandler() {
  if (pendingShellEndHandler) {
    window.removeEventListener('leonetlab:theme-transition-end', pendingShellEndHandler)
    pendingShellEndHandler = null
  }
}

function releaseMarkerIntroSuppression() {
  clearSuppressMarkerIntroTimer()
  suppressMarkerIntro.value = false
}
const globeTeleportTarget = computed(() => {
  switch (globePhase.value) {
    case 'intro-stage':
    case 'flight':
      return '#lnl-globe-flight-shell'
    default:
      return shellGlobeParked.value ? '#lnl-globe-parking' : globeTargetSelector.value
  }
})
const globeVariant = computed(() => globePhase.value === 'slot' ? 'dashboard' : 'intro')

async function unparkGlobeToConnectedSlot(): Promise<void> {
  if (!shellGlobeParked.value)
    return
  if (!isEarthMode())
    return
  if (route.name !== 'home') {
    releaseMarkerIntroSuppression()
    return
  }
  const deadline = performance.now() + 1200
  while (performance.now() < deadline) {
    if (componentUnmounting)
      return
    await nextTick()
    const nextSlot = document.querySelector(globeTargetSelector.value)
    if (nextSlot && nextSlot.isConnected) {
      shellGlobeParked.value = false
      await nextTick()
      globeRef.value?.syncForShellSnapshot()
      if (document.documentElement.classList.contains('lnl-shell-morphing')) {
        if (pendingShellEndHandler) {
          window.removeEventListener('leonetlab:theme-transition-end', pendingShellEndHandler)
          pendingShellEndHandler = null
        }
        pendingShellEndHandler = () => {
          if (pendingShellEndHandler) {
            window.removeEventListener('leonetlab:theme-transition-end', pendingShellEndHandler)
            pendingShellEndHandler = null
          }
          releaseMarkerIntroSuppression()
          if (!componentUnmounting && globePhase.value === 'slot')
            void requestDashboardPulse('route')
        }
        window.addEventListener('leonetlab:theme-transition-end', pendingShellEndHandler, { once: true })
        clearSuppressMarkerIntroTimer()
        suppressMarkerIntroTimer = window.setTimeout(() => {
          if (pendingShellEndHandler) {
            window.removeEventListener('leonetlab:theme-transition-end', pendingShellEndHandler)
            pendingShellEndHandler = null
          }
          releaseMarkerIntroSuppression()
        }, 1050)
      }
      else {
        clearSuppressMarkerIntroTimer()
        suppressMarkerIntroTimer = window.setTimeout(releaseMarkerIntroSuppression, 120)
        void requestDashboardPulse('route')
      }
      return
    }
    await wait(16)
  }
  releaseMarkerIntroSuppression()
}

const unregisterShellSwapHooks = registerShellSwapHooks({
  async onBeforeSwap() {
    if (globePhase.value === 'slot') {
      clearSuppressMarkerIntroTimer()
      suppressMarkerIntro.value = true
      shellGlobeParked.value = true
      await nextTick()
    }
  },
  async onAfterSwap() {
    await unparkGlobeToConnectedSlot()
  },
})

interface FlightRect {
  top: number
  left: number
  width: number
  height: number
}
const flightShellVisible = ref(false)
const flightShellStyle = ref<Record<string, string>>({})
let flightSourceRect: FlightRect | null = null
let flightTargetRect: FlightRect | null = null

function isEarthMode(): boolean {
  return appStore.earthViewMode === 'earth' || appStore.earthViewMode === 'earth-stop'
}

function toFlightRect(rect: DOMRect): FlightRect {
  return { top: rect.top, left: rect.left, width: rect.width, height: rect.height }
}

function measureGlobeRects(): { source: FlightRect, target: FlightRect } | null {
  const sourceEl = document.querySelector('.lnl-intro-globe')
  const targetEl = document.querySelector(globeTargetSelector.value)
  if (!sourceEl || !targetEl)
    return null
  const source = sourceEl.getBoundingClientRect()
  const target = targetEl.getBoundingClientRect()
  if (source.width <= 0 || target.width <= 0)
    return null
  return { source: toFlightRect(source), target: toFlightRect(target) }
}

async function mountIntroGlobeStage(): Promise<boolean> {
  const deadline = performance.now() + 800
  let source: DOMRect | null = null
  while (!source && performance.now() < deadline) {
    if (componentUnmounting)
      return false
    const sourceEl = document.querySelector('.lnl-intro-globe')
    const candidate = sourceEl?.getBoundingClientRect()
    if (candidate && candidate.width > 0 && candidate.height > 0) {
      source = candidate
      break
    }
    await nextFrame()
  }
  if (componentUnmounting || !source)
    return false

  flightSourceRect = toFlightRect(source)
  flightShellStyle.value = {
    top: `${source.top}px`,
    left: `${source.left}px`,
    width: `${source.width}px`,
    height: `${source.height}px`,
    transform: 'none',
  }
  flightShellVisible.value = true
  await nextTick()
  globePhase.value = 'intro-stage'
  await nextTick()
  if (componentUnmounting)
    return false
  window.addEventListener('resize', handleHandoffResize)
  return true
}

function flightTransform(source: FlightRect, target: FlightRect): string {
  const dx = target.left - source.left
  const dy = target.top - source.top
  const scale = target.width / source.width
  return `translate3d(${dx}px, ${dy}px, 0) scale(${scale})`
}

// 引擎 DOM 已随 Teleport 进入飞行壳后，两帧再写入终点 transform，
// 保证过渡从源矩形干净起步。
async function startGlobeFlight(source: FlightRect, target: FlightRect) {
  if (componentUnmounting)
    return
  flightSourceRect = source
  flightTargetRect = target
  flightShellStyle.value = {
    top: `${source.top}px`,
    left: `${source.left}px`,
    width: `${source.width}px`,
    height: `${source.height}px`,
    transform: 'none',
  }
  globePhase.value = 'flight'
  await nextTick()
  // The first callback runs before paint, so wait for a second frame before
  // writing the destination. This guarantees that the source geometry reaches
  // the compositor without restoring the old synchronous layout flush.
  await nextFrame()
  await nextFrame()
  if (componentUnmounting || globePhase.value !== 'flight' || !flightSourceRect || !flightTargetRect)
    return
  flightShellStyle.value = {
    ...flightShellStyle.value,
    transform: flightTransform(flightSourceRect, flightTargetRect),
  }
}

// 飞行期间窗口尺寸变化时按 rAF 节流重测目标槽位（源矩形冻结），
// 让过渡终点跟随最新布局而不是失准到旧矩形。
function handleHandoffResize() {
  if (handoffResizeRaf)
    return
  handoffResizeRaf = window.requestAnimationFrame(() => {
    handoffResizeRaf = 0
    if (globePhase.value === 'intro-stage') {
      const sourceEl = document.querySelector('.lnl-intro-globe')
      if (!sourceEl)
        return
      const sourceRect = sourceEl.getBoundingClientRect()
      if (sourceRect.width <= 0)
        return
      flightSourceRect = toFlightRect(sourceRect)
      flightShellStyle.value = {
        top: `${sourceRect.top}px`,
        left: `${sourceRect.left}px`,
        width: `${sourceRect.width}px`,
        height: `${sourceRect.height}px`,
        transform: 'none',
      }
      return
    }
    if (globePhase.value !== 'flight' || !flightSourceRect)
      return
    const targetEl = document.querySelector(globeTargetSelector.value)
    if (!targetEl)
      return
    const rect = targetEl.getBoundingClientRect()
    if (rect.width <= 0)
      return
    flightTargetRect = toFlightRect(rect)
    flightShellStyle.value = {
      ...flightShellStyle.value,
      transform: flightTransform(flightSourceRect, flightTargetRect),
    }
  })
}

function stopHandoffResizeWatch() {
  window.removeEventListener('resize', handleHandoffResize)
  if (handoffResizeRaf) {
    window.cancelAnimationFrame(handoffResizeRaf)
    handoffResizeRaf = 0
  }
}

// 飞行壳 transform 过渡真实结束时收尾；只响应飞行壳自身的过渡，
// 并忽略取消 lnl-globe-stage-in 入场动画时 Chromium 派发的 0s 过渡结束事件。
function handleHandoffTransitionEnd(event: TransitionEvent) {
  const target = event.target as HTMLElement | null
  if (event.propertyName !== 'transform' || target?.id !== 'lnl-globe-flight-shell' || event.elapsedTime < 0.2)
    return
  handleIntroAfterLeave()
}

const pageTransitionProps = computed(() => motionReduced.value
  ? { css: false as const }
  : {
      enterActiveClass: 'lnl-page-enter-active',
      enterFromClass: 'lnl-page-enter-from',
      enterToClass: 'lnl-page-enter-to',
      leaveActiveClass: 'lnl-page-leave-active',
      leaveFromClass: 'lnl-page-leave-from',
      leaveToClass: 'lnl-page-leave-to',
      mode: 'out-in' as const,
    })

async function prepareInitialShell() {
  if (componentUnmounting || appShellMounted.value)
    return

  // A fresh managed setting always wins. If the public-settings request misses
  // the bounded launch window, the last successful cached value prevents cold
  // or slow connections (in both browser and installed PWA launches) from
  // randomly skipping the enabled intro. Late settings only update subsequent
  // launches and never overlay an already-visible dashboard.
  const introEnabled = managedIntroSetting.value
    ?? readCachedIntroSetting()
    ?? false
  const playIntro = introSessionEligible && introEnabled && !motionReduced.value
  appShellMounted.value = true
  resolveInitialShellDecision?.()
  resolveInitialShellDecision = null

  if (!playIntro)
    return

  introPhase.value = 'cover'
  appStore.introActive = true
  launchStartedAt = performance.now()
  await nextTick()
  if (componentUnmounting)
    return
  const stageMounted = await mountIntroGlobeStage()
  if (!stageMounted)
    globePhase.value = 'none'
}

function ensureInitialShell() {
  initialShellPromise ??= prepareInitialShell()
  return initialShellPromise
}

function handleReplayIntroRequest() {
  void replayIntro()
}

onMounted(async () => {
  window.addEventListener('komari-observatory:replay-intro', handleReplayIntroRequest)
  try {
    // 首页视觉块只做后台预取，不再阻塞首访封面出现；双壳层组件同步预热，
    // 确保 Warm Paper Editorial 模式下开场交接目标槽位及时就绪。
    void Promise.allSettled([
      import('@/views/HomeView.vue'),
      import('@/components/NodeCard.vue'),
      import('@/components/NodeGeneralCards.vue'),
      import('@/shells/editorial/EditorialHomeView.vue'),
      import('@/shells/editorial/EditorialHeader.vue'),
      import('@/shells/editorial/EditorialFooter.vue'),
      import('@/shells/editorial/EditorialNodeCard.vue'),
    ])
    const initialization = initApp(ensureInitialShell).catch(async (error) => {
      console.error('[App] Initialization failed:', error)
      await ensureInitialShell()
    })
    await Promise.race([
      initialShellDecision,
      wait(INITIAL_SHELL_DECISION_TIMEOUT_MS).then(() => ensureInitialShell()),
    ])
    if (componentUnmounting)
      return

    if (introWillPlay.value) {
      // Intro follows its own visual timeline. Node/status data may arrive at any
      // point and updates the telemetry in place; it never extends the cover.
      await wait(Math.max(0, INTRO_VISUAL_DURATION_MS - (performance.now() - launchStartedAt)))
      if (componentUnmounting)
        return
      await finishIntro()
      void initialization
      return
    }

    await revealDashboardWithoutIntro()
    void initialization
  }
  catch (error) {
    if (componentUnmounting)
      return
    console.error('[App] Initialization failed:', error)
    await revealDashboardWithoutIntro()
  }
})

async function finishIntro() {
  if (componentUnmounting || introPhase.value !== 'cover')
    return
  introPhase.value = 'finishing'
  try {
    sessionStorage.setItem(INTRO_SESSION_KEY, 'seen')
  }
  catch {
    // Storage can be unavailable in strict privacy modes.
  }
  appShellMounted.value = true
  await nextTick()
  if (motionReduced.value) {
    handleIntroAfterLeave()
    return
  }
  // 只有 earth/earth-stop 模式存在交接目标槽位；其余模式封面纯淡出。
  let rects: { source: FlightRect, target: FlightRect } | null = null
  if (isEarthMode()) {
    const waitDeadline = performance.now() + INTRO_HANDOFF_TARGET_WAIT_MS
    while (!rects && performance.now() < waitDeadline) {
      if (componentUnmounting)
        return
      rects = measureGlobeRects()
      if (!rects)
        await nextFrame()
    }
  }
  if (componentUnmounting || introPhase.value !== 'finishing')
    return
  // Keep the cover and globe instance alive until the persistent stage lands.
  // The ripple and the FLIP transform start together with no empty wait.
  introHandoffReady.value = Boolean(rects)
  if (rects) {
    await nextTick()
    await startGlobeFlight(rects.source, rects.target)
    if (componentUnmounting || introPhase.value !== 'finishing')
      return
    window.addEventListener('transitionend', handleHandoffTransitionEnd)
    if (introFinalizeTimer !== null)
      window.clearTimeout(introFinalizeTimer)
    introFinalizeTimer = window.setTimeout(handleIntroAfterLeave, INTRO_HANDOFF_FALLBACK_MS)
  }
  else {
    introFinalizeTimer = window.setTimeout(handleIntroAfterLeave, INTRO_FADE_FALLBACK_MS)
  }
}

function scheduleDashboardReveal() {
  if (componentUnmounting)
    return
  if (introRevealTimer !== null) {
    window.clearTimeout(introRevealTimer)
    introRevealTimer = null
  }
  if (!motionReduced.value) {
    introRevealActive.value = true
    introRevealTimer = window.setTimeout(() => {
      introRevealActive.value = false
    }, 680)
  }
  else {
    introRevealActive.value = false
  }

  if (ambientStartTimer !== null)
    window.clearTimeout(ambientStartTimer)
  ambientStartTimer = window.setTimeout(() => {
    void nextFrame().then(() => {
      if (!componentUnmounting)
        ambientAnimationReady.value = true
    })
  }, 260)
}

async function revealDashboardWithoutIntro() {
  if (componentUnmounting)
    return
  introPhase.value = 'settled'
  introHandoffReady.value = false
  appStore.introActive = false
  globePhase.value = 'none'
  flightShellVisible.value = false
  appShellMounted.value = true
  await nextTick()
  if (componentUnmounting)
    return
  scheduleDashboardReveal()
}

function handleIntroAfterLeave() {
  if (componentUnmounting || introPhase.value !== 'finishing')
    return
  stopHandoffResizeWatch()
  window.removeEventListener('transitionend', handleHandoffTransitionEnd)
  if (introFinalizeTimer !== null) {
    window.clearTimeout(introFinalizeTimer)
    introFinalizeTimer = null
  }
  if (globePhase.value === 'flight') {
    // 引擎迁入 dashboard 槽位（槽位自挂载起即在 DOM 中），迁移完成后撤壳。
    globePhase.value = 'slot'
    void requestDashboardPulse('landing')
    void nextTick(() => {
      flightShellVisible.value = false
      flightSourceRect = null
      flightTargetRect = null
    })
  }
  else if (globePhase.value === 'intro-stage') {
    // 回退路径：无交接目标，引擎随封面淡出后销毁。
    globePhase.value = 'none'
    flightShellVisible.value = false
  }
  introPhase.value = 'settled'
  introHandoffReady.value = false
  appStore.introActive = false
  appShellMounted.value = true
  // 交接飞行结束后再卸载封面，地球引擎在此之前一直保持旋转。
  scheduleDashboardReveal()
}

async function replayIntro() {
  if (componentUnmounting || introWillPlay.value || motionReduced.value || introFinalizeTimer !== null)
    return
  if (introRevealTimer !== null) {
    window.clearTimeout(introRevealTimer)
    introRevealTimer = null
  }
  if (ambientStartTimer !== null) {
    window.clearTimeout(ambientStartTimer)
    ambientStartTimer = null
  }
  introRevealActive.value = false
  introHandoffReady.value = false
  shellGlobeParked.value = false
  introPhase.value = 'cover'
  appStore.introActive = true
  launchStartedAt = performance.now()
  await nextTick()
  if (componentUnmounting || introPhase.value !== 'cover')
    return
  const stageMounted = await mountIntroGlobeStage()
  if (!stageMounted && globePhase.value === 'intro-stage')
    globePhase.value = 'none'
  await wait(Math.max(0, INTRO_VISUAL_DURATION_MS - (performance.now() - launchStartedAt)))
  if (componentUnmounting || introPhase.value !== 'cover')
    return
  await finishIntro()
}

// 非首访 / 减少动态 / intro 回退 / 详情直达返回首页：无飞行过程，地球引擎直接在
// dashboard 槽位挂载；若后台延迟配置关闭地球模式则立即释放槽位与 WebGL。
let slotMountRunId = 0
watch(
  [appShellMounted, globePhase, introWillPlay, () => route.name, () => appStore.earthViewMode, globeTargetSelector],
  async ([shell, phase, willPlay, currentRoute]) => {
    const runId = ++slotMountRunId
    if (componentUnmounting)
      return
    if (!isEarthMode()) {
      if (phase === 'slot') {
        globePhase.value = 'none'
        shellGlobeParked.value = false
        flightShellVisible.value = false
      }
      return
    }
    if (phase !== 'none' || !shell || willPlay || showLaunch.value || currentRoute !== 'home')
      return
    await nextTick()
    const deadline = performance.now() + 2000
    while (globePhase.value === 'none' && performance.now() < deadline) {
      if (runId !== slotMountRunId || componentUnmounting || route.name !== 'home' || !isEarthMode())
        return
      if (document.querySelector(globeTargetSelector.value)) {
        globePhase.value = 'slot'
        void requestDashboardPulse('landing')
        return
      }
      await nextFrame()
    }
  },
  { immediate: true, flush: 'post' },
)

function handleGlobalShortcuts(event: KeyboardEvent) {
  if (event.metaKey || event.ctrlKey || event.altKey || appStore.introActive)
    return
  if (isEditableElement(event.target))
    return
  if (event.key === '?' || (event.key === '/' && event.shiftKey)) {
    if (!shortcutHelpOpen.value && isOverlayBlockingShortcuts())
      return
    event.preventDefault()
    shortcutHelpOpen.value = !shortcutHelpOpen.value
    return
  }
  if (isOverlayBlockingShortcuts())
    return
  const key = event.key.toLowerCase()
  if (key === 'r') {
    event.preventDefault()
    const manager = getInitManager()
    if (manager) {
      void manager.refreshNow()
      announce('正在刷新节点状态')
    }
    return
  }
  if (key === 'v' && route.name === 'home') {
    event.preventDefault()
    const next = appStore.nodeViewMode === 'card' ? 'list' : 'card'
    appStore.nodeViewMode = next
    announce(next === 'card' ? '已切换为卡片视图' : '已切换为列表视图')
  }
}

function handleOpenShortcutHelp() {
  shortcutHelpOpen.value = true
}

onMounted(() => {
  window.addEventListener('keydown', handleGlobalShortcuts)
  window.addEventListener('komari-observatory:open-shortcuts', handleOpenShortcutHelp)
})

watch(() => router.currentRoute.value.fullPath, () => {
  if (shortcutHelpOpen.value)
    shortcutHelpOpen.value = false
})

watch(() => route.name, (nextRoute, previousRoute) => {
  if (nextRoute !== 'home' || !previousRoute || previousRoute === 'home')
    return
  if (shellGlobeParked.value && isEarthMode()) {
    void unparkGlobeToConnectedSlot()
    return
  }
  void requestDashboardPulse('route')
})

watch(motionReduced, (reduced) => {
  if (!reduced)
    return
  if (introPhase.value === 'cover')
    void finishIntro()
  else if (introPhase.value === 'finishing')
    handleIntroAfterLeave()
})

onUnmounted(() => {
  unregisterShellSwapHooks()
  clearPendingShellEndHandler()
  clearSuppressMarkerIntroTimer()
  componentUnmounting = true
  pendingFrameResolvers.forEach((resolve, frame) => {
    window.cancelAnimationFrame(frame)
    resolve()
  })
  pendingFrameResolvers.clear()
  pendingWaitResolvers.forEach((resolve, timer) => {
    window.clearTimeout(timer)
    resolve()
  })
  pendingWaitResolvers.clear()
  appStore.introActive = false
  stopHandoffResizeWatch()
  window.removeEventListener('keydown', handleGlobalShortcuts)
  window.removeEventListener('komari-observatory:open-shortcuts', handleOpenShortcutHelp)
  window.removeEventListener('komari-observatory:replay-intro', handleReplayIntroRequest)
  window.removeEventListener('transitionend', handleHandoffTransitionEnd)
  if (introFinalizeTimer !== null)
    window.clearTimeout(introFinalizeTimer)
  if (introRevealTimer !== null)
    window.clearTimeout(introRevealTimer)
  if (ambientStartTimer !== null)
    window.clearTimeout(ambientStartTimer)
  clearSuppressMarkerIntroTimer()
  destroyInitManager()
})
</script>

<template>
  <Provider>
    <Background
      v-if="appShellMounted && (!appStore.isEditorial || (appStore.backgroundEnabled && Boolean(appStore.currentBackgroundUrl)))"
      :paused="!ambientAnimationReady"
    />
    <LoadingCover
      v-if="showLaunch"
      :class="introLeaving ? 'lnl-intro-exit-leave-active lnl-intro-exit-leave-to' : ''"
      :handoff-ready="introHandoffReady"
      @skip="finishIntro"
    />
    <div
      id="lnl-globe-parking"
      class="invisible pointer-events-none fixed -left-[9999px] -top-[9999px] h-[360px] w-[360px] overflow-hidden opacity-0"
      aria-hidden="true"
    />
    <!-- The one COBE engine stays in a persistent fixed stage from the
         intro's first frame through landing. Teleport moves the identical
         canvas into the dashboard only after both rectangles match. -->
    <Teleport v-if="globePhase !== 'none'" :to="globeTeleportTarget">
      <NodeEarthGlobe
        ref="globeRef"
        :variant="globeVariant"
        :interactive="globePhase === 'slot' && !shellGlobeParked"
        :show-markers="globePhase === 'slot' && !shellGlobeParked"
        :show-status="globePhase === 'slot' && !shellGlobeParked"
        :motion="globePhase === 'slot' ? undefined : 'auto'"
        :intro-releasing="introLeaving && globePhase !== 'slot'"
        :handoff-active="globePhase === 'intro-stage' || globePhase === 'flight'"
        :dashboard-pulse-id="dashboardPulseId"
        :dashboard-pulse-origin="dashboardPulseOrigin"
        :suppress-marker-intro="suppressMarkerIntro"
      />
    </Teleport>
    <div
      v-if="flightShellVisible"
      id="lnl-globe-flight-shell"
      :class="{
        'is-intro-stage': globePhase === 'intro-stage',
        'is-flight': globePhase === 'flight',
      }"
      :style="flightShellStyle"
      aria-hidden="true"
    />
    <a v-if="appShellMounted && introComplete" href="#main-content" class="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[200] focus:rounded-lg focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-foreground focus:shadow-lg focus:ring-2 focus:ring-ring">
      跳至主内容
    </a>
    <div class="sr-only" role="status" aria-live="polite" aria-atomic="true">
      {{ announcement }}
    </div>
    <EditorialHeader v-if="appShellMounted && appStore.isEditorial" :inert="!introComplete" :class="{ 'lnl-reveal-header': introRevealActive, 'lnl-header-staged': !introComplete }" />
    <Header v-else-if="appShellMounted" :inert="!introComplete" :class="{ 'lnl-reveal-header': introRevealActive, 'lnl-header-staged': !introComplete }" />
    <main v-if="appShellMounted" id="main-content" tabindex="-1" class="flex-1 outline-none" :inert="!introComplete">
      <div
        class="lnl-shell mx-auto"
        :class="[
          appStore.isEditorial ? 'ed-shell max-w-[1520px]' : 'max-w-[1680px]',
          { 'lnl-intro-reveal': introRevealActive, 'lnl-intro-staged': !introComplete },
        ]"
      >
        <RouterView v-slot="{ Component }">
          <Transition v-bind="pageTransitionProps">
            <KeepAlive :include="['HomeView']">
              <component :is="Component" />
            </KeepAlive>
          </Transition>
        </RouterView>
      </div>
    </main>
    <VisitorInfoCard
      v-if="appShellMounted && footerReady && appStore.visitorInfoCardEnabled"
      :inert="!introComplete"
      :intro-complete="introComplete"
      :present-on-ready="true"
    />
    <EditorialFooter v-if="appShellMounted && footerReady && appStore.isEditorial" :inert="!introComplete" />
    <Footer v-else-if="appShellMounted && footerReady" :inert="!introComplete" />
    <AppearancePopover v-if="appShellMounted" :inert="!introComplete" />
    <ShortcutHelpDialog :open="shortcutHelpOpen" @close="shortcutHelpOpen = false" />
    <Toaster rich-colors close-button position="top-center" />
  </Provider>
</template>

<style>
/* Persistent intro/flight stage. The canvas is never removed between the
   cover and dashboard; only this compositor layer changes geometry. */
#lnl-globe-flight-shell {
  position: fixed;
  z-index: var(--lnl-z-globe-flight, 115);
  pointer-events: none;
  transform-origin: top left;
}

#lnl-globe-flight-shell.is-intro-stage,
#lnl-globe-flight-shell.is-flight {
  will-change: transform;
}

#lnl-globe-flight-shell.is-intro-stage {
  animation: lnl-globe-stage-in 760ms cubic-bezier(0.16, 1, 0.3, 1) both;
}

#lnl-globe-flight-shell.is-flight {
  animation: none;
  opacity: 1;
  transition: transform 1080ms cubic-bezier(0.2, 0.78, 0.2, 1);
}

#lnl-globe-flight-shell > .node-earth-globe {
  width: 100%;
  max-width: none;
}

@keyframes lnl-globe-stage-in {
  from {
    opacity: 0;
    transform: translate3d(-10px, 8px, 0) scale(0.94);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  #lnl-globe-flight-shell {
    animation: none;
    transition: none;
  }
}
</style>
