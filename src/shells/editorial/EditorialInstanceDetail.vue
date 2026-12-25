<script setup lang="ts">
import type { CurrencyCode } from '@/utils/financeHelper'
import { Icon } from '@iconify/vue'
import { computed, defineAsyncComponent, nextTick, onBeforeMount, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toast } from 'vue-sonner'
import DetailChartSkeleton from '@/components/DetailChartSkeleton.vue'
import { DataTooltip } from '@/components/ui/data-tooltip'
import { Empty } from '@/components/ui/empty'
import { useAnnouncer } from '@/composables/useAnnouncer'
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
const nodesStore = useNodesStore()
const { announce } = useAnnouncer()
const { filteredNodes } = useFilteredNodes()
const { motionReduced } = useMotionPreference()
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

function goToAdjacentNode(targetUuid?: string | null) {
  if (!targetUuid)
    return
  closeSwitcher(false)
  void router.push({ name: 'instance-detail', params: { id: targetUuid } })
}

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

const nodeUuid = computed(() => {
  const id = route.params.id
  return Array.isArray(id) ? (id[0] ?? '') : (id ?? '')
})
const data = computed(() => nodesStore.nodesByUuid.get(nodeUuid.value))
const navNodeList = computed(() => filteredNodes.value.some(item => item.uuid === nodeUuid.value) ? filteredNodes.value : nodesStore.nodes)
const nodeIndex = computed(() => navNodeList.value.findIndex(item => item.uuid === nodeUuid.value))
const prevNode = computed(() => nodeIndex.value > 0 ? navNodeList.value[nodeIndex.value - 1] : null)
const nextNode = computed(() => nodeIndex.value >= 0 && nodeIndex.value < navNodeList.value.length - 1 ? navNodeList.value[nodeIndex.value + 1] : null)
const nodeGroups = computed(() => parseNodeGroups(data.value?.group ?? ''))
const nodeTags = computed(() => data.value ? parseTags(data.value.tags).map(tag => tag.text) : [])
const nodeHasIpv4 = computed(() => data.value ? hasIPv4(data.value.ipv4) : false)
const nodeHasIpv6 = computed(() => data.value ? hasIPv6(data.value.ipv6) : false)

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
  if (event.ctrlKey || event.metaKey || event.altKey)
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

const liveGpuDetails = computed(() => data.value?.gpu_detailed_info ?? [])
const liveGpuCount = computed(() => data.value?.gpu_count || liveGpuDetails.value.length)
const publicRemarkText = computed(() => data.value?.public_remark?.trim() ?? '')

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
    return `${formattedPrice} / 一次性`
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
    return formatRawCurrencyValue(rawPrice / billingCycle * 30)
  return formatFinanceMetricValue(financeHelper.calculateMonthlyAverageCostCNY(data.value, exchangeRates.value), financeBaseCurrency.value)
})

const dailyAverageCostSub = computed(() => {
  if (!data.value)
    return ''
  const rawPrice = Number(data.value.price)
  const billingCycle = Number(data.value.billing_cycle)
  if (!Number.isFinite(rawPrice) || rawPrice <= 0 || !Number.isFinite(billingCycle) || billingCycle <= 0)
    return ''
  if (resolvedSourceCurrency.value === null)
    return `日均 ${formatRawCurrencyValue(rawPrice / billingCycle)}`
  return `日均 ${formatFinanceMetricValue(financeHelper.calculateDailyCostCNY(data.value, exchangeRates.value), financeBaseCurrency.value)}`
})

const hasValidExpiryDate = computed(() => Boolean(data.value?.expired_at && formatDateTime(data.value.expired_at, 'YYYY-MM-DD') !== '-'))

const expiredAtText = computed(() => {
  if (!hasValidExpiryDate.value || !data.value?.expired_at)
    return '长期有效'
  return getExpireText(data.value.expired_at, appStore.lang)
})

const expiredAtClass = computed(() => {
  if (!hasValidExpiryDate.value || !data.value?.expired_at)
    return ''
  return getExpireTextClass(data.value.expired_at)
})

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

