<script setup lang="ts">
import type { NodeData } from '@/stores/nodes'
import { Icon } from '@iconify/vue'
import { computed, watch } from 'vue'
import BillingPeriodPicker from '@/components/BillingPeriodPicker.vue'
import NodePingListCell from '@/components/NodePingListCell.vue'
import TrafficProgress from '@/components/TrafficProgress.vue'
import { DataTooltip } from '@/components/ui/data-tooltip'
import { ProgressThin } from '@/components/ui/progress-thin'
import { useAppearanceController } from '@/composables/useAppearanceController'
import { useBackgroundSurface } from '@/composables/useBackgroundSurface'
import { useFinanceRates } from '@/composables/useFinanceRates'
import { useMotionPreference } from '@/composables/useMotionPreference'
import { useStaggeredReveal } from '@/composables/useStaggeredReveal'
import { useAppStore } from '@/stores/app'
import { formatNodeRecurringCost, formatRecurringCostTooltip, resolveCurrency } from '@/utils/financeHelper'
import { formatBytesPerSecondWithConfig, formatBytesWithConfig, formatDateTime, formatTrafficCycleCountdown, formatTrafficCycleLabel, formatTrafficLimitPolicy, formatUptimeWithFormat, getStatus } from '@/utils/helper'
import { isMobileLike, MOBILE_NO_MOVE_CLASS } from '@/utils/mobilePerf'
import { getOSImage, getOSName } from '@/utils/osImageHelper'
import { getRegionDisplayName, getRegionFlagUrl } from '@/utils/regionHelper'
import { getDaysUntilExpired, getExpireStatus, getExpireTextClass, parseTags } from '@/utils/tagHelper'
import { useVisibleMinuteClock } from '@/utils/visibleMinuteClock'

interface ColumnConfig {
  key: string
  label: string
  width: string | number
  sortable: boolean
}

interface PriceTagItem {
  text: string
  highlightValue?: string
  prefix?: string
  suffix?: string
}

const props = defineProps<{
  nodes: NodeData[]
  transitionKey?: string
  suppressAppear?: boolean
}>()

const emit = defineEmits<{
  click: [node: NodeData]
  pingClick: [node: NodeData]
}>()

const rowStaggerMs = 35
const rowStaggerLimit = 12

const appStore = useAppStore()
const minuteClock = useVisibleMinuteClock()
const { pickSurfaceClass } = useBackgroundSurface()
const { motionReduced } = useMotionPreference()
const { shellMorphActive } = useAppearanceController()
const { rates: exchangeRates, conversionAvailable, ensureFinanceRates } = useFinanceRates()

const columns: ColumnConfig[] = [
  { key: 'status', label: '状态', width: '34px', sortable: true },
  { key: 'name', label: '节点信息', width: 'minmax(250px, 1.4fr)', sortable: true },
  { key: 'finance', label: '费用', width: '112px', sortable: false },
  { key: 'uptime', label: '运行时间', width: '116px', sortable: true },
  { key: 'cpu', label: 'CPU', width: '96px', sortable: true },
  { key: 'mem', label: '内存', width: '96px', sortable: true },
  { key: 'disk', label: '硬盘', width: '96px', sortable: true },
  { key: 'traffic', label: '流量', width: '96px', sortable: true },
  { key: 'rate', label: '速率', width: '86px', sortable: true },
]

const sortKey = computed(() => appStore.nodeSortKey || '')
const sortDir = computed<1 | -1>(() => appStore.nodeSortOrder === 'desc' ? -1 : 1)

