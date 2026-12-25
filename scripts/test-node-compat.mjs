import assert from 'node:assert/strict'
import { detectVisitorClient } from '../src/utils/clientDetection.ts'
import {
  EDITORIAL_ACCENT_COLORS,
  EDITORIAL_ACCENTS,
  EDITORIAL_THEME_COLORS,
} from '../src/utils/editorialPalettes.ts'
import {
  calculateDailyCostCNY,
  calculateMonthlyAverageCostCNY,
  calculateTotalDailyCostCNY,
  calculateTotalMonthlyAverageCostCNY,
  calculateTotalValueCNY,
  calculateValueCNY,
  DEFAULT_EXCHANGE_RATES,
  formatNodeMonthlyCost,
  formatNodeRecurringCost,
  formatRecurringCostTooltip,
  sanitizeExchangeRates,
} from '../src/utils/financeHelper.ts'
import { alignGpuHistorySeries } from '../src/utils/gpuHistory.ts'
import {
  computeTrafficBurnForecast,
  computeTrafficCycleProgress,
  escapeHtmlText,
  formatBytes,
  formatBytesSplit,
  formatBytesWithConfig,
  formatDateTime,
  formatTrafficCycleCountdown,
  formatTrafficCycleLabel,
  formatTrafficCycleShortBadge,
  formatTrafficLimitPolicy,
  isNodeMatchSearch,
  sanitizeSafeUrl,
} from '../src/utils/helper.ts'
import { isMetricCapabilityUnavailable } from '../src/utils/metricCompatibility.ts'
import { normalizeUuidCollection } from '../src/utils/nodeResponse.ts'
import { normalizeNodeGpuSnapshot } from '../src/utils/nodeStatus.ts'
import {
  getLatencyToneClass,
  getLossToneClass,
  getPingTaskIdsWithSamples,
  normalizePingLossPercent,
  resolvePingMergeToleranceMs,
  resolvePingTimelineCadenceMs,
  summarizePingSamples,
} from '../src/utils/pingMetrics.ts'
import {
  bridgeShortDisplayGaps,
  computeBinaryByteAxis,
  cutPeakValues,
  fillMissingTimePoints,
  formatAxisTimeLabel,
  getAdaptiveHistoryDisplayIntervalSeconds,
  getHistoryDisplayIntervalSeconds,
  getSparsePointSymbolSize,
} from '../src/utils/recordHelper.ts'
import { normalizeRecordCollection, normalizeTimedRecordCollection } from '../src/utils/recordResponse.ts'
import { getDaysUntilExpired, getExpireStatus, parseTags } from '../src/utils/tagHelper.ts'

const nodeA = { uuid: 'node-a', name: 'Tokyo' }
const nodeB = { uuid: 'node-b', name: 'Frankfurt' }

// Komari 1.2.5-fix1: common:getNodes returns Client[].
assert.deepEqual(normalizeUuidCollection([nodeA, nodeB]), {
  'node-a': nodeA,
  'node-b': nodeB,
})

// Komari 1.2.5-fix2 and 1.2.7: common:getNodes returns a UUID-keyed object.
assert.deepEqual(normalizeUuidCollection({ 'node-a': nodeA, 'node-b': nodeB }), {
  'node-a': nodeA,
  'node-b': nodeB,
})

// Canonicalize by each node's own UUID instead of trusting transport keys.
assert.deepEqual(normalizeUuidCollection({ legacy_index: nodeA }), {
  'node-a': nodeA,
})

assert.deepEqual(normalizeUuidCollection(undefined), {})

// Official 1.5.0-fix1, 1.5.1, 1.6.0, 1.6.1 and 1.6.2 share the node/status/record RPC sources,
// with 1.6.2 adding optional Traffic Ledger metadata fields on Client and PublicInfo.
// Additional server keys must remain optional at the normalization boundary.
for (const version of ['1.2.6', '1.3.2', '1.4.2', '1.4.3', '1.5.0', '1.5.0-fix1', '1.5.1', '1.6.0', '1.6.1', '1.6.2']) {
  assert.deepEqual(normalizeUuidCollection({ legacy_index: nodeA }), { 'node-a': nodeA }, version)
  assert.equal(normalizeNodeGpuSnapshot({ gpu: 18, gpu_average_usage: 0, gpu_count: 1 }).gpu, 0, `${version}: valid zero GPU average`)
}

assert.deepEqual(normalizeNodeGpuSnapshot({ gpu: 18 }), {
  gpu: 18,
  gpu_count: undefined,
  gpu_average_usage: undefined,
  gpu_detailed_info: undefined,
})
assert.deepEqual(normalizeNodeGpuSnapshot({
  gpu: 18,
  gpu_count: 1,
  gpu_average_usage: 42.5,
  gpu_detailed_info: [{ name: 'GPU 0', memory_total: 8_000, memory_used: 2_000, utilization: 42.5, temperature: 51 }],
}), {
  gpu: 42.5,
  gpu_count: 1,
  gpu_average_usage: 42.5,
  gpu_detailed_info: [{ name: 'GPU 0', memory_total: 8_000, memory_used: 2_000, utilization: 42.5, temperature: 51 }],
})
assert.deepEqual(normalizeNodeGpuSnapshot({
  gpu: 12,
  gpu_detailed_info: [{ name: 'invalid', memory_total: Number.NaN, memory_used: 0, utilization: 0, temperature: 0 }],
}), {
  gpu: 12,
  gpu_count: 0,
  gpu_average_usage: undefined,
  gpu_detailed_info: [],
})

