<script setup lang="ts">
import { Icon } from '@iconify/vue'
import { computed, inject, onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import BrandMark from '@/components/BrandMark.vue'
import { DataTooltip } from '@/components/ui/data-tooltip'
import { useAnnouncer } from '@/composables/useAnnouncer'
import { useAppearanceController } from '@/composables/useAppearanceController'
import { useMotionPreference } from '@/composables/useMotionPreference'
import { useAppStore } from '@/stores/app'
import { useNodesStore } from '@/stores/nodes'
import { getInitManager } from '@/utils/init'

defineOptions({ inheritAttrs: false })

const appStore = useAppStore()
const nodesStore = useNodesStore()
const { motionReduced } = useMotionPreference()
const { announce } = useAnnouncer()
const isScrolled = inject<ReturnType<typeof ref<boolean>>>('isScrolled', ref(false))
const {
  appearancePanelOpen,
  closeAppearancePanel,
  registerAppearanceButton,
  toggleAppearancePanel,
} = useAppearanceController()

const leavingForAdmin = ref(false)
const adminOrigin = ref({ x: 'calc(100vw - 44px)', y: '34px' })
const adminOriginStyle = computed(() => ({
  '--admin-x': adminOrigin.value.x,
  '--admin-y': adminOrigin.value.y,
}))
const logoVisible = ref(true)
let leaveTimer: number | null = null

const totalCount = computed(() => nodesStore.nodes.length)
const onlineCount = computed(() => nodesStore.nodes.filter(node => node.online).length)
const isRefreshing = ref(false)
const liveStatusText = computed(() => {
  if (!nodesStore.initialized)
    return '同步状态中'
  if (appStore.connectionError)
    return '连接中断 · 点击重试'
  if (nodesStore.wsConnectionState === 'reconnecting')
    return `重连中 ${nodesStore.wsReconnectAttempts}/5 · ${onlineCount.value}/${totalCount.value}`
  if (nodesStore.activeTransport === 'http')
    return `HTTP 接管 · ${onlineCount.value}/${totalCount.value}`
  return `${appStore.brandStatusLabel} · ${onlineCount.value}/${totalCount.value}`
})
const liveStatusTone = computed(() => {
  if (appStore.connectionError)
    return 'is-error'
  if (nodesStore.wsConnectionState === 'reconnecting' || nodesStore.activeTransport === 'http')
    return 'is-warn'
  return ''
})
async function handleLiveStatusClick() {
  if (isRefreshing.value)
    return
  const manager = getInitManager()
  if (!manager)
    return
  isRefreshing.value = true
  announce('正在刷新节点状态')
  try {
    if (nodesStore.activeTransport === 'http' && appStore.rpcTransportMode === 'websocket')
      await manager.reconnectWebSocket()
    else
      await manager.refreshNow()
    announce('节点状态已更新')
  }
  finally {
    window.setTimeout(() => {
      isRefreshing.value = false
    }, 320)
  }
}
const appearanceIcon = computed(() =>
  appStore.themeMode === 'system'
    ? 'icon-park-outline:dark-mode'
    : appStore.themeMode === 'light'
      ? 'icon-park-outline:sun-one'
      : 'icon-park-outline:moon',
)

function handleLogoError(event: Event) {
  const image = event.currentTarget as HTMLImageElement
  if (image.dataset.fallback !== '1' && image.src !== new URL('/favicon.ico', location.href).href) {
    image.dataset.fallback = '1'
    image.src = '/favicon.ico'
    return
  }
  logoVisible.value = false
}

function handleToggleAppearance(event: MouseEvent) {
  void toggleAppearancePanel(event.currentTarget instanceof Element ? event.currentTarget : null)
}

function clearLeaveTimer() {
  if (leaveTimer !== null) {
    window.clearTimeout(leaveTimer)
    leaveTimer = null
  }
}

function jumpToSetting(event?: MouseEvent) {
  if (event && (event.metaKey || event.ctrlKey || event.shiftKey || event.button === 1))
    return
  event?.preventDefault()
  if (leavingForAdmin.value)
    return
  closeAppearancePanel(false)
  if (motionReduced.value) {
    location.href = '/admin'
    return
  }
  const trigger = event?.currentTarget instanceof Element
    ? event.currentTarget
    : document.querySelector('[data-action="jumpToSetting"]')
  if (trigger) {
    const rect = trigger.getBoundingClientRect()
    adminOrigin.value = {
      x: `${Math.round(rect.left + rect.width / 2)}px`,
      y: `${Math.round(rect.top + rect.height / 2)}px`,
    }
  }
  leavingForAdmin.value = true
  clearLeaveTimer()
  leaveTimer = window.setTimeout(() => {
    leaveTimer = null
    location.href = '/admin'
  }, 760)
}

function handleAdminCancelKeydown(event: KeyboardEvent) {
  if (!leavingForAdmin.value || event.key !== 'Escape')
    return
  event.preventDefault()
  event.stopImmediatePropagation()
  clearLeaveTimer()
  leavingForAdmin.value = false
  announce('已取消前往管理控制台')
}

function handlePageShow() {
  clearLeaveTimer()
  leavingForAdmin.value = false
}

watch(() => appStore.brandLogoUrl, () => {
  logoVisible.value = true
})

onMounted(() => {
  registerAppearanceButton(document.querySelector('[data-action="toggleAppearance"]'))
  window.addEventListener('pageshow', handlePageShow)
  window.addEventListener('keydown', handleAdminCancelKeydown, true)
})

onUnmounted(() => {
  window.removeEventListener('pageshow', handlePageShow)
  window.removeEventListener('keydown', handleAdminCancelKeydown, true)
  clearLeaveTimer()
})
</script>

<template>
  <header v-bind="$attrs" class="ed-header" :class="{ 'is-scrolled': isScrolled }">
    <div class="ed-header-inner mx-auto max-w-[1520px]">
      <DataTooltip portal content="返回观测总览" placement="bottom" touch-mode="ignore" content-class="whitespace-nowrap px-2 py-1 text-[11px]">
        <RouterLink class="ed-brand" to="/">
          <span class="ed-brand-mark" data-vt="brand-mark">
            <img v-if="logoVisible" :src="appStore.brandLogoUrl" alt="" @error="handleLogoError">
            <BrandMark v-else class="size-full" />
          </span>
          <span class="ed-brand-copy" data-vt="brand-title">
            <strong class="ed-serif">{{ appStore.brandName }}</strong>
            <small>{{ appStore.brandHeaderSubtitle }}</small>
          </span>
        </RouterLink>
      </DataTooltip>

      <div class="ed-header-right">
        <DataTooltip class="ed-status-pill-wrap" portal :content="nodesStore.activeTransport === 'http' && appStore.rpcTransportMode === 'websocket' ? '点击重试 WebSocket 并刷新' : '点击立即刷新节点状态'" placement="bottom" touch-mode="ignore" content-class="whitespace-nowrap px-2 py-1 text-[11px]">
          <button
            type="button"
            class="ed-status-pill"
            :class="[liveStatusTone, { 'is-refreshing': isRefreshing }]"
            :aria-busy="isRefreshing"
            :aria-label="`在线节点与链路状态：${liveStatusText}，点击刷新`"
            @click="handleLiveStatusClick"
          >
            <i class="ed-status-dot" :class="{ 'is-static': motionReduced || !nodesStore.initialized }" aria-hidden="true" />
            <span class="ed-status-pill-label">{{ liveStatusText }}</span>
          </button>
        </DataTooltip>

        <nav class="ed-header-nav" aria-label="界面与管理">
          <DataTooltip portal :disabled="appearancePanelOpen" content="外观与界面风格" placement="bottom" touch-mode="ignore" content-class="whitespace-nowrap px-2 py-1 text-[11px]">
            <button
              type="button"
              class="ed-icon-btn"
              data-action="toggleAppearance"
              data-vt="appearance-trigger"
              aria-label="外观设置"
              :aria-expanded="appearancePanelOpen"
              aria-controls="lnl-appearance-panel"
              @click="handleToggleAppearance"
            >
              <Transition :name="motionReduced ? undefined : 'ed-action-icon'" :mode="motionReduced ? undefined : 'out-in'">
                <Icon :key="appearanceIcon" :icon="appearanceIcon" :width="17" :height="17" />
              </Transition>
              <span class="hidden sm:inline">外观</span>
            </button>
          </DataTooltip>

          <DataTooltip
            v-if="appStore.isLoggedIn || !appStore.hideAdminEntryWhenLoggedOut"
            portal
            content="管理后台"
            placement="bottom"
            touch-mode="ignore"
            content-class="whitespace-nowrap px-2 py-1 text-[11px]"
          >
            <a
              href="/admin"
              class="ed-icon-btn is-icon-only"
              :class="{ 'is-leaving': leavingForAdmin }"
              data-action="jumpToSetting"
              aria-label="管理后台"
              @click="jumpToSetting($event)"
            >
              <Icon icon="icon-park-outline:setting" :width="17" :height="17" />
            </a>
          </DataTooltip>
        </nav>
      </div>
    </div>
  </header>

  <Teleport to="body">
    <div
      v-if="leavingForAdmin"
      class="ed-route-cover"
      :class="appStore.isDark ? 'is-dark' : 'is-light'"
      :style="adminOriginStyle"
      role="status"
      aria-live="polite"
    >
      <div class="ed-route-grid" aria-hidden="true" />
      <div class="ed-route-stage">
        <div class="ed-route-emblem" aria-hidden="true">
          <span class="ed-route-ring" />
          <span class="ed-route-badge">
            <img v-if="logoVisible" :src="appStore.brandLogoUrl" alt="" @error="handleLogoError">
            <BrandMark v-else class="size-full" />
          </span>
        </div>
        <div class="ed-route-copy">
          <span class="ed-route-kicker">ADMIN CONSOLE / SESSION HANDOFF</span>
          <strong>进入管理控制台</strong>
          <p>正在交接当前观测会话 · /admin</p>
        </div>
      </div>
      <div class="ed-route-track" aria-hidden="true">
        <i />
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.ed-header {
  position: sticky;
  z-index: var(--lnl-z-header, 40);
  top: 0;
  padding-top: var(--lnl-safe-top, env(safe-area-inset-top, 0px));
  border-bottom: 1px solid transparent;
  background: color-mix(in srgb, var(--ed-bg) 92%, transparent);
  backdrop-filter: blur(10px);
  transition:
    border-color 220ms ease,
    box-shadow 220ms ease,
    background-color 220ms ease;
}

.ed-header.is-scrolled {
  border-bottom-color: var(--ed-line);
  box-shadow: 0 6px 20px rgba(20, 20, 19, 0.04);
}

.ed-header-inner {
  display: flex;
  min-height: 68px;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 10px max(clamp(16px, 2.6vw, 36px), var(--lnl-safe-right, env(safe-area-inset-right, 0px))) 10px
    max(clamp(16px, 2.6vw, 36px), var(--lnl-safe-left, env(safe-area-inset-left, 0px)));
}

@media (max-width: 640px) {
  .ed-header-inner {
    min-height: 60px;
    padding: 8px max(14px, var(--lnl-safe-right, env(safe-area-inset-right, 0px))) 8px
      max(14px, var(--lnl-safe-left, env(safe-area-inset-left, 0px)));
    gap: 10px;
  }
}

.ed-brand {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 12px;
  border: 0;
  background: transparent;
  padding: 0;
  color: var(--ed-ink);
  text-align: left;
  cursor: pointer;
  transition:
    opacity 150ms ease,
    transform 140ms var(--ed-ease-reveal);
}

.ed-brand:active {
  transform: scale(0.985);
}

@media (hover: hover) and (pointer: fine) {
  .ed-brand:hover {
    opacity: 0.86;
  }
}

.ed-brand-mark {
  display: grid;
  width: 36px;
  height: 36px;
  flex: none;
  place-items: center;
  overflow: hidden;
  border-radius: 9px;
}

.ed-brand-mark img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.ed-brand-copy {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 2px;
}

.ed-brand-copy strong {
  overflow: hidden;
  font-size: 17px;
  font-weight: 600;
  letter-spacing: -0.015em;
  line-height: 1.2;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ed-brand-copy small {
  overflow: hidden;
  color: var(--ed-subtle);
  font: 500 10px/1.2 var(--font-mono);
  letter-spacing: 0.08em;
  text-transform: uppercase;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ed-header-right {
  display: flex;
  align-items: center;
  gap: 12px;
  flex: none;
}

.ed-status-pill {
  display: none;
  align-items: center;
  gap: 7px;
  padding: 5px 11px;
  border: 1px solid var(--ed-line);
  border-radius: 999px;
  background: var(--ed-surface-soft);
  color: var(--ed-muted);
  font: 500 12px/1.2 var(--font-sans);
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition:
    color 160ms var(--lnl-ease-out),
    border-color 160ms var(--lnl-ease-out),
    background-color 160ms var(--lnl-ease-out),
    transform 120ms var(--lnl-ease-out);
}

@media (hover: hover) and (pointer: fine) {
  .ed-status-pill:hover {
    border-color: color-mix(in srgb, var(--ed-accent) 42%, var(--ed-line-strong));
    color: var(--ed-ink);
  }
}

.ed-status-pill:active {
  transform: scale(0.96);
}

.ed-status-pill:focus-visible {
  outline: 2px solid var(--ed-accent);
  outline-offset: 2px;
}

.ed-status-pill.is-warn .ed-status-dot {
  background: #d97706;
}

.ed-status-pill.is-error .ed-status-dot {
  background: #dc2626;
  animation: none;
}

.ed-status-pill.is-refreshing .ed-status-dot {
  animation: ed-dot-breathe 0.45s ease-in-out infinite;
}

.ed-status-pill-wrap {
  display: inline-flex;
}

.ed-status-pill-label {
  display: none;
}

@media (max-width: 719px) {
  .ed-status-pill {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 34px;
    height: 34px;
    padding: 0;
    border-radius: 50%;
  }
}

@media (pointer: coarse) and (max-width: 719px) {
  .ed-status-pill {
    width: 44px;
    height: 44px;
  }
}

@media (min-width: 720px) {
  .ed-status-pill {
    display: inline-flex;
  }
  .ed-status-pill-label {
    display: inline;
  }
}

.ed-status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ed-sage);
  animation: ed-dot-breathe 2.8s ease-in-out infinite;
}

.ed-status-dot.is-static {
  animation: none;
}

.ed-header-nav {
  display: flex;
  align-items: center;
  gap: 6px;
}

.ed-icon-btn {
  display: inline-flex;
  min-width: 44px;
  min-height: 44px;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 0 14px;
  border: 1px solid var(--ed-line);
  border-radius: 999px;
  background: var(--ed-surface-raised);
  color: var(--ed-ink);
  font: 500 12.5px/1 var(--font-sans);
  cursor: pointer;
  transition:
    background-color 140ms ease,
    border-color 140ms ease,
    color 140ms ease,
    transform 140ms var(--ed-ease-reveal);
}

.ed-icon-btn:active {
  transform: scale(0.96);
}

.ed-icon-btn :deep(svg) {
  transition: transform 240ms var(--ed-ease-reveal);
}

.ed-icon-btn.is-icon-only {
  padding: 0;
  width: 44px;
}

@media (max-width: 640px) {
  .ed-icon-btn {
    padding: 0;
    width: 44px;
  }
}

.ed-action-icon-enter-active,
.ed-action-icon-leave-active {
  transition:
    opacity 140ms ease,
    transform 200ms var(--ed-ease-reveal);
}

.ed-action-icon-enter-from {
  opacity: 0;
  transform: rotate(-24deg) scale(0.75);
}

.ed-action-icon-leave-to {
  opacity: 0;
  transform: rotate(24deg) scale(0.75);
}

@media (hover: hover) and (pointer: fine) {
  .ed-icon-btn:hover {
    border-color: color-mix(in srgb, var(--ed-accent) 48%, var(--ed-line-strong));
    background: color-mix(in srgb, var(--ed-accent-tint) 65%, var(--ed-surface-raised));
    color: var(--ed-accent-deep);
  }

  .ed-icon-btn[data-action='toggleAppearance']:hover :deep(svg) {
    transform: rotate(16deg) scale(1.06);
  }

  .ed-icon-btn[data-action='jumpToSetting']:hover :deep(svg) {
    transform: rotate(32deg);
  }
}

.ed-icon-btn[data-action='jumpToSetting'].is-leaving :deep(svg) {
  transform: rotate(90deg);
}

.ed-icon-btn:focus-visible,
.ed-brand:focus-visible {
  outline: 2px solid var(--ed-accent);
  outline-offset: 2px;
}

.ed-route-cover {
  position: fixed;
  z-index: var(--lnl-z-admin-cover, 125);
  inset: 0;
  display: grid;
  place-items: center;
  overflow: hidden;
  background: var(--ed-bg);
  color: var(--ed-ink);
  animation: ed-route-bloom 540ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.ed-route-cover.is-light {
  color-scheme: light;
}

.ed-route-cover.is-dark {
  color-scheme: dark;
}

.ed-route-grid {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-image:
    linear-gradient(var(--ed-line) 1px, transparent 1px), linear-gradient(90deg, var(--ed-line) 1px, transparent 1px);
  background-size: 56px 56px;
  mask-image: radial-gradient(circle at 50% 48%, #000, transparent 74%);
  animation: ed-route-grid-in 600ms ease both;
}

.ed-route-stage {
  position: relative;
  z-index: 2;
  display: grid;
  justify-items: center;
  gap: 22px;
  padding: 0 24px;
  text-align: center;
}

.ed-route-emblem {
  position: relative;
  display: grid;
  place-items: center;
  width: 112px;
  height: 112px;
  animation: ed-route-badge-in 420ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

.ed-route-ring {
  position: absolute;
  inset: 0;
  border: 1px solid var(--ed-line-strong);
  border-radius: 999px;
  animation: ed-route-spin 5s linear infinite;
}

.ed-route-ring::after {
  content: '';
  position: absolute;
  top: -3px;
  left: 50%;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ed-accent);
  transform: translateX(-50%);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--ed-accent) 20%, transparent);
}

.ed-route-badge {
  display: grid;
  place-items: center;
  width: 68px;
  height: 68px;
  padding: 9px;
  overflow: hidden;
  border: 1px solid var(--ed-line-strong);
  border-radius: 16px;
  background: var(--ed-surface-raised);
  box-shadow: 0 12px 32px rgba(20, 20, 19, 0.08);
}

.ed-route-cover.is-dark .ed-route-badge {
  box-shadow: 0 16px 38px rgba(0, 0, 0, 0.38);
}

.ed-route-badge img,
.ed-route-badge svg {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.ed-route-copy {
  display: grid;
  justify-items: center;
  gap: 8px;
}

.ed-route-copy > * {
  opacity: 0;
  transform: translate3d(0, 10px, 0);
  animation: ed-route-copy-in 440ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
}

.ed-route-kicker {
  color: var(--ed-accent);
  font: 600 10px/1.2 var(--font-mono);
  letter-spacing: 0.14em;
  animation-delay: 120ms;
}

.ed-route-copy strong {
  color: var(--ed-ink);
  font: 600 clamp(24px, 3.4vw, 32px)/1.18 var(--font-display);
  letter-spacing: -0.024em;
  animation-delay: 180ms;
}

.ed-route-copy p {
  margin: 0;
  color: var(--ed-muted);
  font: 400 13px/1.5 var(--font-sans);
  animation-delay: 240ms;
}

.ed-route-track {
  position: absolute;
  right: max(24px, 8vw);
  bottom: max(32px, calc(env(safe-area-inset-bottom) + 22px));
  left: max(24px, 8vw);
  height: 1px;
  background: var(--ed-line);
}

.ed-route-track i {
  display: block;
  width: 100%;
  height: 100%;
  background: linear-gradient(90deg, var(--ed-accent), color-mix(in srgb, var(--ed-accent) 45%, transparent));
  transform-origin: left;
  animation: ed-route-track 640ms 80ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

@keyframes ed-dot-breathe {
  0%,
  100% {
    opacity: 0.55;
  }
  50% {
    opacity: 1;
  }
}

@keyframes ed-route-bloom {
  from {
    opacity: 0.72;
    clip-path: circle(0px at var(--admin-x, calc(100vw - 44px)) var(--admin-y, 34px));
  }
  to {
    opacity: 1;
    clip-path: circle(150vmax at var(--admin-x, calc(100vw - 44px)) var(--admin-y, 34px));
  }
}

@keyframes ed-route-grid-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 0.72;
  }
}

@keyframes ed-route-badge-in {
  from {
    opacity: 0;
    transform: scale(0.9);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@keyframes ed-route-spin {
  to {
    transform: rotate(1turn);
  }
}

@keyframes ed-route-copy-in {
  from {
    opacity: 0;
    transform: translate3d(0, 10px, 0);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@keyframes ed-route-track {
  from {
    transform: scaleX(0.04);
  }
  to {
    transform: scaleX(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .ed-header,
  .ed-brand,
  .ed-icon-btn,
  .ed-icon-btn :deep(svg),
  .ed-action-icon-enter-active,
  .ed-action-icon-leave-active {
    transition: none;
  }

  .ed-brand:active,
  .ed-icon-btn:active,
  .ed-icon-btn:hover :deep(svg),
  .ed-icon-btn[data-action='jumpToSetting'].is-leaving :deep(svg) {
    transform: none;
  }

  .ed-status-dot,
  .ed-route-cover,
  .ed-route-grid,
  .ed-route-emblem,
  .ed-route-ring,
  .ed-route-copy > *,
  .ed-route-track i {
    opacity: 1;
    transform: none;
    animation: none;
  }
}
</style>

<style>
html.dark .ed-header.is-scrolled {
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.24);
}

@media (hover: hover) and (pointer: fine) {
  html.dark .ed-icon-btn:hover {
    color: var(--ed-accent);
  }
}

html.is-motion-reduced .ed-header,
html.is-motion-reduced .ed-brand,
html.is-motion-reduced .ed-icon-btn,
html.is-motion-reduced .ed-icon-btn svg,
html.is-motion-reduced .ed-action-icon-enter-active,
html.is-motion-reduced .ed-action-icon-leave-active {
  transition: none;
}

html.is-motion-reduced .ed-brand:active,
html.is-motion-reduced .ed-icon-btn:active,
html.is-motion-reduced .ed-icon-btn:hover svg,
html.is-motion-reduced .ed-icon-btn[data-action='jumpToSetting'].is-leaving svg {
  transform: none;
}

html.is-motion-reduced .ed-status-dot {
  animation: none;
}
</style>