const totalTrafficUsed = computed(() => {
  if (!data.value)
    return 0
  const up = data.value.net_total_up ?? 0
  const down = data.value.net_total_down ?? 0
  switch (data.value.traffic_limit_type) {
    case 'up': return up
    case 'down': return down
    case 'min': return Math.min(up, down)
    case 'max': return Math.max(up, down)
    default: return up + down
  }
})

const trafficSummaryText = computed(() => {
  if (!data.value)
    return '-'
  const used = formatBytes(totalTrafficUsed.value)
  if (data.value.traffic_limit > 0)
    return `${used} / ${formatBytes(data.value.traffic_limit)}`
  return `${used} / 无限制`
})

const trafficUsedPercent = computed(() => {
  const limit = data.value?.traffic_limit ?? 0
  if (limit <= 0)
    return 0
  return Math.min(100, (totalTrafficUsed.value / limit) * 100)
})

const trafficForecast = computed(() =>
  computeTrafficBurnForecast(trafficUsedPercent.value, trafficCycleProgress.value),
)

const lastReportText = computed(() => {
  const formatted = formatDateTime(data.value?.time)
  return formatted === '-' ? '暂无上报记录' : formatted
})
</script>

<template>
  <div class="ed-detail mx-auto max-w-[1520px]" :class="{ 'is-motion-reduced': motionReduced }">
    <div class="ed-detail-crumb flex flex-wrap items-center justify-between gap-2">
      <button type="button" class="ed-back-btn" @click="router.push('/')">
        <Icon icon="tabler:arrow-left" :width="15" :height="15" />
        <span>返回观测总览</span>
      </button>
      <div class="flex flex-wrap items-center gap-1.5">
        <button
          v-if="data"
          type="button"
          class="ed-back-btn"
          :aria-label="linkCopied ? '已复制节点链接' : '复制节点链接（按住 Shift 复制诊断摘要）'"
          :title="linkCopied ? '已复制' : '复制链接（Shift+点击复制诊断摘要）'"
          @click="copyNodeLink"
        >
          <Icon :icon="linkCopied ? 'tabler:check' : 'tabler:copy'" :width="14" :height="14" />
          <span class="hidden sm:inline">{{ linkCopied ? '已复制' : '复制链接' }}</span>
        </button>
        <div v-if="prevNode || nextNode" ref="switcherRootRef" class="relative flex items-center gap-1.5">
          <button
            type="button" class="ed-back-btn"
            :disabled="!prevNode"
            :aria-label="prevNode ? `上一节点：${prevNode.name}` : '无上一节点'"
            :title="prevNode ? `${prevNode.name} ([)` : '无上一节点'"
            @click="goToAdjacentNode(prevNode?.uuid)"
          >
            <Icon icon="tabler:chevron-left" :width="14" :height="14" />
            <span class="hidden sm:inline">上一节点</span>
          </button>
          <button
            ref="switcherTriggerRef"
            type="button"
            class="ed-switcher-pill tabular-nums"
            :aria-expanded="switcherOpen"
            aria-controls="lnl-node-switcher"
            title="快速切换节点 (k)"
            @click="toggleSwitcher"
          >
            {{ nodeIndex + 1 }} / {{ navNodeList.length }}
          </button>
          <button
            type="button" class="ed-back-btn is-next"
            :disabled="!nextNode"
            :aria-label="nextNode ? `下一节点：${nextNode.name}` : '无下一节点'"
            :title="nextNode ? `${nextNode.name} (])` : '无下一节点'"
            @click="goToAdjacentNode(nextNode?.uuid)"
          >
            <span class="hidden sm:inline">下一节点</span>
            <Icon icon="tabler:chevron-right" :width="14" :height="14" />
          </button>
          <div
            v-if="switcherOpen"
            id="lnl-node-switcher"
            class="ed-switcher-popover"
            role="dialog"
            aria-label="快速切换节点"
            @keydown="handleSwitcherKeydown"
          >
            <div class="ed-switcher-search">
              <Icon icon="tabler:search" :width="13" :height="13" aria-hidden="true" />
              <input
                ref="switcherInputRef"
                v-model="switcherQuery"
                type="search"
                aria-label="快速切换节点"
                placeholder="搜索节点名称或地区..."
              >
            </div>
            <div class="ed-switcher-list" role="listbox">
              <button
                v-for="(item, idx) in switcherMatches"
                :key="item.uuid"
                type="button"
                role="option"
                :aria-selected="item.uuid === nodeUuid"
                class="ed-switcher-item"
                :class="{ 'is-active': idx === switcherActiveIndex, 'is-current': item.uuid === nodeUuid }"
                @mouseenter="switcherActiveIndex = idx"
                @click="goToAdjacentNode(item.uuid)"
              >
                <span class="ed-switcher-dot" :class="item.online ? 'is-online' : 'is-offline'" aria-hidden="true" />
                <span class="truncate flex-1 text-left">{{ item.name }}</span>
                <small class="shrink-0 opacity-65">{{ getRegionDisplayName(item.region ?? '') }}</small>
              </button>
              <div v-if="switcherMatches.length === 0" class="px-2.5 py-3 text-center text-[11px] text-[var(--ed-muted)]">
                无匹配节点
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div v-if="!nodesStore.initialized" class="ed-detail-loading" role="status" aria-label="正在载入节点详细指标">
      <span aria-hidden="true" />
      <span aria-hidden="true" />
      <span aria-hidden="true" />
    </div>

    <div v-else-if="!data" class="ed-detail-empty">
      <Empty description="节点不存在或已被移除">
        <template #extra>
          <button type="button" class="ed-empty-btn" @click="router.push('/')">
            返回首页
          </button>
        </template>
      </Empty>
    </div>

    <template v-else>
      <header class="ed-detail-head" data-vt="detail-header">
        <div class="ed-detail-title-group">
          <div class="ed-detail-badges">
            <button
              v-if="data.region?.trim()"
              type="button"
              class="ed-cycle-pill is-clickable inline-flex items-center gap-1.5"
              :aria-label="`筛选地区：${getRegionDisplayName(data.region)}`"
              @click="filterByRegion(data.region)"
            >
              <img
                :src="getRegionFlagUrl(data.region)"
                :alt="getRegionDisplayName(data.region)"
                class="h-3.5 w-4.5 rounded-[2px] object-cover"
              >
              <span>{{ getRegionDisplayName(data.region) }}</span>
            </button>
            <span v-else>{{ getRegionDisplayName(data.region) }}</span>
            <span class="ed-detail-dot">·</span>
            <span class="ed-detail-pill" :class="data.online ? 'is-online' : 'is-offline'">
              <i aria-hidden="true" />
              {{ data.online ? '在线' : '离线' }}
            </span>
            <span v-if="appStore.isLoggedIn && data.hidden" class="ed-cycle-pill">已隐藏</span>
            <span v-if="data.auto_renewal" class="ed-cycle-pill">自动续费</span>
            <span v-if="nodeHasIpv4" class="ed-cycle-pill">IPv4</span>
            <span v-if="nodeHasIpv6" class="ed-cycle-pill">IPv6</span>
          </div>
          <h1 class="ed-serif">
            {{ data.name }}
          </h1>
          <div class="flex flex-wrap items-center gap-1.5 text-[11.5px] text-[var(--ed-muted)] tabular-nums">
            <span v-if="data.temp > 0">温度 {{ data.temp.toFixed(1) }} °C</span>
            <span>TCP {{ data.connections ?? 0 }} · UDP {{ data.connections_udp ?? 0 }}</span>
            <span>· 进程 {{ data.process ?? 0 }}</span>
            <button
              v-for="(grp, gIdx) in nodeGroups"
              :key="`${grp}-${gIdx}`"
              type="button"
              class="ed-cycle-pill is-clickable"
              @click="filterByGroup(grp)"
            >
              分组：{{ grp }}
            </button>
            <button v-for="(tag, idx) in nodeTags" :key="`${tag}-${idx}`" type="button" class="ed-cycle-pill is-clickable" @click="filterByTag(tag)">
              #{{ tag }}
            </button>
            <span v-if="appStore.isLoggedIn && data.version" class="ed-cycle-pill">Agent {{ data.version }}</span>
          </div>
          <p v-if="publicRemarkText" class="ed-detail-remark">
            {{ publicRemarkText }}
          </p>
        </div>

        <div class="ed-detail-uptime">
          <span>持续运行时间</span>
          <strong class="ed-serif">{{ formatUptime(data.uptime ?? 0) }}</strong>
          <small>最近心跳 {{ lastReportText }}</small>
        </div>
      </header>

      <!-- Top 4 Editorial Summary Cells -->
      <section class="ed-spec-strip">
        <div class="ed-spec-cell">
          <span>节点费用</span>
          <strong>{{ nodePriceText }}</strong>
        </div>
        <div class="ed-spec-cell">
          <span>月均折算</span>
          <strong>{{ monthlyAverageCostText }}</strong>
          <small v-if="dailyAverageCostSub">{{ dailyAverageCostSub }}</small>
        </div>
        <div class="ed-spec-cell">
          <span>到期时间</span>
          <strong :class="expiredAtClass">{{ expiredAtText }}</strong>
        </div>
        <div class="ed-spec-cell">
          <span>当前负载</span>
          <strong>{{ (data.load ?? 0).toFixed(2) }} / {{ (data.load5 ?? 0).toFixed(2) }} / {{ (data.load15 ?? 0).toFixed(2) }}</strong>
        </div>
      </section>

      <!-- Detailed Specification Grid -->
      <section class="ed-spec-panels">
        <article class="ed-spec-card">
          <h2>硬件配置</h2>
          <dl>
            <div>
              <dt>CPU</dt>
              <dd>{{ data.cpu_name || '-' }} ({{ data.cpu_cores }} 核 · {{ data.arch }})</dd>
            </div>
            <div>
              <dt>虚拟化</dt>
              <dd>{{ data.virtualization || '-' }}</dd>
            </div>
            <div>
              <dt>GPU</dt>
              <dd class="flex flex-wrap items-center gap-2">
                <span>{{ data.gpu_name || (liveGpuCount > 0 ? 'GPU 加速器' : '-') }}</span>
                <DataTooltip
                  v-if="liveGpuDetails.length > 0"
                  portal
                  placement="bottom"
                  content-class="!rounded-xl p-3 w-[min(20rem,calc(100vw-1rem))]"
                >
                  <button type="button" class="ed-gpu-chip" :aria-label="`查看 ${liveGpuCount} 个 GPU 的实时状态`">
                    {{ liveGpuCount }} GPU · {{ Math.round((data.gpu ?? 0) * 10) / 10 }}%
                  </button>
                  <template #content>
                    <div class="space-y-2 text-xs leading-relaxed">
                      <div v-for="(device, idx) in liveGpuDetails" :key="`${device.name}-${idx}`" class="flex flex-col gap-0.5 border-t border-border/50 pt-1.5 first:border-t-0 first:pt-0">
                        <div class="flex justify-between gap-3">
                          <strong>{{ device.name || `GPU ${idx + 1}` }}</strong>
                          <span>{{ Math.round(device.utilization * 10) / 10 }}% · {{ device.temperature }}°C</span>
                        </div>
                        <span class="text-[11px] text-muted-foreground">{{ formatBytes(device.memory_used) }} / {{ formatBytes(device.memory_total) }}</span>
                      </div>
                    </div>
                  </template>
                </DataTooltip>
              </dd>
            </div>
          </dl>
        </article>

        <article class="ed-spec-card">
          <h2>系统与网络账本</h2>
          <dl>
            <div>
              <dt>操作系统</dt>
              <dd class="flex items-center gap-2">
                <img v-if="data.os" :src="getOSImage(data.os)" :alt="getOSName(data.os)" class="size-4 object-contain">
                <span>{{ data.os }} ({{ data.kernel_version || '-' }})</span>
              </dd>
            </div>
            <div>
              <dt>内存 / 磁盘</dt>
              <dd>
                {{ formatBytes(data.mem_total) }} RAM
                <template v-if="data.swap_total > 0">
                  · {{ formatBytes(data.swap_total) }} Swap
                </template>
                · {{ formatBytes(data.disk_total) }} Disk
              </dd>
            </div>
            <div>
              <dt>总流量与账本</dt>
              <dd class="grid gap-1.5">
                <div class="flex flex-wrap items-center gap-2">
                  <span>{{ trafficSummaryText }}</span>
                  <span v-if="trafficCycleBadge" class="ed-cycle-pill">{{ trafficCycleBadge }}</span>
                  <span v-if="data.traffic_calibrated" class="ed-cycle-pill">已校准</span>
                </div>
                <small class="text-[11.5px] text-[var(--ed-muted)] tabular-nums">
                  ↑ {{ formatBytes(data.net_total_up ?? 0) }} · ↓ {{ formatBytes(data.net_total_down ?? 0) }}
                </small>
                <small class="text-[11.5px] text-[var(--ed-muted)]">
                  策略：{{ trafficLimitPolicy }}<template v-if="trafficCycleCountdown"> · {{ trafficCycleCountdown }}</template><template v-if="trafficCycleLabel"> · {{ trafficCycleLabel }}</template><template v-if="trafficForecast"> · {{ trafficForecast.label }}</template>
                </small>
                <div v-if="trafficCycleProgress !== null" class="ed-cycle-progress" :title="`周期已推进 ${trafficCycleProgress}%`">
                  <span :style="{ transform: `scaleX(${Math.min(1, Math.max(0, trafficCycleProgress / 100))})` }" />
                </div>
              </dd>
            </div>
            <div>
              <dt>当前网络速率</dt>
              <dd>↑ {{ formatBytesPerSecond(data.net_out ?? 0) }} · ↓ {{ formatBytesPerSecond(data.net_in ?? 0) }}</dd>
            </div>
          </dl>
        </article>
      </section>

      <!-- Charts -->
      <section class="ed-chart-section" aria-labelledby="ed-resource-history">
        <header class="ed-section-head">
          <span>01 / SYSTEM METRICS</span>
          <h2 id="ed-resource-history" class="ed-serif">
            资源与系统记录
          </h2>
          <p>CPU、内存、磁盘、网络、进程与 GPU 历史趋势</p>
        </header>
        <LoadChart :uuid="data.uuid" class="lnl-detail-chart" data-kind="resource" />
      </section>

      <section class="ed-chart-section" aria-labelledby="ed-network-history">
        <header class="ed-section-head">
          <span>02 / PING & PACKET LOSS</span>
          <h2 id="ed-network-history" class="ed-serif">
            网络质量记录
          </h2>
          <p>探测延迟、抖动趋势与底部丢包刻度</p>
        </header>
        <PingChart :uuid="data.uuid" class="lnl-detail-chart" data-kind="ping" />
      </section>
    </template>
  </div>