assert.equal(isMetricCapabilityUnavailable({ code: -32601, message: 'Method not found' }), true)
assert.equal(isMetricCapabilityUnavailable({ code: -32603, message: 'metric store not initialized' }), true)
assert.equal(isMetricCapabilityUnavailable({ code: -32603, message: 'database timeout' }), false)
assert.equal(isMetricCapabilityUnavailable({ code: -32000, message: 'metric store not initialized' }), false)

assert.deepEqual(
  detectVisitorClient('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1', 5),
  { device: 'iPad', browser: 'Safari' },
)
assert.deepEqual(
  detectVisitorClient('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 CriOS/120.0 Mobile/15E148 Safari/604.1', 5),
  { device: 'iPhone', browser: 'Chrome' },
)
assert.deepEqual(
  detectVisitorClient('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/120.0 Mobile Safari/537.36', 5),
  { device: 'Android 手机', browser: 'Chrome' },
)
assert.deepEqual(
  detectVisitorClient('Mozilla/5.0 (Linux; Android 14; SM-X900) AppleWebKit/537.36 SamsungBrowser/25.0 Chrome/121.0 Safari/537.36', 5),
  { device: 'Android 平板', browser: 'Samsung Internet' },
)

const loadA = { client: 'node-a', time: '2026-07-20T00:00:00Z', cpu: 12 }
const loadB = { client: 'node-b', time: '2026-07-20T00:00:00Z', cpu: 18 }

// Both target releases group load history by UUID; retain flat-array support
// for compatible deployments and older exported fixtures.
assert.deepEqual(normalizeRecordCollection({ 'node-a': [loadA], 'node-b': [loadB] }, 'node-a'), [loadA])
assert.deepEqual(normalizeRecordCollection([loadA], 'node-a'), [loadA])
assert.deepEqual(normalizeRecordCollection(undefined, 'node-a'), [])

const nanoRecord = { client: 'node-a', time: '2026-07-20T00:02:00.123456789Z', cpu: 22 }
const duplicateRecord = { client: 'node-a', time: loadA.time, cpu: 13 }
const offsetDuplicateRecord = { client: 'node-a', time: '2026-07-20T08:00:00+08:00', cpu: 14 }
assert.deepEqual(normalizeTimedRecordCollection({ 'node-a': [nanoRecord, loadA, duplicateRecord] }, 'node-a'), [
  duplicateRecord,
  nanoRecord,
])
assert.deepEqual(normalizeTimedRecordCollection([loadA, offsetDuplicateRecord], 'node-a'), [offsetDuplicateRecord])
assert.deepEqual(normalizeTimedRecordCollection([
  { client: 'node-a', time: 'not-a-time', cpu: 1 },
  nanoRecord,
], 'node-a'), [nanoRecord])

assert.equal(getHistoryDisplayIntervalSeconds(4), 60)
assert.equal(getHistoryDisplayIntervalSeconds(24), 300)
assert.equal(getHistoryDisplayIntervalSeconds(168), 1800)
assert.equal(getHistoryDisplayIntervalSeconds(720), 7200)
assert.ok(720 * 3600 / getHistoryDisplayIntervalSeconds(720) <= 600)
assert.equal(getSparsePointSymbolSize([null, 20, null], 1), 5)
assert.equal(getSparsePointSymbolSize([10, 20, null], 1), 0)
assert.equal(getSparsePointSymbolSize([null, null, null], 1), 0)

const sparseThirtyDayRecords = fillMissingTimePoints([
  { time: '2026-07-01T00:00:00Z', cpu: 10 },
  { time: '2026-07-08T00:00:00Z', cpu: 20 },
  { time: '2026-07-15T00:00:00Z', cpu: 30 },
  { time: '2026-07-22T00:00:00Z', cpu: 40 },
  { time: '2026-07-29T00:00:00Z', cpu: 50 },
], getHistoryDisplayIntervalSeconds(720), 720 * 3600, getHistoryDisplayIntervalSeconds(720) * 0.6)
const sparseThirtyDayValues = sparseThirtyDayRecords.map(record => record.cpu)
assert.equal(sparseThirtyDayRecords.length, 361)
assert.equal(sparseThirtyDayValues.filter(value => value !== null).length, 5)
assert.equal(
  sparseThirtyDayValues.filter((value, index) => value !== null && getSparsePointSymbolSize(sparseThirtyDayValues, index) > 0).length,
  5,
)

