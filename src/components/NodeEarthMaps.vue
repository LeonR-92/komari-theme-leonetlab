<script setup lang="ts">
import type { EChartsOption } from 'echarts/types/dist/shared'
import type { NodeData } from '@/stores/nodes'
import { computed, onMounted, ref } from 'vue'
import VChart from 'vue-echarts'
import { Empty } from '@/components/ui/empty'
import { Spinner } from '@/components/ui/spinner'
import { useMotionPreference } from '@/composables/useMotionPreference'
import { EDITORIAL_ACCENT_COLORS, EDITORIAL_THEME_COLORS, PALETTE_ACCENT_COLORS, useAppStore } from '@/stores/app'
import { useNodesStore } from '@/stores/nodes'
import { ensureWorldMapRegistered } from '@/utils/echartsWorldMap'
import { getCoordByCode, getCountryCodeFromRegion } from '@/utils/geoHelper'
import { escapeHtmlText } from '@/utils/helper'
import { isMobileLike } from '@/utils/mobilePerf'
import { getRegionDisplayName } from '@/utils/regionHelper'
import '@/utils/echarts'

interface EarthMapPoint {
  code: string
  name: string
  coord: [number, number]
  online: number
  total: number
}

const props = defineProps<{
  nodes?: NodeData[]
  framed?: boolean
}>()

const appStore = useAppStore()
const { motionReduced } = useMotionPreference()
const nodesStore = useNodesStore()
const displayNodes = computed(() => props.nodes ?? nodesStore.earthNodes)
const mapName = ref<string>()
const loading = ref(true)
const loadError = ref<string | null>(null)

const regionDisplayNames = typeof Intl.DisplayNames === 'function'
  ? new Intl.DisplayNames(['zh-Hans'], { type: 'region' })
  : null

function resolveCountryDisplayName(region: string, code: string): string {
  const regionName = getRegionDisplayName(region)
  if (regionName !== region)
    return regionName

  return regionDisplayNames?.of(code) ?? code
}

const points = computed<EarthMapPoint[]>(() => {
  const map = new Map<string, EarthMapPoint>()
  for (const node of displayNodes.value) {
    const code = getCountryCodeFromRegion(node.region)
    if (!code)
      continue
    const coord = getCoordByCode(code)
    if (!coord)
      continue
    const current = map.get(code)
    if (!current) {
      map.set(code, {
        code,
        name: resolveCountryDisplayName(node.region, code),
        coord,
        online: node.online ? 1 : 0,
        total: 1,
      })
      continue
    }
    current.total += 1
    current.online += node.online ? 1 : 0
  }

  return Array.from(map.values()).sort((a, b) => b.online - a.online || b.total - a.total)
})

const totalServers = computed(() => displayNodes.value.length)
const onlineServers = computed(() => displayNodes.value.filter(node => node.online).length)
const offlineServers = computed(() => totalServers.value - onlineServers.value)

function hexToRgba(hex: string, alpha: number): string {
  const normalized = hex.replace('#', '').trim()
  const r = Number.parseInt(normalized.slice(0, 2), 16)
  const g = Number.parseInt(normalized.slice(2, 4), 16)
  const b = Number.parseInt(normalized.slice(4, 6), 16)
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b))
    return `rgba(16, 185, 129, ${alpha})`
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

