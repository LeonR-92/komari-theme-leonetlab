<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import BrandMark from '@/components/BrandMark.vue'
import { useAppStore } from '@/stores/app'
import { useNodesStore } from '@/stores/nodes'

const props = defineProps<{ handoffReady?: boolean }>()
const emit = defineEmits<{ skip: [] }>()
const appStore = useAppStore()
const nodesStore = useNodesStore()
const phaseIndex = ref(0)
const logoVisible = ref(true)
const timers: number[] = []
const phases = computed(() => [
  appStore.brandIntroSubtitle,
  '正在建立实时数据链路',
  '正在校准全球节点坐标',
  '观测界面已就绪',
])
const totalNodes = computed(() => nodesStore.nodes.length)
const onlineNodes = computed(() => nodesStore.nodes.filter(node => node.online).length)
const offlineNodes = computed(() => Math.max(0, totalNodes.value - onlineNodes.value))
const nodeStatusState = computed<'syncing' | 'ready' | 'unavailable'>(() => {
  if (nodesStore.initialized)
    return 'ready'
  if (appStore.connectionError)
    return 'unavailable'
  return 'syncing'
})
const nodeStatusHeadline = computed(() => {
  if (nodeStatusState.value === 'ready')
    return `${onlineNodes.value} ONLINE · ${totalNodes.value} NODES`
  return nodeStatusState.value === 'unavailable'
    ? 'NODE STATUS / UNAVAILABLE'
    : 'NODE STATUS / SYNCHRONIZING'
})
const nodeStatusMeta = computed(() => nodeStatusState.value === 'unavailable' ? 'OFFLINE' : 'SYNC')

// v1.2.8 起封面不再持有自己的地球组件：.lnl-intro-globe 只是布局槽位，
// 唯一的 cobe 引擎由 App.vue 经 Teleport 放入槽位，交接时随飞行壳迁往
// dashboard 槽位。测量与飞行全部由 App.vue 驱动，本组件只负责封面文案
// 与装饰层的淡出。

function handleLogoError(event: Event) {
  const image = event.currentTarget as HTMLImageElement
  if (image.dataset.fallback !== '1' && image.src !== new URL('/favicon.ico', location.href).href) {
    image.dataset.fallback = '1'
    image.src = '/favicon.ico'
    return
  }
  logoVisible.value = false
}

function handleKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented)
    return
  event.preventDefault()
  event.stopPropagation()
  emit('skip')
}

onMounted(() => {
  document.addEventListener('keydown', handleKeydown)
  ;[620, 1460, 2440].forEach((delay, index) => {
    timers.push(window.setTimeout(() => {
      phaseIndex.value = index + 1
    }, delay))
  })
})

onUnmounted(() => {
  document.removeEventListener('keydown', handleKeydown)
  timers.forEach(timer => window.clearTimeout(timer))
})
</script>

