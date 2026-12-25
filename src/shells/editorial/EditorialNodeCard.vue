<script setup lang="ts">
import type { NodeData } from '@/stores/nodes'
import { Icon } from '@iconify/vue'
import { computed, watch } from 'vue'
import BillingPeriodPicker from '@/components/BillingPeriodPicker.vue'
import { DataTooltip } from '@/components/ui/data-tooltip'
import { useAppearanceController } from '@/composables/useAppearanceController'
import { useFinanceRates } from '@/composables/useFinanceRates'
import { useMotionPreference } from '@/composables/useMotionPreference'
import { useNodePingDisplay } from '@/composables/useNodePingDisplay'
import { useAppStore } from '@/stores/app'
import { formatNodeRecurringCost, formatRecurringCostTooltip, resolveCurrency } from '@/utils/financeHelper'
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
  getStatus,
} from '@/utils/helper'
import { getOSImage, getOSName } from '@/utils/osImageHelper'
import { getRegionDisplayName, getRegionFlagUrl } from '@/utils/regionHelper'
import { parseTags } from '@/utils/tagHelper'
import { useVisibleMinuteClock } from '@/utils/visibleMinuteClock'

const props = defineProps<{ node: NodeData }>()

const emit = defineEmits<{
  click: []
  pingClick: [node: NodeData]
}>()

const appStore = useAppStore()
const minuteClock = useVisibleMinuteClock()
const { motionReduced } = useMotionPreference()
const { closeAppearancePanel } = useAppearanceController()
const { rates: exchangeRates, conversionAvailable, ensureFinanceRates } = useFinanceRates()

const METRIC_WHITESPACE_PATTERN = /\s+/g
const compactMetric = (value: string) => value.replace(METRIC_WHITESPACE_PATTERN, '')
const formatBytes = (bytes: number) => compactMetric(formatBytesWithConfig(bytes, appStore.byteDecimals))
const formatBytesPerSecond = (bytes: number) => compactMetric(formatBytesPerSecondWithConfig(bytes, appStore.byteDecimals))

const offlineTime = computed(() => {
  const formatted = formatDateTime(props.node.time)
  return formatted === '-' ? '暂无上报记录' : formatted
})
const expiredDate = computed(() => formatDateTime(props.node.expired_at, 'YYYY-MM-DD'))
const trafficCycleLabel = computed(() => formatTrafficCycleLabel(
  props.node.traffic_cycle_mode,
  props.node.traffic_reset_day,
  props.node.traffic_cycle_start,
  props.node.traffic_cycle_end,
  props.node.traffic_calibrated,
  props.node.traffic_timezone || appStore.publicSettings?.traffic_default_timezone,
  props.node.traffic_fixed_days,
))
const trafficCycleBadge = computed(() => formatTrafficCycleShortBadge(props.node.traffic_cycle_mode))
const trafficLimitPolicy = computed(() => formatTrafficLimitPolicy(props.node.traffic_limit_type))
const trafficCycleCountdown = computed(() => formatTrafficCycleCountdown(props.node.traffic_cycle_end, minuteClock.value))
const trafficCycleProgress = computed(() => computeTrafficCycleProgress(props.node.traffic_cycle_start, props.node.traffic_cycle_end, minuteClock.value))

function toggleTagFilter(tag: string) {
  appStore.nodeTagFilter = appStore.nodeTagFilter === tag ? '' : tag
}
const liveGpuDetails = computed(() => props.node.gpu_detailed_info ?? [])
const liveGpuCount = computed(() => props.node.gpu_count || liveGpuDetails.value.length)
const gpuPercent = computed(() => Math.min(100, Math.max(0, props.node.gpu ?? 0)))
const gpuStatus = computed(() => getStatus(gpuPercent.value))
const publicRemarkText = computed(() => props.node.public_remark?.trim() ?? '')

const liveStateLabel = computed(() => {
  if (!props.node.online)
    return '离线'
  if (!(props.node.uptime > 0))
    return '在线 —'
  const roundedDays = Math.max(1, Math.round(props.node.uptime / 86_400))
  return `在线 ${roundedDays}天`
})
const liveStateTitle = computed(() => props.node.online && props.node.uptime > 0
  ? `在线时间 ${formatUptimeWithFormat(props.node.uptime, 'hour')}`
  : liveStateLabel.value)

