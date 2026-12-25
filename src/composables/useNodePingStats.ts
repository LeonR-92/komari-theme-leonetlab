import type { MaybeRefOrGetter } from 'vue'
import { computed, onScopeDispose, ref, shallowRef, toValue, watch } from 'vue'
import { getPingTaskIdsWithSamples, summarizePingSamples } from '@/utils/pingMetrics'
import { getSharedRpc } from '@/utils/rpc'

export interface NodePingHistoryPoint {
  time: string
  endTime?: string
  latency: number | null
  loss: number | null
}

export interface NodePingStatsState {
  avgLatency: number | null
  avgLoss: number | null
  avgVolatility: number
  history: NodePingHistoryPoint[]
  hasData: boolean
}

interface PingRecord {
  client: string
  task_id: number
  time: string
  value: number
}

interface SharedPingRecordsResponse {
  records?: PingRecord[]
}

interface SharedPingRecordsState {
  recordsByClient: Map<string, PingRecord[]>
  statsByClient: Map<string, NodePingStatsState>
}

interface SharedPingRecordsEntry {
  data: ReturnType<typeof shallowRef<SharedPingRecordsState | null>>
  loading: ReturnType<typeof ref<boolean>>
  error: ReturnType<typeof ref<string | null>>
  promise: Promise<void> | null
  refreshTimer: ReturnType<typeof setInterval> | null
  subscribers: number
  lastFetchedAt: number
}

export const NODE_PING_BAR_COUNT = 10
const FULL_LOSS_EPSILON = 1e-6
const MIN_PING_HISTORY_SPAN_MS = 5 * 60_000
const PING_RECORD_REFRESH_INTERVAL_MS = 15_000
const sharedPingRecordsCache = new Map<number, SharedPingRecordsEntry>()

function createEmptyStats(): NodePingStatsState {
  return {
    avgLatency: null,
    avgLoss: null,
    avgVolatility: 0,
    history: [],
    hasData: false,
  }
}

