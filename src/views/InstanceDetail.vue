<script setup lang="ts">
import type { CurrencyCode } from '@/utils/financeHelper'
import { Icon } from '@iconify/vue'
import { computed, defineAsyncComponent, nextTick, onBeforeMount, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import DetailChartSkeleton from '@/components/DetailChartSkeleton.vue'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CardX } from '@/components/ui/card-x'
import { DataTooltip } from '@/components/ui/data-tooltip'
import { Empty } from '@/components/ui/empty'
import { useAnnouncer } from '@/composables/useAnnouncer'
import { useBackgroundSurface } from '@/composables/useBackgroundSurface'
import { isEditableElement, isOverlayBlockingShortcuts, useFilteredNodes } from '@/composables/useFilteredNodes'
import { useFinanceRates } from '@/composables/useFinanceRates'
import { useMotionPreference } from '@/composables/useMotionPreference'
import { useAppStore } from '@/stores/app'
import { useNodesStore } from '@/stores/nodes'
import * as financeHelper from '@/utils/financeHelper'
import { getCountryCodeFromRegion } from '@/utils/geoHelper'
import { parseNodeGroups } from '@/utils/groupHelper'
import {
  computeTrafficBurnForecast,
  computeTrafficCycleProgress,
  formatBytesPerSecondWithConfig,
  formatBytesWithConfig,
  formatDateTime,
  formatTrafficCycleCountdown,
  formatTrafficCycleLabel,
  formatTrafficCycleShortBadge,
  formatTrafficLimitPolicy,
  formatUptimeWithFormat,
} from '@/utils/helper'
import { getOSImage, getOSName } from '@/utils/osImageHelper'
import { getRegionDisplayName, getRegionFlagUrl } from '@/utils/regionHelper'
import { getBillingCycleText, getExpireText, getExpireTextClass, hasIPv4, hasIPv6, parseTags } from '@/utils/tagHelper'
import { useVisibleMinuteClock } from '@/utils/visibleMinuteClock'

const EditorialInstanceDetail = defineAsyncComponent(() => import('@/shells/editorial/EditorialInstanceDetail.vue'))
const LoadChart = defineAsyncComponent({
  loader: () => import('@/components/LoadChart.vue'),
  loadingComponent: DetailChartSkeleton,
  delay: 0,
})
const PingChart = defineAsyncComponent({
  loader: () => import('@/components/PingChart.vue'),
  loadingComponent: DetailChartSkeleton,
  delay: 0,
})

const route = useRoute()
const router = useRouter()

const appStore = useAppStore()
const minuteClock = useVisibleMinuteClock()
const { announce } = useAnnouncer()
const { pickSurfaceClass } = useBackgroundSurface()
const { motionReduced } = useMotionPreference()
const nodesStore = useNodesStore()
const { filteredNodes } = useFilteredNodes()
const { rates: exchangeRates, ensureFinanceRates } = useFinanceRates()
const financeBaseCurrency = ref<CurrencyCode>(financeHelper.getStoredFinanceCurrency(appStore.nodeCardCurrency))

const switcherOpen = ref(false)
const switcherQuery = ref('')
const switcherActiveIndex = ref(0)
const switcherRootRef = ref<HTMLElement | null>(null)
const switcherTriggerRef = ref<HTMLButtonElement | null>(null)
const switcherInputRef = ref<HTMLInputElement | null>(null)
const linkCopied = ref(false)
let linkCopiedTimer: number | null = null

watch(() => appStore.nodeCardCurrency, (nextCurrency) => {
  if (!financeHelper.hasStoredFinanceCurrency())
    financeBaseCurrency.value = nextCurrency
})

onBeforeMount(() => {
  if (window.scrollY !== 0)
    window.scrollTo({ top: 0, behavior: 'instant' })
})

const nodeUuid = computed(() => {
  const id = route.params.id
  return Array.isArray(id) ? (id[0] ?? '') : (id ?? '')
})
const data = computed(() => nodesStore.nodesByUuid.get(nodeUuid.value))
const navNodeList = computed(() => filteredNodes.value.some(item => item.uuid === nodeUuid.value) ? filteredNodes.value : nodesStore.nodes)
const nodeIndex = computed(() => navNodeList.value.findIndex(item => item.uuid === nodeUuid.value))
const prevNode = computed(() => nodeIndex.value > 0 ? navNodeList.value[nodeIndex.value - 1] : null)
const nextNode = computed(() => nodeIndex.value >= 0 && nodeIndex.value < navNodeList.value.length - 1 ? navNodeList.value[nodeIndex.value + 1] : null)

const switcherMatches = computed(() => {
  const kw = switcherQuery.value.trim().toLowerCase()
  if (!kw)
    return navNodeList.value
  return navNodeList.value.filter(item =>
    item.name.toLowerCase().includes(kw)
    || (item.region ?? '').toLowerCase().includes(kw)
    || getRegionDisplayName(item.region ?? '').toLowerCase().includes(kw),
  )
})

watch(switcherQuery, () => {
  switcherActiveIndex.value = 0
})

function openSwitcher() {
  switcherOpen.value = true
  switcherQuery.value = ''
  switcherActiveIndex.value = Math.max(0, nodeIndex.value)
  void nextTick(() => {
    switcherInputRef.value?.focus({ preventScroll: true })
  })
}

function closeSwitcher(returnFocus = false) {
  if (!switcherOpen.value)
    return
  switcherOpen.value = false
  switcherQuery.value = ''
  if (returnFocus) {
    void nextTick(() => {
      switcherTriggerRef.value?.focus({ preventScroll: true })
    })
  }
}

function toggleSwitcher() {
  if (switcherOpen.value)
    closeSwitcher(true)
  else
    openSwitcher()
}

function handleSwitcherKeydown(event: KeyboardEvent) {
  const list = switcherMatches.value
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    closeSwitcher(true)
    return
  }
  if (!list.length)
    return
  if (event.key === 'ArrowDown') {
    event.preventDefault()
    switcherActiveIndex.value = (switcherActiveIndex.value + 1) % list.length
  }
  else if (event.key === 'ArrowUp') {
    event.preventDefault()
    switcherActiveIndex.value = (switcherActiveIndex.value - 1 + list.length) % list.length
  }
  else if (event.key === 'Enter') {
    event.preventDefault()
    const target = list[switcherActiveIndex.value] ?? list[0]
    if (target) {
      closeSwitcher(false)
      goToAdjacentNode(target.uuid)
    }
  }
}

