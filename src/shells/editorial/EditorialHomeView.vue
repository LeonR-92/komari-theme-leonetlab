<script setup lang="ts">
import type { NodeData } from '@/stores/nodes'
import { Icon } from '@iconify/vue'
import { useDocumentVisibility, useIntervalFn, useNow } from '@vueuse/core'
import { computed, defineAsyncComponent, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import MarkdownRenderer from '@/components/MarkdownRenderer.vue'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty } from '@/components/ui/empty'
import { Input } from '@/components/ui/input'
import { useAnnouncer } from '@/composables/useAnnouncer'
import { useAppearanceController } from '@/composables/useAppearanceController'
import { CARD_SORT_OPTIONS, formatRegionFilterLabel, isEditableElement, isOverlayBlockingShortcuts, useFilteredNodes } from '@/composables/useFilteredNodes'
import { useFinanceRates } from '@/composables/useFinanceRates'
import { useMotionPreference } from '@/composables/useMotionPreference'
import { useStaggeredReveal } from '@/composables/useStaggeredReveal'
import EditorialNodeCard from '@/shells/editorial/EditorialNodeCard.vue'
import EditorialNodeList from '@/shells/editorial/EditorialNodeList.vue'
import { useAppStore } from '@/stores/app'
import { useNodesStore } from '@/stores/nodes'
import * as financeHelper from '@/utils/financeHelper'
import { parseNodeGroups } from '@/utils/groupHelper'
import { formatBytesPerSecondWithConfig, formatBytesWithConfig } from '@/utils/helper'
import { getInitManager } from '@/utils/init'
import { isMobileLike, MOBILE_NO_MOVE_CLASS } from '@/utils/mobilePerf'

const NodeEarthMaps = defineAsyncComponent(() => import('@/components/NodeEarthMaps.vue'))
const PingChart = defineAsyncComponent(() => import('@/components/PingChart.vue'))

const appStore = useAppStore()
const nodesStore = useNodesStore()
const router = useRouter()
const route = useRoute()
const { announce } = useAnnouncer()
const { motionReduced } = useMotionPreference()
const { closeAppearancePanel, shellMorphActive } = useAppearanceController()
const { rates: exchangeRates, ensureFinanceRates } = useFinanceRates()
const { now, pause: pauseClock, resume: resumeClock } = useNow({ interval: 60_000, controls: true })
const documentVisibility = useDocumentVisibility()

const editorialActive = ref(true)
const expiryRotationIndex = ref(0)
const EXPIRY_WARNING_MS = 3 * 24 * 60 * 60 * 1000
const searchText = computed({
  get: () => appStore.nodeSearchQuery,
  set: (value: string) => {
    appStore.nodeSearchQuery = value
  },
})
const debouncedSearchText = ref(appStore.nodeSearchQuery)
const searchOpen = ref(Boolean(appStore.nodeSearchQuery.trim()))
const edFinanceOpen = ref(false)
const edExcludeFree = ref(financeHelper.shouldExcludeFreeNodes())
const edFinanceCurrencies = financeHelper.DISPLAY_FINANCE_CURRENCIES
const edFinanceRef = ref<HTMLElement | null>(null)
const edFinanceStandaloneRef = ref<HTMLElement | null>(null)
const edFinanceTriggerRef = ref<HTMLButtonElement | null>(null)
const edFinanceStandaloneTriggerRef = ref<HTMLButtonElement | null>(null)
const pendingViewMode = ref(appStore.nodeViewMode)
const isViewSwapping = ref(false)
const isRetryingConnection = ref(false)
let viewSwapResetTimer: number | null = null
let announceDebounceTimer: number | null = null
let syncingFromUrl = false
const searchReorderMotionActive = ref(false)
const showNodeLoadingState = ref(false)
const selectedPingNodeUuid = ref<string | null>(null)
const pingDialogOpen = ref(false)
const groupNavRef = ref<HTMLElement | null>(null)
const groupIndicatorReady = ref(false)
const groupIndicator = ref({ left: 0, width: 0, visible: false })
const groupIndicatorStyle = computed(() => ({
  transform: `translate3d(${groupIndicator.value.left}px, 0, 0)`,
  width: `${groupIndicator.value.width}px`,
  opacity: groupIndicator.value.visible ? 1 : 0,
}))
const cardMoveClass = computed(() =>
  isMobileLike || !searchReorderMotionActive.value ? MOBILE_NO_MOVE_CLASS : undefined,
)
const financeBaseCurrency = ref(financeHelper.getStoredFinanceCurrency(appStore.nodeCardCurrency))
watch(() => appStore.nodeCardCurrency, (nextCurrency) => {
  if (!financeHelper.hasStoredFinanceCurrency())
    financeBaseCurrency.value = nextCurrency
})
let pingDialogCleanupTimer: number | null = null
let searchDebounceTimer: number | null = null
let searchReorderMotionTimer: number | null = null
let nodeLoadingStateTimer: number | null = null
let viewModeFeedbackFrame = 0
let searchFocusFeedbackFrame = 0
let searchFocusCommitFrame = 0
let groupIndicatorReadyFrame = 0
let interactionRun = 0
let groupNavObserver: ResizeObserver | null = null

function clearNodeLoadingStateTimer() {
  if (nodeLoadingStateTimer !== null) {
    window.clearTimeout(nodeLoadingStateTimer)
    nodeLoadingStateTimer = null
  }
}

function scheduleNodeLoadingState() {
  clearNodeLoadingStateTimer()
  showNodeLoadingState.value = false
  if (nodesStore.initialized)
    return
  nodeLoadingStateTimer = window.setTimeout(() => {
    nodeLoadingStateTimer = null
    if (!nodesStore.initialized)
      showNodeLoadingState.value = true
  }, 260)
}

const {
  groupNodes: groupNodeList,
  filteredNodes: nodeList,
  hasAnyActiveFilter,
  setCardSortKey,
  toggleSortOrder,
} = useFilteredNodes(debouncedSearchText)

const hasHiddenNodes = computed(() => appStore.isLoggedIn && nodesStore.nodes.some(node => node.hidden))
const offlineGroupCount = computed(() => groupNodeList.value.filter(node => !node.online).length)
const offlineTotalCount = computed(() => nodesStore.nodes.filter(node => !node.online && (appStore.isLoggedIn || !node.hidden)).length)
const showFilterBar = computed(() =>
  offlineGroupCount.value > 0
  || hasHiddenNodes.value
  || appStore.nodeStatusFilter !== 'all'
  || Boolean(appStore.nodeRegionFilter)
  || Boolean(appStore.nodeTagFilter)
  || (appStore.nodeViewMode === 'card' && groupNodeList.value.length > 1),
)
const formattedRegionFilter = computed(() => formatRegionFilterLabel(appStore.nodeRegionFilter))

const emptyFilterDescription = computed(() => {
  const reasons: string[] = []
  const query = debouncedSearchText.value.trim()
  if (query)
    reasons.push(`关键词“${query}”`)
  if (appStore.nodeSelectedGroup !== 'all')
    reasons.push(`分组“${appStore.nodeSelectedGroup}”`)
  if (appStore.nodeStatusFilter === 'online')
    reasons.push('仅在线')
  else if (appStore.nodeStatusFilter === 'offline')
    reasons.push('仅离线')
  if (appStore.nodeRegionFilter.trim())
    reasons.push(`地区“${formattedRegionFilter.value}”`)
  if (appStore.nodeTagFilter.trim())
    reasons.push(`标签“${appStore.nodeTagFilter}”`)
  if (appStore.isLoggedIn && !appStore.nodeShowHidden)
    reasons.push('已过滤隐藏节点')
  if (reasons.length === 0)
    return '暂无匹配节点'
  return `在当前筛选（${reasons.join(' · ')}）下未找到匹配节点`
})

function setEdFinanceCurrency(currency: financeHelper.CurrencyCode) {
  financeBaseCurrency.value = currency
  financeHelper.setStoredFinanceCurrency(currency)
}

function toggleEdExcludeFree() {
  edExcludeFree.value = !edExcludeFree.value
  financeHelper.setExcludeFreeNodes(edExcludeFree.value)
}

const edExchangeRateRows = computed(() => edFinanceCurrencies.map((currency) => {
  const baseRate = exchangeRates.value[financeBaseCurrency.value] || 1
  const targetRate = exchangeRates.value[currency] || 1
  return {
    currency,
    symbol: financeHelper.CURRENCY_SYMBOLS[currency],
    rate: new Intl.NumberFormat('zh-CN', { minimumFractionDigits: 4, maximumFractionDigits: 4 }).format(targetRate / baseRate),
  }
}))

function applyQueryFiltersFromRoute() {
  if (route.name !== 'home')
    return
  syncingFromUrl = true
  const q = route.query
  const str = (val: unknown) => typeof val === 'string' ? val : ''
  const group = str(q.group).trim()
  if (group)
    appStore.nodeSelectedGroup = group
  const status = str(q.status).trim()
  if (status === 'online' || status === 'offline' || status === 'all')
    appStore.nodeStatusFilter = status
  const region = str(q.region).trim()
  if (region)
    appStore.nodeRegionFilter = region
  const tag = str(q.tag).trim()
  if (tag)
    appStore.nodeTagFilter = tag
  const search = str(q.q)
  if (search) {
    searchText.value = search
    debouncedSearchText.value = search
    searchOpen.value = true
  }
  const sort = str(q.sort).trim()
  if (sort && CARD_SORT_OPTIONS.some(opt => opt.value === sort)) {
    appStore.nodeSortKey = sort
    const order = str(q.order).trim()
    appStore.nodeSortOrder = order === 'desc' ? 'desc' : order === 'asc' ? 'asc' : (sort === 'name' ? 'asc' : 'desc')
  }
  void nextTick(() => {
    syncingFromUrl = false
  })
}

