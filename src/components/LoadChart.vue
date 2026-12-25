<script setup lang="ts">
import type { ComponentPublicInstance } from 'vue'
import type { RecordFormat } from '@/utils/recordHelper'
import type { MetricSeries, StatusRecord } from '@/utils/rpc'
import { Icon } from '@iconify/vue'
import { useDocumentVisibility, useIntervalFn, useMediaQuery } from '@vueuse/core'
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import VChart from 'vue-echarts'
import ChartViewport from '@/components/ChartViewport.vue'
import { CardX } from '@/components/ui/card-x'
import { DataTooltip } from '@/components/ui/data-tooltip'
import { Empty } from '@/components/ui/empty'
import { Spinner } from '@/components/ui/spinner'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAnnouncer } from '@/composables/useAnnouncer'
import { useBackgroundSurface } from '@/composables/useBackgroundSurface'
import { useMotionPreference } from '@/composables/useMotionPreference'
import { EDITORIAL_ACCENT_COLORS, EDITORIAL_THEME_COLORS, useAppStore } from '@/stores/app'
import { useNodesStore } from '@/stores/nodes'
import { alignGpuHistorySeries, GPU_HISTORY_FALLBACK_MAX_HOURS } from '@/utils/gpuHistory'
import { escapeHtmlText, formatBytes, formatBytesSplit } from '@/utils/helper'
import {
  isGpuHistoryUnsupportedForSession,
  isMetricCapabilityUnavailable,
  listAvailableMetricDefinitions,
  markGpuHistoryUnsupportedForSession,
} from '@/utils/metricCapabilities'
import {
  computeBinaryByteAxis,
  fillMissingTimePoints,
  formatAxisTimeLabel,
  formatTooltipTimeLabel,
  getAdaptiveHistoryDisplayIntervalSeconds,
  getHistoryDisplayIntervalSeconds,
  getSparsePointSymbolSize,
  isCrossDayRange,
} from '@/utils/recordHelper'
import { getSharedRpc, RpcError, synthesizeGpuMetricSeriesFromDevices } from '@/utils/rpc'
import '@/utils/echarts' // 共享 ECharts 配置

const props = defineProps<{
  uuid: string
}>()

const appStore = useAppStore()
const { announce } = useAnnouncer()
const { hasCustomBackground, pickSurfaceClass } = useBackgroundSurface()
const { motionReduced } = useMotionPreference()
const nodesStore = useNodesStore()
const documentVisibility = useDocumentVisibility()
const compactCharts = useMediaQuery('(max-width: 640px)')

// 未加载设置时沿用内置保留期；旧版 > 0 时优先旧版，Komari 1.6+/1.7+ 置 0 后迁移至 metric_retention_days 时回退新版天数。
const maxRecordPreserveTime = computed(() => {
  const legacy = appStore.publicSettings?.record_preserve_time
  const unifiedDays = appStore.publicSettings?.metric_retention_days
  const legacyHours = typeof legacy === 'number' && Number.isFinite(legacy) ? Math.max(0, legacy) : null
  const unifiedHours = typeof unifiedDays === 'number' && Number.isFinite(unifiedDays) ? Math.max(0, Math.round(unifiedDays * 24)) : null
  if (legacyHours !== null && legacyHours > 0)
    return legacyHours
  if (unifiedHours !== null && unifiedHours > 0)
    return unifiedHours
  if (legacyHours === 0 || unifiedHours === 0)
    return 0
  return 720
})
const historyRecordsEnabled = computed(() => appStore.publicSettings?.record_enabled !== false
  && maxRecordPreserveTime.value > 0)

// 与主题清单及全局节点轮询共用统一解析，保持前后台一致
const dataUpdateInterval = computed(() => appStore.dataUpdateIntervalMs)

// 使用 store 中的 isDark computed
const isDark = computed(() => appStore.isDark)

// 恢复正式版的指标辨识色；Editorial 模式下使用 Anthropic 低饱和印刷色板。
const chartColors = computed(() => {
  if (appStore.isEditorial) {
    const mode = isDark.value ? 'dark' : 'light'
    const lead = (EDITORIAL_ACCENT_COLORS[appStore.editorialAccent]?.[mode] ?? EDITORIAL_ACCENT_COLORS.terracotta[mode]).primary
    if (mode === 'dark') {
      return {
        primary: lead,
        primaryAreaStrong: `${lead}33`,
        primaryAreaFaint: `${lead}05`,
        secondary: '#d4a35d',
        tertiary: '#84a881',
        tertiaryAreaStrong: 'rgba(132, 168, 129, 0.24)',
        tertiaryAreaFaint: 'rgba(132, 168, 129, 0.02)',
        networkUp: '#7ca886',
        quaternary: '#7aa5d4',
        quaternaryAreaStrong: 'rgba(122, 165, 212, 0.22)',
        quaternaryAreaFaint: 'rgba(122, 165, 212, 0.02)',
        quinary: '#7aa5d4',
      }
    }
    return {
      primary: lead,
      primaryAreaStrong: `${lead}2B`,
      primaryAreaFaint: `${lead}05`,
      secondary: '#b88644',
      tertiary: '#6e8b6b',
      tertiaryAreaStrong: 'rgba(110, 139, 107, 0.22)',
      tertiaryAreaFaint: 'rgba(110, 139, 107, 0.02)',
      networkUp: '#5f8a6e',
      quaternary: '#5c86b4',
      quaternaryAreaStrong: 'rgba(92, 134, 180, 0.2)',
      quaternaryAreaFaint: 'rgba(92, 134, 180, 0.02)',
      quinary: '#5c86b4',
    }
  }
  return {
    primary: '#FF6B6B',
    primaryAreaStrong: 'rgba(255, 107, 107, 0.25)',
    primaryAreaFaint: 'rgba(255, 107, 107, 0.02)',
    secondary: '#FFB347',
    tertiary: '#4ECDC4',
    tertiaryAreaStrong: 'rgba(78, 205, 196, 0.25)',
    tertiaryAreaFaint: 'rgba(78, 205, 196, 0.02)',
    networkUp: '#34D399',
    quaternary: '#60A5FA',
    quaternaryAreaStrong: 'rgba(96, 165, 250, 0.22)',
    quaternaryAreaFaint: 'rgba(96, 165, 250, 0.02)',
    quinary: '#60A5FA',
  }
})

// 图表主题相关颜色
const chartThemeColors = computed(() => {
  if (appStore.isEditorial) {
    const mode = isDark.value ? 'dark' : 'light'
    const edPaper = EDITORIAL_THEME_COLORS[appStore.editorialAccent]?.[mode] ?? EDITORIAL_THEME_COLORS.terracotta[mode]
    return {
      text: isDark.value ? '#f5f1ea' : '#141413',
      textSecondary: isDark.value ? '#aba498' : '#5c5952',
      textTertiary: isDark.value ? '#827b70' : '#827e74',
      borderColor: isDark.value ? 'rgba(245, 241, 234, 0.14)' : 'rgba(20, 20, 19, 0.1)',
      splitLineColor: isDark.value ? 'rgba(245, 241, 234, 0.08)' : 'rgba(20, 20, 19, 0.07)',
      tooltipBg: edPaper,
      tooltipShadow: isDark.value ? 'rgba(0, 0, 0, 0.45)' : 'rgba(20, 20, 19, 0.09)',
      crosshairColor: isDark.value ? 'rgba(245, 241, 234, 0.18)' : 'rgba(20, 20, 19, 0.12)',
    }
  }
  return {
    text: isDark.value ? 'rgba(255, 255, 255, 0.85)' : 'rgba(0, 0, 0, 0.85)',
    textSecondary: isDark.value ? 'rgba(255, 255, 255, 0.55)' : 'rgba(0, 0, 0, 0.55)',
    textTertiary: isDark.value ? 'rgba(255, 255, 255, 0.35)' : 'rgba(0, 0, 0, 0.35)',
    borderColor: isDark.value ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.1)',
    splitLineColor: isDark.value ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.06)',
    tooltipBg: isDark.value ? 'rgba(40, 40, 40, 0.95)' : 'rgba(255, 255, 255, 0.8)',
    tooltipShadow: isDark.value ? 'rgba(0, 0, 0, 0.4)' : 'rgba(0, 0, 0, 0.06)',
    crosshairColor: isDark.value ? 'rgba(255, 255, 255, 0.15)' : 'rgba(0, 0, 0, 0.1)',
  }
})

// 通用 Tooltip 配置
const baseTooltipConfig = computed(() => ({
  trigger: 'axis' as const,
  confine: true,
  backgroundColor: chartThemeColors.value.tooltipBg,
  borderColor: 'transparent',
  borderWidth: 0,
  borderRadius: 6,
  textStyle: {
    color: chartThemeColors.value.text,
    fontSize: 12,
    lineHeight: 20,
  },
  extraCssText: `${hasCustomBackground.value ? 'backdrop-filter: blur(5px);' : ''}z-index:9;box-shadow:0 0 0 1px ${chartThemeColors.value.tooltipShadow}, 0 0 16px ${chartThemeColors.value.tooltipShadow}`,
  axisPointer: {
    type: 'cross' as const,
    crossStyle: {
      color: chartThemeColors.value.textTertiary,
    },
    lineStyle: {
      color: chartThemeColors.value.crosshairColor,
      width: 1,
      type: 'dashed' as const,
    },
    shadowStyle: {
      color: chartThemeColors.value.crosshairColor,
    },
  },
}))

const chartMargin = computed(() => compactCharts.value
  ? { top: 28, right: 10, bottom: 30, left: 44 }
  : { top: 30, right: 24, bottom: 32, left: 56 })
const chartMarginWithLegend = computed(() => compactCharts.value
  ? { top: 28, right: 10, bottom: 50, left: 44 }
  : { top: 30, right: 24, bottom: 52, left: 56 })
// ECharts 动画全平台启用：首次加载、手动刷新与切区间播左→右绘制，实时刷新平滑过渡。
const realtimeBackgroundUpdate = ref(false)
const manualRefreshing = ref(false)
const chartInitOptions = {
  renderer: 'canvas' as const,
  devicePixelRatio: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 3) : 2,
}
const chartInstances = new Map<string, InstanceType<typeof VChart>>()
const chartRefBinders = new Map<string, (el: Element | ComponentPublicInstance | null) => void>()

function bindChartRef(key: string): (el: Element | ComponentPublicInstance | null) => void {
  const existing = chartRefBinders.get(key)
  if (existing)
    return existing
  const binder = (el: Element | ComponentPublicInstance | null) => {
    if (el)
      chartInstances.set(key, el as InstanceType<typeof VChart>)
    else
      chartInstances.delete(key)
  }
  chartRefBinders.set(key, binder)
  return binder
}

function clearChartsForRedraw(onlyKey?: string): void {
  if (motionReduced.value)
    return
  if (onlyKey) {
    chartInstances.get(onlyKey)?.chart?.clear()
    return
  }
  chartInstances.forEach(instance => instance.chart?.clear())
}

const chartAnimationConfig = computed(() => ({
  animation: !motionReduced.value,
  animationDuration: compactCharts.value ? 420 : 540,
  animationDurationUpdate: realtimeBackgroundUpdate.value ? 260 : 320,
  animationEasing: 'cubicOut' as const,
  animationEasingUpdate: 'cubicOut' as const,
}))

// 视图选项
const presetViews = [
  { label: '4 小时', hours: 4 },
  { label: '1 天', hours: 24 },
  { label: '7 天', hours: 168 },
  { label: '30 天', hours: 720 },
]

