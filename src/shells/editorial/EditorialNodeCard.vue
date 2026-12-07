<script setup lang="ts">
import type { NodeData } from '@/stores/nodes'
import { Icon } from '@iconify/vue'
import { computed, watch } from 'vue'
import BillingPeriodPicker from '@/components/BillingPeriodPicker.vue'
import { DataTooltip } from '@/components/ui/data-tooltip'
import { useFinanceRates } from '@/composables/useFinanceRates'
import { useMotionPreference } from '@/composables/useMotionPreference'
import { useNodePingDisplay } from '@/composables/useNodePingDisplay'
import { useAppStore } from '@/stores/app'
import { formatNodeRecurringCost, formatRecurringCostTooltip, resolveCurrency } from '@/utils/financeHelper'
import {
  formatBytesPerSecondWithConfig,
  formatBytesWithConfig,
  formatDateTime,
  formatTrafficCycleLabel,
  formatTrafficCycleShortBadge,
  formatUptimeWithFormat,
  getStatus,
} from '@/utils/helper'
import { getOSImage, getOSName } from '@/utils/osImageHelper'
import { getRegionDisplayName, getRegionFlagUrl } from '@/utils/regionHelper'
import { parseTags } from '@/utils/tagHelper'

const props = defineProps<{ node: NodeData }>()

const emit = defineEmits<{
  click: []
  pingClick: [node: NodeData]
}>()

const appStore = useAppStore()
const { motionReduced } = useMotionPreference()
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
))
const trafficCycleBadge = computed(() => formatTrafficCycleShortBadge(props.node.traffic_cycle_mode))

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
const memPercentage = computed(() => Math.min(100, Math.max(0, (props.node.ram ?? 0) / (props.node.mem_total || 1) * 100)))
const memStatus = computed(() => getStatus(memPercentage.value))
const diskPercentage = computed(() => Math.min(100, Math.max(0, (props.node.disk ?? 0) / (props.node.disk_total || 1) * 100)))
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
  const expiry = props.node.expired_at ? ` · 到期 ${expiredDate.value}` : ''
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

const customTags = computed(() => parseTags(props.node.tags).map(t => t.text).slice(0, 3))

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
    role="link"
    tabindex="0"
    :aria-label="`${props.node.name} 节点详情`"
    @click="emit('click')"
    @keydown.enter.self="emit('click')"
    @keydown.space.prevent.self="emit('click')"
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
          {{ props.node.name }}
        </h3>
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
            <span :style="{ width: props.node.online ? `${Math.min(100, Math.max(0, props.node.cpu ?? 0))}%` : '0%' }" />
          </div>
          <strong class="ed-metric-val">{{ (props.node.cpu ?? 0).toFixed(1) }}%</strong>
        </div>

        <div class="ed-metric-row">
          <div class="ed-metric-label">
            <span>内存</span>
            <small>{{ formatBytes(props.node.ram) }}/{{ formatBytes(props.node.mem_total) }}</small>
          </div>
          <div class="ed-metric-bar" :class="toneClass(memStatus)">
            <span :style="{ width: props.node.online ? `${memPercentage}%` : '0%' }" />
          </div>
          <strong class="ed-metric-val">{{ memPercentage.toFixed(1) }}%</strong>
        </div>

        <div class="ed-metric-row">
          <div class="ed-metric-label">
            <span>磁盘</span>
            <small>{{ formatBytes(props.node.disk) }}/{{ formatBytes(props.node.disk_total) }}</small>
          </div>
          <div class="ed-metric-bar" :class="toneClass(diskStatus)">
            <span :style="{ width: props.node.online ? `${diskPercentage}%` : '0%' }" />
          </div>
          <strong class="ed-metric-val">{{ diskPercentage.toFixed(1) }}%</strong>
        </div>

        <div class="ed-metric-row">
          <div class="ed-metric-label" :title="trafficCycleLabel || undefined">
            <span>
              流量
              <em v-if="trafficCycleBadge" class="ed-cycle-tag">{{ trafficCycleBadge }}</em>
            </span>
            <small>{{ trafficDisplay }}</small>
          </div>
          <div class="ed-metric-bar is-slate">
            <span :style="{ width: props.node.online && hasTrafficLimit ? `${trafficPercentage}%` : props.node.online ? '100%' : '0%', opacity: hasTrafficLimit ? 1 : 0.28 }" />
          </div>
          <strong class="ed-metric-val">{{ hasTrafficLimit ? `${trafficPercentage.toFixed(0)}%` : '无限额' }}</strong>
        </div>
      </div>

      <div class="ed-card-sub">
        <div class="ed-card-rates">
          <span title="上传速率"><Icon icon="tabler:chevron-up" :width="12" :height="12" />{{ formatBytesPerSecond(props.node.net_out) }}</span>
          <span title="下载速率"><Icon icon="tabler:chevron-down" :width="12" :height="12" />{{ formatBytesPerSecond(props.node.net_in) }}</span>
        </div>
        <div class="ed-card-finance" @click.stop>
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
              placement="top"
              :content="bar.tooltip"
              class="block h-full min-w-0 w-full"
            >
              <span data-node-ping-bar class="ed-ping-bar" :class="bar.className" />
            </DataTooltip>
          </div>
        </button>
      </div>

      <div v-if="customTags.length" class="ed-card-tags">
        <span v-for="tag in customTags" :key="tag">{{ tag }}</span>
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
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 14px;
  padding: 20px;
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
  padding: 16px 18px;
  gap: 12px;
}