function handleSwitcherPointerDown(event: PointerEvent) {
  if (!switcherOpen.value)
    return
  const target = event.target as Node | null
  if (target && switcherRootRef.value && !switcherRootRef.value.contains(target))
    closeSwitcher(false)
}

function goToAdjacentNode(targetUuid?: string | null) {
  if (!targetUuid)
    return
  closeSwitcher(false)
  void router.push({ name: 'instance-detail', params: { id: targetUuid } })
}

async function copyNodeLink(event: MouseEvent) {
  const node = data.value
  if (!node)
    return
  const isDiagnostic = event.shiftKey
  const url = window.location.href
  const text = isDiagnostic
    ? [
        `节点：${node.name}`,
        `地区：${getRegionDisplayName(node.region ?? '') || '-'}`,
        `状态：${node.online ? '在线' : '离线'}`,
        `CPU：${(node.cpu ?? 0).toFixed(1)}%`,
        `内存：${formatBytesWithConfig(node.ram ?? 0, appStore.byteDecimals)} / ${formatBytesWithConfig(node.mem_total ?? 0, appStore.byteDecimals)}`,
        `磁盘：${formatBytesWithConfig(node.disk ?? 0, appStore.byteDecimals)} / ${formatBytesWithConfig(node.disk_total ?? 0, appStore.byteDecimals)}`,
        `运行时间：${formatUptimeWithFormat(node.uptime ?? 0, 'minute')}`,
        `链接：${url}`,
      ].join('\n')
    : url
  try {
    await navigator.clipboard.writeText(text)
    linkCopied.value = true
    const msg = isDiagnostic ? '已复制节点诊断摘要' : '已复制节点链接'
    toast.success(msg)
    announce(msg)
    if (linkCopiedTimer !== null)
      window.clearTimeout(linkCopiedTimer)
    linkCopiedTimer = window.setTimeout(() => {
      linkCopiedTimer = null
      linkCopied.value = false
    }, 1800)
  }
  catch {
    toast.error('复制失败，请手动复制地址栏链接')
  }
}

function handleDetailKeydown(event: KeyboardEvent) {
  if (appStore.isEditorial || event.ctrlKey || event.metaKey || event.altKey)
    return
  if (isEditableElement(event.target))
    return
  if (event.key === 'k' || event.key === 'K') {
    if (switcherOpen.value) {
      event.preventDefault()
      closeSwitcher(true)
      return
    }
    if (isOverlayBlockingShortcuts() || navNodeList.value.length <= 1)
      return
    event.preventDefault()
    openSwitcher()
    return
  }
  if (isOverlayBlockingShortcuts())
    return
  if (event.key === '[' && prevNode.value) {
    event.preventDefault()
    goToAdjacentNode(prevNode.value.uuid)
  }
  else if (event.key === ']' && nextNode.value) {
    event.preventDefault()
    goToAdjacentNode(nextNode.value.uuid)
  }
}

onMounted(() => {
  financeBaseCurrency.value = financeHelper.getStoredFinanceCurrency(appStore.nodeCardCurrency)
  void ensureFinanceRates()
  window.addEventListener('keydown', handleDetailKeydown)
  document.addEventListener('pointerdown', handleSwitcherPointerDown, true)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleDetailKeydown)
  document.removeEventListener('pointerdown', handleSwitcherPointerDown, true)
  if (linkCopiedTimer !== null) {
    window.clearTimeout(linkCopiedTimer)
    linkCopiedTimer = null
  }
})

const formatBytes = (bytes: number) => formatBytesWithConfig(bytes, appStore.byteDecimals)
const formatBytesPerSecond = (bytes: number) => formatBytesPerSecondWithConfig(bytes, appStore.byteDecimals)
const formatUptime = (seconds: number) => formatUptimeWithFormat(seconds, 'minute')

watch(nodeUuid, () => {
  if (window.scrollY !== 0)
    window.scrollTo({ top: 0, behavior: 'instant' })
})

interface InfoItem {
  label: string
  value: string | undefined
  icon?: string
}

interface MetricCard {
  label: string
  value: string
  unit?: string
  icon: string
  valueClass?: string
}

const EXPIRES_IN_SUFFIX_REGEX = /^(\d+)\s*(天|days?)$/i
const CURRENCY_SUFFIX_REGEX = /^(\S.*\S)\s+([A-Z]{3})$/

const resolvedSourceCurrency = computed(() => data.value ? financeHelper.resolveCurrency(data.value.currency) : null)
const rawCurrencyLabel = computed(() => String(data.value?.currency || '').trim().toUpperCase() || 'CNY')

function formatRawCurrencyValue(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0
  return `${safe.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${rawCurrencyLabel.value}`
}

function formatFinanceMetricValue(amountCNY: number, currency: CurrencyCode): string {
  const targetRate = exchangeRates.value[currency] || 1
  const formattedValue = financeHelper.formatFinanceAmount(amountCNY * targetRate, currency)
  return `${formattedValue.symbol}${formattedValue.value} ${formattedValue.currency}`
}

function splitMetricValue(value: string): { value: string, unit?: string } {
  const cycleIndex = value.indexOf(' / ')
  if (cycleIndex > -1) {
    return {
      value: value.slice(0, cycleIndex),
      unit: value.slice(cycleIndex),
    }
  }

  const expiresInMatch = value.match(EXPIRES_IN_SUFFIX_REGEX)
  if (expiresInMatch) {
    return {
      value: expiresInMatch[1] ?? value,
      unit: expiresInMatch[2] ?? undefined,
    }
  }

  const currencyMatch = value.match(CURRENCY_SUFFIX_REGEX)
  if (currencyMatch) {
    return {
      value: currencyMatch[1] ?? value,
      unit: currencyMatch[2] ?? undefined,
    }
  }

  return { value }
}