const sortedNodes = computed(() => {
  const nodes = [...props.nodes]
  const key = sortKey.value
  const dir = sortDir.value
  if (!key)
    return nodes
  return nodes.sort((a, b) => {
    switch (key) {
      case 'status': return dir * (((a.online ? 1 : 0) - (b.online ? 1 : 0)) || ((a.uptime ?? 0) - (b.uptime ?? 0)))
      case 'region': {
        const va = (a.region || '').toLowerCase()
        const vb = (b.region || '').toLowerCase()
        return dir * (va < vb ? -1 : va > vb ? 1 : 0)
      }
      case 'name': {
        const va = (a.name || '').toLowerCase()
        const vb = (b.name || '').toLowerCase()
        return dir * (va < vb ? -1 : va > vb ? 1 : 0)
      }
      case 'uptime': return dir * ((a.uptime ?? 0) - (b.uptime ?? 0))
      case 'os': {
        const va = (a.os || '').toLowerCase()
        const vb = (b.os || '').toLowerCase()
        return dir * (va < vb ? -1 : va > vb ? 1 : 0)
      }
      case 'cpu': return dir * ((a.cpu ?? 0) - (b.cpu ?? 0))
      case 'mem': return dir * (getMemPercentage(a) - getMemPercentage(b))
      case 'disk': return dir * (getDiskPercentage(a) - getDiskPercentage(b))
      case 'traffic': return dir * (getTrafficUsedPercentage(a) - getTrafficUsedPercentage(b))
      case 'rate':
        return dir * (((a.net_out ?? 0) + (a.net_in ?? 0)) - ((b.net_out ?? 0) + (b.net_in ?? 0)))
      default: return 0
    }
  })
})

const { revealActive: rowRevealActive, cancelReveal: cancelRowReveal } = useStaggeredReveal({
  itemCount: () => sortedNodes.value.length,
  isReady: () => true,
  introActive: () => appStore.introActive,
  motionReduced,
  suppressed: () => shellMorphActive.value,
  triggerKey: () => props.transitionKey ?? '',
  stepMs: 38,
  maxSteps: 14,
  durationMs: 440,
})

function handleSort(col: ColumnConfig) {
  if (!col.sortable)
    return
  cancelRowReveal()
  if (appStore.nodeSortKey === col.key) {
    if (appStore.nodeSortOrder === 'asc') {
      appStore.nodeSortOrder = 'desc'
    }
    else {
      appStore.nodeSortKey = null
      appStore.nodeSortOrder = 'asc'
    }
  }
  else {
    appStore.nodeSortKey = col.key
    appStore.nodeSortOrder = col.key === 'name' ? 'asc' : 'desc'
  }
}

function toggleTagFilter(tag: string) {
  appStore.nodeTagFilter = appStore.nodeTagFilter === tag ? '' : tag
}

const METRIC_WHITESPACE_PATTERN = /\s+/g
const compactMetric = (value: string) => value.replace(METRIC_WHITESPACE_PATTERN, '')
const formatBytes = (bytes: number) => compactMetric(formatBytesWithConfig(bytes, appStore.byteDecimals))
const formatBytesPerSecond = (bytes: number) => compactMetric(formatBytesPerSecondWithConfig(bytes, appStore.byteDecimals))
const formatMetricPair = (used: number, total: number) => `${formatBytes(used)}/${formatBytes(total)}`
const formatUptime = (seconds: number) => formatUptimeWithFormat(seconds, 'hour')

const columnKeys = computed(() => columns.map(c => c.key))

const gridStyle = computed(() => ({
  gridTemplateColumns: columns.map(c => c.width).join(' '),
}))

const offlineOverlayContentStyle = computed(() => {
  const keys = columnKeys.value
  const statusIndex = keys.indexOf('status')
  const regionIndex = keys.indexOf('region')
  const nameIndex = keys.indexOf('name')
  const startColumn = nameIndex !== -1
    ? nameIndex + 2
    : regionIndex !== -1
      ? regionIndex + 2
      : statusIndex === -1 ? 1 : statusIndex + 2
  return { gridColumn: `${startColumn} / -1` }
})

function getFlagSrc(region: string): string {
  return getRegionFlagUrl(region)
}

function hasRegion(region: string | null | undefined): boolean {
  return Boolean(region?.trim())
}

function handleClick(node: NodeData) {
  emit('click', node)
}

function openPingDialog(node: NodeData) {
  emit('pingClick', node)
}

function getMemPercentage(node: NodeData): number {
  return node.mem_total > 0
    ? Math.min(100, Math.max(0, (node.ram ?? 0) / node.mem_total * 100))
    : 0
}

function getDiskPercentage(node: NodeData): number {
  return node.disk_total > 0
    ? Math.min(100, Math.max(0, (node.disk ?? 0) / node.disk_total * 100))
    : 0
}

