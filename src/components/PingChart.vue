<script setup lang="ts">
import { Icon } from '@iconify/vue'
import { useMediaQuery } from '@vueuse/core'
import dayjs from 'dayjs'
import { PopoverClose, PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { computed, onActivated, onDeactivated, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import VChart from 'vue-echarts'
import ChartViewport from '@/components/ChartViewport.vue'
import { Button } from '@/components/ui/button'
import { DataTooltip } from '@/components/ui/data-tooltip'
import { Empty } from '@/components/ui/empty'
import { Spinner } from '@/components/ui/spinner'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAnnouncer } from '@/composables/useAnnouncer'
import { useBackgroundSurface } from '@/composables/useBackgroundSurface'
import { useMotionPreference } from '@/composables/useMotionPreference'
import { EDITORIAL_ACCENT_COLORS, EDITORIAL_THEME_COLORS, useAppStore } from '@/stores/app'
import { useNodesStore } from '@/stores/nodes'
import { isMetricCapabilityUnavailable, sharedPingMetricCapabilityCache } from '@/utils/metricCapabilities'
import { isMobileLike } from '@/utils/mobilePerf'
import {
  normalizePingLossPercent,
  pingTaskWeightCacheState,
  resolvePingMergeToleranceMs,
  resolvePingTimelineCadenceMs,
} from '@/utils/pingMetrics'
import {
  bridgeShortDisplayGaps,
  cutPeakValues,
  formatAxisTimeLabel,
  formatTooltipTimeLabel,
  getSparsePointSymbolSize,
  isCrossDayRange,
} from '@/utils/recordHelper'
import { getSharedRpc, RpcError } from '@/utils/rpc'
import '@/utils/echarts' // 共享 ECharts 配置

const props = defineProps<{
  uuid: string
}>()

const appStore = useAppStore()
const nodesStore = useNodesStore()
const { announce } = useAnnouncer()
const pingNodeInfo = computed(() => nodesStore.nodesByUuid.get(props.uuid))
const isPingNodeOffline = computed(() => pingNodeInfo.value?.online === false)
const isBackendClockLive = computed(() => {
  const now = Date.now()
  return nodesStore.nodes.some((node) => {
    const t = node.time ? Date.parse(node.time) : Number.NaN
    return Number.isFinite(t) && Math.abs(now - t) <= 10 * 60_000
  })
})
const { hasCustomBackground, pickSurfaceClass } = useBackgroundSurface()
const { motionReduced } = useMotionPreference()
const isDark = computed(() => appStore.isDark)
const motionEnabled = computed(() => !motionReduced.value)
const narrowViewport = useMediaQuery('(max-width: 640px)')
const chartRef = ref<InstanceType<typeof VChart> | null>(null)
const pageVisible = ref(document.visibilityState === 'visible')
const componentActive = ref(true)
const interactiveChartUpdate = ref(true)
const chartMotionEnabled = computed(() => motionEnabled.value && pageVisible.value && componentActive.value)
const chartAnimationDuration = computed(() => narrowViewport.value ? 360 : 560)
const chartInitOptions = {
  renderer: 'canvas' as const,
  devicePixelRatio: typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 3) : 2,
}
// 使用共享的 RPC 实例，避免重复创建连接
const rpc = getSharedRpc()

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
    borderColor: isDark.value ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.06)',
    splitLineColor: isDark.value ? 'rgba(255, 255, 255, 0.06)' : 'rgba(0, 0, 0, 0.06)',
    tooltipBg: isDark.value ? 'rgba(40, 40, 40, 0.95)' : 'rgba(255, 255, 255, 0.8)',
    tooltipShadow: isDark.value ? 'rgba(0, 0, 0, 0.4)' : 'rgba(0, 0, 0, 0.06)',
    crosshairColor: isDark.value ? 'rgba(255, 255, 255, 0.15)' : 'rgba(0, 0, 0, 0.1)',
  }
})

// 优化后的图表配色方案（Observatory 经典色板 vs Editorial 印刷色板）
const OBSERVATORY_PING_COLORS = [
  '#FF6B6B', // 珊瑚红
  '#4ECDC4', // 青绿色
  '#A78BFA', // 紫罗兰
  '#60A5FA', // 天蓝色
  '#FFB347', // 琥珀黄
  '#F472B6', // 粉红色
  '#34D399', // 翠绿色
  '#FB923C', // 橙色
]

const chartColors = computed(() => {
  if (!appStore.isEditorial)
    return OBSERVATORY_PING_COLORS
  const mode = isDark.value ? 'dark' : 'light'
  const lead = (EDITORIAL_ACCENT_COLORS[appStore.editorialAccent]?.[mode] ?? EDITORIAL_ACCENT_COLORS.terracotta[mode]).primary
  return mode === 'dark'
    ? [lead, '#84a881', '#7aa5d4', '#d4a35d', '#c97b93', '#7ca886', '#b8946e', '#94a3b8']
    : [lead, '#6e8b6b', '#5c86b4', '#b88644', '#b35b77', '#587d63', '#8c694a', '#64748b']
})

// 从 publicSettings 获取记录保留时间（旧版 > 0 优先；Komari 1.6+/1.7+ 置 0 后迁移至 metric_retention_days 时自动回退）
const maxPingRecordPreserveTime = computed(() => {
  const legacy = appStore.publicSettings?.ping_record_preserve_time
  const unifiedDays = appStore.publicSettings?.metric_retention_days
  const legacyHours = typeof legacy === 'number' && Number.isFinite(legacy) ? Math.max(0, legacy) : null
  const unifiedHours = typeof unifiedDays === 'number' && Number.isFinite(unifiedDays) ? Math.max(0, Math.round(unifiedDays * 24)) : null
  if (legacyHours !== null && legacyHours > 0)
    return legacyHours
  if (unifiedHours !== null && unifiedHours > 0)
    return unifiedHours
  if (legacyHours === 0 || unifiedHours === 0)
    return 0
  return 168
})
const pingHistoryEnabled = computed(() => maxPingRecordPreserveTime.value > 0)

// 视图选项
const presetViews = [
  { label: '1 小时', hours: 1 },
  { label: '6 小时', hours: 6 },
  { label: '12 小时', hours: 12 },
  { label: '1 天', hours: 24 },
  { label: '3 天', hours: 72 },
  { label: '7 天', hours: 168 },
  { label: '30 天', hours: 720 },
]

// 可用视图列表
const availableViews = computed(() => {
  const views: { label: string, hours: number }[] = []
  if (!pingHistoryEnabled.value)
    return views

  const maxHours = maxPingRecordPreserveTime.value

  for (const v of presetViews) {
    if (maxHours >= v.hours) {
      views.push(v)
    }
  }

  const maxPreset = presetViews.at(-1)
  if (maxPreset && maxHours > maxPreset.hours) {
    const label = maxHours % 24 === 0
      ? `${Math.floor(maxHours / 24)} 天`
      : `${maxHours} 小时`
    views.push({ label, hours: maxHours })
  }
  else if (maxHours > 1 && !presetViews.some(v => v.hours === maxHours)) {
    const label = maxHours % 24 === 0
      ? `${Math.floor(maxHours / 24)} 天`
      : `${maxHours} 小时`
    views.push({ label, hours: maxHours })
  }

  return views
})

// 当前选中的视图
const selectedView = ref<string>('')
const selectedHours = computed(() => {
  const view = availableViews.value.find(v => v.label === selectedView.value)
  return view?.hours || 1
})

// 初始化默认视图
watch(availableViews, (views) => {
  const firstView = views[0]
  if (views.some(view => view.label === selectedView.value))
    return

  selectedView.value = firstView?.label ?? ''
}, { immediate: true })

// ==================== 类型定义 ====================

interface PingRecord {
  client: string
  task_id: number
  time: string
  value: number
}

interface PingLossPoint {
  task_id: number
  time: string
  /** 0..1 ratio for metric data; legacy losses use 1. */
  loss: number
}

interface TaskInfo {
  id: number
  weight?: number
  name: string
  interval: number
  loss?: number
  lossApproximate?: boolean
  p99?: number
  p50?: number
  p99_p50_ratio?: number
  stddev?: number
  min?: number
  max?: number
  avg?: number
  latest?: number
  total?: number
  type?: string
}

interface MetricPoint {
  time: string
  value: number | null
  tags?: Record<string, string>
  tag?: Record<string, string>
  labels?: Record<string, string>
}

interface MetricSeries {
  metric_key: 'ping.latency_ms' | 'ping.loss'
  tags?: Record<string, string>
  tag?: Record<string, string>
  labels?: Record<string, string>
  interval_seconds?: number
  points: MetricPoint[]
}

interface MetricQueryResponse {
  interval_seconds?: number
  series: MetricSeries[]
}

interface PingMetricTaskStats {
  task_id: string
  weight?: number
  name?: string
  type?: string
  interval?: number
  loss: number
  loss_approximate?: boolean
  min?: number
  max?: number
  avg?: number
  latest?: number
  total: number
  p50?: number
  p99?: number
  p99_p50_ratio?: number
  stddev?: number
}

interface PingMetricStatsResponse {
  interval_seconds?: number
  stats: PingMetricTaskStats[]
}

interface PingRecordsResponse {
  records: PingRecord[]
  tasks?: TaskInfo[]
}

interface PingChartData {
  records: PingRecord[]
  lossPoints: PingLossPoint[]
  tasks: TaskInfo[]
  intervalSeconds: number | null
}

interface PublicPingTask {
  id: number
  weight?: number
}

// 数据状态
const remoteData = shallowRef<PingRecord[]>([])
const remoteLossData = shallowRef<PingLossPoint[]>([])
const tasks = shallowRef<TaskInfo[]>([])
const loading = ref(false)
const fetching = ref(false)
const backgroundRefreshing = ref(false)
const error = ref<string | null>(null)
const refreshError = ref(false)
const lastUpdatedAt = ref<number | null>(null)
const metricIntervalSeconds = ref<number | null>(null)
let fetchRequestId = 0
const metricCapabilityScopeKey = typeof window !== 'undefined' ? window.location.origin : 'default'
let refreshTimer: ReturnType<typeof window.setInterval> | null = null
const PING_DIALOG_REFRESH_INTERVAL_MS = 15_000
const PING_TASK_WEIGHT_CACHE_TTL_MS = 5 * 60_000
const PING_TASK_WEIGHT_RETRY_TTL_MS = 30_000

watch(pingHistoryEnabled, (enabled) => {
  if (enabled)
    return

  fetchRequestId += 1
  remoteData.value = []
  remoteLossData.value = []
  tasks.value = []
  loading.value = false
  fetching.value = false
  backgroundRefreshing.value = false
  error.value = null
}, { immediate: true })

// 任务选择
const taskSelectionMode = ref<'all' | 'custom' | 'none'>('all')
// Keep visitor intent independent of the tasks available in a particular range.
const requestedTaskIds = ref<number[]>([])
const requestedTaskIdSet = computed(() => new Set(requestedTaskIds.value))
const selectedTaskIds = computed(() => tasks.value
  .filter(task => taskSelectionMode.value === 'all' || (taskSelectionMode.value === 'custom' && requestedTaskIdSet.value.has(task.id)))
  .map(task => task.id))