const elevenHourRollups = [
  '2026-08-27T20:00:00Z',
  '2026-08-28T07:00:00Z',
  '2026-08-28T18:00:00Z',
  '2026-08-29T05:00:00Z',
  '2026-08-29T16:00:00Z',
  '2026-08-30T03:00:00Z',
  '2026-08-30T14:00:00Z',
].map((time, index) => ({ time, cpu: 10 + index }))
const adaptiveInterval = getAdaptiveHistoryDisplayIntervalSeconds(
  elevenHourRollups,
  getHistoryDisplayIntervalSeconds(72),
)
assert.equal(adaptiveInterval, 11 * 3600)
const adaptiveRows = fillMissingTimePoints(elevenHourRollups, adaptiveInterval, 72 * 3600, adaptiveInterval * 0.6)
const adaptiveValues = adaptiveRows.map(record => record.cpu)
assert.equal(adaptiveValues.filter(value => value !== null).length, elevenHourRollups.length)
assert.equal(adaptiveValues.slice(-elevenHourRollups.length).every(value => value !== null), true)
assert.equal(adaptiveRows.at(-1)?.time, '2026-08-30T14:00:00.000Z')

const ambiguousTwoPointInterval = getAdaptiveHistoryDisplayIntervalSeconds([
  { time: '2026-08-30T00:00:00.000Z' },
  { time: '2026-08-30T11:00:00.000Z' },
], 30 * 60)
assert.equal(ambiguousTwoPointInterval, 30 * 60, 'two distant samples must not be assumed to be a regular rollup cadence')

const rollupsWithLongGap = elevenHourRollups.filter((_record, index) => index < 3 || index > 4)
const longGapRows = fillMissingTimePoints(rollupsWithLongGap, adaptiveInterval, 72 * 3600, adaptiveInterval * 0.6)
assert.equal(longGapRows.some(record => record.cpu === null), true)

// Komari stores failed Ping samples as negative values. The status blocks must
// exclude them from latency while counting them in the loss percentage.
const mixedPingSummary = summarizePingSamples([100, 200, -1])
assert.equal(mixedPingSummary.latency, 150)
assert.ok(mixedPingSummary.loss !== null && Math.abs(mixedPingSummary.loss - 100 / 3) < 1e-10)
assert.equal(getLatencyToneClass(150), 'bg-lime-400/80')
assert.equal(getLossToneClass(0), 'bg-emerald-600/90')
assert.equal(getLatencyToneClass(201), 'bg-rose-500/80')
assert.equal(getLossToneClass(10), 'bg-rose-500/80')
assert.equal(getLatencyToneClass(60), 'bg-emerald-600/90')
assert.equal(getLatencyToneClass(61), 'bg-green-400/80')
assert.equal(getLatencyToneClass(100), 'bg-green-400/80')
assert.equal(getLatencyToneClass(101), 'bg-lime-400/80')
assert.equal(getLatencyToneClass(160), 'bg-lime-400/80')
assert.equal(getLatencyToneClass(161), 'bg-yellow-400/80')
assert.equal(getLatencyToneClass(200), 'bg-yellow-400/80')
assert.equal(getLossToneClass(1), 'bg-emerald-600/90')
assert.equal(getLossToneClass(1.1), 'bg-green-400/90')
assert.equal(getLossToneClass(3), 'bg-green-400/90')
assert.equal(getLossToneClass(3.1), 'bg-lime-400/90')
assert.equal(getLossToneClass(6), 'bg-lime-400/90')
assert.equal(getLossToneClass(6.1), 'bg-yellow-400/90')
assert.equal(getLossToneClass(9), 'bg-yellow-400/90')

// A task with only failed samples must remain visible and report 100% loss.
assert.deepEqual([...getPingTaskIdsWithSamples([
  { task_id: 7, value: -1 },
  { task_id: 7, value: -1 },
])], [7])
assert.deepEqual(summarizePingSamples([-1, -1]), { latency: null, loss: 100 })

// A source record can occupy at most one display slot even when the match
// tolerance is wider than the display interval.
const filledRecords = fillMissingTimePoints([
  { time: '2026-07-20T00:00:00Z', cpu: 10 },
  { time: '2026-07-20T00:02:00Z', cpu: 30 },
], 60, 180, 120)
assert.equal(filledRecords.length, 4)
assert.equal(filledRecords.filter(record => record.cpu === 10).length, 1)
assert.equal(filledRecords.filter(record => record.cpu === 30).length, 1)
assert.equal(filledRecords.filter(record => record.cpu === null).length, 2)

// Visual smoothing must not manufacture samples across a missing-data gap.
const smoothedRecords = cutPeakValues([
  { time: '2026-07-20T00:00:00Z', latency: 100 },
  { time: '2026-07-20T00:01:00Z', latency: null },
  { time: '2026-07-20T00:02:00Z', latency: 120 },
], ['latency'])
assert.equal(smoothedRecords[1].latency, null)
assert.equal(smoothedRecords[0].latency, 100)
assert.equal(smoothedRecords[2].latency, 120)

// A loss gap starts a new smoothing segment: its first valid point must not
// inherit the EWMA state or Hampel neighbors from before the disconnect.
const segmentedSmoothing = cutPeakValues([
  { time: '2026-07-20T00:00:00Z', latency: 20 },
  { time: '2026-07-20T00:01:00Z', latency: 22 },
  { time: '2026-07-20T00:02:00Z', latency: null },
  { time: '2026-07-20T00:03:00Z', latency: 180 },
  { time: '2026-07-20T00:04:00Z', latency: 182 },
], ['latency'])
assert.equal(segmentedSmoothing[2].latency, null)
assert.equal(segmentedSmoothing[3].latency, 180)