const cpuStatus = computed(() => getStatus(props.node.cpu ?? 0))
const memPercentage = computed(() => props.node.mem_total > 0
  ? Math.min(100, Math.max(0, (props.node.ram ?? 0) / props.node.mem_total * 100))
  : 0)
const memStatus = computed(() => getStatus(memPercentage.value))
const diskPercentage = computed(() => props.node.disk_total > 0
  ? Math.min(100, Math.max(0, (props.node.disk ?? 0) / props.node.disk_total * 100))
  : 0)
const diskStatus = computed(() => getStatus(diskPercentage.value))

const trafficUsed = computed(() => {
  const { net_total_up = 0, net_total_down = 0, traffic_limit_type } = props.node
  switch (traffic_limit_type) {
    case 'up': return net_total_up
    case 'down': return net_total_down
    case 'min': return Math.min(net_total_up, net_total_down)
    case 'max': return Math.max(net_total_up, net_total_down)
    case 'sum':
    default: return net_total_up + net_total_down
  }
})
const hasTrafficLimit = computed(() => props.node.traffic_limit > 0)
const trafficPercentage = computed(() => hasTrafficLimit.value
  ? Math.min(100, Math.max(0, (trafficUsed.value / props.node.traffic_limit) * 100))
  : 0)
const trafficForecast = computed(() => computeTrafficBurnForecast(trafficPercentage.value, trafficCycleProgress.value))
const trafficDisplay = computed(() => `${formatBytes(trafficUsed.value)}/${hasTrafficLimit.value ? formatBytes(props.node.traffic_limit) : '∞'}`)

const {
  latencyRenderBars,
  lossRenderBars,
  latencyDisplay,
  lossDisplay,
} = useNodePingDisplay(() => props.node.uuid, {
  liveNode: () => props.node,
})

const recurringCost = computed(() => formatNodeRecurringCost(
  props.node,
  appStore.nodeCardCurrency,
  exchangeRates.value,
  appStore.billingDisplayPeriod,
  conversionAvailable.value,
))
const financeTooltip = computed(() => {
  const expiry = expiredDate.value !== '-' ? ` · 到期 ${expiredDate.value}` : ''
  return `${formatRecurringCostTooltip(recurringCost.value, appStore.billingDisplayPeriod)}${expiry}`
})

watch(
  () => [props.node.price, props.node.currency, appStore.nodeCardCurrency] as const,
  ([price, currency, target]) => {
    if (Number(price) > 0 && resolveCurrency(currency) !== target)
      void ensureFinanceRates()
  },
  { immediate: true },
)

const allCustomTags = computed(() => parseTags(props.node.tags).map(t => t.text))
const customTags = computed(() => allCustomTags.value.slice(0, 3))
const overflowTags = computed(() => allCustomTags.value.slice(3))

function handleCardSurfaceClick(event: MouseEvent) {
  const target = event.target as HTMLElement | null
  if (target?.closest('a, button, input, select, [role="button"]'))
    return
  if (event.metaKey || event.ctrlKey) {
    window.open(`/instance/${encodeURIComponent(props.node.uuid)}`, '_blank', 'noopener')
    return
  }
  emit('click')
}

function toneClass(status: string): string {
  if (status === 'error')
    return 'is-danger'
  if (status === 'warning')
    return 'is-warn'
  return 'is-ok'
}
</script>