const lastResolvedSegIndex = ref<0 | 1>(0)
let lastSingleClick: { taskId: number, at: number, wasSolo: boolean } | null = null
let suppressNextProbeClickTaskId: number | null = null
let probeLongPressTimer: ReturnType<typeof window.setTimeout> | null = null
let probeLongPressOrigin: { x: number, y: number, taskId: number } | null = null
const cutPeak = ref(false)
const showDelay = ref(true)
const showLoss = ref(true)
const probeDetailsOpen = ref(false)
const chartMargin = computed(() => narrowViewport.value
  ? { top: 22, right: 10, bottom: 26, left: 40 }
  : { top: 28, right: 24, bottom: 28, left: 56 })
const chartAxisFontSize = computed(() => narrowViewport.value ? 9 : 11)

const effectiveCadenceMs = computed(() => resolvePingTimelineCadenceMs(remoteData.value, {
  hours: selectedHours.value,
  serverIntervalSec: metricIntervalSeconds.value,
  taskIntervalsSec: tasks.value.map(t => t.interval),
}))

const mergeToleranceMs = computed(() => resolvePingMergeToleranceMs(
  effectiveCadenceMs.value,
  tasks.value.map(t => t.interval),
))

// ==================== 数据获取 ====================

function isMethodNotFoundError(err: unknown): boolean {
  return err instanceof RpcError && err.code === -32601
}

function canFallbackToLegacyRecords(err: unknown): boolean {
  if (isMethodNotFoundError(err) || isMetricCapabilityUnavailable(err))
    return true
  if (!(err instanceof RpcError))
    return false
  if (err.code === -32602)
    return true
  return false
}

function getMetricTaskId(series: MetricSeries, point: MetricPoint): number | null {
  const taskId = Number(
    point.tags?.task_id
    ?? series.tags?.task_id
    ?? point.tag?.task_id
    ?? series.tag?.task_id
    ?? point.labels?.task_id
    ?? series.labels?.task_id,
  )

  return Number.isInteger(taskId) ? taskId : null
}

function isValidPingTime(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
}

function normalizePingRecords(value: unknown, fallbackClient: string): PingRecord[] {
  if (!Array.isArray(value))
    return []

  return value.flatMap((candidate) => {
    if (!candidate || typeof candidate !== 'object')
      return []
    const record = candidate as Partial<PingRecord>
    const taskId = Number(record.task_id)
    if (!Number.isInteger(taskId) || !isValidPingTime(record.time) || typeof record.value !== 'number' || !Number.isFinite(record.value))
      return []
    return [{
      client: typeof record.client === 'string' ? record.client : fallbackClient,
      task_id: taskId,
      time: record.time,
      value: record.value,
    }]
  })
}

function validStatistic(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}

function normalizeTaskStatistics(task: TaskInfo): TaskInfo {
  return {
    ...task,
    loss: validStatistic(task.loss),
    latest: validStatistic(task.latest),
    avg: validStatistic(task.avg),
    min: validStatistic(task.min),
    max: validStatistic(task.max),
    p50: validStatistic(task.p50),
    p99: validStatistic(task.p99),
    p99_p50_ratio: validStatistic(task.p99_p50_ratio),
    stddev: validStatistic(task.stddev),
  }
}

async function fetchMetricRecords(uuid: string, hours: number): Promise<PingChartData> {
  const [metricResult, statsResult, taskWeights] = await Promise.all([
    rpc.getClient().call<MetricQueryResponse>('public:queryMetrics', {
      metric_keys: ['ping.latency_ms', 'ping.loss'],
      entity_id: uuid,
      hours,
      max_points: 500,
      fill_empty: true,
      aggregation_by_metric: {
        // Ping latency stores packet loss as -1. `last` preserves that
        // sentinel so fill_empty can turn an all-loss bucket into a gap.
        'ping.latency_ms': 'last',
        'ping.loss': 'avg',
      },
    }),
    rpc.getClient().call<PingMetricStatsResponse>('public:getPingMetricStats', {
      uuid,
      hours,
      max_points: 500,
    }),
    fetchPublicPingTaskWeights(),
  ])

  const records: PingRecord[] = []
  const lossPoints: PingLossPoint[] = []
  const explicitLossKeys = new Set<string>()
  const negativeLatencyPoints: Array<{ task_id: number, time: string }> = []
  const metricSeries = Array.isArray(metricResult?.series) ? metricResult.series : []
  for (const series of metricSeries) {
    const points = Array.isArray(series?.points) ? series.points : []
    for (const point of points) {
      if (!point || typeof point !== 'object')
        continue
      const taskId = getMetricTaskId(series, point)
      if (taskId === null)
        continue

      if (!isValidPingTime(point.time) || typeof point.value !== 'number' || !Number.isFinite(point.value))
        continue

      if (series.metric_key === 'ping.loss') {
        if (point.value > 0) {
          explicitLossKeys.add(`${taskId}|${point.time}`)
          lossPoints.push({ task_id: taskId, time: point.time, loss: point.value })
        }
        continue
      }

      // 保留负值丢包哨兵（-1），在 mergedData 中显式生成 null 断线槽；若 ping.loss 未覆盖该时间戳则补写丢包点。
      records.push({
        client: uuid,
        task_id: taskId,
        time: point.time,
        value: point.value,
      })
      if (point.value < 0)
        negativeLatencyPoints.push({ task_id: taskId, time: point.time })
    }
  }

  for (const neg of negativeLatencyPoints) {
    if (!explicitLossKeys.has(`${neg.task_id}|${neg.time}`))
      lossPoints.push({ task_id: neg.task_id, time: neg.time, loss: 1 })
  }

  const serverSeriesInterval = metricSeries.find(s => typeof s?.interval_seconds === 'number' && Number.isFinite(s.interval_seconds) && s.interval_seconds > 0)?.interval_seconds
  const rawServerInterval = statsResult?.interval_seconds ?? metricResult?.interval_seconds ?? serverSeriesInterval
  const intervalSeconds = typeof rawServerInterval === 'number' && Number.isFinite(rawServerInterval) && rawServerInterval > 0
    ? rawServerInterval
    : null

  const metricStats = Array.isArray(statsResult?.stats) ? statsResult.stats : []
  // Komari 1.3.2 返回 0..1 丢包比例且不含 interval_seconds；1.4.2+ 统一返回 0..100 百分数。
  const hasExplicitServerInterval = typeof statsResult?.interval_seconds === 'number'
    || typeof metricResult?.interval_seconds === 'number'
    || typeof serverSeriesInterval === 'number'
  const hasPercentScaleLoss = metricStats.some(task => typeof task?.loss === 'number' && Number.isFinite(task.loss) && task.loss > 1)
  const normalizeStatLoss = (rawLoss: unknown): number | undefined => {
    const valid = validStatistic(rawLoss)
    if (valid === undefined)
      return undefined
    if (!hasExplicitServerInterval && !hasPercentScaleLoss && valid > 0 && valid <= 1)
      return valid * 100
    return valid
  }

  const metricTasks = metricStats.filter(task => task && typeof task === 'object').map((task) => {
    const taskId = Number(task.task_id)
    const inlineWeight = typeof task.weight === 'number' && Number.isFinite(task.weight) ? task.weight : undefined
    return normalizeTaskStatistics({
      id: taskId,
      weight: inlineWeight ?? taskWeights.get(taskId),
      name: task.name || `Ping ${task.task_id}`,
      interval: task.interval ?? 60,
      loss: normalizeStatLoss(task.loss),
      lossApproximate: task.loss_approximate === true,
      p99: task.p99,
      p50: task.p50,
      p99_p50_ratio: task.p99_p50_ratio,
      stddev: task.stddev,
      min: task.min,
      max: task.max,
      avg: task.avg,
      latest: task.latest,
      total: task.total,
      type: task.type,
    })
  }).filter(task => Number.isInteger(task.id)).sort(compareTasks)

  return { records, lossPoints, tasks: metricTasks, intervalSeconds }
}

async function fetchLegacyRecords(uuid: string, hours: number): Promise<PingChartData> {
  const [result, taskWeights] = await Promise.all([
    rpc.getClient().call<PingRecordsResponse>('common:getRecords', {
      type: 'ping',
      uuid,
      hours,
      maxCount: 4000,
    }),
    fetchPublicPingTaskWeights(),
  ])

  const records = normalizePingRecords(result?.records, uuid)
  const legacyTasks = Array.isArray(result?.tasks) ? result.tasks : []
  return {
    records,
    lossPoints: records
      .filter(record => record.value < 0)
      .map(record => ({ task_id: record.task_id, time: record.time, loss: 1 })),
    tasks: legacyTasks
      .filter(task => task && typeof task === 'object' && Number.isInteger(task.id))
      .map(task => normalizeTaskStatistics({ ...task, weight: task.weight ?? taskWeights.get(task.id) }))
      .sort(compareTasks),
    intervalSeconds: null,
  }
}

function compareTasks(a: TaskInfo, b: TaskInfo): number {
  const weightA = Number.isFinite(a.weight) ? a.weight! : Number.MAX_SAFE_INTEGER
  const weightB = Number.isFinite(b.weight) ? b.weight! : Number.MAX_SAFE_INTEGER
  return weightA - weightB || a.id - b.id
}

async function fetchPublicPingTaskWeights(): Promise<Map<number, number>> {
  if (Date.now() < pingTaskWeightCacheState.expiresAt)
    return new Map(pingTaskWeightCacheState.map)
  if (pingTaskWeightCacheState.inFlight)
    return new Map(await pingTaskWeightCacheState.inFlight)

  const request = (async () => {
    try {
      const publicTasks = await rpc.getClient().call<PublicPingTask[]>('public:getPublicPingTasks')
      const taskList = Array.isArray(publicTasks) ? publicTasks : []
      pingTaskWeightCacheState.map = new Map(taskList
        .filter(task => Number.isInteger(task.id) && Number.isFinite(task.weight))
        .map(task => [task.id, task.weight!] as const))
      pingTaskWeightCacheState.expiresAt = Date.now() + PING_TASK_WEIGHT_CACHE_TTL_MS
      return pingTaskWeightCacheState.map
    }
    catch (err) {
      // 1.2.5-compatible servers may omit this public method; transient failures retry after 30s.
      pingTaskWeightCacheState.map = new Map()
      const ttl = isMethodNotFoundError(err) ? PING_TASK_WEIGHT_CACHE_TTL_MS : PING_TASK_WEIGHT_RETRY_TTL_MS
      pingTaskWeightCacheState.expiresAt = Date.now() + ttl
      return pingTaskWeightCacheState.map
    }
    finally {
      pingTaskWeightCacheState.inFlight = null
    }
  })()

  pingTaskWeightCacheState.inFlight = request
  return new Map(await request)
}