<template>
  <div
    class="lnl-intro"
    :class="[
      appStore.isDark ? 'lnl-intro-dark' : 'lnl-intro-light',
      { 'is-editorial': appStore.isEditorial, 'has-globe-handoff': props.handoffReady },
    ]"
    :data-intro-palette="appStore.colorPalette"
    role="status"
    aria-live="polite"
    aria-label="正在连接监控数据"
  >
    <div class="lnl-intro-grid" aria-hidden="true" />
    <div class="lnl-intro-ocean" aria-hidden="true" />

    <div class="lnl-intro-top" aria-hidden="true">
      <span>{{ appStore.brandShortName.toUpperCase() }} / MONITOR SESSION</span>
      <Transition name="telemetry-value" mode="out-in">
        <span :key="nodeStatusHeadline">{{ nodeStatusHeadline }}</span>
      </Transition>
    </div>

    <div class="lnl-intro-scene">
      <div class="lnl-intro-globe">
        <div class="lnl-intro-globe-hud" aria-hidden="true">
          <span class="lnl-intro-logo">
            <img v-if="logoVisible" :src="appStore.brandLogoUrl" alt="" @error="handleLogoError">
            <BrandMark v-else class="size-full" />
          </span>
          <span><i /> LIVE NODE MAP</span>
        </div>
      </div>

      <div class="lnl-intro-copy">
        <span>{{ appStore.brandIntroEyebrow }}</span>
        <strong>{{ appStore.brandName }}</strong>
        <p>
          <Transition name="phase" mode="out-in">
            <span :key="phases[phaseIndex]">{{ phases[phaseIndex] }}</span>
          </Transition>
        </p>
      </div>

      <dl class="lnl-intro-telemetry">
        <div>
          <dt>ONLINE</dt>
          <Transition name="telemetry-value" mode="out-in">
            <dd :key="`online-${nodeStatusState}`" :class="{ 'is-pending': nodeStatusState !== 'ready' }">
              {{ nodeStatusState === 'ready' ? onlineNodes : '—' }}<small>{{ nodeStatusState === 'ready' ? `/${totalNodes}` : nodeStatusMeta }}</small>
            </dd>
          </Transition>
        </div>
        <div>
          <dt>OFFLINE</dt>
          <Transition name="telemetry-value" mode="out-in">
            <dd :key="`offline-${nodeStatusState}`" :class="{ 'is-pending': nodeStatusState !== 'ready' }">
              {{ nodeStatusState === 'ready' ? offlineNodes : '—' }}
            </dd>
          </Transition>
        </div>
        <div>
          <dt>TRANSPORT</dt><dd class="is-text">
            {{ (nodesStore.activeTransport || appStore.rpcTransportMode).toUpperCase() }}
          </dd>
        </div>
      </dl>
    </div>

    <div class="lnl-intro-progress">
      <i />
    </div>
    <div class="lnl-intro-bottom" aria-hidden="true">
      <span>LIVE TOPOLOGY SYNCHRONIZATION</span><span>THEME / {{ appStore.resolvedThemeMode.toUpperCase() }}</span>
    </div>
    <button class="lnl-intro-skip" type="button" @click="emit('skip')">
      跳过
    </button>
  </div>
</template>

<style scoped>
.lnl-intro {
  --intro-bg: var(--background);
  --intro-ink: var(--foreground);
  --intro-muted: var(--muted-foreground);
  --intro-accent: var(--lnl-green);
  --intro-cyan: var(--lnl-cyan);
  position: fixed;
  z-index: var(--lnl-z-intro, 130);
  inset: 0;
  display: grid;
  place-items: center;
  overflow: hidden;
  contain: layout paint style;
  isolation: isolate;
  background-color: var(--intro-bg);
  color: var(--intro-ink);
}

.lnl-intro-light {
  color-scheme: light;
}

.lnl-intro.is-editorial {
  --intro-bg: var(--ed-bg, var(--background));
  --intro-ink: var(--ed-ink, var(--foreground));
  --intro-muted: var(--ed-muted, var(--muted-foreground));
  --intro-accent: var(--ed-accent, var(--lnl-green));
  --intro-cyan: var(--ed-accent-soft, var(--ed-accent, var(--lnl-cyan)));
}

.lnl-intro.is-editorial .lnl-intro-grid {
  background-image:
    linear-gradient(color-mix(in srgb, var(--ed-line-strong, var(--intro-ink)) 26%, transparent) 1px, transparent 1px),
    linear-gradient(
      90deg,
      color-mix(in srgb, var(--ed-line-strong, var(--intro-ink)) 26%, transparent) 1px,
      transparent 1px
    );
  background-size: 56px 56px;
}

.lnl-intro.is-editorial .lnl-intro-ocean {
  display: none;
}

.lnl-intro.is-editorial .lnl-intro-globe-hud {
  border-color: var(--ed-line-strong, color-mix(in srgb, var(--intro-ink) 16%, transparent));
  border-radius: 6px;
  background: color-mix(in srgb, var(--ed-surface-raised, var(--intro-bg)) 92%, transparent);
  box-shadow: 0 12px 32px rgba(20, 20, 19, 0.08);
}

.lnl-intro.is-editorial.lnl-intro-dark .lnl-intro-globe-hud {
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.34);
}

.lnl-intro.is-editorial .lnl-intro-copy > strong {
  font-weight: 600;
  letter-spacing: -0.028em;
}