</template>

<style scoped>
.ed-detail {
  display: grid;
  gap: 24px;
  padding: 20px clamp(16px, 2.6vw, 36px) 12px;
}

@media (max-width: 640px) {
  .ed-detail {
    gap: 18px;
    padding: 14px 14px 12px;
  }
}

.ed-back-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 14px;
  border: 1px solid var(--ed-line);
  border-radius: 999px;
  background: var(--ed-surface-raised);
  color: var(--ed-ink);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition:
    border-color 160ms ease,
    background-color 160ms ease,
    color 160ms ease,
    transform 160ms var(--ed-ease-reveal);
}

.ed-back-btn :deep(svg) {
  transition: transform 180ms var(--ed-ease-reveal);
}

@media (hover: hover) and (pointer: fine) {
  .ed-back-btn:hover:not(:disabled) {
    border-color: var(--ed-accent);
    background: color-mix(in srgb, var(--ed-accent) 6%, var(--ed-surface-raised));
    color: var(--ed-accent);
  }

  .ed-back-btn:hover:not(:disabled) :deep(svg) {
    transform: translate3d(-3px, 0, 0);
  }

  .ed-back-btn.is-next:hover:not(:disabled) :deep(svg) {
    transform: translate3d(3px, 0, 0);
  }

  .ed-switcher-pill:hover {
    border-color: var(--ed-accent);
    color: var(--ed-accent-text, var(--ed-accent-deep));
  }
}

