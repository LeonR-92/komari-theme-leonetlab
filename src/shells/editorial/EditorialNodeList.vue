<script setup lang="ts">
import type { NodeData } from '@/stores/nodes'
import { Icon } from '@iconify/vue'
import { watch } from 'vue'
import BillingPeriodPicker from '@/components/BillingPeriodPicker.vue'
import { DataTooltip } from '@/components/ui/data-tooltip'
import { useFinanceRates } from '@/composables/useFinanceRates'
import { useMotionPreference } from '@/composables/useMotionPreference'
import EditorialPingCell from '@/shells/editorial/EditorialPingCell.vue'
import { useAppStore } from '@/stores/app'
import { formatNodeRecurringCost, formatRecurringCostTooltip } from '@/utils/financeHelper'
import {
  formatBytesPerSecondWithConfig,
  formatBytesWithConfig,
  formatDateTime,
  formatTrafficCycleLabel,
  formatTrafficCycleShortBadge,
  formatUptimeWithFormat,
  getStatus,
} from '@/utils/helper'
import { MOBILE_NO_MOVE_CLASS } from '@/utils/mobilePerf'
import { getOSImage, getOSName } from '@/utils/osImageHelper'
import { getRegionDisplayName, getRegionFlagUrl } from '@/utils/regionHelper'

const props = defineProps<{
  nodes: NodeData[]
  transitionKey?: string
}>()

const emit = defineEmits<{
  click: [node: NodeData]
  pingClick: [node: NodeData]
}>()

const appStore = useAppStore()
const { motionReduced } = useMotionPreference()
const { rates: exchangeRates, conversionAvailable, ensureFinanceRates } = useFinanceRates()

const METRIC_WHITESPACE_PATTERN = /\s+/g
const compactMetric = (value: string) => value.replace(METRIC_WHITESPACE_PATTERN, '')
const formatBytes = (bytes: number) => compactMetric(formatBytesWithConfig(bytes, appStore.byteDecimals))
const formatBytesPerSecond = (bytes: number) => compactMetric(formatBytesPerSecondWithConfig(bytes, appStore.byteDecimals))