function syncFiltersToUrl() {
  if (!editorialActive.value || !appStore.isEditorial || syncingFromUrl || route.name !== 'home')
    return
  const nextQuery: Record<string, string> = {}
  if (appStore.nodeSelectedGroup !== 'all')
    nextQuery.group = appStore.nodeSelectedGroup
  if (appStore.nodeStatusFilter !== 'all')
    nextQuery.status = appStore.nodeStatusFilter
  if (appStore.nodeRegionFilter.trim())
    nextQuery.region = appStore.nodeRegionFilter.trim()
  if (appStore.nodeTagFilter.trim())
    nextQuery.tag = appStore.nodeTagFilter.trim()
  if (debouncedSearchText.value.trim())
    nextQuery.q = debouncedSearchText.value.trim()
  if (appStore.nodeSortKey) {
    nextQuery.sort = appStore.nodeSortKey
    nextQuery.order = appStore.nodeSortOrder
  }
  const currentKeys = Object.keys(route.query).sort()
  const nextKeys = Object.keys(nextQuery).sort()
  const same = currentKeys.length === nextKeys.length
    && nextKeys.every(key => String(route.query[key] ?? '') === nextQuery[key])
  if (!same)
    void router.replace({ name: 'home', query: nextQuery })
}

watch(
  [
    () => appStore.nodeSelectedGroup,
    () => appStore.nodeStatusFilter,
    () => appStore.nodeRegionFilter,
    () => appStore.nodeTagFilter,
    debouncedSearchText,
    () => appStore.nodeSortKey,
    () => appStore.nodeSortOrder,
  ],
  () => {
    syncFiltersToUrl()
    if (announceDebounceTimer !== null)
      window.clearTimeout(announceDebounceTimer)
    announceDebounceTimer = window.setTimeout(() => {
      announceDebounceTimer = null
      if (editorialActive.value && appStore.isEditorial && hasAnyActiveFilter.value)
        announce(`已筛选出 ${nodeList.value.length} 个节点，共 ${groupNodeList.value.length} 个`)
    }, 260)
  },
)

function handleOnlineCellClick() {
  if (offlineTotalCount.value <= 0 && appStore.nodeStatusFilter !== 'offline')
    return
  appStore.nodeStatusFilter = appStore.nodeStatusFilter === 'offline' ? 'all' : 'offline'
  announce(appStore.nodeStatusFilter === 'offline' ? '已筛选离线节点' : '已恢复显示全部节点')
}

async function handleRetryConnection() {
  if (isRetryingConnection.value)
    return
  const manager = getInitManager()
  if (!manager)
    return
  isRetryingConnection.value = true
  try {
    await manager.reconnectWebSocket()
    announce('已尝试重新连接并刷新节点状态')
  }
  finally {
    isRetryingConnection.value = false
  }
}

async function clearRegionFilter() {
  appStore.nodeRegionFilter = ''
  announce('已清除地区筛选')
  await nextTick()
  document.querySelector<HTMLElement>('.ed-filter-bar button, #node-search')?.focus({ preventScroll: true })
}

async function clearTagFilter() {
  appStore.nodeTagFilter = ''
  announce('已清除标签筛选')
  await nextTick()
  document.querySelector<HTMLElement>('.ed-filter-bar button, #node-search')?.focus({ preventScroll: true })
}

const { revealActive: cardRevealActive, cancelReveal: cancelCardReveal } = useStaggeredReveal({
  itemCount: () => nodeList.value.length,
  isReady: () => nodesStore.initialized && appStore.nodeViewMode === 'card',
  introActive: () => appStore.introActive,
  motionReduced,
  suppressed: () => shellMorphActive.value,
  triggerKey: () => `${appStore.nodeViewMode}|${appStore.nodeSelectedGroup}`,
  stepMs: 52,
  maxSteps: 12,
  durationMs: 520,
})

function handleToggleSortOrder() {
  cancelCardReveal()
  beginSearchReorderMotion()
  toggleSortOrder()
  finishSearchReorderMotionLater()
}

function handleCardSortChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  cancelCardReveal()
  beginSearchReorderMotion()
  setCardSortKey(value)
  finishSearchReorderMotionLater()
}

function resetAllFilters() {
  cancelCardReveal()
  beginSearchReorderMotion()
  appStore.resetNodeFilters()
  appStore.nodeShowHidden = true
  appStore.nodeSelectedGroup = 'all'
  debouncedSearchText.value = ''
  finishSearchReorderMotionLater()
  announce('已重置全部筛选条件')
}

function beginSearchReorderMotion() {
  if (searchReorderMotionTimer !== null) {
    window.clearTimeout(searchReorderMotionTimer)
    searchReorderMotionTimer = null
  }
  searchReorderMotionActive.value = true
}

function finishSearchReorderMotionLater() {
  if (searchReorderMotionTimer !== null)
    window.clearTimeout(searchReorderMotionTimer)
  searchReorderMotionTimer = window.setTimeout(() => {
    searchReorderMotionActive.value = false
    searchReorderMotionTimer = null
  }, 460)
}

watch(() => appStore.nodeViewMode, (mode) => {
  pendingViewMode.value = mode
})

function setNodeViewMode(mode: 'card' | 'list') {
  window.cancelAnimationFrame(viewModeFeedbackFrame)
  viewModeFeedbackFrame = 0
  if (viewSwapResetTimer !== null) {
    window.clearTimeout(viewSwapResetTimer)
    viewSwapResetTimer = null
  }
  if (!editorialActive.value || (appStore.nodeViewMode === mode && pendingViewMode.value === mode))
    return
  pendingViewMode.value = mode
  if (motionReduced.value) {
    isViewSwapping.value = false
    appStore.nodeViewMode = mode
    return
  }
  viewModeFeedbackFrame = window.requestAnimationFrame(() => {
    viewModeFeedbackFrame = 0
    isViewSwapping.value = true
    appStore.nodeViewMode = mode
    viewSwapResetTimer = window.setTimeout(() => {
      viewSwapResetTimer = null
      isViewSwapping.value = false
    }, 360)
  })
}

function selectGroup(groupName: string) {
  if (appStore.nodeSelectedGroup === groupName)
    return
  beginSearchReorderMotion()
  appStore.nodeSelectedGroup = groupName
  finishSearchReorderMotionLater()
}