.ed-back-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
  pointer-events: none;
}

.ed-back-btn:active:not(:disabled) {
  transform: scale(0.975);
}

.ed-back-btn:focus-visible,
.ed-empty-btn:focus-visible,
.ed-switcher-pill:focus-visible {
  outline: 2px solid var(--ed-accent);
  outline-offset: 2px;
}

.ed-switcher-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 32px;
  padding: 0 11px;
  border: 1px solid var(--ed-line);
  border-radius: 999px;
  background: var(--ed-surface-soft);
  color: var(--ed-muted);
  font: 600 11.5px/1 var(--font-num);
  cursor: pointer;
  transition:
    border-color 150ms ease,
    color 150ms ease,
    background-color 150ms ease;
}

.ed-switcher-popover {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  z-index: var(--lnl-z-dropdown, 105);
  width: min(296px, calc(100vw - 24px));
  padding: 8px;
  border: 1px solid var(--ed-line-strong);
  border-radius: 14px;
  background: var(--ed-surface-raised);
  box-shadow: 0 18px 42px rgba(20, 20, 19, 0.14);
  color: var(--ed-ink);
}

.ed-switcher-search {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 9px;
  margin-bottom: 6px;
  border: 1px solid var(--ed-line);
  border-radius: 9px;
  background: var(--ed-surface-soft);
  color: var(--ed-muted);
}