function getTrafficCycleLabel(node: NodeData): string | null {
  return formatTrafficCycleLabel(
    node.traffic_cycle_mode,
    node.traffic_reset_day,
    node.traffic_cycle_start,
    node.traffic_cycle_end,
    node.traffic_calibrated,
    node.traffic_timezone || appStore.publicSettings?.traffic_default_timezone,
    node.traffic_fixed_days,
  )
}

function freezeLeavingRowRect(element: Element) {
  if (motionReduced.value || isMobileLike)
    return
  const item = element as HTMLElement
  const { offsetHeight, offsetLeft, offsetTop, offsetWidth } = item
  item.style.position = 'absolute'
  item.style.inset = 'auto'
  item.style.top = `${offsetTop}px`
  item.style.left = `${offsetLeft}px`
  item.style.width = `${offsetWidth}px`
  item.style.height = `${offsetHeight}px`
  item.style.pointerEvents = 'none'
}

function clearLeavingRowRect(element: Element) {
  const item = element as HTMLElement
  for (const property of ['position', 'inset', 'top', 'left', 'width', 'height', 'pointer-events'])
    item.style.removeProperty(property)
}

function getRowTransitionStyle(index: number): Record<string, string> {
  return {
    '--node-row-delay': `${Math.min(index, rowStaggerLimit) * rowStaggerMs}ms`,
    '--lnl-rise-delay': `${Math.min(index, 13) * 38}ms`,
  }
}

function showTrafficProgress(node: NodeData): boolean {
  return node.traffic_limit > 0
}

function getTrafficUsedPercentage(node: NodeData): number {
  if (node.traffic_limit <= 0)
    return 0
  const { net_total_up = 0, net_total_down = 0, traffic_limit_type } = node
  let used = 0
  switch (traffic_limit_type) {
    case 'up': used = net_total_up
      break
    case 'down': used = net_total_down
      break
    case 'min': used = Math.min(net_total_up, net_total_down)
      break
    case 'max': used = Math.max(net_total_up, net_total_down)
      break
    case 'sum':
    default:
      used = net_total_up + net_total_down
      break
  }
  return Math.min((used / node.traffic_limit) * 100, 100)
}

function getTrafficUsed(node: NodeData): number {
  const { net_total_up = 0, net_total_down = 0, traffic_limit_type } = node
  switch (traffic_limit_type) {
    case 'up': return net_total_up
    case 'down': return net_total_down
    case 'min': return Math.min(net_total_up, net_total_down)
    case 'max': return Math.max(net_total_up, net_total_down)
    case 'sum':
    default: return net_total_up + net_total_down
  }
}

function formatTrafficPair(node: NodeData): string {
  const limit = showTrafficProgress(node) ? formatBytes(node.traffic_limit) : '∞'
  return `${formatBytes(getTrafficUsed(node))}/${limit}`
}

function formatOfflineTime(node: NodeData): string {
  return formatDateTime(node.time)
}

function getExpiryTags(node: NodeData): PriceTagItem[] {
  const tags: PriceTagItem[] = []
  const lang = appStore.lang
  // 未设置过期时间（expired_at 为 null/空）时不生成任何过期标签
  if (!node.expired_at)
    return tags
  const days = getDaysUntilExpired(node.expired_at)
  const status = getExpireStatus(node.expired_at)
  if (status === 'expired') {
    tags.push({ text: lang === 'zh-CN' ? '已过期' : 'Expired' })
  }
  else if (status === 'long_term') {
    tags.push({ text: lang === 'zh-CN' ? '长期' : 'Long-term' })
  }
  else if (status !== 'none' && days !== null) {
    if (lang === 'zh-CN')
      tags.push({ text: `余 ${days} 天`, prefix: '余 ', highlightValue: String(days), suffix: ' 天' })
    else
      tags.push({ text: `${days} days left`, highlightValue: String(days), suffix: ' days left' })
  }
  return tags
}

function getRecurringCost(node: NodeData) {
  return formatNodeRecurringCost(
    node,
    appStore.nodeCardCurrency,
    exchangeRates.value,
    appStore.billingDisplayPeriod,
    conversionAvailable.value,
  )
}

function getFinanceTooltip(node: NodeData): string {
  const recurring = getRecurringCost(node)
  return formatRecurringCostTooltip(recurring, appStore.billingDisplayPeriod)
}