// 可用视图列表
const availableViews = computed(() => {
  const views: { label: string, hours?: number }[] = [{ label: '实时' }]
  if (!historyRecordsEnabled.value)
    return views

  const maxHours = maxRecordPreserveTime.value

  for (const v of presetViews) {
    if (maxHours >= v.hours) {
      views.push({ label: v.label, hours: v.hours })
    }
  }

  if (maxHours > 0 && !presetViews.some(v => v.hours === maxHours)) {
    const label = maxHours % 24 === 0
      ? `${Math.floor(maxHours / 24)} 天`
      : `${maxHours} 小时`
    views.push({ label, hours: maxHours })
  }

  return views
})

// 当前选中的视图
const selectedView = ref<string>('实时')
const selectedHours = computed(() => {
  const view = availableViews.value.find(v => v.label === selectedView.value)
  return view?.hours
})
const isRealtime = computed(() => selectedView.value === '实时')

// 数据状态
const remoteData = shallowRef<StatusRecord[]>([])
const historyWindowToMs = ref<number | null>(null)
const loading = ref(false)
const isInitialLoad = ref(true) // 是否为首次加载（用于控制实时模式下的 NSpin 显示）
const error = ref<string | null>(null)
/** 单调递增请求序号：过期响应直接丢弃，防止慢历史响应覆盖新数据 */
let fetchRequestId = 0
let baseFetchInFlight = false

interface HistoryCacheEntry {
  fetchedAt: number
  records: StatusRecord[]
  windowToMs: number | null
}

const HISTORY_CACHE_TTL_MS = 60_000
const HISTORY_CACHE_MAX_ENTRIES = 8
const historyCache = new Map<string, HistoryCacheEntry>()
const historyRequests = new Map<string, Promise<{ records: StatusRecord[], windowToMs: number | null }>>()

// 节点信息
const nodeInfo = computed(() => nodesStore.nodesByUuid.get(props.uuid))
const isNodeOffline = computed(() => nodeInfo.value?.online === false)

// 判断主控上报时钟是否与本地时间基本同步（避免静态测试夹具被当前时间拉空）
const isBackendClockLive = computed(() => {
  const now = Date.now()
  return nodesStore.nodes.some((node) => {
    const t = node.time ? Date.parse(node.time) : Number.NaN
    return Number.isFinite(t) && Math.abs(now - t) <= 10 * 60_000
  })
})

// RPC 客户端
const rpc = getSharedRpc()

function historyCacheKey(uuid: string, hours: number): string {
  return `${uuid}|${hours}`
}

function rememberHistory(key: string, records: StatusRecord[], windowToMs: number | null): void {
  historyCache.delete(key)
  historyCache.set(key, { fetchedAt: Date.now(), records, windowToMs })
  while (historyCache.size > HISTORY_CACHE_MAX_ENTRIES) {
    const oldestKey = historyCache.keys().next().value
    if (typeof oldestKey !== 'string')
      break
    historyCache.delete(oldestKey)
  }
}

async function loadHistoryRecords(uuid: string, hours: number, forceRefresh = false): Promise<{ records: StatusRecord[], windowToMs: number | null }> {
  const key = historyCacheKey(uuid, hours)
  if (!forceRefresh) {
    const cached = historyCache.get(key)
    if (cached && Date.now() - cached.fetchedAt <= HISTORY_CACHE_TTL_MS)
      return { records: cached.records, windowToMs: cached.windowToMs }
  }

  const pending = historyRequests.get(key)
  if (pending)
    return pending

  const request = rpc.getLoadRecords(uuid, hours, 'all', 4000)
    .then(({ records, to }) => {
      const parsedTo = to ? Date.parse(to) : Number.NaN
      const windowToMs = Number.isFinite(parsedTo) ? parsedTo : null
      rememberHistory(key, records, windowToMs)
      return { records, windowToMs }
    })
    .finally(() => historyRequests.delete(key))
  historyRequests.set(key, request)
  return request
}

// ==================== 数据获取 ====================

function isSyntheticZeroStatusRecord(r: StatusRecord): boolean {
  return r.cpu === 0
    && r.ram === 0
    && r.disk === 0
    && r.process === 0
    && r.net_in === 0
    && r.net_out === 0
}

function hasAnyBaseTelemetry(record: RecordFormat): boolean {
  return [
    record.cpu,
    record.load,
    record.ram,
    record.swap,
    record.disk,
    record.net_in,
    record.net_out,
    record.process,
    record.connections,
    record.connections_udp,
  ].some(isFiniteValue)
}

function statusToRecordFormat(records: StatusRecord[]): RecordFormat[] {
  return records.map((r) => {
    // 识别并过滤节点离线时的全零合成占位采样，防止绘制出贴底伪曲线
    if (isSyntheticZeroStatusRecord(r)) {
      return {
        client: r.client,
        time: r.time,
        cpu: null,
        gpu: null,
        gpu_usage: null,
        gpu_memory: null,
        ram: null,
        ram_total: r.ram_total ?? null,
        swap: null,
        swap_total: r.swap_total ?? null,
        load: null,
        temp: null,
        disk: null,
        disk_total: r.disk_total ?? null,
        net_in: null,
        net_out: null,
        net_total_up: r.net_total_up ?? null,
        net_total_down: r.net_total_down ?? null,
        process: null,
        connections: null,
        connections_udp: null,
      }
    }
    return {
      client: r.client,
      time: r.time,
      cpu: r.cpu ?? null,
      gpu: r.gpu ?? null,
      gpu_usage: null,
      gpu_memory: null,
      ram: r.ram ?? null,
      ram_total: r.ram_total ?? null,
      swap: r.swap ?? null,
      swap_total: r.swap_total ?? null,
      load: r.load ?? null,
      temp: r.temp ?? null,
      disk: r.disk ?? null,
      disk_total: r.disk_total ?? null,
      net_in: r.net_in ?? null,
      net_out: r.net_out ?? null,
      net_total_up: r.net_total_up ?? null,
      net_total_down: r.net_total_down ?? null,
      process: r.process ?? null,
      connections: r.connections ?? null,
      connections_udp: r.connections_udp ?? null,
    }
  })
}

async function fetchRecentData(options: { redraw?: boolean } = {}) {
  if (!props.uuid)
    return

  const requestId = ++fetchRequestId
  baseFetchInFlight = true

  // 只在首次加载时显示 loading
  if (isInitialLoad.value) {
    loading.value = true
  }
  error.value = null

  try {
    const result = await rpc.getNodeRecentStatus(props.uuid)
    if (requestId !== fetchRequestId)
      return
    const rawRecords = Array.isArray(result?.records) ? result.records : []
    const minValidTs = Date.UTC(1971, 0, 1)
    const records = rawRecords
      .filter((r): r is StatusRecord => Boolean(r && typeof r === 'object' && typeof r.time === 'string' && Date.parse(r.time) >= minValidTs))
      .sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
    const maxLength = 150
    if (options.redraw)
      clearChartsForRedraw()
    historyWindowToMs.value = null
    remoteData.value = records.slice(-maxLength)
  }
  catch (err) {
    if (requestId !== fetchRequestId)
      return
    error.value = err instanceof Error ? err.message : '获取数据失败'
    // 实时模式单次轮询失败保留旧数据，避免图表被清空
  }
  finally {
    if (requestId === fetchRequestId) {
      baseFetchInFlight = false
      loading.value = false
      isInitialLoad.value = false
    }
  }
}

async function fetchHistoryData(options: { forceRefresh?: boolean, redraw?: boolean } = {}) {
  const hours = selectedHours.value
  if (!props.uuid || !historyRecordsEnabled.value || hours === undefined)
    return

  const requestId = ++fetchRequestId
  baseFetchInFlight = true

  loading.value = true
  error.value = null

  try {
    const { records, windowToMs } = await loadHistoryRecords(props.uuid, hours, options.forceRefresh === true)
    if (requestId !== fetchRequestId)
      return
    if (options.redraw)
      clearChartsForRedraw()
    historyWindowToMs.value = windowToMs
    remoteData.value = records
  }
  catch (err) {
    if (requestId !== fetchRequestId)
      return
    error.value = err instanceof Error ? err.message : '获取数据失败'
    historyWindowToMs.value = null
    remoteData.value = []
  }
  finally {
    if (requestId === fetchRequestId) {
      baseFetchInFlight = false
      loading.value = false
    }
  }
}

async function fetchData(options: { forceRefresh?: boolean, redraw?: boolean } = {}) {
  if (isRealtime.value) {
    await fetchRecentData({ redraw: options.redraw })
  }
  else {
    await fetchHistoryData({ forceRefresh: options.forceRefresh, redraw: options.redraw })
  }
}

// ==================== 数据处理 ====================

const formattedRemoteData = computed(() => statusToRecordFormat(remoteData.value))

const historyDisplayIntervalSeconds = computed(() => {
  if (isRealtime.value)
    return 0
  const hours = selectedHours.value || 4
  const minimumIntervalSec = getHistoryDisplayIntervalSeconds(hours)
  return getAdaptiveHistoryDisplayIntervalSeconds(formattedRemoteData.value, minimumIntervalSec)
})

function resolveTimelineEndMs(lastRecordMs: number, windowHours: number, minGapMs: number): number {
  const windowMs = Math.max(1, windowHours) * 3600_000
  let effectiveEnd = lastRecordMs
  const toMs = historyWindowToMs.value
  if (toMs !== null && Number.isFinite(toMs) && toMs > effectiveEnd && toMs - effectiveEnd < windowMs)
    effectiveEnd = toMs

  const now = Date.now()
  if ((isNodeOffline.value || isBackendClockLive.value) && now > effectiveEnd && now - effectiveEnd > minGapMs && now - effectiveEnd < windowMs)
    effectiveEnd = now

  return effectiveEnd
}

function padRealtimeOfflineTail(data: RecordFormat[]): RecordFormat[] {
  if (!data.length || !isNodeOffline.value || !isBackendClockLive.value)
    return data
  const lastRecord = data.at(-1)
  const lastMs = lastRecord ? Date.parse(lastRecord.time) : Number.NaN
  const now = Date.now()
  const gapMs = now - lastMs
  if (!lastRecord || !Number.isFinite(lastMs) || gapMs <= 30_000 || gapMs > 2 * 3600_000)
    return data

  const deltas: number[] = []
  for (let i = 1; i < data.length; i++) {
    const prev = Date.parse(data[i - 1]!.time)
    const curr = Date.parse(data[i]!.time)
    if (Number.isFinite(prev) && Number.isFinite(curr) && curr > prev)
      deltas.push(curr - prev)
  }
  deltas.sort((a, b) => a - b)
  const medianDelta = deltas.length ? deltas[Math.floor(deltas.length / 2)]! : 10_000
  const stepMs = Math.max(5_000, Math.min(60_000, medianDelta), Math.ceil(gapMs / 48))
  const template: RecordFormat = {
    client: lastRecord.client,
    time: lastRecord.time,
    cpu: null,
    gpu: null,
    gpu_usage: null,
    gpu_memory: null,
    ram: null,
    ram_total: lastRecord.ram_total,
    swap: null,
    swap_total: lastRecord.swap_total,
    load: null,
    temp: null,
    disk: null,
    disk_total: lastRecord.disk_total,
    net_in: null,
    net_out: null,
    net_total_up: lastRecord.net_total_up,
    net_total_down: lastRecord.net_total_down,
    process: null,
    connections: null,
    connections_udp: null,
  }
  const padded = [...data]
  for (let t = lastMs + stepMs; t <= now; t += stepMs)
    padded.push({ ...template, time: new Date(t).toISOString() })
  return padded.slice(-180)
}