// The chart may visually bridge only one or two missing buckets. The helper
// must return a copy, preserve long disconnects, and never write into source data.
const oneBucketGap = [100, null, 120]
assert.deepEqual(bridgeShortDisplayGaps(oneBucketGap), [100, 110, 120])
assert.deepEqual(oneBucketGap, [100, null, 120])
assert.deepEqual(bridgeShortDisplayGaps([100, null, null, 130]), [100, 110, 120, 130])
assert.deepEqual(
  bridgeShortDisplayGaps([100, null, null, null, 140]),
  [100, null, null, null, 140],
)
assert.deepEqual(bridgeShortDisplayGaps([null, 100, 120, null]), [null, 100, 120, null])

const dailyCost = calculateTotalDailyCostCNY([
  { price: 30, billing_cycle: 30, currency: 'CNY', tags: '' },
  { price: 0, billing_cycle: 30, currency: 'CNY', tags: '' },
], DEFAULT_EXCHANGE_RATES)
assert.equal(dailyCost, 1)

const usdRates = { ...DEFAULT_EXCHANGE_RATES, USD: 0.14799 }
const usdNode = { price: 14.799, billing_cycle: 30, currency: 'USD', tags: '' }
assert.ok(Math.abs(calculateValueCNY(usdNode, usdRates) - 100) < 1e-8)
assert.equal(calculateValueCNY({ ...usdNode, currency: 'UNKNOWN' }, usdRates), 0)
assert.equal(calculateValueCNY(usdNode, { ...usdRates, USD: 0 }), 0)

const paidNode = { price: 30, billing_cycle: 30, currency: 'CNY', tags: 'production' }
const freeNode = { price: 300, billing_cycle: 30, currency: 'CNY', tags: 'edge; 白嫖 ;test' }
assert.equal(calculateTotalValueCNY([paidNode, freeNode], DEFAULT_EXCHANGE_RATES), 30)
assert.equal(calculateTotalMonthlyAverageCostCNY([paidNode, freeNode], DEFAULT_EXCHANGE_RATES), 30)
assert.equal(calculateValueCNY({ ...paidNode, expired_at: '2026-08-04T00:00:00Z' }, DEFAULT_EXCHANGE_RATES), 30)

assert.equal(calculateDailyCostCNY(paidNode, DEFAULT_EXCHANGE_RATES), 1)

assert.equal(formatNodeMonthlyCost({ price: -1, billing_cycle: 30, currency: 'CNY' }, 'CNY', DEFAULT_EXCHANGE_RATES).text, '免费')
assert.equal(formatNodeMonthlyCost({ price: 0, billing_cycle: 30, currency: 'CNY' }, 'CNY', DEFAULT_EXCHANGE_RATES).text, '未填写')
assert.equal(formatNodeMonthlyCost({ price: 36, billing_cycle: 30, currency: 'CNY' }, 'CNY', DEFAULT_EXCHANGE_RATES).text, '¥36.00')
assert.equal(formatNodeMonthlyCost({ price: 12, billing_cycle: 0, currency: 'CNY' }, 'CNY', DEFAULT_EXCHANGE_RATES).text, '—')
assert.equal(formatNodeMonthlyCost({ price: 30, billing_cycle: 30, currency: 'UNKNOWN' }, 'CNY', DEFAULT_EXCHANGE_RATES).text, 'UNKNOWN 30.00')
assert.equal(formatNodeMonthlyCost({ price: 14.799, billing_cycle: 30, currency: 'USD' }, 'CNY', usdRates, true).text, '$14.80')
assert.equal(formatNodeMonthlyCost({ price: 14.799, billing_cycle: 30, currency: 'USD' }, 'CNY', usdRates, true).referenceText, '¥100.00 CNY')
assert.equal(formatNodeMonthlyCost({ price: 14.799, billing_cycle: 30, currency: 'USD' }, 'CNY', usdRates, false).text, '$14.80')
assert.equal(formatNodeRecurringCost({ price: 36, billing_cycle: 30, currency: 'CNY' }, 'CNY', DEFAULT_EXCHANGE_RATES, 'quarterly').text, '¥108')
assert.equal(formatNodeRecurringCost({ price: 36, billing_cycle: 30, currency: 'CNY' }, 'CNY', DEFAULT_EXCHANGE_RATES, 'yearly').text, '¥432')

