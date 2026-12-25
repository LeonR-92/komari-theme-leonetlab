import type { ColorPalette, CursorStyle, EditorialAccent, ThemeMode, UiStyle } from '@/stores/app'
import { computed, nextTick, ref } from 'vue'
import { useMotionPreference } from '@/composables/useMotionPreference'
import { preloadShell } from '@/shells/preload'
import {
  EDITORIAL_ACCENT_COLORS,
  EDITORIAL_THEME_COLORS,
  PALETTE_ACCENT_COLORS,
  PALETTE_THEME_COLORS,
  useAppStore,
} from '@/stores/app'
import { isMobileLike } from '@/utils/mobilePerf'

export interface ThemeOrigin {
  x: number
  y: number
  radius: number
}

export interface AppearanceChange {
  mode?: ThemeMode
  palette?: ColorPalette
  uiStyle?: UiStyle
  editorialAccent?: EditorialAccent
  cursor?: CursorStyle
  restore?: boolean
}

interface AppearanceTarget {
  mode: ThemeMode
  palette: ColorPalette
  uiStyle: UiStyle
  editorialAccent: EditorialAccent
  resolvedMode: 'light' | 'dark'
}

export interface ShellSwapHooks {
  onBeforeSwap: () => Promise<void> | void
  onAfterSwap: () => Promise<void> | void
}

export const THEME_REVEAL_DURATION_MS = 680
export const FALLBACK_THEME_COMMIT_MS = 610
export const SHELL_MORPH_DURATION_MS = 680
export const THEME_TRANSITION_FALLBACK_MS = THEME_REVEAL_DURATION_MS + 620
export const SHELL_MORPH_FALLBACK_MS = SHELL_MORPH_DURATION_MS + 620
const MAX_VT_NODE_SLOTS = 16

interface CapturedNodeVtSlots {
  kind: 'card' | 'row'
  slotsByUuid: Map<string, number>
}

let controllerInitialized = false
let shellSwapHooks: ShellSwapHooks | null = null

export function registerShellSwapHooks(hooks: ShellSwapHooks): () => void {
  shellSwapHooks = hooks
  return () => {
    if (shellSwapHooks === hooks)
      shellSwapHooks = null
  }
}

const transitionTimers = new Set<number>()
let themeCommitTimer: number | null = null
let themeFallbackTimer: number | null = null
let pendingAppearance: AppearanceChange | null = null
let queuedAppearance: AppearanceChange | null = null
let queuedThemeOrigin: ThemeOrigin | null = null
let activeViewTransition: ViewTransition | null = null
let transitionRun = 0
let transitionIntentId = 0
let settlingRun: number | null = null
let committedFallbackRun = 0

const appearancePanelOpen = ref(false)
const appearanceButton = ref<HTMLElement | null>(null)
const appearancePanel = ref<HTMLElement | null>(null)
const requestedAppearance = ref<AppearanceChange | null>(null)
const themeTransitionActive = ref(false)
const shellMorphActive = ref(false)
const themeTransition = ref<{
  target: 'light' | 'dark'
  palette: ColorPalette
  uiStyle: UiStyle
  color: string
  accent: string
  secondary: string
  phase: 'revealing' | 'settling'
  run: number
} | null>(null)

function scheduleTransitionTask(callback: () => void, delay: number): number {
  const timer = window.setTimeout(() => {
    transitionTimers.delete(timer)
    callback()
  }, delay)
  transitionTimers.add(timer)
  return timer
}

function clearTransitionTimers() {
  for (const timer of [themeCommitTimer, themeFallbackTimer]) {
    if (timer !== null) {
      window.clearTimeout(timer)
      transitionTimers.delete(timer)
    }
  }
  themeCommitTimer = null
  themeFallbackTimer = null
}

function resolveThemeOrigin(element?: Element | null): ThemeOrigin {
  const candidates: Array<Element | null | undefined> = [
    element,
    typeof document !== 'undefined' ? document.querySelector('[data-action="toggleAppearance"]') : null,
  ]
  let rect: DOMRect | null = null
  for (const candidate of candidates) {
    if (!candidate || !candidate.isConnected)
      continue
    const measured = candidate.getBoundingClientRect()
    if (measured.width > 0 || measured.height > 0) {
      rect = measured
      break
    }
  }
  const x = Math.min(window.innerWidth, Math.max(0, rect ? rect.left + rect.width / 2 : window.innerWidth))
  const y = Math.min(window.innerHeight, Math.max(0, rect ? rect.top + rect.height / 2 : 0))
  return {
    x,
    y,
    radius: Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y)),
  }
}