async function fetchRecords(options: { background?: boolean, redraw?: boolean } = {}) {
  if (!props.uuid || !pingHistoryEnabled.value || !componentActive.value)
    return
  const background = options.background === true
  if (background && fetching.value)
    return

  const requestId = ++fetchRequestId
  const uuid = props.uuid
  const hours = selectedHours.value
  const blockWorkspace = !background || (remoteData.value.length === 0 && tasks.value.length === 0)

  fetching.value = true
  backgroundRefreshing.value = background && !blockWorkspace
  loading.value = blockWorkspace
  if (!background)
    error.value = null

  try {
    let result: PingChartData
    const cachedCapability = sharedPingMetricCapabilityCache.get(metricCapabilityScopeKey)
    if (cachedCapability && cachedCapability.supported === false && Date.now() < cachedCapability.retryAt) {
      result = await fetchLegacyRecords(uuid, hours)
    }
    else {
      try {
        result = await fetchMetricRecords(uuid, hours)
        if (requestId !== fetchRequestId)
          return
        sharedPingMetricCapabilityCache.set(metricCapabilityScopeKey, { supported: true, retryAt: 0 })
      }
      catch (err) {
        if (requestId !== fetchRequestId)
          return
        if (!canFallbackToLegacyRecords(err))
          throw err

        sharedPingMetricCapabilityCache.set(metricCapabilityScopeKey, {
          supported: false,
          retryAt: isMethodNotFoundError(err)
            ? Number.POSITIVE_INFINITY
            : Date.now() + 60_000,
        })
        result = await fetchLegacyRecords(uuid, hours)
      }
    }

    if (requestId !== fetchRequestId)
      return

    const records = result.records
    records.sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
    const lossPoints = result.lossPoints
    lossPoints.sort((a, b) => Date.parse(a.time) - Date.parse(b.time))

    interactiveChartUpdate.value = !background || options.redraw === true
    if ((!background || options.redraw) && chartMotionEnabled.value)
      chartRef.value?.chart?.clear()
    metricIntervalSeconds.value = result.intervalSeconds
    remoteData.value = records
    remoteLossData.value = lossPoints
    tasks.value = result.tasks
    error.value = null
    refreshError.value = false
    lastUpdatedAt.value = Date.now()
  }
  catch (err) {
    if (requestId !== fetchRequestId)
      return

    if (background && (remoteData.value.length > 0 || tasks.value.length > 0)) {
      refreshError.value = true
    }
    else {
      error.value = err instanceof Error ? err.message : '获取数据失败'
      remoteData.value = []
      remoteLossData.value = []
      tasks.value = []
    }
  }
  finally {
    if (requestId === fetchRequestId) {
      loading.value = false
      fetching.value = false
      backgroundRefreshing.value = false
    }
  }
}

// ==================== 数据处理 ====================

const mergedData = computed(() => {
  const data = remoteData.value
  const lossData = remoteLossData.value
  if (!data.length && !lossData.length)
    return []

  const toleranceMs = mergeToleranceMs.value

  const grouped: Map<number, Record<string, unknown>> = new Map()
  const anchors: number[] = []

  for (const rec of data) {
    const ts = Date.parse(rec.time)
    if (!Number.isFinite(ts))
      continue
    let anchor: number | null = null

    for (let i = anchors.length - 1; i >= 0; i--) {
      const a = anchors[i]!
      if (Math.abs(a - ts) <= toleranceMs) {
        if (!(rec.task_id in grouped.get(a)!)) {
          anchor = a
          break
        }
        continue
      }
      if (ts - a > toleranceMs)
        break
    }

    const useTs = anchor ?? ts
    if (!grouped.has(useTs)) {
      grouped.set(useTs, { time: new Date(useTs).toISOString() })
      if (anchor === null) {
        anchors.push(useTs)
      }
    }

    const group = grouped.get(useTs)!
    group[rec.task_id] = rec.value < 0 ? null : rec.value
  }

  // A fully lost bucket has no latency sample in Komari 1.3.2's metric
  // response. Keep an explicit null row so the line breaks at the real loss
  // timestamp and the loss marker remains aligned with the x-axis.
  for (const loss of lossData) {
    const ts = Date.parse(loss.time)
    if (!Number.isFinite(ts))
      continue
    let lo = 0
    let hi = anchors.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (anchors[mid]! < ts - toleranceMs)
        lo = mid + 1
      else
        hi = mid
    }
    let anchor: number | null = null
    let bestDistance = Number.POSITIVE_INFINITY
    let coveredByExistingLatency = false
    for (let idx = lo; idx < anchors.length && anchors[idx]! <= ts + toleranceMs; idx++) {
      const candidate = anchors[idx]!
      const candidateGroup = grouped.get(candidate)
      if (!candidateGroup)
        continue
      if (loss.task_id in candidateGroup && candidateGroup[loss.task_id] !== null) {
        coveredByExistingLatency = true
        break
      }
      const distance = Math.abs(candidate - ts)
      if (distance < bestDistance) {
        bestDistance = distance
        anchor = candidate
      }
    }
    if (coveredByExistingLatency)
      continue
    const useTs = anchor ?? ts
    if (!grouped.has(useTs)) {
      grouped.set(useTs, { time: new Date(useTs).toISOString() })
      if (anchor === null) {
        while (lo < anchors.length && anchors[lo]! < useTs)
          lo += 1
        anchors.splice(lo, 0, useTs)
      }
    }
    const group = grouped.get(useTs)!
    if (!(loss.task_id in group))
      group[loss.task_id] = null
  }

  const sortedEntries = Array.from(grouped.entries()).sort((a, b) => a[0] - b[0])
  const hours = selectedHours.value
  const lastEntry = sortedEntries.at(-1)
  const lastTs = lastEntry ? lastEntry[0] : Date.now()
  const fromTs = lastTs - hours * 3600_000

  let startIdx = 0
  for (let i = 0; i < sortedEntries.length; i++) {
    const entry = sortedEntries[i]
    if (!entry)
      continue
    if (entry[0] >= fromTs) {
      startIdx = Math.max(0, i - 1)
      break
    }
  }

  return sortedEntries.slice(startIdx).map(entry => entry[1])
})

// 为长断档期和节点离线尾部补充均匀时间空槽，基于服务端降采样粒度与实际采样周期避免多天视图误插空洞
const timelineData = computed(() => {
  const rows = mergedData.value
  if (!rows.length)
    return []

  const hours = selectedHours.value
  const windowMs = Math.max(1, hours) * 3600_000
  const stepMs = Math.max(30_000, effectiveCadenceMs.value)
  const gapThresholdMs = stepMs * 2.2
  const maxTotalSlots = Math.max(600, rows.length + 240)

  const normalized: Array<Record<string, unknown>> = []
  let prevTs = Number.NaN
  for (const row of rows) {
    const ts = Date.parse(row.time as string)
    if (!Number.isFinite(ts))
      continue
    if (Number.isFinite(prevTs) && ts - prevTs > gapThresholdMs && normalized.length < maxTotalSlots) {
      for (let t = prevTs + stepMs; t < ts - stepMs * 0.45 && normalized.length < maxTotalSlots; t += stepMs)
        normalized.push({ time: new Date(t).toISOString() })
    }
    normalized.push(row)
    prevTs = ts
  }

  const now = Date.now()
  if (
    Number.isFinite(prevTs)
    && (isPingNodeOffline.value || isBackendClockLive.value)
    && now > prevTs
    && now - prevTs > gapThresholdMs
    && now - prevTs < windowMs
  ) {
    for (let t = prevTs + stepMs; t <= now && normalized.length < maxTotalSlots; t += stepMs)
      normalized.push({ time: new Date(t).toISOString() })
  }

  return normalized
})

const chartData = computed(() => {
  let data = timelineData.value
  const selectedKeys = selectedTaskIds.value.map(String)

  if (selectedKeys.length === 0)
    return []

  if (cutPeak.value) {
    data = cutPeakValues(data, selectedKeys)
  }

  return data
})

// ==================== 工具函数 ====================

const crossDayRange = computed(() => isCrossDayRange(timelineData.value.map(d => Date.parse(d.time as string))))
const showDateInAxis = computed(() => selectedHours.value >= 24 || crossDayRange.value)

function formatTime(time: string, showDate: boolean, hours = selectedHours.value): string {
  return formatAxisTimeLabel(time, hours, showDate)
}

function formatTimeForTooltip(time: string, hours: number, crossDay = crossDayRange.value): string {
  return formatTooltipTimeLabel(time, hours, crossDay)
}

// ==================== 任务选择 ====================

// 获取任务颜色（根据任务在完整列表中的索引）
const taskColorMap = computed(() => {
  const palette = chartColors.value
  return new Map(tasks.value.map((task, index) => [task.id, palette[index % palette.length]!]))
})
const taskById = computed(() => new Map(tasks.value.map(task => [task.id, task])))

function getTaskColor(taskId: number): string {
  return taskColorMap.value.get(taskId) ?? chartColors.value[0]!
}

const TOOLTIP_ESCAPE_PATTERN = /[&<>"']/g
const TOOLTIP_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }
function escapeTooltipText(value: string): string {
  return value.replace(TOOLTIP_ESCAPE_PATTERN, character => TOOLTIP_ESCAPES[character]!)
}

// 最新值统计（从服务端 tasks 获取，保持颜色顺序）
const latestValues = computed(() => {
  if (!tasks.value.length)
    return []

  const palette = chartColors.value
  const latestMap = new Map<number, number | null>()
  for (let index = remoteData.value.length - 1; index >= 0; index--) {
    const record = remoteData.value[index]
    if (!record || record.value < 0 || latestMap.has(record.task_id))
      continue
    latestMap.set(record.task_id, record.value)
  }

  return tasks.value.map((task, idx) => {
    const safeIdx = Math.max(0, idx % palette.length)
    return {
      ...task,
      latestValue: latestMap.get(task.id) ?? task.latest ?? null,
      color: palette[safeIdx]!,
    }
  })
})

const selectedTaskIdSet = computed(() => new Set(selectedTaskIds.value))
const selectedTasks = computed(() => {
  return tasks.value.filter(task => selectedTaskIdSet.value.has(task.id))
})
const isAllTasksSelected = computed(() =>
  tasks.value.length > 0 && selectedTaskIds.value.length === tasks.value.length,
)
const isPartialTaskSelection = computed(() =>
  tasks.value.length > 1 && selectedTaskIds.value.length > 0 && !isAllTasksSelected.value,
)
const showChartCanvas = computed(() =>
  !loading.value && !error.value && selectedTasks.value.length > 0 && (showDelay.value || showLoss.value) && timelineData.value.length > 0,
)

watch([isAllTasksSelected, () => selectedTaskIds.value.length, () => tasks.value.length], ([allSelected, selectedCount, totalCount]) => {
  if (allSelected)
    lastResolvedSegIndex.value = 0
  else if (totalCount > 0 && selectedCount === 0)
    lastResolvedSegIndex.value = 1
})

function isSoloTask(taskId: number): boolean {
  return tasks.value.length > 1 && selectedTaskIds.value.length === 1 && selectedTaskIds.value[0] === taskId
}

function clearProbeLongPress(): void {
  if (probeLongPressTimer !== null) {
    window.clearTimeout(probeLongPressTimer)
    probeLongPressTimer = null
  }
  probeLongPressOrigin = null
}

function handleProbePointerDown(event: PointerEvent, taskId: number): void {
  if (event.pointerType !== 'touch' || tasks.value.length <= 1)
    return
  clearProbeLongPress()
  probeLongPressOrigin = { x: event.clientX, y: event.clientY, taskId }
  probeLongPressTimer = window.setTimeout(() => {
    probeLongPressTimer = null
    probeLongPressOrigin = null
    suppressNextProbeClickTaskId = taskId
    soloTask(taskId)
  }, 420)
}

function handleProbePointerMove(event: PointerEvent): void {
  if (!probeLongPressOrigin || event.pointerType !== 'touch')
    return
  if (Math.hypot(event.clientX - probeLongPressOrigin.x, event.clientY - probeLongPressOrigin.y) > 8)
    clearProbeLongPress()
}

