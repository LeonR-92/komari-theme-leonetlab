<script setup lang="ts">
import type { NodeData } from '@/stores/nodes'
import { Icon } from '@iconify/vue'
import { useDocumentVisibility, useIntervalFn, useNow } from '@vueuse/core'
import { computed, defineAsyncComponent, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import MarkdownRenderer from '@/components/MarkdownRenderer.vue'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty } from '@/components/ui/empty'
import { Input } from '@/components/ui/input'
import { useAppearanceController } from '@/composables/useAppearanceController'
import { useFinanceRates } from '@/composables/useFinanceRates'
import { useMotionPreference } from '@/composables/useMotionPreference'
import { useAppStore } from '@/stores/app'
import { useNodesStore } from '@/stores/nodes'
import * as financeHelper from '@/utils/financeHelper'
import { isNodeInGroup, parseNodeGroups } from '@/utils/groupHelper'
import { formatBytesPerSecondWithConfig, formatBytesWithConfig } from '@/utils/helper'
import { MOBILE_NO_MOVE_CLASS } from '@/utils/mobilePerf'
import { isRegionMatch } from '@/utils/regionHelper'

const EditorialNodeCard = defineAsyncComponent(() => import('@/shells/editorial/EditorialNodeCard.vue'))
const EditorialNodeList = defineAsyncComponent(() => import('@/shells/editorial/EditorialNodeList.vue'))
const NodeEarthMaps = defineAsyncComponent(() => import('@/components/NodeEarthMaps.vue'))
const PingChart = defineAsyncComponent(() => import('@/components/PingChart.vue'))

const appStore = useAppStore()
const nodesStore = useNodesStore()
const router = useRouter()
const { motionReduced } = useMotionPreference()
const { closeAppearancePanel, shellMorphActive } = useAppearanceController()
const { rates: exchangeRates, ensureFinanceRates } = useFinanceRates()
const { now, pause: pauseClock, resume: resumeClock } = useNow({ interval: 60_000, controls: true })
const documentVisibility = useDocumentVisibility()

const expiryRotationIndex = ref(0)
const EXPIRY_WARNING_MS = 3 * 24 * 60 * 60 * 1000
const searchText = ref('')
const debouncedSearchText = ref('')
const searchOpen = ref(false)
const selectedPingNodeUuid = ref<string | null>(null)
const pingDialogOpen = ref(false)
const groupNavRef = ref<HTMLElement | null>(null)
const groupIndicator = ref({ left: 0, width: 0, visible: false })
const groupIndicatorStyle = computed(() => ({
  transform: `translate3d(${groupIndicator.value.left}px, 0, 0)`,
  width: `${groupIndicator.value.width}px`,
  opacity: groupIndicator.value.visible ? 1 : 0,
}))
let pingDialogCleanupTimer: number | null = null
let searchDebounceTimer: number | null = null
let groupNavObserver: ResizeObserver | null = null

const showEarth = computed(() => appStore.earthViewMode === 'earth' || appStore.earthViewMode === 'earth-stop')
const showMaps = computed(() => appStore.earthViewMode === 'maps')
const showVisualStage = computed(() => showEarth.value || showMaps.value)

const groups = computed(() => {
  const groupSet = new Set<string>()
  nodesStore.nodes.forEach((node) => {
    parseNodeGroups(node.group).forEach(group => groupSet.add(group))
  })
  return [
    { name: 'all', label: '全部节点' },
    ...Array.from(groupSet).map(name => ({ name, label: name })),
  ]
})

const groupNodeList = computed(() => {
  const list = appStore.nodeSelectedGroup === 'all'
    ? [...nodesStore.nodes]
    : nodesStore.nodes.filter(node => isNodeInGroup(node.group, appStore.nodeSelectedGroup))
  return list.sort((a, b) => (a.weight ?? 0) - (b.weight ?? 0))
})

const sampledGroupNodeList = computed(() => {
  const map = new Map(nodesStore.earthNodes.map(node => [node.uuid, node]))
  const result: NodeData[] = []
  for (const node of groupNodeList.value) {
    const sampled = map.get(node.uuid)
    if (sampled)
      result.push(sampled)
  }
  return result
})

const nodeList = computed(() => {
  const keyword = debouncedSearchText.value.trim().toLowerCase()
  if (!keyword)
    return groupNodeList.value
  return groupNodeList.value.filter(node =>
    node.name.toLowerCase().includes(keyword)
    || node.os.toLowerCase().includes(keyword)
    || node.cpu_name.toLowerCase().includes(keyword)
    || isRegionMatch(node.region, keyword),
  )
})

const expiringNodes = computed(() => nodesStore.nodes
  .map(node => ({
    node,
    remainingMs: node.expired_at ? new Date(node.expired_at).getTime() - now.value.getTime() : Number.NaN,
  }))
  .filter(item => Number.isFinite(item.remainingMs) && item.remainingMs > 0 && item.remainingMs <= EXPIRY_WARNING_MS)
  .sort((a, b) => a.remainingMs - b.remainingMs))