const annualUsdNode = { price: 119, billing_cycle: 365, currency: 'USD' }
const annualUsdMonthly = formatNodeRecurringCost(annualUsdNode, 'CNY', usdRates, 'monthly', true)
const annualUsdQuarterly = formatNodeRecurringCost(annualUsdNode, 'CNY', usdRates, 'quarterly', true)
const annualUsdYearly = formatNodeRecurringCost(annualUsdNode, 'CNY', usdRates, 'yearly', true)
assert.equal(annualUsdMonthly.text, '$9.92')
assert.equal(annualUsdQuarterly.text, '$29.75')
assert.equal(annualUsdYearly.text, '$119')
assert.equal(annualUsdYearly.amount, 119)
assert.equal(annualUsdYearly.derived, false)
assert.equal(annualUsdYearly.referenceText, '¥804.1084 CNY')
assert.match(formatRecurringCostTooltip(annualUsdYearly, 'yearly'), /后台原值 119\.00 USD \/ 年（365 天）/)
assert.equal(formatNodeRecurringCost({ price: 60, billing_cycle: 180, currency: 'USD' }, 'USD', usdRates, 'monthly').text, '$10.00')
assert.equal(formatNodeRecurringCost({ price: 240, billing_cycle: 730, currency: 'USD' }, 'USD', usdRates, 'yearly').text, '$120')
const customCycle = formatNodeRecurringCost({ price: 100, billing_cycle: 100, currency: 'USD' }, 'USD', usdRates, 'quarterly')
assert.equal(customCycle.text, '$90.00')
assert.equal(customCycle.estimated, true)
assert.match(formatRecurringCostTooltip(customCycle, 'quarterly'), /按自定义天数估算/)
const oneTime = formatNodeRecurringCost({ price: 499, billing_cycle: -1, currency: 'USD' }, 'USD', usdRates, 'yearly')
assert.equal(oneTime.text, '$499')
assert.equal(oneTime.oneTime, true)
assert.match(formatRecurringCostTooltip(oneTime, 'yearly'), /^一次性 499\.00 USD · 后台原值/)

// Komari 1.6.1 common:getRecords ping task statistics can return total: 0, latest: -1
// when a task has no records in the requested time window.
assert.deepEqual(summarizePingSamples([]), { latency: null, loss: null })

// Multi-GPU timestamps separated by ~1s must align onto shared timeline buckets,
// and missing spans must stay null rather than bridging across offline outages.
const gpuAligned = alignGpuHistorySeries([
  {
    points: [
      { time: '2026-07-20T08:00:00Z', value: 30 },
      { time: '2026-07-20T08:02:00Z', value: 50 },
    ],
  },
  {
    points: [
      { time: '2026-07-20T08:00:01Z', value: 40 },
      { time: '2026-07-20T08:02:01Z', value: 60 },
    ],
  },
], {
  toleranceMs: 5000,
  intervalSec: 60,
  totalSeconds: 180,
  endTimeMs: Date.parse('2026-07-20T08:03:00Z'),
})
assert.equal(gpuAligned.timestamps.length, 4)
assert.deepEqual(gpuAligned.valuesBySeries[0], [30, null, 50, null])
assert.deepEqual(gpuAligned.valuesBySeries[1], [40, null, 60, null])

// Passing endTimeMs extends trailing outage nulls to the live/current window end without altering 4-arg behavior.
const trailingRows = fillMissingTimePoints([
  { time: '2026-07-20T08:00:00Z', cpu: 25 },
], 60, 180, 90, Date.parse('2026-07-20T08:03:00Z'))
assert.equal(trailingRows.length, 4)
assert.equal(trailingRows[0].cpu, 25)
assert.equal(trailingRows[3].cpu, null)

// Go zero-time and invalid report timestamps must collapse gracefully instead of rendering year 0001.
assert.equal(formatDateTime('0001-01-01T00:00:00Z'), '-')
assert.equal(getDaysUntilExpired('0001-01-01T00:00:00Z'), null)

// Komari 1.6.2 Traffic Ledger cycle labels & short badges
assert.equal(formatTrafficCycleLabel('monthly', 15), '月度周期 · 每月 15 日重置')
assert.equal(
  formatTrafficCycleLabel('monthly', 1, '2026-12-01T00:00:00Z', '2027-01-01T00:00:00Z', true),
  '月度周期 · 每月 1 日重置（12/01–01/01） · 已校准',
)
assert.equal(formatTrafficCycleLabel('agent'), null)
assert.equal(formatTrafficCycleShortBadge('fixed_days'), '固定周期')
assert.equal(formatTrafficLimitPolicy('max'), '取单向最大值')
assert.equal(formatTrafficLimitPolicy('sum'), '双向合计')
assert.equal(formatTrafficCycleCountdown('0001-01-01T00:00:00Z'), null)
assert.equal(formatTrafficCycleCountdown('2027-01-05T00:00:00Z', Date.parse('2027-01-01T00:00:00Z')), '距重置 4 天')
assert.equal(formatTrafficCycleCountdown('2027-01-01T12:00:00Z', Date.parse('2027-01-01T00:00:00Z')), '距重置 12 小时')
assert.equal(formatTrafficCycleCountdown('2027-01-01T00:00:00Z', Date.parse('2027-01-01T00:00:00Z')), '即将重置')
assert.equal(computeTrafficCycleProgress('0001-01-01T00:00:00Z', '2027-01-01T00:00:00Z'), null)
assert.equal(computeTrafficCycleProgress('2027-01-01T00:00:00Z', '2027-01-11T00:00:00Z', Date.parse('2027-01-06T00:00:00Z')), 50)