.ed-switcher-search input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--ed-ink);
  font-size: 12px;
}

.ed-switcher-list {
  display: grid;
  max-height: 240px;
  gap: 2px;
  overflow-y: auto;
}

.ed-switcher-item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 7px 9px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--ed-ink);
  font-size: 12px;
  cursor: pointer;
}

.ed-switcher-item.is-active {
  background: var(--ed-accent-tint);
}

.ed-switcher-item.is-current {
  color: var(--ed-accent-text, var(--ed-accent-deep));
  font-weight: 600;
}

.ed-switcher-dot {
  width: 6px;
  height: 6px;
  flex: none;
  border-radius: 50%;
}

.ed-switcher-dot.is-online {
  background: var(--ed-sage);
}

.ed-switcher-dot.is-offline {
  background: var(--ed-crimson);
}

@media (pointer: coarse) {
  .ed-back-btn,
  .ed-empty-btn,
  .ed-switcher-pill {
    min-height: 44px;
  }
}

.ed-detail-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 18px 28px;
  padding-bottom: 20px;
  border-bottom: 1px solid var(--ed-line);
}

.ed-detail-badges {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  color: var(--ed-muted);
  font-size: 12.5px;
}

.ed-detail-dot {
  color: var(--ed-subtle);
}

.ed-detail-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border: 1px solid var(--ed-line);
  border-radius: 999px;
  font-size: 11.5px;
}