const currentExpiringNode = computed(() => {
  if (!expiringNodes.value.length)
    return null
  return expiringNodes.value[expiryRotationIndex.value % expiringNodes.value.length]
})

const { pause: pauseExpiryRotation, resume: resumeExpiryRotation } = useIntervalFn(() => {
  if (expiringNodes.value.length > 1)
    expiryRotationIndex.value = (expiryRotationIndex.value + 1) % expiringNodes.value.length
  else
    expiryRotationIndex.value = 0
}, 4200)

watch(
  [documentVisibility, () => expiringNodes.value.length],
  ([visibility, expiringCount]) => {
    if (visibility === 'visible') {
      resumeClock()
      if (expiringCount > 1)
        resumeExpiryRotation()
      else
        pauseExpiryRotation()
    }
    else {
      pauseClock()
      pauseExpiryRotation()
    }
  },
  { immediate: true },
)

watch(
  () => nodesStore.nodes.some(node => Number(node.price) > 0),
  hasPaidNode => hasPaidNode && void ensureFinanceRates(),
  { immediate: true },
)

watch(searchText, (val) => {
  if (searchDebounceTimer !== null)
    window.clearTimeout(searchDebounceTimer)
  searchDebounceTimer = window.setTimeout(() => {
    debouncedSearchText.value = val
  }, 140)
})

const totalNodeCount = computed(() => groupNodeList.value.length)
const onlineNodeCount = computed(() => groupNodeList.value.filter(n => n.online).length)
const onlineNodes = computed(() => groupNodeList.value.filter(n => n.online))
const regionCount = computed(() => {
  const regions = new Set<string>()
  for (const node of nodesStore.nodes) {
    const trimmed = node.region?.trim()
    if (trimmed)
      regions.add(trimmed)
  }
  return regions.size
})

const telemetrySummary = computed(() => {
  let ramUsed = 0
  let ramTotal = 0
  let diskUsed = 0
  let diskTotal = 0
  let trafficUp = 0
  let trafficDown = 0
  let netOut = 0
  let netIn = 0

  for (const node of onlineNodes.value) {
    ramUsed += node.ram || 0
    ramTotal += node.mem_total || 0
    diskUsed += node.disk || 0
    diskTotal += node.disk_total || 0
    trafficUp += node.net_total_up || 0
    trafficDown += node.net_total_down || 0
    netOut += node.net_out || 0
    netIn += node.net_in || 0
  }

  const totalPriceCNY = financeHelper.calculateTotalValueCNY(groupNodeList.value, exchangeRates.value)
  const monthlyPriceCNY = financeHelper.calculateTotalMonthlyAverageCostCNY(groupNodeList.value, exchangeRates.value)
  const dailyPriceCNY = financeHelper.calculateTotalDailyCostCNY(groupNodeList.value, exchangeRates.value)
  const currency = appStore.nodeCardCurrency
  const rate = exchangeRates.value[currency] || 1

  const monthlyFormatted = financeHelper.formatFinanceAmount(monthlyPriceCNY * rate, currency)
  const dailyFormatted = financeHelper.formatFinanceAmount(dailyPriceCNY * rate, currency)
  const totalFormatted = financeHelper.formatFinanceAmount(totalPriceCNY * rate, currency)

  return {
    ramText: `${formatBytesWithConfig(ramUsed, appStore.byteDecimals)} / ${formatBytesWithConfig(ramTotal, appStore.byteDecimals)}`,
    diskText: `${formatBytesWithConfig(diskUsed, appStore.byteDecimals)} / ${formatBytesWithConfig(diskTotal, appStore.byteDecimals)}`,
    trafficText: formatBytesWithConfig(trafficUp + trafficDown, appStore.byteDecimals),
    speedText: `↑ ${formatBytesPerSecondWithConfig(netOut, appStore.byteDecimals)} · ↓ ${formatBytesPerSecondWithConfig(netIn, appStore.byteDecimals)}`,
    monthlyText: `${monthlyFormatted.symbol}${monthlyFormatted.value} ${monthlyFormatted.currency}/月`,
    totalSub: `累计 ${totalFormatted.symbol}${totalFormatted.value} · 日均 ${dailyFormatted.symbol}${dailyFormatted.value}`,
  }
})

const showInkBand = computed(() =>
  appStore.connectionError
  || (appStore.alertEnabled && Boolean(appStore.alertContent))
  || currentExpiringNode.value !== null,
)

const selectedPingNode = computed(() =>
  selectedPingNodeUuid.value ? (nodesStore.nodesByUuid.get(selectedPingNodeUuid.value) ?? null) : null,
)

function handleNodeClick(node: NodeData) {
  appStore.homeScrollPosition = window.scrollY || window.pageYOffset || document.documentElement.scrollTop || 0
  void router.push(`/instance/${node.uuid}`)
}

function handlePingClick(node: NodeData) {
  closeAppearancePanel(false)
  if (pingDialogCleanupTimer !== null) {
    window.clearTimeout(pingDialogCleanupTimer)
    pingDialogCleanupTimer = null
  }
  selectedPingNodeUuid.value = node.uuid
  pingDialogOpen.value = true
}