function freezeLeavingNodeRect(element: Element) {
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

function clearLeavingNodeRect(element: Element) {
  const item = element as HTMLElement
  for (const property of ['position', 'inset', 'top', 'left', 'width', 'height', 'pointer-events'])
    item.style.removeProperty(property)
}

const showEarth = computed(() => appStore.earthViewMode === 'earth' || appStore.earthViewMode === 'earth-stop')
const showMaps = computed(() => appStore.earthViewMode === 'maps')
const showVisualStage = computed(() => showEarth.value || showMaps.value)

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

watch(
  [() => nodesStore.initialized, () => nodesStore.groups],
  ([initialized, gs]) => {
    if (!initialized)
      return
    const cur = appStore.nodeSelectedGroup
    if (cur !== 'all' && !gs.includes(cur))
      appStore.nodeSelectedGroup = 'all'
  },
  { immediate: true },
)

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

function handleGroupTabKeydown(event: KeyboardEvent, index: number) {
  const list = groups.value
  if (!list.length)
    return
  let nextIndex = -1
  if (event.key === 'ArrowRight')
    nextIndex = (index + 1) % list.length
  else if (event.key === 'ArrowLeft')
    nextIndex = (index - 1 + list.length) % list.length
  else if (event.key === 'Home')
    nextIndex = 0
  else if (event.key === 'End')
    nextIndex = list.length - 1
  else
    return

  event.preventDefault()
  const targetGroup = list[nextIndex]
  if (!targetGroup)
    return
  selectGroup(targetGroup.name)
  void nextTick(() => {
    const buttons = groupNavRef.value?.querySelectorAll<HTMLButtonElement>('.ed-group-btn')
    buttons?.[nextIndex]?.focus({ preventScroll: true })
  })
}

watch(
  () => nodesStore.initialized,
  (initialized) => {
    if (initialized) {
      clearNodeLoadingStateTimer()
      showNodeLoadingState.value = false
    }
    else {
      scheduleNodeLoadingState()
    }
  },
  { immediate: true },
)

const expiringNodes = computed(() => nodesStore.nodes
  .filter(node => appStore.isLoggedIn || !node.hidden)
  .map(node => ({
    node,
    remainingMs: node.expired_at ? new Date(node.expired_at).getTime() - now.value.getTime() : Number.NaN,
  }))
  .filter(item => Number.isFinite(item.remainingMs) && item.remainingMs > 0 && item.remainingMs <= EXPIRY_WARNING_MS)
  .sort((a, b) => {
    const renewDiff = Number(Boolean(a.node.auto_renewal)) - Number(Boolean(b.node.auto_renewal))
    return renewDiff !== 0 ? renewDiff : a.remainingMs - b.remainingMs
  }))

const currentExpiringNode = computed(() => {
  if (!expiringNodes.value.length)
    return null
  return expiringNodes.value[expiryRotationIndex.value % expiringNodes.value.length]
})

const currentExpiringRemaining = computed(() => {
  const expiring = currentExpiringNode.value
  if (!expiring)
    return ''
  const hours = Math.max(1, Math.ceil(expiring.remainingMs / (60 * 60 * 1000)))
  return hours < 24 ? `${hours} 小时后到期` : `${Math.ceil(hours / 24)} 天后到期`
})

const { pause: pauseExpiryRotation, resume: resumeExpiryRotation } = useIntervalFn(() => {
  if (expiringNodes.value.length > 1)
    expiryRotationIndex.value = (expiryRotationIndex.value + 1) % expiringNodes.value.length
  else
    expiryRotationIndex.value = 0
}, 4200)

watch(
  [editorialActive, documentVisibility, () => expiringNodes.value.length],
  ([active, visibility, expiringCount]) => {
    if (active && visibility === 'visible') {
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
  searchDebounceTimer = null
  if (!editorialActive.value)
    return
  searchDebounceTimer = window.setTimeout(() => {
    searchDebounceTimer = null
    cancelCardReveal()
    beginSearchReorderMotion()
    debouncedSearchText.value = val
    finishSearchReorderMotionLater()
  }, 150)
})

const totalNodeCount = computed(() => groupNodeList.value.length)
const onlineNodeCount = computed(() => groupNodeList.value.filter(n => n.online).length)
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

  for (const node of groupNodeList.value) {
    ramUsed += node.ram || 0
    ramTotal += node.mem_total || 0
    diskUsed += node.disk || 0
    diskTotal += node.disk_total || 0
    trafficUp += node.net_total_up || 0
    trafficDown += node.net_total_down || 0
    if (node.online) {
      netOut += node.net_out || 0
      netIn += node.net_in || 0
    }
  }

  const excludeFree = edExcludeFree.value
  const totalPriceCNY = financeHelper.calculateTotalValueCNY(groupNodeList.value, exchangeRates.value, excludeFree)
  const monthlyPriceCNY = financeHelper.calculateTotalMonthlyAverageCostCNY(groupNodeList.value, exchangeRates.value, excludeFree)
  const dailyPriceCNY = financeHelper.calculateTotalDailyCostCNY(groupNodeList.value, exchangeRates.value, excludeFree)
  const currency = financeBaseCurrency.value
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

const selectedPingNode = computed(() =>
  selectedPingNodeUuid.value ? (nodesStore.nodesByUuid.get(selectedPingNodeUuid.value) ?? null) : null,
)

function handleNodeClick(node: NodeData) {
  closeAppearancePanel(false)
  void router.push({ name: 'instance-detail', params: { id: node.uuid } })
}

function handlePingClick(node: NodeData) {
  closeAppearancePanel(false)
  if (pingDialogCleanupTimer !== null) {
    window.clearTimeout(pingDialogCleanupTimer)
    pingDialogCleanupTimer = null
  }
  selectedPingNodeUuid.value = node.uuid
  const run = interactionRun
  void nextTick(() => {
    if (editorialActive.value && run === interactionRun)
      pingDialogOpen.value = true
  })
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
  if (!groupIndicatorReady.value && activeButton.offsetWidth > 0) {
    window.cancelAnimationFrame(groupIndicatorReadyFrame)
    groupIndicatorReadyFrame = window.requestAnimationFrame(() => {
      groupIndicatorReadyFrame = 0
      groupIndicatorReady.value = true
    })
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
  beginSearchReorderMotion()
  searchText.value = ''
  debouncedSearchText.value = ''
  finishSearchReorderMotionLater()
  void nextTick(() => {
    document.querySelector<HTMLInputElement>('#node-search')?.focus({ preventScroll: true })
  })
}

function handleGlobalKeydown(event: KeyboardEvent) {
  if (!editorialActive.value || !appStore.isEditorial || appStore.introActive || pingDialogOpen.value)
    return
  if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey)
    return
  if (isEditableElement(event.target) || isOverlayBlockingShortcuts())
    return
  event.preventDefault()
  if (searchOpen.value) {
    document.querySelector<HTMLInputElement>('#node-search')?.focus({ preventScroll: true })
    return
  }
  toggleSearch()
}

function handleEdFinancePointerDown(event: PointerEvent) {
  if (!edFinanceOpen.value)
    return
  const target = event.target as Node | null
  const insideHero = Boolean(target && edFinanceRef.value && edFinanceRef.value.contains(target))
  const insideStandalone = Boolean(target && edFinanceStandaloneRef.value && edFinanceStandaloneRef.value.contains(target))
  if (!insideHero && !insideStandalone)
    edFinanceOpen.value = false
}

function closeEdFinancePopover(returnFocus = false) {
  edFinanceOpen.value = false
  if (returnFocus) {
    void nextTick(() => {
      const trigger = appStore.homeHeroLayout === 'hidden'
        ? edFinanceStandaloneTriggerRef.value
        : edFinanceTriggerRef.value
      trigger?.focus({ preventScroll: true })
    })
  }
}

function handleEdFinanceEscape(event: KeyboardEvent) {
  if (event.key === 'Escape' && edFinanceOpen.value) {
    event.preventDefault()
    event.stopImmediatePropagation()
    closeEdFinancePopover(true)
  }
}

onMounted(() => {
  applyQueryFiltersFromRoute()
  financeBaseCurrency.value = financeHelper.getStoredFinanceCurrency(appStore.nodeCardCurrency)
  window.addEventListener('keydown', handleGlobalKeydown)
  window.addEventListener('keydown', handleEdFinanceEscape)
  document.addEventListener('pointerdown', handleEdFinancePointerDown, true)
  void nextTick(() => updateGroupIndicator(false))
  if (typeof ResizeObserver !== 'undefined' && groupNavRef.value) {
    groupNavObserver = new ResizeObserver(() => {
      updateGroupIndicator(false)
    })
    groupNavObserver.observe(groupNavRef.value)
  }
})

async function toggleSearch() {
  cancelCardReveal()
  window.cancelAnimationFrame(searchFocusFeedbackFrame)
  window.cancelAnimationFrame(searchFocusCommitFrame)
  searchFocusFeedbackFrame = 0
  searchFocusCommitFrame = 0
  const run = ++interactionRun
  if (searchOpen.value) {
    beginSearchReorderMotion()
    searchText.value = ''
    debouncedSearchText.value = ''
    searchOpen.value = false
    finishSearchReorderMotionLater()
    return
  }

  searchOpen.value = true
  await nextTick()
  if (!editorialActive.value || !searchOpen.value || run !== interactionRun)
    return
  // Let the drawer paint before focusing, preventing layout jitter on mobile soft keyboards.
  searchFocusFeedbackFrame = window.requestAnimationFrame(() => {
    searchFocusFeedbackFrame = 0
    searchFocusCommitFrame = window.requestAnimationFrame(() => {
      searchFocusCommitFrame = 0
      if (editorialActive.value && searchOpen.value && run === interactionRun)
        document.querySelector<HTMLInputElement>('#node-search')?.focus({ preventScroll: true })
    })
  })
}

async function handleSearchKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented)
    return
  if (event.key === 'Enter' && nodeList.value.length > 0 && !event.isComposing) {
    event.preventDefault()
    const firstNode = nodeList.value[0]
    if (firstNode)
      handleNodeClick(firstNode)
    return
  }
  if (event.key === 'ArrowDown' && nodeList.value.length > 0) {
    event.preventDefault()
    const first = document.querySelector<HTMLElement>('.ed-node-card-item a, .ed-node-card-item [role="button"], .ed-list a, .ed-list [role="button"], .ed-list tr[tabindex]')
    first?.focus({ preventScroll: false })
    return
  }
  if (event.key !== 'Escape')
    return
  event.preventDefault()
  event.stopPropagation()
  beginSearchReorderMotion()
  searchText.value = ''
  debouncedSearchText.value = ''
  searchOpen.value = false
  finishSearchReorderMotionLater()
  await nextTick()
  document.querySelector<HTMLButtonElement>('button[aria-controls="node-search"]')?.focus({ preventScroll: true })
}

watch(pingDialogOpen, (open) => {
  if (pingDialogCleanupTimer !== null) {
    window.clearTimeout(pingDialogCleanupTimer)
    pingDialogCleanupTimer = null
  }
  if (!open && selectedPingNodeUuid.value) {
    pingDialogCleanupTimer = window.setTimeout(() => {
      selectedPingNodeUuid.value = null
      pingDialogCleanupTimer = null
    }, 340)
  }
})

onActivated(() => {
  editorialActive.value = true
  financeBaseCurrency.value = financeHelper.getStoredFinanceCurrency(appStore.nodeCardCurrency)
  edExcludeFree.value = financeHelper.shouldExcludeFreeNodes()
  scheduleNodeLoadingState()
  void nextTick(() => updateGroupIndicator(false))
})