.ed-detail-pill i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
}

.ed-detail-pill.is-online {
  color: var(--ed-sage);
}

.ed-detail-pill.is-online i {
  background: var(--ed-sage);
}

.ed-detail-pill.is-offline {
  color: var(--ed-crimson);
}

.ed-detail-pill.is-offline i {
  background: var(--ed-crimson);
}

.ed-detail-title-group h1 {
  margin: 8px 0 0;
  font-size: clamp(28px, 3.6vw, 44px);
  font-weight: 500;
  letter-spacing: -0.02em;
  line-height: 1.12;
}

.ed-detail-remark {
  margin: 10px 0 0;
  padding: 9px 14px;
  border-radius: 10px;
  background: color-mix(in srgb, var(--ed-accent-tint) 65%, var(--ed-surface-soft));
  box-shadow: inset 3px 0 0 var(--ed-accent);
  color: var(--ed-ink-soft);
  font-size: 13.5px;
}

.ed-detail-uptime {
  display: grid;
  justify-items: end;
  gap: 3px;
  text-align: right;
}

@media (max-width: 640px) {
  .ed-detail-uptime {
    justify-items: start;
    text-align: left;
  }
}

.ed-detail-uptime span {
  color: var(--ed-subtle);
  font-size: 11.5px;
}

.ed-detail-uptime strong {
  font-size: 20px;
  font-weight: 500;
}

.ed-detail-uptime small {
  color: var(--ed-muted);
  font: 400 11px/1.2 var(--font-mono);
}

.ed-spec-strip {
  position: relative;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  overflow: visible;
  padding: 6px;
  border: 1px solid color-mix(in srgb, var(--ed-line-strong) 78%, transparent);
  border-radius: 16px;
  background: color-mix(in srgb, var(--ed-surface-soft) 84%, var(--ed-bg));
  box-shadow:
    inset 0 1px 2px rgba(20, 20, 19, 0.04),
    0 2px 10px rgba(20, 20, 19, 0.03);
}