function formatPercent(value: number, total: number): number {
  if (!total)
    return 0
  return Math.min(100, Math.max(0, (value / total) * 100))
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

function liveStateLabel(node: NodeData): string {
  if (!node.online)
    return '离线'
  if (!(node.uptime > 0))
    return '在线 —'
  return `在线 ${Math.max(1, Math.round(node.uptime / 86_400))}天`
}

function toneClass(status: string): string {
  if (status === 'error')
    return 'is-danger'
  if (status === 'warning')
    return 'is-warn'
  return 'is-ok'
}

function costModel(node: NodeData) {
  const cost = formatNodeRecurringCost(
    node,
    appStore.nodeCardCurrency,
    exchangeRates.value,
    appStore.billingDisplayPeriod,
    conversionAvailable.value,
  )
  const exp = node.expired_at ? ` · 到期 ${formatDateTime(node.expired_at, 'YYYY-MM-DD')}` : ''
  return {
    cost,
    tooltip: `${formatRecurringCostTooltip(cost, appStore.billingDisplayPeriod)}${exp}`,
  }
}

watch(
  () => props.nodes.some(node => Number(node.price) > 0),
  (hasPriced) => {
    if (hasPriced)
      void ensureFinanceRates()
  },
  { immediate: true },
)
</script>

<template>
  <div class="ed-list-wrap" :class="{ 'is-motion-reduced': motionReduced }">
    <div class="ed-list-head" aria-hidden="true">
      <span>节点</span>
      <span>状态</span>
      <span>CPU</span>
      <span>内存</span>
      <span>磁盘</span>
      <span>实时吞吐</span>
      <span>累计流量</span>
      <span>网络质量</span>
      <span class="text-right">费用</span>
    </div>

    <TransitionGroup
      :appear="false"
      :css="!motionReduced"
      :move-class="MOBILE_NO_MOVE_CLASS"
      name="ed-list"
      tag="div"
      class="ed-list-rows"
    >
      <div
        v-for="node in props.nodes"
        :key="`${props.transitionKey ?? 'all'}:${node.uuid}`"
        :data-vt-node-row="node.uuid"
        class="ed-list-row"
        :class="{ 'is-offline': !node.online }"
        role="link"
        tabindex="0"
        :aria-label="`${node.name} 节点详情`"
        @click="emit('click', node)"
        @keydown.enter.self="emit('click', node)"
        @keydown.space.prevent.self="emit('click', node)"
      >
        <div class="ed-cell-name">
          <img
            v-if="node.region?.trim()"
            :src="getRegionFlagUrl(node.region)"
            :alt="getRegionDisplayName(node.region)"
            class="ed-row-flag"
          >
          <img
            v-if="node.os"
            :src="getOSImage(node.os)"
            :alt="getOSName(node.os)"
            class="ed-row-os"
          >
          <strong class="ed-serif">{{ node.name }}</strong>
        </div>

        <div class="ed-cell-status">
          <span
            class="ed-row-status"
            :class="node.online ? 'is-online' : 'is-offline'"
            :title="node.online && node.uptime > 0 ? formatUptimeWithFormat(node.uptime, 'hour') : formatDateTime(node.time)"
          >
            <i aria-hidden="true" />
            {{ liveStateLabel(node) }}
          </span>
        </div>

        <div class="ed-cell-bar">
          <span class="ed-cell-sublabel lg:hidden">CPU</span>
          <b>{{ (node.cpu ?? 0).toFixed(1) }}%</b>
          <div class="ed-row-meter" :class="toneClass(getStatus(node.cpu ?? 0))">
            <span :style="{ width: node.online ? `${Math.min(100, Math.max(0, node.cpu ?? 0))}%` : '0%' }" />
          </div>
        </div>

        <div class="ed-cell-bar">
          <span class="ed-cell-sublabel lg:hidden">内存</span>
          <b>{{ formatPercent(node.ram, node.mem_total).toFixed(1) }}%</b>
          <div class="ed-row-meter" :class="toneClass(getStatus(formatPercent(node.ram, node.mem_total)))">
            <span :style="{ width: node.online ? `${formatPercent(node.ram, node.mem_total)}%` : '0%' }" />
          </div>
        </div>

        <div class="ed-cell-bar">
          <span class="ed-cell-sublabel lg:hidden">磁盘</span>
          <b>{{ formatPercent(node.disk, node.disk_total).toFixed(1) }}%</b>
          <div class="ed-row-meter" :class="toneClass(getStatus(formatPercent(node.disk, node.disk_total)))">
            <span :style="{ width: node.online ? `${formatPercent(node.disk, node.disk_total)}%` : '0%' }" />
          </div>
        </div>

        <div class="ed-cell-rates">
          <span>↑ {{ formatBytesPerSecond(node.net_out) }}</span>
          <small>↓ {{ formatBytesPerSecond(node.net_in) }}</small>
        </div>

        <div class="ed-cell-traffic">
          <DataTooltip
            v-if="formatTrafficCycleLabel(node.traffic_cycle_mode, node.traffic_reset_day, node.traffic_cycle_start, node.traffic_cycle_end, node.traffic_calibrated)"
            :content="formatTrafficCycleLabel(node.traffic_cycle_mode, node.traffic_reset_day, node.traffic_cycle_start, node.traffic_cycle_end, node.traffic_calibrated)!"
            placement="top"
            content-class="whitespace-nowrap px-2 py-1 text-[11px]"
          >
            <span class="ed-traffic-text">
              {{ formatBytes(getTrafficUsed(node)) }} / {{ node.traffic_limit > 0 ? formatBytes(node.traffic_limit) : '∞' }}
              <em v-if="formatTrafficCycleShortBadge(node.traffic_cycle_mode)">
                {{ formatTrafficCycleShortBadge(node.traffic_cycle_mode) }}
              </em>
            </span>
          </DataTooltip>
          <span v-else class="ed-traffic-text">
            {{ formatBytes(getTrafficUsed(node)) }} / {{ node.traffic_limit > 0 ? formatBytes(node.traffic_limit) : '∞' }}
          </span>
        </div>

        <div class="ed-cell-ping">
          <button
            type="button"
            class="ed-row-ping-btn"
            :aria-label="`查看 ${node.name} Ping 详情`"
            @click.stop="emit('pingClick', node)"
          >
            <EditorialPingCell :node="node" />
          </button>
        </div>

        <div class="ed-cell-finance" @click.stop>
          <BillingPeriodPicker
            :text="costModel(node).cost.text"
            :tooltip="costModel(node).tooltip"
            variant="list"
            :disabled="costModel(node).cost.oneTime"
          />
          <Icon icon="tabler:arrow-right" :width="14" :height="14" class="ed-row-arrow hidden lg:inline-block" aria-hidden="true" />
        </div>
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.ed-list-wrap {
  border-top: 1px solid var(--ed-line);
}

.ed-list-head {
  display: none;
}

.ed-list-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 14px;
  padding: 16px 12px;
  border-bottom: 1px solid var(--ed-line);
  cursor: pointer;
  transition: background-color 160ms ease;
}