const needsCurrencyConversion = computed(() => props.nodes.some(node => (
  Number(node.price) > 0 && resolveCurrency(node.currency) !== appStore.nodeCardCurrency
)))

watch(needsCurrencyConversion, (needed) => {
  if (needed)
    void ensureFinanceRates()
}, { immediate: true })

function getRemainingTimeTagClass(node: NodeData): string {
  const status = getExpireStatus(node.expired_at)
  if (status === 'expired')
    return getExpireTextClass(node.expired_at) || 'text-destructive'
  if (node.price === 0)
    return ''
  return getExpireTextClass(node.expired_at)
}

function getCustomTags(node: NodeData): Array<string> {
  return parseTags(node.tags).map(t => t.text)
}
</script>

<template>
  <div class="lnl-list-scroll overflow-x-auto overflow-y-hidden min-w-0 px-2 py-3 -mx-2 -my-3">
    <div class="min-w-fit w-full flex flex-col gap-1">
      <!-- 表头 -->
      <div
        class="lnl-node-list-head grid gap-2 p-2"
        :class="pickSurfaceClass('bg-background/70', 'bg-background/72')"
        :style="gridStyle"
      >
        <div
          v-for="col in columns" :key="col.key"
          class="lnl-node-list-col"
          :class="[
            col.sortable ? 'is-sortable cursor-pointer' : '',
            col.sortable && sortKey === col.key ? 'is-sorted' : '',
            col.key === 'status' ? 'text-center' : 'text-left',
          ]"
          :role="col.sortable ? 'button' : undefined"
          :tabindex="col.sortable ? 0 : undefined"
          :aria-sort="col.sortable ? (sortKey === col.key ? (sortDir === 1 ? 'ascending' : 'descending') : 'none') : undefined"
          :aria-label="col.sortable ? `按${col.label}排序` : undefined"
          @click="handleSort(col)"
          @keydown.enter.prevent="handleSort(col)"
          @keydown.space.prevent="handleSort(col)"
        >
          <span class="lnl-node-list-col-label text-xs text-muted-foreground">
            {{ col.label }}<i v-if="col.sortable" class="lnl-sort-indicator" :class="{ 'is-active': sortKey === col.key, 'is-desc': sortKey === col.key && sortDir === -1 }" aria-hidden="true">{{ sortKey === col.key ? '↑' : '↕' }}</i>
          </span>
        </div>
      </div>

      <TransitionGroup
        :appear="!motionReduced && !shellMorphActive && !props.suppressAppear"
        :css="!motionReduced"
        :move-class="isMobileLike ? MOBILE_NO_MOVE_CLASS : undefined"
        name="node-row-switch"
        tag="div"
        class="relative flex flex-col gap-2"
        @before-leave="freezeLeavingRowRect"
        @leave-cancelled="clearLeavingRowRect"
      >
        <div
          v-for="(node, index) in sortedNodes"
          :key="node.uuid"
          :data-vt-node-row="node.uuid"
          role="link"
          tabindex="0"
          :aria-label="`${node.name} 节点详情`"
          class="lnl-node-row relative flex h-[72px] cursor-pointer flex-col justify-center px-3"
          :class="[pickSurfaceClass('', ''), !node.online && 'is-offline', motionReduced && 'is-motion-reduced', rowRevealActive && 'is-initial-rise']"
          :style="getRowTransitionStyle(index)"
          @click="handleClick(node)"
          @keydown.enter.self="handleClick(node)"
          @keydown.space.prevent.self="handleClick(node)"
        >
          <div class="grid gap-2 items-center" :style="gridStyle">
            <template v-for="col in columns" :key="col.key">
              <!-- 在线状态指示器 -->
              <div v-if="col.key === 'status'" class="flex justify-center">
                <div class="size-2 rounded-full relative" :class="[node.online ? 'bg-emerald-600' : 'bg-red-600']">
                  <div
                    v-if="node.online && !motionReduced"
                    class="animate-ping motion-reduce:animate-none absolute inset-0 rounded-full opacity-50 bg-emerald-600"
                  />
                </div>
              </div>

              <!-- 节点名称 -->
              <div v-else-if="col.key === 'name'" class="min-w-0 space-y-1">
                <div class="flex min-w-0 items-center gap-2 text-[13px] font-semibold">
                  <img :src="getOSImage(node.os)" :alt="getOSName(node.os)" class="size-4 shrink-0">
                  <img
                    v-if="hasRegion(node.region)" :src="getFlagSrc(node.region)"
                    :alt="getRegionDisplayName(node.region)" class="h-[14px] w-5 shrink-0 rounded-[3px] object-cover"
                  >
                  <span class="truncate">{{ node.name }}</span>
                  <span v-if="appStore.isLoggedIn && node.hidden" class="shrink-0 rounded border border-amber-500/35 bg-amber-500/10 px-1 py-0 text-[9px] font-medium text-amber-600 dark:text-amber-400">已隐藏</span>
                </div>
                <div class="flex min-w-0 items-center gap-1.5 overflow-hidden">
                  <button
                    v-for="(tag, tagIndex) in getCustomTags(node).slice(0, 3)" :key="tagIndex" type="button"
                    class="max-w-24 shrink-0 truncate rounded-full border px-1.5 !text-[10px] transition-colors"
                    :class="appStore.nodeTagFilter === tag ? 'border-[var(--lnl-green)] bg-[color-mix(in_srgb,var(--lnl-green)_14%,transparent)] text-[var(--lnl-green)]' : 'border-muted-foreground/15 text-muted-foreground hover:border-[var(--lnl-green)]/45 hover:text-foreground'"
                    @click.stop="toggleTagFilter(tag)"
                  >
                    {{ tag }}
                  </button>
                  <span
                    v-for="(tag, tagIndex) in getExpiryTags(node)" :key="`expiry-${tagIndex}`"
                    class="truncate text-[10px] text-muted-foreground"
                  >
                    <template v-if="tag.highlightValue">
                      <span>{{ tag.prefix }}</span>
                      <span :class="getRemainingTimeTagClass(node)">{{ tag.highlightValue }}</span>
                      <span>{{ tag.suffix }}</span>
                    </template>
                    <template v-else>
                      <span :class="getRemainingTimeTagClass(node)">{{ tag.text }}</span>
                    </template>
                  </span>
                </div>
              </div>

              <!-- 费用周期 -->
              <div
                v-else-if="col.key === 'finance'"
                class="lnl-node-list-finance"
                :class="!node.online && 'opacity-15 grayscale blur-[1px] pointer-events-none select-none'"
              >
                <BillingPeriodPicker
                  variant="list"
                  :text="getRecurringCost(node).text"
                  :tooltip="getFinanceTooltip(node)"
                  :disabled="getRecurringCost(node).oneTime"
                />
              </div>

              <!-- 运行时间 -->
              <div v-else-if="col.key === 'uptime'" class="flex flex-col gap-0.5" :class="!node.online && 'opacity-15 grayscale blur-[1px] pointer-events-none select-none'">
                <span class="text-[10px] text-muted-foreground truncate">
                  {{ formatUptime(node.uptime ?? 0) }}
                </span>
                <NodePingListCell
                  :uuid="node.uuid"
                  :online="node.online"
                  role="button"
                  tabindex="0"
                  class="min-h-6 justify-center rounded-[var(--lnl-radius-control)] focus-visible:outline-2 focus-visible:outline-[color:var(--lnl-green)] focus-visible:outline-offset-1"
                  :aria-label="`${node.name} 延迟/丢包`"
                  @click.stop="openPingDialog(node)"
                  @keydown.enter.stop.prevent="openPingDialog(node)"
                  @keydown.space.stop.prevent="openPingDialog(node)"
                />
              </div>

              <!-- CPU -->
              <div v-else-if="col.key === 'cpu'" class="group" :class="!node.online && 'opacity-15 grayscale blur-[1px] pointer-events-none select-none'">
                <div class="space-y-1">
                  <div class="lnl-metric-swap text-[10px] text-muted-foreground">
                    <span class="lnl-metric-swap-base truncate">
                      {{ (node.cpu ?? 0).toFixed(1) }}%
                    </span>
                    <span class="lnl-metric-swap-hover truncate">
                      {{ (node.load ?? 0).toFixed(2) }}, {{ (node.load5 ?? 0).toFixed(2) }}, {{ (node.load15 ?? 0).toFixed(2) }}
                    </span>
                  </div>
                  <ProgressThin :percentage="node.cpu ?? 0" :status="getStatus(node.cpu ?? 0)" :height="4" />
                </div>
              </div>

              <!-- 内存 -->
              <div v-else-if="col.key === 'mem'" class="group" :class="!node.online && 'opacity-15 grayscale blur-[1px] pointer-events-none select-none'">
                <DataTooltip portal placement="top" class="block" :disabled="!node.swap">
                  <div class="space-y-1">
                    <div class="lnl-metric-swap text-[10px] text-muted-foreground">
                      <span class="lnl-metric-swap-base truncate">
                        {{ getMemPercentage(node).toFixed(1) }}%
                      </span>
                      <span class="lnl-metric-swap-hover truncate">
                        {{ formatMetricPair(node.ram ?? 0, node.mem_total ?? 0) }}
                      </span>
                    </div>
                    <ProgressThin
                      :percentage="getMemPercentage(node)"
                      :status="getStatus(getMemPercentage(node))" :height="4"
                    />
                  </div>
                  <template #content>
                    <div class="flex items-center justify-between gap-3 whitespace-nowrap">
                      <span class="text-muted-foreground">Swap</span>
                      <span>{{ formatBytes(node.swap ?? 0) }}</span>
                    </div>
                  </template>
                </DataTooltip>
              </div>

              <!-- 硬盘 -->
              <div v-else-if="col.key === 'disk'" class="group" :class="!node.online && 'opacity-15 grayscale blur-[1px] pointer-events-none select-none'">
                <div class="space-y-1">
                  <div class="lnl-metric-swap text-[10px] text-muted-foreground">
                    <span class="lnl-metric-swap-base truncate">
                      {{ getDiskPercentage(node).toFixed(1) }}%
                    </span>
                    <span class="lnl-metric-swap-hover truncate">
                      {{ formatMetricPair(node.disk ?? 0, node.disk_total ?? 0) }}
                    </span>
                  </div>
                  <ProgressThin
                    :percentage="getDiskPercentage(node)"
                    :status="getStatus(getDiskPercentage(node))" :height="4"
                  />
                </div>
              </div>

              <!-- 流量 -->
              <div v-else-if="col.key === 'traffic'" class="group" :class="!node.online && 'opacity-15 grayscale blur-[1px] pointer-events-none select-none'">
                <DataTooltip portal placement="top" class="flex items-center gap-2" content-class="mb-1.5">
                  <div class="space-y-1 w-full">
                    <div class="lnl-metric-swap text-[10px] text-muted-foreground">
                      <span class="lnl-metric-swap-base truncate">
                        {{ showTrafficProgress(node) ? `${getTrafficUsedPercentage(node).toFixed(1)}%` : '不限额' }}
                      </span>
                      <span class="lnl-metric-swap-hover truncate">
                        {{ formatTrafficPair(node) }}
                      </span>
                    </div>
                    <TrafficProgress
                      :upload="node.net_total_up ?? 0" :download="node.net_total_down ?? 0"
                      :traffic-limit="node.traffic_limit" :traffic-limit-type="(node.traffic_limit_type || 'sum')"
                      height="4px"
                    />
                  </div>
                  <template #content>
                    <span class="flex flex-row gap-0.5 items-center whitespace-nowrap">
                      <Icon icon="tabler:chevron-up" width="12" height="12" />
                      {{ formatBytes(node.net_total_up ?? 0) }}
                    </span>
                    <span class="flex flex-row gap-0.5 items-center whitespace-nowrap">
                      <Icon icon="tabler:chevron-down" width="12" height="12" />
                      {{ formatBytes(node.net_total_down ?? 0) }}
                    </span>
                    <span class="text-[10px] text-muted-foreground whitespace-nowrap border-t border-border/60 pt-0.5 mt-0.5">
                      计费策略：{{ formatTrafficLimitPolicy(node.traffic_limit_type) }}<template v-if="formatTrafficCycleCountdown(node.traffic_cycle_end, minuteClock)"> · {{ formatTrafficCycleCountdown(node.traffic_cycle_end, minuteClock) }}</template>
                    </span>
                    <span
                      v-if="getTrafficCycleLabel(node)"
                      class="text-[10px] text-muted-foreground whitespace-nowrap"
                    >
                      {{ getTrafficCycleLabel(node) }}
                    </span>
                  </template>
                </DataTooltip>
              </div>

              <!-- 速率 -->
              <div v-else-if="col.key === 'rate'" :class="!node.online && 'opacity-15 grayscale blur-[1px] pointer-events-none select-none'">
                <div class="text-[10px] flex flex-col ">
                  <span class="text-[var(--lnl-green)] flex flex-row gap-1 items-center">
                    <Icon icon="tabler:chevron-up" width="12" height="12" />
                    {{ formatBytesPerSecond(node.net_out ?? 0) }}
                  </span>
                  <span class="text-blue-600 dark:text-sky-400 flex flex-row gap-1 items-center">
                    <Icon icon="tabler:chevron-down" width="12" height="12" />
                    {{ formatBytesPerSecond(node.net_in ?? 0) }}
                  </span>
                </div>
              </div>
            </template>
          </div>

          <div
            v-if="!node.online"
            class="absolute inset-0 z-2 flex items-center rounded-[var(--lnl-radius-inner)] bg-background/12 p-2 pointer-events-none"
            aria-hidden="true"
          >
            <div class="grid gap-2 items-center w-full" :style="gridStyle">
              <div class="flex items-center gap-2 min-w-0" :style="offlineOverlayContentStyle">
                <span class="inline-flex items-center gap-1.5 shrink-0 px-2 py-0.5 rounded-full bg-background/92 border border-border/80 shadow-xs text-[11px] font-medium text-foreground">
                  <span class="size-1.5 rounded-full bg-red-500" />
                  节点离线
                </span>
                <span class="text-xs text-muted-foreground truncate">
                  {{ formatOfflineTime(node) === '-' ? '暂无上报记录' : `最后上报 ${formatOfflineTime(node)}` }}
                </span>
              </div>
            </div>
          </div>
        </div>
      </TransitionGroup>
    </div>
  </div>