function updateGroupIndicator(scrollIntoView = false) {
  const nav = groupNavRef.value
  if (!nav) {
    groupIndicator.value = { left: 0, width: 0, visible: false }
    return
  }
  const activeButton = Array.from(nav.querySelectorAll<HTMLButtonElement>('.ed-group-btn'))
    .find(button => button.dataset.groupTab === appStore.nodeSelectedGroup)
  if (!activeButton) {
    groupIndicator.value = { left: 0, width: 0, visible: false }
    return
  }
  groupIndicator.value = {
    left: activeButton.offsetLeft,
    width: activeButton.offsetWidth,
    visible: activeButton.offsetWidth > 0,
  }
  if (scrollIntoView) {
    activeButton.scrollIntoView({
      behavior: motionReduced.value ? 'auto' : 'smooth',
      inline: 'nearest',
      block: 'nearest',
    })
  }
}

watch(
  [() => appStore.nodeSelectedGroup, () => groups.value.map(g => g.name).join('|')],
  async () => {
    await nextTick()
    updateGroupIndicator(true)
  },
  { flush: 'post' },
)

function clearSearch() {
  searchText.value = ''
  debouncedSearchText.value = ''
  void nextTick(() => {
    document.querySelector<HTMLInputElement>('#node-search')?.focus({ preventScroll: true })
  })
}

function handleGlobalKeydown(event: KeyboardEvent) {
  if (pingDialogOpen.value)
    return
  if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey)
    return
  const target = event.target instanceof HTMLElement ? event.target : null
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable))
    return
  if (document.querySelector('.lnl-ping-dialog[data-state="open"], #lnl-appearance-panel'))
    return
  event.preventDefault()
  if (searchOpen.value) {
    document.querySelector<HTMLInputElement>('#node-search')?.focus({ preventScroll: true })
    return
  }
  toggleSearch()
}

onMounted(() => {
  window.addEventListener('keydown', handleGlobalKeydown)
  void nextTick(() => updateGroupIndicator(false))
  if (typeof ResizeObserver !== 'undefined' && groupNavRef.value) {
    groupNavObserver = new ResizeObserver(() => {
      updateGroupIndicator(false)
    })
    groupNavObserver.observe(groupNavRef.value)
  }
})

function toggleSearch() {
  searchOpen.value = !searchOpen.value
  if (searchOpen.value) {
    void nextTick(() => {
      document.querySelector<HTMLInputElement>('#node-search')?.focus({ preventScroll: true })
    })
  }
  else {
    searchText.value = ''
    debouncedSearchText.value = ''
  }
}

async function handleSearchKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape')
    return
  event.preventDefault()
  searchText.value = ''
  debouncedSearchText.value = ''
  searchOpen.value = false
  await nextTick()
  document.querySelector<HTMLButtonElement>('button[aria-controls="node-search"]')?.focus()
}

watch(pingDialogOpen, (open) => {
  if (!open && selectedPingNodeUuid.value) {
    pingDialogCleanupTimer = window.setTimeout(() => {
      selectedPingNodeUuid.value = null
      pingDialogCleanupTimer = null
    }, 240)
  }
})

onActivated(() => {
  if (appStore.homeScrollPosition > 0) {
    void nextTick(() => {
      window.scrollTo({ top: appStore.homeScrollPosition, behavior: 'instant' })
    })
  }
})

onDeactivated(() => {
  pingDialogOpen.value = false
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleGlobalKeydown)
  groupNavObserver?.disconnect()
  groupNavObserver = null
  if (searchDebounceTimer !== null)
    window.clearTimeout(searchDebounceTimer)
  if (pingDialogCleanupTimer !== null)
    window.clearTimeout(pingDialogCleanupTimer)
})
</script>