.lnl-intro.is-editorial .lnl-intro-telemetry {
  border-block-color: var(--ed-line, color-mix(in srgb, var(--intro-ink) 14%, transparent));
}

.lnl-intro.is-editorial .lnl-intro-telemetry div {
  border-right-color: var(--ed-line, color-mix(in srgb, var(--intro-ink) 12%, transparent));
}

.lnl-intro.is-editorial .lnl-intro-skip {
  border-color: var(--ed-line-strong, color-mix(in srgb, var(--intro-ink) 20%, transparent));
  background: color-mix(in srgb, var(--ed-surface-raised, var(--intro-bg)) 86%, transparent);
}

.lnl-intro-grid,
.lnl-intro-ocean {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.lnl-intro-grid {
  background-image:
    linear-gradient(color-mix(in srgb, var(--intro-accent) 5%, transparent) 1px, transparent 1px),
    linear-gradient(90deg, color-mix(in srgb, var(--intro-accent) 5%, transparent) 1px, transparent 1px);
  background-size: 44px 44px;
  mask-image: radial-gradient(circle at 50% 44%, #000, transparent 76%);
  animation: intro-grid-in 1s ease both;
}

.lnl-intro-ocean {
  inset: auto -14% -47%;
  height: 84%;
  opacity: 0.22;
  background-image: radial-gradient(
    circle,
    color-mix(in srgb, var(--intro-accent) 72%, transparent) 0 1px,
    transparent 1.25px
  );
  background-size: 22px 17px;
  mask-image: linear-gradient(transparent, #000 25%, transparent 92%);
  transform: perspective(560px) rotateX(65deg) translate3d(0, 8%, 0);
  transform-origin: top;
  animation: intro-ocean 4.2s cubic-bezier(0.2, 0.72, 0.2, 1) both;
}

.lnl-intro-top,
.lnl-intro-bottom {
  position: absolute;
  z-index: 5;
  right: max(22px, var(--lnl-safe-right, env(safe-area-inset-right, 0px)));
  left: max(22px, var(--lnl-safe-left, env(safe-area-inset-left, 0px)));
  display: flex;
  justify-content: space-between;
  color: var(--intro-muted);
  font: 10px/1.4 var(--font-mono);
  letter-spacing: 0.14em;
}

.lnl-intro-top {
  top: calc(var(--lnl-safe-top, env(safe-area-inset-top, 0px)) + 18px);
}
.lnl-intro-bottom {
  bottom: calc(var(--lnl-safe-bottom, env(safe-area-inset-bottom, 0px)) + 14px);
  font-size: 9.5px;
}

.lnl-intro-scene {
  position: relative;
  z-index: 3;
  display: grid;
  width: min(92vw, 980px);
  grid-template-columns: minmax(300px, 1.08fr) minmax(280px, 0.92fr);
  grid-template-rows: auto auto;
  align-items: center;
  gap: 12px clamp(26px, 5vw, 70px);
}

.lnl-intro-globe {
  position: relative;
  grid-column: 1;
  grid-row: 1 / 3;
  width: min(48vw, 52dvh, 510px);
  aspect-ratio: 1;
  justify-self: end;
  opacity: 0;
  transform: translate3d(-12px, 10px, 0) scale(0.92);
  animation: intro-globe-in 760ms 0.04s cubic-bezier(0.16, 1, 0.3, 1) forwards;
  will-change: opacity, transform;
}

.lnl-intro-globe-hud {
  position: absolute;
  z-index: 4;
  right: 0;
  bottom: 0;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 5px 7px;
  border: 1px solid color-mix(in srgb, var(--intro-accent) 24%, transparent);
  background: color-mix(in srgb, var(--intro-bg) 92%, transparent);
  box-shadow: 0 12px 32px color-mix(in srgb, var(--intro-bg) 55%, transparent);
  color: var(--intro-muted);
  font: 9.5px/1 var(--font-mono);
  letter-spacing: 0.11em;
}

.lnl-intro-globe-hud > span:last-child {
  display: flex;
  align-items: center;
  gap: 5px;
}
.lnl-intro-globe-hud i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--intro-accent);
  box-shadow: 0 0 10px var(--intro-accent);
}
.lnl-intro-logo {
  display: grid;
  width: 28px;
  aspect-ratio: 1;
  place-items: center;
  overflow: hidden;
  border: 1px solid color-mix(in srgb, var(--intro-accent) 32%, transparent);
}
.lnl-intro-logo img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.lnl-intro-logo b {
  font: 600 13px/1 var(--font-display);
}

.lnl-intro-copy {
  grid-column: 2;
  align-self: end;
  min-width: 0;
}
.lnl-intro-copy > span,
.lnl-intro-copy > p {
  font: 10px/1.6 var(--font-mono);
  letter-spacing: 0.13em;
}
.lnl-intro-copy > span {
  color: var(--intro-accent);
}
.lnl-intro-copy > strong {
  display: block;
  max-width: 100%;
  margin-top: 8px;
  overflow-wrap: anywhere;
  font: 400 clamp(40px, 5.8vw, 74px)/0.98 var(--font-display);
  letter-spacing: -0.045em;
}
.lnl-intro-copy > p {
  min-height: 1.6em;
  margin: 12px 0 0;
  color: var(--intro-muted);
}
.lnl-intro-copy > * {
  opacity: 0;
  transform: translateY(9px);
  animation: intro-copy-in 0.56s cubic-bezier(0.22, 1, 0.36, 1) forwards;
}
.lnl-intro-copy > span {
  animation-delay: 0.58s;
}
.lnl-intro-copy > strong {
  animation-delay: 0.7s;
}
.lnl-intro-copy > p {
  animation-delay: 0.84s;
}

.lnl-intro-telemetry {
  grid-column: 2;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  align-self: start;
  margin: 10px 0 0;
  border-block: 1px solid color-mix(in srgb, var(--intro-accent) 18%, transparent);
  opacity: 0;
  animation: intro-copy-in 0.6s 0.98s cubic-bezier(0.22, 1, 0.36, 1) forwards;
}

.lnl-intro-telemetry div {
  min-width: 0;
  padding: 12px 10px;
  border-right: 1px solid color-mix(in srgb, var(--intro-accent) 15%, transparent);
}
.lnl-intro-telemetry div:last-child {
  border-right: 0;
}
.lnl-intro-telemetry dt {
  color: var(--intro-muted);
  font: 9.5px var(--font-mono);
  letter-spacing: 0.12em;
}
.lnl-intro-telemetry dd {
  margin: 5px 0 0;
  color: var(--intro-accent);
  font: 600 20px/1 var(--font-num);
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum' 1;
}
.lnl-intro-telemetry dd.is-text {
  font-size: 10px;
  line-height: 20px;
}
.lnl-intro-telemetry dd.is-pending {
  font-size: 13px;
  letter-spacing: 0.08em;
}
.lnl-intro-telemetry small {
  margin-left: 3px;
  color: var(--intro-muted);
  font-size: 9px;
}

.telemetry-value-enter-active,
.telemetry-value-leave-active {
  transition:
    opacity 160ms ease,
    transform 220ms cubic-bezier(0.16, 1, 0.3, 1);
}
.telemetry-value-enter-from {
  opacity: 0;
  transform: translate3d(0, 5px, 0);
}
.telemetry-value-leave-to {
  opacity: 0;
  transform: translate3d(0, -4px, 0);
}

.lnl-intro-progress {
  position: absolute;
  z-index: 5;
  right: max(24px, 7vw, var(--lnl-safe-right, env(safe-area-inset-right, 0px)));
  bottom: calc(var(--lnl-safe-bottom, env(safe-area-inset-bottom, 0px)) + 34px);
  left: max(24px, 7vw, var(--lnl-safe-left, env(safe-area-inset-left, 0px)));
  height: 1px;
  background: color-mix(in srgb, var(--intro-muted) 17%, transparent);
}
.lnl-intro-progress i {
  display: block;
  width: 100%;
  height: 100%;
  background: linear-gradient(90deg, var(--intro-accent), var(--intro-cyan));
  transform: scaleX(0);
  transform-origin: left;
  animation: intro-track 3.05s cubic-bezier(0.2, 0.72, 0.2, 1) forwards;
}
.lnl-intro-skip {
  position: absolute;
  z-index: 8;
  right: max(24px, var(--lnl-safe-right, env(safe-area-inset-right, 0px)));
  bottom: calc(var(--lnl-safe-bottom, env(safe-area-inset-bottom, 0px)) + 36px);
  min-height: 36px;
  padding: 7px 12px;
  border: 1px solid color-mix(in srgb, var(--intro-accent) 24%, transparent);
  border-radius: var(--lnl-radius-control);
  background: color-mix(in srgb, var(--intro-bg) 78%, transparent);
  color: var(--intro-muted);
  font: 10px/1 var(--font-mono);
  letter-spacing: 0.12em;
  cursor: pointer;
  transition:
    border-color 150ms ease,
    color 150ms ease,
    background-color 150ms ease,
    transform 120ms var(--lnl-ease-out);
}
@media (hover: hover) and (pointer: fine) {
  .lnl-intro-skip:hover {
    border-color: var(--intro-accent);
    background: color-mix(in srgb, var(--intro-accent) 10%, var(--intro-bg));
    color: var(--intro-accent);
  }
}
.lnl-intro-skip:focus-visible {
  border-color: var(--intro-accent);
  background: color-mix(in srgb, var(--intro-accent) 10%, var(--intro-bg));
  color: var(--intro-accent);
}
.lnl-intro-skip:active {
  transform: scale(0.96);
}
.lnl-intro-skip:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--intro-accent) 46%, transparent);
  outline-offset: 2px;
}