</template>

<style scoped>
.lnl-list-scroll {
  -webkit-overflow-scrolling: touch;
  overscroll-behavior-x: contain;
}

.lnl-node-list-head {
  border: 1px solid var(--lnl-line);
  border-radius: var(--lnl-radius-inner);
  background: var(--lnl-surface-inner);
}

.lnl-node-list-col.is-sortable {
  user-select: none;
  border-radius: 6px;
  transition:
    color var(--lnl-motion-fast) ease,
    transform 120ms var(--lnl-ease-out);
}

.lnl-node-list-col.is-sortable:active {
  transform: scale(0.97);
}

.lnl-node-list-col.is-sortable:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--lnl-green) 48%, transparent);
  outline-offset: 2px;
}

@media (hover: hover) and (pointer: fine) {
  .lnl-node-list-col.is-sortable:hover .lnl-node-list-col-label {
    color: var(--foreground);
  }
  .lnl-node-list-col.is-sortable:hover .lnl-sort-indicator {
    opacity: 0.72;
  }
}

.lnl-node-list-col.is-sorted .lnl-node-list-col-label {
  color: var(--lnl-green);
  font-weight: 600;
}

.lnl-node-list-col-label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  transition: color var(--lnl-motion-fast) ease;
}

.lnl-sort-indicator {
  display: inline-block;
  font: 600 10px/1 var(--font-mono);
  font-style: normal;
  opacity: 0.36;
  transition:
    opacity var(--lnl-motion-fast) ease,
    color var(--lnl-motion-fast) ease,
    transform var(--lnl-motion-fast) var(--lnl-ease-out);
}

