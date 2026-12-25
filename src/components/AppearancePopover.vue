<script setup lang="ts">
import type { ColorPalette, CursorStyle, EditorialAccent, ThemeMode, UiStyle } from '@/stores/app'
import { Icon } from '@iconify/vue'
import { computed, onMounted, onUnmounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useAppearanceController } from '@/composables/useAppearanceController'
import { useMotionPreference } from '@/composables/useMotionPreference'
import { EDITORIAL_ACCENT_COLORS, EDITORIAL_THEME_COLORS, PALETTE_ACCENT_COLORS, useAppStore } from '@/stores/app'

const appStore = useAppStore()
const route = useRoute()
const { motionReduced } = useMotionPreference()
const {
  appearancePanelOpen,
  appearanceButton,
  appearancePanel,
  themeTransition,
  selectedMode,
  selectedPalette,
  selectedUiStyle,
  selectedEditorialAccent,
  selectedCursor,
  requestAppearance,
  closeAppearancePanel,
  selectCursor,
  restoreAppearance,
  warmTargetShell,
  handleThemeWipeAnimationEnd,
  settleThemeTransitionImmediately,
  cleanupAppearanceTimers,
} = useAppearanceController()

const introReplayAvailable = computed(() =>
  appStore.introAnimationEnabled && !motionReduced.value,
)

function replayIntro() {
  closeAppearancePanel(false)
  window.dispatchEvent(new CustomEvent('komari-observatory:replay-intro'))
}

const uiStyleOptions: Array<{ value: UiStyle, label: string }> = [
  { value: 'observatory', label: '观测台' },
  { value: 'editorial', label: '暖纸志' },
]

const themeModeOptions: Array<{ value: ThemeMode, label: string, icon: string }> = [
  { value: 'system', label: '自动', icon: 'icon-park-outline:dark-mode' },
  { value: 'light', label: '浅色', icon: 'icon-park-outline:sun-one' },
  { value: 'dark', label: '深色', icon: 'icon-park-outline:moon' },
]

const paletteDefs: Array<{ value: ColorPalette, label: string }> = [
  { value: 'emerald', label: '观测翠绿' },
  { value: 'aurora', label: '极光青' },
  { value: 'cobalt', label: '深空蓝' },
  { value: 'amber', label: '琥珀金' },
  { value: 'violet', label: '星云紫' },
  { value: 'crimson', label: '赤道绯' },
  { value: 'glacier', label: '冰川青' },
  { value: 'graphite', label: '曜石灰' },
]

const editorialAccentDefs: Array<{ value: EditorialAccent, label: string }> = [
  { value: 'terracotta', label: '陶土暖纸' },
  { value: 'sage', label: '松烟青纸' },
  { value: 'slate', label: '青石墨纸' },
  { value: 'amber', label: '琥珀古籍' },
  { value: 'plum', label: '梅染宣纸' },
  { value: 'crimson', label: '朱砂印笺' },
]

const paletteOptions = computed(() => {
  const mode = appStore.isDark ? 'dark' : 'light'
  return paletteDefs.map((item) => {
    const accents = PALETTE_ACCENT_COLORS[item.value][mode]
    return {
      ...item,
      color: accents.primary,
      secondary: accents.secondary,
    }
  })
})

const editorialAccentOptions = computed(() => {
  const mode = appStore.isDark ? 'dark' : 'light'
  return editorialAccentDefs.map((item) => {
    const accents = EDITORIAL_ACCENT_COLORS[item.value][mode]
    return {
      ...item,
      color: accents.primary,
      secondary: accents.secondary,
      paper: EDITORIAL_THEME_COLORS[item.value][mode],
    }
  })
})

const cursorOptions: Array<{ value: CursorStyle, label: string }> = [
  { value: 'native', label: '系统指针' },
  { value: 'halo', label: '光环指针' },
]

const selectedUiStyleIndex = computed(() =>
  Math.max(0, uiStyleOptions.findIndex(option => option.value === selectedUiStyle.value)),
)
const selectedModeIndex = computed(() =>
  Math.max(0, themeModeOptions.findIndex(option => option.value === selectedMode.value)),
)
const selectedCursorIndex = computed(() =>
  Math.max(0, cursorOptions.findIndex(option => option.value === selectedCursor.value)),
)
const selectedPaletteIndex = computed(() =>
  Math.max(0, paletteOptions.value.findIndex(option => option.value === selectedPalette.value)),
)
const selectedEditorialAccentIndex = computed(() =>
  Math.max(0, editorialAccentOptions.value.findIndex(option => option.value === selectedEditorialAccent.value)),
)