@media (pointer: coarse) {
  .lnl-intro-skip {
    min-height: 44px;
    padding: 10px 14px;
  }
}

.phase-enter-active,
.phase-leave-active {
  transition:
    opacity 0.2s ease,
    transform 0.26s cubic-bezier(0.22, 1, 0.36, 1);
}
.phase-enter-from {
  opacity: 0;
  transform: translateY(4px);
}
.phase-leave-to {
  opacity: 0;
  transform: translateY(-4px);
}
.lnl-intro-copy > p span {
  display: inline-block;
}

.lnl-intro:not(.has-globe-handoff).lnl-intro-exit-leave-active .lnl-intro-globe {
  animation: none;
  filter: none;
  transition: opacity 0.42s cubic-bezier(0.4, 0, 0.2, 1);
}
.lnl-intro:not(.has-globe-handoff).lnl-intro-exit-leave-to .lnl-intro-globe {
  opacity: 0;
}
.lnl-intro.lnl-intro-exit-leave-active
  :is(
    .lnl-intro-copy,
    .lnl-intro-telemetry,
    .lnl-intro-top,
    .lnl-intro-bottom,
    .lnl-intro-progress,
    .lnl-intro-skip,
    .lnl-intro-globe-hud
  ) {
  transition:
    opacity 0.42s cubic-bezier(0.4, 0, 0.2, 1),
    transform 0.52s cubic-bezier(0.22, 1, 0.36, 1);
}
.lnl-intro.lnl-intro-exit-leave-to
  :is(
    .lnl-intro-copy,
    .lnl-intro-telemetry,
    .lnl-intro-top,
    .lnl-intro-bottom,
    .lnl-intro-progress,
    .lnl-intro-skip,
    .lnl-intro-globe-hud
  ) {
  opacity: 0;
  transform: translateY(-8px);
}