const nodePriceText = computed(() => {
  if (!data.value)
    return '-'

  const rawPrice = Number(data.value.price)
  if (!Number.isFinite(rawPrice) || rawPrice === 0)
    return appStore.lang === 'zh-CN' ? '未设置' : 'Unset'
  if (rawPrice < 0)
    return appStore.lang === 'zh-CN' ? '免费' : 'Free'

  const formattedPrice = resolvedSourceCurrency.value === null
    ? formatRawCurrencyValue(rawPrice)
    : formatFinanceMetricValue(financeHelper.calculateValueCNY(data.value, exchangeRates.value), financeBaseCurrency.value)
  const billingCycle = Number(data.value.billing_cycle)
  if (billingCycle < 0)
    return `${formattedPrice} / ${appStore.lang === 'zh-CN' ? '一次性' : 'One-time'}`
  if (!Number.isFinite(billingCycle) || billingCycle === 0)
    return formattedPrice

  return `${formattedPrice} / ${getBillingCycleText(data.value.billing_cycle, appStore.lang)}`
})

const monthlyAverageCostText = computed(() => {
  if (!data.value)
    return '-'

  const rawPrice = Number(data.value.price)
  if (rawPrice < 0)
    return appStore.lang === 'zh-CN' ? '免费' : 'Free'
  if (!Number.isFinite(rawPrice) || rawPrice === 0)
    return '-'

  const billingCycle = Number(data.value.billing_cycle)
  if (billingCycle < 0)
    return appStore.lang === 'zh-CN' ? '一次性付费' : 'One-time'
  if (!Number.isFinite(billingCycle) || billingCycle <= 0)
    return appStore.lang === 'zh-CN' ? '不适用' : 'N/A'

  if (resolvedSourceCurrency.value === null)
    return `${formatRawCurrencyValue(rawPrice / billingCycle * 30)} / 月`

  const monthlyAverageCost = financeHelper.calculateMonthlyAverageCostCNY(data.value, exchangeRates.value)
  return `${formatFinanceMetricValue(monthlyAverageCost, financeBaseCurrency.value)} / 月`
})

const hasValidExpiryDate = computed(() => Boolean(data.value?.expired_at && formatDateTime(data.value.expired_at, 'YYYY-MM-DD') !== '-'))

const remainingTimeText = computed(() => {
  if (!hasValidExpiryDate.value || !data.value?.expired_at)
    return '-'

  return getExpireText(data.value.expired_at, appStore.lang)
})

const dailyAverageCostText = computed(() => {
  if (!data.value)
    return '-'

  const rawPrice = Number(data.value.price)
  if (rawPrice < 0)
    return appStore.lang === 'zh-CN' ? '免费' : 'Free'
  if (!Number.isFinite(rawPrice) || rawPrice === 0)
    return '-'

  const billingCycle = Number(data.value.billing_cycle)
  if (!Number.isFinite(billingCycle) || billingCycle <= 0)
    return appStore.lang === 'zh-CN' ? '不适用' : 'N/A'

  if (resolvedSourceCurrency.value === null)
    return `${formatRawCurrencyValue(rawPrice / billingCycle)} / 日`

  const dailyAverageCostCNY = financeHelper.calculateDailyCostCNY(data.value, exchangeRates.value)
  return `${formatFinanceMetricValue(dailyAverageCostCNY, financeBaseCurrency.value)} / 日`
})

const remainingTimeValueClass = computed(() => {
  if (!hasValidExpiryDate.value || !data.value?.expired_at)
    return ''

  return getExpireTextClass(data.value.expired_at)
})

const metricCards = computed<MetricCard[]>(() => {
  if (!data.value)
    return []

  const nodePrice = splitMetricValue(nodePriceText.value)
  const monthlyAverageCost = splitMetricValue(monthlyAverageCostText.value)
  const remainingTime = splitMetricValue(remainingTimeText.value)
  const dailyAverageCost = splitMetricValue(dailyAverageCostText.value)

  return [
    {
      label: '节点价格',
      value: nodePrice.value,
      unit: nodePrice.unit,
      icon: 'tabler:cash',
    },
    {
      label: '月均支出',
      value: monthlyAverageCost.value,
      unit: monthlyAverageCost.unit,
      icon: 'tabler:receipt-2',
    },
    {
      label: '剩余时间',
      value: remainingTime.value,
      unit: remainingTime.unit,
      icon: 'tabler:calendar-dollar',
      valueClass: remainingTimeValueClass.value,
    },
    {
      label: '日均支出',
      value: dailyAverageCost.value,
      unit: dailyAverageCost.unit,
      icon: 'tabler:calendar-dollar',
    },
  ]
})

const liveGpuDetails = computed(() => data.value?.gpu_detailed_info ?? [])
const liveGpuCount = computed(() => (data.value?.gpu_count && data.value.gpu_count > 0) ? data.value.gpu_count : liveGpuDetails.value.length)
const nodeGroups = computed(() => parseNodeGroups(data.value?.group ?? ''))
const nodeTags = computed(() => data.value ? parseTags(data.value.tags).map(tag => tag.text) : [])
const nodeHasIpv4 = computed(() => data.value ? hasIPv4(data.value.ipv4) : false)
const nodeHasIpv6 = computed(() => data.value ? hasIPv6(data.value.ipv6) : false)

async function navigateToHomeToolbar() {
  await router.push('/')
  await nextTick()
  window.setTimeout(() => {
    document.querySelector<HTMLElement>('[data-vt="node-toolbar"]')?.scrollIntoView({
      behavior: motionReduced.value ? 'auto' : 'smooth',
      block: 'start',
    })
  }, 60)
}

function filterByGroup(groupName: string) {
  const trimmed = groupName.trim()
  if (!trimmed)
    return
  appStore.resetNodeFilters()
  appStore.nodeSelectedGroup = trimmed
  void navigateToHomeToolbar()
}

function filterByRegion(region: string) {
  const code = getCountryCodeFromRegion(region) || region.trim()
  if (!code)
    return
  appStore.resetNodeFilters()
  appStore.nodeSelectedGroup = 'all'
  appStore.nodeRegionFilter = code
  void navigateToHomeToolbar()
}