onDeactivated(() => {
  editorialActive.value = false
  interactionRun += 1
  edFinanceOpen.value = false
  pingDialogOpen.value = false
  selectedPingNodeUuid.value = null
  clearNodeLoadingStateTimer()
  showNodeLoadingState.value = false
  isViewSwapping.value = false
  if (searchDebounceTimer !== null) {
    window.clearTimeout(searchDebounceTimer)
    searchDebounceTimer = null
  }
  if (searchReorderMotionTimer !== null) {
    window.clearTimeout(searchReorderMotionTimer)
    searchReorderMotionTimer = null
  }
  if (pingDialogCleanupTimer !== null) {
    window.clearTimeout(pingDialogCleanupTimer)
    pingDialogCleanupTimer = null
  }
  window.cancelAnimationFrame(viewModeFeedbackFrame)
  window.cancelAnimationFrame(searchFocusFeedbackFrame)
  window.cancelAnimationFrame(searchFocusCommitFrame)
  window.cancelAnimationFrame(groupIndicatorReadyFrame)
  viewModeFeedbackFrame = 0
  searchFocusFeedbackFrame = 0
  searchFocusCommitFrame = 0
  groupIndicatorReadyFrame = 0
  pendingViewMode.value = appStore.nodeViewMode
})

onBeforeUnmount(() => {
  editorialActive.value = false
  interactionRun += 1
  if (viewSwapResetTimer !== null) {
    window.clearTimeout(viewSwapResetTimer)
    viewSwapResetTimer = null
  }
  if (announceDebounceTimer !== null) {
    window.clearTimeout(announceDebounceTimer)
    announceDebounceTimer = null
  }
  window.removeEventListener('keydown', handleGlobalKeydown)
  window.removeEventListener('keydown', handleEdFinanceEscape)
  document.removeEventListener('pointerdown', handleEdFinancePointerDown, true)
  groupNavObserver?.disconnect()
  groupNavObserver = null
  clearNodeLoadingStateTimer()
  window.cancelAnimationFrame(viewModeFeedbackFrame)
  window.cancelAnimationFrame(searchFocusFeedbackFrame)
  window.cancelAnimationFrame(searchFocusCommitFrame)
  window.cancelAnimationFrame(groupIndicatorReadyFrame)
  if (searchDebounceTimer !== null)
    window.clearTimeout(searchDebounceTimer)
  if (searchReorderMotionTimer !== null)
    window.clearTimeout(searchReorderMotionTimer)
  if (pingDialogCleanupTimer !== null)
    window.clearTimeout(pingDialogCleanupTimer)
})
</script>