@media (min-width: 1024px) {
  .ed-list-head,
  .ed-list-row {
    display: grid;
    grid-template-columns: minmax(170px, 1.4fr) 92px 88px 88px 88px 124px 134px 110px minmax(112px, 1fr);
    align-items: center;
    gap: 12px;
    padding: 13px 12px;
  }

  .ed-list-head {
    border-bottom: 1px solid var(--ed-line-strong);
    color: var(--ed-subtle);
    font: 500 11px/1.2 var(--font-mono);
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
}

@media (hover: hover) and (pointer: fine) {
  .ed-list-row:hover {
    background: var(--ed-surface-soft);
  }
  .ed-list-row:hover .ed-row-arrow {
    opacity: 1;
    transform: translateX(3px);
  }
}

.ed-list-row:focus-visible {
  outline: 2px solid var(--ed-accent);
  outline-offset: -2px;
}

.ed-list-row.is-offline {
  opacity: 0.72;
}

.ed-cell-name {
  grid-column: 1 / -1;
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 8px;
}

@media (min-width: 1024px) {
  .ed-cell-name {
    grid-column: auto;
  }
}

.ed-cell-name strong {
  overflow: hidden;
  font-size: 15px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ed-row-flag {
  width: 17px;
  height: 12px;
  flex: none;
  border-radius: 2px;
  object-fit: cover;
}

.ed-row-os {
  width: 15px;
  height: 15px;
  flex: none;
  object-fit: contain;
}

.ed-row-status {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border: 1px solid var(--ed-line);
  border-radius: 999px;
  font: 500 11px/1.2 var(--font-sans);
  font-variant-numeric: tabular-nums;
}

.ed-row-status i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
}

.ed-row-status.is-online {
  color: var(--ed-sage);
}

.ed-row-status.is-online i {
  background: var(--ed-sage);
}

.ed-row-status.is-offline {
  color: var(--ed-crimson);
}

.ed-row-status.is-offline i {
  background: var(--ed-crimson);
}

.ed-cell-bar {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-variant-numeric: tabular-nums;
}

.ed-cell-sublabel {
  color: var(--ed-subtle);
  font-size: 10.5px;
}

.ed-cell-bar b {
  font: 600 12px/1.2 var(--font-mono);
}

.ed-row-meter {
  height: 3px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--lnl-track);
}

.ed-row-meter > span {
  display: block;
  height: 100%;
  border-radius: 999px;
}

.ed-row-meter.is-ok > span {
  background: var(--ed-sage);
}

.ed-row-meter.is-warn > span {
  background: var(--ed-ochre);
}

.ed-row-meter.is-danger > span {
  background: var(--ed-crimson);
}

.ed-cell-rates,
.ed-cell-traffic {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font: 500 11.5px/1.25 var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.ed-cell-rates small {
  color: var(--ed-muted);
}

.ed-traffic-text {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}

.ed-traffic-text em {
  padding: 0 4px;
  border: 1px solid var(--ed-line);
  border-radius: 4px;
  color: var(--ed-muted);
  font-size: 10px;
  font-style: normal;
}

.ed-row-ping-btn {
  display: inline-flex;
  align-items: baseline;
  gap: 6px;
  padding: 4px 9px;
  border: 1px solid var(--ed-line);
  border-radius: 999px;
  background: var(--ed-surface-raised);
  color: var(--ed-ink);
  font: 500 11.5px/1.2 var(--font-mono);
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition:
    border-color 150ms ease,
    background-color 150ms ease,
    color 150ms ease,
    transform 150ms var(--ed-ease-reveal);
}

.ed-row-ping-btn:hover {
  border-color: var(--ed-accent);
  background: var(--ed-accent-tint);
  color: var(--ed-accent);
}

.ed-row-ping-btn:active {
  transform: scale(0.96);
}

.ed-list-enter-active,
.ed-list-leave-active {
  transition:
    opacity 220ms ease,
    transform 260ms var(--ed-ease-reveal);
}

.ed-list-enter-from,
.ed-list-leave-to {
  opacity: 0;
  transform: translate3d(0, 6px, 0);
}

.ed-row-ping-btn small {
  color: var(--ed-subtle);
}

.ed-cell-finance {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}

.ed-row-arrow {
  color: var(--ed-accent);
  opacity: 0.35;
  transition:
    opacity 160ms ease,
    transform 180ms var(--ed-ease-snappy);
}

.ed-list-wrap.is-motion-reduced .ed-list-row,
.ed-list-wrap.is-motion-reduced .ed-row-arrow {
  transition: none;
  transform: none;
}

@media (prefers-reduced-motion: reduce) {
  .ed-list-row,
  .ed-row-arrow {
    transition: none;
    transform: none;
  }
}
</style>