function isEventWithinElement(event: PointerEvent, element: HTMLElement | null): boolean {
  if (!element)
    return false
  const path = typeof event.composedPath === 'function' ? event.composedPath() : []
  if (path.includes(element))
    return true
  if (event.target instanceof Node && element.contains(event.target))
    return true
  if (Number.isFinite(event.clientX) && Number.isFinite(event.clientY) && (event.clientX !== 0 || event.clientY !== 0)) {
    const rect = element.getBoundingClientRect()
    if (
      rect.width > 0
      && rect.height > 0
      && event.clientX >= rect.left - 2
      && event.clientX <= rect.right + 2
      && event.clientY >= rect.top - 2
      && event.clientY <= rect.bottom + 2
    ) {
      return true
    }
  }
  return false
}

function handleDocumentPointerDown(event: PointerEvent) {
  if (!appearancePanelOpen.value)
    return
  const target = event.target instanceof Element ? event.target : null
  if (
    target?.closest('.lnl-appearance-panel')
    || target?.closest('[data-action="toggleAppearance"]')
    || isEventWithinElement(event, appearancePanel.value)
    || isEventWithinElement(event, appearanceButton.value)
  ) {
    return
  }
  closeAppearancePanel()
}

function getPanelFocusableElements(): HTMLElement[] {
  const panel = appearancePanel.value
  if (!panel)
    return []
  return Array.from(
    panel.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ).filter(el => el.offsetParent !== null)
}

function handleDocumentKeydown(event: KeyboardEvent) {
  if (!appearancePanelOpen.value)
    return
  if (event.key === 'Escape') {
    if (event.defaultPrevented || document.querySelector('[role="dialog"][data-state="open"]'))
      return
    event.preventDefault()
    event.stopImmediatePropagation()
    closeAppearancePanel(true)
    return
  }
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
    const active = document.activeElement as HTMLElement | null
    const fieldset = active?.closest('fieldset')
    if (active && fieldset && appearancePanel.value?.contains(fieldset)) {
      const buttons = Array.from(fieldset.querySelectorAll<HTMLButtonElement>('button:not([disabled])')).filter(el => el.offsetParent !== null)
      const index = buttons.indexOf(active as HTMLButtonElement)
      if (index !== -1 && buttons.length > 1) {
        event.preventDefault()
        const isGrid = Boolean(active.closest('.lnl-palette-grid'))
        const cols = isGrid ? 2 : buttons.length
        let nextIndex = index
        if (event.key === 'ArrowRight')
          nextIndex = (index + 1) % buttons.length
        else if (event.key === 'ArrowLeft')
          nextIndex = (index - 1 + buttons.length) % buttons.length
        else if (event.key === 'ArrowDown')
          nextIndex = (index + cols) % buttons.length
        else if (event.key === 'ArrowUp')
          nextIndex = (index - cols + buttons.length) % buttons.length
        buttons[nextIndex]?.focus({ preventScroll: true })
        return
      }
    }
  }
  if (event.key === 'Tab') {
    const focusables = getPanelFocusableElements()
    if (!focusables.length)
      return
    const first = focusables[0]!
    const last = focusables.at(-1)!
    const active = document.activeElement as HTMLElement | null
    if (!active || !appearancePanel.value?.contains(active)) {
      event.preventDefault()
      ;(event.shiftKey ? last : first).focus()
      return
    }
    if (event.shiftKey && active === first) {
      event.preventDefault()
      last.focus()
    }
    else if (!event.shiftKey && active === last) {
      event.preventDefault()
      first.focus()
    }
  }
}

function handleVisibilityChange() {
  if (document.visibilityState === 'hidden')
    void settleThemeTransitionImmediately()
}

onMounted(() => {
  document.addEventListener('visibilitychange', handleVisibilityChange)
  document.addEventListener('pointerdown', handleDocumentPointerDown)
  document.addEventListener('keydown', handleDocumentKeydown)
})