<template>
  <div class="ed-home mx-auto max-w-[1520px]" :class="{ 'is-motion-reduced': motionReduced }">
    <!-- Editorial Hero -->
    <section
      class="ed-hero"
      :class="[
        `is-${appStore.homeHeroLayout}`,
        { 'is-single-col': !showVisualStage, 'is-hidden-copy': appStore.homeHeroLayout === 'hidden' },
      ]"
    >
      <div v-if="appStore.homeHeroLayout !== 'hidden'" class="ed-hero-copy">
        <span class="ed-eyebrow">{{ appStore.brandHeroKicker }}</span>
        <h1 class="ed-hero-title ed-serif">
          {{ appStore.brandHeroTitle }}
        </h1>
        <p class="ed-hero-desc">
          {{ appStore.brandHeroDescription }}
        </p>
        <dl class="ed-hero-facts">
          <div>
            <dt>REGIONS</dt>
            <dd class="ed-serif">
              {{ regionCount }} <small>locations</small>
            </dd>
          </div>
          <div>
            <dt>TRANSPORT</dt>
            <dd>{{ appStore.rpcTransportMode.toUpperCase() }}</dd>
          </div>
          <div v-if="currentExpiringNode">
            <dt class="text-[var(--ed-accent)]">
              EXPIRING SOON
            </dt>
            <dd>{{ currentExpiringNode.node.name }}</dd>
          </div>
        </dl>

        <!-- Hairline Telemetry Strip integrated into left hero dossier -->
        <section v-if="appStore.earthViewMode !== 'hide'" class="ed-telemetry-strip" aria-label="集群实时指标总览">
          <div class="ed-telemetry-cell">
            <span>在线状态</span>
            <strong class="ed-serif">{{ onlineNodeCount }} / {{ totalNodeCount }}</strong>
            <small>{{ onlineNodeCount === totalNodeCount ? '全线正常' : `${totalNodeCount - onlineNodeCount} 台离线` }}</small>
          </div>
          <div class="ed-telemetry-cell">
            <span>实时内存</span>
            <strong>{{ telemetrySummary.ramText }}</strong>
            <small>在线节点合计</small>
          </div>
          <div class="ed-telemetry-cell">
            <span>存储空间</span>
            <strong>{{ telemetrySummary.diskText }}</strong>
            <small>已用 / 总容量</small>
          </div>
          <div class="ed-telemetry-cell">
            <span>累计流量</span>
            <strong>{{ telemetrySummary.trafficText }}</strong>
            <small>上下行汇总</small>
          </div>
          <div class="ed-telemetry-cell">
            <span>实时吞吐</span>
            <strong>{{ telemetrySummary.speedText }}</strong>
            <small>全网当前速率</small>
          </div>
          <div class="ed-telemetry-cell">
            <span>账单概算</span>
            <strong>{{ telemetrySummary.monthlyText }}</strong>
            <small>{{ telemetrySummary.totalSub }}</small>
          </div>
        </section>
      </div>

      <div v-if="showVisualStage" class="ed-hero-visual">
        <div v-if="showEarth" class="ed-globe-stage">
          <div
            id="lnl-globe-editorial-slot"
            data-vt="globe-stage"
            class="lnl-globe-slot ed-globe-canvas"
          />
          <span class="ed-globe-caption">INTERACTIVE TOPOLOGY · DRAG TO INSPECT</span>
        </div>
        <NodeEarthMaps v-else-if="showMaps" :nodes="sampledGroupNodeList" class="ed-maps-frame" />
      </div>
    </section>

    <!-- Standalone Telemetry Strip fallback when hero copy is hidden -->
    <section
      v-if="appStore.homeHeroLayout === 'hidden' && appStore.earthViewMode !== 'hide'"
      class="ed-telemetry-strip is-standalone"
      aria-label="集群实时指标总览"
    >
      <div class="ed-telemetry-cell">
        <span>在线状态</span>
        <strong class="ed-serif">{{ onlineNodeCount }} / {{ totalNodeCount }}</strong>
        <small>{{ onlineNodeCount === totalNodeCount ? '全线正常' : `${totalNodeCount - onlineNodeCount} 台离线` }}</small>
      </div>
      <div class="ed-telemetry-cell">
        <span>实时内存</span>
        <strong>{{ telemetrySummary.ramText }}</strong>
        <small>在线节点合计</small>
      </div>
      <div class="ed-telemetry-cell">
        <span>存储空间</span>
        <strong>{{ telemetrySummary.diskText }}</strong>
        <small>已用 / 总容量</small>
      </div>
      <div class="ed-telemetry-cell">
        <span>累计流量</span>
        <strong>{{ telemetrySummary.trafficText }}</strong>
        <small>上下行汇总</small>
      </div>
      <div class="ed-telemetry-cell">
        <span>实时吞吐</span>
        <strong>{{ telemetrySummary.speedText }}</strong>
        <small>全网当前速率</small>
      </div>
      <div class="ed-telemetry-cell">
        <span>账单概算</span>
        <strong>{{ telemetrySummary.monthlyText }}</strong>
        <small>{{ telemetrySummary.totalSub }}</small>
      </div>
    </section>

    <!-- Editorial Announcement / Expiry Callout Band -->
    <section v-if="showInkBand" class="ed-ink-band" :class="{ 'is-error': appStore.connectionError }">
      <div v-if="appStore.connectionError" class="ed-ink-item">
        <span class="ed-ink-badge is-error">RPC ERROR</span>
        <div>
          <strong>与服务器通信异常</strong>
          <p>请检查网络环境或稍后刷新页面重试。</p>
        </div>
      </div>

      <div v-else-if="appStore.alertEnabled && appStore.alertContent" class="ed-ink-item">
        <span class="ed-ink-badge">NOTICE</span>
        <div class="min-w-0 flex-1">
          <strong v-if="appStore.alertTitle" class="ed-serif">{{ appStore.alertTitle }}</strong>
          <div class="ed-ink-markdown">
            <MarkdownRenderer :content="appStore.alertContent" />
          </div>
        </div>
      </div>

      <div v-else-if="currentExpiringNode" class="ed-ink-item">
        <span class="ed-ink-badge">EXPIRING ≤ 3D</span>
        <div>
          <strong>{{ currentExpiringNode.node.name }} 即将到期</strong>
          <p>请及时确认续费与流量账本状态，避免服务中断。</p>
        </div>
      </div>
    </section>

    <!-- Editorial Toolbar -->
    <section class="ed-nodes-section">
      <div class="ed-toolbar" data-vt="node-toolbar">
        <nav ref="groupNavRef" class="ed-group-nav" aria-label="节点分组">
          <button
            v-for="group in groups"
            :key="group.name"
            type="button"
            class="ed-group-btn"
            :data-group-tab="group.name"
            :class="{ 'is-active': appStore.nodeSelectedGroup === group.name }"
            :aria-pressed="appStore.nodeSelectedGroup === group.name"
            @click="appStore.nodeSelectedGroup = group.name"
          >
            {{ group.label }}
          </button>
          <span class="ed-group-indicator" :style="groupIndicatorStyle" aria-hidden="true" />
        </nav>

        <div class="ed-toolbar-actions">
          <div class="ed-view-switch" :style="{ '--ed-view-index': appStore.nodeViewMode === 'list' ? 1 : 0 }">
            <span class="ed-view-switch-thumb" aria-hidden="true" />
            <button
              type="button"
              class="ed-tool-btn is-seg"
              :class="{ 'is-active': appStore.nodeViewMode === 'card' }"
              aria-label="卡片视图"
              :aria-pressed="appStore.nodeViewMode === 'card'"
              @click="appStore.nodeViewMode = 'card'"
            >
              <Icon icon="tabler:layout-grid" :width="15" :height="15" />
            </button>
            <button
              type="button"
              class="ed-tool-btn is-seg"
              :class="{ 'is-active': appStore.nodeViewMode === 'list' }"
              aria-label="列表视图"
              :aria-pressed="appStore.nodeViewMode === 'list'"
              @click="appStore.nodeViewMode = 'list'"
            >
              <Icon icon="tabler:table" :width="15" :height="15" />
            </button>
          </div>
          <button
            type="button"
            class="ed-tool-btn ed-search-toggle"
            :class="{ 'is-active': searchOpen, 'is-open': searchOpen }"
            :aria-label="searchOpen ? '关闭节点搜索' : '打开节点搜索'"
            :aria-expanded="searchOpen"
            aria-controls="node-search"
            @click="toggleSearch"
          >
            <Transition name="ed-icon-swap" mode="out-in" :css="!motionReduced">
              <Icon :key="searchOpen ? 'close' : 'open'" :icon="searchOpen ? 'tabler:x' : 'tabler:search'" :width="15" :height="15" />
            </Transition>
          </button>
        </div>
      </div>

      <div class="ed-search-drawer" :class="{ 'is-open': searchOpen }">
        <div class="ed-search-drawer-inner">
          <div class="ed-search-bar">
            <Icon icon="tabler:search" :width="15" :height="15" aria-hidden="true" />
            <Input
              id="node-search"
              v-model="searchText"
              name="node-search"
              placeholder="搜索节点名称、地区或操作系统（快捷键 /）..."
              :tabindex="searchOpen ? 0 : -1"
              :aria-hidden="!searchOpen"
              class="h-10 flex-1 border-0 bg-transparent px-2 text-sm shadow-none focus-visible:ring-0"
              @keydown="handleSearchKeydown"
            />
            <button
              v-if="searchText"
              type="button"
              class="ed-search-clear"
              aria-label="清空搜索"
              :tabindex="searchOpen ? 0 : -1"
              @click="clearSearch"
            >
              <Icon icon="tabler:x" :width="13" :height="13" />
            </button>
            <span class="ed-search-count">{{ nodeList.length }} / {{ groupNodeList.length }}</span>
          </div>
        </div>
      </div>

      <!-- Nodes Grid / Index List -->
      <Transition v-if="nodeList.length > 0" name="ed-view-swap" mode="out-in" :css="!motionReduced">
        <TransitionGroup
          v-if="appStore.nodeViewMode === 'card'"
          key="card"
          :appear="!motionReduced && !shellMorphActive"
          :css="!motionReduced"
          :move-class="MOBILE_NO_MOVE_CLASS"
          name="ed-cards"
          tag="div"
          class="ed-cards-grid"
        >
          <div
            v-for="node in nodeList"
            :key="node.uuid"
            :data-vt-node-card="node.uuid"
            class="min-w-0"
          >
            <EditorialNodeCard
              :node="node"
              @click="handleNodeClick(node)"
              @ping-click="handlePingClick"
            />
          </div>
        </TransitionGroup>

        <EditorialNodeList
          v-else
          key="list"
          :nodes="nodeList"
          :transition-key="appStore.nodeSelectedGroup"
          @click="handleNodeClick"
          @ping-click="handlePingClick"
        />
      </Transition>

      <div v-else-if="!nodesStore.initialized" class="ed-loading-state" role="status">
        正在同步节点实时遥测数据...
      </div>

      <div v-else class="py-12">
        <Empty description="暂无匹配节点" />
      </div>
    </section>

    <Dialog v-model:open="pingDialogOpen">
      <DialogContent
        v-if="selectedPingNode"
        class="lnl-ping-dialog w-[calc(100vw-1rem)] max-w-[1240px] gap-0 overflow-hidden rounded-[16px] p-0 sm:w-[calc(100vw-2rem)]"
        :class="{ 'is-motion-reduced': motionReduced }"
      >
        <DialogHeader class="lnl-ping-dialog-head flex flex-row items-center pr-12">
          <span class="lnl-ping-dialog-index" aria-hidden="true">PING</span>
          <div class="min-w-0">
            <span class="lnl-ping-dialog-kicker">NETWORK QUALITY / ACTIVE PROBES</span>
            <DialogTitle class="truncate text-base font-semibold sm:text-lg">
              {{ selectedPingNode.name }} 延迟与丢包
            </DialogTitle>
          </div>
        </DialogHeader>
        <div class="lnl-ping-dialog-body max-h-[calc(92dvh-64px)] overflow-y-auto p-2 sm:p-3">
          <PingChart :uuid="selectedPingNode.uuid" />
        </div>
      </DialogContent>
    </Dialog>
  </div>