const chartThemeColors = computed(() => {
  const mode = appStore.isDark ? 'dark' : 'light'
  const accent = appStore.isEditorial
    ? (EDITORIAL_ACCENT_COLORS[appStore.editorialAccent]?.[mode]?.primary ?? '#d97757')
    : (PALETTE_ACCENT_COLORS[appStore.colorPalette]?.[mode]?.primary ?? '#167a56')
  if (appStore.isEditorial) {
    const edPaper = EDITORIAL_THEME_COLORS[appStore.editorialAccent]?.[mode] ?? EDITORIAL_THEME_COLORS.terracotta[mode]
    return {
      areaColor: appStore.isDark ? 'rgba(244, 242, 236, 0.09)' : 'rgba(20, 20, 19, 0.07)',
      borderColor: appStore.isDark ? 'rgba(244, 242, 236, 0.07)' : 'rgba(20, 20, 19, 0.08)',
      hoverBorderColor: hexToRgba(accent, appStore.isDark ? 0.9 : 0.88),
      activeAreaColor: hexToRgba(accent, appStore.isDark ? 0.52 : 0.36),
      offlineAreaColor: appStore.isDark ? 'rgba(212, 163, 93, 0.32)' : 'rgba(184, 134, 68, 0.24)',
      activeBorderColor: hexToRgba(accent, appStore.isDark ? 0.95 : 0.92),
      offlineBorderColor: appStore.isDark ? 'rgba(212, 163, 93, 0.8)' : 'rgba(184, 134, 68, 0.85)',
      tooltipBg: hexToRgba(edPaper, 0.96),
      tooltipText: appStore.isDark ? '#f5f1ea' : '#141413',
      tooltipBorder: hexToRgba(accent, appStore.isDark ? 0.28 : 0.22),
    }
  }
  return {
    areaColor: appStore.isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.06)',
    borderColor: appStore.isDark ? 'rgba(255, 255, 255, 0.06)' : 'rgba(15, 23, 42, 0.06)',
    hoverBorderColor: hexToRgba(accent, appStore.isDark ? 0.9 : 0.85),
    activeAreaColor: hexToRgba(accent, appStore.isDark ? 0.52 : 0.36),
    offlineAreaColor: appStore.isDark ? 'rgba(234, 179, 8, 0.32)' : 'rgba(202, 138, 4, 0.22)',
    activeBorderColor: hexToRgba(accent, appStore.isDark ? 0.95 : 0.92),
    offlineBorderColor: appStore.isDark ? 'rgba(234, 179, 8, 0.8)' : 'rgba(202, 138, 4, 0.88)',
    tooltipBg: appStore.isDark ? 'rgba(28, 34, 32, 0.95)' : 'rgba(255, 255, 255, 0.95)',
    tooltipText: appStore.isDark ? 'rgba(255, 255, 255, 0.9)' : 'rgba(15, 23, 42, 0.9)',
    tooltipBorder: appStore.isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.1)',
  }
})

const pointsByCode = computed(() => new Map(points.value.map(point => [point.code, point])))

const chartInitOptions = {
  renderer: 'canvas' as const,
  devicePixelRatio: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 3) : 2,
}

const mapSeriesData = computed(() => points.value.map(point => ({
  name: point.code,
  value: point.total,
  itemStyle: {
    areaColor: point.online > 0
      ? chartThemeColors.value.activeAreaColor
      : chartThemeColors.value.offlineAreaColor,
    borderColor: point.online > 0
      ? chartThemeColors.value.activeBorderColor
      : chartThemeColors.value.offlineBorderColor,
    borderWidth: 0.5,
  },
  emphasis: {
    itemStyle: {
      areaColor: point.online > 0
        ? chartThemeColors.value.activeAreaColor
        : chartThemeColors.value.offlineAreaColor,
      borderColor: point.online > 0
        ? chartThemeColors.value.activeBorderColor
        : chartThemeColors.value.offlineBorderColor,
    },
  },
})))