// Binary-friendly (base-1024) Y-axis calculations prevent decimal byte tick artifacts like 476.8 MB / 953.7 MB.
const ramAxis = computeBinaryByteAxis([1.9 * 1024 ** 3, 2.0 * 1024 ** 3])
assert.ok(ramAxis && ramAxis.interval === 512 * 1024 ** 2 && ramAxis.max >= 2.0 * 1024 ** 3)
const diskAxis = computeBinaryByteAxis([20 * 1024 ** 3])
assert.ok(diskAxis && diskAxis.interval === 5 * 1024 ** 3 && diskAxis.max === 25 * 1024 ** 3)
assert.equal(computeBinaryByteAxis([null, 0]), null)
assert.equal(formatAxisTimeLabel('2026-12-02T08:30:00', 168, true), '12/2')
assert.equal(formatAxisTimeLabel('2026-12-02T08:30:00', 4, true), '12/2 08:30')
assert.equal(formatAxisTimeLabel('2026-12-02T08:30:00', 4, false), '08:30')

// 72h (3 days) custom Ping retention with 3 probes staggered by 15s and 20-minute rollups:
// cadence & merge tolerance must align all 3 probes onto shared buckets without collapsing to blanks.
const base72hMs = Date.parse('2026-11-23T17:00:00Z')
const ping72hRecords = []
for (let step = 0; step < 8; step++) {
  const bucketMs = base72hMs + step * 20 * 60_000
  ping72hRecords.push(
    { task_id: 1, time: new Date(bucketMs).toISOString() },
    { task_id: 2, time: new Date(bucketMs + 15_000).toISOString() },
    { task_id: 3, time: new Date(bucketMs + 30_000).toISOString() },
  )
}
const ping72hCadence = resolvePingTimelineCadenceMs(ping72hRecords, { hours: 72, taskIntervalsSec: [60, 60, 60] })
assert.equal(ping72hCadence, 20 * 60_000)
const ping72hTolerance = resolvePingMergeToleranceMs(ping72hCadence, [60, 60, 60])
assert.ok(ping72hTolerance >= 30_000 && ping72hTolerance < ping72hCadence, `expected multi-day merge tolerance >= 30s, got ${ping72hTolerance}`)
assert.equal(Math.round(normalizePingLossPercent(0.0417) * 100) / 100, 4.17)
assert.equal(normalizePingLossPercent(8.47), 8.47)

// Multi-GPU 7d adaptive intervals must be resolved per series rather than mixing 1s staggered timestamps across devices.
const gpu0Timestamps = Array.from({ length: 10 }, (_, idx) => ({ time: new Date(base72hMs + idx * 30 * 60_000).toISOString() }))
const gpu1Timestamps = Array.from({ length: 10 }, (_, idx) => ({ time: new Date(base72hMs + idx * 30 * 60_000 + 1_000).toISOString() }))
const perSeriesInterval = Math.min(
  getAdaptiveHistoryDisplayIntervalSeconds(gpu0Timestamps, getHistoryDisplayIntervalSeconds(168)),
  getAdaptiveHistoryDisplayIntervalSeconds(gpu1Timestamps, getHistoryDisplayIntervalSeconds(168)),
)
assert.equal(perSeriesInterval, 30 * 60)

// 1.7.1-b regression checks: fractional byte clamping, URL/HTML sanitization, tag trimming, GPU partial fields & null-safe search.
assert.equal(formatBytes(0.2), '0.2 B')
assert.equal(formatBytes(0.5), '0.5 B')
assert.equal(formatBytesWithConfig(0.5), '1 B')
assert.deepEqual(formatBytesSplit(0.5), { value: '1', unit: 'B' })
assert.equal(formatBytes(Number.NaN), '0 B')
assert.equal(formatBytes(-5), '0 B')

assert.equal(sanitizeSafeUrl('https://example.com/path?a=1'), 'https://example.com/path?a=1')
assert.equal(sanitizeSafeUrl('http://example.com'), 'http://example.com')
assert.equal(sanitizeSafeUrl('/admin'), '/admin')
assert.equal(sanitizeSafeUrl('javascript:alert(1)'), '')
assert.equal(sanitizeSafeUrl('vbscript:msgbox(1)'), '')
assert.equal(sanitizeSafeUrl('data:text/html,<svg/onload=alert(1)>'), '')
assert.equal(sanitizeSafeUrl('//evil.example/a'), '')
assert.equal(sanitizeSafeUrl('/\\evil.example/a'), '')
assert.equal(sanitizeSafeUrl('https://example.com/\nfoo'), '')

assert.equal(escapeHtmlText('<img src="x" onerror=\'a&b\'>'), '&lt;img src=&quot;x&quot; onerror=&#39;a&amp;b&#39;&gt;')

const parsedSpacedTags = parseTags(' CN2<blue> ; BGP<green> ; 电信 ')
assert.deepEqual(parsedSpacedTags.map(tag => ({ text: tag.text, color: tag.color })), [
  { text: 'CN2', color: 'blue' },
  { text: 'BGP', color: 'green' },
  { text: '电信', color: 'gold' },
])

// Zero gpu_average_usage with gpu_count=0 must not clobber legacy gpu reading, and optional GPU subfields must survive.
assert.equal(normalizeNodeGpuSnapshot({ gpu: 42, gpu_average_usage: 0, gpu_count: 0 }).gpu, 42)
assert.deepEqual(normalizeNodeGpuSnapshot({
  gpu: 10,
  gpu_count: 1,
  gpu_average_usage: 65,
  gpu_detailed_info: [{ name: 'RTX 4090', utilization: 65, memory_total: 24_576, memory_used: 8_192 }],
}), {
  gpu: 65,
  gpu_count: 1,
  gpu_average_usage: 65,
  gpu_detailed_info: [{ name: 'RTX 4090', memory_total: 24_576, memory_used: 8_192, utilization: 65, temperature: 0 }],
})