.lnl-intro.lnl-intro-exit-leave-active {
  transition:
    background-color 0.72s 0.24s cubic-bezier(0.4, 0, 0.2, 1),
    opacity 0.56s 0.34s cubic-bezier(0.4, 0, 0.2, 1);
}
.lnl-intro.lnl-intro-exit-leave-to {
  background-color: transparent;
  opacity: 0;
}
.lnl-intro.lnl-intro-exit-leave-active :is(.lnl-intro-grid, .lnl-intro-ocean) {
  transition:
    opacity 0.7s 0.12s ease,
    transform 0.9s cubic-bezier(0.22, 1, 0.36, 1);
}
.lnl-intro.lnl-intro-exit-leave-to :is(.lnl-intro-grid, .lnl-intro-ocean) {
  opacity: 0;
}
.lnl-intro.lnl-intro-exit-leave-to .lnl-intro-grid {
  transform: scale(1.035);
}
.lnl-intro.lnl-intro-exit-leave-to .lnl-intro-ocean {
  transform: perspective(560px) rotateX(65deg) translate3d(0, -13%, 0);
}

@keyframes intro-grid-in {
  from {
    opacity: 0;
    transform: scale(1.02);
  }
  to {
    opacity: 0.9;
    transform: none;
  }
}
@keyframes intro-ocean {
  from {
    opacity: 0;
    transform: perspective(560px) rotateX(65deg) translate3d(0, 14%, 0);
  }
  to {
    opacity: 0.22;
    transform: perspective(560px) rotateX(65deg) translate3d(0, -7%, 0);
  }
}
@keyframes intro-globe-in {
  to {
    opacity: 1;
    transform: none;
  }
}
@keyframes intro-copy-in {
  to {
    opacity: 1;
    transform: none;
  }
}
@keyframes intro-track {
  0% {
    transform: scaleX(0.015);
  }
  72% {
    transform: scaleX(0.82);
  }
  to {
    transform: scaleX(1);
  }
}