<template>
  <article
    class="ed-node-card"
    :class="{
      'is-offline': !props.node.online,
      'is-compact': appStore.nodeCardDensity === 'compact',
      'is-motion-reduced': motionReduced,
    }"
    @click="handleCardSurfaceClick"
  >
    <header class="ed-card-head">
      <div class="ed-card-identity">
        <img
          v-if="props.node.region?.trim()"
          :src="getRegionFlagUrl(props.node.region)"
          :alt="getRegionDisplayName(props.node.region)"
          class="ed-card-flag"
        >
        <img
          v-if="props.node.os"
          :src="getOSImage(props.node.os)"
          :alt="getOSName(props.node.os)"
          class="ed-card-os"
        >
        <h3 class="ed-card-title ed-serif">
          <RouterLink
            :to="{ name: 'instance-detail', params: { id: props.node.uuid } }"
            class="ed-card-title-link"
            @click.stop="closeAppearancePanel(false)"
          >
            {{ props.node.name }}
          </RouterLink>
        </h3>
        <DataTooltip
          v-if="publicRemarkText"
          portal
          placement="top"
          content-class="max-w-[240px] px-2.5 py-1.5 text-xs leading-relaxed"
          :content="publicRemarkText"
        >
          <button
            type="button"
            class="ed-card-remark-btn"
            :aria-label="`${props.node.name} 节点备注`"
            @click.stop
          >
            <Icon icon="tabler:info-circle" :width="13" :height="13" />
          </button>
        </DataTooltip>
      </div>

      <span
        class="ed-card-status"
        :class="props.node.online ? 'is-online' : 'is-offline'"
        :title="liveStateTitle"
      >
        <i aria-hidden="true" />
        {{ liveStateLabel }}
      </span>
    </header>

    <div class="ed-card-body">
      <div class="ed-metric-rows">
        <div class="ed-metric-row">
          <div class="ed-metric-label">
            <span>CPU</span>
            <small>{{ props.node.load?.toFixed(2) ?? '0.00' }} · {{ props.node.load5?.toFixed(2) ?? '0.00' }}</small>
          </div>
          <div class="ed-metric-bar" :class="toneClass(cpuStatus)">
            <span :style="{ transform: `scaleX(${props.node.online ? Math.min(1, Math.max(0, (props.node.cpu ?? 0) / 100)) : 0})` }" />
          </div>
          <strong class="ed-metric-val">{{ (props.node.cpu ?? 0).toFixed(1) }}%</strong>
        </div>

        <div class="ed-metric-row">
          <div class="ed-metric-label">
            <span>内存</span>
            <small>{{ formatBytes(props.node.ram) }}/{{ formatBytes(props.node.mem_total) }}</small>
          </div>
          <div class="ed-metric-bar" :class="toneClass(memStatus)">
            <span :style="{ transform: `scaleX(${props.node.online ? memPercentage / 100 : 0})` }" />
          </div>
          <strong class="ed-metric-val">{{ memPercentage.toFixed(1) }}%</strong>
        </div>

        <div class="ed-metric-row">
          <div class="ed-metric-label">
            <span>磁盘</span>
            <small>{{ formatBytes(props.node.disk) }}/{{ formatBytes(props.node.disk_total) }}</small>
          </div>
          <div class="ed-metric-bar" :class="toneClass(diskStatus)">
            <span :style="{ transform: `scaleX(${props.node.online ? diskPercentage / 100 : 0})` }" />
          </div>
          <strong class="ed-metric-val">{{ diskPercentage.toFixed(1) }}%</strong>
        </div>

        <div class="ed-metric-row">
          <div class="ed-metric-label" :title="trafficCycleLabel || undefined">
            <span>
              流量
              <em v-if="trafficCycleBadge" class="ed-cycle-tag">{{ trafficCycleBadge }}</em>
              <em v-if="props.node.traffic_calibrated" class="ed-cycle-tag is-calibrated">已校准</em>
            </span>
            <DataTooltip placement="top" portal content-class="p-2.5 text-[11px]">
              <small class="cursor-help">{{ trafficDisplay }}</small>
              <template #content>
                <div class="grid gap-0.5 whitespace-nowrap">
                  <span>↑ {{ formatBytes(props.node.net_total_up ?? 0) }} · ↓ {{ formatBytes(props.node.net_total_down ?? 0) }}</span>
                  <span class="text-muted-foreground">计费策略：{{ trafficLimitPolicy }}<template v-if="trafficCycleCountdown"> · {{ trafficCycleCountdown }}</template></span>
                  <span v-if="trafficCycleLabel" class="text-muted-foreground">{{ trafficCycleLabel }}</span>
                  <span v-if="trafficForecast" :class="trafficForecast.level === 'danger' ? 'text-red-500' : trafficForecast.level === 'warn' ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'">{{ trafficForecast.label }}</span>
                </div>
              </template>
            </DataTooltip>
          </div>
          <div class="ed-metric-bar is-slate">
            <span :style="{ transform: `scaleX(${props.node.online && hasTrafficLimit ? trafficPercentage / 100 : props.node.online ? 1 : 0})`, opacity: hasTrafficLimit ? 1 : 0.28 }" />
          </div>
          <strong class="ed-metric-val">{{ hasTrafficLimit ? `${trafficPercentage.toFixed(1)}%` : '无限额' }}</strong>
        </div>

        <div v-if="liveGpuCount > 0" class="ed-metric-row">
          <div class="ed-metric-label">
            <span>
              GPU
              <DataTooltip
                portal
                placement="top"
                content-class="!rounded-xl p-2.5 w-[min(18rem,calc(100vw-1rem))]"
              >
                <button
                  type="button"
                  class="ed-cycle-tag is-gpu cursor-pointer"
                  :aria-label="`查看 ${liveGpuCount} 个 GPU 状态`"
                  @click.stop
                >
                  {{ liveGpuCount }}×
                </button>
                <template #content>
                  <div class="space-y-1.5 text-xs leading-snug">
                    <div v-if="liveGpuDetails.length === 0" class="flex items-center justify-between gap-2">
                      <strong>{{ props.node.gpu_name || `${liveGpuCount} GPU` }}</strong>
                      <span>{{ Math.round(gpuPercent * 10) / 10 }}%</span>
                    </div>
                    <div
                      v-for="(device, idx) in liveGpuDetails"
                      :key="`${device.name}-${idx}`"
                      class="flex flex-col gap-0.5 border-t border-border/50 pt-1 first:border-t-0 first:pt-0"
                    >
                      <strong class="truncate">{{ device.name || `GPU ${idx + 1}` }}</strong>
                      <span class="text-[11px] text-muted-foreground">
                        {{ Math.round(device.utilization * 10) / 10 }}% · {{ formatBytes(device.memory_used) }}/{{ formatBytes(device.memory_total) }} · {{ device.temperature }}°C
                      </span>
                    </div>
                  </div>
                </template>
              </DataTooltip>
            </span>
            <small class="truncate">{{ props.node.gpu_name || `${liveGpuCount} GPU` }}</small>
          </div>
          <div class="ed-metric-bar" :class="toneClass(gpuStatus)">
            <span :style="{ transform: `scaleX(${props.node.online ? gpuPercent / 100 : 0})` }" />
          </div>
          <strong class="ed-metric-val">{{ gpuPercent.toFixed(1) }}%</strong>
        </div>
      </div>

      <div class="ed-card-sub">
        <div class="ed-card-rates">
          <span title="上传速率"><Icon icon="tabler:chevron-up" :width="12" :height="12" />{{ formatBytesPerSecond(props.node.net_out) }}</span>
          <span title="下载速率"><Icon icon="tabler:chevron-down" :width="12" :height="12" />{{ formatBytesPerSecond(props.node.net_in) }}</span>
        </div>
        <div class="ed-card-finance">
          <BillingPeriodPicker
            :text="recurringCost.text"
            :tooltip="financeTooltip"
            variant="card"
            :disabled="recurringCost.oneTime"
          />
        </div>
      </div>

      <div class="ed-card-quality">
        <button
          type="button"
          class="ed-card-ping"
          data-node-ping-panel="latency"
          :aria-label="`延迟${latencyDisplay}，查看 ${props.node.name} Ping 详情`"
          @click.stop="emit('pingClick', props.node)"
        >
          <span class="ed-ping-meta">
            <span class="ed-ping-title">延迟</span>
            <b class="ed-ping-value">{{ latencyDisplay }}</b>
          </span>
          <div
            class="ed-ping-bars"
            :style="{ gridTemplateColumns: `repeat(${latencyRenderBars.length}, minmax(0, 1fr))` }"
          >
            <DataTooltip
              v-for="bar in latencyRenderBars"
              :key="bar.key"
              portal
              touch-mode="ignore"
              placement="top"
              :content="bar.tooltip"
              class="block h-full min-w-0 w-full"
            >
              <span data-node-ping-bar class="ed-ping-bar" :class="bar.className" />
            </DataTooltip>
          </div>
        </button>

        <button
          type="button"
          class="ed-card-ping"
          data-node-ping-panel="loss"
          :aria-label="`丢包${lossDisplay}，查看 ${props.node.name} Ping 详情`"
          @click.stop="emit('pingClick', props.node)"
        >
          <span class="ed-ping-meta">
            <span class="ed-ping-title">丢包</span>
            <b class="ed-ping-value">{{ lossDisplay }}</b>
          </span>
          <div
            class="ed-ping-bars"
            :style="{ gridTemplateColumns: `repeat(${lossRenderBars.length}, minmax(0, 1fr))` }"
          >
            <DataTooltip
              v-for="bar in lossRenderBars"
              :key="bar.key"
              portal
              touch-mode="ignore"
              placement="top"
              :content="bar.tooltip"
              class="block h-full min-w-0 w-full"
            >
              <span data-node-ping-bar class="ed-ping-bar" :class="bar.className" />
            </DataTooltip>
          </div>
        </button>
      </div>

      <div class="ed-card-tags">
        <span v-if="appStore.isLoggedIn && props.node.hidden" class="ed-tag-hidden">已隐藏</span>
        <span v-if="props.node.auto_renewal" class="ed-tag-renew">自动续费</span>
        <button
          v-for="(tag, index) in customTags"
          :key="`${tag}-${index}`"
          type="button"
          class="ed-card-tag-btn"
          :class="{ 'is-active': appStore.nodeTagFilter === tag }"
          :aria-pressed="appStore.nodeTagFilter === tag"
          @click.stop="toggleTagFilter(tag)"
        >
          {{ tag }}
        </button>
        <DataTooltip
          v-if="overflowTags.length > 0"
          portal
          placement="top"
          :content="overflowTags.join(' · ')"
          content-class="max-w-[220px] px-2.5 py-1.5 text-[11px]"
        >
          <span class="ed-tag-more" :aria-label="`另外 ${overflowTags.length} 个标签：${overflowTags.join('、')}`">+{{ overflowTags.length }}</span>
        </DataTooltip>
        <template v-if="!customTags.length && !props.node.auto_renewal && !(appStore.isLoggedIn && props.node.hidden)">
          <span v-if="props.node.virtualization?.trim()" class="ed-tag-meta">{{ props.node.virtualization.trim().toUpperCase() }}</span>
          <span v-if="props.node.arch?.trim()" class="ed-tag-meta">{{ props.node.arch.trim() }}</span>
          <span v-if="!props.node.virtualization?.trim() && !props.node.arch?.trim()" class="ed-tag-meta">{{ props.node.expired_at ? '周期计费' : '常规节点' }}</span>
        </template>
      </div>
    </div>

    <div v-if="!props.node.online" class="ed-offline-overlay">
      <div class="ed-offline-pill">
        <strong>节点离线</strong>
        <span>{{ offlineTime }}</span>
      </div>
    </div>
  </article>