function filterByTag(tag: string) {
  const trimmed = tag.trim()
  if (!trimmed)
    return
  appStore.resetNodeFilters()
  appStore.nodeSelectedGroup = 'all'
  appStore.nodeTagFilter = trimmed
  void navigateToHomeToolbar()
}

const hardwareInfo = computed<InfoItem[]>(() => [
  { label: 'CPU', value: data.value ? `${data.value.cpu_name} (x${data.value.cpu_cores})` : '-', icon: 'icon-park-outline:cpu' },
  { label: '架构', value: data.value?.arch ?? '-', icon: 'icon-park-outline:application-two' },
  { label: '虚拟化', value: data.value?.virtualization ?? '-', icon: 'icon-park-outline:server' },
  { label: 'GPU', value: data.value?.gpu_name || '-', icon: 'icon-park-outline:video-one' },
])

const systemInfo = computed<InfoItem[]>(() => {
  const reportTime = formatDateTime(data.value?.time)
  return [
    { label: '操作系统', value: data.value?.os ?? '-', icon: 'icon-park-outline:computer' },
    { label: '内核版本', value: data.value?.kernel_version ?? '-', icon: 'icon-park-outline:code' },
    { label: '运行时间', value: formatUptime(data.value?.uptime ?? 0), icon: 'icon-park-outline:timer' },
    { label: '最后上报', value: reportTime === '-' ? '暂无上报记录' : reportTime, icon: 'icon-park-outline:time' },
  ]
})

const storageInfo = computed<InfoItem[]>(() => [
  { label: '内存', value: formatBytes(data.value?.mem_total ?? 0), icon: 'icon-park-outline:memory' },
  { label: '内存交换', value: formatBytes(data.value?.swap_total ?? 0), icon: 'icon-park-outline:switch' },
  { label: '硬盘', value: formatBytes(data.value?.disk_total ?? 0), icon: 'icon-park-outline:hard-disk' },
])

const trafficUsed = computed(() => {
  const node = data.value
  if (!node)
    return 0

  const { net_total_up = 0, net_total_down = 0, traffic_limit_type } = node
  switch (traffic_limit_type) {
    case 'up':
      return net_total_up
    case 'down':
      return net_total_down
    case 'min':
      return Math.min(net_total_up, net_total_down)
    case 'max':
      return Math.max(net_total_up, net_total_down)
    case 'sum':
    default:
      return net_total_up + net_total_down
  }
})

const hasTrafficLimit = computed(() => (data.value?.traffic_limit ?? 0) > 0)

const trafficUsedPercentage = computed(() => {
  const trafficLimit = data.value?.traffic_limit ?? 0
  if (trafficLimit <= 0)
    return 0

  return Math.min((trafficUsed.value / trafficLimit) * 100, 100)
})

const trafficUsageText = computed(() => {
  if (!hasTrafficLimit.value)
    return '无限流量'

  return `${formatBytes(trafficUsed.value)} / ${formatBytes(data.value?.traffic_limit ?? 0)}`
})

const trafficProgressStyle = computed(() => ({
  transform: `scaleX(${Math.min(1, Math.max(0, trafficUsedPercentage.value / 100))})`,
}))

const trafficCycleLabel = computed(() =>
  formatTrafficCycleLabel(
    data.value?.traffic_cycle_mode,
    data.value?.traffic_reset_day,
    data.value?.traffic_cycle_start,
    data.value?.traffic_cycle_end,
    data.value?.traffic_calibrated,
    data.value?.traffic_timezone || appStore.publicSettings?.traffic_default_timezone,
    data.value?.traffic_fixed_days,
  ),
)

const trafficCycleBadge = computed(() =>
  formatTrafficCycleShortBadge(data.value?.traffic_cycle_mode),
)

const trafficLimitPolicy = computed(() =>
  formatTrafficLimitPolicy(data.value?.traffic_limit_type),
)

const trafficCycleCountdown = computed(() =>
  formatTrafficCycleCountdown(data.value?.traffic_cycle_end, minuteClock.value),
)

const trafficCycleProgress = computed(() =>
  computeTrafficCycleProgress(data.value?.traffic_cycle_start, data.value?.traffic_cycle_end, minuteClock.value),
)

const trafficForecast = computed(() =>
  computeTrafficBurnForecast(trafficUsedPercentage.value, trafficCycleProgress.value),
)

const publicRemarkText = computed(() => data.value?.public_remark?.trim() ?? '')
</script>