<template>
  <div class="ed-home mx-auto max-w-[1520px]" :class="{ 'is-motion-reduced': motionReduced, 'is-dark': appStore.isDark }">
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
            <dd>
              <button
                type="button"
                class="ed-fact-action"
                :disabled="isRetryingConnection"
                title="点击刷新并尝试重连"
                @click="handleRetryConnection"
              >
                {{ (nodesStore.activeTransport || appStore.rpcTransportMode).toUpperCase() }}
              </button>
            </dd>
          </div>
        </dl>

        <!-- Hairline Telemetry Strip integrated into left hero dossier -->
        <section v-if="appStore.earthViewMode !== 'hide'" class="ed-telemetry-strip" data-vt="summary-strip" aria-label="集群实时指标总览">
          <div class="ed-telemetry-cell">
            <span>在线状态</span>
            <button
              v-if="offlineTotalCount > 0 || appStore.nodeStatusFilter === 'offline'"
              type="button"
              class="ed-online-trigger"
              :class="{ 'is-active': appStore.nodeStatusFilter === 'offline' }"
              :aria-pressed="appStore.nodeStatusFilter === 'offline'"
              @click="handleOnlineCellClick"
            >
              <strong class="ed-serif">{{ onlineNodeCount }} / {{ totalNodeCount }}</strong>
              <small>{{ appStore.nodeStatusFilter === 'offline' ? '正在筛选离线 · 点击恢复' : `${offlineTotalCount} 台离线 · 点击筛选` }}</small>
            </button>
            <template v-else>
              <strong class="ed-serif">{{ onlineNodeCount }} / {{ totalNodeCount }}</strong>
              <small>{{ onlineNodeCount === totalNodeCount ? '全线正常' : `${totalNodeCount - onlineNodeCount} 台离线` }}</small>
            </template>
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
          <div ref="edFinanceRef" class="ed-telemetry-cell ed-finance-trigger-cell">
            <button
              ref="edFinanceTriggerRef"
              type="button"
              class="ed-finance-trigger"
              :aria-expanded="edFinanceOpen"
              aria-controls="ed-finance-popover"
              aria-label="切换币种并查看汇率详情"
              @click="edFinanceOpen = !edFinanceOpen"
            >
              <span class="ed-finance-trigger-label">
                账单概算 · {{ financeBaseCurrency }}
                <Icon icon="tabler:chevron-down" :width="12" :height="12" class="ed-finance-chevron" :class="{ 'is-open': edFinanceOpen }" aria-hidden="true" />
              </span>
              <strong>{{ telemetrySummary.monthlyText }}</strong>
              <small>{{ telemetrySummary.totalSub }}</small>
            </button>
            <Transition name="ed-fade-swap" :css="!motionReduced">
              <div v-if="edFinanceOpen" id="ed-finance-popover" class="ed-finance-popover" role="dialog" aria-label="财务汇率与过滤">
                <div class="ed-finance-pop-head">
                  <span>汇率基准</span>
                  <div class="flex items-center gap-1.5">
                    <button type="button" class="ed-finance-free-btn" :class="{ 'is-active': edExcludeFree }" :aria-pressed="edExcludeFree" @click="toggleEdExcludeFree">
                      {{ edExcludeFree ? '已排免费' : '含免费节点' }}
                    </button>
                    <button type="button" class="ed-finance-close-btn" aria-label="关闭汇率面板" @click="closeEdFinancePopover(true)">
                      <Icon icon="lucide:x" :width="13" :height="13" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <div class="ed-finance-currencies">
                  <button
                    v-for="curr in edFinanceCurrencies"
                    :key="curr"
                    type="button"
                    class="ed-finance-curr-btn"
                    :class="{ 'is-active': curr === financeBaseCurrency }"
                    :aria-pressed="curr === financeBaseCurrency"
                    @click="setEdFinanceCurrency(curr)"
                  >
                    {{ curr }}
                  </button>
                </div>
                <div class="ed-finance-rates">
                  <div v-for="row in edExchangeRateRows" :key="row.currency">
                    <span>{{ row.currency }}</span><b>{{ row.symbol }}{{ row.rate }}</b>
                  </div>
                </div>
              </div>
            </Transition>
          </div>
        </section>
      </div>

      <h1 v-if="appStore.homeHeroLayout === 'hidden'" class="sr-only">
        {{ appStore.brandHeroTitle }}
      </h1>

      <div v-if="showVisualStage" class="ed-hero-visual">
        <div v-if="showEarth" class="ed-globe-stage">
          <div
            id="lnl-globe-editorial-slot"
            data-vt="globe-stage"
            class="lnl-globe-slot ed-globe-canvas"
          />
          <span class="ed-globe-caption">INTERACTIVE TOPOLOGY · DRAG TO INSPECT</span>
        </div>
        <NodeEarthMaps v-else-if="showMaps" :nodes="sampledGroupNodeList" framed class="ed-maps-frame" />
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
      <div ref="edFinanceStandaloneRef" class="ed-telemetry-cell ed-finance-trigger-cell">
        <button
          ref="edFinanceStandaloneTriggerRef"
          type="button"
          class="ed-finance-trigger"
          :aria-expanded="edFinanceOpen"
          aria-controls="ed-finance-popover"
          aria-label="切换币种并查看汇率详情"
          @click="edFinanceOpen = !edFinanceOpen"
        >
          <span class="ed-finance-trigger-label">
            账单概算 · {{ financeBaseCurrency }}
            <Icon icon="tabler:chevron-down" :width="12" :height="12" class="ed-finance-chevron" :class="{ 'is-open': edFinanceOpen }" aria-hidden="true" />
          </span>
          <strong>{{ telemetrySummary.monthlyText }}</strong>
          <small>{{ telemetrySummary.totalSub }}</small>
        </button>
        <Transition name="ed-fade-swap" :css="!motionReduced">
          <div v-if="edFinanceOpen" id="ed-finance-popover" class="ed-finance-popover is-standalone" role="dialog" aria-label="财务汇率与过滤">
            <div class="ed-finance-pop-head">
              <span>汇率基准</span>
              <div class="flex items-center gap-1.5">
                <button type="button" class="ed-finance-free-btn" :class="{ 'is-active': edExcludeFree }" :aria-pressed="edExcludeFree" @click="toggleEdExcludeFree">
                  {{ edExcludeFree ? '已排免费' : '含免费节点' }}
                </button>
                <button type="button" class="ed-finance-close-btn" aria-label="关闭汇率面板" @click="closeEdFinancePopover(true)">
                  <Icon icon="lucide:x" :width="13" :height="13" aria-hidden="true" />
                </button>
              </div>
            </div>
            <div class="ed-finance-currencies">
              <button
                v-for="curr in edFinanceCurrencies"
                :key="curr"
                type="button"
                class="ed-finance-curr-btn"
                :class="{ 'is-active': curr === financeBaseCurrency }"
                :aria-pressed="curr === financeBaseCurrency"
                @click="setEdFinanceCurrency(curr)"
              >
                {{ curr }}
              </button>
            </div>
            <div class="ed-finance-rates">
              <div v-for="row in edExchangeRateRows" :key="row.currency">
                <span>{{ row.currency }}</span><b>{{ row.symbol }}{{ row.rate }}</b>
              </div>
            </div>
          </div>
        </Transition>
      </div>
    </section>

    <!-- Editorial Announcement / Expiry Callout Bands (independent so one never swallows another) -->
    <section v-if="appStore.connectionError" class="ed-ink-band is-error" role="alert">
      <div class="ed-ink-item justify-between">
        <div class="flex flex-wrap items-baseline gap-x-3.5 gap-y-1.5">
          <span class="ed-ink-badge is-error">RPC ERROR</span>
          <div>
            <strong>与服务器通信异常</strong>
            <p>请检查网络环境或点击右侧按钮重试。</p>
          </div>
        </div>
        <button type="button" class="ed-ink-retry-btn" :disabled="isRetryingConnection" @click="handleRetryConnection">
          <Icon icon="tabler:refresh" :width="13" :height="13" :class="isRetryingConnection ? 'animate-spin' : ''" aria-hidden="true" />
          {{ isRetryingConnection ? '重连中…' : '立即重试' }}
        </button>
      </div>
    </section>

    <section v-if="appStore.alertEnabled && (appStore.alertTitle || appStore.alertContent.trim())" class="ed-ink-band">
      <div class="ed-ink-item">
        <span class="ed-ink-badge">NOTICE</span>
        <div class="min-w-0 flex-1">
          <strong v-if="appStore.alertTitle" class="ed-serif">{{ appStore.alertTitle }}</strong>
          <div v-if="appStore.alertContent.trim()" class="ed-ink-markdown">
            <MarkdownRenderer :content="appStore.alertContent" />
          </div>
        </div>
      </div>
    </section>

    <section v-if="currentExpiringNode" class="ed-ink-band">
      <div class="ed-ink-item justify-between">
        <div class="flex flex-wrap items-baseline gap-x-3.5 gap-y-1.5">
          <span class="ed-ink-badge">EXPIRING ≤ 3D</span>
          <Transition :name="motionReduced ? undefined : 'ed-fade-swap'" :mode="motionReduced ? undefined : 'out-in'">
            <div :key="currentExpiringNode.node.uuid">
              <strong>{{ currentExpiringNode.node.name }} · {{ currentExpiringRemaining }}</strong>
              <p>{{ currentExpiringNode.node.auto_renewal ? '已开启自动续费，仍建议核对扣款方式与账本状态。' : '请及时确认续费与流量账本状态，避免服务中断。' }}</p>
            </div>
          </Transition>
        </div>
        <RouterLink
          :to="{ name: 'instance-detail', params: { id: currentExpiringNode.node.uuid } }"
          class="ed-ink-detail-link"
        >
          <span>查看节点</span>
          <Icon icon="tabler:arrow-right" :width="13" :height="13" aria-hidden="true" />
        </RouterLink>
      </div>
    </section>

    <!-- Editorial Toolbar -->
    <section class="ed-nodes-section">
      <div class="ed-toolbar" data-vt="node-toolbar">
        <nav ref="groupNavRef" class="ed-group-nav" role="tablist" aria-label="节点分组">
          <button
            v-for="(group, groupIndex) in groups"
            :key="group.name"
            type="button"
            role="tab"
            class="ed-group-btn"
            :data-group-tab="group.name"
            :class="{ 'is-active': appStore.nodeSelectedGroup === group.name }"
            :aria-selected="appStore.nodeSelectedGroup === group.name"
            :tabindex="appStore.nodeSelectedGroup === group.name ? 0 : -1"
            @click="selectGroup(group.name)"
            @keydown="handleGroupTabKeydown($event, groupIndex)"
          >
            {{ group.label }}
          </button>
          <span
            class="ed-group-indicator"
            :class="{ 'is-ready': groupIndicatorReady }"
            :style="groupIndicatorStyle"
            aria-hidden="true"
          />
        </nav>

        <div class="ed-toolbar-actions">
          <div class="ed-view-switch" :style="{ '--ed-view-index': pendingViewMode === 'list' ? 1 : 0 }">
            <span class="ed-view-switch-thumb" aria-hidden="true" />
            <button
              type="button"
              class="ed-tool-btn is-seg"
              :class="{ 'is-active': pendingViewMode === 'card' }"
              aria-label="卡片视图"
              :aria-pressed="appStore.nodeViewMode === 'card'"
              @click="setNodeViewMode('card')"
            >
              <Icon icon="tabler:layout-grid" :width="15" :height="15" />
            </button>
            <button
              type="button"
              class="ed-tool-btn is-seg"
              :class="{ 'is-active': pendingViewMode === 'list' }"
              aria-label="列表视图"
              :aria-pressed="appStore.nodeViewMode === 'list'"
              @click="setNodeViewMode('list')"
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
            <Transition :name="motionReduced ? undefined : 'ed-icon-swap'" :mode="motionReduced ? undefined : 'out-in'">
              <Icon :key="searchOpen ? 'close' : 'open'" :icon="searchOpen ? 'tabler:x' : 'tabler:search'" :width="15" :height="15" />
            </Transition>
          </button>
        </div>
      </div>

      <div v-if="showFilterBar" class="ed-filter-bar">
        <div v-if="offlineGroupCount > 0 || appStore.nodeStatusFilter !== 'all'" class="ed-filter-pills" role="group" aria-label="在线状态筛选">
          <button
            type="button"
            class="ed-filter-pill"
            :class="{ 'is-active': appStore.nodeStatusFilter === 'all' }"
            :aria-pressed="appStore.nodeStatusFilter === 'all'"
            @click="appStore.nodeStatusFilter = 'all'"
          >
            全部
          </button>
          <button
            type="button"
            class="ed-filter-pill"
            :class="{ 'is-active': appStore.nodeStatusFilter === 'online' }"
            :aria-pressed="appStore.nodeStatusFilter === 'online'"
            @click="appStore.nodeStatusFilter = 'online'"
          >
            在线
          </button>
          <button
            type="button"
            class="ed-filter-pill"
            :class="{ 'is-active': appStore.nodeStatusFilter === 'offline' }"
            :aria-pressed="appStore.nodeStatusFilter === 'offline'"
            @click="appStore.nodeStatusFilter = 'offline'"
          >
            离线 ({{ offlineGroupCount }})
          </button>
        </div>
        <button
          v-if="appStore.nodeRegionFilter"
          type="button"
          class="ed-filter-chip"
          :aria-label="`移除地区筛选：${formattedRegionFilter}`"
          @click="clearRegionFilter"
        >
          地区：{{ formattedRegionFilter }} <Icon icon="lucide:x" :width="11" :height="11" aria-hidden="true" />
        </button>
        <button
          v-if="appStore.nodeTagFilter"
          type="button"
          class="ed-filter-chip"
          :aria-label="`移除标签筛选：${appStore.nodeTagFilter}`"
          @click="clearTagFilter"
        >
          标签：{{ appStore.nodeTagFilter }} <Icon icon="lucide:x" :width="11" :height="11" aria-hidden="true" />
        </button>
        <button
          v-if="hasHiddenNodes"
          type="button"
          class="ed-filter-pill"
          :class="{ 'is-active': appStore.nodeShowHidden }"
          :aria-pressed="appStore.nodeShowHidden"
          @click="appStore.nodeShowHidden = !appStore.nodeShowHidden"
        >
          {{ appStore.nodeShowHidden ? '显示隐藏节点' : '已过滤隐藏节点' }}
        </button>
        <button v-if="hasAnyActiveFilter" type="button" class="ed-filter-reset" @click="resetAllFilters">
          重置全部筛选
        </button>
        <div v-if="appStore.nodeViewMode === 'card' && groupNodeList.length > 1" class="ed-card-sort-group ml-auto">
          <label class="ed-card-sort">
            <span class="sr-only">卡片排序</span>
            <select :value="appStore.nodeSortKey || ''" aria-label="卡片排序" @change="handleCardSortChange">
              <option v-for="opt in CARD_SORT_OPTIONS" :key="opt.value || 'default'" :value="opt.value">{{ opt.label }}</option>
            </select>
          </label>
          <button
            v-if="appStore.nodeSortKey"
            type="button"
            class="ed-card-sort-dir"
            :aria-label="appStore.nodeSortOrder === 'asc' ? '当前升序，点击切换为降序' : '当前降序，点击切换为升序'"
            :title="appStore.nodeSortOrder === 'asc' ? '升序' : '降序'"
            @click="handleToggleSortOrder"
          >
            <Icon :icon="appStore.nodeSortOrder === 'asc' ? 'tabler:arrow-up' : 'tabler:arrow-down'" :width="13" :height="13" aria-hidden="true" />
          </button>
        </div>
      </div>
      <div class="ed-search-drawer" :class="{ 'is-open': searchOpen }" :inert="!searchOpen">
        <div class="ed-search-drawer-inner">
          <div class="ed-search-bar" @keydown="handleSearchKeydown">
            <span class="ed-search-icon" aria-hidden="true">
              <Icon icon="tabler:search" :width="14" :height="14" />
            </span>
            <Input
              id="node-search"
              v-model="searchText"
              type="search"
              name="node-search"
              aria-label="搜索节点"
              placeholder="搜索节点名称、地区或操作系统..."
              :tabindex="searchOpen ? 0 : -1"
              :aria-hidden="!searchOpen"
              class="ed-search-input"
            />
            <div class="ed-search-trailing">
              <Transition name="ed-clear-pop" :css="!motionReduced">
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
              </Transition>
              <span
                class="ed-search-count"
                :class="{ 'is-filtered': hasAnyActiveFilter }"
              >{{ nodeList.length }} / {{ groupNodeList.length }}</span>
              <kbd class="ed-search-kbd hidden sm:inline-flex" aria-hidden="true">ESC</kbd>
            </div>
          </div>
        </div>
      </div>

      <!-- Nodes Grid / Index List -->
      <Transition
        v-if="nodeList.length > 0"
        :name="motionReduced ? undefined : 'ed-view-swap'"
        :mode="motionReduced ? undefined : 'out-in'"
        @after-enter="isViewSwapping = false"
        @enter-cancelled="isViewSwapping = false"
      >
        <TransitionGroup
          v-if="appStore.nodeViewMode === 'card'"
          key="card"
          :appear="!motionReduced && !shellMorphActive && !isViewSwapping"
          :css="!motionReduced"
          :move-class="cardMoveClass"
          name="ed-cards"
          tag="div"
          class="ed-cards-grid relative"
          @before-leave="freezeLeavingNodeRect"
          @leave-cancelled="clearLeavingNodeRect"
        >
          <div
            v-for="(node, index) in nodeList"
            :key="node.uuid"
            :data-vt-node-card="node.uuid"
            class="ed-node-card-item min-w-0"
            :class="{ 'is-initial-rise': cardRevealActive }"
            :style="{ '--ed-card-delay': `${Math.min(index, 11) * 52}ms` }"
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
          :suppress-appear="isViewSwapping"
          @click="handleNodeClick"
          @ping-click="handlePingClick"
        />
      </Transition>

      <div v-else-if="!nodesStore.initialized" class="ed-loading-state" role="status" aria-busy="true">
        <div v-if="showNodeLoadingState" class="ed-loading-pill">
          <Icon icon="tabler:loader-2" :width="16" :height="16" aria-hidden="true" />
          <span>
            <strong>正在同步节点</strong>
            <small>读取 Komari 实时状态</small>
          </span>
        </div>
      </div>

      <div v-else class="py-12 flex flex-col items-center gap-3">
        <Empty :description="emptyFilterDescription" />
        <Button
          v-if="hasAnyActiveFilter && nodesStore.nodes.length > 0"
          variant="outline"
          size="sm"
          class="rounded-full text-xs"
          @click="resetAllFilters"
        >
          重置全部筛选
        </Button>
      </div>
    </section>

    <Dialog v-model:open="pingDialogOpen">
      <DialogContent
        v-if="selectedPingNode"
        class="lnl-ping-dialog w-[calc(100vw-1rem)] max-w-[1240px] gap-0 overflow-hidden rounded-[16px] p-0 sm:w-[calc(100vw-2rem)]"
        :class="{ 'is-motion-reduced': motionReduced }"
      >
        <DialogHeader class="lnl-ping-dialog-head flex flex-row items-center gap-3 py-3 pl-[18px] pr-[52px]">
          <span
            class="lnl-ping-dialog-index inline-grid size-[38px] shrink-0 place-items-center rounded-[10px] border font-mono text-[10px] font-semibold leading-none tracking-[0.08em]"
            aria-hidden="true"
          >PING</span>
          <div class="min-w-0 flex-1">
            <span class="lnl-ping-dialog-kicker mb-[3px] block font-mono text-[9.5px] font-medium leading-[1.3] tracking-[0.13em]">NETWORK QUALITY / ACTIVE PROBES</span>
            <DialogTitle class="truncate text-base font-semibold sm:text-lg">
              {{ selectedPingNode.name }} 延迟与丢包
            </DialogTitle>
            <DialogDescription class="sr-only">
              查看 {{ selectedPingNode.name }} 各探测线路的延迟与丢包历史趋势
            </DialogDescription>
          </div>
          <RouterLink
            :to="{ name: 'instance-detail', params: { id: selectedPingNode.uuid } }"
            class="ed-ping-detail-link shrink-0"
            @click="pingDialogOpen = false"
          >
            <span>查看详情</span>
            <Icon icon="tabler:arrow-right" :width="13" :height="13" aria-hidden="true" />
          </RouterLink>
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
  inset: -8%;
  border-radius: 50%;
  background: radial-gradient(
    circle at 50% 46%,
    color-mix(in srgb, var(--ed-accent) 16%, transparent) 0%,
    color-mix(in srgb, var(--ed-surface-tint, var(--ed-surface-soft)) 56%, transparent) 42%,
    transparent 72%
  );
  pointer-events: none;
  z-index: 0;
}

