<script setup lang="ts">
import { computed } from 'vue'
import { formatBytes } from '@/utils/helper'

export interface TrafficProgressProps {
  upload: number
  download: number
  trafficLimit: number
  trafficLimitType: 'up' | 'down' | 'min' | 'max' | 'sum'
  uploadColor?: string
  downloadColor?: string
  singleColor?: string
  height?: number | string
  showIndicator?: boolean
}

const props = withDefaults(defineProps<TrafficProgressProps>(), {
  uploadColor: undefined,
  downloadColor: undefined,
  singleColor: undefined,
  height: undefined,
  showIndicator: false,
})

const showProgress = computed(() => props.trafficLimit > 0)

const usedTraffic = computed(() => {
  const { upload, download, trafficLimitType } = props
  switch (trafficLimitType) {
    case 'up': return upload
    case 'down': return download
    case 'min': return Math.min(upload, download)
    case 'max': return Math.max(upload, download)
    case 'sum': return upload + download
    default: return upload + download
  }
})

const totalPercentage = computed(() => {
  if (props.trafficLimit <= 0)
    return 0
  return Math.min((usedTraffic.value / props.trafficLimit) * 100, 100)
})

const uploadPercentage = computed(() => {
  if (props.trafficLimit <= 0)
    return 0
  return Math.min((props.upload / props.trafficLimit) * 100, 100)
})

const downloadPercentage = computed(() => {
  if (props.trafficLimit <= 0)
    return 0
  return Math.min((props.download / props.trafficLimit) * 100, 100)
})

const clampedDownloadPercentage = computed(() => Math.max(0, Math.min(downloadPercentage.value, 100 - uploadPercentage.value)))

const isDualColorMode = computed(() => props.trafficLimitType === 'sum')

const quotaColorClass = computed(() => {
  if (props.trafficLimit <= 0)
    return 'bg-green-600'
  if (totalPercentage.value >= 95)
    return 'bg-red-500'
  if (totalPercentage.value >= 80)
    return 'bg-amber-500'
  return 'bg-green-600'
})

const progressHeight = computed(() => {
  if (props.height === undefined)
    return undefined
  return typeof props.height === 'number' ? `${props.height}px` : props.height
})
</script>

<template>
  <div class="traffic-progress">
    <div v-if="isDualColorMode" class="traffic-progress__rail bg-muted" :style="{ height: progressHeight }">
      <div
        class="traffic-progress__fill"
        :class="totalPercentage >= 95 ? 'bg-red-500' : totalPercentage >= 80 ? 'bg-amber-500' : 'bg-green-600'"
        :style="{ transform: `scaleX(${uploadPercentage / 100})` }"
      />
      <div
        class="traffic-progress__fill traffic-progress__fill--last"
        :class="totalPercentage >= 95 ? 'bg-rose-400' : totalPercentage >= 80 ? 'bg-orange-400' : 'bg-blue-600'"
        :style="{ transform: `translate3d(${uploadPercentage}%, 0, 0) scaleX(${clampedDownloadPercentage / 100})` }"
      />
    </div>

    <div v-else class="traffic-progress__rail bg-muted" :style="{ height: progressHeight }">
      <div
        class="traffic-progress__fill traffic-progress__fill--last"
        :class="quotaColorClass"
        :style="{ transform: `scaleX(${totalPercentage / 100})` }"
      />
    </div>

    <div v-if="showIndicator && showProgress" class="traffic-progress__indicator">
      <span>{{ totalPercentage.toFixed(1) }}%</span>
      <span class="traffic-progress__indicator-detail">
        {{ formatBytes(usedTraffic) }} / {{ formatBytes(trafficLimit) }}
      </span>
    </div>
  </div>
</template>

<style scoped>
.traffic-progress {
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 100%;
}

.traffic-progress__rail {
  position: relative;
  overflow: hidden;
  height: 8px;
  border-radius: 5px;
  transition: background-color 260ms var(--lnl-ease-out);
}

.traffic-progress__fill {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  transform-origin: left center;
  transition:
    transform 320ms var(--lnl-ease-out),
    background-color 260ms var(--lnl-ease-out);
}

.traffic-progress__fill--last {
  border-top-right-radius: 5px;
  border-bottom-right-radius: 5px;
}

@media (prefers-reduced-motion: reduce) {
  .traffic-progress__rail,
  .traffic-progress__fill {
    transition: none;
  }
}

:global(html.is-motion-reduced) .traffic-progress__rail,
:global(html.is-motion-reduced) .traffic-progress__fill {
  transition: none;
}

.traffic-progress__indicator {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12px;
  color: hsl(var(--foreground) / 0.8);
}

.traffic-progress__indicator-detail {
  color: hsl(var(--muted-foreground));
}
</style>