const chartData = computed(() => {
  const data = formattedRemoteData.value
  if (!data.length)
    return []

  if (isRealtime.value) {
    return padRealtimeOfflineTail(data)
  }

  // 过滤全零合成占位行后再做时间格对齐，避免占位时间戳挤占同格有效样本或虚拉时间尾端。
  const realSamples = data.filter(hasAnyBaseTelemetry)
  if (!realSamples.length)
    return []

  const hours = selectedHours.value || 4
  const intervalSec = historyDisplayIntervalSeconds.value
  const lastMs = Date.parse(realSamples.at(-1)!.time)
  const effectiveEndMs = Number.isFinite(lastMs)
    ? resolveTimelineEndMs(lastMs, hours, intervalSec * 2000)
    : undefined

  // 圆整到最近时间格时，任意合法采样与格点的距离最多为半个间隔。
  // 稍加余量可容纳服务端聚合时间的秒级偏移，但不会复制同一采样。
  return fillMissingTimePoints(realSamples, intervalSec, hours * 3600, intervalSec * 0.6, effectiveEndMs)
})

function isFiniteValue(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

interface ChartTooltipParam {
  dataIndex: number
  seriesName: string
  value: unknown
  color: string
}

function renderableTooltipParams(params: unknown): ChartTooltipParam[] {
  if (!Array.isArray(params))
    return []
  return (params as ChartTooltipParam[]).filter(item => isFiniteValue(item.value))
}

/**
 * Long-range rollups can legitimately contain isolated samples. A line with
 * showSymbol=false renders those samples invisibly, so reveal only isolated
 * points while leaving continuous lines visually unchanged.
 */
const latestStatus = computed(() => {
  const data = remoteData.value
  if (!data.length)
    return null
  for (let i = data.length - 1; i >= 0; i--) {
    const candidate = data[i]
    if (candidate && !isSyntheticZeroStatusRecord(candidate))
      return candidate
  }
  return data.at(-1) ?? null
})

const hasRenderableBaseData = computed(() => formattedRemoteData.value.some(hasAnyBaseTelemetry))

// ==================== 工具函数 ====================

const crossDayRange = computed(() => isCrossDayRange(chartData.value.map(r => Date.parse(r.time))))
const showDateInAxis = computed(() => (selectedHours.value || 1) >= 24 || crossDayRange.value)

function formatTime(time: string, showDate: boolean, hours = selectedHours.value || 1): string {
  return formatAxisTimeLabel(time, hours, showDate)
}

function formatTimeForTooltip(time: string, hours: number, crossDay = crossDayRange.value): string {
  return formatTooltipTimeLabel(time, hours, crossDay)
}

// 通用 X 轴配置
const baseXAxisConfig = computed(() => ({
  type: 'category' as const,
  data: chartData.value.map(r => formatTime(r.time, showDateInAxis.value, selectedHours.value || 1)),
  axisLabel: {
    fontSize: 11,
    color: chartThemeColors.value.textSecondary,
    margin: 12,
    hideOverlap: true,
  },
  axisLine: {
    show: true,
    lineStyle: { color: chartThemeColors.value.borderColor, width: 1 },
  },
  axisTick: { show: false },
  boundaryGap: false,
}))

// 通用 Y 轴配置
const baseYAxisConfig = computed(() => ({
  type: 'value' as const,
  axisLabel: {
    fontSize: 11,
    color: chartThemeColors.value.textSecondary,
  },
  axisLine: { show: false },
  axisTick: { show: false },
  splitLine: {
    lineStyle: {
      color: chartThemeColors.value.splitLineColor,
      type: 'dashed' as const,
    },
  },
}))

const cpuValues = computed(() => chartData.value.map(r => r.cpu))
const loadValues = computed(() => chartData.value.map(r => r.load))
const ramValues = computed(() => chartData.value.map(r => r.ram))
const swapValues = computed(() => chartData.value.map(r => r.swap))
const diskValues = computed(() => chartData.value.map(r => r.disk))
const networkInValues = computed(() => chartData.value.map(r => r.net_in))
const networkOutValues = computed(() => chartData.value.map(r => r.net_out))
const connectionValues = computed(() => chartData.value.map(r => r.connections))
const udpConnectionValues = computed(() => chartData.value.map(r => r.connections_udp))
const processValues = computed(() => chartData.value.map(r => r.process))

const memoryAxisBounds = computed(() => computeBinaryByteAxis([...ramValues.value, ...swapValues.value]))
const diskAxisBounds = computed(() => computeBinaryByteAxis(diskValues.value))
const networkAxisBounds = computed(() => computeBinaryByteAxis([...networkInValues.value, ...networkOutValues.value]))

// ==================== 图表配置 ====================

// CPU 图表
const cpuChartOption = computed(() => ({
  ...chartAnimationConfig.value,
  // 全局颜色配置（确保 Tooltip 圆点颜色与线条一致）
  color: [chartColors.value.primary, chartColors.value.secondary],
  tooltip: {
    ...baseTooltipConfig.value,
    formatter: (params: unknown) => {
      const p = renderableTooltipParams(params)
      if (!p.length)
        return ''
      const firstParam = p[0]
      if (!firstParam)
        return ''
      const record = chartData.value[firstParam.dataIndex]
      if (!record)
        return ''

      const timeStr = formatTimeForTooltip(record.time, selectedHours.value || 1)
      let html = `<div style="font-weight:600;margin-bottom:6px;color:${chartThemeColors.value.textSecondary}">${timeStr}</div>`
      html += '<div style="display:flex;flex-direction:column;gap:4px">'

      for (const item of p) {
        const colorDot = `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${item.color};margin-right:8px;flex-shrink:0"></span>`
        if (item.seriesName === 'CPU') {
          html += `<div style="display:flex;align-items:center">${colorDot}<span>CPU</span><span style="margin-left:auto;padding-left:16px;font-weight:600">${Number(item.value).toFixed(1)}%</span></div>`
        }
        else if (item.seriesName === '负载') {
          html += `<div style="display:flex;align-items:center">${colorDot}<span>系统负载</span><span style="margin-left:auto;padding-left:16px;font-weight:600">${Number(item.value).toFixed(2)}</span></div>`
        }
      }
      html += '</div>'
      return html
    },
  },
  grid: chartMargin.value,
  xAxis: baseXAxisConfig.value,
  yAxis: [
    {
      ...baseYAxisConfig.value,
      name: 'CPU %',
      nameTextStyle: { color: chartThemeColors.value.textSecondary, padding: [0, 40, 0, 0] },
      min: 0,
      max: 100,
      axisLabel: { ...baseYAxisConfig.value.axisLabel, formatter: '{value}%' },
    },
    {
      ...baseYAxisConfig.value,
      name: '负载',
      nameTextStyle: { color: chartThemeColors.value.textSecondary, padding: [0, 0, 0, 40] },
      min: 0,
      splitLine: { show: false },
    },
  ],
  series: [
    {
      name: 'CPU',
      type: 'line',
      data: cpuValues.value,
      smooth: 0.24,
      smoothMonotone: 'x' as const,
      connectNulls: false,
      showSymbol: true,
      symbolSize: (_value: unknown, params: { dataIndex: number }) => getSparsePointSymbolSize(cpuValues.value, params.dataIndex),
      yAxisIndex: 0,
      lineStyle: { width: 1.5, color: chartColors.value.primary, cap: 'round' as const },
      areaStyle: {
        color: {
          type: 'linear',
          x: 0,
          y: 0,
          x2: 0,
          y2: 1,
          colorStops: [
            { offset: 0, color: chartColors.value.primaryAreaStrong },
            { offset: 1, color: chartColors.value.primaryAreaFaint },
          ],
        },
      },
    },
    {
      name: '负载',
      type: 'line',
      data: loadValues.value,
      smooth: 0.24,
      smoothMonotone: 'x' as const,
      connectNulls: false,
      showSymbol: true,
      symbolSize: (_value: unknown, params: { dataIndex: number }) => getSparsePointSymbolSize(loadValues.value, params.dataIndex),
      yAxisIndex: 1,
      lineStyle: { width: 1.5, color: chartColors.value.secondary, cap: 'round' as const },
    },
  ],
}))

// 内存图表
const memoryChartOption = computed(() => ({
  ...chartAnimationConfig.value,
  color: [chartColors.value.primary, chartColors.value.secondary],
  tooltip: {
    ...baseTooltipConfig.value,
    formatter: (params: unknown) => {
      const p = renderableTooltipParams(params)
      if (!p.length)
        return ''
      const firstParam = p[0]
      if (!firstParam)
        return ''
      const record = chartData.value[firstParam.dataIndex]
      if (!record)
        return ''

      const ramUsed = isFiniteValue(record.ram) ? record.ram : null
      const ramTotal = record.ram_total ?? nodeInfo.value?.mem_total ?? 0
      const swapUsed = isFiniteValue(record.swap) ? record.swap : null
      const swapTotal = record.swap_total ?? nodeInfo.value?.swap_total ?? 0
      const ramPercent = ramUsed !== null && ramTotal > 0 ? `${((ramUsed / ramTotal) * 100).toFixed(1)}%` : '-'
      const swapPercent = swapUsed !== null && swapTotal > 0 ? `${((swapUsed / swapTotal) * 100).toFixed(1)}%` : '-'

      const timeStr = formatTimeForTooltip(record.time, selectedHours.value || 1)
      let html = `<div style="font-weight:600;margin-bottom:6px;color:${chartThemeColors.value.textSecondary}">${timeStr}</div>`
      html += '<div style="display:flex;flex-direction:column;gap:4px">'

      for (const item of p) {
        const colorDot = `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${item.color};margin-right:8px;flex-shrink:0"></span>`
        if (item.seriesName === 'RAM' && ramUsed !== null) {
          html += `<div style="display:flex;align-items:center">${colorDot}<span>RAM</span><span style="margin-left:auto;padding-left:16px;font-weight:600">${formatBytes(ramUsed)} (${ramPercent})</span></div>`
        }
        else if (item.seriesName === 'Swap' && swapUsed !== null) {
          html += `<div style="display:flex;align-items:center">${colorDot}<span>Swap</span><span style="margin-left:auto;padding-left:16px;font-weight:600">${formatBytes(swapUsed)} (${swapPercent})</span></div>`
        }
      }
      html += '</div>'
      return html
    },
  },
  grid: chartMargin.value,
  xAxis: baseXAxisConfig.value,
  yAxis: {
    ...baseYAxisConfig.value,
    name: '内存',
    nameTextStyle: { color: chartThemeColors.value.textSecondary, padding: [0, 40, 0, 0] },
    min: 0,
    ...(memoryAxisBounds.value
      ? { max: memoryAxisBounds.value.max, interval: memoryAxisBounds.value.interval }
      : {}),
    axisLabel: {
      ...baseYAxisConfig.value.axisLabel,
      formatter: (val: number) => formatBytes(val),
    },
  },
  series: [
    {
      name: 'RAM',
      type: 'line',
      data: ramValues.value,
      smooth: 0.24,
      smoothMonotone: 'x' as const,
      connectNulls: false,
      showSymbol: true,
      symbolSize: (_value: unknown, params: { dataIndex: number }) => getSparsePointSymbolSize(ramValues.value, params.dataIndex),
      lineStyle: { width: 1.5, color: chartColors.value.primary, cap: 'round' as const },
      areaStyle: {
        color: {
          type: 'linear',
          x: 0,
          y: 0,
          x2: 0,
          y2: 1,
          colorStops: [
            { offset: 0, color: chartColors.value.primaryAreaStrong },
            { offset: 1, color: chartColors.value.primaryAreaFaint },
          ],
        },
      },
    },
    {
      name: 'Swap',
      type: 'line',
      data: swapValues.value,
      smooth: 0.24,
      smoothMonotone: 'x' as const,
      connectNulls: false,
      showSymbol: true,
      symbolSize: (_value: unknown, params: { dataIndex: number }) => getSparsePointSymbolSize(swapValues.value, params.dataIndex),
      lineStyle: { width: 1.5, color: chartColors.value.secondary, cap: 'round' as const },
    },
  ],
}))

// 磁盘图表
const diskChartOption = computed(() => ({
  ...chartAnimationConfig.value,
  color: [chartColors.value.tertiary],
  tooltip: {
    ...baseTooltipConfig.value,
    formatter: (params: unknown) => {
      const p = renderableTooltipParams(params)
      if (!p.length)
        return ''
      const firstParam = p[0]
      if (!firstParam)
        return ''
      const record = chartData.value[firstParam.dataIndex]
      if (!record)
        return ''

      const diskUsed = isFiniteValue(record.disk) ? record.disk : null
      if (diskUsed === null)
        return ''
      const diskTotal = record.disk_total ?? nodeInfo.value?.disk_total ?? 0
      const diskPercent = diskTotal > 0 ? ((diskUsed / diskTotal) * 100).toFixed(1) : '0'

      const timeStr = formatTimeForTooltip(record.time, selectedHours.value || 1)
      const colorDot = `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${firstParam.color};margin-right:8px;flex-shrink:0"></span>`

      let html = `<div style="font-weight:600;margin-bottom:6px;color:${chartThemeColors.value.textSecondary}">${timeStr}</div>`
      html += '<div style="display:flex;flex-direction:column;gap:4px">'
      html += `<div style="display:flex;align-items:center">${colorDot}<span>磁盘已用</span><span style="margin-left:auto;padding-left:16px;font-weight:600">${formatBytes(diskUsed)} (${diskPercent}%)</span></div>`
      html += '</div>'
      return html
    },
  },
  grid: chartMargin.value,
  xAxis: baseXAxisConfig.value,
  yAxis: {
    ...baseYAxisConfig.value,
    name: '磁盘',
    nameTextStyle: { color: chartThemeColors.value.textSecondary, padding: [0, 40, 0, 0] },
    min: 0,
    ...(diskAxisBounds.value
      ? { max: diskAxisBounds.value.max, interval: diskAxisBounds.value.interval }
      : {}),
    axisLabel: {
      ...baseYAxisConfig.value.axisLabel,
      formatter: (val: number) => formatBytes(val),
    },
  },
  series: [
    {
      name: '磁盘已用',
      type: 'line',
      data: diskValues.value,
      smooth: 0.24,
      smoothMonotone: 'x' as const,
      connectNulls: false,
      showSymbol: true,
      symbolSize: (_value: unknown, params: { dataIndex: number }) => getSparsePointSymbolSize(diskValues.value, params.dataIndex),
      lineStyle: { width: 1.5, color: chartColors.value.tertiary, cap: 'round' as const },
      areaStyle: {
        color: {
          type: 'linear',
          x: 0,
          y: 0,
          x2: 0,
          y2: 1,
          colorStops: [
            { offset: 0, color: chartColors.value.tertiaryAreaStrong },
            { offset: 1, color: chartColors.value.tertiaryAreaFaint },
          ],
        },
      },
    },
  ],
}))

// 网络图表
const networkChartOption = computed(() => ({
  ...chartAnimationConfig.value,
  color: [chartColors.value.quinary, chartColors.value.networkUp],
  tooltip: {
    ...baseTooltipConfig.value,
    formatter: (params: unknown) => {
      const p = renderableTooltipParams(params)
      if (!p.length)
        return ''
      const firstParam = p[0]
      if (!firstParam)
        return ''
      const record = chartData.value[firstParam.dataIndex]
      if (!record)
        return ''

      const timeStr = formatTimeForTooltip(record.time, selectedHours.value || 1)
      let html = `<div style="font-weight:600;margin-bottom:6px;color:${chartThemeColors.value.textSecondary}">${timeStr}</div>`
      html += '<div style="display:flex;flex-direction:column;gap:4px">'

      for (const item of p) {
        const colorDot = `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${item.color};margin-right:8px;flex-shrink:0"></span>`
        const label = item.seriesName === '下载' ? '↓ 下载' : '↑ 上传'
        html += `<div style="display:flex;align-items:center">${colorDot}<span>${label}</span><span style="margin-left:auto;padding-left:16px;font-weight:600">${formatBytes(Number(item.value))}/s</span></div>`
      }
      html += '</div>'
      return html
    },
  },
  legend: {
    data: ['下载', '上传'],
    bottom: 4,
    itemWidth: 12,
    itemHeight: 12,
    itemGap: 20,
    icon: 'roundRect',
    textStyle: { fontSize: 11, color: chartThemeColors.value.textSecondary },
  },
  grid: chartMarginWithLegend.value,
  xAxis: baseXAxisConfig.value,
  yAxis: {
    ...baseYAxisConfig.value,
    name: '速度',
    nameTextStyle: { color: chartThemeColors.value.textSecondary, padding: [0, 40, 0, 0] },
    min: 0,
    ...(networkAxisBounds.value
      ? { max: networkAxisBounds.value.max, interval: networkAxisBounds.value.interval }
      : {}),
    axisLabel: {
      ...baseYAxisConfig.value.axisLabel,
      formatter: (val: number) => `${formatBytes(val)}/s`,
    },
  },
  series: [
    {
      name: '下载',
      type: 'line',
      data: networkInValues.value,
      smooth: 0.24,
      smoothMonotone: 'x' as const,
      connectNulls: false,
      showSymbol: true,
      symbolSize: (_value: unknown, params: { dataIndex: number }) => getSparsePointSymbolSize(networkInValues.value, params.dataIndex),
      lineStyle: { width: 1.5, color: chartColors.value.quinary, cap: 'round' as const },
    },
    {
      name: '上传',
      type: 'line',
      data: networkOutValues.value,
      smooth: 0.24,
      smoothMonotone: 'x' as const,
      connectNulls: false,
      showSymbol: true,
      symbolSize: (_value: unknown, params: { dataIndex: number }) => getSparsePointSymbolSize(networkOutValues.value, params.dataIndex),
      lineStyle: { width: 1.5, color: chartColors.value.networkUp, cap: 'round' as const },
    },
  ],
}))

// 连接数图表
const connectionsChartOption = computed(() => ({
  ...chartAnimationConfig.value,
  color: [chartColors.value.primary, chartColors.value.tertiary],
  tooltip: {
    ...baseTooltipConfig.value,
    formatter: (params: unknown) => {
      const p = renderableTooltipParams(params)
      if (!p.length)
        return ''
      const firstParam = p[0]
      if (!firstParam)
        return ''
      const record = chartData.value[firstParam.dataIndex]
      if (!record)
        return ''

      const timeStr = formatTimeForTooltip(record.time, selectedHours.value || 1)
      let html = `<div style="font-weight:600;margin-bottom:6px;color:${chartThemeColors.value.textSecondary}">${timeStr}</div>`
      html += '<div style="display:flex;flex-direction:column;gap:4px">'

      for (const item of p) {
        const colorDot = `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${item.color};margin-right:8px;flex-shrink:0"></span>`
        const displayValue = Math.round(Number(item.value))
        html += `<div style="display:flex;align-items:center">${colorDot}<span>${escapeHtmlText(String(item.seriesName ?? ''))}</span><span style="margin-left:auto;padding-left:16px;font-weight:600">${displayValue}</span></div>`
      }
      html += '</div>'
      return html
    },
  },
  legend: {
    data: ['TCP', 'UDP'],
    bottom: 4,
    itemWidth: 12,
    itemHeight: 12,
    itemGap: 20,
    icon: 'roundRect',
    textStyle: { fontSize: 11, color: chartThemeColors.value.textSecondary },
  },
  grid: chartMarginWithLegend.value,
  xAxis: baseXAxisConfig.value,
  yAxis: {
    ...baseYAxisConfig.value,
    name: '连接数',
    nameTextStyle: { color: chartThemeColors.value.textSecondary, padding: [0, 40, 0, 0] },
    min: 0,
    minInterval: 1,
    axisLabel: {
      ...baseYAxisConfig.value.axisLabel,
      formatter: (val: number) => Math.round(val).toString(),
    },
  },
  series: [
    {
      name: 'TCP',
      type: 'line',
      data: connectionValues.value,
      smooth: 0.12,
      smoothMonotone: 'x' as const,
      connectNulls: false,
      showSymbol: true,
      symbolSize: (_value: unknown, params: { dataIndex: number }) => getSparsePointSymbolSize(connectionValues.value, params.dataIndex),
      lineStyle: { width: 1.5, color: chartColors.value.primary, cap: 'round' as const },
    },
    {
      name: 'UDP',
      type: 'line',
      data: udpConnectionValues.value,
      smooth: 0.12,
      smoothMonotone: 'x' as const,
      connectNulls: false,
      showSymbol: true,
      symbolSize: (_value: unknown, params: { dataIndex: number }) => getSparsePointSymbolSize(udpConnectionValues.value, params.dataIndex),
      lineStyle: { width: 1.5, color: chartColors.value.tertiary, cap: 'round' as const },
    },
  ],
}))

// 进程数图表
const processChartOption = computed(() => ({
  ...chartAnimationConfig.value,
  color: [chartColors.value.quaternary],
  tooltip: {
    ...baseTooltipConfig.value,
    formatter: (params: unknown) => {
      const p = renderableTooltipParams(params)
      if (!p.length)
        return ''
      const firstParam = p[0]
      if (!firstParam)
        return ''
      const record = chartData.value[firstParam.dataIndex]
      if (!record)
        return ''

      const timeStr = formatTimeForTooltip(record.time, selectedHours.value || 1)
      const colorDot = `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${firstParam.color};margin-right:8px;flex-shrink:0"></span>`
      const displayValue = Math.round(Number(firstParam.value))

      let html = `<div style="font-weight:600;margin-bottom:6px;color:${chartThemeColors.value.textSecondary}">${timeStr}</div>`
      html += '<div style="display:flex;flex-direction:column;gap:4px">'
      html += `<div style="display:flex;align-items:center">${colorDot}<span>进程数</span><span style="margin-left:auto;padding-left:16px;font-weight:600">${displayValue}</span></div>`
      html += '</div>'
      return html
    },
  },
  grid: chartMargin.value,
  xAxis: baseXAxisConfig.value,
  yAxis: {
    ...baseYAxisConfig.value,
    name: '进程',
    nameTextStyle: { color: chartThemeColors.value.textSecondary, padding: [0, 40, 0, 0] },
    min: 0,
    minInterval: 1,
    axisLabel: {
      ...baseYAxisConfig.value.axisLabel,
      formatter: (val: number) => Math.round(val).toString(),
    },
  },
  series: [
    {
      name: '进程数',
      type: 'line',
      data: processValues.value,
      smooth: 0.12,
      smoothMonotone: 'x' as const,
      connectNulls: false,
      showSymbol: true,
      symbolSize: (_value: unknown, params: { dataIndex: number }) => getSparsePointSymbolSize(processValues.value, params.dataIndex),
      lineStyle: { width: 1.5, color: chartColors.value.quaternary, cap: 'round' as const },
      areaStyle: {
        color: {
          type: 'linear',
          x: 0,
          y: 0,
          x2: 0,
          y2: 1,
          colorStops: [
            { offset: 0, color: chartColors.value.quaternaryAreaStrong },
            { offset: 1, color: chartColors.value.quaternaryAreaFaint },
          ],
        },
      },
    },
  ],
}))

// ==================== 实时更新 ====================

// 使用 VueUse 的 useIntervalFn 自动管理定时器
type OptionalTelemetryTab = 'gpu' | 'gpu-memory' | 'gpu-temperature'
type ExtendedTelemetryTab = 'connections' | 'process' | 'system-temp' | OptionalTelemetryTab
type OptionalTelemetryStatus = 'idle' | 'loading' | 'ready' | 'empty' | 'unavailable' | 'error'

interface OptionalTelemetryCacheEntry {
  fetchedAt: number
  status: 'ready' | 'empty'
  series: MetricSeries[]
  fallbackHours: number | null
}

const OPTIONAL_TELEMETRY_CACHE_TTL_MS = 60_000
const OPTIONAL_TELEMETRY_CACHE_MAX_ENTRIES = 12
const extendedTelemetryTab = ref<ExtendedTelemetryTab>('connections')
const availableMetricNames = ref<ReadonlySet<string>>(new Set())
const hasRecordGpuDevices = ref(false)
const optionalMetricSeries = shallowRef<MetricSeries[]>([])
const optionalFallbackHours = ref<number | null>(null)
const optionalTelemetryStatus = ref<OptionalTelemetryStatus>('idle')
const optionalTelemetryError = ref<string | null>(null)
const optionalTelemetryCache = new Map<string, OptionalTelemetryCacheEntry>()
let cachedGpuProbe: { uuid: string, fetchedAt: number, devices: Awaited<ReturnType<typeof rpc.getPublicGpuHistory>> } | null = null
let metricCapabilityRequestId = 0
let optionalTelemetryRequestId = 0
let optionalFetchInFlight = false
const stickyGpuHardwareUuid = ref<string | null>(null)

function rememberOptionalTelemetry(key: string, status: 'ready' | 'empty', series: MetricSeries[], fallbackHours: number | null): void {
  optionalTelemetryCache.delete(key)
  optionalTelemetryCache.set(key, { fetchedAt: Date.now(), status, series, fallbackHours })
  while (optionalTelemetryCache.size > OPTIONAL_TELEMETRY_CACHE_MAX_ENTRIES) {
    const oldestKey = optionalTelemetryCache.keys().next().value
    if (typeof oldestKey !== 'string')
      break
    optionalTelemetryCache.delete(oldestKey)
  }
}

const nodeHasGpuHardware = computed(() => Boolean(
  nodeInfo.value?.gpu_name
  || (typeof nodeInfo.value?.gpu_count === 'number' && nodeInfo.value.gpu_count > 0)
  || (nodeInfo.value?.gpu_detailed_info && nodeInfo.value.gpu_detailed_info.length > 0),
))
watch([() => props.uuid, nodeHasGpuHardware], ([uuid, hasGpu]) => {
  if (uuid && hasGpu)
    stickyGpuHardwareUuid.value = uuid
  else if (stickyGpuHardwareUuid.value && stickyGpuHardwareUuid.value !== uuid)
    stickyGpuHardwareUuid.value = null
}, { immediate: true })
const effectiveNodeHasGpuHardware = computed(() => nodeHasGpuHardware.value || (Boolean(props.uuid) && stickyGpuHardwareUuid.value === props.uuid))
const gpuUsageMetricKey = computed(() => ['gpu.device.usage', 'gpu.usage'].find(name => availableMetricNames.value.has(name)) ?? (hasRecordGpuDevices.value ? 'gpu.device.usage' : null))
const hasGpuMemoryMetrics = computed(() => (availableMetricNames.value.has('gpu.memory.used') && availableMetricNames.value.has('gpu.memory.total')) || hasRecordGpuDevices.value)
const hasGpuTemperatureMetric = computed(() => availableMetricNames.value.has('gpu.temperature') || hasRecordGpuDevices.value)
const shouldDetectOptionalMetrics = computed(() => appStore.extendedTelemetryEnabled
  && effectiveNodeHasGpuHardware.value
  && (appStore.extendedTelemetryGpuUsageEnabled
    || appStore.extendedTelemetryGpuMemoryEnabled
    || appStore.extendedTelemetryGpuTemperatureEnabled))

const hasSystemTempData = computed(() => chartData.value.some(r => typeof r.temp === 'number' && Number.isFinite(r.temp) && r.temp > 0))

const systemTempValues = computed(() => chartData.value.map(r => (typeof r.temp === 'number' && Number.isFinite(r.temp) && r.temp > 0) ? r.temp : null))

const systemTempChartOption = computed(() => ({
  ...chartAnimationConfig.value,
  color: [chartColors.value.secondary],
  tooltip: {
    ...baseTooltipConfig.value,
    formatter: (params: unknown) => {
      const p = renderableTooltipParams(params)
      if (!p.length)
        return ''
      const firstParam = p[0]
      if (!firstParam)
        return ''
      const record = chartData.value[firstParam.dataIndex]
      if (!record)
        return ''
      const timeStr = formatTimeForTooltip(record.time, selectedHours.value || 1)
      const colorDot = `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${firstParam.color};margin-right:8px;flex-shrink:0"></span>`
      const val = Number(firstParam.value)
      const displayValue = Number.isInteger(val) ? `${val} °C` : `${val.toFixed(1)} °C`
      return `<div style="font-weight:600;margin-bottom:6px;color:${chartThemeColors.value.textSecondary}">${timeStr}</div><div style="display:flex;align-items:center">${colorDot}<span>系统温度</span><span style="margin-left:auto;padding-left:16px;font-weight:600">${displayValue}</span></div>`
    },
  },
  grid: chartMargin.value,
  xAxis: baseXAxisConfig.value,
  yAxis: {
    ...baseYAxisConfig.value,
    name: '°C',
    nameTextStyle: { color: chartThemeColors.value.textSecondary, padding: [0, 32, 0, 0] },
    scale: true,
    axisLabel: {
      ...baseYAxisConfig.value.axisLabel,
      formatter: (val: number) => `${Math.round(val)}°`,
    },
  },
  series: [
    {
      name: '系统温度',
      type: 'line',
      data: systemTempValues.value,
      smooth: 0.16,
      smoothMonotone: 'x' as const,
      connectNulls: false,
      showSymbol: true,
      symbolSize: (_value: unknown, params: { dataIndex: number }) => getSparsePointSymbolSize(systemTempValues.value, params.dataIndex),
      lineStyle: { width: 1.8, color: chartColors.value.secondary, cap: 'round' as const },
      areaStyle: {
        color: {
          type: 'linear',
          x: 0,
          y: 0,
          x2: 0,
          y2: 1,
          colorStops: [
            { offset: 0, color: `${chartColors.value.secondary}33` },
            { offset: 1, color: `${chartColors.value.secondary}03` },
          ],
        },
      },
    },
  ],
}))

const extendedTelemetryTabs = computed<Array<{ value: ExtendedTelemetryTab, label: string }>>(() => {
  if (!appStore.extendedTelemetryEnabled)
    return []
  const tabs: Array<{ value: ExtendedTelemetryTab, label: string }> = []
  if (appStore.extendedTelemetryConnectionsEnabled)
    tabs.push({ value: 'connections', label: '连接' })
  if (appStore.extendedTelemetryProcessEnabled)
    tabs.push({ value: 'process', label: '进程' })
  if (hasSystemTempData.value)
    tabs.push({ value: 'system-temp', label: '系统温度' })
  if (appStore.extendedTelemetryGpuUsageEnabled && gpuUsageMetricKey.value)
    tabs.push({ value: 'gpu', label: 'GPU' })
  if (appStore.extendedTelemetryGpuMemoryEnabled && hasGpuMemoryMetrics.value)
    tabs.push({ value: 'gpu-memory', label: '显存' })
  if (appStore.extendedTelemetryGpuTemperatureEnabled && hasGpuTemperatureMetric.value)
    tabs.push({ value: 'gpu-temperature', label: '温度' })
  return tabs
})
const hasExtendedTelemetry = computed(() => extendedTelemetryTabs.value.length > 0)
const optionalTelemetryActive = computed(() => extendedTelemetryTab.value === 'gpu'
  || extendedTelemetryTab.value === 'gpu-memory'
  || extendedTelemetryTab.value === 'gpu-temperature')
const liveGpuDetails = computed(() => nodeInfo.value?.gpu_detailed_info ?? [])

const optionalWindowHours = computed(() => {
  if (optionalFallbackHours.value !== null)
    return optionalFallbackHours.value
  return selectedHours.value || 1
})

const optionalDisplayIntervalSeconds = computed(() => {
  const hours = optionalWindowHours.value
  const minimumIntervalSec = getHistoryDisplayIntervalSeconds(hours)
  const explicitIntervals = optionalMetricSeries.value
    .map(series => series.interval_seconds)
    .filter((sec): sec is number => typeof sec === 'number' && Number.isFinite(sec) && sec > 0)
  if (explicitIntervals.length)
    return Math.max(minimumIntervalSec, Math.min(...explicitIntervals))

  // 逐条序列单独测算间隔，避免多 GPU / 显存双序列 1s 偏移把中位数压成 1s
  const perSeriesIntervals = optionalMetricSeries.value.flatMap((series) => {
    const validPoints = series.points.filter(point => typeof point.value === 'number' && Number.isFinite(point.value))
    if (validPoints.length < 3)
      return []
    return [getAdaptiveHistoryDisplayIntervalSeconds(validPoints, minimumIntervalSec)]
  })
  return perSeriesIntervals.length ? Math.min(...perSeriesIntervals) : minimumIntervalSec
})

const alignedOptionalMetricData = computed(() => {
  const seriesList = optionalMetricSeries.value
  if (!seriesList.length)
    return { timestamps: [] as number[], valuesBySeries: [] as Array<Array<number | null>> }

  let latestPointMs = Number.NEGATIVE_INFINITY
  for (const s of seriesList) {
    for (const p of s.points) {
      const t = Date.parse(p.time)
      if (Number.isFinite(t) && t > latestPointMs)
        latestPointMs = t
    }
  }
  const intervalSec = optionalDisplayIntervalSeconds.value
  const hours = optionalWindowHours.value
  const endTimeMs = Number.isFinite(latestPointMs)
    ? resolveTimelineEndMs(latestPointMs, hours, intervalSec * 2000)
    : undefined

  return alignGpuHistorySeries(seriesList, {
    toleranceMs: 5_000,
    intervalSec,
    totalSeconds: hours * 3600,
    endTimeMs,
  })
})

const optionalCrossDayRange = computed(() => isCrossDayRange(alignedOptionalMetricData.value.timestamps))
const showDateInOptionalAxis = computed(() => optionalWindowHours.value >= 24 || optionalCrossDayRange.value)
const optionalMemoryAxisBounds = computed(() => {
  if (extendedTelemetryTab.value !== 'gpu-memory')
    return null
  return computeBinaryByteAxis(alignedOptionalMetricData.value.valuesBySeries.flat())
})

function resolveSeriesTags(series: MetricSeries): Record<string, string> | undefined {
  const seriesLabels = (series as { labels?: Record<string, string> }).labels
  const firstPoint = series.points.find(point => point.tags || point.labels)
  return series.tags ?? seriesLabels ?? firstPoint?.tags ?? firstPoint?.labels
}

const optionalMetricSeriesLabels = computed(() => {
  const list = optionalMetricSeries.value
  const deviceDescriptors = list.map((series, index) => {
    const tags = resolveSeriesTags(series)
    const rawName = tags?.device_name || tags?.device || tags?.name || ''
    const rawIndex = tags?.device_index ?? ''
    const deviceKey = rawIndex || rawName || `${series.metric_key}:${index}`
    return { series, rawName, rawIndex, deviceKey }
  })

  const uniqueDeviceOrder = new Map<string, number>()
  const nameDeviceKeys = new Map<string, Set<string>>()
  for (const item of deviceDescriptors) {
    if (!uniqueDeviceOrder.has(item.deviceKey))
      uniqueDeviceOrder.set(item.deviceKey, uniqueDeviceOrder.size)
    if (item.rawName) {
      const set = nameDeviceKeys.get(item.rawName) ?? new Set<string>()
      set.add(item.deviceKey)
      nameDeviceKeys.set(item.rawName, set)
    }
  }

  return deviceDescriptors.map((item) => {
    const ordinal = (uniqueDeviceOrder.get(item.deviceKey) ?? 0) + 1
    let baseLabel: string
    if (item.rawName) {
      const duplicatedName = (nameDeviceKeys.get(item.rawName)?.size ?? 0) > 1
      baseLabel = duplicatedName
        ? (item.rawIndex ? `GPU ${item.rawIndex} · ${item.rawName}` : `${item.rawName} #${ordinal}`)
        : item.rawName
    }
    else if (item.rawIndex) {
      baseLabel = `GPU ${item.rawIndex}`
    }
    else {
      baseLabel = `GPU ${ordinal}`
    }

    if (item.series.metric_key === 'gpu.memory.used')
      return `${baseLabel} 已用`
    if (item.series.metric_key === 'gpu.memory.total')
      return `${baseLabel} 总量`
    return baseLabel
  })
})

function formatOptionalMetricValue(value: number): string {
  if (extendedTelemetryTab.value === 'gpu-memory')
    return formatBytes(value)
  if (extendedTelemetryTab.value === 'gpu-temperature')
    return Number.isInteger(value) ? `${value} °C` : `${(Math.round(value * 10) / 10).toFixed(1)} °C`
  return `${Math.round(value * 10) / 10}%`
}

const optionalMetricChartOption = computed(() => ({
  ...chartAnimationConfig.value,
  color: [chartColors.value.tertiary, chartColors.value.quinary, chartColors.value.networkUp, chartColors.value.secondary],
  tooltip: {
    ...baseTooltipConfig.value,
    formatter: (params: unknown) => {
      const p = renderableTooltipParams(params)
      if (!p.length)
        return ''
      const firstParam = p[0]
      const ts = firstParam ? alignedOptionalMetricData.value.timestamps[firstParam.dataIndex] : undefined
      if (ts === undefined)
        return ''
      const timeStr = formatTimeForTooltip(new Date(ts).toISOString(), optionalWindowHours.value, optionalCrossDayRange.value)
      let html = `<div style="font-weight:600;margin-bottom:6px;color:${chartThemeColors.value.textSecondary}">${escapeHtmlText(timeStr)}</div>`
      html += '<div style="display:flex;flex-direction:column;gap:4px">'
      for (const item of p) {
        const dot = `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${item.color};margin-right:8px;flex-shrink:0"></span>`
        html += `<div style="display:flex;align-items:center">${dot}<span>${escapeHtmlText(String(item.seriesName ?? ''))}</span><span style="margin-left:auto;padding-left:16px;font-weight:600">${formatOptionalMetricValue(Number(item.value))}</span></div>`
      }
      html += '</div>'
      return html
    },
  },
  legend: {
    bottom: 4,
    itemWidth: 12,
    itemHeight: 12,
    textStyle: { fontSize: 11, color: chartThemeColors.value.textSecondary },
  },
  grid: chartMarginWithLegend.value,
  xAxis: {
    ...baseXAxisConfig.value,
    data: alignedOptionalMetricData.value.timestamps.map(time => formatTime(new Date(time).toISOString(), showDateInOptionalAxis.value, optionalWindowHours.value)),
  },
  yAxis: {
    ...baseYAxisConfig.value,
    name: extendedTelemetryTab.value === 'gpu-memory' ? '显存' : extendedTelemetryTab.value === 'gpu-temperature' ? '°C' : '%',
    min: 0,
    ...(extendedTelemetryTab.value === 'gpu'
      ? { max: 100 }
      : optionalMemoryAxisBounds.value
        ? { max: optionalMemoryAxisBounds.value.max, interval: optionalMemoryAxisBounds.value.interval }
        : {}),
    axisLabel: {
      ...baseYAxisConfig.value.axisLabel,
      formatter: (value: number) => extendedTelemetryTab.value === 'gpu-memory' ? formatBytes(value) : Math.round(value).toString(),
    },
  },
  series: optionalMetricSeries.value.map((series, index) => {
    const values = alignedOptionalMetricData.value.valuesBySeries[index] ?? []
    return {
      id: `optional-${series.metric_key}-${index}`,
      name: optionalMetricSeriesLabels.value[index] ?? `GPU ${index + 1}`,
      type: 'line',
      data: values,
      smooth: 0.16,
      smoothMonotone: 'x' as const,
      connectNulls: false,
      showSymbol: true,
      symbolSize: (_value: unknown, params: { dataIndex: number }) => getSparsePointSymbolSize(values, params.dataIndex),
      lineStyle: {
        width: 1.5,
        cap: 'round' as const,
        type: series.metric_key === 'gpu.memory.total' ? 'dashed' as const : 'solid' as const,
      },
    }
  }),
}))

const extendedTelemetryOption = computed(() => {
  if (extendedTelemetryTab.value === 'process')
    return processChartOption.value
  if (extendedTelemetryTab.value === 'system-temp')
    return systemTempChartOption.value
  if (optionalTelemetryActive.value)
    return optionalMetricChartOption.value
  return connectionsChartOption.value
})

function optionalMetricKeys(tab: ExtendedTelemetryTab = extendedTelemetryTab.value): string[] {
  if (tab === 'gpu')
    return gpuUsageMetricKey.value ? [gpuUsageMetricKey.value] : []
  if (tab === 'gpu-memory')
    return hasGpuMemoryMetrics.value ? ['gpu.memory.used', 'gpu.memory.total'] : []
  if (tab === 'gpu-temperature')
    return hasGpuTemperatureMetric.value ? ['gpu.temperature'] : []
  return []
}

function optionalMetricCacheKey(metricKeys: string[]): string {
  return `${props.uuid}|${isRealtime.value ? 'realtime' : (selectedHours.value || 1)}|${extendedTelemetryTab.value}|${metricKeys.join(',')}`
}

function resetOptionalTelemetry(status: OptionalTelemetryStatus = 'idle'): void {
  optionalTelemetryRequestId += 1
  optionalFetchInFlight = false
  optionalMetricSeries.value = []
  optionalFallbackHours.value = null
  optionalTelemetryError.value = null
  optionalTelemetryStatus.value = status
}

function normalizeOptionalMetricSeries(value: unknown): MetricSeries[] {
  if (!Array.isArray(value))
    return []

  return value.flatMap((candidate) => {
    if (!candidate || typeof candidate !== 'object')
      return []
    const series = candidate as Partial<MetricSeries>
    if (!Array.isArray(series.points))
      return []
    const points = series.points.filter(point => point && typeof point.time === 'string' && Number.isFinite(Date.parse(point.time))
      && (point.value === null || (typeof point.value === 'number' && Number.isFinite(point.value))))
    if (!points.some(point => point.value !== null) || typeof series.metric_key !== 'string')
      return []
    return [{ ...series, entity_id: typeof series.entity_id === 'string' ? series.entity_id : props.uuid, count: typeof series.count === 'number' ? series.count : points.length, points } as MetricSeries]
  })
}

async function detectOptionalMetricCapabilities(): Promise<void> {
  // Capability discovery and chart queries have independent lifecycles. A tab or
  // range reset must not discard a valid definition response that is still in flight.
  const capabilityRequestId = ++metricCapabilityRequestId
  availableMetricNames.value = new Set()
  hasRecordGpuDevices.value = false
  resetOptionalTelemetry()
  if (!shouldDetectOptionalMetrics.value)
    return
  try {
    const definitions = await listAvailableMetricDefinitions(rpc)
    if (capabilityRequestId !== metricCapabilityRequestId || !shouldDetectOptionalMetrics.value)
      return
    const names = new Set(definitions.map(definition => definition.name))
    availableMetricNames.value = names
    const missingEnabledMetric = (appStore.extendedTelemetryGpuUsageEnabled && !gpuUsageMetricKey.value)
      || (appStore.extendedTelemetryGpuMemoryEnabled && !hasGpuMemoryMetrics.value)
      || (appStore.extendedTelemetryGpuTemperatureEnabled && !hasGpuTemperatureMetric.value)
    if (!missingEnabledMetric)
      return
  }
  catch {
    if (capabilityRequestId !== metricCapabilityRequestId)
      return
    // Optional capability discovery never blocks local connection/process data.
    availableMetricNames.value = new Set()
  }

  if (!isGpuHistoryUnsupportedForSession()) {
    try {
      const probeUuid = props.uuid
      const gpuProbe = await rpc.getPublicGpuHistory(probeUuid, 1)
      if (capabilityRequestId !== metricCapabilityRequestId || !shouldDetectOptionalMetrics.value)
        return
      cachedGpuProbe = gpuProbe ? { uuid: probeUuid, fetchedAt: Date.now(), devices: gpuProbe } : null
      hasRecordGpuDevices.value = Boolean(gpuProbe)
    }
    catch (err) {
      if (capabilityRequestId !== metricCapabilityRequestId)
        return
      if (err instanceof RpcError && err.code === -32601)
        markGpuHistoryUnsupportedForSession()
      cachedGpuProbe = null
      hasRecordGpuDevices.value = false
    }
  }
}

let lastRealtimeOptionalRefreshAt = 0

async function fetchOptionalMetrics(options: { background?: boolean, forceRefresh?: boolean } = {}): Promise<void> {
  if (!optionalTelemetryActive.value)
    return

  const background = options.background === true
  const forceRefresh = options.forceRefresh === true
  const activeTab = extendedTelemetryTab.value as 'gpu' | 'gpu-memory' | 'gpu-temperature'
  const metricKeys = optionalMetricKeys(activeTab)
  if (metricKeys.length === 0) {
    if (!background)
      resetOptionalTelemetry('unavailable')
    return
  }
  const requestId = ++optionalTelemetryRequestId
  const cacheKey = optionalMetricCacheKey(metricKeys)
  if (!background && !forceRefresh) {
    const cached = optionalTelemetryCache.get(cacheKey)
    if (cached && Date.now() - cached.fetchedAt <= OPTIONAL_TELEMETRY_CACHE_TTL_MS) {
      optionalMetricSeries.value = cached.series
      optionalFallbackHours.value = cached.fallbackHours
      optionalTelemetryError.value = null
      optionalTelemetryStatus.value = cached.status
      return
    }
  }

  optionalFetchInFlight = true
  const uuid = props.uuid
  const hours = selectedHours.value || 1
  if (!background) {
    optionalMetricSeries.value = []
    optionalFallbackHours.value = null
    optionalTelemetryError.value = null
    optionalTelemetryStatus.value = 'loading'
  }
  try {
    let series: MetricSeries[] = []
    let fallbackHours: number | null = null
    if (metricKeys.every(key => availableMetricNames.value.has(key))) {
      try {
        const result = await rpc.queryMetrics({
          metric_keys: metricKeys,
          entity_ids: [uuid],
          hours,
          max_points: 400,
          aggregation_by_metric: Object.fromEntries(metricKeys.map(metricKey => [metricKey, 'avg'])),
          fill_empty: true,
        })
        series = normalizeOptionalMetricSeries(result?.series)
      }
      catch (err) {
        if (!isMetricCapabilityUnavailable(err))
          throw err
      }
      if (requestId !== optionalTelemetryRequestId)
        return
    }

    let gpuHistoryUnavailable = false
    if (series.length === 0 && (hasRecordGpuDevices.value || effectiveNodeHasGpuHardware.value) && !isGpuHistoryUnsupportedForSession()) {
      try {
        const reusableProbe = hours === 1
          && !background
          && cachedGpuProbe
          && cachedGpuProbe.uuid === uuid
          && cachedGpuProbe.devices
          && Date.now() - cachedGpuProbe.fetchedAt <= OPTIONAL_TELEMETRY_CACHE_TTL_MS
          ? cachedGpuProbe.devices
          : null
        const devices = reusableProbe ?? await rpc.getPublicGpuHistory(uuid, hours)
        if (requestId !== optionalTelemetryRequestId)
          return
        if (hours === 1 && devices)
          cachedGpuProbe = { uuid, fetchedAt: Date.now(), devices }
        series = synthesizeGpuMetricSeriesFromDevices(uuid, devices, activeTab)
        if (series.length > 0) {
          hasRecordGpuDevices.value = true
          if (hours > GPU_HISTORY_FALLBACK_MAX_HOURS)
            fallbackHours = GPU_HISTORY_FALLBACK_MAX_HOURS
        }
      }
      catch (err) {
        if (isMetricCapabilityUnavailable(err)) {
          gpuHistoryUnavailable = true
          if ((err as { code?: number })?.code === -32601)
            markGpuHistoryUnsupportedForSession()
        }
        else {
          throw err
        }
      }
    }
    if (gpuHistoryUnavailable && series.length === 0 && !background) {
      resetOptionalTelemetry('unavailable')
      return
    }

    if (requestId !== optionalTelemetryRequestId)
      return
    const status = series.length > 0 ? 'ready' : 'empty'
    lastRealtimeOptionalRefreshAt = Date.now()
    rememberOptionalTelemetry(cacheKey, status, series, fallbackHours)
    if (forceRefresh)
      clearChartsForRedraw('extended')
    optionalMetricSeries.value = series
    optionalFallbackHours.value = fallbackHours
    optionalTelemetryError.value = null
    optionalTelemetryStatus.value = status
  }
  catch {
    if (requestId !== optionalTelemetryRequestId)
      return
    if (!background) {
      optionalMetricSeries.value = []
      optionalTelemetryError.value = '该指标暂时无法加载，请稍后重试'
      optionalTelemetryStatus.value = 'error'
    }
  }
  finally {
    if (requestId === optionalTelemetryRequestId)
      optionalFetchInFlight = false
  }
}

async function handleManualRefresh() {
  if (baseFetchInFlight || manualRefreshing.value)
    return
  manualRefreshing.value = true
  try {
    await fetchData({ forceRefresh: true, redraw: true })
    if (optionalTelemetryActive.value && !optionalFetchInFlight)
      await fetchOptionalMetrics({ forceRefresh: true })
    announce('已刷新监控图表')
  }
  finally {
    manualRefreshing.value = false
  }
}

const { pause: pauseRealtimeUpdate, resume: resumeRealtimeUpdate } = useIntervalFn(
  async () => {
    if (!baseFetchInFlight) {
      realtimeBackgroundUpdate.value = true
      try {
        await fetchData()
      }
      finally {
        realtimeBackgroundUpdate.value = false
      }
    }
    if (
      isRealtime.value
      && optionalTelemetryActive.value
      && !optionalFetchInFlight
      && optionalTelemetryStatus.value !== 'loading'
      && Date.now() - lastRealtimeOptionalRefreshAt >= 15_000
    ) {
      void fetchOptionalMetrics({ background: true })
    }
  },
  dataUpdateInterval,
  { immediate: false },
)

// 根据是否为实时模式控制定时器；标签页从后台恢复可见时立即补刷一次实时数据
watch([isRealtime, documentVisibility], ([realtime, visibility], previous) => {
  if (realtime && visibility === 'visible') {
    resumeRealtimeUpdate()
    if (previous?.[1] === 'hidden') {
      if (!baseFetchInFlight)
        void fetchData()
      if (
        optionalTelemetryActive.value
        && !optionalFetchInFlight
        && optionalTelemetryStatus.value !== 'loading'
        && Date.now() - lastRealtimeOptionalRefreshAt >= 15_000
      ) {
        void fetchOptionalMetrics({ background: true })
      }
    }
  }
  else {
    pauseRealtimeUpdate()
  }
}, { immediate: true })

// 生命周期 ====================

watch(selectedView, () => {
  resetOptionalTelemetry()
  if (optionalTelemetryActive.value)
    void fetchOptionalMetrics()
  isInitialLoad.value = true // 切换视图时重置首次加载状态
  void fetchData({ redraw: true })
})

watch(availableViews, (views) => {
  if (views.some(view => view.label === selectedView.value))
    return
  selectedView.value = '实时'
}, { immediate: true })

watch(extendedTelemetryTab, (tab) => {
  resetOptionalTelemetry()
  if (tab === 'gpu' || tab === 'gpu-memory' || tab === 'gpu-temperature')
    void fetchOptionalMetrics()
})

watch(extendedTelemetryTabs, (tabs) => {
  if (tabs.some(tab => tab.value === extendedTelemetryTab.value))
    return
  resetOptionalTelemetry()
  extendedTelemetryTab.value = tabs[0]?.value ?? 'connections'
}, { immediate: true })

watch(() => props.uuid, () => {
  stickyGpuHardwareUuid.value = nodeHasGpuHardware.value ? props.uuid : null
  historyWindowToMs.value = null
  remoteData.value = []
  resetOptionalTelemetry()
  availableMetricNames.value = new Set()
  hasRecordGpuDevices.value = false
  extendedTelemetryTab.value = extendedTelemetryTabs.value[0]?.value ?? 'connections'
  isInitialLoad.value = true // 切换节点时重置首次加载状态
  void fetchData()
})

watch([() => props.uuid, () => nodeInfo.value?.gpu_name, shouldDetectOptionalMetrics], ([uuid, gpuName, shouldDetect], previous) => {
  if (
    previous
    && uuid === previous[0]
    && gpuName === previous[1]
    && shouldDetect
    && previous[2]
    && (availableMetricNames.value.size > 0 || hasRecordGpuDevices.value)
  ) {
    return
  }
  void detectOptionalMetricCapabilities()
}, { flush: 'post', immediate: true })

onMounted(() => {
  void fetchData()
})

onUnmounted(() => {
  // 卸载后丢弃仍在途的响应
  fetchRequestId += 1
  baseFetchInFlight = false
  metricCapabilityRequestId += 1
  resetOptionalTelemetry()
  pauseRealtimeUpdate()
})
</script>

<template>
  <div
    class="lnl-load-chart flex flex-col gap-4"
    :class="{ 'is-motion-reduced': motionReduced }"
    :data-history-display-interval="isRealtime ? 'realtime' : historyDisplayIntervalSeconds"
  >
    <!-- 时间选择器 -->
    <div class="flex items-center gap-2 min-w-0">
      <Tabs v-model="selectedView" class="min-w-0 flex-1 items-center overflow-x-auto py-1 -my-1 px-1 -mx-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <TabsList :class="pickSurfaceClass('lnl-history-tabs-list h-10 min-w-max gap-1 bg-background/60 p-1 pointer-events-auto rounded-xl', 'lnl-history-tabs-list h-10 min-w-max gap-1 bg-background/50 p-1 backdrop-blur-xl pointer-events-auto rounded-xl')">
          <TabsTrigger
            v-for="view in availableViews" :key="view.label" :value="view.label"
            class="lnl-history-tab h-8 px-3.5 text-xs font-medium border-none shadow-none rounded-lg"
          >
            {{ view.label }}
          </TabsTrigger>
        </TabsList>
      </Tabs>
      <button
        type="button"
        class="lnl-load-refresh-btn shrink-0"
        :disabled="loading || manualRefreshing"
        aria-label="刷新监控图表"
        title="刷新监控图表"
        @click="handleManualRefresh"
      >
        <Icon icon="tabler:refresh" :width="14" :height="14" :class="(loading || manualRefreshing) ? 'animate-spin' : ''" aria-hidden="true" />
      </button>
    </div>

    <div
      v-if="!historyRecordsEnabled"
      class="lnl-history-notice px-1 text-[11px] text-muted-foreground flex items-center gap-1.5"
      role="status"
    >
      <Icon icon="tabler:history-off" width="13" height="13" aria-hidden="true" />
      <span>后台未启用历史记录，当前仅显示实时数据</span>
    </div>

    <!-- 内容区域 -->
    <Spinner :show="loading">
      <div v-if="error" class="py-8 text-center flex flex-col items-center gap-3" role="alert">
        <p class="text-sm text-destructive">
          {{ error }}
        </p>
        <button type="button" class="lnl-load-retry-btn" @click="fetchData()">
          <Icon icon="tabler:refresh" :width="13" :height="13" aria-hidden="true" />
          重新加载
        </button>
      </div>
      <div v-else-if="(!remoteData.length || !hasRenderableBaseData) && !loading" class="py-8">
        <Empty description="暂无可用负载数据" />
      </div>

      <!-- 图表网格 -->
      <div v-else class="gap-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3">
        <!-- CPU 卡片 -->
        <CardX
          size="small" segmented
          class="lnl-panel-motion border-none rounded-md"
          :class="pickSurfaceClass('bg-background/60 hover:bg-background', 'bg-background/50 hover:bg-background backdrop-blur-xs')"
        >
          <template #header>
            <div class="flex items-center justify-between">
              <span class="flex items-center gap-2 text-base font-bold">
                <i class="lnl-chart-title-dot" :style="{ background: chartColors.primary }" aria-hidden="true" />
                CPU
              </span>
              <div v-if="latestStatus?.cpu != null" class="text-xs flex gap-0.5 items-baseline tabular-nums">
                <span>{{ latestStatus.cpu.toFixed(1) }}</span>
                <span>%</span>
              </div>
              <span v-else>-</span>
            </div>
          </template>
          <ChartViewport>
            <VChart :ref="bindChartRef('cpu')" :option="cpuChartOption" :init-options="chartInitOptions" autoresize />
          </ChartViewport>
        </CardX>

        <!-- 内存卡片 -->
        <CardX
          size="small" segmented
          class="lnl-panel-motion border-none rounded-md"
          :class="pickSurfaceClass('bg-background/60 hover:bg-background', 'bg-background/50 hover:bg-background backdrop-blur-xs')"
        >
          <template #header>
            <div class="flex items-center justify-between">
              <span class="flex items-center gap-2 text-base font-bold">
                <i class="lnl-chart-title-dot" :style="{ background: chartColors.primary }" aria-hidden="true" />
                内存
              </span>
              <div class="min-w-28 justify-end text-xs flex gap-1 items-baseline tabular-nums">
                <template v-if="latestStatus?.ram != null">
                  <span>{{ formatBytesSplit(latestStatus.ram).value }}</span>
                  <span>{{ formatBytesSplit(latestStatus.ram).unit }}</span>
                </template>
                <span v-else>-</span>
                <span>·</span>
                <template v-if="nodeInfo?.mem_total">
                  <span>{{
                    formatBytesSplit(nodeInfo.mem_total).value }}</span>
                  <span>{{ formatBytesSplit(nodeInfo.mem_total).unit }}</span>
                </template>
                <span v-else>-</span>
              </div>
            </div>
          </template>
          <ChartViewport>
            <VChart :ref="bindChartRef('memory')" :option="memoryChartOption" :init-options="chartInitOptions" autoresize />
          </ChartViewport>
        </CardX>

        <!-- 磁盘卡片 -->
        <CardX
          size="small" segmented
          class="lnl-panel-motion border-none rounded-md"
          :class="pickSurfaceClass('bg-background/60 hover:bg-background', 'bg-background/50 hover:bg-background backdrop-blur-xs')"
        >
          <template #header>
            <div class="flex items-center justify-between">
              <span class="flex items-center gap-2 text-base font-bold">
                <i class="lnl-chart-title-dot" :style="{ background: chartColors.tertiary }" aria-hidden="true" />
                磁盘
              </span>
              <div class="min-w-28 justify-end text-xs flex gap-1 items-baseline tabular-nums">
                <template v-if="latestStatus?.disk != null">
                  <span>{{ formatBytesSplit(latestStatus.disk).value }}</span>
                  <span>{{ formatBytesSplit(latestStatus.disk).unit }}</span>
                </template>
                <span v-else>-</span>
                <span>·</span>
                <template v-if="nodeInfo?.disk_total">
                  <span>{{ formatBytesSplit(nodeInfo.disk_total).value }}</span>
                  <span>{{ formatBytesSplit(nodeInfo.disk_total).unit }}</span>
                </template>
                <span v-else>-</span>
              </div>
            </div>
          </template>
          <ChartViewport>
            <VChart :ref="bindChartRef('disk')" :option="diskChartOption" :init-options="chartInitOptions" autoresize />
          </ChartViewport>
        </CardX>

        <!-- 网络卡片 -->
        <CardX
          size="small" segmented
          class="lnl-panel-motion border-none rounded-md"
          :class="pickSurfaceClass('bg-background/60 hover:bg-background', 'bg-background/50 hover:bg-background backdrop-blur-xs')"
        >
          <template #header>
            <div class="flex items-center justify-between">
              <span class="flex items-center gap-2 text-base font-bold">
                <i class="lnl-chart-title-dot" :style="{ background: chartColors.quinary }" aria-hidden="true" />
                网络
              </span>
              <div class="text-xs flex gap-2 items-baseline tabular-nums">
                <span class="flex flex-row items-center justify-center gap-0.5">
                  <Icon icon="tabler:chevron-up" width="12" height="12" />
                  <template v-if="latestStatus?.net_out != null">
                    {{ formatBytesSplit(latestStatus.net_out).value }}
                    {{ formatBytesSplit(latestStatus.net_out).unit }}/s
                  </template>
                  <template v-else>-</template>
                </span>
                <span class="flex flex-row items-center justify-center gap-0.5">
                  <Icon icon="tabler:chevron-down" width="12" height="12" />
                  <template v-if="latestStatus?.net_in != null">
                    {{ formatBytesSplit(latestStatus.net_in).value }}
                    {{ formatBytesSplit(latestStatus.net_in).unit }}/s
                  </template>
                  <template v-else>-</template>
                </span>
              </div>
            </div>
          </template>
          <ChartViewport>
            <VChart :ref="bindChartRef('network')" :option="networkChartOption" :init-options="chartInitOptions" autoresize />
          </ChartViewport>
        </CardX>

        <!-- 同一时间仅挂载一个附加图表，避免连接、进程与 GPU 并行占用。 -->
        <CardX
          v-if="hasExtendedTelemetry"
          size="small" segmented
          data-extended-telemetry
          class="lnl-panel-motion border-none rounded-md xl:col-span-2"
          :class="pickSurfaceClass('bg-background/60 hover:bg-background', 'bg-background/50 hover:bg-background backdrop-blur-xs')"
        >
          <template #header>
            <div class="flex min-w-0 flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
              <span class="text-base font-bold shrink-0">扩展遥测</span>
              <div class="min-w-0 flex items-center gap-2">
                <Tabs v-model="extendedTelemetryTab" class="min-w-0 max-w-full overflow-x-auto py-1 -my-1 px-1 -mx-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  <TabsList class="h-8.5 min-w-max justify-start gap-1 bg-foreground/5 p-1 rounded-lg sm:justify-center">
                    <TabsTrigger
                      v-for="tab in extendedTelemetryTabs"
                      :key="tab.value"
                      :value="tab.value"
                      class="lnl-history-tab h-6.5 flex-none shrink-0 px-3 text-xs font-medium border-none shadow-none rounded-md"
                    >
                      {{ tab.label }}
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
                <DataTooltip
                  v-if="optionalTelemetryActive && liveGpuDetails.length"
                  portal placement="bottom" content-class="!rounded-xl p-3 w-[min(20rem,calc(100vw-1rem))]"
                >
                  <button type="button" class="lnl-live-gpu-badge" :aria-label="`查看 ${nodeInfo?.gpu_count ?? liveGpuDetails.length} 个 GPU 的实时状态`">
                    {{ nodeInfo?.gpu_count ?? liveGpuDetails.length }} GPU
                  </button>
                  <template #content>
                    <div class="space-y-2 text-xs leading-relaxed">
                      <div v-for="(device, index) in liveGpuDetails" :key="`${device.name}-${index}`" class="lnl-live-gpu-detail">
                        <strong>{{ device.name || `GPU ${index + 1}` }}</strong>
                        <span>{{ Math.round(device.utilization * 10) / 10 }}%</span>
                        <span>{{ formatBytes(device.memory_used) }} / {{ formatBytes(device.memory_total) }}</span>
                        <span>{{ device.temperature }} °C</span>
                      </div>
                    </div>
                  </template>
                </DataTooltip>
              </div>
            </div>
          </template>
          <p v-if="optionalTelemetryActive && optionalFallbackHours" class="lnl-fallback-note" role="status">
            <Icon icon="tabler:clock-hour-4" width="12" height="12" aria-hidden="true" />
            <span>备用记录最多显示最近 {{ optionalFallbackHours }} 小时</span>
          </p>
          <ChartViewport>
            <div v-if="optionalTelemetryActive && optionalTelemetryStatus === 'error'" class="h-full px-4 text-xs text-destructive flex flex-col items-center justify-center gap-2.5 text-center" role="alert">
              <span>{{ optionalTelemetryError }}</span>
              <button type="button" class="lnl-load-retry-btn" @click="fetchOptionalMetrics()">
                <Icon icon="tabler:refresh" :width="13" :height="13" aria-hidden="true" />
                重新加载
              </button>
            </div>
            <div v-else-if="optionalTelemetryActive && optionalTelemetryStatus === 'loading'" class="h-full flex items-center justify-center">
              <Spinner :show="true" />
            </div>
            <Empty
              v-else-if="optionalTelemetryActive && (optionalTelemetryStatus === 'empty' || optionalTelemetryStatus === 'unavailable')"
              description="该项历史采集未启用或暂无数据"
            />
            <VChart v-else :key="extendedTelemetryTab" :ref="bindChartRef('extended')" class="lnl-extended-chart-stage" :option="extendedTelemetryOption" :init-options="chartInitOptions" autoresize />
          </ChartViewport>
        </CardX>
      </div>
    </Spinner>
  </div>
</template>

<style scoped>
.lnl-history-tab[data-state='active'] {
  color: var(--lnl-green);
}

.lnl-history-tab:focus-visible,
.lnl-load-refresh-btn:focus-visible,
.lnl-load-retry-btn:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--lnl-green) 46%, transparent);
  outline-offset: 1px;
}