function average(values: number[]): number {
  if (!values.length)
    return 0
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function createSharedPingRecordsEntry(): SharedPingRecordsEntry {
  return {
    data: shallowRef<SharedPingRecordsState | null>(null),
    loading: ref(false),
    error: ref<string | null>(null),
    promise: null,
    refreshTimer: null,
    subscribers: 0,
    lastFetchedAt: 0,
  }
}

function getSharedPingRecordsEntry(hours: number): SharedPingRecordsEntry {
  const cachedEntry = sharedPingRecordsCache.get(hours)
  if (cachedEntry)
    return cachedEntry

  const nextEntry = createSharedPingRecordsEntry()
  sharedPingRecordsCache.set(hours, nextEntry)
  return nextEntry
}

const MIN_VALID_PING_EPOCH_MS = Date.UTC(1971, 0, 1)

function buildRecordsByClient(records: PingRecord[]): Map<string, PingRecord[]> {
  const grouped = new Map<string, Array<{ record: PingRecord, timestamp: number }>>()

  for (const record of records) {
    if (!record || typeof record !== 'object' || !record.client)
      continue

    const timestamp = Date.parse(record.time)
    if (!Number.isFinite(timestamp) || timestamp < MIN_VALID_PING_EPOCH_MS)
      continue
    const clientRecords = grouped.get(record.client) ?? []
    clientRecords.push({ record, timestamp })
    grouped.set(record.client, clientRecords)
  }

  const sortedByClient = new Map<string, PingRecord[]>()
  for (const [client, clientRecords] of grouped.entries()) {
    clientRecords.sort((left, right) => left.timestamp - right.timestamp)
    sortedByClient.set(client, clientRecords.map(entry => entry.record))
  }

  return sortedByClient
}

async function loadSharedPingRecords(entry: SharedPingRecordsEntry, hours: number): Promise<void> {
  if (entry.promise)
    return entry.promise

  const rpc = getSharedRpc()
  entry.loading.value = true
  entry.error.value = null

  entry.promise = (async () => {
    try {
      const result = await rpc.getClient().call<SharedPingRecordsResponse>('common:getRecords', {
        type: 'ping',
        hours,
        maxCount: 4000,
      })

      entry.data.value = {
        recordsByClient: buildRecordsByClient(Array.isArray(result?.records) ? result.records : []),
        statsByClient: new Map(),
      }
      entry.lastFetchedAt = Date.now()
    }
    catch (err) {
      entry.error.value = err instanceof Error ? err.message : '获取 Ping 历史失败'
      throw err
    }
    finally {
      entry.loading.value = false
      entry.promise = null
    }
  })()

  return entry.promise
}

let sharedPingPollingPaused = false
let resumePingListenersAttached = false

function triggerSharedPingCatchUp(): void {
  if (sharedPingPollingPaused)
    return
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden')
    return
  const now = Date.now()
  sharedPingRecordsCache.forEach((entry, hours) => {
    if (entry.subscribers > 0 && now - entry.lastFetchedAt >= PING_RECORD_REFRESH_INTERVAL_MS) {
      void loadSharedPingRecords(entry, hours).catch(() => {})
    }
  })
}

function syncSharedPingResumeListeners(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined')
    return
  let totalSubscribers = 0
  sharedPingRecordsCache.forEach((entry) => {
    totalSubscribers += entry.subscribers
  })
  if (totalSubscribers > 0 && !resumePingListenersAttached) {
    document.addEventListener('visibilitychange', triggerSharedPingCatchUp)
    window.addEventListener('online', triggerSharedPingCatchUp)
    resumePingListenersAttached = true
  }
  else if (totalSubscribers === 0 && resumePingListenersAttached) {
    document.removeEventListener('visibilitychange', triggerSharedPingCatchUp)
    window.removeEventListener('online', triggerSharedPingCatchUp)
    resumePingListenersAttached = false
  }
}

export function setSharedPingPollingPaused(paused: boolean): void {
  if (sharedPingPollingPaused === paused)
    return
  sharedPingPollingPaused = paused
  if (!paused) {
    triggerSharedPingCatchUp()
  }
}

function startSharedPingRecordsRefresh(entry: SharedPingRecordsEntry, hours: number): void {
  if (entry.refreshTimer)
    return

  entry.refreshTimer = setInterval(() => {
    if (sharedPingPollingPaused)
      return
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden')
      return
    void loadSharedPingRecords(entry, hours).catch(() => {})
  }, PING_RECORD_REFRESH_INTERVAL_MS)
}

function stopSharedPingRecordsRefresh(entry: SharedPingRecordsEntry): void {
  if (!entry.refreshTimer)
    return

  clearInterval(entry.refreshTimer)
  entry.refreshTimer = null
}

const SHARED_PING_IDLE_EVICT_MS = 60_000
const sharedPingEvictTimers = new Map<number, ReturnType<typeof setTimeout>>()

function clearSharedPingEvictTimer(hours: number): void {
  const timer = sharedPingEvictTimers.get(hours)
  if (!timer)
    return
  clearTimeout(timer)
  sharedPingEvictTimers.delete(hours)
}

function retainSharedPingRecordsEntry(hours: number): () => void {
  clearSharedPingEvictTimer(hours)
  const entry = getSharedPingRecordsEntry(hours)
  entry.subscribers += 1
  startSharedPingRecordsRefresh(entry, hours)
  syncSharedPingResumeListeners()

  let released = false
  return () => {
    if (released)
      return

    released = true
    entry.subscribers = Math.max(0, entry.subscribers - 1)
    if (entry.subscribers === 0) {
      stopSharedPingRecordsRefresh(entry)
      clearSharedPingEvictTimer(hours)
      sharedPingEvictTimers.set(hours, setTimeout(() => {
        sharedPingEvictTimers.delete(hours)
        if (entry.subscribers === 0 && !entry.promise) {
          sharedPingRecordsCache.delete(hours)
        }
      }, SHARED_PING_IDLE_EVICT_MS))
    }
    syncSharedPingResumeListeners()
  }
}

function buildPingHistory(records: PingRecord[], hours = 1): NodePingHistoryPoint[] {
  const sortedRecords = records
    .map((record) => {
      const timestamp = Date.parse(record.time)
      return { ...record, timestamp }
    })
    .filter(record => Number.isFinite(record.timestamp) && record.timestamp >= MIN_VALID_PING_EPOCH_MS)
    .sort((left, right) => left.timestamp - right.timestamp)

  if (!sortedRecords.length)
    return []

  const firstTime = sortedRecords[0]?.timestamp ?? 0
  const lastTime = sortedRecords.at(-1)?.timestamp ?? firstTime
  const windowMs = Math.max(1, hours) * 3600_000
  const now = Date.now()
  // 当主控时钟活跃且节点已断报一段时间（< 窗口期），把第 10 格延伸至当前时间以暴露真实断档
  const effectiveEnd = (now > lastTime && now - lastTime > 60_000 && now - lastTime < windowMs)
    ? now
    : lastTime
  // 仅在单样本或不足 5 分钟数据时保底最小跨度，避免把 10–15 分钟的多节点/高频数据硬拉满整窗产生大量假 N/A 格
  const effectiveStart = (effectiveEnd - firstTime < MIN_PING_HISTORY_SPAN_MS)
    ? effectiveEnd - MIN_PING_HISTORY_SPAN_MS
    : firstTime
  // Emerald's card language is a stable ten-cell quality rail. Keep ten
  // buckets even for sparse intervals so the visual scale never collapses.
  const bucketCount = NODE_PING_BAR_COUNT
  const bucketSize = Math.max(1, (effectiveEnd - effectiveStart) / bucketCount)

  return Array.from({ length: bucketCount }, (_, index) => {
    const startTime = effectiveStart + bucketSize * index
    const endTime = index === bucketCount - 1 ? effectiveEnd + 1 : startTime + bucketSize
    const bucketRecords = sortedRecords.filter(
      record => record.timestamp >= startTime && record.timestamp < endTime,
    )
    const { latency, loss } = summarizePingSamples(bucketRecords.map(record => record.value))

    return {
      time: new Date(startTime).toISOString(),
      endTime: new Date(index === bucketCount - 1 ? effectiveEnd : endTime).toISOString(),
      latency,
      loss,
    }
  })
}

function getPercentile(values: number[], percentile: number): number | null {
  if (!values.length)
    return null

  const sorted = [...values].sort((left, right) => left - right)
  const position = Math.min(sorted.length - 1, Math.max(0, (sorted.length - 1) * percentile))
  const lowerIndex = Math.floor(position)
  const upperIndex = Math.ceil(position)
  const lowerValue = sorted[lowerIndex]
  const upperValue = sorted[upperIndex]

  if (lowerValue === undefined || upperValue === undefined)
    return null
  if (lowerIndex === upperIndex)
    return lowerValue

  return lowerValue + (upperValue - lowerValue) * (position - lowerIndex)
}

function buildStats(records: PingRecord[], hours = 1): NodePingStatsState {
  // 有记录即代表探针有效；整段全为 -1 是真实的 100% 丢包，不能排除。
  const includedTaskIds = getPingTaskIdsWithSamples(records)

  if (!includedTaskIds.size)
    return createEmptyStats()

  const filteredRecords = records.filter(record => includedTaskIds.has(record.task_id))
  const history = buildPingHistory(filteredRecords, hours)
  const taskRecords = new Map<number, PingRecord[]>()

  for (const record of filteredRecords) {
    const currentRecords = taskRecords.get(record.task_id) ?? []
    currentRecords.push(record)
    taskRecords.set(record.task_id, currentRecords)
  }

  const volatilityValues: number[] = []

  for (const recordsByTask of taskRecords.values()) {
    const validValues = recordsByTask
      .map(record => record.value)
      .filter(value => value >= 0)

    if (!validValues.length)
      continue

    if (validValues.length > 1) {
      const p50 = getPercentile(validValues, 0.5)
      const p99 = getPercentile(validValues, 0.99)
      if (isFiniteNumber(p50) && isFiniteNumber(p99) && p50 > FULL_LOSS_EPSILON) {
        volatilityValues.push(p99 / p50)
      }
    }
  }

  const historyLatencyValues = history
    .map(point => point.latency)
    .filter(isFiniteNumber)
  const historyLossValues = history
    .map(point => point.loss)
    .filter(isFiniteNumber)

  // 按实际样本加权，避免不同采样间隔的探针被错误地等权平均；100% 丢包或无有效延迟时保留 null。
  const combinedSummary = summarizePingSamples(filteredRecords.map(record => record.value))
  const avgLatency = combinedSummary.latency ?? (historyLatencyValues.length ? average(historyLatencyValues) : null)
  const avgLoss = combinedSummary.loss ?? (historyLossValues.length ? average(historyLossValues) : null)
  const avgVolatility = average(volatilityValues)
  const hasData = history.length > 0 || filteredRecords.length > 0

  return {
    avgLatency,
    avgLoss,
    avgVolatility,
    history,
    hasData,
  }
}

export function useNodePingStats(
  uuid: MaybeRefOrGetter<string>,
  options?: {
    hours?: MaybeRefOrGetter<number>
    enabled?: MaybeRefOrGetter<boolean>
  },
) {
  const loading = ref(false)
  const localError = ref<string | null>(null)

  const resolved = computed(() => ({
    uuid: toValue(uuid),
    hours: Math.max(1, Math.floor(toValue(options?.hours) ?? 24)),
    enabled: toValue(options?.enabled) ?? true,
  }))

  // 共享刷新恢复后 entry.error 自动清空，避免单张卡片永久滞留「加载失败」
  const error = computed<string | null>(() => {
    const { uuid: nodeUuid, hours, enabled } = resolved.value
    if (!enabled || !nodeUuid.trim())
      return null
    const entry = getSharedPingRecordsEntry(hours)
    if (entry.data.value)
      return entry.error.value ?? null
    return entry.error.value ?? localError.value ?? null
  })

  let activeHours: number | null = null
  let releaseSharedRecords: (() => void) | null = null

  function syncSharedRecordsSubscription(hours: number | null): void {
    if (activeHours === hours)
      return

    releaseSharedRecords?.()
    releaseSharedRecords = null
    activeHours = null

    if (hours === null)
      return

    releaseSharedRecords = retainSharedPingRecordsEntry(hours)
    activeHours = hours
  }

  onScopeDispose(() => {
    syncSharedRecordsSubscription(null)
  })

  // stats 由共享 getRecords 的近期样本派生，不将结果视为完整的 hours 时段数据。
  const stats = computed<NodePingStatsState>(() => {
    const { uuid: nodeUuid, hours, enabled } = resolved.value
    if (!enabled || !nodeUuid.trim())
      return createEmptyStats()

    // 通过 getSharedPingRecordsEntry 读取（不存在则创建），确保 computed 始终对
    // entry.data 这个 shallowRef 建立响应式依赖——即便首次加载尚未返回。
    const entry = getSharedPingRecordsEntry(hours)
    const state = entry.data.value
    if (!state)
      return createEmptyStats()

    const cachedStats = state.statsByClient.get(nodeUuid)
    if (cachedStats)
      return cachedStats

    const records = state.recordsByClient.get(nodeUuid) ?? []
    const computedStats = records.length ? buildStats(records, hours) : createEmptyStats()
    state.statsByClient.set(nodeUuid, computedStats)
    return computedStats
  })

  // 副作用：按需触发首次共享加载并维护 loading/error，不再命令式写入 stats。
  watch(
    resolved,
    async (next, _previous, onCleanup) => {
      let cancelled = false
      onCleanup(() => {
        cancelled = true
      })

      const { uuid: nodeUuid, hours, enabled } = next
      if (!enabled || !nodeUuid.trim()) {
        syncSharedRecordsSubscription(null)
        loading.value = false
        localError.value = null
        return
      }

      syncSharedRecordsSubscription(hours)
      const entry = getSharedPingRecordsEntry(hours)
      const shouldLoadRecords = !entry.data.value
        || Date.now() - entry.lastFetchedAt >= PING_RECORD_REFRESH_INTERVAL_MS

      if (!shouldLoadRecords) {
        loading.value = false
        localError.value = null
        return
      }

      const shouldShowLoading = !entry.data.value
      loading.value = shouldShowLoading
      localError.value = null

      try {
        await loadSharedPingRecords(entry, hours)
      }
      catch (err) {
        if (!cancelled && shouldShowLoading)
          localError.value = err instanceof Error ? err.message : '获取 Ping 历史失败'
      }
      finally {
        if (!cancelled)
          loading.value = false
      }
    },
    { immediate: true },
  )

  return {
    stats,
    loading,
    error,
    history: computed(() => stats.value.history),
    avgLatency: computed(() => stats.value.avgLatency),
    avgLoss: computed(() => stats.value.avgLoss),
    avgVolatility: computed(() => stats.value.avgVolatility),
    hasData: computed(() => stats.value.hasData),
  }
}