</template>

<style scoped>
.ed-node-card {
  position: relative;
  contain: layout style;
  display: flex;
  height: 100%;
  flex-direction: column;
  justify-content: space-between;
  gap: 16px;
  padding: 21px 22px;
  border: 0;
  border-radius: 14px;
  background: var(--ed-surface-raised);
  box-shadow: var(--ed-ring-card, 0 0 0 1px var(--ed-line));
  color: var(--ed-ink);
  cursor: pointer;
  transition:
    box-shadow 180ms ease,
    background-color 180ms ease,
    transform 220ms var(--ed-ease-reveal);
}

.ed-node-card.is-compact {
  padding: 15px 17px;
  gap: 11px;
}

.ed-node-card:not(.is-compact) .ed-card-title {
  font-size: 17.5px;
}

.ed-node-card:not(.is-compact) .ed-metric-rows {
  gap: 11px;
}

.ed-node-card:not(.is-compact) .ed-ping-bars {
  height: 8px;
}

@media (hover: hover) and (pointer: fine) {
  .ed-node-card:hover {
    z-index: 2;
    background: color-mix(in srgb, var(--ed-surface-raised) 94%, var(--ed-surface-soft));
    box-shadow:
      0 0 0 1px color-mix(in srgb, var(--ed-accent) 36%, var(--ed-line-strong)),
      var(--ed-ring-card-hover, 0 0 0 1px var(--ed-line-strong));
    transform: translate3d(0, -2px, 0);
  }
}