function findNearestTimeIndex(sortedTimes: number[], target: number, tolerance: number): number {
  let low = 0
  let high = sortedTimes.length
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if ((sortedTimes[middle] ?? Number.POSITIVE_INFINITY) < target)
      low = middle + 1
    else
      high = middle
  }

  const candidates = [low - 1, low]
    .filter(index => index >= 0 && index < sortedTimes.length)
    .sort((left, right) => Math.abs((sortedTimes[left] ?? 0) - target) - Math.abs((sortedTimes[right] ?? 0) - target))
  const nearest = candidates[0]
  return nearest !== undefined && Math.abs((sortedTimes[nearest] ?? 0) - target) <= tolerance
    ? nearest
    : -1
}

const lossBySlotAndTask = computed(() => {
  const data = timelineData.value
  const slots = new Map<number, Map<number, number>>()

  if (!data.length || !selectedTasks.value.length)
    return slots

  const chartTimes = data.map(item => Date.parse(item.time as string))
  const toleranceMs = Math.max(mergeToleranceMs.value, effectiveCadenceMs.value * 0.5)

  for (const record of remoteLossData.value) {
    const lossPct = normalizePingLossPercent(record.loss)
    if (lossPct <= 0 || !selectedTaskIdSet.value.has(record.task_id))
      continue
    const matchedIndex = findNearestTimeIndex(chartTimes, Date.parse(record.time), toleranceMs)
    if (matchedIndex < 0)
      continue
    const taskMap = slots.get(matchedIndex) ?? new Map<number, number>()
    const prev = taskMap.get(record.task_id) ?? 0
    if (lossPct > prev)
      taskMap.set(record.task_id, lossPct)
    slots.set(matchedIndex, taskMap)
  }

  return slots
})

function formatProbeLatency(task: TaskInfo & { latestValue: number | null }): string {
  const value = task.latestValue ?? task.avg
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(value).toString() : '—'
}

function formatProbeLoss(task: TaskInfo): string {
  return task.loss !== undefined ? `${task.lossApproximate ? '≈' : ''}${task.loss.toFixed(2)}%` : '—'
}

// 切换任务选中状态（Alt/Shift+单击、双击或触控长按进入独显模式）
function soloTask(taskId: number) {
  interactiveChartUpdate.value = true
  const wasJustSolo = lastSingleClick !== null
    && lastSingleClick.taskId === taskId
    && lastSingleClick.wasSolo
    && (performance.now() - lastSingleClick.at) < 450
  lastSingleClick = null
  if (isSoloTask(taskId) || wasJustSolo) {
    taskSelectionMode.value = 'all'
    requestedTaskIds.value = []
    announce('已恢复显示全部探测线路')
    return
  }
  const taskName = tasks.value.find(task => task.id === taskId)?.name ?? `线路 ${taskId}`
  taskSelectionMode.value = 'custom'
  requestedTaskIds.value = [taskId]
  announce(`仅显示 ${taskName}`)
}

function toggleTask(taskId: number, event?: MouseEvent) {
  if (suppressNextProbeClickTaskId === taskId) {
    suppressNextProbeClickTaskId = null
    return
  }
  if (event?.altKey || event?.shiftKey) {
    soloTask(taskId)
    return
  }
  // 忽略双击中的第二次 click，交由 @dblclick 统一执行独显/恢复。
  if (event && event.detail >= 2)
    return
  lastSingleClick = { taskId, at: performance.now(), wasSolo: isSoloTask(taskId) }
  interactiveChartUpdate.value = true
  const ids = new Set(taskSelectionMode.value === 'custom' ? requestedTaskIds.value : selectedTaskIds.value)
  if (ids.has(taskId))
    ids.delete(taskId)
  else
    ids.add(taskId)
  if (tasks.value.length > 0 && tasks.value.every(task => ids.has(task.id))) {
    taskSelectionMode.value = 'all'
    requestedTaskIds.value = []
    return
  }
  const hasVisibleSelection = tasks.value.some(task => ids.has(task.id))
  requestedTaskIds.value = hasVisibleSelection ? [...ids] : []
  taskSelectionMode.value = hasVisibleSelection ? 'custom' : 'none'
}

function handleManualRefresh() {
  if (!pingHistoryEnabled.value || fetching.value)
    return
  interactiveChartUpdate.value = true
  announce('正在刷新延迟数据')
  void fetchRecords({ background: false, redraw: true })
}

function showAllTasks() {
  interactiveChartUpdate.value = true
  lastSingleClick = null
  taskSelectionMode.value = 'all'
  requestedTaskIds.value = []
}

function hideAllTasks() {
  interactiveChartUpdate.value = true
  lastSingleClick = null
  taskSelectionMode.value = 'none'
  requestedTaskIds.value = []
}

function restoreSeriesVisibility() {
  interactiveChartUpdate.value = true
  showDelay.value = true
  showLoss.value = true
}

// ==================== 图表配置 ====================