</template>

<style scoped>
.ed-home {
  display: grid;
  gap: 28px;
  padding: 20px clamp(16px, 2.6vw, 36px) 8px;
}

@media (max-width: 640px) {
  .ed-home {
    gap: 20px;
    padding: 14px 14px 8px;
  }
}

.ed-hero {
  display: grid;
  grid-template-columns: minmax(0, 1.32fr) minmax(296px, 0.68fr);
  align-items: center;
  gap: clamp(28px, 3.6vw, 48px);
  padding: 16px 0 8px;
}

.ed-hero.is-compact {
  padding: 8px 0 4px;
}

.ed-hero.is-standard {
  padding: 24px 0 12px;
}

.ed-hero.is-compact .ed-hero-title {
  font-size: clamp(30px, 3.6vw, 44px);
}

.ed-hero.is-standard .ed-hero-title {
  font-size: clamp(34px, 4.2vw, 54px);
}

.ed-hero.is-single-col {
  grid-template-columns: 1fr;
}

.ed-hero.is-hidden-copy {
  grid-template-columns: 1fr;
  justify-items: center;
}

@media (max-width: 960px) {
  .ed-hero {
    grid-template-columns: 1fr;
    gap: 22px;
  }
}

.ed-hero-copy {
  display: grid;
  gap: 14px;
}