.ed-node-card:active:not(:has(button:active, a:active)) {
  transform: scale(0.992);
  transition-duration: 110ms;
}

.ed-node-card:has(.ed-card-title-link:focus-visible) {
  outline: 2px solid var(--ed-accent);
  outline-offset: 2px;
}

.ed-card-title-link {
  color: inherit;
  text-decoration: none;
}

.ed-card-title-link:focus-visible {
  outline: none;
}

.ed-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.ed-card-identity {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 8px;
}

.ed-card-flag {
  width: 18px;
  height: 13px;
  flex: none;
  border-radius: 2px;
  object-fit: cover;
}

.ed-card-os {
  width: 16px;
  height: 16px;
  flex: none;
  object-fit: contain;
}

.ed-card-title {
  margin: 0;
  overflow: hidden;
  font-size: 16.5px;
  font-weight: 600;
  letter-spacing: -0.015em;
  line-height: 1.25;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ed-card-remark-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  flex: none;
  border: 1px solid var(--ed-line);
  border-radius: 999px;
  background: var(--ed-surface-soft);
  color: var(--ed-muted);
  cursor: pointer;
  transition:
    border-color 140ms ease,
    color 140ms ease,
    transform 120ms var(--ed-ease-reveal);
}

.ed-card-remark-btn::after {
  content: '';
  position: absolute;
  inset: -6px;
}