.lnl-load-refresh-btn {
  display: inline-grid;
  width: 34px;
  height: 34px;
  place-items: center;
  border: 1px solid var(--lnl-line);
  border-radius: var(--lnl-radius-control);
  background: color-mix(in srgb, var(--lnl-surface-inner) 86%, transparent);
  color: var(--muted-foreground);
  cursor: pointer;
  transition:
    color 140ms var(--lnl-ease-out),
    border-color 140ms var(--lnl-ease-out),
    background-color 140ms var(--lnl-ease-out),
    transform 120ms var(--lnl-ease-out);
}

.lnl-load-refresh-btn:active:not(:disabled),
.lnl-load-retry-btn:active {
  transform: scale(0.95);
}

.lnl-load-refresh-btn:disabled {
  opacity: 0.6;
  cursor: default;
}

.lnl-load-retry-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 12px;
  border: 1px solid var(--lnl-line);
  border-radius: 999px;
  background: var(--lnl-surface-inner);
  color: var(--foreground);
  font-size: 12px;
  cursor: pointer;
  transition:
    color 140ms var(--lnl-ease-out),
    border-color 140ms var(--lnl-ease-out),
    transform 120ms var(--lnl-ease-out);
}

@media (hover: hover) and (pointer: fine) {
  .lnl-load-refresh-btn:hover:not(:disabled),
  .lnl-load-retry-btn:hover {
    border-color: color-mix(in srgb, var(--lnl-green) 42%, var(--lnl-line));
    color: var(--lnl-green);
  }
}