@media (max-width: 680px) {
  .lnl-intro-scene {
    width: min(92vw, 430px);
    grid-template-columns: 1fr;
    grid-template-rows: auto auto auto;
    justify-items: center;
    gap: 6px;
  }
  .lnl-intro-globe {
    grid-column: 1;
    grid-row: auto;
    width: min(86vw, 44dvh, 380px);
    justify-self: center;
  }
  .lnl-intro-copy {
    grid-column: 1;
    width: 100%;
    text-align: center;
  }
  .lnl-intro-copy > strong {
    max-inline-size: 100%;
    font-size: clamp(28px, 8.4vw, 40px);
    line-height: 1.02;
    overflow-wrap: anywhere;
    text-wrap: balance;
    word-break: normal;
  }
  .lnl-intro-copy > span,
  .lnl-intro-copy > p {
    font-size: 9.5px;
  }
  .lnl-intro-telemetry {
    grid-column: 1;
    width: min(100%, 360px);
    margin-top: 7px;
  }
  .lnl-intro-globe-hud {
    right: 2%;
  }
  .lnl-intro-globe-hud > span:last-child {
    display: none;
  }
  .lnl-intro-telemetry div {
    padding: 9px 7px;
  }
  .lnl-intro-top span:last-child,
  .lnl-intro-bottom span:last-child {
    display: none;
  }
}

@media (orientation: landscape) and (max-height: 560px) {
  .lnl-intro-scene {
    width: min(90vw, 820px);
    grid-template-columns: minmax(250px, 0.9fr) minmax(250px, 1.1fr);
    grid-template-rows: auto auto;
  }
  .lnl-intro-globe {
    grid-row: 1 / 3;
    width: min(45vw, 72dvh, 330px);
  }
  .lnl-intro-copy {
    text-align: left;
  }
}

@media (prefers-reduced-motion: reduce) {
  .lnl-intro-grid,
  .lnl-intro-ocean,
  .lnl-intro-globe,
  .lnl-intro-copy > *,
  .lnl-intro-telemetry,
  .lnl-intro-progress i {
    animation: none !important;
    opacity: 1;
    transform: none;
  }
  .phase-enter-active,
  .phase-leave-active,
  .telemetry-value-enter-active,
  .telemetry-value-leave-active,
  .lnl-intro-skip {
    transition: none;
  }
}
</style>

<style>
html.is-motion-reduced .lnl-intro-grid,
html.is-motion-reduced .lnl-intro-ocean,
html.is-motion-reduced .lnl-intro-globe,
html.is-motion-reduced .lnl-intro-copy > *,
html.is-motion-reduced .lnl-intro-telemetry,
html.is-motion-reduced .lnl-intro-progress i {
  animation: none !important;
  opacity: 1;
  transform: none;
}

html.is-motion-reduced .lnl-intro-skip {
  transition: none;
}
</style>