@media (hover: hover) and (pointer: fine) {
  .ed-card-remark-btn:hover {
    border-color: var(--ed-accent);
    color: var(--ed-accent);
  }
}

.ed-card-remark-btn:active {
  transform: scale(0.94);
}

.ed-card-remark-btn:focus-visible {
  outline: 2px solid var(--ed-accent);
  outline-offset: 1px;
}

.ed-card-status {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  border: 1px solid var(--ed-line);
  border-radius: 999px;
  font: 500 11px/1.2 var(--font-sans);
  font-variant-numeric: tabular-nums;
}

.ed-card-status i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
}

.ed-card-status.is-online {
  color: var(--ed-sage);
  background: color-mix(in srgb, var(--ed-sage) 9%, transparent);
}

.ed-card-status.is-online i {
  background: var(--ed-sage);
}

.ed-card-status.is-offline {
  color: var(--ed-crimson);
  background: color-mix(in srgb, var(--ed-crimson) 8%, transparent);
}

.ed-card-status.is-offline i {
  background: var(--ed-crimson);
}

.ed-card-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 12px;
}

.ed-node-card.is-offline .ed-card-body {
  opacity: 0.48;
  filter: saturate(0.45);
  pointer-events: none;
  user-select: none;
}

.ed-metric-rows {
  display: grid;
  gap: 9px;
}

.ed-metric-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 54px;
  grid-template-rows: auto auto;
  align-items: center;
  gap: 4px 10px;
}

.ed-metric-label {
  display: flex;
  min-width: 0;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
  font-size: 12px;
}

.ed-metric-label span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--ed-muted);
  font-weight: 500;
}

.ed-metric-label small {
  overflow: hidden;
  color: var(--ed-subtle);
  font: 400 11px/1.2 var(--font-num);
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum' 1;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ed-cycle-tag {
  padding: 1px 4px;
  border: 1px solid var(--ed-line);
  border-radius: 4px;
  font: 500 9.5px/1.2 var(--font-sans);
  font-style: normal;
  color: var(--ed-muted);
}

.ed-cycle-tag.is-calibrated,
.ed-cycle-tag.is-gpu {
  position: relative;
  border-color: color-mix(in srgb, var(--ed-accent) 32%, var(--ed-line));
  background: color-mix(in srgb, var(--ed-accent) 8%, transparent);
  color: var(--ed-accent);
}

.ed-cycle-tag.is-gpu {
  transition:
    border-color 140ms ease,
    background-color 140ms ease,
    transform 120ms var(--ed-ease-reveal);
}

.ed-cycle-tag.is-gpu::after {
  content: '';
  position: absolute;
  inset: -6px -4px;
}

@media (hover: hover) and (pointer: fine) {
  .ed-cycle-tag.is-gpu:hover {
    border-color: var(--ed-accent);
    background: color-mix(in srgb, var(--ed-accent) 16%, transparent);
  }
}

.ed-cycle-tag.is-gpu:active {
  transform: scale(0.95);
}

.ed-cycle-tag.is-gpu:focus-visible {
  outline: 2px solid var(--ed-accent);
  outline-offset: 1px;
}