.lnl-sort-indicator.is-active {
  color: var(--lnl-green);
  opacity: 1;
}

.lnl-sort-indicator.is-desc {
  transform: rotate(180deg);
}

.lnl-metric-swap {
  position: relative;
  display: grid;
  overflow: hidden;
}

.lnl-metric-swap > span {
  grid-area: 1 / 1;
  transition:
    opacity 180ms var(--lnl-ease-out),
    transform 180ms var(--lnl-ease-out);
}

.lnl-metric-swap-hover {
  opacity: 0;
  transform: translate3d(0, 3px, 0);
}

.group:hover .lnl-metric-swap-base {
  opacity: 0;
  transform: translate3d(0, -3px, 0);
}

.group:hover .lnl-metric-swap-hover {
  opacity: 1;
  transform: translate3d(0, 0, 0);
}

.lnl-node-row {
  border: 1px solid var(--lnl-line);
  border-radius: var(--lnl-radius-inner);
  background: var(--lnl-surface-base);
  box-shadow: 0 8px 26px rgb(18 36 30 / 3%);
  font-variant-numeric: tabular-nums;
  transition:
    transform var(--lnl-motion-standard) var(--lnl-ease-out),
    border-color var(--lnl-motion-fast) ease,
    box-shadow var(--lnl-motion-standard) ease,
    background-color var(--lnl-motion-fast) ease,
    opacity var(--lnl-motion-fast) ease;
}