.ed-hero:has(.has-region-readout) {
  position: relative;
  z-index: 20;
}

.ed-globe-canvas {
  position: relative;
  z-index: 1;
  width: 100%;
}

.ed-globe-canvas:has(.has-region-readout) {
  z-index: 15;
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
  position: relative;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  overflow: visible;
  margin-top: 4px;
  padding: 6px;
  border: 1px solid color-mix(in srgb, var(--ed-line-strong) 78%, transparent);
  border-radius: 16px;
  background: color-mix(in srgb, var(--ed-surface-soft) 84%, var(--ed-bg));
  box-shadow:
    inset 0 1px 2px rgba(20, 20, 19, 0.04),
    0 2px 10px rgba(20, 20, 19, 0.03);
}

.ed-home.is-dark .ed-telemetry-strip {
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.03),
    0 10px 26px rgba(0, 0, 0, 0.24);
}

.ed-telemetry-strip:has(.ed-finance-popover) {
  z-index: 20;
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
  padding: 12px 14px;
  border: 1px solid color-mix(in srgb, var(--ed-line) 78%, transparent);
  border-radius: 11px;
  background: var(--ed-surface-raised);
  box-shadow: inset 0 1px 0 color-mix(in srgb, white 50%, transparent);
  transition:
    background-color 160ms ease,
    border-color 160ms ease;
}

.ed-home.is-dark .ed-telemetry-cell {
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.03);
}

@media (hover: hover) and (pointer: fine) {
  .ed-telemetry-cell:hover {
    background: color-mix(in srgb, var(--ed-surface-raised) 92%, var(--ed-surface-soft));
  }

  .ed-finance-trigger-cell:hover {
    border-color: color-mix(in srgb, var(--ed-accent) 44%, var(--ed-line-strong));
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
  font-family: var(--font-num);
  font-size: 15px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum' 1;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ed-telemetry-cell small {
  overflow: hidden;
  color: var(--ed-muted);
  font: 400 11px/1.2 var(--font-num);
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum' 1;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (max-width: 400px) {
  .ed-telemetry-cell {
    padding: 10px 11px;
  }

  .ed-telemetry-cell strong {
    font-size: 13.5px;
  }

  .ed-telemetry-cell small {
    font-size: 10px;
  }
}

.ed-ink-band {
  padding: 15px 20px;
  border: 1px solid var(--ed-band-border);
  border-radius: 12px;
  background: var(--ed-band-bg);
  color: var(--ed-band-ink);
  box-shadow: inset 3px 0 0 var(--ed-accent);
}

.ed-ink-band.is-error {
  box-shadow: inset 3px 0 0 var(--ed-crimson);
}

.ed-ink-retry-btn,
.ed-ink-detail-link,
.ed-ping-detail-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 11px;
  border: 1px solid var(--ed-line-strong);
  border-radius: 999px;
  background: var(--ed-surface-raised);
  color: var(--ed-ink);
  font-size: 11.5px;
  font-weight: 500;
  text-decoration: none;
  cursor: pointer;
  transition:
    color 150ms var(--lnl-ease-out),
    border-color 150ms var(--lnl-ease-out),
    background-color 150ms var(--lnl-ease-out),
    transform 120ms var(--lnl-ease-out);
}

.ed-ink-retry-btn:focus-visible,
.ed-ink-detail-link:focus-visible,
.ed-ping-detail-link:focus-visible,
.ed-fact-action:focus-visible,
.ed-online-trigger:focus-visible,
.ed-filter-pill:focus-visible,
.ed-filter-chip:focus-visible,
.ed-filter-reset:focus-visible,
.ed-card-sort-dir:focus-visible,
.ed-finance-close-btn:focus-visible {
  outline: 2px solid var(--ed-accent);
  outline-offset: 2px;
}

.ed-ink-retry-btn:active,
.ed-ink-detail-link:active,
.ed-ping-detail-link:active {
  transform: scale(0.96);
}

@media (hover: hover) and (pointer: fine) {
  .ed-ink-retry-btn:hover:not(:disabled),
  .ed-ink-detail-link:hover,
  .ed-ping-detail-link:hover {
    border-color: var(--ed-accent);
    background: var(--ed-accent-tint);
    color: var(--ed-accent-text, var(--ed-accent-deep));
  }
}

.ed-ink-retry-btn:disabled {
  opacity: 0.6;
  cursor: default;
}

.ed-fact-action {
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
  border-radius: 5px;
  transition: color 150ms var(--lnl-ease-out);
}

@media (hover: hover) and (pointer: fine) {
  .ed-fact-action:hover:not(:disabled) {
    color: var(--ed-accent-text, var(--ed-accent-deep));
  }
}

.ed-online-trigger {
  display: grid;
  gap: 2px;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
  border-radius: 6px;
}

.ed-online-trigger.is-active small {
  color: var(--ed-accent-text, var(--ed-accent-deep));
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
  position: relative;
  z-index: 2;
  display: grid;
  gap: 16px;
  scroll-margin-top: calc(var(--lnl-safe-top, 0px) + 88px);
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

@media (max-width: 520px) {
  .ed-group-nav {
    flex: 1 1 100%;
  }

  .ed-toolbar-actions {
    margin-left: auto;
  }
}

.ed-group-nav {
  position: relative;
  display: inline-flex;
  max-width: 100%;
  min-width: 0;
  align-items: center;
  gap: 4px;
  padding: 5px;
  border: 1px solid var(--ed-line);
  border-radius: 12px;
  background: var(--ed-surface-soft);
  overflow-x: auto;
  scrollbar-width: none;
}

.ed-group-nav::-webkit-scrollbar {
  display: none;
}

.ed-group-btn {
  position: relative;
  z-index: 1;
  flex: none;
  padding: 6px 13px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--ed-muted);
  font-size: 13.5px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition: color 160ms ease;
}