// 通用 Tooltip 配置
const baseTooltipConfig = computed(() => ({
  trigger: 'axis' as const,
  confine: true,
  backgroundColor: chartThemeColors.value.tooltipBg,
  borderColor: 'transparent',
  borderWidth: 0,
  borderRadius: 12,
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

const pingChartOption = computed(() => {
  const data = chartData.value
  const hours = selectedHours.value
  const showSingleArea = showDelay.value && selectedTasks.value.length <= 2

  // 仅向 ECharts 传入当前选中的探测线路，避免内部图例状态漂移并在重选时播放绘制动画。
  const cadenceMs = Math.max(1, effectiveCadenceMs.value)
  const lineSeries: Array<Record<string, unknown>> = selectedTasks.value.map((task) => {
    const color = getTaskColor(task.id)
    const rawValues = data.map(d => d[task.id] as number | null ?? null)
    const taskIntervalMs = Number.isFinite(task.interval) && task.interval > 0 ? task.interval * 1000 : cadenceMs
    const maxBridgeSlots = Math.min(6, Math.max(2, Math.ceil(taskIntervalMs / cadenceMs)))
    const displayValues = bridgeShortDisplayGaps(rawValues, maxBridgeSlots)
    return {
      id: `ping-task-${task.id}`,
      // ECharts legends also key by name; IDs keep equal display names independent.
      name: String(task.id),
      type: 'line' as const,
      // 只在绘制副本上桥接 1–2 个采样周期；统计、Tooltip 与状态色块继续读取原始值。
      data: displayValues,
      smooth: showDelay.value ? (cutPeak.value ? 0.32 : 0.22) : 0,
      smoothMonotone: 'x' as const,
      showSymbol: showDelay.value,
      symbolSize: (_value: unknown, params: { dataIndex: number }) =>
        showDelay.value ? getSparsePointSymbolSize(displayValues, params.dataIndex, 5) : 0,
      connectNulls: false,
      lineStyle: { width: showDelay.value ? 1.8 : 0, color, cap: 'round' as const, join: 'round' as const },
      itemStyle: { color, opacity: showDelay.value ? 1 : 0 },
      areaStyle: showSingleArea
        ? {
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: isDark.value ? `${color}28` : `${color}1F` },
                { offset: 1, color: `${color}00` },
              ],
            },
          }
        : undefined,
    }
  })

  // 底部贴底丢包刻度柱（不切割主延迟曲线，最大仅占底部约 26% 高度）
  const lossBarData = data.map((_, slotIndex) => {
    const slotMap = lossBySlotAndTask.value.get(slotIndex)
    if (!slotMap)
      return null
    let maxLoss = 0
    for (const [taskId, lossPct] of slotMap.entries()) {
      if (selectedTaskIdSet.value.has(taskId) && lossPct > maxLoss)
        maxLoss = lossPct
    }
    return maxLoss > 0 ? Math.max(12, Math.min(100, maxLoss)) : null
  })

  const series: Array<Record<string, unknown>> = [
    ...lineSeries,
    ...(showLoss.value && lossBarData.some(value => value !== null)
      ? [{
          id: 'ping-loss-bars',
          name: '__ping_loss__',
          type: 'bar' as const,
          yAxisIndex: 1,
          data: lossBarData,
          barMaxWidth: 6,
          silent: true,
          z: 1,
          itemStyle: {
            color: isDark.value ? 'rgba(248, 113, 113, 0.56)' : 'rgba(220, 38, 38, 0.44)',
            borderRadius: [2, 2, 0, 0],
          },
        }]
      : []),
  ]

  // 颜色映射表（用于 Tooltip）
  const palette = chartColors.value
  const colorMap = new Map<number, string>()
  tasks.value.forEach((task, idx) => {
    const safeIdx = Math.max(0, idx % palette.length)
    colorMap.set(task.id, palette[safeIdx]!)
  })

  return {
    animation: chartMotionEnabled.value,
    animationDuration: chartAnimationDuration.value,
    animationDurationUpdate: chartMotionEnabled.value ? (interactiveChartUpdate.value ? 300 : 260) : 0,
    animationEasing: 'cubicOut' as const,
    animationEasingUpdate: 'cubicOut' as const,
    // 全局颜色设置（用于图例等）
    color: tasks.value.map((_, idx) => {
      const safeIdx = Math.max(0, idx % palette.length)
      return palette[safeIdx]!
    }),
    tooltip: {
      ...baseTooltipConfig.value,
      formatter: (params: unknown) => {
        const allParams = (Array.isArray(params) ? params : [])
          .filter((item): item is { seriesId: string, value: number | null, dataIndex: number } =>
            Boolean(item && typeof item === 'object' && typeof (item as { seriesId?: unknown }).seriesId === 'string' && typeof (item as { dataIndex?: unknown }).dataIndex === 'number'))
        const p = allParams.filter(item => item.seriesId.startsWith('ping-task-'))
        const anchorParam = p[0] ?? allParams.find(item => item.seriesId === 'ping-loss-bars')
        if (!anchorParam)
          return ''
        const rowData = data[anchorParam.dataIndex]
        if (!rowData)
          return ''

        const slotLossMap = lossBySlotAndTask.value.get(anchorParam.dataIndex)
        const time = rowData.time as string
        const timeStr = formatTimeForTooltip(time, hours)

        // Tooltip 始终读取原始行，绝不展示绘制副本中的插值值。
        const includeLatency = showDelay.value
        const taskListForTooltip = p.length > 0
          ? p
              .map(item => taskById.value.get(Number(item.seriesId.replace('ping-task-', ''))))
              .filter((task): task is NonNullable<typeof task> => Boolean(task))
          : selectedTasks.value
        const rawItems = taskListForTooltip
          .map((task) => {
            const rawValue = includeLatency ? rowData[task.id] : null
            const lossPct = showLoss.value ? (slotLossMap?.get(task.id) ?? 0) : 0
            return {
              task,
              rawValue: typeof rawValue === 'number' && Number.isFinite(rawValue) ? rawValue : null,
              lossPct,
            }
          })
          .filter(item => item.rawValue !== null || item.lossPct > 0)
          .sort((a, b) => includeLatency
            ? (a.rawValue ?? Number.POSITIVE_INFINITY) - (b.rawValue ?? Number.POSITIVE_INFINITY)
            : b.lossPct - a.lossPct)

        if (!rawItems.length)
          return ''

        const lossTextColor = isDark.value ? '#fca5a5' : '#dc2626'
        const lossBgColor = isDark.value ? 'rgba(248, 113, 113, 0.16)' : 'rgba(220, 38, 38, 0.10)'

        let html = `<div style="font-weight:600;margin-bottom:6px;color:${chartThemeColors.value.textSecondary}">${timeStr}</div>`
        html += '<div style="display:flex;flex-direction:column;gap:4px">'

        for (const item of rawItems) {
          const color = colorMap.get(item.task.id) || palette[0]
          const colorDot = `<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${color};margin-right:8px;flex-shrink:0"></span>`
          const lossMargin = includeLatency ? '8px' : '12px'
          const lossBadge = item.lossPct > 0
            ? `<span style="margin-left:${lossMargin};padding:0 5px;border-radius:4px;font-size:10px;font-weight:600;color:${lossTextColor};background:${lossBgColor};font-variant-numeric:tabular-nums">丢包 ${item.lossPct.toFixed(1)}%</span>`
            : ''
          const latencyHtml = includeLatency
            ? `<span style="margin-left:12px;font-weight:600;font-variant-numeric:tabular-nums">${item.rawValue !== null ? `${Math.round(item.rawValue)} ms` : '—'}</span>`
            : ''
          html += `<div style="display:flex;align-items:center">${colorDot}<span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeTooltipText(item.task.name)}</span>${lossBadge}${latencyHtml}</div>`
        }
        html += '</div>'
        return html
      },
    },
    legend: {
      show: false,
    },
    grid: chartMargin.value,
    xAxis: {
      type: 'category',
      data: data.map(d => formatTime(d.time as string, showDateInAxis.value)),
      axisLabel: {
        fontSize: chartAxisFontSize.value,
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
    },
    yAxis: [
      {
        type: 'value' as const,
        name: '延迟 (ms)',
        scale: true,
        min: (range: { min: number, max: number }) => {
          if (!Number.isFinite(range.min) || !Number.isFinite(range.max))
            return 0
          const padding = Math.max(8, (range.max - range.min) * 0.18)
          return Math.max(0, Math.floor((range.min - padding) / 10) * 10)
        },
        max: (range: { min: number, max: number }) => {
          if (!Number.isFinite(range.min) || !Number.isFinite(range.max))
            return 100
          const padding = Math.max(8, (range.max - range.min) * 0.18)
          return Math.ceil((range.max + padding) / 10) * 10
        },
        nameTextStyle: { color: chartThemeColors.value.textSecondary },
        axisLabel: { fontSize: chartAxisFontSize.value, color: chartThemeColors.value.textSecondary, formatter: '{value}' },
        axisLine: { show: false },
        axisTick: { show: false },
        splitLine: {
          lineStyle: {
            color: chartThemeColors.value.splitLineColor,
            type: 'dashed' as const,
          },
        },
      },
      {
        type: 'value' as const,
        min: 0,
        max: 380,
        show: false,
        splitLine: { show: false },
      },
    ],
    dataZoom: isMobileLike
      ? []
      : [{
          type: 'inside' as const,
          filterMode: 'none' as const,
          zoomOnMouseWheel: 'shift' as const,
          moveOnMouseWheel: false,
          moveOnMouseMove: true,
        }],
    series,
  }
})

// ==================== 生命周期 ====================

watch(selectedView, () => {
  interactiveChartUpdate.value = true
  void fetchRecords()
}, { immediate: true })

watch(() => props.uuid, () => {
  fetchRequestId += 1
  metricIntervalSeconds.value = null
  refreshError.value = false
  lastUpdatedAt.value = null
  error.value = null
  remoteData.value = []
  remoteLossData.value = []
  tasks.value = []
  taskSelectionMode.value = 'all'
  requestedTaskIds.value = []
  probeDetailsOpen.value = false
  void fetchRecords()
})

function stopChartAnimation() {
  chartRef.value?.chart?.getZr().storage.traverse((element) => {
    element.stopAnimation(undefined, true)
    element.getClipPath()?.stopAnimation(undefined, true)
    element.getTextContent()?.stopAnimation(undefined, true)
  })
}

watch(motionReduced, (reduced) => {
  if (reduced)
    stopChartAnimation()
})

watch([cutPeak, showDelay, showLoss], () => {
  interactiveChartUpdate.value = true
}, { flush: 'sync' })

function refreshWhenVisible() {
  if (pingHistoryEnabled.value && pageVisible.value && componentActive.value)
    void fetchRecords({ background: true })
}

function handleVisibilityChange() {
  pageVisible.value = document.visibilityState === 'visible'
  if (!pageVisible.value)
    stopChartAnimation()
  else
    refreshWhenVisible()
}

onMounted(() => {
  refreshTimer = window.setInterval(refreshWhenVisible, PING_DIALOG_REFRESH_INTERVAL_MS)
  document.addEventListener('visibilitychange', handleVisibilityChange)
  window.addEventListener('online', refreshWhenVisible)
})

onActivated(() => {
  if (componentActive.value)
    return
  componentActive.value = true
  refreshTimer = window.setInterval(refreshWhenVisible, PING_DIALOG_REFRESH_INTERVAL_MS)
  refreshWhenVisible()
})

onDeactivated(() => {
  componentActive.value = false
  clearProbeLongPress()
  fetchRequestId += 1
  fetching.value = false
  loading.value = false
  backgroundRefreshing.value = false
  probeDetailsOpen.value = false
  stopChartAnimation()
  if (refreshTimer !== null)
    window.clearInterval(refreshTimer)
  refreshTimer = null
})

onUnmounted(() => {
  clearProbeLongPress()
  fetchRequestId += 1
  if (refreshTimer !== null)
    window.clearInterval(refreshTimer)
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  window.removeEventListener('online', refreshWhenVisible)
})
</script>

<template>
  <div class="lnl-ping-panel" :class="{ 'is-motion-enabled': motionEnabled }">
    <div class="lnl-ping-toolbar">
      <div class="lnl-ping-window">
        <span>OBSERVATION WINDOW</span>
        <Tabs v-if="pingHistoryEnabled" v-model="selectedView" class="w-full items-center">
          <div class="min-w-0 flex-1 overflow-x-auto py-1 -my-1 px-1 -mx-1 pointer-events-auto">
            <TabsList class="lnl-ping-window-tabs w-max h-9.5 gap-1 p-1 rounded-xl bg-transparent">
              <TabsTrigger
                v-for="view in availableViews" :key="view.label" :value="view.label"
                class="lnl-ping-window-tab h-7.5 flex-none shrink-0 rounded-lg border-none px-3.5 text-xs font-medium shadow-none"
              >
                {{ view.label }}
              </TabsTrigger>
            </TabsList>
          </div>
        </Tabs>
      </div>
      <div v-if="pingHistoryEnabled" class="lnl-ping-selection">
        <span>PROBES {{ selectedTaskIds.length }} / {{ tasks.length }}</span>
        <div
          class="lnl-ping-select-seg"
          :class="{ 'is-indeterminate': tasks.length === 0 || (!isAllTasksSelected && selectedTaskIds.length > 0) }"
          :style="{ '--ping-seg-index': lastResolvedSegIndex }"
        >
          <span class="lnl-ping-select-thumb" aria-hidden="true" />
          <Button
            variant="ghost" size="xs" class="lnl-ping-select-action h-7 rounded-lg hover:bg-transparent"
            :class="{ 'is-active': isAllTasksSelected }"
            :aria-pressed="isAllTasksSelected"
            @click="showAllTasks"
          >
            全选
          </Button>
          <Button
            variant="ghost" size="xs" class="lnl-ping-select-action h-7 rounded-lg hover:bg-transparent"
            :class="{ 'is-active': tasks.length > 0 && !selectedTaskIds.length }"
            :aria-pressed="tasks.length > 0 && !selectedTaskIds.length"
            @click="hideAllTasks"
          >
            清空
          </Button>
        </div>
      </div>
    </div>

    <div v-if="!pingHistoryEnabled" class="py-8">
      <Empty description="后台未启用 Ping 历史记录" />
    </div>
    <Spinner v-else :show="loading" content-class="lnl-ping-content">
      <div v-if="error" class="py-8 text-center flex flex-col items-center gap-3" role="alert">
        <p class="text-sm text-destructive">
          {{ error }}
        </p>
        <Button variant="outline" size="xs" class="rounded-full" @click="fetchRecords()">
          <Icon icon="tabler:refresh" :width="13" :height="13" aria-hidden="true" />
          重新加载
        </Button>
      </div>
      <div v-else-if="tasks.length === 0 && !loading" class="py-8">
        <Empty description="暂无延迟数据" />
      </div>

      <template v-else>
        <div class="lnl-ping-workspace">
          <aside v-if="latestValues.length > 0" class="lnl-ping-probes" aria-label="探测线路">
            <div class="lnl-ping-probes-head">
              <div>
                <span>探测线路</span>
                <small>{{ selectedTaskIds.length }} ACTIVE</small>
                <button
                  v-if="isPartialTaskSelection"
                  type="button"
                  class="lnl-ping-restore-all"
                  @click="showAllTasks"
                >
                  恢复全部
                </button>
              </div>
              <PopoverRoot v-model:open="probeDetailsOpen">
                <PopoverTrigger as-child>
                  <Button variant="ghost" size="icon-xs" class="lnl-ping-probes-info" aria-label="查看探测线路统计说明">
                    <Icon icon="carbon:information" :width="14" :height="14" />
                  </Button>
                </PopoverTrigger>
                <PopoverPortal>
                  <PopoverContent
                    class="z-[var(--lnl-z-dropdown)] lnl-ping-popover-content"
                    :class="motionEnabled && 'data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 duration-150'"
                    align="end"
                    :side-offset="8"
                    :collision-padding="8"
                  >
                    <div class="lnl-ping-probe-details">
                      <header>
                        <strong>探测线路统计</strong>
                        <PopoverClose as-child>
                          <button type="button" class="inline-grid place-items-center" aria-label="关闭探测线路统计">
                            <Icon icon="lucide:x" :width="16" :height="16" aria-hidden="true" />
                          </button>
                        </PopoverClose>
                      </header>
                      <p>卡片保留当前延迟与统计窗口丢包率；点击卡片可启停对应线路。</p>
                      <div v-for="task in latestValues" :key="task.id" class="lnl-ping-probe-detail">
                        <strong>{{ task.name }}</strong>
                        <span>{{ task.type?.toUpperCase() || 'PING' }} · {{ task.interval || 60 }}s</span>
                        <span>均值 {{ task.avg !== undefined ? `${Math.round(task.avg)}ms` : '—' }}</span>
                        <span>范围 {{ task.min !== undefined && task.max !== undefined ? `${Math.round(task.min)}–${Math.round(task.max)}ms` : '—' }}</span>
                        <span v-if="task.p50 !== undefined || task.p99 !== undefined">P50/P99 {{ task.p50 !== undefined ? Math.round(task.p50) : '—' }} / {{ task.p99 !== undefined ? Math.round(task.p99) : '—' }}ms</span>
                        <span>JIT {{ task.p99_p50_ratio !== undefined ? task.p99_p50_ratio.toFixed(2) : '—' }}<template v-if="task.stddev !== undefined"> · σ {{ task.stddev.toFixed(1) }}ms</template></span>
                      </div>
                      <p v-if="latestValues.some(task => task.lossApproximate)" class="text-muted-foreground">
                        ≈ 表示丢包率由延迟缺失样本近似推算；真实丢包指标可用后会自动切换。
                      </p>
                    </div>
                  </PopoverContent>
                </PopoverPortal>
              </PopoverRoot>
            </div>
            <div class="lnl-ping-probe-list">
              <button
                v-for="(task, taskIndex) in latestValues" :key="task.id"
                type="button"
                class="lnl-ping-probe"
                :class="{
                  'is-disabled': !selectedTaskIdSet.has(task.id),
                  'is-solo': isSoloTask(task.id),
                }"
                :style="{ '--lnl-probe-index': Math.min(taskIndex, 5), '--lnl-probe-color': task.color }"
                :aria-pressed="selectedTaskIdSet.has(task.id)"
                :data-ping-task-id="task.id"
                :title="isSoloTask(task.id) ? '当前独显，双击、长按或 Shift+单击恢复全部' : '单击切换显示，双击、长按或 Shift+单击独显该线路'"
                :aria-label="`${task.name}，延迟 ${formatProbeLatency(task)} 毫秒，丢包 ${formatProbeLoss(task)}`"
                @pointerdown="handleProbePointerDown($event, task.id)"
                @pointermove="handleProbePointerMove"
                @pointerup="clearProbeLongPress"
                @pointercancel="clearProbeLongPress"
                @click="toggleTask(task.id, $event)"
                @dblclick.prevent="soloTask(task.id)"
              >
                <div class="lnl-ping-probe-copy">
                  <i :style="{ backgroundColor: task.color }" aria-hidden="true" />
                  <strong>{{ task.name }}</strong>
                  <em v-if="isSoloTask(task.id)" class="lnl-ping-probe-solo">独显</em>
                  <span v-else class="lnl-ping-probe-check" aria-hidden="true">✓</span>
                </div>
                <div class="lnl-ping-probe-value">
                  <strong>{{ formatProbeLatency(task) }}</strong>
                  <small>ms</small>
                </div>
                <div class="lnl-ping-probe-meta">
                  <em v-if="task.type" class="lnl-ping-probe-proto">{{ task.type.toUpperCase() }}</em>
                  <span>丢包 {{ formatProbeLoss(task) }}</span>
                </div>
              </button>
            </div>
          </aside>
          <div v-else-if="loading" class="lnl-ping-probes-skeleton" aria-hidden="true">
            <div class="lnl-ping-probes-head">
              <div>
                <span>探测线路</span>
                <small>SYNCING</small>
              </div>
            </div>
            <div class="lnl-ping-probe-list">
              <div v-for="placeholderIndex in 3" :key="placeholderIndex" class="lnl-ping-probe-skeleton-card" />
            </div>
          </div>

          <section class="lnl-ping-plot" aria-label="延迟时间线">
            <div v-if="fetching && !loading && !backgroundRefreshing" class="lnl-ping-plot-progress" aria-hidden="true" />
            <div class="lnl-ping-plot-head">
              <div>
                <span>LATENCY TIMELINE</span>
                <strong>网络质量时间线</strong>
              </div>
              <div class="lnl-ping-plot-actions">
                <button
                  type="button"
                  class="lnl-ping-live-state"
                  :class="{ 'is-refreshing': backgroundRefreshing || fetching, 'is-stale': refreshError }"
                  :disabled="fetching"
                  :title="lastUpdatedAt ? `最近更新：${dayjs(lastUpdatedAt).format('HH:mm:ss')} · 点击手动刷新` : '等待首批数据 · 点击手动刷新'"
                  @click="handleManualRefresh"
                >
                  <i /> {{ refreshError ? '连接重试' : backgroundRefreshing ? '实时同步' : '实时' }}
                </button>
                <Button variant="ghost" size="xs" class="lnl-ping-chart-action h-7 rounded-lg gap-1.5" :class="{ 'is-active': showDelay }" :aria-pressed="showDelay" @click="showDelay = !showDelay">
                  <i class="lnl-mini-switch" aria-hidden="true" />
                  延迟
                </Button>
                <Button variant="ghost" size="xs" class="lnl-ping-chart-action h-7 rounded-lg gap-1.5" :class="{ 'is-active': showLoss }" :aria-pressed="showLoss" @click="showLoss = !showLoss">
                  <i class="lnl-mini-switch" aria-hidden="true" />
                  丢包
                </Button>
                <Button variant="ghost" size="xs" class="lnl-ping-chart-action h-7 rounded-lg gap-1.5" :class="{ 'is-active': cutPeak }" :aria-pressed="cutPeak" @click="cutPeak = !cutPeak">
                  <i class="lnl-mini-switch" aria-hidden="true" />
                  平滑
                </Button>
                <DataTooltip portal placement="bottom" :width="272" :content-class="pickSurfaceClass('text-[11px] leading-relaxed', 'text-[11px] leading-relaxed backdrop-blur-xl')">
                  <Button variant="ghost" size="icon-xs" class="text-slate-500" aria-label="查看 Ping 平滑算法说明">
                    <Icon icon="carbon:information" :width="14" :height="14" />
                  </Button>
                  <template #content>
                    <span>Komari 1.4.2 及后续版本在最近 10 分钟保留精确样本，更长窗口由服务端分钟汇总。开启“平滑”只对连续有效片段应用 Hampel + EWMA；图表可在 1–2 个采样周期的短缺口间绘制展示线，长断线仍保持断开。原始统计、Tooltip、丢包标记和节点质量色块均不使用插值值。</span>
                  </template>
                </DataTooltip>
              </div>
            </div>
            <div class="lnl-ping-chart relative">
              <ChartViewport v-show="showChartCanvas" class="!h-full !min-h-full">
                <VChart ref="chartRef" :option="pingChartOption" :init-options="chartInitOptions" :update-options="{ notMerge: false, replaceMerge: ['series'] }" autoresize />
              </ChartViewport>
              <div
                v-if="!loading && !error && tasks.length > 0 && selectedTasks.length === 0"
                class="lnl-ping-chart-empty"
              >
                <Empty description="已取消勾选所有探测线路">
                  <template #extra>
                    <Button variant="outline" size="xs" class="mt-2 rounded-lg" @click="showAllTasks">
                      显示全部线路
                    </Button>
                  </template>
                </Empty>
              </div>
              <div
                v-else-if="!loading && !error && !showDelay && !showLoss"
                class="lnl-ping-chart-empty"
              >
                <Empty description="延迟曲线与丢包柱均已隐藏">
                  <template #extra>
                    <Button variant="outline" size="xs" class="mt-2 rounded-lg" @click="restoreSeriesVisibility">
                      恢复延迟与丢包显示
                    </Button>
                  </template>
                </Empty>
              </div>
              <div
                v-else-if="!loading && !error && selectedTasks.length > 0 && timelineData.length === 0"
                class="lnl-ping-chart-empty"
              >
                <Empty description="当前时间窗口暂无延迟样本" />
              </div>
            </div>
          </section>
        </div>
      </template>
    </Spinner>
  </div>