watch(motionReduced, reduced => reduced && void settleThemeTransitionImmediately())
watch(() => route.fullPath, () => {
  if (appearancePanelOpen.value)
    closeAppearancePanel(false)
})

onUnmounted(() => {
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  document.removeEventListener('pointerdown', handleDocumentPointerDown)
  document.removeEventListener('keydown', handleDocumentKeydown)
  cleanupAppearanceTimers()
})
</script>

<template>
  <Teleport to="body">
    <Transition name="lnl-cache-panel" :css="!motionReduced">
      <section
        v-if="appearancePanelOpen"
        id="lnl-appearance-panel"
        ref="appearancePanel"
        class="lnl-appearance-panel"
        :class="{
          'is-motion-reduced': motionReduced,
          'is-editorial': appStore.isEditorial,
        }"
        role="dialog"
        aria-label="外观设置"
      >
        <header>
          <div><span>APPEARANCE</span><strong>外观设置</strong></div>
          <button type="button" class="lnl-appearance-close" aria-label="关闭外观设置" @click="closeAppearancePanel(true)">
            <Icon icon="lucide:x" :width="15" :height="15" aria-hidden="true" />
          </button>
        </header>

        <fieldset>
          <legend>界面风格</legend>
          <div
            class="lnl-appearance-segments is-two-col"
            :style="{ '--segment-index': selectedUiStyleIndex, '--segment-count': uiStyleOptions.length }"
          >
            <button
              v-for="option in uiStyleOptions"
              :key="option.value"
              type="button"
              :data-ui-style="option.value"
              :class="{ active: selectedUiStyle === option.value }"
              :aria-pressed="selectedUiStyle === option.value"
              @pointerenter="warmTargetShell(option.value)"
              @focus="warmTargetShell(option.value)"
              @click="requestAppearance({ uiStyle: option.value })"
            >
              {{ option.label }}
            </button>
          </div>
        </fieldset>

        <fieldset>
          <legend>亮度</legend>
          <div
            class="lnl-appearance-segments"
            :style="{ '--segment-index': selectedModeIndex, '--segment-count': themeModeOptions.length }"
          >
            <button
              v-for="option in themeModeOptions"
              :key="option.value"
              type="button"
              :data-theme-mode="option.value"
              :class="{ active: selectedMode === option.value }"
              :aria-pressed="selectedMode === option.value"
              @click="requestAppearance({ mode: option.value })"
            >
              <Icon :icon="option.icon" :width="15" :height="15" />
              {{ option.label }}
            </button>
          </div>
        </fieldset>

        <fieldset v-if="selectedUiStyle === 'editorial'">
          <legend>纸墨配色</legend>
          <div
            class="lnl-palette-grid is-editorial-accents"
            :style="{
              '--palette-col': selectedEditorialAccentIndex % 2,
              '--palette-row': Math.floor(selectedEditorialAccentIndex / 2),
              '--palette-rows': Math.ceil(editorialAccentOptions.length / 2),
            }"
          >
            <span class="lnl-palette-thumb" aria-hidden="true" />
            <button
              v-for="option in editorialAccentOptions"
              :key="option.value"
              type="button"
              :data-editorial-accent="option.value"
              :class="{ active: selectedEditorialAccent === option.value }"
              :aria-pressed="selectedEditorialAccent === option.value"
              @click="requestAppearance({ editorialAccent: option.value })"
            >
              <i :style="{ '--swatch': option.color, '--swatch-secondary': option.secondary, '--swatch-paper': option.paper }" />
              <span>{{ option.label }}</span>
              <Icon
                icon="tabler:check"
                :width="14"
                :height="14"
                class="lnl-palette-check"
                :class="{ 'is-selected': selectedEditorialAccent === option.value }"
                aria-hidden="true"
              />
            </button>
          </div>
        </fieldset>

        <fieldset v-else>
          <legend>配色</legend>
          <div
            class="lnl-palette-grid"
            :style="{
              '--palette-col': selectedPaletteIndex % 2,
              '--palette-row': Math.floor(selectedPaletteIndex / 2),
              '--palette-rows': Math.ceil(paletteOptions.length / 2),
            }"
          >
            <span class="lnl-palette-thumb" aria-hidden="true" />
            <button
              v-for="option in paletteOptions"
              :key="option.value"
              type="button"
              :data-color-palette="option.value"
              :class="{ active: selectedPalette === option.value }"
              :aria-pressed="selectedPalette === option.value"
              @click="requestAppearance({ palette: option.value })"
            >
              <i :style="{ '--swatch': option.color, '--swatch-secondary': option.secondary }" />
              <span>{{ option.label }}</span>
              <Icon
                icon="tabler:check"
                :width="14"
                :height="14"
                class="lnl-palette-check"
                :class="{ 'is-selected': selectedPalette === option.value }"
                aria-hidden="true"
              />
            </button>
          </div>
        </fieldset>

        <fieldset>
          <legend>鼠标</legend>
          <div
            class="lnl-appearance-segments is-cursor"
            :style="{ '--segment-index': selectedCursorIndex, '--segment-count': cursorOptions.length }"
          >
            <button
              v-for="option in cursorOptions"
              :key="option.value"
              type="button"
              :data-cursor-style="option.value"
              :class="{ active: selectedCursor === option.value }"
              :aria-pressed="selectedCursor === option.value"
              @click="selectCursor(option.value)"
            >
              {{ option.label }}
            </button>
          </div>
        </fieldset>

        <div class="lnl-appearance-actions">
          <button
            v-if="introReplayAvailable"
            class="lnl-appearance-replay"
            type="button"
            @click="replayIntro"
          >
            <Icon icon="tabler:player-play" :width="15" :height="15" />
            重播开场
          </button>
          <button class="lnl-appearance-reset" type="button" @click="restoreAppearance">
            <Icon icon="tabler:restore" :width="15" :height="15" />
            恢复站点默认
          </button>
        </div>
      </section>
    </Transition>

    <div
      v-if="themeTransition"
      :key="themeTransition.run"
      :data-theme-run="themeTransition.run"
      class="lnl-theme-wipe"
      :class="[
        `to-${themeTransition.target}`,
        `is-${themeTransition.phase}`,
        { 'is-editorial-wipe': themeTransition.uiStyle === 'editorial' },
      ]"
      :style="{
        '--theme-target-color': themeTransition.color,
        '--theme-target-accent': themeTransition.accent,
        '--theme-target-secondary': themeTransition.secondary,
      }"
      aria-hidden="true"
      @animationend="handleThemeWipeAnimationEnd"
    />
  </Teleport>