<template>
  <div class="detail-shell-root">
    <EditorialInstanceDetail v-if="appStore.isEditorial" />
    <div v-else class="instance-detail lnl-detail min-h-[calc(100svh-73px)] space-y-5" :class="{ 'is-motion-reduced': motionReduced }">
      <div v-if="!nodesStore.initialized" class="lnl-detail-node-loading px-4" role="status" aria-label="节点详情正在加载">
        <span aria-hidden="true" />
        <span aria-hidden="true" />
        <span aria-hidden="true" />
      </div>

      <div v-else-if="!data" class="p-4">
        <CardX
          class="lnl-panel-motion border-none rounded-md"
          :class="pickSurfaceClass('bg-background/60 hover:bg-background', 'bg-background/50 hover:bg-background backdrop-blur-xs')"
        >
          <Empty description="节点不存在或已被删除">
            <template #extra>
              <Button @click="router.push('/')">
                返回首页
              </Button>
            </template>
          </Empty>
        </CardX>
      </div>

      <template v-else>
        <div class="lnl-detail-hero px-4 flex gap-3 items-center" data-vt="detail-header">
          <Button variant="ghost" size="icon-sm" class="lnl-detail-back-btn group/back bg-background/50 hover:bg-background" aria-label="返回观测总览" @click="router.push('/')">
            <Icon icon="tabler:arrow-left" :width="16" :height="16" class="lnl-detail-back-icon" />
          </Button>
          <h1 class="lnl-detail-title flex min-w-0 gap-2 items-center">
            <img
              v-if="data.region?.trim()"
              :src="getRegionFlagUrl(data.region)" :alt="getRegionDisplayName(data.region)"
              class="size-6 shrink-0"
            >
            <span class="truncate">{{ data.name }}</span>
          </h1>
          <Badge :variant="data.online ? 'default' : 'destructive'" class="lnl-detail-status shrink-0 !rounded-sm gap-1.5">
            <span
              class="size-1.5 rounded-full bg-current motion-reduce:animate-none"
              :class="data.online && !motionReduced ? 'animate-pulse' : ''"
              aria-hidden="true"
            />
            {{ data.online ? '在线' : '离线' }}
          </Badge>
          <Badge v-if="appStore.isLoggedIn && data.hidden" variant="outline" class="shrink-0 border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400">
            已隐藏
          </Badge>
          <Badge v-if="data.auto_renewal" variant="outline" class="shrink-0 border-emerald-500/35 bg-emerald-500/8 text-emerald-700 dark:text-emerald-300">
            自动续费
          </Badge>
          <div class="ml-auto flex shrink-0 items-center gap-1">
            <Button
              variant="ghost" size="icon-sm" class="lnl-detail-nav-btn bg-background/50 hover:bg-background"
              :aria-label="linkCopied ? '已复制节点链接' : '复制节点链接（按住 Shift 复制诊断摘要）'"
              :title="linkCopied ? '已复制' : '复制链接（Shift+点击复制诊断摘要）'"
              @click="copyNodeLink"
            >
              <Icon :icon="linkCopied ? 'tabler:check' : 'tabler:copy'" :width="15" :height="15" />
            </Button>
            <div v-if="prevNode || nextNode" ref="switcherRootRef" class="relative flex items-center gap-1">
              <Button
                variant="ghost" size="icon-sm" class="lnl-detail-nav-btn bg-background/50 hover:bg-background"
                :disabled="!prevNode" :aria-label="prevNode ? `上一节点：${prevNode.name}` : '无上一节点'"
                :title="prevNode ? `${prevNode.name} ([)` : '无上一节点'"
                @click="goToAdjacentNode(prevNode?.uuid)"
              >
                <Icon icon="tabler:chevron-left" :width="16" :height="16" />
              </Button>
              <button
                ref="switcherTriggerRef"
                type="button"
                class="lnl-detail-switcher-pill tabular-nums"
                :aria-expanded="switcherOpen"
                aria-controls="lnl-node-switcher"
                title="快速切换节点 (k)"
                @click="toggleSwitcher"
              >
                {{ nodeIndex + 1 }} / {{ navNodeList.length }}
              </button>
              <Button
                variant="ghost" size="icon-sm" class="lnl-detail-nav-btn bg-background/50 hover:bg-background"
                :disabled="!nextNode" :aria-label="nextNode ? `下一节点：${nextNode.name}` : '无下一节点'"
                :title="nextNode ? `${nextNode.name} (])` : '无下一节点'"
                @click="goToAdjacentNode(nextNode?.uuid)"
              >
                <Icon icon="tabler:chevron-right" :width="16" :height="16" />
              </Button>
              <div
                v-if="switcherOpen"
                id="lnl-node-switcher"
                class="lnl-node-switcher-popover"
                role="dialog"
                aria-label="快速切换节点"
                @keydown="handleSwitcherKeydown"
              >
                <div class="lnl-node-switcher-search">
                  <Icon icon="tabler:search" :width="13" :height="13" aria-hidden="true" />
                  <input
                    ref="switcherInputRef"
                    v-model="switcherQuery"
                    type="search"
                    aria-label="快速切换节点"
                    placeholder="搜索节点名称或地区..."
                  >
                </div>
                <div class="lnl-node-switcher-list" role="listbox">
                  <button
                    v-for="(item, idx) in switcherMatches"
                    :key="item.uuid"
                    type="button"
                    role="option"
                    :aria-selected="item.uuid === nodeUuid"
                    class="lnl-node-switcher-item"
                    :class="{ 'is-active': idx === switcherActiveIndex, 'is-current': item.uuid === nodeUuid }"
                    @mouseenter="switcherActiveIndex = idx"
                    @click="goToAdjacentNode(item.uuid)"
                  >
                    <span class="size-1.5 rounded-full shrink-0" :class="item.online ? 'bg-emerald-500' : 'bg-red-500'" aria-hidden="true" />
                    <span class="truncate flex-1 text-left">{{ item.name }}</span>
                    <small class="shrink-0 opacity-65">{{ getRegionDisplayName(item.region ?? '') }}</small>
                  </button>
                  <div v-if="switcherMatches.length === 0" class="px-2.5 py-3 text-center text-[11px] text-muted-foreground">
                    无匹配节点
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="lnl-detail-vitals px-4 flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
          <span class="lnl-vital-chip">Load {{ (data.load ?? 0).toFixed(2) }} / {{ (data.load5 ?? 0).toFixed(2) }} / {{ (data.load15 ?? 0).toFixed(2) }}</span>
          <span v-if="data.temp > 0" class="lnl-vital-chip">温度 {{ data.temp.toFixed(1) }} °C</span>
          <span class="lnl-vital-chip">TCP {{ data.connections ?? 0 }} · UDP {{ data.connections_udp ?? 0 }}</span>
          <span class="lnl-vital-chip">进程 {{ data.process ?? 0 }}</span>
          <span v-if="nodeHasIpv4" class="lnl-vital-chip is-accent">IPv4</span>
          <span v-if="nodeHasIpv6" class="lnl-vital-chip is-accent">IPv6</span>
          <button
            v-if="data.region?.trim()"
            type="button"
            class="lnl-vital-chip is-clickable gap-1"
            :aria-label="`筛选地区：${getRegionDisplayName(data.region)}`"
            @click="filterByRegion(data.region)"
          >
            <img :src="getRegionFlagUrl(data.region)" alt="" class="h-3 w-4 rounded-[2px] object-cover">
            {{ getRegionDisplayName(data.region) }}
          </button>
          <button
            v-for="(grp, gIdx) in nodeGroups"
            :key="`${grp}-${gIdx}`"
            type="button"
            class="lnl-vital-chip is-clickable"
            @click="filterByGroup(grp)"
          >
            分组：{{ grp }}
          </button>
          <button v-for="(tag, idx) in nodeTags" :key="`${tag}-${idx}`" type="button" class="lnl-vital-chip is-clickable" @click="filterByTag(tag)">
            #{{ tag }}
          </button>
          <span v-if="appStore.isLoggedIn && data.version" class="lnl-vital-chip">Agent {{ data.version }}</span>
        </div>

        <div v-if="publicRemarkText" class="px-4">
          <div class="flex items-start gap-2 rounded-md border border-border/60 bg-background/55 px-3 py-2 text-xs text-muted-foreground">
            <Icon icon="tabler:info-circle" :width="15" :height="15" class="mt-0.5 shrink-0 text-primary" />
            <span class="leading-relaxed">{{ publicRemarkText }}</span>
          </div>
        </div>

        <div class="lnl-detail-metrics px-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <CardX
            v-for="item in metricCards" :key="item.label" hoverable size="small"
            class="lnl-detail-metric lnl-panel-motion group h-full border-none rounded-md"
            :class="pickSurfaceClass('bg-background/60 hover:bg-background', 'bg-background/50 hover:bg-background backdrop-blur-xs')"
            content-class="h-full !p-3"
          >
            <div class="flex h-full min-h-10 md:min-h-18 flex-col justify-between gap-3">
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs font-medium tracking-wider text-muted-foreground">{{ item.label }}</span>
                <Icon
                  :icon="item.icon" :width="20" :height="20"
                  class="text-slate-500/25 transition-colors group-hover:text-slate-500"
                />
              </div>
              <div class="min-w-0 space-y-1">
                <div
                  class="flex min-w-0 items-baseline gap-1 truncate font-semibold leading-none tabular-nums"
                  :class="item.valueClass"
                >
                  <span class="truncate text-base sm:text-2xl">{{ item.value }}</span>
                  <span v-if="item.unit" class="shrink-0 text-[11px] font-medium text-muted-foreground sm:text-xs">
                    {{ item.unit }}
                  </span>
                </div>
              </div>
            </div>
          </CardX>
        </div>

        <div class="lnl-detail-info-grid px-4 gap-4 grid grid-cols-1 lg:grid-cols-2">
          <CardX
            title="硬件信息" size="small" segmented
            class="lnl-detail-panel lnl-panel-motion group h-full border-none rounded-md"
            :class="pickSurfaceClass('bg-background/60 hover:bg-background', 'bg-background/50 hover:bg-background backdrop-blur-xs')"
          >
            <div class="gap-3 grid grid-cols-1 sm:grid-cols-3">
              <div
                v-for="(item, index) in hardwareInfo" :key="item.label"
                class="lnl-detail-field min-w-0 flex flex-col gap-1 rounded-sm bg-slate-500/5 p-2" :class="!index && 'sm:col-span-3'"
              >
                <div class="flex gap-1 items-center text-muted-foreground">
                  <Icon v-if="item.icon" :icon="item.icon" :width="14" :height="14" />
                  <span class="text-xs sm:text-sm">{{ item.label }}</span>
                  <DataTooltip
                    v-if="item.label === 'GPU' && liveGpuDetails.length > 0"
                    portal placement="bottom" content-class="!rounded-xl p-3 w-[min(20rem,calc(100vw-1rem))]"
                  >
                    <button
                      type="button"
                      class="lnl-detail-gpu-badge ml-auto"
                      :aria-label="`查看 ${liveGpuCount} 个 GPU 的实时状态`"
                    >
                      {{ liveGpuCount }} GPU · {{ Math.round((data?.gpu ?? 0) * 10) / 10 }}%
                    </button>
                    <template #content>
                      <div class="space-y-2 text-xs leading-relaxed">
                        <div v-for="(device, gpuIndex) in liveGpuDetails" :key="`${device.name}-${gpuIndex}`" class="lnl-detail-gpu-item">
                          <strong>{{ device.name || `GPU ${gpuIndex + 1}` }}</strong>
                          <span>{{ Math.round(device.utilization * 10) / 10 }}%</span>
                          <span>{{ formatBytes(device.memory_used) }} / {{ formatBytes(device.memory_total) }}</span>
                          <span>{{ device.temperature }} °C</span>
                        </div>
                      </div>
                    </template>
                  </DataTooltip>
                </div>
                <span class="text-xs sm:text-sm break-all">{{ item.value }}</span>
              </div>
            </div>
          </CardX>

          <CardX
            title="系统信息" size="small" segmented
            class="lnl-detail-panel lnl-panel-motion group h-full border-none rounded-md"
            :class="pickSurfaceClass('bg-background/60 hover:bg-background', 'bg-background/50 hover:bg-background backdrop-blur-xs')"
          >
            <div class="gap-3 grid grid-cols-1 sm:grid-cols-2">
              <div
                v-for="item in systemInfo" :key="item.label"
                class="lnl-detail-field min-w-0 flex flex-col gap-1 rounded-sm bg-slate-500/5 p-2"
              >
                <div class="flex gap-1 items-center text-muted-foreground">
                  <Icon v-if="item.icon" :icon="item.icon" :width="14" :height="14" />
                  <span class="text-xs sm:text-sm">{{ item.label }}</span>
                </div>
                <div class="flex min-w-0 gap-2 items-center">
                  <img
                    v-if="item.label === '操作系统'" :src="getOSImage(data.os)" :alt="getOSName(data.os)"
                    class="size-5 shrink-0"
                  >
                  <span class="text-xs sm:text-sm break-all">
                    {{ item.value }}
                  </span>
                </div>
              </div>
            </div>
          </CardX>

          <CardX
            title="存储信息" size="small" segmented
            class="lnl-detail-panel lnl-panel-motion group h-full border-none rounded-md"
            :class="pickSurfaceClass('bg-background/60 hover:bg-background', 'bg-background/50 hover:bg-background backdrop-blur-xs')"
          >
            <div class="gap-3 grid grid-cols-1 sm:grid-cols-3">
              <div
                v-for="item in storageInfo" :key="item.label"
                class="lnl-detail-field min-w-0 flex flex-col gap-1 rounded-sm bg-slate-500/5 p-2"
              >
                <div class="flex gap-1 items-center text-muted-foreground">
                  <Icon v-if="item.icon" :icon="item.icon" :width="14" :height="14" />
                  <span class="text-xs sm:text-sm">{{ item.label }}</span>
                </div>
                <span class="text-xs sm:text-sm break-all">{{ item.value }}</span>
              </div>
            </div>
          </CardX>

          <CardX
            title="网络信息" size="small" segmented
            class="lnl-detail-panel lnl-panel-motion group h-full border-none rounded-md"
            :class="pickSurfaceClass('bg-background/60 hover:bg-background', 'bg-background/50 hover:bg-background backdrop-blur-xs')"
          >
            <div class="gap-3 grid grid-cols-1 sm:grid-cols-2">
              <div class="lnl-detail-field relative min-w-0 overflow-hidden rounded-sm bg-slate-500/5 p-2">
                <div
                  v-if="hasTrafficLimit"
                  class="absolute inset-0 origin-left rounded-sm bg-primary/10 pointer-events-none transition-transform duration-300 ease-out motion-reduce:transition-none"
                  :style="trafficProgressStyle"
                />
                <div class="relative flex flex-col gap-1.5">
                  <div class="flex flex-wrap gap-1 items-center text-muted-foreground">
                    <Icon icon="icon-park-outline:transfer-data" :width="14" :height="14" />
                    <span class="text-xs sm:text-sm">总流量</span>
                    <span
                      v-if="trafficCycleBadge"
                      :title="trafficCycleLabel || undefined"
                      class="px-1.5 py-0.5 rounded-sm bg-background/70 border border-border/60 text-[10px] font-medium text-foreground/80"
                    >
                      {{ trafficCycleBadge }}
                    </span>
                    <span
                      v-if="data?.traffic_calibrated"
                      class="px-1.5 py-0.5 rounded-sm bg-primary/10 border border-primary/25 text-[10px] font-medium text-primary"
                    >
                      已校准
                    </span>
                    <div class="hidden sm:block flex-1" />
                    <span
                      class="hidden sm:block text-[11px] font-medium text-foreground/70"
                      :title="trafficCycleLabel || undefined"
                    >{{
                      formatBytes(data?.net_total_up ?? 0) }} / {{ formatBytes(data?.net_total_down ?? 0) }}</span>
                  </div>
                  <span class="text-xs sm:text-sm break-all">
                    {{ trafficUsageText }}
                  </span>
                  <span class="sm:hidden text-[10px] text-muted-foreground tabular-nums">
                    ↑ {{ formatBytes(data?.net_total_up ?? 0) }} · ↓ {{ formatBytes(data?.net_total_down ?? 0) }}
                  </span>
                  <span class="text-[10px] text-muted-foreground truncate">
                    策略：{{ trafficLimitPolicy }}<template v-if="trafficCycleCountdown"> · {{ trafficCycleCountdown }}</template>
                  </span>
                  <span v-if="trafficCycleLabel" class="text-[10px] text-muted-foreground truncate">
                    {{ trafficCycleLabel }}
                  </span>
                  <span v-if="trafficForecast" class="text-[10px] truncate" :class="trafficForecast.level === 'danger' ? 'text-red-500' : trafficForecast.level === 'warn' ? 'text-amber-500' : 'text-muted-foreground'">
                    {{ trafficForecast.label }}
                  </span>
                  <div v-if="trafficCycleProgress !== null" class="mt-0.5 h-1 w-full overflow-hidden rounded-full bg-slate-500/15" :title="`周期已推进 ${trafficCycleProgress}%`">
                    <div class="h-full w-full origin-left rounded-full bg-primary/55 transition-transform duration-300 ease-out motion-reduce:transition-none" :style="{ transform: `scaleX(${Math.min(1, Math.max(0, trafficCycleProgress / 100))})` }" />
                  </div>
                </div>
              </div>
              <div class="lnl-detail-field min-w-0 flex flex-col gap-1 rounded-sm bg-slate-500/5 p-2">
                <div class="flex gap-1 items-center text-muted-foreground">
                  <Icon icon="icon-park-outline:dashboard-one" :width="14" :height="14" />
                  <span class="text-xs sm:text-sm">网络速率</span>
                </div>
                <span class="text-xs sm:text-sm break-all flex flex-row flex-wrap items-center gap-1">
                  <Icon icon="tabler:chevron-up" width="12" height="12" />
                  {{ formatBytesPerSecond(data?.net_out ?? 0) }}
                  <span class="px-0.5" />
                  <Icon icon="tabler:chevron-down" width="12" height="12" />
                  {{ formatBytesPerSecond(data?.net_in ?? 0) }}
                </span>
              </div>
            </div>
          </CardX>
        </div>

        <section class="lnl-detail-chart-section mx-4" aria-labelledby="resource-history-title">
          <header class="lnl-detail-chart-heading">
            <span class="lnl-detail-chart-index">01</span>
            <div>
              <h2 id="resource-history-title">
                资源与系统记录
              </h2>
              <p>CPU、内存、磁盘、网络与进程历史</p>
            </div>
          </header>
          <LoadChart :uuid="data.uuid" class="lnl-detail-chart" data-kind="resource" />
        </section>
        <section class="lnl-detail-chart-section mx-4" aria-labelledby="network-history-title">
          <header class="lnl-detail-chart-heading">
            <span class="lnl-detail-chart-index">02</span>
            <div>
              <h2 id="network-history-title">
                网络质量记录
              </h2>
              <p>探测延迟、抖动与丢包趋势</p>
            </div>
          </header>
          <PingChart :uuid="data.uuid" class="lnl-detail-chart" data-kind="ping" />
        </section>
      </template>
    </div>
  </div>
