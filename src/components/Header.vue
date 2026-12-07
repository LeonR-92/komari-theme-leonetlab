<script setup lang="ts">
import { Icon } from '@iconify/vue'
import { computed, inject, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import BrandMark from '@/components/BrandMark.vue'
import { Button } from '@/components/ui/button'
import { DataTooltip } from '@/components/ui/data-tooltip'
import { useAppearanceController } from '@/composables/useAppearanceController'
import { useMotionPreference } from '@/composables/useMotionPreference'
import { useAppStore } from '@/stores/app'

interface HeaderAction {
  title: string
  icon: string
  action: string
}

const router = useRouter()
const appStore = useAppStore()
const { motionReduced } = useMotionPreference()
const isScrolled = inject<ReturnType<typeof ref<boolean>>>('isScrolled', ref(false))
const {
  appearancePanelOpen,
  closeAppearancePanel,
  registerAppearanceButton,
  toggleAppearancePanel,
} = useAppearanceController()

const leavingForAdmin = ref(false)
const adminOrigin = ref({ x: 'calc(100vw - 44px)', y: '36px' })
const adminOriginStyle = computed(() => ({
  '--admin-x': adminOrigin.value.x,
  '--admin-y': adminOrigin.value.y,
}))
const leaveTimers = new Set<number>()
const logoVisible = ref(true)

const actionButtons = computed(() => {
  const buttons: HeaderAction[] = [{
    title: '外观设置',
    icon: appStore.themeMode === 'system' ? 'icon-park-outline:dark-mode' : appStore.themeMode === 'light' ? 'icon-park-outline:sun-one' : 'icon-park-outline:moon',
    action: 'toggleAppearance',
  }]
  if (appStore.isLoggedIn || !appStore.hideAdminEntryWhenLoggedOut)
    buttons.push({ title: '管理后台', icon: 'icon-park-outline:setting', action: 'jumpToSetting' })
  return buttons
})

function scheduleLeaveTask(callback: () => void, delay: number): number {
  const timer = window.setTimeout(() => {
    leaveTimers.delete(timer)
    callback()
  }, delay)
  leaveTimers.add(timer)
  return timer
}

function clearLeaveTimers() {
  leaveTimers.forEach(timer => window.clearTimeout(timer))
  leaveTimers.clear()
}

function jumpToSetting(event?: MouseEvent) {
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
  scheduleLeaveTask(() => {
    location.href = '/admin'
  }, 760)
}

function handleButtonClick(action: string, event: MouseEvent) {
  if (action === 'toggleAppearance')
    void toggleAppearancePanel(event.currentTarget instanceof Element ? event.currentTarget : null)
  if (action === 'jumpToSetting')
    jumpToSetting(event)
}

function handlePageShow() {
  clearLeaveTimers()
  leavingForAdmin.value = false
}

function handleLogoError(event: Event) {
  const image = event.currentTarget as HTMLImageElement
  if (image.dataset.fallback !== '1' && image.src !== new URL('/favicon.ico', location.href).href) {
    image.dataset.fallback = '1'
    image.src = '/favicon.ico'
    return
  }
  logoVisible.value = false
}

watch(() => appStore.brandLogoUrl, () => {
  logoVisible.value = true
})

onMounted(() => {
  registerAppearanceButton(document.querySelector('[data-action="toggleAppearance"]'))
  window.addEventListener('pageshow', handlePageShow)
})

onUnmounted(() => {
  window.removeEventListener('pageshow', handlePageShow)
  clearLeaveTimers()
})
</script>

<template>
  <header class="lnl-header" :class="{ 'is-scrolled': isScrolled }">
    <div class="lnl-header-inner max-w-[1680px] mx-auto">
      <DataTooltip content="返回监控总览" placement="bottom" content-class="whitespace-nowrap px-2 py-1 text-[11px]">
        <button class="lnl-identity" type="button" @click="router.push('/')">
          <span class="lnl-identity-mark" data-vt="brand-mark">
            <img v-if="logoVisible" :src="appStore.brandLogoUrl" alt="" @error="handleLogoError">
            <BrandMark v-else class="size-full" />
          </span>
          <span class="lnl-identity-copy" data-vt="brand-title">
            <b>{{ appStore.brandName }}</b>
            <small>{{ appStore.brandShortName.toUpperCase() }} / {{ appStore.brandHeaderSubtitle }}</small>
          </span>
        </button>
      </DataTooltip>
      <div class="lnl-header-state" aria-hidden="true">
        <i /> {{ appStore.brandStatusLabel }}
      </div>
      <nav class="lnl-header-actions" aria-label="页面操作">
        <DataTooltip v-for="button in actionButtons" :key="button.action" :content="button.title" placement="left" content-class="whitespace-nowrap text-[11px] px-2">
          <Button
            variant="ghost"
            size="icon-sm"
            class="lnl-header-action"
            :class="{ 'is-leaving': leavingForAdmin && button.action === 'jumpToSetting' }"
            :data-action="button.action"
            :data-vt="button.action === 'toggleAppearance' ? 'appearance-trigger' : undefined"
            :aria-label="button.title"
            :aria-expanded="button.action === 'toggleAppearance' ? appearancePanelOpen : undefined"
            :aria-controls="button.action === 'toggleAppearance' ? 'lnl-appearance-panel' : undefined"
            @click="handleButtonClick(button.action, $event)"
          >
            <Transition name="lnl-action-icon" mode="out-in" :css="!motionReduced">
              <Icon
                :key="button.icon"
                :icon="button.icon"
                :width="18"
                :height="18"
              />
            </Transition>
          </Button>
        </DataTooltip>
      </nav>
    </div>
  </header>
  <Teleport to="body">
    <div
      v-if="leavingForAdmin"
      class="lnl-route-cover"
      :class="appStore.isDark ? 'is-dark' : 'is-light'"
      :style="adminOriginStyle"
      role="status"
      aria-live="polite"
    >
      <div class="lnl-route-grid" aria-hidden="true" />
      <div class="lnl-route-core" aria-hidden="true">
        <i /><span><img v-if="logoVisible" :src="appStore.brandLogoUrl" alt="" @error="handleLogoError"><BrandMark v-else class="size-full" /></span><i />
      </div>
      <div class="lnl-route-copy">
        <span>SECURE HANDOFF / LOCAL CONSOLE</span>
        <strong>进入管理控制台</strong>
        <p>正在交接当前会话</p>
      </div>
      <div class="lnl-route-track">
        <i />
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.lnl-header-action {
  min-width: 44px;
  min-height: 44px;
  transition:
    color var(--lnl-motion-fast) ease,
    background-color var(--lnl-motion-fast) ease,
    transform var(--lnl-motion-fast) var(--lnl-ease-out);
}

.lnl-header-action:active {
  transform: scale(0.97);
}

.lnl-header-action > :deep(svg) {
  transition:
    color var(--lnl-motion-fast) ease,
    transform var(--lnl-motion-standard) var(--lnl-ease-emphasis);
}

@media (hover: hover) and (pointer: fine) {
  .lnl-header-action:hover {
    transform: translate3d(0, -1px, 0);
  }

  .lnl-header-action[data-action='toggleAppearance']:hover > :deep(svg) {
    transform: rotate(16deg) scale(1.08);
  }

  .lnl-header-action[data-action='jumpToSetting']:hover > :deep(svg) {
    transform: rotate(32deg);
  }
}

.lnl-header-action.is-leaving > :deep(svg) {
  transform: rotate(90deg);
}

.lnl-action-icon-enter-active,
.lnl-action-icon-leave-active {
  transition:
    opacity 140ms ease,
    transform 220ms var(--lnl-ease-emphasis);
}

.lnl-action-icon-enter-from {
  opacity: 0;
  transform: rotate(-24deg) scale(0.72);
}

.lnl-action-icon-leave-to {
  opacity: 0;
  transform: rotate(24deg) scale(0.72);
}

.lnl-route-cover {
  --route-bg: var(--background);
  --route-ink: var(--foreground);
  --route-muted: var(--muted-foreground);
  --route-accent: var(--lnl-green);
  --route-cyan: var(--lnl-cyan);
  --route-surface: var(--lnl-surface-raised);
  position: fixed;
  z-index: var(--lnl-z-admin-cover, 125);
  inset: 0;
  display: grid;
  place-items: center;
  overflow: hidden;
  background: var(--route-bg);
  color: var(--route-ink);
  animation: lnl-route-cover-in 0.86s cubic-bezier(0.16, 1, 0.3, 1) both;
}

.lnl-route-cover.is-light {
  color-scheme: light;
}

.lnl-route-cover::before {
  content: '';
  position: absolute;
  z-index: 6;
  right: 0;
  bottom: 0;
  left: 0;
  height: 2px;
  background: linear-gradient(90deg, transparent, var(--route-accent), var(--route-cyan), transparent);
  box-shadow: 0 -12px 42px color-mix(in srgb, var(--route-accent) 24%, transparent);
  animation: lnl-route-leading-edge 0.86s cubic-bezier(0.16, 1, 0.3, 1) both;
}

.lnl-route-grid {
  position: absolute;
  inset: 0;
  background-image:
    linear-gradient(color-mix(in srgb, var(--route-accent) 5%, transparent) 1px, transparent 1px),
    linear-gradient(90deg, color-mix(in srgb, var(--route-accent) 5%, transparent) 1px, transparent 1px);
  background-size: 42px 42px;
  mask-image: radial-gradient(circle, #000, transparent 72%);
}

.lnl-route-core {
  position: absolute;
  top: calc(50% - 92px);
  left: 50%;
  width: 154px;
  aspect-ratio: 1;
  border: 1px solid color-mix(in srgb, var(--route-accent) 24%, transparent);
  border-radius: 50%;
  transform: translate(-50%, -50%);
  animation:
    lnl-route-core-in 0.48s cubic-bezier(0.22, 1, 0.36, 1) both,
    lnl-route-orbit 3s linear infinite;
}

.lnl-route-core > span {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 68px;
  height: 68px;
  padding: 7px;
  border: 1px solid color-mix(in srgb, var(--route-accent) 45%, transparent);
  border-radius: var(--lnl-radius-inner);
  background: var(--route-surface);
  transform: translate(-50%, -50%);
}

.lnl-route-core img,
.lnl-route-core svg {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  animation: lnl-route-counter 3s linear infinite;
}

.lnl-route-core i {
  position: absolute;
  top: 50%;
  left: -3px;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--route-accent);
  box-shadow: 0 0 14px color-mix(in srgb, var(--route-accent) 70%, transparent);
}

.lnl-route-core i:last-child {
  right: -3px;
  left: auto;
}

.lnl-route-copy {
  display: grid;
  justify-items: center;
  gap: 7px;
  margin-top: 146px;
  text-align: center;
}

.lnl-route-copy > * {
  opacity: 0;
  transform: translateY(8px);
  animation: lnl-route-copy-in 0.44s cubic-bezier(0.22, 1, 0.36, 1) forwards;
}

.lnl-route-copy > span {
  animation-delay: 110ms;
}

.lnl-route-copy > strong {
  animation-delay: 170ms;
}

.lnl-route-copy > p {
  animation-delay: 230ms;
}

.lnl-route-copy span,
.lnl-route-copy p {
  font: 9px/1.5 var(--font-mono);
  letter-spacing: 0.14em;
}

.lnl-route-copy span {
  color: var(--route-accent);
}

.lnl-route-copy strong {
  font: 400 clamp(26px, 4vw, 42px)/1.1 var(--font-display);
}

.lnl-route-copy p {
  margin: 0;
  color: var(--route-muted);
}

.lnl-route-track {
  position: absolute;
  right: 8vw;
  bottom: 8vh;
  left: 8vw;
  height: 1px;
  background: color-mix(in srgb, var(--route-accent) 14%, transparent);
}

.lnl-route-track i {
  display: block;
  width: 100%;
  height: 100%;
  background: linear-gradient(90deg, var(--route-accent), var(--route-cyan));
  transform-origin: left;
  animation: lnl-route-track 0.76s 0.1s cubic-bezier(0.2, 0.72, 0.2, 1) both;
}

@keyframes lnl-route-cover-in {
  from {
    opacity: 0;
    clip-path: inset(100% 0 0 0);
    transform: translateY(22px);
  }
  to {
    opacity: 1;
    clip-path: inset(0);
    transform: none;
  }
}

@keyframes lnl-route-leading-edge {
  from {
    transform: translateY(100vh);
    opacity: 0;
  }
  18% {
    opacity: 1;
  }
  to {
    transform: none;
    opacity: 0;
  }
}

@keyframes lnl-route-orbit {
  to {
    transform: translate(-50%, -50%) rotate(1turn);
  }
}

@keyframes lnl-route-counter {
  to {
    transform: rotate(-1turn);
  }
}

@keyframes lnl-route-track {
  from {
    transform: scaleX(0.02);
  }
  to {
    transform: scaleX(1);
  }
}

@keyframes lnl-route-core-in {
  from {
    opacity: 0;
    transform: translate(-50%, -50%) scale(0.88);
  }
  to {
    opacity: 1;
    transform: translate(-50%, -50%) scale(1);
  }
}

@keyframes lnl-route-copy-in {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .lnl-header-action,
  .lnl-header-action > :deep(svg),
  .lnl-action-icon-enter-active,
  .lnl-action-icon-leave-active {
    transition: none;
  }

  .lnl-header-action:hover,
  .lnl-header-action:active,
  .lnl-header-action.is-leaving > :deep(svg) {
    transform: none;
  }

  .lnl-route-cover,
  .lnl-route-cover::before,
  .lnl-route-core,
  .lnl-route-core img,
  .lnl-route-core svg,
  .lnl-route-copy > *,
  .lnl-route-track i {
    opacity: 1;
    transform: none;
    animation: none;
  }
}
</style>
