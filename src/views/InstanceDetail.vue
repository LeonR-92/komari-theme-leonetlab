<script setup lang="ts">
import type { CurrencyCode } from '@/utils/financeHelper'
import { Icon } from '@iconify/vue'
import { computed, defineAsyncComponent, onBeforeMount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import DetailChartSkeleton from '@/components/DetailChartSkeleton.vue'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CardX } from '@/components/ui/card-x'
import { DataTooltip } from '@/components/ui/data-tooltip'
import { Empty } from '@/components/ui/empty'
import { useBackgroundSurface } from '@/composables/useBackgroundSurface'
import { useFinanceRates } from '@/composables/useFinanceRates'
import { useAppStore } from '@/stores/app'
import { useNodesStore } from '@/stores/nodes'
import * as financeHelper from '@/utils/financeHelper'
import {
  formatBytesPerSecondWithConfig,
  formatBytesWithConfig,
  formatDateTime,
  formatTrafficCycleLabel,
  formatTrafficCycleShortBadge,
  formatUptimeWithFormat,
} from '@/utils/helper'
import { getOSImage, getOSName } from '@/utils/osImageHelper'
import { getRegionDisplayName, getRegionFlagUrl } from '@/utils/regionHelper'
import { getBillingCycleText, getExpireText, getExpireTextClass } from '@/utils/tagHelper'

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
const { pickSurfaceClass } = useBackgroundSurface()
const nodesStore = useNodesStore()
const { rates: exchangeRates, ensureFinanceRates } = useFinanceRates()
const financeBaseCurrency = ref<CurrencyCode>(financeHelper.getStoredFinanceCurrency(appStore.nodeCardCurrency))

watch(() => appStore.nodeCardCurrency, (nextCurrency) => {
  if (!financeHelper.hasStoredFinanceCurrency())
    financeBaseCurrency.value = nextCurrency
})

onBeforeMount(() => {
  if (window.scrollY !== 0)
    window.scrollTo({ top: 0, behavior: 'instant' })
})

onMounted(() => {
  financeBaseCurrency.value = financeHelper.getStoredFinanceCurrency(appStore.nodeCardCurrency)
  void ensureFinanceRates()
})

const formatBytes = (bytes: number) => formatBytesWithConfig(bytes, appStore.byteDecimals)
const formatBytesPerSecond = (bytes: number) => formatBytesPerSecondWithConfig(bytes, appStore.byteDecimals)
const formatUptime = (seconds: number) => formatUptimeWithFormat(seconds, 'minute')

const nodeUuid = computed(() => {
  const id = route.params.id
  return Array.isArray(id) ? (id[0] ?? '') : (id ?? '')
})
const data = computed(() => nodesStore.nodesByUuid.get(nodeUuid.value))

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

  const priceCNY = financeHelper.calculateValueCNY(data.value, exchangeRates.value)
  if (priceCNY <= 0)
    return formatFinanceMetricValue(0, financeBaseCurrency.value)

  return `${formatFinanceMetricValue(priceCNY, financeBaseCurrency.value)} / ${getBillingCycleText(data.value.billing_cycle, appStore.lang)}`
})

const monthlyAverageCostText = computed(() => {
  if (!data.value)
    return '-'

  if (Number(data.value.billing_cycle) <= 0)
    return appStore.lang === 'zh-CN' ? '不适用' : 'N/A'

  const monthlyAverageCost = financeHelper.calculateMonthlyAverageCostCNY(data.value, exchangeRates.value)
  return `${formatFinanceMetricValue(monthlyAverageCost, financeBaseCurrency.value)} / 月`
})

const remainingTimeText = computed(() => {
  if (!data.value?.expired_at)
    return '-'

  return getExpireText(data.value.expired_at, appStore.lang)
})

const dailyAverageCostText = computed(() => {
  if (!data.value)
    return '-'

  if (Number(data.value.billing_cycle) <= 0)
    return appStore.lang === 'zh-CN' ? '不适用' : 'N/A'

  const dailyAverageCostCNY = financeHelper.calculateDailyCostCNY(data.value, exchangeRates.value)
  return `${formatFinanceMetricValue(dailyAverageCostCNY, financeBaseCurrency.value)} / 日`
})

const remainingTimeValueClass = computed(() => {
  if (!data.value?.expired_at)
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
const liveGpuCount = computed(() => data.value?.gpu_count ?? liveGpuDetails.value.length)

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
  width: `${trafficUsedPercentage.value}%`,
}))

const trafficCycleLabel = computed(() =>
  formatTrafficCycleLabel(
    data.value?.traffic_cycle_mode,
    data.value?.traffic_reset_day,
    data.value?.traffic_cycle_start,
    data.value?.traffic_cycle_end,
    data.value?.traffic_calibrated,
  ),
)

const trafficCycleBadge = computed(() =>
  formatTrafficCycleShortBadge(data.value?.traffic_cycle_mode),
)
</script>