.ed-metric-val {
  grid-column: 2;
  grid-row: 1 / span 2;
  justify-self: end;
  font: 600 12.5px/1.2 var(--font-num);
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum' 1;
  color: var(--ed-ink);
}

.ed-metric-bar {
  position: relative;
  height: 3px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--lnl-track);
}

.ed-metric-bar > span {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 999px;
  transform-origin: left center;
  transition:
    transform 360ms var(--ed-ease-reveal),
    background-color 260ms ease;
}

.ed-metric-bar.is-ok > span {
  background: var(--ed-sage);
}

.ed-metric-bar.is-warn > span {
  background: var(--ed-ochre);
}

.ed-metric-bar.is-danger > span {
  background: var(--ed-crimson);
}

.ed-metric-bar.is-slate > span {
  background: color-mix(in srgb, var(--ed-accent) 72%, var(--ed-slate));
}

.ed-card-sub {
  display: flex;
  margin-top: auto;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 10px;
  border-top: 1px solid var(--ed-line);
}

.ed-card-rates {
  display: flex;
  min-width: 0;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  color: var(--ed-muted);
  font: 500 11.5px/1.2 var(--font-num);
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum' 1;
}

.ed-card-rates span {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.ed-card-finance {
  min-width: 0;
}

.ed-card-quality {
  display: grid;
  gap: 5px;
  padding: 8px 10px;
  border: 1px solid var(--ed-line);
  border-radius: 10px;
  background: var(--ed-surface-soft);
  transition:
    border-color 160ms ease,
    background-color 160ms ease;
}

@media (hover: hover) and (pointer: fine) {
  .ed-card-quality:hover {
    border-color: color-mix(in srgb, var(--ed-accent) 44%, var(--ed-line-strong));
    background: color-mix(in srgb, var(--ed-accent-tint) 60%, var(--ed-surface-soft));
  }
}

.ed-card-ping {
  display: grid;
  grid-template-columns: minmax(78px, auto) minmax(0, 1fr);
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 3px 0;
  border: 0;
  background: transparent;
  color: var(--ed-ink);
  text-align: left;
  cursor: pointer;
  transition:
    transform 140ms var(--lnl-ease-out),
    opacity 140ms var(--lnl-ease-out);
}

.ed-card-ping:active {
  transform: scale(0.985);
}

.ed-card-tag-btn {
  padding: 2px 7px;
  border: 1px solid var(--ed-line);
  border-radius: 999px;
  background: var(--ed-surface-soft);
  color: var(--ed-muted);
  font: 500 10.5px/1.3 var(--font-sans);
  cursor: pointer;
  transition:
    color 140ms var(--lnl-ease-out),
    border-color 140ms var(--lnl-ease-out),
    background-color 140ms var(--lnl-ease-out);
}

.ed-card-tag-btn:focus-visible {
  outline: 2px solid var(--ed-accent);
  outline-offset: 1px;
}

@media (hover: hover) and (pointer: fine) {
  .ed-card-tag-btn:hover {
    border-color: color-mix(in srgb, var(--ed-accent) 44%, var(--ed-line-strong));
    background: var(--ed-accent-tint);
    color: var(--ed-accent-deep);
  }
}

.ed-card-tag-btn.is-active {
  border-color: color-mix(in srgb, var(--ed-accent) 44%, var(--ed-line-strong));
  background: var(--ed-accent-tint);
  color: var(--ed-accent-deep);
}

.ed-tag-more {
  padding: 2px 6px;
  border: 1px dashed var(--ed-line-strong);
  border-radius: 999px;
  color: var(--ed-muted);
  font: 500 10px/1.3 var(--font-num);
  cursor: help;
}

.ed-tag-hidden {
  padding: 2px 6px;
  border: 1px solid rgba(217, 119, 6, 0.36);
  border-radius: 999px;
  background: rgba(217, 119, 6, 0.1);
  color: #b45309;
  font: 500 10px/1.3 var(--font-sans);
}

.ed-tag-renew {
  padding: 2px 6px;
  border: 1px solid color-mix(in srgb, var(--ed-sage, #4d7c5f) 38%, var(--ed-line));
  border-radius: 999px;
  background: color-mix(in srgb, var(--ed-sage, #4d7c5f) 10%, transparent);
  color: var(--ed-sage, #4d7c5f);
  font: 500 10px/1.3 var(--font-sans);
}

.ed-card-ping + .ed-card-ping {
  padding-top: 6px;
  border-top: 1px dashed color-mix(in srgb, var(--ed-line-strong) 72%, transparent);
}

.ed-card-ping:focus-visible {
  outline: 2px solid var(--ed-accent);
  outline-offset: 2px;
  border-radius: 6px;
}

.ed-ping-meta {
  display: inline-flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
  font-variant-numeric: tabular-nums;
}

.ed-ping-title {
  color: var(--ed-muted);
  font-size: 11px;
  font-weight: 500;
}

.ed-ping-value {
  color: var(--ed-ink);
  font: 600 11px/1 var(--font-num);
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum' 1;
  transition: color 140ms ease;
}

@media (hover: hover) and (pointer: fine) {
  .ed-card-ping:hover .ed-ping-value {
    color: var(--ed-accent-deep, var(--ed-accent));
  }
}

.ed-ping-bars {
  display: grid;
  height: 7px;
  min-width: 0;
  gap: 3px;
  align-items: stretch;
}

.ed-card-ping [data-node-ping-bar] {
  display: block;
  width: 100%;
  min-width: 2px;
  height: 100%;
  border-radius: 999px;
  transform-origin: center;
  transition: transform 160ms var(--ed-ease-reveal);
}

@media (hover: hover) and (pointer: fine) {
  .ed-card-ping :deep([data-node-ping-bar]:hover) {
    transform: scaleY(1.3);
  }
}

.ed-card-tags {
  display: flex;
  min-height: 24px;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
}

.ed-tag-meta {
  padding: 2px 7px;
  border: 1px dashed color-mix(in srgb, var(--ed-line-strong) 62%, transparent);
  border-radius: 999px;
  background: transparent;
  color: var(--ed-subtle);
  font: 500 10px/1.3 var(--font-num);
  letter-spacing: 0.02em;
}

.ed-card-tags span {
  padding: 2px 7px;
  border: 1px solid var(--ed-line);
  border-radius: 999px;
  color: var(--ed-muted);
  font-size: 10.5px;
}

.ed-offline-overlay {
  position: absolute;
  inset: 0;
  z-index: 4;
  display: grid;
  place-items: center;
  pointer-events: none;
}

.ed-offline-pill {
  display: grid;
  justify-items: center;
  gap: 3px;
  padding: 10px 18px;
  border: 1px solid var(--ed-line-strong);
  border-radius: 999px;
  background: color-mix(in srgb, var(--ed-bg) 92%, transparent);
  backdrop-filter: blur(4px);
  text-align: center;
}

.ed-offline-pill strong {
  color: var(--ed-crimson);
  font-size: 12.5px;
  font-weight: 600;
}

.ed-offline-pill span {
  color: var(--ed-muted);
  font: 400 10.5px/1.2 var(--font-num);
  font-variant-numeric: tabular-nums;
}

.ed-node-card.is-motion-reduced,
.ed-node-card.is-motion-reduced .ed-metric-bar > span,
.ed-node-card.is-motion-reduced .ed-card-quality,
.ed-node-card.is-motion-reduced .ed-ping-bar,
.ed-node-card.is-motion-reduced .ed-card-remark-btn,
.ed-node-card.is-motion-reduced .ed-cycle-tag.is-gpu {
  transition: none;
}

.ed-node-card.is-motion-reduced:hover,
.ed-node-card.is-motion-reduced:active,
.ed-node-card.is-motion-reduced .ed-card-ping :deep([data-node-ping-bar]:hover) {
  transform: none;
}

@media (prefers-reduced-motion: reduce) {
  .ed-node-card,
  .ed-metric-bar > span,
  .ed-card-quality,
  .ed-ping-bar,
  .ed-card-remark-btn,
  .ed-cycle-tag.is-gpu {
    transition: none;
  }

  .ed-node-card:hover,
  .ed-node-card:active,
  .ed-card-ping :deep([data-node-ping-bar]:hover) {
    transform: none;
  }
}
</style>

<style>
html.dark .ed-tag-hidden {
  color: #fbbf24;
}

html.dark .ed-card-tag-btn.is-active {
  color: var(--ed-accent);
}
</style>