@media (hover: hover) and (pointer: fine) {
  .lnl-node-row:hover {
    border-color: color-mix(in srgb, var(--lnl-green) 42%, var(--lnl-line));
    background: var(--lnl-surface-raised);
    box-shadow: var(--lnl-shadow-card-hover);
    transform: translate3d(0, -2px, 0);
  }
}

.lnl-node-row:active:not(:has(button:active)) {
  transform: scale(0.996);
}

.lnl-node-row:focus-visible {
  border-color: color-mix(in srgb, var(--lnl-green) 52%, var(--lnl-line));
  background: var(--lnl-surface-raised);
  outline: 2px solid color-mix(in srgb, var(--lnl-green) 48%, transparent);
  outline-offset: -2px;
}

.lnl-node-row.is-offline {
  border-color: var(--lnl-offline-border);
}

.lnl-node-list-finance {
  display: grid;
  min-width: 0;
  gap: 2px;
  padding: 7px 9px;
  border: 1px solid color-mix(in srgb, var(--lnl-line) 78%, transparent);
  border-radius: var(--lnl-radius-control);
  background: var(--lnl-surface-inner);
}

.lnl-node-list-finance > span {
  color: var(--muted-foreground);
  font-size: 9px;
}

.lnl-node-list-finance > strong {
  overflow: hidden;
  color: var(--foreground);
  font-size: 11px;
  font-weight: 650;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.lnl-node-row.is-motion-reduced {
  transition: none;
}

.lnl-node-row.is-motion-reduced:hover {
  transform: none;
}

.lnl-node-row.is-initial-rise {
  animation: lnl-row-rise-up 440ms var(--lnl-rise-delay, 0ms) cubic-bezier(0.22, 1, 0.36, 1) both;
}

@keyframes lnl-row-rise-up {
  from {
    opacity: 0;
    transform: translate3d(0, 16px, 0);
  }
  to {
    opacity: 1;
    transform: translate3d(0, 0, 0);
  }
}

.node-row-switch-enter-active,
.node-row-switch-leave-active {
  transition:
    opacity 170ms ease,
    transform 210ms cubic-bezier(0.22, 1, 0.36, 1);
}

.node-row-switch-enter-active {
  transition-delay: var(--node-row-delay, 0ms);
}

.node-row-switch-move {
  transition: transform 210ms cubic-bezier(0.22, 1, 0.36, 1);
}

.node-row-switch-enter-from {
  opacity: 0;
  transform: translate3d(0, 8px, 0) scale(0.992);
}

.node-row-switch-leave-to {
  opacity: 0;
  transform: translate3d(0, -5px, 0) scale(0.996);
}

@media (prefers-reduced-motion: reduce) {
  .lnl-node-row.is-initial-rise {
    animation: none;
  }

  .node-row-switch-enter-active,
  .node-row-switch-leave-active,
  .node-row-switch-move {
    transition: none;
    transition-delay: 0ms;
  }

  .node-row-switch-enter-from,
  .node-row-switch-leave-to {
    opacity: 1;
    transform: none;
  }
}

.lnl-node-row.is-motion-reduced.is-initial-rise {
  animation: none;
}
</style>

<style>
html.dark .lnl-node-row {
  border-color: var(--lnl-line-strong);
  box-shadow: var(--lnl-shadow-card);
}
</style>