</template>

<style scoped>
.lnl-detail-back-icon {
  transition: transform 150ms var(--lnl-ease-out);
}

@media (hover: hover) and (pointer: fine) {
  .group\/back:hover .lnl-detail-back-icon {
    transform: translateX(-2px);
  }
}

@media (pointer: coarse) {
  .lnl-detail-back-btn,
  .lnl-detail-nav-btn,
  .lnl-detail-switcher-pill {
    min-width: 44px;
    min-height: 44px;
  }
}

.lnl-detail-switcher-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 28px;
  padding: 0 9px;
  border: 1px solid var(--lnl-line);
  border-radius: 999px;
  background: color-mix(in srgb, var(--lnl-surface-inner) 86%, transparent);
  color: var(--muted-foreground);
  font: 600 11px/1 var(--font-num);
  cursor: pointer;
  transition:
    color 140ms var(--lnl-ease-out),
    border-color 140ms var(--lnl-ease-out),
    background-color 140ms var(--lnl-ease-out);
}

.lnl-detail-switcher-pill:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--lnl-green) 52%, transparent);
  outline-offset: 2px;
}

@media (hover: hover) and (pointer: fine) {
  .lnl-detail-switcher-pill:hover {
    border-color: color-mix(in srgb, var(--lnl-green) 42%, var(--lnl-line));
    color: var(--lnl-green);
  }
}