</template>

<style scoped>
.lnl-ping-panel {
  position: relative;
  overflow: hidden;
  border-radius: var(--lnl-radius-card);
  border: 1px solid color-mix(in srgb, var(--lnl-line) 92%, var(--foreground) 8%);
  background:
    linear-gradient(135deg, color-mix(in srgb, var(--lnl-green) 3%, transparent), transparent 42%),
    color-mix(in srgb, var(--lnl-surface-base, var(--background)) 97%, var(--lnl-surface));
  box-shadow: var(--lnl-shadow-soft);
}
.lnl-ping-panel::before {
  position: absolute;
  z-index: 0;
  top: 0;
  right: 0;
  width: 84px;
  height: 1px;
  background: var(--lnl-green);
  content: '';
  opacity: 0.75;
}
.lnl-ping-panel > * {
  position: relative;
  z-index: 1;
}
.lnl-ping-panel.is-motion-enabled .lnl-ping-toolbar {
  animation: ping-section-in 360ms cubic-bezier(0.22, 1, 0.36, 1) backwards;
}
.lnl-ping-panel.is-motion-enabled .lnl-ping-probes-head {
  animation: ping-section-in 420ms 70ms cubic-bezier(0.22, 1, 0.36, 1) backwards;
}
.lnl-ping-panel.is-motion-enabled .lnl-ping-probe {
  animation: ping-section-in 440ms calc(100ms + var(--lnl-probe-index, 0) * 55ms) cubic-bezier(0.22, 1, 0.36, 1)
    backwards;
}
.lnl-ping-panel.is-motion-enabled .lnl-ping-probe-skeleton-card {
  animation: ping-skeleton-pulse 1.4s ease-in-out infinite alternate;
}
.lnl-ping-panel.is-motion-enabled .lnl-ping-plot-head {
  animation: ping-section-in 440ms 180ms cubic-bezier(0.22, 1, 0.36, 1) backwards;
}
.lnl-ping-panel.is-motion-enabled .lnl-ping-chart {
  animation: ping-chart-in 560ms 230ms cubic-bezier(0.16, 1, 0.3, 1) backwards;
}
@keyframes ping-section-in {
  from {
    opacity: 0;
    transform: translateY(9px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
@keyframes ping-chart-in {
  from {
    opacity: 0;
    transform: translate3d(0, 10px, 0);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
.lnl-ping-toolbar {
  display: flex;
  min-height: 60px;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  padding: 9px 12px 8px;
  border-bottom: 1px solid var(--lnl-line);
  background: color-mix(in srgb, var(--lnl-surface-inner, var(--lnl-surface)) 72%, transparent);
}
.lnl-ping-window {
  min-width: 0;
}
.lnl-ping-window > span,
.lnl-ping-selection > span,
.lnl-ping-plot-head span {
  display: block;
  color: var(--lnl-green);
  font: 9.5px/1.4 var(--font-mono);
  letter-spacing: 0.14em;
}
.lnl-ping-window-tabs {
  margin-top: 2px;
}
.lnl-ping-window-tab[data-state='active'] {
  color: var(--lnl-green);
}
.lnl-ping-window-tab:focus-visible,
.lnl-ping-select-action:focus-visible,
.lnl-ping-chart-action:focus-visible,
.lnl-ping-probes-info:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--lnl-green) 48%, transparent);
  outline-offset: 1px;
}
.lnl-ping-selection {
  display: flex;
  align-items: center;
  gap: 7px;
  flex: none;
}
.lnl-ping-selection > span {
  margin-right: 4px;
  color: var(--muted-foreground);
}
.lnl-ping-select-seg {
  position: relative;
  isolation: isolate;
  display: inline-grid;
  grid-template-columns: repeat(2, minmax(48px, 1fr));
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--lnl-line);
  border-radius: 10px;
  background: var(--lnl-surface-inner);
}
.lnl-ping-select-thumb {
  position: absolute;
  z-index: 0;
  top: 2px;
  bottom: 2px;
  left: 2px;
  width: calc((100% - 6px) / 2);
  border: 1px solid color-mix(in srgb, var(--lnl-green) 38%, var(--lnl-line));
  border-radius: 7px;
  background: color-mix(in srgb, var(--lnl-green) 11%, var(--lnl-surface-raised));
  transform: translate3d(calc(var(--ping-seg-index, 0) * (100% + 2px)), 0, 0);
  transition:
    transform 260ms var(--lnl-ease-spring, cubic-bezier(0.34, 1.32, 0.64, 1)),
    opacity 160ms var(--lnl-ease-out);
  pointer-events: none;
}
.lnl-ping-select-seg.is-indeterminate .lnl-ping-select-thumb {
  opacity: 0;
}
.lnl-ping-select-action,
.lnl-ping-chart-action {
  transition:
    background-color 150ms ease,
    border-color 150ms ease,
    color 150ms ease,
    transform 120ms var(--lnl-ease-out);
}
.lnl-ping-select-action:active,
.lnl-ping-chart-action:active {
  transform: scale(0.96);
}
.lnl-ping-select-action {
  position: relative;
  z-index: 1;
  border: 0;
  background: transparent;
}
.lnl-ping-select-action.is-active {
  color: var(--lnl-green);
}
.lnl-ping-chart-action {
  border: 1px solid var(--lnl-line);
}
.lnl-ping-chart-action.is-active {
  color: var(--lnl-green);
  border-color: color-mix(in srgb, var(--lnl-green) 32%, var(--lnl-line));
  background: color-mix(in srgb, var(--lnl-green) 7%, transparent);
}
.lnl-mini-switch {
  position: relative;
  display: inline-block;
  width: 22px;
  height: 12px;
  flex: none;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--muted-foreground) 32%, transparent);
  background: color-mix(in srgb, var(--muted-foreground) 14%, transparent);
  transition:
    background-color 200ms ease,
    border-color 200ms ease;
}
.lnl-mini-switch::after {
  content: '';
  position: absolute;
  top: 1px;
  left: 1px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--muted-foreground);
  transform: translate3d(0, 0, 0);
  transition:
    transform 220ms var(--lnl-ease-spring, cubic-bezier(0.34, 1.32, 0.64, 1)),
    background-color 200ms var(--lnl-ease-out);
}
.lnl-ping-chart-action.is-active .lnl-mini-switch {
  border-color: color-mix(in srgb, var(--lnl-green) 48%, transparent);
  background: color-mix(in srgb, var(--lnl-green) 22%, transparent);
}
.lnl-ping-chart-action.is-active .lnl-mini-switch::after {
  background: var(--lnl-green);
  transform: translate3d(10px, 0, 0);
}
.lnl-ping-content {
  min-height: 390px;
}
.lnl-ping-workspace {
  display: flex;
  min-height: 0;
  flex-direction: column;
}
.lnl-ping-probes,
.lnl-ping-probes-skeleton {
  display: flex;
  flex-direction: column;
  min-width: 0;
  border-bottom: 1px solid var(--lnl-line);
  padding: 8px;
  gap: 8px;
  background: transparent;
}
.lnl-ping-probe-skeleton-card {
  width: 100%;
  max-width: 200px;
  min-height: 64px;
  border: 1px solid color-mix(in srgb, var(--lnl-line) 75%, transparent);
  border-radius: var(--lnl-radius-inner);
  background: color-mix(in srgb, var(--lnl-green) 3%, var(--lnl-surface-base, var(--background)));
}
.lnl-ping-probes-head {
  display: flex;
  min-height: 44px;
  align-items: center;
  justify-content: space-between;
  flex-direction: row;
  gap: 6px;
  padding: 0 4px;
  font-family: var(--font-display);
  font-size: 13px;
  font-weight: 650;
}
.lnl-ping-probes-head > div:first-child::before {
  display: none;
  color: var(--lnl-green);
  font: 9.5px/1.2 var(--font-mono);
  letter-spacing: 0.14em;
  content: 'PROBE MATRIX';
}
.lnl-ping-probes-head small {
  display: inline-block;
  margin-left: 8px;
  color: var(--lnl-green);
  font: 9.5px/1.3 var(--font-mono);
  letter-spacing: 0.1em;
}
.lnl-ping-restore-all {
  display: inline-flex;
  align-items: center;
  margin-left: 8px;
  padding: 2px 7px;
  border: 1px solid color-mix(in srgb, var(--lnl-green) 36%, var(--lnl-line));
  border-radius: 999px;
  background: color-mix(in srgb, var(--lnl-green) 8%, transparent);
  color: var(--lnl-green);
  font: 600 10px/1.2 var(--font-sans);
  cursor: pointer;
  transition:
    background-color 140ms var(--lnl-ease-out),
    border-color 140ms var(--lnl-ease-out),
    transform 120ms var(--lnl-ease-out);
}
.lnl-ping-restore-all:active {
  transform: scale(0.96);
}
.lnl-ping-restore-all:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--lnl-green) 48%, transparent);
  outline-offset: 1px;
}
@media (hover: hover) and (pointer: fine) {
  .lnl-ping-restore-all:hover {
    background: color-mix(in srgb, var(--lnl-green) 16%, transparent);
    border-color: var(--lnl-green);
  }
}
.lnl-ping-probes-info {
  flex: none;
  min-width: 44px;
  min-height: 44px;
  color: var(--muted-foreground);
}
.lnl-ping-probe-details {
  width: min(320px, calc(100vw - 16px));
  max-height: min(440px, calc(100dvh - 24px), var(--reka-popper-available-height, 440px));
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 12px;
  border: 1px solid var(--lnl-line);
  border-radius: var(--lnl-radius-inner);
  background: var(--popover);
  color: var(--foreground);
  box-shadow: var(--lnl-shadow-soft);
  font: 12px/1.6 var(--font-sans);
}
.lnl-ping-probe-details > header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.lnl-ping-probe-details > header button {
  min-width: 44px;
  min-height: 44px;
  border-radius: var(--lnl-radius-control);
  cursor: pointer;
  font-size: 24px;
  transition:
    background-color 140ms ease,
    color 140ms ease,
    transform 120ms var(--lnl-ease-out);
}
@media (hover: hover) and (pointer: fine) {
  .lnl-ping-probe-details > header button:hover {
    background: color-mix(in srgb, var(--lnl-green) 10%, transparent);
    color: var(--foreground);
  }
}
.lnl-ping-probe-details > header button:active {
  transform: scale(0.94);
}
.lnl-ping-probe-details > header button:focus-visible {
  outline: 2px solid var(--lnl-green);
  outline-offset: -2px;
}
.lnl-ping-probe-details > p {
  margin-bottom: 8px;
  color: var(--muted-foreground);
}
.lnl-ping-probe-detail {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 2px 10px;
  padding-top: 7px;
  border-top: 1px solid var(--lnl-line);
}
.lnl-ping-probe-detail strong {
  grid-column: 1 / -1;
  overflow-wrap: anywhere;
}
.lnl-ping-probe-detail span {
  color: var(--muted-foreground);
}
.lnl-ping-probe-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(160px, 100%), 1fr));
  align-items: stretch;
  min-width: 0;
  gap: 8px;
}
.lnl-ping-probe {
  position: relative;
  box-sizing: border-box;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  grid-template-rows: minmax(16px, 1fr) auto;
  width: 100%;
  height: 100%;
  max-width: 200px;
  min-width: 0;
  gap: 7px 8px;
  min-height: 64px;
  align-items: center;
  padding: 9px 10px;
  border: 1px solid color-mix(in srgb, var(--lnl-probe-color, var(--lnl-green)) 34%, var(--lnl-line));
  border-radius: var(--lnl-radius-inner);
  background: color-mix(
    in srgb,
    var(--lnl-probe-color, var(--lnl-green)) 6%,
    var(--lnl-surface-base, var(--background))
  );
  cursor: pointer;
  color: inherit;
  text-align: left;
  appearance: none;
  transition:
    background-color 180ms ease,
    border-color 140ms ease,
    box-shadow 140ms ease,
    transform 120ms var(--lnl-ease-out);
}
.lnl-ping-probe:focus-visible {
  outline: 2px solid var(--lnl-green);
  outline-offset: -2px;
}
.lnl-ping-probe:active {
  transform: scale(0.98);
  background: color-mix(in srgb, var(--lnl-green) 13%, var(--lnl-surface-inner));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--lnl-green) 35%, transparent);
}
@media (hover: hover) and (pointer: fine) {
  .lnl-ping-probe:hover {
    border-color: var(--lnl-green);
  }
}
.lnl-ping-probe.is-disabled {
  border-style: dashed;
  border-color: var(--lnl-line);
  background: transparent;
}
.lnl-ping-probe.is-solo {
  border-color: var(--lnl-probe-color, var(--lnl-green));
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--lnl-probe-color, var(--lnl-green)) 45%, transparent);
}
.lnl-ping-probe::before {
  position: absolute;
  top: 9px;
  bottom: 9px;
  left: 0;
  width: 2.5px;
  border-radius: 0 999px 999px 0;
  background: var(--lnl-probe-color, var(--lnl-green));
  opacity: 0.85;
  transform: scaleY(1);
  transform-origin: center;
  transition:
    transform 200ms var(--lnl-ease-out),
    opacity 180ms var(--lnl-ease-out);
  content: '';
  pointer-events: none;
}
.lnl-ping-probe.is-disabled::before {
  opacity: 0;
  transform: scaleY(0.15);
}
.lnl-ping-probe-copy {
  grid-column: 1 / -1;
  align-self: start;
  display: grid;
  grid-template-columns: 6px minmax(0, 1fr) auto;
  gap: 6px;
  align-items: start;
  min-height: 16px;
  min-width: 0;
}
.lnl-ping-probe-copy i {
  width: 6px;
  height: 6px;
  margin-top: 5px;
  border-radius: 50%;
  transition:
    opacity 160ms ease,
    transform 160ms var(--lnl-ease-out);
}
.lnl-ping-probe-check {
  display: inline-flex;
  width: 14px;
  height: 14px;
  align-items: center;
  justify-content: center;
  color: var(--lnl-probe-color, var(--lnl-green));
  font-size: 12px;
  line-height: 1;
  transition:
    opacity 150ms ease,
    transform 180ms var(--lnl-ease-emphasis);
}
.lnl-ping-probe.is-disabled .lnl-ping-probe-check {
  opacity: 0;
  transform: scale(0.65);
}
.lnl-ping-probe.is-disabled .lnl-ping-probe-copy i {
  opacity: 0.36;
  filter: grayscale(0.7);
  transform: scale(0.85);
}
.lnl-ping-probe.is-disabled .lnl-ping-probe-copy strong,
.lnl-ping-probe.is-disabled .lnl-ping-probe-value {
  opacity: 0.5;
}
.lnl-ping-probe-copy strong {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow-wrap: anywhere;
  font-size: 12px;
  line-height: 1.3;
  transition: opacity 150ms ease;
}
.lnl-ping-probe-value small,
.lnl-ping-probe-meta {
  color: var(--muted-foreground);
  font: 11px/1.3 var(--font-sans);
  font-variant-numeric: tabular-nums;
}
.lnl-ping-probe-value {
  display: flex;
  align-items: baseline;
  gap: 3px;
  color: var(--foreground);
  font-family: var(--font-sans);
  font-variant-numeric: tabular-nums;
}
.lnl-ping-probe-value strong {
  font-size: 16px;
}
.lnl-ping-probe-meta {
  grid-column: 2;
  justify-self: end;
  display: flex;
  align-items: center;
  gap: 5px;
}
.lnl-ping-probe-solo {
  padding: 1px 5px;
  border: 1px solid color-mix(in srgb, var(--lnl-probe-color, var(--lnl-green)) 46%, transparent);
  border-radius: 4px;
  background: color-mix(in srgb, var(--lnl-probe-color, var(--lnl-green)) 14%, transparent);
  color: var(--lnl-probe-color, var(--lnl-green));
  font: 600 9.5px/1.2 var(--font-sans);
  font-style: normal;
  white-space: nowrap;
}
.lnl-ping-probe-proto {
  padding: 1px 4px;
  border: 1px solid color-mix(in srgb, var(--lnl-line) 76%, transparent);
  border-radius: 4px;
  color: color-mix(in srgb, var(--muted-foreground) 86%, transparent);
  font: 600 9.5px/1.15 var(--font-mono);
  font-style: normal;
  letter-spacing: 0.04em;
}
.lnl-ping-plot {
  position: relative;
  min-width: 0;
  display: flex;
  min-height: 0;
  flex-direction: column;
  margin: 8px;
  overflow: hidden;
  border: 1px solid var(--lnl-line);
  border-radius: var(--lnl-radius-inner);
  background: color-mix(in srgb, var(--lnl-surface-base, var(--background)) 94%, transparent);
}
.lnl-ping-plot-progress {
  position: absolute;
  z-index: 4;
  top: 0;
  right: 0;
  left: 0;
  height: 2px;
  overflow: hidden;
  pointer-events: none;
}
.lnl-ping-plot-progress::after {
  position: absolute;
  inset: 0 auto 0 0;
  width: 50%;
  background: linear-gradient(90deg, transparent, var(--lnl-green), transparent);
  animation: ping-progress-slide 1.1s ease-in-out infinite;
  will-change: transform;
  content: '';
}
.lnl-ping-panel:not(.is-motion-enabled) .lnl-ping-plot-progress::after {
  width: 100%;
  animation: none;
  opacity: 0.45;
  will-change: auto;
}
.lnl-ping-plot-head {
  display: flex;
  min-height: 54px;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--lnl-line);
  background: linear-gradient(90deg, color-mix(in srgb, var(--lnl-green) 4%, transparent), transparent 38%);
}
.lnl-ping-plot-head strong {
  display: block;
  margin-top: 2px;
  font-family: var(--font-display);
  font-size: 15px;
}
.lnl-ping-plot-actions {
  display: flex;
  align-items: center;
  gap: 2px;
}
.lnl-ping-live-state {
  display: inline-flex !important;
  align-items: center;
  gap: 5px;
  margin-right: 5px;
  padding: 3px 8px;
  border: 1px solid transparent;
  border-radius: 999px;
  background: transparent;
  color: var(--muted-foreground) !important;
  font: 500 9.5px/1.2 var(--font-mono) !important;
  letter-spacing: 0.08em !important;
  white-space: nowrap;
  cursor: pointer;
  transition:
    color 140ms ease,
    border-color 140ms ease,
    background-color 140ms ease;
}
.lnl-ping-live-state:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--lnl-green) 48%, transparent);
  outline-offset: 1px;
}
@media (hover: hover) and (pointer: fine) {
  .lnl-ping-live-state:hover:not(:disabled) {
    border-color: var(--lnl-line);
    background: var(--lnl-surface-inner);
    color: var(--foreground) !important;
  }
}
.lnl-ping-live-state:disabled {
  cursor: default;
  opacity: 0.72;
}
@media (pointer: coarse) {
  .lnl-ping-window-tab,
  .lnl-ping-select-action,
  .lnl-ping-chart-action,
  .lnl-ping-live-state {
    min-height: 44px;
  }
}
.lnl-ping-live-state i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--lnl-green);
  box-shadow: 0 0 8px color-mix(in srgb, var(--lnl-green) 60%, transparent);
}
.lnl-ping-panel.is-motion-enabled .lnl-ping-live-state.is-refreshing i {
  animation: ping-live-pulse 720ms ease-in-out infinite alternate;
}
.lnl-ping-live-state.is-stale {
  color: var(--destructive) !important;
}
.lnl-ping-live-state.is-stale i {
  background: var(--destructive);
  box-shadow: none;
}
.lnl-ping-chart {
  min-height: 330px;
  height: clamp(330px, 42dvh, 420px);
  flex: none;
  padding: 6px 10px 10px;
  border-radius: 0 0 var(--lnl-radius-inner) var(--lnl-radius-inner);
  background: linear-gradient(180deg, color-mix(in srgb, var(--lnl-green) 2.5%, transparent), transparent 48%);
}
.lnl-ping-chart-empty {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
}
.lnl-ping-chart :deep(.echarts) {
  width: 100%;
  height: 100%;
}
@media (max-width: 820px) {
  .lnl-ping-toolbar {
    align-items: stretch;
    flex-direction: column;
    gap: 6px;
    padding-inline: 8px;
  }
  .lnl-ping-selection,
  .lnl-ping-plot-actions {
    justify-content: flex-start;
  }
  .lnl-ping-selection {
    overflow-x: auto;
  }
  .lnl-ping-probes,
  .lnl-ping-probes-skeleton {
    display: block;
    border-radius: var(--lnl-radius-inner);
  }
  .lnl-ping-probes-head {
    min-height: 42px;
    align-items: center;
    justify-content: space-between;
    flex-direction: row;
    padding: 7px 10px;
    border-right: 0;
    border-bottom: 1px solid var(--lnl-line);
  }
  .lnl-ping-probes-head > div:first-child::before {
    display: none;
  }
  .lnl-ping-plot-head {
    min-height: 72px;
    align-items: flex-start;
    flex-direction: column;
    gap: 5px;
    padding: 8px 10px;
  }
  .lnl-ping-plot-actions {
    width: 100%;
    flex-wrap: wrap;
    overflow: visible;
  }
  .lnl-ping-chart {
    min-height: 260px;
    height: clamp(260px, 38dvh, 320px);
    padding-inline: 2px;
  }
}