@media (hover: hover) and (pointer: fine) {
  .ed-group-btn:hover {
    color: var(--ed-ink);
  }
}

.ed-group-btn.is-active {
  color: var(--ed-accent-deep);
  font-weight: 600;
}

.ed-home.is-dark .ed-group-btn.is-active {
  color: var(--ed-accent);
}

.ed-group-btn:focus-visible,
.ed-tool-btn:focus-visible,
.ed-search-clear:focus-visible {
  outline: 2px solid var(--ed-accent);
  outline-offset: 2px;
}

.ed-group-indicator {
  position: absolute;
  z-index: 0;
  top: 5px;
  bottom: 5px;
  left: 0;
  height: auto;
  border: 1px solid color-mix(in srgb, var(--ed-accent) 34%, var(--ed-line-strong));
  border-radius: 9px;
  background: var(--ed-surface-raised);
  box-shadow: 0 2px 8px rgba(20, 20, 19, 0.06);
  pointer-events: none;
  transition: opacity 160ms ease;
}

.ed-home.is-dark .ed-group-indicator {
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.34);
}

.ed-group-indicator.is-ready {
  transition:
    transform 280ms var(--lnl-ease-spring, cubic-bezier(0.34, 1.32, 0.64, 1)),
    width 280ms var(--lnl-ease-out),
    opacity 160ms var(--lnl-ease-out);
}

.ed-toolbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.ed-view-switch {
  position: relative;
  isolation: isolate;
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
  box-shadow:
    inset 0 0 0 1px color-mix(in srgb, var(--ed-accent) 44%, transparent),
    0 1px 4px rgba(20, 20, 19, 0.06);
  transform: translate3d(calc(var(--ed-view-index, 0) * 34px), 0, 0);
  transition: transform 280ms var(--lnl-ease-spring, cubic-bezier(0.34, 1.32, 0.64, 1));
  pointer-events: none;
}

.ed-finance-trigger-cell {
  position: relative;
  overflow: visible !important;
}

.ed-finance-trigger {
  display: grid;
  width: 100%;
  height: 100%;
  gap: 3px;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.ed-finance-trigger-label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.ed-finance-chevron {
  transition: transform 200ms var(--lnl-ease-out);
}

.ed-finance-chevron.is-open {
  transform: rotate(180deg);
}

.ed-finance-close-btn {
  display: inline-grid;
  width: 22px;
  height: 22px;
  place-items: center;
  border: 1px solid var(--ed-line);
  border-radius: 999px;
  background: var(--ed-surface-soft);
  color: var(--ed-muted);
  cursor: pointer;
}

.ed-finance-popover {
  position: absolute;
  z-index: 30;
  right: 0;
  bottom: calc(100% + 8px);
  width: min(296px, calc(100vw - 24px));
  padding: 12px;
  border: 1px solid var(--ed-line-strong);
  border-radius: 12px;
  background: var(--ed-surface-raised);
  box-shadow: var(--ed-ring-card-hover, 0 14px 32px rgba(20, 20, 19, 0.14));
}

.ed-finance-popover.is-standalone {
  bottom: auto;
  top: calc(100% + 8px);
}

.ed-finance-pop-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
  color: var(--ed-muted);
  font-size: 11px;
}

.ed-finance-free-btn {
  padding: 2px 7px;
  border: 1px solid var(--ed-line);
  border-radius: 999px;
  background: var(--ed-surface-soft);
  color: var(--ed-muted);
  font-size: 10px;
  cursor: pointer;
}

.ed-finance-free-btn.is-active {
  border-color: color-mix(in srgb, var(--ed-accent) 46%, var(--ed-line-strong));
  background: var(--ed-accent-tint);
  color: var(--ed-accent);
}

.ed-finance-currencies {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-bottom: 8px;
}

.ed-finance-curr-btn {
  padding: 3px 7px;
  border: 1px solid var(--ed-line);
  border-radius: 6px;
  background: var(--ed-surface-soft);
  color: var(--ed-muted);
  font: 500 10.5px/1.2 var(--font-mono);
  cursor: pointer;
}

.ed-finance-curr-btn.is-active {
  border-color: var(--ed-accent);
  background: var(--ed-accent-tint);
  color: var(--ed-accent);
}

.ed-finance-rates {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px 12px;
  font: 500 11px/1.4 var(--font-num);
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum' 1;
  color: var(--ed-ink-soft);
}

.ed-finance-rates > div {
  display: flex;
  justify-content: space-between;
  gap: 6px;
}

.ed-finance-rates span {
  color: var(--ed-muted);
}

.ed-filter-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  margin-top: 10px;
}