function writeThemeOrigin(origin: ThemeOrigin) {
  const root = document.documentElement
  root.style.setProperty('--theme-x', `${origin.x}px`)
  root.style.setProperty('--theme-y', `${origin.y}px`)
  root.style.setProperty('--theme-radius', `${Math.ceil(origin.radius)}px`)
}

function clearNodeVtSlots(): void {
  if (typeof document === 'undefined')
    return
  document
    .querySelectorAll<HTMLElement>('[data-vt-active-slot], [data-vt-node-card], [data-vt-node-row]')
    .forEach((element) => {
      if (element.style.viewTransitionName)
        element.style.removeProperty('view-transition-name')
      if ('vtActiveSlot' in element.dataset)
        delete element.dataset.vtActiveSlot
    })
}

function collectVisibleNodeVtSlots(): CapturedNodeVtSlots | null {
  if (typeof document === 'undefined' || typeof window === 'undefined')
    return null
  clearNodeVtSlots()

  const cardElements = Array.from(document.querySelectorAll<HTMLElement>('[data-vt-node-card]'))
    .filter(el => el.getClientRects().length > 0)
  const kind: 'card' | 'row' = cardElements.length > 0 ? 'card' : 'row'
  const candidates = kind === 'card'
    ? cardElements
    : Array.from(document.querySelectorAll<HTMLElement>('[data-vt-node-row]'))
        .filter(el => el.getClientRects().length > 0)

  if (candidates.length === 0)
    return null

  const viewportTop = isMobileLike ? 0 : -240
  const viewportBottom = isMobileLike ? window.innerHeight : window.innerHeight + 360
  const maxSlots = isMobileLike ? 4 : MAX_VT_NODE_SLOTS
  const nearViewport = candidates.filter((el) => {
    const rect = el.getBoundingClientRect()
    return rect.bottom >= viewportTop && rect.top <= viewportBottom
  })
  const selected = (nearViewport.length > 0 ? nearViewport : candidates).slice(0, maxSlots)

  const slotsByUuid = new Map<string, number>()
  selected.forEach((element) => {
    const uuid = (kind === 'card' ? element.dataset.vtNodeCard : element.dataset.vtNodeRow)?.trim()
    if (!uuid || slotsByUuid.has(uuid))
      return
    const slot = slotsByUuid.size
    slotsByUuid.set(uuid, slot)
    element.style.viewTransitionName = `lnl-node-${kind}-${slot}`
    element.dataset.vtActiveSlot = String(slot)
  })

  return slotsByUuid.size > 0 ? { kind, slotsByUuid } : null
}

async function applyMatchingNodeVtSlots(captured: CapturedNodeVtSlots | null): Promise<void> {
  if (typeof document === 'undefined' || !captured || captured.slotsByUuid.size === 0)
    return
  const attr = captured.kind === 'card' ? 'data-vt-node-card' : 'data-vt-node-row'

  for (let attempt = 0; attempt < 6; attempt++) {
    const elements = document.querySelectorAll<HTMLElement>(`[${attr}]`)
    const first = elements[0]
    if (first && first.getBoundingClientRect().height > 0)
      break
    await nextTick()
  }

  const matchedSlots = new Set<number>()
  document.querySelectorAll<HTMLElement>(`[${attr}]`).forEach((element) => {
    if (element.getClientRects().length === 0)
      return
    const uuid = (captured.kind === 'card' ? element.dataset.vtNodeCard : element.dataset.vtNodeRow)?.trim()
    if (!uuid)
      return
    const slot = captured.slotsByUuid.get(uuid)
    if (slot === undefined || matchedSlots.has(slot))
      return
    matchedSlots.add(slot)
    element.style.viewTransitionName = `lnl-node-${captured.kind}-${slot}`
    element.dataset.vtActiveSlot = String(slot)
  })
}