@media (pointer: coarse) {
  .lnl-history-tab,
  .lnl-load-refresh-btn,
  .lnl-load-retry-btn {
    min-height: 44px;
  }

  .lnl-load-refresh-btn {
    width: 44px;
  }
}

.lnl-extended-chart-stage {
  animation: lnl-telemetry-stage-in 210ms var(--lnl-ease-out) both;
}

@keyframes lnl-telemetry-stage-in {
  from {
    opacity: 0;
    transform: translate3d(0, 4px, 0);
  }
  to {
    opacity: 1;
    transform: translate3d(0, 0, 0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .lnl-extended-chart-stage,
  .lnl-live-gpu-badge {
    animation: none;
    transition: none;
  }
}

.lnl-load-chart.is-motion-reduced .lnl-extended-chart-stage,
.lnl-load-chart.is-motion-reduced .lnl-live-gpu-badge {
  animation: none;
  transition: none;
}

.lnl-live-gpu-badge {
  min-height: 28px;
  flex: none;
  padding: 0 8px;
  border: 1px solid color-mix(in srgb, var(--lnl-green) 22%, var(--lnl-line));
  border-radius: 999px;
  color: var(--lnl-green);
  background: color-mix(in srgb, var(--lnl-green) 7%, transparent);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  transition:
    background-color 140ms ease,
    border-color 140ms ease,
    transform 120ms var(--lnl-ease-out);
}

.lnl-live-gpu-badge:active {
  transform: scale(0.96);
}

.lnl-live-gpu-badge:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--lnl-green) 46%, transparent);
  outline-offset: 1px;
}

.lnl-live-gpu-detail {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 2px 10px;
  padding-top: 7px;
  border-top: 1px solid var(--lnl-line);
}

.lnl-live-gpu-detail strong {
  grid-column: 1 / -1;
}

.lnl-live-gpu-detail span {
  color: var(--muted-foreground);
  font-variant-numeric: tabular-nums;
}

.lnl-chart-title-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex: none;
}

.lnl-fallback-note {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  width: fit-content;
  margin: 0 0 6px;
  padding: 2px 8px;
  border: 1px solid var(--lnl-line);
  border-radius: 999px;
  background: color-mix(in srgb, var(--lnl-surface-inner) 75%, transparent);
  color: var(--muted-foreground);
  font: 500 10px/1.4 var(--font-sans);
}
</style>