.lnl-node-switcher-popover {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  z-index: var(--lnl-z-dropdown, 105);
  width: min(296px, calc(100vw - 24px));
  padding: 8px;
  border: 1px solid color-mix(in srgb, var(--lnl-green) 28%, var(--lnl-line));
  border-radius: var(--lnl-radius-card);
  background: var(--popover);
  box-shadow: var(--lnl-shadow-card-hover);
  color: var(--popover-foreground);
}

.lnl-node-switcher-search {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  margin-bottom: 6px;
  border: 1px solid var(--lnl-line);
  border-radius: var(--lnl-radius-control);
  background: var(--lnl-surface-inner);
  color: var(--muted-foreground);
}

.lnl-node-switcher-search input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--foreground);
  font-size: 12px;
}

.lnl-node-switcher-list {
  display: grid;
  max-height: 240px;
  gap: 2px;
  overflow-y: auto;
}

.lnl-node-switcher-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 7px 9px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--foreground);
  font-size: 12px;
  cursor: pointer;
}

.lnl-node-switcher-item.is-active {
  background: color-mix(in srgb, var(--lnl-green) 11%, transparent);
}

.lnl-node-switcher-item.is-current {
  color: var(--lnl-green);
  font-weight: 600;
}

.lnl-detail.is-motion-reduced .lnl-detail-back-icon,
.lnl-detail.is-motion-reduced .lnl-detail-metric {
  transition: none;
  transform: none;
}