export function useAppearanceController() {
  const appStore = useAppStore()
  const { motionReduced } = useMotionPreference()

  const selectedMode = computed(() => requestedAppearance.value?.mode ?? (requestedAppearance.value?.restore ? appStore.defaultThemeMode : appStore.themeMode))
  const selectedPalette = computed(() => requestedAppearance.value?.palette ?? (requestedAppearance.value?.restore ? appStore.defaultColorPalette : appStore.colorPalette))
  const selectedUiStyle = computed(() => requestedAppearance.value?.uiStyle ?? (requestedAppearance.value?.restore ? appStore.defaultUiStyle : appStore.uiStyle))
  const selectedEditorialAccent = computed(() => requestedAppearance.value?.editorialAccent ?? (requestedAppearance.value?.restore ? appStore.defaultEditorialAccent : appStore.editorialAccent))
  const selectedCursor = computed(() => requestedAppearance.value?.cursor ?? (requestedAppearance.value?.restore ? appStore.defaultCursorStyle : appStore.cursorStyle))

  function resolveAppearanceTarget(change: AppearanceChange): AppearanceTarget {
    const mode = change.mode ?? (change.restore ? appStore.defaultThemeMode : appStore.themeMode)
    const palette = change.palette ?? (change.restore ? appStore.defaultColorPalette : appStore.colorPalette)
    const uiStyle = change.uiStyle ?? (change.restore ? appStore.defaultUiStyle : appStore.uiStyle)
    const editorialAccent = change.editorialAccent ?? (change.restore ? appStore.defaultEditorialAccent : appStore.editorialAccent)
    return {
      mode,
      palette,
      uiStyle,
      editorialAccent,
      resolvedMode: appStore.resolveThemeMode(mode),
    }
  }

  function commitPendingTheme() {
    if (!pendingAppearance)
      return
    const change = pendingAppearance
    pendingAppearance = null
    if (change.restore) {
      appStore.restoreAppearanceDefaults()
      return
    }
    if (change.mode)
      appStore.updateThemeMode(change.mode)
    if (change.palette)
      appStore.updateColorPalette(change.palette)
    if (change.uiStyle)
      appStore.updateUiStyle(change.uiStyle)
    if (change.editorialAccent)
      appStore.updateEditorialAccent(change.editorialAccent)
    if (change.cursor)
      appStore.updateCursorStyle(change.cursor)
  }

  function finishThemeTransition(run = transitionRun) {
    if (run !== transitionRun || (!themeTransitionActive.value && !shellMorphActive.value))
      return
    clearTransitionTimers()
    activeViewTransition = null
    themeTransitionActive.value = false
    shellMorphActive.value = false
    themeTransition.value = null
    const root = document.documentElement
    root.classList.remove('lnl-theme-transitioning', 'lnl-shell-morphing')
    clearNodeVtSlots()
    root.style.removeProperty('--theme-x')
    root.style.removeProperty('--theme-y')
    root.style.removeProperty('--theme-radius')
    window.dispatchEvent(new CustomEvent('leonetlab:theme-transition-end'))

    const queuedChange = queuedAppearance
    const queuedOrigin = queuedThemeOrigin
    queuedAppearance = null
    queuedThemeOrigin = null
    if (queuedChange) {
      queueMicrotask(() => {
        void startThemeTransition(queuedChange, queuedOrigin ?? resolveThemeOrigin())
      })
    }
    else {
      requestedAppearance.value = null
    }
  }

  async function settleThemeTransitionImmediately(run = transitionRun) {
    if (run !== transitionRun || settlingRun === run)
      return
    settlingRun = run
    try {
      if (queuedAppearance) {
        pendingAppearance = queuedAppearance
        queuedAppearance = null
        queuedThemeOrigin = null
      }
      const switchingShell = pendingAppearance !== null
        && resolveAppearanceTarget(pendingAppearance).uiStyle !== appStore.uiStyle
      if (switchingShell && shellSwapHooks)
        await shellSwapHooks.onBeforeSwap()
      commitPendingTheme()
      if (switchingShell && shellSwapHooks) {
        await nextTick()
        await nextTick()
        await shellSwapHooks.onAfterSwap()
      }
      activeViewTransition?.skipTransition()
      finishThemeTransition(run)
    }
    finally {
      if (settlingRun === run)
        settlingRun = null
    }
  }

  function beginThemeTransition(origin: ThemeOrigin, isShellMorph: boolean) {
    transitionRun += 1
    writeThemeOrigin(origin)
    themeTransitionActive.value = true
    shellMorphActive.value = isShellMorph
    document.documentElement.classList.add(isShellMorph ? 'lnl-shell-morphing' : 'lnl-theme-transitioning')
    window.dispatchEvent(new CustomEvent('leonetlab:theme-transition-start'))
  }

  async function commitFallbackRun(run: number, isShellMorph: boolean) {
    if (run !== transitionRun || committedFallbackRun === run)
      return
    committedFallbackRun = run
    if (isShellMorph && shellSwapHooks)
      await shellSwapHooks.onBeforeSwap()
    commitPendingTheme()
    if (isShellMorph && shellSwapHooks) {
      await nextTick()
      await nextTick()
      await shellSwapHooks.onAfterSwap()
    }
    if (run === transitionRun && themeTransition.value)
      themeTransition.value = { ...themeTransition.value, phase: 'settling' }
  }

  function startFallbackThemeTransition(change: AppearanceChange, target: AppearanceTarget, run: number, isShellMorph: boolean) {
    pendingAppearance = change
    const targetAccents = target.uiStyle === 'editorial'
      ? EDITORIAL_ACCENT_COLORS[target.editorialAccent][target.resolvedMode]
      : PALETTE_ACCENT_COLORS[target.palette][target.resolvedMode]
    const targetBg = target.uiStyle === 'editorial'
      ? (EDITORIAL_THEME_COLORS[target.editorialAccent]?.[target.resolvedMode] ?? EDITORIAL_THEME_COLORS.terracotta[target.resolvedMode])
      : PALETTE_THEME_COLORS[target.palette][target.resolvedMode]
    themeTransition.value = {
      target: target.resolvedMode,
      palette: target.palette,
      uiStyle: target.uiStyle,
      color: targetBg,
      accent: targetAccents.primary,
      secondary: targetAccents.secondary,
      phase: 'revealing',
      run,
    }
    themeCommitTimer = scheduleTransitionTask(() => {
      if (run !== transitionRun)
        return
      themeCommitTimer = null
      void commitFallbackRun(run, isShellMorph)
    }, isShellMorph ? 460 : FALLBACK_THEME_COMMIT_MS)
    themeFallbackTimer = scheduleTransitionTask(() => {
      if (run !== transitionRun)
        return
      themeFallbackTimer = null
      void settleThemeTransitionImmediately(run)
    }, isShellMorph ? SHELL_MORPH_FALLBACK_MS : THEME_TRANSITION_FALLBACK_MS)
  }

  async function startThemeTransition(change: AppearanceChange, origin: ThemeOrigin) {
    const intentId = ++transitionIntentId
    if (themeTransitionActive.value) {
      queuedAppearance = change
      queuedThemeOrigin = origin
      return
    }

    const target = resolveAppearanceTarget(change)
    const isShellMorph = target.uiStyle !== appStore.uiStyle
    const sameVisualState = !isShellMorph
      && target.resolvedMode === appStore.resolvedThemeMode
      && (target.uiStyle === 'editorial'
        ? target.editorialAccent === appStore.editorialAccent
        : target.palette === appStore.colorPalette)

    if (sameVisualState) {
      pendingAppearance = change
      commitPendingTheme()
      requestedAppearance.value = null
      return
    }

    if (isShellMorph) {
      try {
        await preloadShell(target.uiStyle)
      }
      catch {
        // Fallback to direct render if preload hiccups; commit still runs safely.
      }
      if (intentId !== transitionIntentId || themeTransitionActive.value)
        return
    }

    if (motionReduced.value || document.visibilityState === 'hidden') {
      pendingAppearance = change
      if (isShellMorph && shellSwapHooks)
        await shellSwapHooks.onBeforeSwap()
      commitPendingTheme()
      if (isShellMorph && shellSwapHooks) {
        await nextTick()
        await nextTick()
        await shellSwapHooks.onAfterSwap()
      }
      requestedAppearance.value = null
      return
    }

    beginThemeTransition(origin, isShellMorph)
    const run = transitionRun
    const capturedNodeSlots = isShellMorph ? collectVisibleNodeVtSlots() : null
    const transitionDocument = document as Document & {
      startViewTransition?: Document['startViewTransition']
    }
    if (typeof transitionDocument.startViewTransition === 'function') {
      pendingAppearance = change
      try {
        const transition = transitionDocument.startViewTransition(async () => {
          if (run !== transitionRun || !themeTransitionActive.value)
            return
          if (isShellMorph && shellSwapHooks)
            await shellSwapHooks.onBeforeSwap()
          commitPendingTheme()
          await nextTick()
          if (isShellMorph) {
            if (shellSwapHooks)
              await shellSwapHooks.onAfterSwap()
            if (run !== transitionRun || !themeTransitionActive.value)
              return
            await applyMatchingNodeVtSlots(capturedNodeSlots)
          }
        })
        activeViewTransition = transition
        void transition.updateCallbackDone.catch(() => {})
        function armFallbackTimer(delay: number) {
          if (themeFallbackTimer !== null) {
            window.clearTimeout(themeFallbackTimer)
            transitionTimers.delete(themeFallbackTimer)
          }
          themeFallbackTimer = scheduleTransitionTask(() => {
            if (run !== transitionRun)
              return
            themeFallbackTimer = null
            void settleThemeTransitionImmediately(run)
          }, delay)
        }
        armFallbackTimer(isShellMorph ? SHELL_MORPH_FALLBACK_MS : THEME_TRANSITION_FALLBACK_MS)
        void transition.ready.then(() => {
          if (run !== transitionRun || !themeTransitionActive.value)
            return
          const morphDuration = isMobileLike ? 440 : SHELL_MORPH_DURATION_MS
          armFallbackTimer((isShellMorph ? morphDuration : THEME_REVEAL_DURATION_MS) + 520)
        }, () => {})
        void transition.finished.then(
          () => finishThemeTransition(run),
          () => void settleThemeTransitionImmediately(run),
        )
        return
      }
      catch {
        clearNodeVtSlots()
        activeViewTransition = null
      }
    }
    else if (capturedNodeSlots) {
      clearNodeVtSlots()
    }

    startFallbackThemeTransition(change, target, run, isShellMorph)
  }

  function handleThemeWipeAnimationEnd(event: AnimationEvent) {
    if (!(event.target instanceof HTMLElement) || event.target !== event.currentTarget || Number(event.target.dataset.themeRun) !== transitionRun)
      return
    if (event.animationName.startsWith('lnl-theme-fallback-reveal')) {
      if (themeCommitTimer !== null) {
        window.clearTimeout(themeCommitTimer)
        transitionTimers.delete(themeCommitTimer)
        themeCommitTimer = null
      }
      const switchingShell = pendingAppearance !== null
        && resolveAppearanceTarget(pendingAppearance).uiStyle !== appStore.uiStyle
      void commitFallbackRun(transitionRun, switchingShell)
      return
    }
    if (event.animationName.startsWith('lnl-theme-fallback-settle'))
      finishThemeTransition()
  }

  function requestAppearance(change: AppearanceChange) {
    const base = requestedAppearance.value?.restore ? {} : requestedAppearance.value
    const intent: AppearanceChange = change.restore ? { restore: true } : { ...base, ...change }
    requestedAppearance.value = intent
    const origin = resolveThemeOrigin(appearanceButton.value)
    if (themeTransitionActive.value) {
      queuedAppearance = intent
      queuedThemeOrigin = origin
      return
    }
    void startThemeTransition(intent, origin)
  }

  function registerAppearanceButton(element: Element | null) {
    if (element instanceof HTMLElement)
      appearanceButton.value = element
  }

  function closeAppearancePanel(returnFocus = false) {
    appearancePanelOpen.value = false
    if (returnFocus)
      appearanceButton.value?.focus({ preventScroll: true })
  }

  async function toggleAppearancePanel(originElement?: Element | null) {
    if (originElement instanceof HTMLElement)
      appearanceButton.value = originElement
    appearancePanelOpen.value = !appearancePanelOpen.value
    if (appearancePanelOpen.value) {
      warmTargetShell(appStore.isEditorial ? 'observatory' : 'editorial')
      await nextTick()
      if (appearancePanelOpen.value) {
        const initialFocus = appearancePanel.value?.querySelector<HTMLElement>('button[data-theme-mode][aria-pressed="true"]')
          ?? appearancePanel.value?.querySelector<HTMLElement>('button[aria-pressed="true"]')
        initialFocus?.focus({ preventScroll: true })
      }
    }
  }

  function selectCursor(style: CursorStyle) {
    if (requestedAppearance.value && !requestedAppearance.value.restore)
      requestedAppearance.value = { ...requestedAppearance.value, cursor: style }
    if (queuedAppearance && !queuedAppearance.restore)
      queuedAppearance = { ...queuedAppearance, cursor: style }
    if (pendingAppearance && !pendingAppearance.restore)
      pendingAppearance = { ...pendingAppearance, cursor: style }
    appStore.updateCursorStyle(style)
  }

  function restoreAppearance() {
    requestAppearance({ restore: true })
  }

  function warmTargetShell(style: UiStyle) {
    void preloadShell(style)
  }

  function cleanupAppearanceTimers() {
    transitionTimers.forEach(timer => window.clearTimeout(timer))
    transitionTimers.clear()
    void settleThemeTransitionImmediately()
    controllerInitialized = false
  }

  if (!controllerInitialized && typeof document !== 'undefined')
    controllerInitialized = true

  return {
    appearancePanelOpen,
    appearanceButton,
    appearancePanel,
    themeTransition,
    themeTransitionActive,
    shellMorphActive,
    selectedMode,
    selectedPalette,
    selectedUiStyle,
    selectedEditorialAccent,
    selectedCursor,
    requestAppearance,
    registerAppearanceButton,
    toggleAppearancePanel,
    closeAppearancePanel,
    selectCursor,
    restoreAppearance,
    warmTargetShell,
    handleThemeWipeAnimationEnd,
    settleThemeTransitionImmediately,
    cleanupAppearanceTimers,
  }
}