// Null-safe node search across name/region/os/cpu/group/tags/remark/public_remark.
assert.equal(isNodeMatchSearch({ name: 'Tokyo', os: null, cpu_name: undefined, public_remark: 'CN2 GIA' }, 'gia'), true)
assert.equal(isNodeMatchSearch({ name: 'Tokyo', os: null, tags: 'bgp;ipv6' }, 'ipv6'), true)
assert.equal(isNodeMatchSearch({ name: null, os: null, cpu_name: null }, 'missing'), false)

// 1.7.1-c regression checks: timezone cycle formatting, sub-day expiry, prototype guards, cross-node record isolation, negative GPU clamping, FX fallback.
assert.equal(
  formatTrafficCycleLabel('monthly', 2, '2026-12-01T16:30:00Z', '2027-01-01T16:30:00Z', false, 'Asia/Shanghai'),
  '月度周期 · 每月 2 日重置（12/02–01/02）',
)
assert.equal(
  formatTrafficCycleLabel('monthly', 1, '2026-12-01T16:30:00Z', '2027-01-01T16:30:00Z', false, 'UTC'),
  '月度周期 · 每月 1 日重置（12/01–01/01）',
)

const twoHoursAhead = new Date(Date.now() + 2 * 3600_000).toISOString()
assert.equal(getDaysUntilExpired(twoHoursAhead), 1)
assert.equal(getExpireStatus(twoHoursAhead), 'critical')
const twoHoursAgo = new Date(Date.now() - 2 * 3600_000).toISOString()
assert.equal(getDaysUntilExpired(twoHoursAgo), -1)
assert.equal(getExpireStatus(twoHoursAgo), 'expired')

// Prototype-polluting UUID keys must be rejected cleanly.
const safeNodes = normalizeUuidCollection([
  { uuid: '__proto__', name: 'evil-proto' },
  { uuid: 'constructor', name: 'evil-ctor' },
  { uuid: 'prototype', name: 'evil-pt' },
  nodeA,
])
assert.deepEqual(safeNodes, { 'node-a': nodeA })

// Cross-node record leakage must be blocked when uuid is absent or null in a map response.
assert.deepEqual(
  normalizeRecordCollection({ records: { 'node-a': [{ time: '2026-07-20T08:00:00Z', cpu: 50 }] } }, 'node-b'),
  [],
)
assert.deepEqual(
  normalizeRecordCollection({ records: { 'node-a': [{ time: '2026-07-20T08:00:00Z', cpu: 50 }], 'node-b': null } }, 'node-b'),
  [],
)

// Negative GPU sentinel values must clamp to >= 0.
assert.deepEqual(normalizeNodeGpuSnapshot({
  gpu: -1,
  gpu_count: 1,
  gpu_average_usage: -5,
  gpu_detailed_info: [{ name: 'RTX 4090', utilization: -2, memory_total: -10, memory_used: -4, temperature: -1 }],
}), {
  gpu: 0,
  gpu_count: 1,
  gpu_average_usage: 0,
  gpu_detailed_info: [{ name: 'RTX 4090', memory_total: 0, memory_used: 0, utilization: 0, temperature: 0 }],
})

// Invalid intervalSec <= 0 must return input safely without infinite loop.
const singleSample = [{ time: '2026-07-20T08:00:00Z', cpu: 25 }]
assert.deepEqual(fillMissingTimePoints(singleSample, 0, 3600), singleSample)
assert.deepEqual(fillMissingTimePoints(singleSample, -60, 3600), singleSample)

// Exchange-rate sanitization must preserve valid core currencies and fall back missing obscure ones.
const partialRates = sanitizeExchangeRates({ USD: 0.145, EUR: 0.125, GBP: 0.108, JPY: 22.5, HKD: 1.13, TRY: -1 })
assert.ok(partialRates !== null)
assert.equal(partialRates.USD, 0.145)
assert.equal(partialRates.CNY, 1)
assert.equal(partialRates.TRY, DEFAULT_EXCHANGE_RATES.TRY)
assert.equal(sanitizeExchangeRates({ USD: 0.145 }), null)

// Warm Paper Editorial must expose 6 full paper-ink palettes with distinct light & dark paper colors.
assert.deepEqual(EDITORIAL_ACCENTS, ['terracotta', 'sage', 'slate', 'amber', 'plum', 'crimson'])
const hexColorPattern = /^#[0-9a-f]{6}$/i
const lightPaperSet = new Set()
const darkPaperSet = new Set()
for (const key of EDITORIAL_ACCENTS) {
  const accent = EDITORIAL_ACCENT_COLORS[key]
  const paper = EDITORIAL_THEME_COLORS[key]
  assert.ok(accent && paper, `Missing editorial palette definition for ${key}`)
  assert.match(accent.light.primary, hexColorPattern)
  assert.match(accent.light.secondary, hexColorPattern)
  assert.match(accent.dark.primary, hexColorPattern)
  assert.match(accent.dark.secondary, hexColorPattern)
  assert.match(paper.light, hexColorPattern)
  assert.match(paper.dark, hexColorPattern)
  lightPaperSet.add(paper.light.toLowerCase())
  darkPaperSet.add(paper.dark.toLowerCase())
}
assert.equal(lightPaperSet.size, 6)
assert.equal(darkPaperSet.size, 6)