@media (max-width: 640px) {
  .lnl-ping-panel {
    border-radius: var(--lnl-radius-inner);
  }

  .lnl-ping-toolbar {
    min-height: 0;
    padding: 6px;
  }

  .lnl-ping-window > span,
  .lnl-ping-selection > span,
  .lnl-ping-probes-head > div:first-child::before {
    display: none;
  }

  .lnl-ping-selection {
    gap: 5px;
  }

  .lnl-ping-probes,
  .lnl-ping-probes-skeleton {
    padding: 5px;
  }

  .lnl-ping-probes-head {
    min-height: 34px;
    padding: 4px 7px;
  }

  .lnl-ping-probe-list {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
    padding: 2px 1px 1px;
    overflow: visible;
  }

  .lnl-ping-probe,
  .lnl-ping-probe-skeleton-card {
    grid-template-columns: minmax(0, 1fr) auto;
    width: 100%;
    min-width: 0;
    min-height: 60px;
    max-width: none;
    gap: 6px;
    padding: 7px;
  }

  .lnl-ping-probe-copy strong {
    display: -webkit-box;
    overflow: hidden;
    font-size: 12px;
    line-height: 1.25;
    text-overflow: unset;
    white-space: normal;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
  }

  .lnl-ping-probe-value small,
  .lnl-ping-probe-meta {
    font-size: 10px;
  }

  .lnl-ping-probe-value strong {
    font-size: 16px;
  }

  .lnl-ping-probe-meta {
    gap: 7px;
  }

  .lnl-ping-probes-info {
    width: 44px;
    height: 44px;
  }

  .lnl-ping-plot {
    margin: 5px;
  }

  .lnl-ping-plot-head {
    min-height: 60px;
    padding: 6px 8px;
  }

  .lnl-ping-chart {
    padding: 2px 0 6px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .lnl-ping-select-thumb,
  .lnl-mini-switch,
  .lnl-mini-switch::after {
    transition: none;
  }
  .lnl-ping-panel.is-motion-enabled
    :is(
      .lnl-ping-toolbar,
      .lnl-ping-probes-head,
      .lnl-ping-probe,
      .lnl-ping-probe-skeleton-card,
      .lnl-ping-plot-head,
      .lnl-ping-chart,
      .lnl-ping-progress i,
      .lnl-ping-live-state.is-refreshing i
    ) {
    animation: none;
  }
}
.lnl-ping-panel:not(.is-motion-enabled)
  :is(.lnl-ping-select-thumb, .lnl-mini-switch, .lnl-mini-switch::after, .lnl-ping-probe::before) {
  transition: none;
}
@keyframes ping-skeleton-pulse {
  from {
    opacity: 0.56;
  }
  to {
    opacity: 0.92;
  }
}
@keyframes ping-live-pulse {
  to {
    opacity: 0.32;
    transform: scale(0.72);
  }
}
@keyframes ping-progress-slide {
  from {
    transform: translate3d(-100%, 0, 0);
  }
  to {
    transform: translate3d(260%, 0, 0);
  }
}
</style>

<style>
html.dark:not([data-ui-style='editorial']) .lnl-ping-panel {
  border-color: color-mix(in srgb, var(--lnl-line-strong) 78%, transparent);
  background:
    linear-gradient(135deg, color-mix(in srgb, var(--lnl-green) 2%, transparent), transparent 44%),
    var(--lnl-surface-base);
  box-shadow: 0 20px 60px rgb(0 0 0 / 28%);
}
html.dark:not([data-ui-style='editorial']) .lnl-ping-toolbar,
html.dark:not([data-ui-style='editorial']) .lnl-ping-probes,
html.dark:not([data-ui-style='editorial']) .lnl-ping-probes-skeleton {
  background: color-mix(in srgb, var(--lnl-surface-inner) 78%, transparent);
}
html.dark:not([data-ui-style='editorial']) .lnl-ping-probes-head {
  border-color: color-mix(in srgb, var(--lnl-line-strong) 62%, transparent);
  background: var(--lnl-surface-raised);
  box-shadow: inset 0 1px rgb(255 255 255 / 2%);
}
html.dark:not([data-ui-style='editorial']) .lnl-ping-probe {
  border-color: color-mix(in srgb, var(--lnl-probe-color, var(--lnl-green)) 36%, var(--lnl-line-strong));
  background: color-mix(in srgb, var(--lnl-probe-color, var(--lnl-green)) 8%, var(--lnl-surface-raised));
  box-shadow: inset 0 1px rgb(255 255 255 / 2%);
}
html.dark:not([data-ui-style='editorial']) .lnl-ping-probe-skeleton-card {
  border-color: color-mix(in srgb, var(--lnl-line-strong) 56%, transparent);
  background: color-mix(in srgb, var(--lnl-green) 4%, var(--lnl-surface-raised));
}
html.dark:not([data-ui-style='editorial']) .lnl-ping-probe.is-disabled {
  border-style: dashed;
  border-color: color-mix(in srgb, var(--lnl-line-strong) 52%, transparent);
  background: transparent;
  box-shadow: none;
}
html.dark:not([data-ui-style='editorial']) .lnl-ping-plot {
  border-color: color-mix(in srgb, var(--lnl-line-strong) 68%, transparent);
  background: var(--lnl-surface-base);
}
html.is-motion-reduced
  .lnl-ping-panel.is-motion-enabled
  :is(
    .lnl-ping-toolbar,
    .lnl-ping-probes-head,
    .lnl-ping-probe,
    .lnl-ping-probe-skeleton-card,
    .lnl-ping-plot-head,
    .lnl-ping-chart,
    .lnl-ping-progress i,
    .lnl-ping-live-state.is-refreshing i
  ) {
  animation: none;
}
</style>