@media (min-width: 900px) {
  .ed-spec-strip {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

.ed-spec-cell {
  display: grid;
  gap: 5px;
  padding: 14px 15px;
  border: 1px solid color-mix(in srgb, var(--ed-line) 78%, transparent);
  border-radius: 11px;
  background: var(--ed-surface-raised);
  box-shadow: inset 0 1px 0 color-mix(in srgb, white 50%, transparent);
}

.ed-spec-cell span {
  color: var(--ed-subtle);
  font-size: 11.5px;
}

.ed-spec-cell strong {
  font-family: var(--font-num);
  font-size: 14.5px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum' 1;
}

.ed-spec-cell small {
  color: var(--ed-muted);
  font: 400 11px/1.2 var(--font-num);
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum' 1;
}

.ed-spec-panels {
  display: grid;
  grid-template-columns: 1fr;
  gap: 16px;
}

@media (min-width: 960px) {
  .ed-spec-panels {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.ed-spec-card {
  padding: 20px;
  border: 0;
  border-radius: 14px;
  background: var(--ed-surface-raised);
  box-shadow: var(--ed-ring-card, 0 0 0 1px var(--ed-line));
  transition: box-shadow 180ms ease;
}

@media (hover: hover) and (pointer: fine) {
  .ed-spec-card:hover {
    box-shadow: var(--ed-ring-card-hover, 0 0 0 1px var(--ed-line-strong));
  }
}

.ed-spec-card h2 {
  margin: 0 0 12px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--ed-line);
  color: var(--ed-muted);
  font: 600 12px/1.2 var(--font-mono);
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.ed-spec-card dl {
  display: grid;
  gap: 10px;
  margin: 0;
}

.ed-spec-card dl > div {
  display: grid;
  grid-template-columns: 104px minmax(0, 1fr);
  gap: 12px;
  font-size: 13px;
}

@media (max-width: 420px) {
  .ed-spec-card dl > div {
    grid-template-columns: 82px minmax(0, 1fr);
    gap: 8px;
  }
}

.ed-spec-card dt {
  color: var(--ed-subtle);
}

.ed-spec-card dd {
  margin: 0;
  color: var(--ed-ink);
  word-break: break-word;
}

.ed-gpu-chip,
.ed-cycle-pill {
  padding: 2px 8px;
  border: 1px solid var(--ed-line-strong);
  border-radius: 999px;
  background: var(--ed-surface-soft);
  color: var(--ed-accent);
  font: 600 11px/1.3 var(--font-num);
  font-variant-numeric: tabular-nums;
}

.ed-gpu-chip {
  position: relative;
  cursor: pointer;
  transition:
    border-color 140ms ease,
    background-color 140ms ease,
    transform 120ms var(--ed-ease-reveal);
}

.ed-gpu-chip::after {
  content: '';
  position: absolute;
  inset: -6px -4px;
}

@media (hover: hover) and (pointer: fine) {
  .ed-gpu-chip:hover {
    border-color: var(--ed-accent);
    background: color-mix(in srgb, var(--ed-accent) 12%, var(--ed-surface-soft));
  }
}

.ed-gpu-chip:active {
  transform: scale(0.96);
}

.ed-gpu-chip:focus-visible {
  outline: 2px solid var(--ed-accent);
  outline-offset: 2px;
}

.ed-cycle-progress {
  height: 4px;
  width: 100%;
  max-width: 240px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--ed-line);
}

.ed-cycle-progress span {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 999px;
  background: var(--ed-accent);
  transform-origin: left center;
  transition: transform 320ms var(--ed-ease-reveal);
}

.ed-chart-section {
  display: grid;
  gap: 12px;
}

.ed-section-head span {
  color: var(--ed-accent);
  font: 600 10.5px/1.2 var(--font-mono);
  letter-spacing: 0.1em;
}

.ed-section-head h2 {
  margin: 4px 0 2px;
  font-size: 24px;
  font-weight: 500;
}

.ed-section-head p {
  margin: 0;
  color: var(--ed-muted);
  font-size: 13px;
}

.ed-detail-loading {
  display: grid;
  min-height: calc(100svh - 140px);
  grid-template-rows: 96px 140px minmax(360px, 1fr);
  gap: 18px;
}

.ed-detail-loading span {
  border: 1px solid var(--ed-line);
  border-radius: 14px;
  background: linear-gradient(
    90deg,
    var(--ed-surface-soft) 0%,
    var(--ed-surface-raised) 50%,
    var(--ed-surface-soft) 100%
  );
  background-size: 200% 100%;
  animation: ed-detail-shimmer 1.8s ease-in-out infinite;
}

@keyframes ed-detail-shimmer {
  0% {
    background-position: 200% 0;
  }
  100% {
    background-position: -200% 0;
  }
}

.ed-detail.is-motion-reduced .ed-detail-loading span {
  animation: none;
}

.ed-detail-empty {
  padding: 64px 0;
  text-align: center;
  color: var(--ed-muted);
}

.ed-cycle-pill.is-clickable {
  cursor: pointer;
  transition:
    border-color 140ms ease,
    background-color 140ms ease,
    color 140ms ease,
    transform 120ms var(--ed-ease-reveal);
}

.ed-cycle-pill.is-clickable:focus-visible {
  outline: 2px solid var(--ed-accent);
  outline-offset: 2px;
}

.ed-cycle-pill.is-clickable:active {
  transform: scale(0.96);
}

.ed-empty-btn {
  padding: 8px 16px;
  border: 1px solid var(--ed-line-strong);
  border-radius: 999px;
  background: var(--ed-surface-raised);
  color: var(--ed-ink);
  cursor: pointer;
  transition:
    border-color 150ms ease,
    color 150ms ease,
    transform 120ms var(--ed-ease-reveal);
}

.ed-empty-btn:active {
  transform: scale(0.97);
}

@media (hover: hover) and (pointer: fine) {
  .ed-cycle-pill.is-clickable:hover {
    border-color: var(--ed-accent);
    background: var(--ed-accent-tint);
  }

  .ed-empty-btn:hover {
    border-color: var(--ed-accent);
    color: var(--ed-accent);
  }
}

.ed-detail:not(.is-motion-reduced) .ed-detail-head,
.ed-detail:not(.is-motion-reduced) .ed-spec-strip,
.ed-detail:not(.is-motion-reduced) .ed-spec-panels,
.ed-detail:not(.is-motion-reduced) .ed-chart-section {
  animation: ed-detail-rise 360ms var(--ed-ease-reveal) backwards;
}

.ed-detail:not(.is-motion-reduced) .ed-spec-strip {
  animation-delay: 45ms;
}

.ed-detail:not(.is-motion-reduced) .ed-spec-panels {
  animation-delay: 90ms;
}

.ed-detail:not(.is-motion-reduced) .ed-chart-section {
  animation-delay: 135ms;
}

.ed-detail:not(.is-motion-reduced) .ed-chart-section:last-of-type {
  animation-delay: 175ms;
}

@keyframes ed-detail-rise {
  from {
    opacity: 0;
    transform: translate3d(0, 10px, 0);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ed-back-btn,
  .ed-back-btn :deep(svg),
  .ed-spec-card,
  .ed-gpu-chip,
  .ed-cycle-progress span {
    transition: none;
  }

  .ed-back-btn:hover :deep(svg),
  .ed-back-btn:active,
  .ed-gpu-chip:active {
    transform: none;
  }

  .ed-detail-head,
  .ed-spec-strip,
  .ed-spec-panels,
  .ed-chart-section {
    animation: none !important;
  }
}

.ed-detail.is-motion-reduced .ed-back-btn,
.ed-detail.is-motion-reduced .ed-back-btn :deep(svg),
.ed-detail.is-motion-reduced .ed-spec-card,
.ed-detail.is-motion-reduced .ed-gpu-chip,
.ed-detail.is-motion-reduced .ed-cycle-progress span {
  transition: none;
}

.ed-detail.is-motion-reduced .ed-back-btn:hover :deep(svg),
.ed-detail.is-motion-reduced .ed-back-btn:active,
.ed-detail.is-motion-reduced .ed-gpu-chip:active {
  transform: none;
}
</style>