.ed-filter-pills {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.ed-filter-pill,
.ed-filter-chip,
.ed-filter-reset {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  padding: 0 11px;
  border: 1px solid var(--ed-line);
  border-radius: 999px;
  background: var(--ed-surface-soft);
  color: var(--ed-muted);
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
  transition:
    color 150ms var(--lnl-ease-out),
    border-color 150ms var(--lnl-ease-out),
    background-color 150ms var(--lnl-ease-out),
    transform 120ms var(--lnl-ease-out);
}

@media (hover: hover) and (pointer: fine) {
  .ed-filter-pill:hover:not(.is-active),
  .ed-filter-reset:hover {
    border-color: color-mix(in srgb, var(--ed-accent) 44%, var(--ed-line-strong));
    color: var(--ed-ink);
  }

  .ed-filter-chip:hover {
    border-color: var(--ed-accent);
  }

  .ed-card-sort-dir:hover {
    border-color: var(--ed-accent);
    color: var(--ed-accent-text, var(--ed-accent-deep));
  }
}

.ed-filter-pill:active,
.ed-filter-chip:active,
.ed-filter-reset:active,
.ed-card-sort-dir:active {
  transform: scale(0.96);
}

.ed-filter-pill.is-active,
.ed-filter-chip {
  border-color: color-mix(in srgb, var(--ed-accent) 44%, var(--ed-line-strong));
  background: var(--ed-accent-tint);
  color: var(--ed-accent-deep);
}

.ed-home.is-dark .ed-filter-pill.is-active,
.ed-home.is-dark .ed-filter-chip {
  color: var(--ed-accent);
}

.ed-filter-reset {
  border-style: dashed;
  background: transparent;
}

.ed-card-sort-group {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.ed-card-sort select {
  height: 28px;
  padding: 0 9px;
  border: 1px solid var(--ed-line);
  border-radius: 999px;
  background: var(--ed-surface-raised);
  color: var(--ed-muted);
  font-size: 11.5px;
  cursor: pointer;
}

.ed-card-sort-dir {
  display: inline-grid;
  width: 28px;
  height: 28px;
  place-items: center;
  border: 1px solid var(--ed-line);
  border-radius: 999px;
  background: var(--ed-surface-raised);
  color: var(--ed-muted);
  cursor: pointer;
  transition:
    color 150ms var(--lnl-ease-out),
    border-color 150ms var(--lnl-ease-out),
    transform 120ms var(--lnl-ease-out);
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

.ed-tool-btn.is-seg.is-active {
  border-color: transparent;
  background: transparent;
  color: var(--ed-accent);
}

.ed-tool-btn:not(.is-seg).is-active {
  border-color: var(--ed-accent);
  color: var(--ed-accent);
  background: var(--ed-accent-tint);
}

@media (hover: hover) and (pointer: fine) {
  .ed-tool-btn.is-seg:hover {
    border-color: transparent;
    background: transparent;
    color: var(--ed-accent);
  }

  .ed-tool-btn:not(.is-seg):hover {
    border-color: var(--ed-accent);
    color: var(--ed-accent);
    background: var(--ed-accent-tint);
  }
}

.ed-search-toggle.is-open {
  border-color: var(--ed-accent);
}

.ed-search-drawer {
  display: grid;
  grid-template-rows: 0fr;
  overflow: hidden;
  pointer-events: none;
  transition: grid-template-rows 280ms var(--ed-ease-reveal);
}

.ed-search-drawer.is-open {
  grid-template-rows: 1fr;
  pointer-events: auto;
}

.ed-search-drawer-inner {
  min-height: 0;
  padding: 0 4px;
  overflow: hidden;
  opacity: 0;
  transform: translate3d(0, -6px, 0);
  transition:
    opacity 180ms ease,
    transform 280ms var(--ed-ease-reveal),
    padding-top 280ms var(--ed-ease-reveal),
    padding-bottom 280ms var(--ed-ease-reveal);
}

.ed-search-drawer.is-open .ed-search-drawer-inner {
  padding: 6px 4px 10px;
  opacity: 1;
  transform: none;
}

.ed-search-bar {
  display: flex;
  width: min(100%, 560px);
  min-height: 44px;
  margin-left: auto;
  align-items: center;
  gap: 10px;
  padding: 4px 10px 4px 8px;
  border: 1px solid var(--ed-line-strong);
  border-radius: 14px;
  background: var(--ed-surface-raised);
  color: var(--ed-muted);
  box-shadow:
    inset 0 1px 0 color-mix(in srgb, white 55%, transparent),
    0 4px 16px rgba(20, 20, 19, 0.04);
  transition:
    border-color 160ms ease,
    box-shadow 180ms ease,
    background-color 160ms ease;
}

@media (max-width: 640px) {
  .ed-search-bar {
    width: 100%;
  }
}

.ed-search-bar:focus-within {
  border-color: color-mix(in srgb, var(--ed-accent) 68%, var(--ed-line-strong));
  box-shadow:
    0 0 0 3px color-mix(in srgb, var(--ed-accent) 16%, transparent),
    0 10px 26px color-mix(in srgb, var(--ed-accent) 8%, rgba(20, 20, 19, 0.08));
}

.ed-search-icon {
  display: inline-grid;
  width: 28px;
  height: 28px;
  flex: none;
  place-items: center;
  border-radius: 9px;
  background: var(--ed-surface-soft);
  color: var(--ed-muted);
  transition:
    background-color 160ms ease,
    color 160ms ease;
}

.ed-search-bar:focus-within .ed-search-icon {
  background: var(--ed-accent-tint);
  color: var(--ed-accent);
}

.ed-search-input {
  flex: 1;
  width: 100%;
  min-width: 0;
  height: 36px;
  padding: 0 2px !important;
  border: 0 !important;
  border-radius: 0 !important;
  background: transparent !important;
  box-shadow: none !important;
  outline: 0 !important;
  color: var(--ed-ink);
  font-size: 14px;
  line-height: 1.4;
}

.ed-search-input:focus,
.ed-search-input:focus-visible {
  border: 0 !important;
  background: transparent !important;
  box-shadow: none !important;
  outline: 0 !important;
}

.ed-search-input::placeholder {
  color: var(--ed-subtle);
}

.ed-search-trailing {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 6px;
}

.ed-clear-pop-enter-active,
.ed-clear-pop-leave-active {
  transition:
    opacity 130ms ease,
    transform 150ms var(--ed-ease-reveal);
}

.ed-clear-pop-enter-from,
.ed-clear-pop-leave-to {
  opacity: 0;
  transform: scale(0.78);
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
    opacity 150ms var(--lnl-ease-out),
    transform 180ms var(--lnl-ease-out);
}

.ed-view-swap-leave-active {
  transition:
    opacity 120ms var(--lnl-ease-in),
    transform 120ms var(--lnl-ease-in);
}

.ed-view-swap-enter-from {
  opacity: 0;
  transform: translate3d(0, 6px, 0);
}

.ed-view-swap-leave-to {
  opacity: 0;
  transform: translate3d(0, -4px, 0);
}

.ed-search-clear {
  position: relative;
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

.ed-search-clear::after {
  content: '';
  position: absolute;
  inset: -6px;
}

@media (hover: hover) and (pointer: fine) {
  .ed-search-clear:hover {
    background: var(--ed-accent-tint);
    color: var(--ed-accent);
  }
}

.ed-fade-swap-enter-active,
.ed-fade-swap-leave-active {
  transition:
    opacity 170ms ease,
    transform 210ms var(--ed-ease-reveal);
}

.ed-fade-swap-enter-from {
  opacity: 0;
  transform: translate3d(0, 5px, 0);
}

.ed-fade-swap-leave-to {
  opacity: 0;
  transform: translate3d(0, -4px, 0);
}

.ed-search-clear:active {
  transform: scale(0.9);
}

.ed-search-count {
  padding: 4px 9px;
  border: 1px solid var(--ed-line);
  border-radius: 999px;
  background: var(--ed-surface-soft);
  color: var(--ed-muted);
  font: 600 11px/1 var(--font-num);
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum' 1;
  white-space: nowrap;
  transition:
    background-color 160ms ease,
    border-color 160ms ease,
    color 160ms ease;
}

.ed-search-count.is-filtered {
  border-color: color-mix(in srgb, var(--ed-accent) 34%, var(--ed-line));
  background: var(--ed-accent-tint);
  color: var(--ed-accent-deep);
}

.ed-search-kbd {
  align-items: center;
  justify-content: center;
  height: 22px;
  padding: 0 6px;
  border: 1px solid var(--ed-line);
  border-bottom-width: 2px;
  border-radius: 6px;
  background: var(--ed-surface-soft);
  color: var(--ed-subtle);
  font: 600 9.5px/1 var(--font-mono);
  letter-spacing: 0.04em;
}

.ed-cards-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(340px, 100%), 1fr));
  grid-auto-rows: 1fr;
  align-items: stretch;
  gap: 16px;
}

.ed-node-card-item {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.ed-loading-state {
  display: grid;
  min-height: 8rem;
  place-items: center;
  padding: 28px 0;
}

.ed-loading-pill {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border: 1px solid var(--ed-line-strong);
  border-radius: 12px;
  background: var(--ed-surface-raised);
  color: var(--ed-muted);
  box-shadow: 0 6px 18px rgba(20, 20, 19, 0.05);
}

.ed-loading-pill > svg {
  flex: none;
  color: var(--ed-accent);
  animation: ed-loading-spin 900ms linear infinite;
}

.ed-loading-pill span {
  display: grid;
  gap: 2px;
}

.ed-loading-pill strong {
  color: var(--ed-ink);
  font-size: 12px;
  font-weight: 600;
}

.ed-loading-pill small {
  font: 10px/1.2 var(--font-mono);
  letter-spacing: 0.04em;
}

@keyframes ed-loading-spin {
  to {
    transform: rotate(1turn);
  }
}

.ed-node-card-item.is-initial-rise {
  animation: ed-card-rise-up 520ms var(--ed-card-delay, 0ms) cubic-bezier(0.22, 1, 0.36, 1) both;
}

@keyframes ed-card-rise-up {
  from {
    opacity: 0;
    transform: translate3d(0, 20px, 0);
  }
  to {
    opacity: 1;
    transform: translate3d(0, 0, 0);
  }
}

.ed-cards-enter-active {
  transition:
    opacity 260ms var(--lnl-ease-out),
    transform 320ms var(--ed-ease-reveal);
  transition-delay: var(--ed-card-delay, 0ms);
}

.ed-cards-move {
  transition: transform 320ms var(--lnl-ease-out);
}

.ed-cards-leave-active {
  z-index: 0;
  transition:
    opacity 180ms var(--lnl-ease-in),
    transform 190ms var(--lnl-ease-in);
}

.ed-cards-enter-from {
  opacity: 0;
  transform: translate3d(0, 10px, 0);
}

.ed-cards-leave-to {
  opacity: 0;
  transform: translate3d(0, -6px, 0);
}

@media (pointer: coarse) {
  .ed-search-input {
    font-size: 16px;
  }

  .ed-view-switch {
    grid-template-columns: repeat(2, 38px);
  }

  .ed-view-switch-thumb {
    width: 38px;
    height: 36px;
    transform: translate3d(calc(var(--ed-view-index, 0) * 40px), 0, 0);
  }

  .ed-tool-btn.is-seg {
    width: 38px;
    height: 36px;
  }

  .ed-tool-btn:not(.is-seg) {
    width: 42px;
    height: 42px;
  }

  .ed-group-btn,
  .ed-filter-pill,
  .ed-filter-chip,
  .ed-filter-reset,
  .ed-card-sort select,
  .ed-card-sort-dir,
  .ed-ink-retry-btn,
  .ed-ink-detail-link,
  .ed-ping-detail-link {
    min-height: 44px;
    height: auto;
    padding-inline: 12px;
  }

  .ed-card-sort-dir {
    width: 44px;
    padding-inline: 0;
  }
}

.ed-home.is-motion-reduced .ed-node-card-item.is-initial-rise {
  animation: none;
}

.ed-home.is-motion-reduced .ed-group-indicator,
.ed-home.is-motion-reduced .ed-view-switch-thumb,
.ed-home.is-motion-reduced .ed-search-drawer,
.ed-home.is-motion-reduced .ed-search-drawer-inner,
.ed-home.is-motion-reduced .ed-search-clear,
.ed-home.is-motion-reduced .ed-clear-pop-enter-active,
.ed-home.is-motion-reduced .ed-clear-pop-leave-active,
.ed-home.is-motion-reduced .ed-cards-enter-active,
.ed-home.is-motion-reduced .ed-cards-leave-active,
.ed-home.is-motion-reduced .ed-cards-move {
  transition: none;
  transition-delay: 0ms;
}

@media (prefers-reduced-motion: reduce) {
  .ed-node-card-item.is-initial-rise {
    animation: none;
  }

  .ed-group-indicator,
  .ed-view-switch-thumb,
  .ed-search-drawer,
  .ed-search-drawer-inner,
  .ed-search-clear,
  .ed-clear-pop-enter-active,
  .ed-clear-pop-leave-active,
  .ed-icon-swap-enter-active,
  .ed-icon-swap-leave-active,
  .ed-view-swap-enter-active,
  .ed-view-swap-leave-active,
  .ed-cards-enter-active,
  .ed-cards-leave-active,
  .ed-cards-move {
    transition: none;
    transition-delay: 0ms;
  }
}
</style>

<style>
html.dark .ed-ink-badge {
  color: var(--ed-accent);
}

html.dark .ed-search-bar:not(:focus-within) {
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.04),
    0 8px 24px rgba(0, 0, 0, 0.24);
}

html.dark .ed-search-count.is-filtered {
  color: var(--ed-accent);
}
</style>