</template>

<style scoped>
.lnl-appearance-panel {
  transform-origin: top right;
  position: fixed;
  z-index: var(--lnl-z-popover, 70);
  top: calc(var(--lnl-safe-top, env(safe-area-inset-top, 0px)) + 76px);
  right: max(18px, var(--lnl-safe-right, env(safe-area-inset-right, 0px)));
  width: min(
    332px,
    calc(
      100vw -
        max(
          24px,
          var(--lnl-safe-left, env(safe-area-inset-left, 0px)) + var(--lnl-safe-right, env(safe-area-inset-right, 0px))
        )
    )
  );
  max-height: calc(
    100dvh - var(--lnl-safe-top, env(safe-area-inset-top, 0px)) -
      var(--lnl-safe-bottom, env(safe-area-inset-bottom, 0px)) - 90px
  );
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 15px;
  border: 1px solid color-mix(in srgb, var(--lnl-green) 34%, var(--border));
  border-radius: var(--lnl-radius-card);
  background: color-mix(in srgb, var(--popover) 97%, var(--lnl-green) 3%);
  box-shadow: var(--lnl-shadow-card-hover);
  color: var(--foreground);
}

@media (max-width: 640px) {
  .lnl-appearance-panel {
    top: calc(var(--lnl-safe-top, env(safe-area-inset-top, 0px)) + 68px);
    right: max(12px, var(--lnl-safe-right, env(safe-area-inset-right, 0px)));
    max-height: calc(
      100dvh - var(--lnl-safe-top, env(safe-area-inset-top, 0px)) -
        var(--lnl-safe-bottom, env(safe-area-inset-bottom, 0px)) - 78px
    );
  }
}