<template>
  <div class="detail-shell-root">
    <EditorialInstanceDetail v-if="appStore.isEditorial" />
    <div v-else class="instance-detail lnl-detail min-h-[calc(100svh-73px)] space-y-5" :class="{ 'is-motion-reduced': appStore.disablePageAnimation }">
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
          <Button variant="ghost" size="icon-sm" class="group/back bg-background/50 hover:bg-background" @click="router.push('/')">
            <Icon icon="tabler:arrow-left" :width="16" :height="16" class="lnl-detail-back-icon" />
          </Button>
          <div class="lnl-detail-title flex min-w-0 gap-2 items-center">
            <img
              :src="getRegionFlagUrl(data.region)" :alt="getRegionDisplayName(data.region)"
              class="size-6"
            >
            <span class="truncate">{{ data.name }}</span>
          </div>
          <Badge :variant="data.online ? 'default' : 'destructive'" class="lnl-detail-status shrink-0 !rounded-sm gap-1.5">
            <span
              class="size-1.5 rounded-full bg-current"
              :class="data.online && !appStore.disablePageAnimation ? 'animate-pulse' : ''"
              aria-hidden="true"
            />
            {{ data.online ? '在线' : '离线' }}
          </Badge>
        </div>

        <div class="lnl-detail-metrics px-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <CardX
            v-for="(item, index) in metricCards" :key="item.label" hoverable size="small"
            class="lnl-detail-metric lnl-panel-motion group h-full border-none rounded-md"
            :class="pickSurfaceClass('bg-background/60 hover:bg-background', 'bg-background/50 hover:bg-background backdrop-blur-xs')"
            content-class="h-full !p-3"
            :style="{ '--lnl-stagger-delay': `${index * 45}ms` }"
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
                  class="flex min-w-0 items-baseline gap-1 truncate font-semibold leading-none"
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
            <div class="gap-3 grid grid-cols-3">
              <div
                v-for="(item, index) in hardwareInfo" :key="item.label"
                class="lnl-detail-field min-w-0 flex flex-col gap-1 rounded-sm bg-slate-500/5 p-2" :class="!index && 'col-span-3'"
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
            <div class="gap-3 grid grid-cols-3">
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
            <div class="gap-3 grid grid-cols-2">
              <div class="lnl-detail-field relative min-w-0 overflow-hidden rounded-sm bg-slate-500/5 p-2">
                <div
                  v-if="hasTrafficLimit"
                  class="absolute inset-y-0 left-0 rounded-sm bg-primary/10 pointer-events-none transition-[width] duration-300 ease-out"
                  :style="trafficProgressStyle"
                />
                <div class="relative flex flex-col gap-1.5">
                  <div class="flex gap-1 items-center text-muted-foreground">
                    <Icon icon="icon-park-outline:transfer-data" :width="14" :height="14" />
                    <span class="text-xs sm:text-sm">总流量</span>
                    <span
                      v-if="trafficCycleBadge"
                      :title="trafficCycleLabel || undefined"
                      class="px-1.5 py-0.5 rounded-sm bg-background/70 border border-border/60 text-[10px] font-medium text-foreground/80"
                    >
                      {{ trafficCycleBadge }}
                    </span>
                    <div class="flex-1" />
                    <span
                      class="hidden sm:block text-[11px] font-medium text-foreground/70"
                      :title="trafficCycleLabel || undefined"
                    >{{
                      formatBytes(data?.net_total_up ?? 0) }} / {{ formatBytes(data?.net_total_down ?? 0) }}</span>
                  </div>
                  <span class="text-xs sm:text-sm break-all">
                    {{ trafficUsageText }}
                  </span>
                  <span v-if="trafficCycleLabel" class="text-[10px] text-muted-foreground truncate">
                    {{ trafficCycleLabel }}
                  </span>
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

.lnl-detail-metric {
  transition-delay: var(--lnl-stagger-delay, 0ms);
}

.lnl-detail.is-motion-reduced .lnl-detail-back-icon,
.lnl-detail.is-motion-reduced .lnl-detail-metric {
  transition: none;
  transition-delay: 0ms;
  transform: none;
}

@media (prefers-reduced-motion: reduce) {
  .lnl-detail-back-icon,
  .lnl-detail-metric {
    transition: none;
    transition-delay: 0ms;
    transform: none;
  }
}

.lnl-detail-gpu-badge {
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

.lnl-detail-gpu-badge:hover {
  border-color: color-mix(in srgb, var(--lnl-green) 42%, var(--lnl-line));
  background: color-mix(in srgb, var(--lnl-green) 13%, transparent);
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

.lnl-detail-node-loading {
  display: grid;
  min-height: calc(100svh - 73px);
  grid-template-rows: 88px 180px minmax(420px, 1fr);
  gap: 1.25rem;
}

.lnl-detail-node-loading span {
  border: 1px solid color-mix(in srgb, var(--lnl-line) 82%, transparent);
  border-radius: var(--lnl-radius-card);
  background: color-mix(in srgb, var(--background) 94%, var(--lnl-surface));
}

@media (max-width: 640px) {
  .lnl-detail-node-loading {
    min-height: calc(100dvh - 64px);
    grid-template-rows: 72px 220px minmax(360px, 1fr);
    gap: 0.75rem;
  }
}
</style>
