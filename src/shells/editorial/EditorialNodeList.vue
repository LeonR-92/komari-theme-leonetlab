<script setup lang="ts">
import type { NodeData } from '@/stores/nodes'
import { Icon } from '@iconify/vue'
import { computed, watch } from 'vue'
import BillingPeriodPicker from '@/components/BillingPeriodPicker.vue'
import { DataTooltip } from '@/components/ui/data-tooltip'
import { useAppearanceController } from '@/composables/useAppearanceController'
import { compareNodesByKey, useFilteredNodes } from '@/composables/useFilteredNodes'
import { useFinanceRates } from '@/composables/useFinanceRates'
import { useMotionPreference } from '@/composables/useMotionPreference'
import { useStaggeredReveal } from '@/composables/useStaggeredReveal'
import EditorialPingCell from '@/shells/editorial/EditorialPingCell.vue'
import { useAppStore } from '@/stores/app'
import { formatNodeRecurringCost, formatRecurringCostTooltip, resolveCurrency } from '@/utils/financeHelper'
import {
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
import { isMobileLike, MOBILE_NO_MOVE_CLASS } from '@/utils/mobilePerf'
import { getOSImage, getOSName } from '@/utils/osImageHelper'
import { getRegionDisplayName, getRegionFlagUrl } from '@/utils/regionHelper'
import { getDaysUntilExpired, getExpireStatus, getExpireTextClass, parseTags } from '@/utils/tagHelper'
import { useVisibleMinuteClock } from '@/utils/visibleMinuteClock'

const props = defineProps<{
  nodes: NodeData[]
  transitionKey?: string
  suppressAppear?: boolean
}>()

const emit = defineEmits<{
  click: [node: NodeData]
  pingClick: [node: NodeData]
}>()

const appStore = useAppStore()
const minuteClock = useVisibleMinuteClock()
const { motionReduced } = useMotionPreference()
const { shellMorphActive, closeAppearancePanel } = useAppearanceController()
const { toggleListSort } = useFilteredNodes()
const { rates: exchangeRates, conversionAvailable, ensureFinanceRates } = useFinanceRates()

const METRIC_WHITESPACE_PATTERN = /\s+/g
const compactMetric = (value: string) => value.replace(METRIC_WHITESPACE_PATTERN, '')
const formatBytes = (bytes: number) => compactMetric(formatBytesWithConfig(bytes, appStore.byteDecimals))
const formatBytesPerSecond = (bytes: number) => compactMetric(formatBytesPerSecondWithConfig(bytes, appStore.byteDecimals))

type EditorialSortKey = '' | 'name' | 'status' | 'cpu' | 'mem' | 'disk' | 'speed' | 'traffic'

interface EditorialColumnConfig {
  key: EditorialSortKey | 'ping' | 'finance'
  label: string
  sortable: boolean
  alignRight?: boolean
}

const columns: EditorialColumnConfig[] = [
  { key: 'name', label: '节点', sortable: true },
  { key: 'status', label: '状态', sortable: true },
  { key: 'cpu', label: 'CPU', sortable: true },
  { key: 'mem', label: '内存', sortable: true },
  { key: 'disk', label: '磁盘', sortable: true },
  { key: 'speed', label: '实时吞吐', sortable: true },
  { key: 'traffic', label: '累计流量', sortable: true },
  { key: 'ping', label: '网络质量', sortable: false },
  { key: 'finance', label: '费用', sortable: false, alignRight: true },
]

const sortKey = computed<EditorialSortKey>(() => (appStore.nodeSortKey === 'rate' ? 'speed' : (appStore.nodeSortKey || '')) as EditorialSortKey)
const sortDir = computed<1 | -1>(() => appStore.nodeSortOrder === 'desc' ? -1 : 1)
const mobileSortOptions: Array<{ key: EditorialSortKey, label: string }> = [
  { key: '', label: '默认' },
  { key: 'name', label: '名称' },
  { key: 'status', label: '状态' },
  { key: 'cpu', label: 'CPU' },
  { key: 'mem', label: '内存' },
  { key: 'speed', label: '速率' },
]

function formatPercent(value: number, total: number): number {
  if (!(total > 0))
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

const sortedNodes = computed(() => {
  const list = [...props.nodes]
  const key = sortKey.value
  if (!key)
    return list
  const order = appStore.nodeSortOrder === 'desc' ? 'desc' : 'asc'
  return list.sort((a, b) => compareNodesByKey(a, b, key, order))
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

function applyMobileSort(key: EditorialSortKey) {
  cancelRowReveal()
  if (!key) {
    appStore.nodeSortKey = null
    appStore.nodeSortOrder = 'asc'
    return
  }
  toggleListSort(key)
}

function handleSort(col: EditorialColumnConfig) {
  if (!col.sortable)
    return
  cancelRowReveal()
  toggleListSort(col.key)
}

function toggleTagFilter(tag: string) {
  appStore.nodeTagFilter = appStore.nodeTagFilter === tag ? '' : tag
}

function getCustomTags(node: NodeData): string[] {
  return parseTags(node.tags).map(t => t.text)
}

function handleRowSurfaceClick(event: MouseEvent, node: NodeData) {
  const target = event.target as HTMLElement | null
  if (target?.closest('a, button, input, select, [role="button"]'))
    return
  if (event.metaKey || event.ctrlKey) {
    window.open(`/instance/${encodeURIComponent(node.uuid)}`, '_blank', 'noopener')
    return
  }
  emit('click', node)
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

function getExpiryBadge(node: NodeData): { text: string, className: string } | null {
  if (!node.expired_at)
    return null
  const status = getExpireStatus(node.expired_at)
  const days = getDaysUntilExpired(node.expired_at)
  const toneClass = node.price === 0 ? '' : getExpireTextClass(node.expired_at)
  if (status === 'expired')
    return { text: '已过期', className: toneClass || 'text-destructive' }
  if (status === 'long_term')
    return { text: '长期', className: '' }
  if (status !== 'none' && days !== null)
    return { text: `余 ${days} 天`, className: toneClass }
  return null
}

function costModel(node: NodeData) {
  const cost = formatNodeRecurringCost(
    node,
    appStore.nodeCardCurrency,
    exchangeRates.value,
    appStore.billingDisplayPeriod,
    conversionAvailable.value,
  )
  const formattedExp = formatDateTime(node.expired_at, 'YYYY-MM-DD')
  const exp = formattedExp !== '-' ? ` · 到期 ${formattedExp}` : ''
  return {
    cost,
    tooltip: `${formatRecurringCostTooltip(cost, appStore.billingDisplayPeriod)}${exp}`,
  }
}

const needsCurrencyConversion = computed(() => props.nodes.some(node => (
  Number(node.price) > 0 && resolveCurrency(node.currency) !== appStore.nodeCardCurrency
)))

watch(
  needsCurrencyConversion,
  (needed) => {
    if (needed)
      void ensureFinanceRates()
  },
  { immediate: true },
)
</script>

<template>
  <div class="ed-list-wrap" :class="{ 'is-motion-reduced': motionReduced, 'is-dark': appStore.isDark }">
    <div class="ed-list-mobile-sort lg:hidden" role="group" aria-label="移动端排序">
      <button
        v-for="item in mobileSortOptions"
        :key="item.key || 'default'"
        type="button"
        class="ed-mobile-sort-pill"
        :class="{ 'is-active': sortKey === item.key }"
        :aria-pressed="sortKey === item.key"
        @click="applyMobileSort(item.key)"
      >
        <span>{{ item.label }}</span>
        <i v-if="item.key && sortKey === item.key" aria-hidden="true">{{ sortDir === 1 ? '↑' : '↓' }}</i>
      </button>
    </div>

    <div class="ed-list-head" role="row">
      <div
        v-for="col in columns"
        :key="col.key"
        role="columnheader"
        class="ed-list-head-col"
        :class="[
          col.sortable && sortKey === col.key && 'is-sorted',
          col.alignRight && 'justify-end text-right',
        ]"
        :aria-sort="col.sortable ? (sortKey === col.key ? (sortDir === 1 ? 'ascending' : 'descending') : 'none') : undefined"
      >
        <button
          v-if="col.sortable"
          type="button"
          class="ed-list-head-btn"
          :aria-label="`按${col.label}排序`"
          @click="handleSort(col)"
        >
          <span>{{ col.label }}</span>
          <i
            class="ed-sort-indicator"
            :class="{ 'is-active': sortKey === col.key, 'is-desc': sortKey === col.key && sortDir === -1 }"
            aria-hidden="true"
          >{{ sortKey === col.key ? '↑' : '↕' }}</i>
        </button>
        <span v-else>{{ col.label }}</span>
      </div>
    </div>

    <TransitionGroup
      :appear="!motionReduced && !shellMorphActive && !props.suppressAppear"
      :css="!motionReduced"
      :move-class="isMobileLike ? MOBILE_NO_MOVE_CLASS : 'ed-list-move'"
      name="ed-list"
      tag="div"
      class="ed-list-rows relative"
      @before-leave="freezeLeavingRowRect"
      @leave-cancelled="clearLeavingRowRect"
    >
      <div
        v-for="(node, index) in sortedNodes"
        :key="node.uuid"
        :data-vt-node-row="node.uuid"
        class="ed-list-row"
        :class="{ 'is-offline': !node.online, 'is-initial-rise': rowRevealActive }"
        :style="{ '--ed-row-delay': `${Math.min(index, 13) * 38}ms` }"
        @click="handleRowSurfaceClick($event, node)"
      >
        <div class="ed-cell-name">
          <div class="ed-cell-name-main">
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
            <RouterLink
              :to="{ name: 'instance-detail', params: { id: node.uuid } }"
              class="ed-row-link ed-serif"
              @click.stop="closeAppearancePanel(false)"
            >
              {{ node.name }}
            </RouterLink>
            <span v-if="appStore.isLoggedIn && node.hidden" class="ed-row-hidden">已隐藏</span>
            <span
              v-if="getExpiryBadge(node)"
              class="ed-row-expiry"
              :class="getExpiryBadge(node)?.className"
            >
              {{ getExpiryBadge(node)?.text }}
            </span>
          </div>
          <div v-if="getCustomTags(node).length > 0" class="ed-row-tags">
            <button
              v-for="(tag, tagIndex) in getCustomTags(node).slice(0, 3)"
              :key="`${tag}-${tagIndex}`"
              type="button"
              class="ed-row-tag-btn"
              :class="{ 'is-active': appStore.nodeTagFilter === tag }"
              :aria-pressed="appStore.nodeTagFilter === tag"
              @click.stop="toggleTagFilter(tag)"
            >
              {{ tag }}
            </button>
          </div>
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
            <span :style="{ transform: `scaleX(${node.online ? Math.min(1, Math.max(0, (node.cpu ?? 0) / 100)) : 0})` }" />
          </div>
        </div>

        <div class="ed-cell-bar">
          <span class="ed-cell-sublabel lg:hidden">内存</span>
          <b>{{ formatPercent(node.ram, node.mem_total).toFixed(1) }}%</b>
          <div class="ed-row-meter" :class="toneClass(getStatus(formatPercent(node.ram, node.mem_total)))">
            <span :style="{ transform: `scaleX(${node.online ? formatPercent(node.ram, node.mem_total) / 100 : 0})` }" />
          </div>
        </div>

        <div class="ed-cell-bar">
          <span class="ed-cell-sublabel lg:hidden">磁盘</span>
          <b>{{ formatPercent(node.disk, node.disk_total).toFixed(1) }}%</b>
          <div class="ed-row-meter" :class="toneClass(getStatus(formatPercent(node.disk, node.disk_total)))">
            <span :style="{ transform: `scaleX(${node.online ? formatPercent(node.disk, node.disk_total) / 100 : 0})` }" />
          </div>
        </div>

        <div class="ed-cell-rates">
          <span class="ed-cell-sublabel lg:hidden">实时吞吐</span>
          <span>↑ {{ formatBytesPerSecond(node.net_out) }}</span>
          <small>↓ {{ formatBytesPerSecond(node.net_in) }}</small>
        </div>

        <div class="ed-cell-traffic">
          <span class="ed-cell-sublabel lg:hidden">累计流量</span>
          <DataTooltip
            portal
            placement="top"
            content-class="p-2.5 text-[11px]"
          >
            <span class="ed-traffic-text">
              {{ formatBytes(getTrafficUsed(node)) }} / {{ node.traffic_limit > 0 ? formatBytes(node.traffic_limit) : '∞' }}
              <em v-if="formatTrafficCycleShortBadge(node.traffic_cycle_mode)">
                {{ formatTrafficCycleShortBadge(node.traffic_cycle_mode) }}
              </em>
              <em v-if="node.traffic_calibrated" class="is-calibrated">已校准</em>
            </span>
            <template #content>
              <div class="grid gap-0.5 whitespace-nowrap">
                <span>↑ {{ formatBytes(node.net_total_up ?? 0) }} · ↓ {{ formatBytes(node.net_total_down ?? 0) }}</span>
                <span class="text-muted-foreground">计费策略：{{ formatTrafficLimitPolicy(node.traffic_limit_type) }}<template v-if="formatTrafficCycleCountdown(node.traffic_cycle_end, minuteClock)"> · {{ formatTrafficCycleCountdown(node.traffic_cycle_end, minuteClock) }}</template></span>
                <span
                  v-if="getTrafficCycleLabel(node)"
                  class="text-muted-foreground"
                >
                  {{ getTrafficCycleLabel(node) }}
                </span>
              </div>
            </template>
          </DataTooltip>
        </div>

        <div class="ed-cell-ping">
          <span class="ed-cell-sublabel lg:hidden">网络质量</span>
          <button
            type="button"
            class="ed-row-ping-btn"
            :aria-label="`查看 ${node.name} Ping 详情`"
            @click.stop="emit('pingClick', node)"
          >
            <EditorialPingCell :node="node" />
          </button>
        </div>

        <div class="ed-cell-finance">
          <span class="ed-cell-sublabel lg:hidden">费用</span>
          <div class="ed-cell-finance-main">
            <BillingPeriodPicker
              :text="costModel(node).cost.text"
              :tooltip="costModel(node).tooltip"
              variant="list"
              :disabled="costModel(node).cost.oneTime"
            />
            <Icon icon="tabler:arrow-right" :width="14" :height="14" class="ed-row-arrow hidden lg:inline-block" aria-hidden="true" />
          </div>
        </div>
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
.ed-list-wrap {
  border-top: 1px solid var(--ed-line);
}

.ed-list-mobile-sort {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 6px;
  padding: 10px 4px;
  border-bottom: 1px solid var(--ed-line);
  overflow-x: auto;
  scrollbar-width: none;
}

.ed-list-mobile-sort::-webkit-scrollbar {
  display: none;
}

.ed-mobile-sort-pill {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 3px;
  min-height: 32px;
  padding: 0 11px;
  border: 1px solid var(--ed-line);
  border-radius: 999px;
  background: var(--ed-surface-raised);
  color: var(--ed-muted);
  font: 500 12px/1 var(--font-sans);
  cursor: pointer;
  transition:
    border-color 140ms ease,
    background-color 140ms ease,
    color 140ms ease,
    transform 120ms var(--ed-ease-reveal);
}

.ed-mobile-sort-pill i {
  font-style: normal;
  font-family: var(--font-mono);
  font-size: 10.5px;
}

.ed-mobile-sort-pill.is-active {
  border-color: color-mix(in srgb, var(--ed-accent) 44%, var(--ed-line-strong));
  background: var(--ed-accent-tint);
  color: var(--ed-accent-deep);
  font-weight: 600;
}

.ed-list-wrap.is-dark .ed-mobile-sort-pill.is-active {
  color: var(--ed-accent);
}

.ed-mobile-sort-pill:active {
  transform: scale(0.95);
}

.ed-mobile-sort-pill:focus-visible {
  outline: 2px solid var(--ed-accent);
  outline-offset: 2px;
}

.ed-list-head {
  display: none;
}

.ed-list-head-col {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.ed-list-head-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 4px;
  margin: -2px -4px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: inherit;
  font: inherit;
  letter-spacing: inherit;
  text-transform: inherit;
  cursor: pointer;
  user-select: none;
  transition:
    color 150ms ease,
    transform 120ms var(--ed-ease-reveal);
}

.ed-list-head-btn:active {
  transform: scale(0.97);
}

.ed-list-head-btn:focus-visible {
  outline: 2px solid var(--ed-accent);
  outline-offset: 2px;
}

@media (hover: hover) and (pointer: fine) {
  .ed-list-head-btn:hover {
    color: var(--ed-ink);
  }
  .ed-list-head-btn:hover .ed-sort-indicator {
    opacity: 0.8;
  }
}

.ed-list-head-col.is-sorted {
  color: var(--ed-accent);
  font-weight: 600;
  text-decoration: underline;
  text-decoration-color: color-mix(in srgb, var(--ed-accent) 45%, transparent);
  text-underline-offset: 5px;
}

.ed-sort-indicator {
  display: inline-block;
  font-style: normal;
  font-size: 10px;
  opacity: 0.36;
  transition:
    opacity 150ms var(--lnl-ease-out),
    color 150ms var(--lnl-ease-out),
    transform 180ms var(--lnl-ease-out);
}

.ed-sort-indicator.is-active {
  color: var(--ed-accent);
  opacity: 1;
}

.ed-sort-indicator.is-desc {
  transform: rotate(180deg);
}

.ed-row-hidden {
  flex: none;
  padding: 1px 5px;
  border: 1px solid rgba(217, 119, 6, 0.36);
  border-radius: 4px;
  background: rgba(217, 119, 6, 0.1);
  color: #b45309;
  font: 500 9.5px/1.3 var(--font-sans);
}

.ed-list-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 14px;
  padding: 16px 12px;
  border-bottom: 1px solid var(--ed-line);
  cursor: pointer;
  transition:
    background-color 160ms ease,
    box-shadow 160ms ease,
    transform 140ms var(--ed-ease-reveal);
}

.ed-list-row:active:not(:has(button:active, a:active)) {
  transform: scale(0.996);
}

@media (min-width: 640px) and (max-width: 1023px) {
  .ed-list-row {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .ed-cell-status {
    grid-column: 1 / -1;
  }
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
    background: color-mix(in srgb, var(--ed-accent-tint) 42%, var(--ed-surface-soft));
    box-shadow: inset 3px 0 0 var(--ed-accent);
  }
  .ed-list-row:hover .ed-row-arrow {
    opacity: 1;
    color: var(--ed-accent);
    transform: translateX(3px);
  }
}

.ed-list-row:has(.ed-row-link:focus-visible) {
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
  flex-direction: column;
  gap: 4px;
}

.ed-cell-name-main {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: 8px;
}

.ed-row-link {
  overflow: hidden;
  color: inherit;
  font-size: 15px;
  font-weight: 600;
  text-decoration: none;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ed-row-link:focus-visible {
  outline: none;
}

.ed-row-tags {
  display: flex;
  min-width: 0;
  flex-wrap: nowrap;
  align-items: center;
  gap: 4px;
  overflow: hidden;
}

.ed-row-tag-btn {
  flex: none;
  max-width: 96px;
  overflow: hidden;
  padding: 1px 6px;
  border: 1px solid var(--ed-line);
  border-radius: 999px;
  background: transparent;
  color: var(--ed-muted);
  font: 500 10px/1.3 var(--font-sans);
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
  transition:
    color 140ms ease,
    border-color 140ms ease,
    background-color 140ms ease;
}

.ed-row-tag-btn:focus-visible {
  outline: 2px solid var(--ed-accent);
  outline-offset: 1px;
}

@media (hover: hover) and (pointer: fine) {
  .ed-row-tag-btn:hover {
    border-color: color-mix(in srgb, var(--ed-accent) 44%, var(--ed-line-strong));
    color: var(--ed-ink);
  }
}

.ed-row-tag-btn.is-active {
  border-color: color-mix(in srgb, var(--ed-accent) 46%, var(--ed-line-strong));
  background: var(--ed-accent-tint);
  color: var(--ed-accent-text, var(--ed-accent-deep));
}

@media (min-width: 1024px) {
  .ed-cell-name {
    grid-column: auto;
  }
}

.ed-row-expiry {
  flex: none;
  padding: 1px 6px;
  border: 1px solid var(--ed-line);
  border-radius: 999px;
  color: var(--ed-muted);
  font: 500 10px/1.2 var(--font-sans);
  font-variant-numeric: tabular-nums;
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
  font: 600 12px/1.2 var(--font-num);
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum' 1;
}

.ed-row-meter {
  height: 3px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--lnl-track);
}

.ed-row-meter > span {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 999px;
  transform-origin: left center;
  transition:
    transform 320ms var(--ed-ease-reveal),
    background-color 260ms ease;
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
  font: 500 11.5px/1.25 var(--font-num);
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum' 1;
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
  font: 500 11.5px/1.2 var(--font-num);
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum' 1;
  cursor: pointer;
  transition:
    border-color 150ms ease,
    background-color 150ms ease,
    color 150ms ease,
    transform 150ms var(--ed-ease-reveal);
}

@media (hover: hover) and (pointer: fine) {
  .ed-row-ping-btn:hover {
    border-color: var(--ed-accent);
    background: var(--ed-accent-tint);
    color: var(--ed-accent);
  }
}

.ed-row-ping-btn:active {
  transform: scale(0.96);
}

.ed-row-ping-btn:focus-visible {
  outline: 2px solid var(--ed-accent);
  outline-offset: 2px;
}

.ed-list-row.is-initial-rise {
  animation: ed-row-rise-up 440ms var(--ed-row-delay, 0ms) cubic-bezier(0.22, 1, 0.36, 1) both;
}

@keyframes ed-row-rise-up {
  from {
    opacity: 0;
    transform: translate3d(0, 16px, 0);
  }
  to {
    opacity: 1;
    transform: translate3d(0, 0, 0);
  }
}

.ed-list-enter-active {
  transition:
    opacity 220ms var(--lnl-ease-out),
    transform 260ms var(--ed-ease-reveal);
  transition-delay: var(--ed-row-delay, 0ms);
}

.ed-list-leave-active {
  transition:
    opacity 170ms var(--lnl-ease-in),
    transform 180ms var(--lnl-ease-in);
}

.ed-list-move {
  transition: transform 240ms var(--lnl-ease-out);
}

.ed-list-enter-from {
  opacity: 0;
  transform: translate3d(0, 6px, 0);
}

.ed-list-leave-to {
  opacity: 0;
  transform: translate3d(0, -6px, 0);
}

.ed-row-ping-btn small {
  color: var(--ed-subtle);
}

.ed-cell-ping,
.ed-cell-finance {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
}

.ed-cell-finance-main {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 8px;
}

@media (min-width: 1024px) {
  .ed-cell-ping,
  .ed-cell-finance {
    flex-direction: row;
    align-items: center;
  }

  .ed-cell-finance,
  .ed-cell-finance-main {
    justify-content: flex-end;
  }
}

.ed-row-arrow {
  color: var(--ed-accent);
  opacity: 0.35;
  transition:
    opacity 160ms ease,
    transform 180ms var(--ed-ease-snappy);
}

.ed-list-wrap.is-motion-reduced .ed-list-row.is-initial-rise {
  animation: none;
}

.ed-list-wrap.is-motion-reduced .ed-list-enter-active,
.ed-list-wrap.is-motion-reduced .ed-list-leave-active,
.ed-list-wrap.is-motion-reduced .ed-list-move {
  transition: none;
  transition-delay: 0ms;
}

.ed-list-wrap.is-motion-reduced .ed-list-row,
.ed-list-wrap.is-motion-reduced .ed-row-arrow,
.ed-list-wrap.is-motion-reduced .ed-row-meter > span,
.ed-list-wrap.is-motion-reduced .ed-row-ping-btn,
.ed-list-wrap.is-motion-reduced .ed-mobile-sort-pill {
  transition: none;
  transform: none;
}

@media (pointer: coarse) {
  .ed-mobile-sort-pill,
  .ed-row-ping-btn {
    min-height: 44px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .ed-list-row.is-initial-rise {
    animation: none;
  }

  .ed-list-enter-active,
  .ed-list-leave-active,
  .ed-list-move {
    transition: none;
    transition-delay: 0ms;
  }

  .ed-list-row,
  .ed-row-arrow,
  .ed-row-meter > span,
  .ed-row-ping-btn,
  .ed-mobile-sort-pill {
    transition: none;
    transform: none;
  }
}
</style>

<style>
html.dark .ed-row-hidden {
  color: #fbbf24;
}
</style>