const chartOption = computed<EChartsOption>(() => ({
  // 移动端与简化动效模式关闭地图动画，减少持续 GPU/CPU 负载
  animation: !isMobileLike && !motionReduced.value,
  animationDurationUpdate: 300,
  animationEasingUpdate: 'cubicOut',
  tooltip: {
    trigger: 'item',
    confine: true,
    backgroundColor: chartThemeColors.value.tooltipBg,
    borderColor: chartThemeColors.value.tooltipBorder,
    borderWidth: 1,
    padding: [6, 10],
    textStyle: {
      color: chartThemeColors.value.tooltipText,
      fontSize: 12,
    },
    formatter: (params: unknown) => {
      const name = typeof (params as { name?: unknown })?.name === 'string'
        ? (params as { name: string }).name
        : ''
      const point = pointsByCode.value.get(name)
      if (!point)
        return ''
      const selectedHint = appStore.nodeRegionFilter === point.code ? ' · 已筛选（点击取消）' : ' · 点击筛选'
      return `<div style="font-weight:600;margin-bottom:2px">${escapeHtmlText(point.name)} (${escapeHtmlText(point.code)})</div><div style="font-size:11px;opacity:0.8">在线 ${point.online} / 总计 ${point.total} 台${selectedHint}</div>`
    },
  },
  series: [
    {
      type: 'map',
      map: mapName.value,
      roam: false,
      selectedMode: false,
      left: 'center',
      top: 'center',
      width: '100%',
      height: '100%',
      layoutCenter: ['50%', '50%'],
      layoutSize: '168%',
      emphasis: {
        label: { show: false },
        itemStyle: {
          areaColor: chartThemeColors.value.borderColor,
          borderColor: chartThemeColors.value.hoverBorderColor,
          borderWidth: 0.5,
        },
      },
      itemStyle: {
        areaColor: chartThemeColors.value.areaColor,
        borderColor: chartThemeColors.value.borderColor,
        borderWidth: 0.5,
      },
      data: mapSeriesData.value,
      label: { show: false },
    },
  ],
}))

function handleMapClick(params: unknown) {
  const name = typeof (params as { name?: unknown })?.name === 'string'
    ? (params as { name: string }).name
    : ''
  if (!name || !pointsByCode.value.has(name))
    return
  appStore.nodeRegionFilter = appStore.nodeRegionFilter === name ? '' : name
  const section = document.querySelector('.ed-nodes-section, .node-info')
  section?.scrollIntoView({ behavior: motionReduced.value ? 'auto' : 'smooth', block: 'start' })
}

onMounted(async () => {
  loading.value = true
  loadError.value = null

  try {
    mapName.value = await ensureWorldMapRegistered()
  }
  catch (error) {
    loadError.value = error instanceof Error ? error.message : '地图资源加载失败'
  }
  finally {
    loading.value = false
  }
})
</script>

<template>
  <div class="relative h-full border-none" content-class="h-full !p-0">
    <div class="relative flex h-88 flex-col items-center">
      <div
        v-if="totalServers > 0"
        class="absolute top-0 right-0 z-2 text-[10px] text-muted-foreground pointer-events-none flex gap-2 items-center backdrop-blur-lg bg-background/60 rounded px-2 py-0.5"
      >
        <div v-if="onlineServers > 0" class="flex items-center gap-1">
          <span
            class="inline-block size-1.5 rounded-full bg-green-600"
            :class="!motionReduced && 'animate-pulse motion-reduce:animate-none'"
          />
          <span class="text-green-600">{{ onlineServers }}</span>
        </div>
        <div v-if="offlineServers > 0" class="flex items-center gap-1">
          <span
            class="inline-block size-1.5 rounded-full bg-yellow-600"
            :class="!motionReduced && 'animate-pulse motion-reduce:animate-none'"
          />
          <span class="text-yellow-600">{{ offlineServers }}</span>
        </div>
      </div>

      <div class="relative z-[3] flex-1 w-full" :class="props.framed ? 'overflow-hidden rounded-xl' : '-translate-y-1/6'">
        <Spinner :show="loading" class="h-full w-full" content-class="!bg-transparent">
          <VChart
            v-if="mapName"
            :option="chartOption"
            :init-options="chartInitOptions"
            autoresize
            class="h-full w-full cursor-pointer"
            @click="handleMapClick"
          />
          <Empty
            v-else-if="loadError"
            description="地图资源加载失败"
            class="h-full"
          />
        </Spinner>
      </div>
    </div>
  </div>
</template>