.lnl-appearance-panel.is-editorial {
  border-color: var(--ed-line-strong, rgba(20, 20, 19, 0.16));
  border-radius: 14px;
  background: var(--ed-surface-raised, #fff);
  box-shadow: 0 18px 48px rgba(20, 20, 19, 0.12);
  color: var(--ed-ink, #141413);
}

.lnl-appearance-panel > header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 13px;
}

.lnl-appearance-panel > header span,
.lnl-appearance-panel legend {
  color: var(--muted-foreground);
  font: 600 9px/1.2 var(--font-mono);
  letter-spacing: 0.12em;
}

.lnl-appearance-panel.is-editorial > header span,
.lnl-appearance-panel.is-editorial legend {
  color: var(--ed-muted, #6a675f);
}

.lnl-appearance-panel > header strong {
  display: block;
  margin-top: 4px;
  font: 650 14px/1.25 var(--font-sans);
}

.lnl-appearance-panel.is-editorial > header strong {
  font-family: var(--ed-font-serif, var(--font-display));
  font-size: 16px;
}

.lnl-appearance-panel fieldset {
  min-width: 0;
  margin: 0 0 13px;
  padding: 0;
  border: 0;
}

.lnl-appearance-panel legend {
  margin-bottom: 7px;
}

.lnl-appearance-segments {
  position: relative;
  isolation: isolate;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 5px;
  padding: 4px;
  border: 1px solid var(--lnl-line);
  border-radius: var(--lnl-radius-control);
  background: var(--lnl-surface-inner);
}

.lnl-appearance-panel.is-editorial .lnl-appearance-segments {
  border-color: var(--ed-line, #e6e3da);
  background: var(--ed-surface-soft, #f0eee6);
}

.lnl-appearance-segments::before {
  content: '';
  position: absolute;
  z-index: 0;
  top: 4px;
  bottom: 4px;
  left: 4px;
  width: calc((100% - 8px - (var(--segment-count, 3) - 1) * 5px) / var(--segment-count, 3));
  border-radius: calc(var(--lnl-radius-control) - 3px);
  background: var(--lnl-surface-raised);
  box-shadow:
    inset 0 0 0 1px color-mix(in srgb, var(--lnl-green) 24%, transparent),
    0 4px 13px color-mix(in srgb, #000 8%, transparent);
  transform: translate3d(calc(var(--segment-index, 0) * 100% + var(--segment-index, 0) * 5px), 0, 0);
  transition: transform 280ms var(--lnl-ease-spring, cubic-bezier(0.34, 1.32, 0.64, 1));
  pointer-events: none;
}

.lnl-appearance-panel.is-editorial .lnl-appearance-segments::before {
  background: var(--ed-surface-raised, #fff);
  box-shadow:
    inset 0 0 0 1px color-mix(in srgb, var(--ed-accent) 26%, var(--ed-line-strong)),
    0 2px 8px rgba(20, 20, 19, 0.08);
  transition-timing-function: var(--lnl-ease-spring, cubic-bezier(0.34, 1.32, 0.64, 1));
}

.lnl-appearance-segments.is-cursor,
.lnl-appearance-segments.is-two-col {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.lnl-appearance-segments button,
.lnl-palette-grid button,
.lnl-appearance-replay,
.lnl-appearance-reset,
.lnl-appearance-close {
  position: relative;
  z-index: 1;
  min-height: 44px;
  border: 0;
  border-radius: calc(var(--lnl-radius-control) - 3px);
  background: transparent;
  color: var(--muted-foreground);
  font: 600 12px/1.2 var(--font-sans);
  cursor: pointer;
  transition:
    background-color 140ms ease,
    border-color 140ms ease,
    color 140ms ease,
    box-shadow 140ms ease,
    transform 120ms var(--lnl-ease-out);
}

.lnl-appearance-panel.is-editorial button {
  color: var(--ed-muted, #6a675f);
}

.lnl-appearance-close {
  min-width: 44px;
  font-size: 24px;
}

.lnl-appearance-panel button:not(.lnl-palette-grid button.active):active {
  transform: scale(0.97);
  background-color: color-mix(in srgb, var(--lnl-green) 13%, var(--lnl-surface-inner));
}

.lnl-appearance-panel.is-editorial button:active {
  background-color: color-mix(in srgb, var(--ed-accent, #d97757) 12%, transparent);
}

.lnl-appearance-segments button:active {
  background-color: transparent;
}

.lnl-appearance-panel button:focus-visible {
  outline: 2px solid var(--lnl-green);
  outline-offset: 2px;
}

.lnl-appearance-panel.is-editorial button:focus-visible {
  outline-color: var(--ed-accent, #d97757);
}

@media (hover: hover) and (pointer: fine) {
  .lnl-appearance-panel button:not(.lnl-palette-grid button.active):hover {
    color: var(--foreground);
    background-color: color-mix(in srgb, var(--lnl-green) 8%, var(--lnl-surface-inner));
  }

  .lnl-appearance-panel.is-editorial button:hover {
    color: var(--ed-ink, #141413);
    background-color: color-mix(in srgb, var(--ed-accent, #d97757) 8%, transparent);
  }

  .lnl-appearance-segments button:hover {
    background-color: transparent;
  }
}

@media (prefers-reduced-motion: reduce) {
  .lnl-appearance-panel button,
  .lnl-appearance-segments::before,
  .lnl-palette-thumb,
  .lnl-palette-check {
    transition: none;
  }
  .lnl-appearance-panel button:not(.lnl-palette-grid button.active):active {
    transform: none;
  }
}

.lnl-appearance-panel.is-motion-reduced button,
.lnl-appearance-panel.is-motion-reduced .lnl-appearance-segments::before,
.lnl-appearance-panel.is-motion-reduced .lnl-palette-thumb,
.lnl-appearance-panel.is-motion-reduced .lnl-palette-check {
  transition: none;
}

.lnl-appearance-panel.is-motion-reduced button:active {
  transform: none;
}

.lnl-appearance-segments button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
}

.lnl-appearance-segments button.active {
  color: var(--lnl-green);
}

.lnl-appearance-panel.is-editorial .lnl-appearance-segments button.active {
  color: var(--ed-accent, #d97757);
}

.lnl-palette-grid {
  position: relative;
  isolation: isolate;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.lnl-palette-grid.is-editorial-accents {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.lnl-palette-thumb {
  position: absolute;
  z-index: 0;
  top: 0;
  left: 0;
  width: calc((100% - 6px) / 2);
  height: calc((100% - (var(--palette-rows, 4) - 1) * 6px) / var(--palette-rows, 4));
  border: 1px solid color-mix(in srgb, var(--lnl-green) 58%, var(--border));
  border-radius: calc(var(--lnl-radius-control) - 3px);
  background: color-mix(in srgb, var(--lnl-green) 10%, var(--lnl-surface-raised));
  box-shadow: 0 4px 12px color-mix(in srgb, var(--lnl-green) 12%, transparent);
  transform: translate3d(calc(var(--palette-col, 0) * (100% + 6px)), calc(var(--palette-row, 0) * (100% + 6px)), 0);
  transition:
    transform 280ms var(--lnl-ease-spring, cubic-bezier(0.3, 1.14, 0.56, 1)),
    border-color 180ms var(--lnl-ease-out),
    background-color 180ms var(--lnl-ease-out);
  pointer-events: none;
}

.lnl-appearance-panel.is-editorial .lnl-palette-thumb {
  border-color: color-mix(in srgb, var(--ed-accent) 62%, var(--ed-line-strong));
  background: color-mix(in srgb, var(--ed-accent) 11%, var(--ed-surface-raised));
  box-shadow: 0 3px 10px color-mix(in srgb, var(--ed-accent) 14%, transparent);
}

.lnl-palette-grid button {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr) 15px;
  align-items: center;
  gap: 7px;
  padding: 0 9px;
  border: 1px solid var(--lnl-line);
  text-align: left;
}

.lnl-appearance-panel.is-editorial .lnl-palette-grid button {
  border-color: var(--ed-line, #e6e3da);
}

.lnl-palette-grid button.active {
  border-color: transparent;
  background: transparent;
  color: var(--foreground);
}

.lnl-appearance-panel.is-editorial .lnl-palette-grid button.active {
  border-color: transparent;
  background: transparent;
  color: var(--ed-ink, #141413);
}

.lnl-palette-check {
  opacity: 0;
  transform: scale(0.72);
  color: var(--lnl-green);
  transition:
    opacity 150ms ease,
    transform 180ms var(--lnl-ease-emphasis);
}

.lnl-appearance-panel.is-editorial .lnl-palette-check {
  color: var(--ed-accent, #d97757);
}

.lnl-palette-check.is-selected {
  opacity: 1;
  transform: scale(1);
}

.lnl-palette-grid i {
  width: 14px;
  height: 14px;
  border: 1.5px solid color-mix(in srgb, var(--swatch) 28%, white);
  border-radius: 50%;
  background: linear-gradient(135deg, var(--swatch) 54%, var(--swatch-secondary, var(--swatch)) 100%);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--swatch) 35%, transparent);
  transition:
    transform 160ms var(--lnl-ease-out),
    box-shadow 160ms ease;
}

.lnl-palette-grid.is-editorial-accents i {
  border-color: color-mix(in srgb, var(--swatch) 46%, var(--ed-line-strong, rgba(20, 20, 19, 0.2)));
  background: linear-gradient(135deg, var(--swatch-paper, var(--ed-bg)) 0% 45%, var(--swatch) 49% 100%);
}

@media (hover: hover) and (pointer: fine) {
  .lnl-palette-grid button:hover i {
    transform: scale(1.12);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--swatch) 46%, transparent);
  }
}

.lnl-palette-grid button.active i {
  transform: scale(1.08);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--swatch) 55%, transparent);
}

.lnl-appearance-actions {
  display: flex;
  align-items: stretch;
  gap: 8px;
  padding-top: 2px;
}

.lnl-appearance-replay,
.lnl-appearance-reset {
  display: inline-flex;
  flex: 1;
  min-width: 0;
  min-height: 44px;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 0 12px;
  border-radius: 10px;
  font: 600 12px/1.2 var(--font-sans);
  white-space: nowrap;
}

.lnl-appearance-replay :deep(svg),
.lnl-appearance-reset :deep(svg) {
  flex: none;
  transition: transform 200ms var(--lnl-ease-out);
}

.lnl-appearance-actions .lnl-appearance-replay {
  border: 1px solid color-mix(in srgb, var(--lnl-green) 38%, var(--border));
  background: color-mix(in srgb, var(--lnl-green) 11%, var(--lnl-surface-inner));
  color: var(--lnl-green);
  box-shadow: inset 0 1px 0 color-mix(in srgb, white 12%, transparent);
}

.lnl-appearance-actions .lnl-appearance-reset {
  border: 1px solid var(--border);
  background: color-mix(in srgb, var(--lnl-surface-inner) 76%, transparent);
  color: var(--muted-foreground);
}

.lnl-appearance-panel.is-editorial .lnl-appearance-actions .lnl-appearance-replay {
  border-color: color-mix(in srgb, var(--ed-accent, #d97757) 36%, var(--ed-line-strong, rgba(20, 20, 19, 0.16)));
  background: var(--ed-accent-tint, rgba(217, 119, 87, 0.11));
  color: var(--ed-accent-deep, #c15f3c);
}

.lnl-appearance-panel.is-editorial .lnl-appearance-actions .lnl-appearance-reset {
  border-color: var(--ed-line, #dedcd1);
  background: var(--ed-surface-soft, #f0eee6);
  color: var(--ed-muted, #5e5d59);
}

@media (hover: hover) and (pointer: fine) {
  .lnl-appearance-actions .lnl-appearance-replay:hover {
    border-color: color-mix(in srgb, var(--lnl-green) 58%, var(--border));
    background: color-mix(in srgb, var(--lnl-green) 17%, var(--lnl-surface-inner));
    color: var(--lnl-green);
  }

  .lnl-appearance-actions .lnl-appearance-replay:hover :deep(svg) {
    transform: translate3d(1.5px, 0, 0) scale(1.08);
  }

  .lnl-appearance-actions .lnl-appearance-reset:hover {
    border-color: color-mix(in srgb, var(--lnl-green) 32%, var(--border));
    background: color-mix(in srgb, var(--lnl-green) 7%, var(--lnl-surface-inner));
    color: var(--foreground);
  }

  .lnl-appearance-actions .lnl-appearance-reset:hover :deep(svg) {
    transform: rotate(-26deg);
  }

  .lnl-appearance-panel.is-editorial .lnl-appearance-actions .lnl-appearance-replay:hover {
    border-color: var(--ed-accent, #d97757);
    background: color-mix(in srgb, var(--ed-accent, #d97757) 18%, var(--ed-surface-soft, #f0eee6));
    color: var(--ed-accent-deep, #c15f3c);
  }

  .lnl-appearance-panel.is-editorial .lnl-appearance-actions .lnl-appearance-reset:hover {
    border-color: var(--ed-line-strong, rgba(20, 20, 19, 0.22));
    background: var(--ed-surface-tint, #e8e6dc);
    color: var(--ed-ink, #141413);
  }
}

.lnl-appearance-panel.is-motion-reduced .lnl-appearance-replay :deep(svg),
.lnl-appearance-panel.is-motion-reduced .lnl-appearance-reset :deep(svg) {
  transition: none;
  transform: none;
}

@media (prefers-reduced-motion: reduce) {
  .lnl-appearance-replay :deep(svg),
  .lnl-appearance-reset :deep(svg) {
    transition: none;
    transform: none;
  }
}

.lnl-cache-panel-enter-active {
  will-change: transform, opacity;
  transition:
    opacity 180ms var(--lnl-ease-out),
    transform 260ms var(--lnl-ease-emphasis);
}

.lnl-cache-panel-leave-active {
  will-change: transform, opacity;
  transition:
    opacity 150ms var(--lnl-ease-in),
    transform 160ms var(--lnl-ease-in);
}

.lnl-cache-panel-enter-from,
.lnl-cache-panel-leave-to {
  opacity: 0;
  transform: translate3d(0, -10px, 0) scale(0.985);
}

.lnl-theme-wipe {
  position: fixed;
  z-index: var(--lnl-z-transition, 105);
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  contain: strict;
  clip-path: circle(0 at var(--theme-x, 100%) var(--theme-y, 0%));
  will-change: clip-path, opacity;
}

.lnl-theme-wipe::after {
  position: absolute;
  inset: 0;
  content: '';
  background-image:
    linear-gradient(
      color-mix(in srgb, var(--theme-target-accent, var(--lnl-green)) 4%, transparent) 1px,
      transparent 1px
    ),
    linear-gradient(
      90deg,
      color-mix(in srgb, var(--theme-target-secondary, var(--lnl-cyan)) 4%, transparent) 1px,
      transparent 1px
    );
  background-size: 42px 42px;
  mask-image: radial-gradient(circle at var(--theme-x, 100%) var(--theme-y, 0%), #000, transparent 78%);
}

.lnl-theme-wipe.is-editorial-wipe::after {
  background-image: none;
}

.lnl-theme-wipe.to-dark {
  background-color: var(--theme-target-color, #06100d);
}

.lnl-theme-wipe.to-light {
  background-color: var(--theme-target-color, #edf7f1);
}

.lnl-theme-wipe.is-revealing {
  animation: lnl-theme-fallback-reveal 680ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.lnl-theme-wipe.is-settling {
  clip-path: circle(var(--theme-radius, 150vmax) at var(--theme-x, 100%) var(--theme-y, 0%));
  animation: lnl-theme-fallback-settle 90ms ease-out both;
}

@media (prefers-reduced-motion: reduce) {
  .lnl-cache-panel-enter-active,
  .lnl-cache-panel-leave-active {
    transition: none;
  }

  .lnl-theme-wipe {
    animation: none;
  }
}
</style>

<style>
@keyframes lnl-theme-fallback-reveal {
  from {
    clip-path: circle(0 at var(--theme-x, 100%) var(--theme-y, 0%));
  }
  to {
    clip-path: circle(var(--theme-radius, 150vmax) at var(--theme-x, 100%) var(--theme-y, 0%));
  }
}

@keyframes lnl-theme-fallback-settle {
  from {
    opacity: 1;
  }
  to {
    opacity: 0;
  }
}

html.dark .lnl-appearance-panel.is-editorial {
  border-color: var(--ed-line-strong, rgba(244, 242, 236, 0.16));
  background: var(--ed-surface-raised, #1e1a17);
  box-shadow: 0 22px 54px rgba(0, 0, 0, 0.45);
  color: var(--ed-ink, #f4f2ec);
}

html.dark .lnl-appearance-panel.is-editorial .lnl-appearance-actions .lnl-appearance-replay {
  color: var(--ed-accent, #e38a6c);
}

@media (hover: hover) and (pointer: fine) {
  html.dark .lnl-appearance-panel.is-editorial .lnl-appearance-actions .lnl-appearance-replay:hover {
    color: var(--ed-accent, #e38a6c);
  }
}
</style>