@media (hover: hover) and (pointer: fine) {
  .ed-node-card:hover {
    background: color-mix(in srgb, var(--ed-surface-raised) 94%, var(--ed-surface-soft));
    box-shadow: var(--ed-ring-card-hover, 0 0 0 1px var(--ed-line-strong));
    transform: translate3d(0, -2px, 0);
  }
}

.ed-node-card:active {
  transform: scale(0.992);
}

.ed-node-card:focus-visible {
  outline: 2px solid var(--ed-accent);
  outline-offset: 2px;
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
  flex-direction: column;
  gap: 12px;
}

.ed-node-card.is-offline .ed-card-body {
  opacity: 0.48;
  filter: saturate(0.45);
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
  font: 400 11px/1.2 var(--font-mono);
  font-variant-numeric: tabular-nums;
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

.ed-metric-val {
  grid-column: 2;
  grid-row: 1 / span 2;
  justify-self: end;
  font: 600 12.5px/1.2 var(--font-mono);
  font-variant-numeric: tabular-nums;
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
  height: 100%;
  border-radius: 999px;
  transition: width 360ms var(--ed-ease-reveal);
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
  background: var(--ed-slate);
}

.ed-card-sub {
  display: flex;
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
  font: 500 11.5px/1.2 var(--font-mono);
  font-variant-numeric: tabular-nums;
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

.ed-card-quality:hover {
  border-color: color-mix(in srgb, var(--ed-accent) 44%, var(--ed-line-strong));
  background: color-mix(in srgb, var(--ed-accent) 5%, var(--ed-surface-soft));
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
  font: 600 11px/1 var(--font-mono);
  transition: color 140ms ease;
}

.ed-card-ping:hover .ed-ping-value {
  color: var(--ed-accent-deep, var(--ed-accent));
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

.ed-card-ping :deep([data-node-ping-bar]:hover) {
  transform: scaleY(1.3);
}

.ed-card-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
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
  font: 400 10.5px/1.2 var(--font-mono);
}

.ed-node-card.is-motion-reduced,
.ed-node-card.is-motion-reduced .ed-metric-bar > span,
.ed-node-card.is-motion-reduced .ed-card-quality,
.ed-node-card.is-motion-reduced .ed-ping-bar {
  transition: none;
  transform: none;
}

@media (prefers-reduced-motion: reduce) {
  .ed-node-card,
  .ed-metric-bar > span,
  .ed-card-quality,
  .ed-ping-bar {
    transition: none;
    transform: none;
  }
}
</style>