@media (prefers-reduced-motion: reduce) {
  .lnl-detail-back-icon,
  .lnl-detail-metric {
    transition: none;
    transform: none;
  }
}

.lnl-detail-gpu-badge {
  position: relative;
  min-height: 20px;
  flex: none;
  padding: 0 7px;
  border: 1px solid color-mix(in srgb, var(--lnl-green) 24%, var(--lnl-line));
  border-radius: 999px;
  color: var(--lnl-green);
  background: color-mix(in srgb, var(--lnl-green) 8%, transparent);
  font: 600 10px/18px var(--font-mono);
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition:
    background-color 140ms ease,
    border-color 140ms ease,
    transform 120ms var(--lnl-ease-out);
}

.lnl-detail-gpu-badge::after {
  content: '';
  position: absolute;
  inset: -6px -4px;
}

@media (hover: hover) and (pointer: fine) {
  .lnl-detail-gpu-badge:hover {
    border-color: color-mix(in srgb, var(--lnl-green) 42%, var(--lnl-line));
    background: color-mix(in srgb, var(--lnl-green) 13%, transparent);
  }
}

.lnl-detail-gpu-badge:active {
  transform: scale(0.96);
}

.lnl-detail.is-motion-reduced .lnl-detail-gpu-badge {
  transition: none;
  transform: none;
}

@media (prefers-reduced-motion: reduce) {
  .lnl-detail-gpu-badge {
    transition: none;
    transform: none;
  }
}

.lnl-detail-gpu-badge:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--lnl-green) 46%, transparent);
  outline-offset: 1px;
}

.lnl-detail-gpu-item {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 2px 10px;
  padding-top: 7px;
  border-top: 1px solid var(--lnl-line);
}

.lnl-detail-gpu-item:first-child {
  padding-top: 0;
  border-top: 0;
}

.lnl-detail-gpu-item strong {
  grid-column: 1 / -1;
}

.lnl-detail-gpu-item span {
  color: var(--muted-foreground);
  font-variant-numeric: tabular-nums;
}

.lnl-vital-chip {
  display: inline-flex;
  align-items: center;
  padding: 3px 9px;
  border: 1px solid color-mix(in srgb, var(--lnl-line) 82%, transparent);
  border-radius: 999px;
  background: var(--lnl-surface-inner);
  color: var(--muted-foreground);
  font-variant-numeric: tabular-nums;
}

.lnl-vital-chip.is-accent {
  border-color: color-mix(in srgb, var(--lnl-green) 36%, var(--lnl-line));
  color: var(--lnl-green);
}

.lnl-vital-chip.is-clickable {
  cursor: pointer;
  transition:
    color 140ms var(--lnl-ease-out),
    border-color 140ms var(--lnl-ease-out);
}

.lnl-vital-chip.is-clickable:hover {
  border-color: color-mix(in srgb, var(--lnl-green) 48%, var(--lnl-line));
  color: var(--foreground);
}

.lnl-detail-node-loading {
  display: grid;
  min-height: calc(100svh - 73px);
  grid-template-rows: 88px 180px minmax(420px, 1fr);
  gap: 1.25rem;
}

.lnl-detail-node-loading span {
  border: 1px solid color-mix(in srgb, var(--lnl-line) 82%, transparent);
  border-radius: var(--lnl-radius-card);
  background: linear-gradient(
    90deg,
    color-mix(in srgb, var(--background) 94%, var(--lnl-surface)) 0%,
    color-mix(in srgb, var(--lnl-green) 7%, var(--lnl-surface)) 50%,
    color-mix(in srgb, var(--background) 94%, var(--lnl-surface)) 100%
  );
  background-size: 200% 100%;
  animation: lnl-detail-shimmer 1.8s ease-in-out infinite;
}

@keyframes lnl-detail-shimmer {
  0% {
    background-position: 200% 0;
  }
  100% {
    background-position: -200% 0;
  }
}

.lnl-detail.is-motion-reduced .lnl-detail-node-loading span {
  animation: none;
}

@media (max-width: 640px) {
  .lnl-detail-node-loading {
    min-height: calc(100dvh - 64px);
    grid-template-rows: 72px 220px minmax(360px, 1fr);
    gap: 0.75rem;
  }
}
</style>