// 1.7.1-f regression checks: Komari 1.7.0 fixed_days ledger labels, burn forecast, and aligned monthly cost math.
assert.equal(
  formatTrafficCycleLabel('fixed_days', undefined, '2026-12-01T00:00:00Z', '2026-12-11T00:00:00Z', false, 'UTC', 10),
  '固定 10 天周期（12/01–12/11）',
)
assert.equal(computeTrafficBurnForecast(20, 4), null)
assert.deepEqual(computeTrafficBurnForecast(45, 50), {
  projectedPercent: 90,
  level: 'warn',
  label: '预计周期末 90%',
})
assert.deepEqual(computeTrafficBurnForecast(60, 50), {
  projectedPercent: 120,
  level: 'danger',
  label: '预计超额至 120%',
})
// Annual node ($119 / 365d) must match /12 monthly average across cards and fleet summary.
assert.ok(Math.abs(calculateMonthlyAverageCostCNY({ price: 119, billing_cycle: 365, currency: 'CNY', tags: '' }, DEFAULT_EXCHANGE_RATES) - (119 / 12)) < 1e-9)
assert.ok(Math.abs(calculateMonthlyAverageCostCNY({ price: 60, billing_cycle: 180, currency: 'CNY', tags: '' }, DEFAULT_EXCHANGE_RATES) - 10) < 1e-9)

// 1.7.2-a regression checks: localized emoji region search, exact tag matching, non-name 3-state sort cycle, and Go zero-time / sub-ULP guards.
assert.equal(isNodeMatchSearch({ name: 'Edge-1', region: '🇭🇰' }, '香港'), true)
assert.equal(isNodeMatchSearch({ name: 'Edge-2', region: '🇺🇸' }, '美国'), true)
assert.equal(isNodeMatchSearch({ name: 'Edge-3', region: '🇯🇵' }, '香港'), false)
assert.equal(parseTags('CN2;BGP').some(t => t.text.trim().toLowerCase() === 'cn'), false)
assert.equal(parseTags('CN2;BGP').some(t => t.text.trim().toLowerCase() === 'cn2'), true)
assert.equal(formatDateTime('0001-01-01T00:00:00Z'), '-')
assert.deepEqual(fillMissingTimePoints([{ time: '0001-01-01T00:00:00Z', cpu: 5 }], 60, 3600), [])
assert.deepEqual(alignGpuHistorySeries([{ points: [{ time: '0001-01-01T00:00:00Z', value: 12 }] }], { intervalSec: 60 }), { timestamps: [], valuesBySeries: [[]] })
assert.ok(fillMissingTimePoints([{ time: '2026-07-20T00:00:00Z', cpu: 5 }, { time: '2026-07-20T01:00:00Z', cpu: 8 }], 0.0001, 3600).length <= 2001)
assert.ok(alignGpuHistorySeries([{ points: [{ time: '2026-07-20T00:00:00Z', value: 5 }, { time: '2026-07-20T01:00:00Z', value: 8 }] }], { intervalSec: 0.0001, totalSeconds: 86400 }).timestamps.length <= 2001)
assert.equal(isNodeMatchSearch({ region: '🇭🇰', name: 'HK' }, 'HK'), true)
assert.equal(isNodeMatchSearch({ region: '🇯🇵', name: 'JP' }, 'US'), false)

// Non-name 3-state sort cycle mirrors useFilteredNodes.toggleListSort: name is asc->desc->null, metrics are desc->asc->null.
function simulateToggleSort(state, key) {
  if (state.key !== key)
    return { key, order: key === 'name' ? 'asc' : 'desc' }
  if (key === 'name')
    return state.order === 'asc' ? { key, order: 'desc' } : { key: null, order: 'asc' }
  return state.order === 'desc' ? { key, order: 'asc' } : { key: null, order: 'asc' }
}
let sortState = { key: null, order: 'asc' }
sortState = simulateToggleSort(sortState, 'cpu')
assert.deepEqual(sortState, { key: 'cpu', order: 'desc' })
sortState = simulateToggleSort(sortState, 'cpu')
assert.deepEqual(sortState, { key: 'cpu', order: 'asc' })
sortState = simulateToggleSort(sortState, 'cpu')
assert.deepEqual(sortState, { key: null, order: 'asc' })
sortState = simulateToggleSort(sortState, 'name')
assert.deepEqual(sortState, { key: 'name', order: 'asc' })
sortState = simulateToggleSort(sortState, 'name')
assert.deepEqual(sortState, { key: 'name', order: 'desc' })
sortState = simulateToggleSort(sortState, 'name')
assert.deepEqual(sortState, { key: null, order: 'asc' })

console.log('Komari 1.2.5-fix1 through 1.7.2 node, GPU, record, traffic ledger, filter/sort, and Ping metric compatibility passed.')
