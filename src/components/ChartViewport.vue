<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { useMotionPreference } from '@/composables/useMotionPreference'
import { scheduleChartActivation } from '@/utils/chartActivationQueue'

const { motionReduced } = useMotionPreference()
const root = ref<HTMLElement | null>(null)
const activated = ref(false)
let observer: IntersectionObserver | null = null
let cancelActivation: (() => void) | null = null

function activateChart(): void {
  if (activated.value || cancelActivation)
    return
  cancelActivation = scheduleChartActivation(() => {
    cancelActivation = null
    activated.value = true
  })
}

onMounted(() => {
  if (!('IntersectionObserver' in window)) {
    activateChart()
    return
  }

  observer = new IntersectionObserver((entries) => {
    if (!entries.some(entry => entry.isIntersecting))
      return
    observer?.disconnect()
    observer = null
    activateChart()
  }, { rootMargin: '160px 0px' })

  if (root.value)
    observer.observe(root.value)
})

onBeforeUnmount(() => {
  observer?.disconnect()
  observer = null
  cancelActivation?.()
  cancelActivation = null
})
</script>

<template>
  <div ref="root" class="h-48 min-h-48" :aria-busy="!activated">
    <div v-if="activated" class="lnl-chart-viewport-inner size-full" :class="{ 'is-motion-reduced': motionReduced }">
      <slot />
    </div>
    <div v-else class="size-full rounded-sm bg-foreground/[0.025]" aria-hidden="true" />
  </div>
</template>

<style scoped>
.lnl-chart-viewport-inner {
  animation: lnl-chart-viewport-in 180ms ease-out both;
}

.lnl-chart-viewport-inner.is-motion-reduced {
  animation: none;
}

@keyframes lnl-chart-viewport-in {
  from {
    opacity: 0;
  }

  to {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .lnl-chart-viewport-inner {
    animation: none;
  }
}
</style>

<style>
html.is-motion-reduced .lnl-chart-viewport-inner {
  animation: none;
}
</style>