.ed-eyebrow {
  color: var(--ed-accent);
  font: 600 11px/1.2 var(--font-mono);
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.ed-hero-title {
  margin: 0;
  color: var(--ed-ink);
  font-size: clamp(32px, 4vw, 50px);
  font-weight: 500;
  letter-spacing: -0.028em;
  line-height: 1.08;
}

.ed-hero-desc {
  max-width: 58ch;
  margin: 0;
  color: var(--ed-muted);
  font-size: 15.5px;
  line-height: 1.65;
}

.ed-hero-facts {
  display: flex;
  flex-wrap: wrap;
  gap: 12px 28px;
  margin: 4px 0 0;
  padding-top: 12px;
  border-top: 1px solid var(--ed-line);
}

.ed-hero-facts dt {
  color: var(--ed-subtle);
  font: 500 10px/1.2 var(--font-mono);
  letter-spacing: 0.1em;
}

.ed-hero-facts dd {
  margin: 4px 0 0;
  font-size: 18px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.ed-hero-facts dd small {
  color: var(--ed-subtle);
  font-size: 14px;
}

.ed-hero-visual {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: center;
}

@media (min-width: 961px) {
  .ed-hero:not(.is-hidden-copy) .ed-hero-visual {
    justify-content: flex-end;
  }
}

.ed-globe-stage {
  position: relative;
  display: grid;
  justify-items: center;
  gap: 10px;
  width: clamp(288px, 28vw, 396px);
  max-width: 100%;
}

.ed-globe-stage::before {
  content: '';
  position: absolute;
  inset: -6%;
  border-radius: 50%;
  background: radial-gradient(
    circle at 50% 46%,
    color-mix(in srgb, var(--ed-surface-tint, var(--ed-surface-soft)) 65%, transparent) 0%,
    color-mix(in srgb, var(--ed-accent-tint) 42%, transparent) 44%,
    transparent 72%
  );
  pointer-events: none;
  z-index: 0;
}

.ed-globe-canvas {
  position: relative;
  z-index: 1;
  width: 100%;
}

.ed-globe-caption {
  position: relative;
  z-index: 1;
  color: var(--ed-subtle);
  font: 500 10px/1.2 var(--font-mono);
  letter-spacing: 0.14em;
  text-align: center;
  text-transform: uppercase;
}

.ed-maps-frame {
  width: min(100%, 380px);
  padding: 10px;
  border: 1px solid var(--ed-line);
  border-radius: 20px;
  background: radial-gradient(circle at 50% 42%, var(--ed-surface-raised), var(--ed-surface-soft));
}

.ed-telemetry-strip {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1px;
  overflow: hidden;
  margin-top: 4px;
  border: 1px solid var(--ed-line);
  border-radius: 14px;
  background: var(--ed-line);
  box-shadow: var(--ed-ring-card);
}

@media (min-width: 640px) {
  .ed-hero-copy .ed-telemetry-strip {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (min-width: 760px) {
  .ed-telemetry-strip.is-standalone {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

@media (min-width: 1180px) {
  .ed-telemetry-strip.is-standalone {
    grid-template-columns: repeat(6, minmax(0, 1fr));
  }
}

.ed-telemetry-cell {
  display: grid;
  gap: 4px;
  padding: 13px 15px;
  background: var(--ed-surface-raised);
  transition: background-color 160ms ease;
}

@media (hover: hover) and (pointer: fine) {
  .ed-telemetry-cell:hover {
    background: var(--ed-surface);
  }
}

.ed-telemetry-cell span {
  color: var(--ed-subtle);
  font-size: 11.5px;
  font-weight: 500;
}

.ed-telemetry-cell strong {
  overflow: hidden;
  color: var(--ed-ink);
  font-size: 15px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ed-telemetry-cell small {
  overflow: hidden;
  color: var(--ed-muted);
  font: 400 11px/1.2 var(--font-mono);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ed-ink-band {
  padding: 15px 20px;
  border: 1px solid var(--ed-band-border);
  border-left: 3px solid var(--ed-accent);
  border-radius: 12px;
  background: var(--ed-band-bg);
  color: var(--ed-band-ink);
}

.ed-ink-band.is-error {
  border-left-color: var(--ed-crimson);
}

.ed-ink-item {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 10px 14px;
}

.ed-ink-badge {
  flex: none;
  padding: 3px 9px;
  border: 1px solid color-mix(in srgb, var(--ed-accent) 28%, transparent);
  border-radius: 999px;
  background: color-mix(in srgb, var(--ed-accent) 13%, var(--ed-surface-raised));
  color: var(--ed-accent-deep);
  font: 600 10px/1.3 var(--font-mono);
  letter-spacing: 0.08em;
}

:global(.dark) .ed-ink-badge {
  color: var(--ed-accent);
}

.ed-ink-badge.is-error {
  border-color: color-mix(in srgb, var(--ed-crimson) 32%, transparent);
  background: color-mix(in srgb, var(--ed-crimson) 13%, var(--ed-surface-raised));
  color: var(--ed-crimson);
}

.ed-ink-item strong {
  display: block;
  font-size: 15.5px;
  font-weight: 500;
}

.ed-ink-item p {
  margin: 4px 0 0;
  color: var(--ed-band-muted);
  font-size: 13.5px;
}

.ed-ink-markdown {
  margin-top: 6px;
  color: var(--ed-band-muted);
  font-size: 13.5px;
}

.ed-nodes-section {
  display: grid;
  gap: 16px;
}

.ed-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border-bottom: 1px solid var(--ed-line);
  padding-bottom: 8px;
}

.ed-group-nav {
  position: relative;
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: center;
  gap: 18px;
  overflow-x: auto;
  scrollbar-width: none;
}

.ed-group-nav::-webkit-scrollbar {
  display: none;
}

.ed-group-btn {
  position: relative;
  flex: none;
  padding: 6px 2px 10px;
  border: 0;
  background: transparent;
  color: var(--ed-muted);
  font-size: 14px;
  font-weight: 500;
  cursor: pointer;
  transition: color 160ms ease;
}

.ed-group-btn:hover {
  color: var(--ed-ink);
}

.ed-group-btn.is-active {
  color: var(--ed-ink);
  font-weight: 600;
}

.ed-group-indicator {
  position: absolute;
  bottom: 0;
  left: 0;
  height: 2px;
  border-radius: 999px;
  background: var(--ed-accent);
  pointer-events: none;
  transition:
    transform 240ms cubic-bezier(0.22, 1, 0.36, 1),
    width 240ms cubic-bezier(0.22, 1, 0.36, 1),
    opacity 160ms ease;
}

.ed-toolbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.ed-view-switch {
  position: relative;
  display: inline-grid;
  grid-template-columns: repeat(2, 32px);
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--ed-line);
  border-radius: 10px;
  background: var(--ed-surface-raised);
}

.ed-view-switch-thumb {
  position: absolute;
  top: 3px;
  left: 3px;
  z-index: 0;
  width: 32px;
  height: 30px;
  border-radius: 7px;
  background: var(--ed-accent-tint);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ed-accent) 40%, transparent);
  transform: translate3d(calc(var(--ed-view-index, 0) * 34px), 0, 0);
  transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
  pointer-events: none;
}

.ed-tool-btn {
  position: relative;
  z-index: 1;
  display: grid;
  width: 36px;
  height: 36px;
  place-items: center;
  border: 1px solid var(--ed-line);
  border-radius: 9px;
  background: var(--ed-surface-raised);
  color: var(--ed-muted);
  cursor: pointer;
  transition:
    border-color 140ms ease,
    background-color 140ms ease,
    color 140ms ease,
    transform 160ms var(--ed-ease-reveal);
}

.ed-tool-btn:active {
  transform: scale(0.93);
}

.ed-tool-btn.is-seg {
  width: 32px;
  height: 30px;
  border: 0;
  border-radius: 7px;
  background: transparent;
}

.ed-tool-btn.is-seg:hover,
.ed-tool-btn.is-seg.is-active {
  border-color: transparent;
  background: transparent;
  color: var(--ed-accent);
}

.ed-tool-btn:not(.is-seg).is-active,
.ed-tool-btn:not(.is-seg):hover {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
  background: var(--ed-accent-tint);
}

.ed-search-toggle.is-open {
  border-color: var(--ed-accent);
}

.ed-search-drawer {
  display: grid;
  grid-template-rows: 0fr;
  overflow: hidden;
  pointer-events: none;
  transition: grid-template-rows 260ms var(--ed-ease-reveal);
}

.ed-search-drawer.is-open {
  grid-template-rows: 1fr;
  pointer-events: auto;
}

.ed-search-drawer-inner {
  min-height: 0;
  overflow: hidden;
  opacity: 0;
  transform: translate3d(0, -6px, 0);
  transition:
    opacity 180ms ease,
    transform 260ms var(--ed-ease-reveal),
    padding-bottom 260ms var(--ed-ease-reveal);
}

.ed-search-drawer.is-open .ed-search-drawer-inner {
  padding-bottom: 2px;
  opacity: 1;
  transform: none;
}

.ed-search-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 2px 14px;
  border: 1px solid var(--ed-line-strong);
  border-radius: 12px;
  background: var(--ed-surface-raised);
  color: var(--ed-muted);
  transition:
    border-color 160ms ease,
    box-shadow 160ms ease;
}

.ed-search-bar:focus-within {
  border-color: var(--ed-accent);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--ed-accent) 16%, transparent);
}

.ed-icon-swap-enter-active,
.ed-icon-swap-leave-active {
  transition:
    opacity 110ms ease,
    transform 150ms var(--ed-ease-reveal);
}

.ed-icon-swap-enter-from {
  opacity: 0;
  transform: rotate(-45deg) scale(0.76);
}

.ed-icon-swap-leave-to {
  opacity: 0;
  transform: rotate(45deg) scale(0.76);
}

.ed-view-swap-enter-active {
  transition:
    opacity 220ms ease,
    transform 280ms var(--ed-ease-reveal);
}

.ed-view-swap-leave-active {
  transition:
    opacity 160ms ease,
    transform 180ms cubic-bezier(0.4, 0, 1, 1);
}

.ed-view-swap-enter-from {
  opacity: 0;
  transform: translate3d(0, 8px, 0);
}

.ed-view-swap-leave-to {
  opacity: 0;
  transform: translate3d(0, -6px, 0);
}

.ed-search-clear {
  display: inline-grid;
  width: 24px;
  height: 24px;
  flex: none;
  place-items: center;
  border: 0;
  border-radius: 999px;
  background: var(--ed-surface-soft);
  color: var(--ed-muted);
  cursor: pointer;
  transition:
    background-color 140ms ease,
    color 140ms ease,
    transform 120ms var(--ed-ease-reveal);
}

.ed-search-clear:hover {
  background: var(--ed-accent-tint);
  color: var(--ed-accent);
}

.ed-search-clear:active {
  transform: scale(0.9);
}

.ed-search-count {
  font: 500 11.5px/1 var(--font-mono);
  color: var(--ed-subtle);
}

.ed-cards-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(340px, 100%), 1fr));
  gap: 16px;
}

.ed-loading-state {
  padding: 48px 0;
  color: var(--ed-muted);
  text-align: center;
  font-size: 14px;
}

.ed-cards-enter-active,
.ed-cards-leave-active {
  transition:
    opacity 260ms ease,
    transform 320ms var(--ed-ease-reveal);
}

.ed-cards-enter-from,
.ed-cards-leave-to {
  opacity: 0;
  transform: translate3d(0, 10px, 0);
}

.ed-home.is-motion-reduced .ed-group-indicator,
.ed-home.is-motion-reduced .ed-view-switch-thumb,
.ed-home.is-motion-reduced .ed-search-drawer,
.ed-home.is-motion-reduced .ed-search-drawer-inner,
.ed-home.is-motion-reduced .ed-search-clear,
.ed-home.is-motion-reduced .ed-cards-enter-active,
.ed-home.is-motion-reduced .ed-cards-leave-active {
  transition: none;
}

@media (prefers-reduced-motion: reduce) {
  .ed-group-indicator,
  .ed-view-switch-thumb,
  .ed-search-drawer,
  .ed-search-drawer-inner,
  .ed-search-clear,
  .ed-icon-swap-enter-active,
  .ed-icon-swap-leave-active,
  .ed-view-swap-enter-active,
  .ed-view-swap-leave-active,
  .ed-cards-enter-active,
  .ed-cards-leave-active {
    transition: none;
  }
}
</style>
