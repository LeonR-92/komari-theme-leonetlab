<script setup lang="ts">
import type { NodeData } from '@/stores/nodes'
import { Icon } from '@iconify/vue'
import { useDocumentVisibility, useIntervalFn, useNow } from '@vueuse/core'
import { computed, defineAsyncComponent, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import MarkdownRenderer from '@/components/MarkdownRenderer.vue'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { DataTooltip } from '@/components/ui/data-tooltip'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Empty } from '@/components/ui/empty'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAnnouncer } from '@/composables/useAnnouncer'
import { useAppearanceController } from '@/composables/useAppearanceController'
import { useBackgroundSurface } from '@/composables/useBackgroundSurface'
import { CARD_SORT_OPTIONS, formatRegionFilterLabel, isEditableElement, isOverlayBlockingShortcuts, useFilteredNodes } from '@/composables/useFilteredNodes'
import { useFinanceRates } from '@/composables/useFinanceRates'
import { useMotionPreference } from '@/composables/useMotionPreference'
import { setSharedPingPollingPaused } from '@/composables/useNodePingStats'
import { useStaggeredReveal } from '@/composables/useStaggeredReveal'
import { useAppStore } from '@/stores/app'
import { useNodesStore } from '@/stores/nodes'
import * as financeHelper from '@/utils/financeHelper'
import { isNodeInGroup } from '@/utils/groupHelper'
import { getInitManager } from '@/utils/init'
import { isMobileLike, MOBILE_NO_MOVE_CLASS } from '@/utils/mobilePerf'

defineOptions({ name: 'HomeView' })

const EditorialHomeView = defineAsyncComponent(() => import('@/shells/editorial/EditorialHomeView.vue'))
const NodeCard = defineAsyncComponent(() => import('@/components/NodeCard.vue'))
const NodeGeneralCards = defineAsyncComponent(() => import('@/components/NodeGeneralCards.vue'))
const NodeList = defineAsyncComponent(() => import('@/components/NodeList.vue'))
const PingChart = defineAsyncComponent(() => import('@/components/PingChart.vue'))

const nodeItemStaggerMs = 55
const nodeItemStaggerLimit = 12

const appStore = useAppStore()
const { motionReduced } = useMotionPreference()
const { closeAppearancePanel, shellMorphActive } = useAppearanceController()
const { pickSurfaceClass } = useBackgroundSurface()
const nodesStore = useNodesStore()
const router = useRouter()
const route = useRoute()
const { announce } = useAnnouncer()
const { rates: exchangeRates, ensureFinanceRates } = useFinanceRates()
const { now, pause: pauseClock, resume: resumeClock } = useNow({ interval: 60_000, controls: true })
const documentVisibility = useDocumentVisibility()
const homeActive = ref(true)
const expiryRotationIndex = ref(0)
const EXPIRY_WARNING_MS = 3 * 24 * 60 * 60 * 1000
const showNodeLoadingState = ref(false)
let nodeLoadingStateTimer: number | null = null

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

const expiringNodes = computed(() => nodesStore.nodes
  .filter(node => appStore.isLoggedIn || !node.hidden)
  .map(node => ({
    node,
    // expired_at 未设置（null/空）时记为 NaN，下方过滤会排除
    remainingMs: node.expired_at ? new Date(node.expired_at).getTime() - now.value.getTime() : Number.NaN,
  }))
  .filter(item => Number.isFinite(item.remainingMs) && item.remainingMs > 0 && item.remainingMs <= EXPIRY_WARNING_MS)
  .sort((a, b) => {
    const renewDiff = Number(Boolean(a.node.auto_renewal)) - Number(Boolean(b.node.auto_renewal))
    return renewDiff !== 0 ? renewDiff : a.remainingMs - b.remainingMs
  }))

const currentExpiringNode = computed(() => {
  if (expiringNodes.value.length === 0)
    return null
  return expiringNodes.value[expiryRotationIndex.value % expiringNodes.value.length]
})

const dailySpend = computed(() => {
  const targetCurrency = appStore.nodeCardCurrency
  const rate = exchangeRates.value[targetCurrency] || 1
  const dailyCNY = financeHelper.calculateTotalDailyCostCNY(
    nodesStore.nodes,
    exchangeRates.value,
    financeHelper.shouldExcludeFreeNodes(),
  )
  return financeHelper.formatFinanceAmount(dailyCNY * rate, targetCurrency)
})

const auxiliaryStatus = computed(() => {
  const expiring = currentExpiringNode.value
  if (!expiring) {
    return {
      key: 'daily-cost',
      label: 'TODAY COST',
      value: `${dailySpend.value.symbol}${dailySpend.value.value}`,
      meta: dailySpend.value.currency,
      urgent: false,
    }
  }

  const hours = Math.max(1, Math.ceil(expiring.remainingMs / (60 * 60 * 1000)))
  const remaining = hours < 24 ? `${hours} 小时` : `${Math.ceil(hours / 24)} 天`
  return {
    key: expiring.node.uuid,
    label: 'EXPIRING ≤ 3D',
    value: expiring.node.name,
    meta: remaining,
    urgent: true,
  }
})

const { pause: pauseExpiryRotation, resume: resumeExpiryRotation } = useIntervalFn(() => {
  if (expiringNodes.value.length > 1)
    expiryRotationIndex.value = (expiryRotationIndex.value + 1) % expiringNodes.value.length
  else
    expiryRotationIndex.value = 0
}, 4200)

onActivated(() => {
  homeActive.value = true
  setSharedPingPollingPaused(false)
  resumeHomeStatus()
  scheduleNodeLoadingState()
  const savedScrollY = Math.max(0, appStore.homeScrollPosition)
  nextTick(() => {
    window.scrollTo({ top: savedScrollY, behavior: 'instant' })
  })
})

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

watch(
  () => nodesStore.nodes.some(node => Number(node.price) > 0),
  hasPaidNode => hasPaidNode && void ensureFinanceRates(),
  { immediate: true },
)

const searchText = computed({
  get: () => appStore.nodeSearchQuery,
  set: (value: string) => {
    appStore.nodeSearchQuery = value
  },
})
const debouncedSearchText = ref(appStore.nodeSearchQuery)
const searchOpen = ref(Boolean(appStore.nodeSearchQuery.trim()))
const pendingViewMode = ref(appStore.nodeViewMode)
const isViewSwapping = ref(false)
let viewSwapResetTimer: number | null = null
const searchReorderMotionActive = ref(false)
let searchReorderMotionTimer: number | null = null
const nodeMoveClass = computed(() =>
  isMobileLike || !searchReorderMotionActive.value ? MOBILE_NO_MOVE_CLASS : undefined,
)
const selectedPingNodeUuid = ref<string | null>(null)
const pingDialogOpen = ref(false)
let pingDialogCleanupTimer: number | null = null
let viewModeFeedbackFrame = 0
let viewModeCommitFrame = 0
let searchFocusFeedbackFrame = 0
let searchFocusCommitFrame = 0
let searchDebounceTimer: number | null = null
let interactionRun = 0
const onlineNodeCount = computed(() => nodesStore.onlineCount)
const totalNodeCount = computed(() => nodesStore.totalCount)

const isRetryingConnection = ref(false)
let announceDebounceTimer: number | null = null
let syncingFromUrl = false

const {
  groupNodes: groupNodeList,
  filteredNodes: nodeList,
  hasAnyActiveFilter,
  setCardSortKey,
  toggleSortOrder,
} = useFilteredNodes(debouncedSearchText)

const sampledGroupNodeList = computed(() => {
  return nodesStore.earthNodes.filter(node => isNodeInGroup(node.group, appStore.nodeSelectedGroup))
})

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
    return '暂无节点'
  return `在当前筛选（${reasons.join(' · ')}）下未找到匹配节点`
})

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
  if (!homeActive.value || appStore.isEditorial || syncingFromUrl || route.name !== 'home')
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
      if (homeActive.value && !appStore.isEditorial && hasAnyActiveFilter.value)
        announce(`已筛选出 ${nodeList.value.length} 个节点，共 ${groupNodeList.value.length} 个`)
    }, 260)
  },
)

function handleOnlineStatusClick() {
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
  document.querySelector<HTMLElement>('.lnl-filter-bar button, #node-search')?.focus({ preventScroll: true })
}

async function clearTagFilter() {
  appStore.nodeTagFilter = ''
  announce('已清除标签筛选')
  await nextTick()
  document.querySelector<HTMLElement>('.lnl-filter-bar button, #node-search')?.focus({ preventScroll: true })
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

watch(() => appStore.nodeViewMode, (mode) => {
  pendingViewMode.value = mode
})

watch(() => appStore.nodeSelectedGroup, () => {
  if (!homeActive.value || appStore.isEditorial)
    return
  beginSearchReorderMotion()
  finishSearchReorderMotionLater()
})

function beginSearchReorderMotion() {
  if (searchReorderMotionTimer !== null) {
    window.clearTimeout(searchReorderMotionTimer)
    searchReorderMotionTimer = null
  }
  searchReorderMotionActive.value = true
}

function setNodeViewMode(mode: 'card' | 'list') {
  window.cancelAnimationFrame(viewModeFeedbackFrame)
  window.cancelAnimationFrame(viewModeCommitFrame)
  viewModeFeedbackFrame = 0
  viewModeCommitFrame = 0
  if (viewSwapResetTimer !== null) {
    window.clearTimeout(viewSwapResetTimer)
    viewSwapResetTimer = null
  }
  if (!homeActive.value || (appStore.nodeViewMode === mode && pendingViewMode.value === mode))
    return
  pendingViewMode.value = mode
  if (motionReduced.value || nodeList.value.length === 0) {
    isViewSwapping.value = false
    appStore.nodeViewMode = mode
    return
  }
  // Paint the control feedback before replacing the card/list DOM. The second
  // frame keeps view changes responsive on CPU-throttled mobile devices.
  viewModeFeedbackFrame = window.requestAnimationFrame(() => {
    viewModeFeedbackFrame = 0
    viewModeCommitFrame = window.requestAnimationFrame(() => {
      viewModeCommitFrame = 0
      isViewSwapping.value = true
      appStore.nodeViewMode = mode
      viewSwapResetTimer = window.setTimeout(() => {
        viewSwapResetTimer = null
        isViewSwapping.value = false
      }, 360)
    })
  })
}

function handleCardSortChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  cancelCardReveal()
  beginSearchReorderMotion()
  setCardSortKey(value)
  finishSearchReorderMotionLater()
}

function finishSearchReorderMotionLater() {
  if (searchReorderMotionTimer !== null)
    window.clearTimeout(searchReorderMotionTimer)
  searchReorderMotionTimer = window.setTimeout(() => {
    searchReorderMotionActive.value = false
    searchReorderMotionTimer = null
  }, 520)
}

watch(searchText, (value) => {
  if (searchDebounceTimer !== null)
    window.clearTimeout(searchDebounceTimer)
  searchDebounceTimer = null
  if (!homeActive.value)
    return
  searchDebounceTimer = window.setTimeout(() => {
    searchDebounceTimer = null
    cancelCardReveal()
    beginSearchReorderMotion()
    debouncedSearchText.value = value
    finishSearchReorderMotionLater()
  }, 150)
})

async function toggleNodeSearch() {
  cancelCardReveal()
  window.cancelAnimationFrame(searchFocusFeedbackFrame)
  window.cancelAnimationFrame(searchFocusCommitFrame)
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
  if (!homeActive.value || !searchOpen.value || run !== interactionRun)
    return
  window.cancelAnimationFrame(searchFocusFeedbackFrame)
  window.cancelAnimationFrame(searchFocusCommitFrame)
  // Let the drawer feedback paint before focus may open a mobile soft keyboard.
  searchFocusFeedbackFrame = window.requestAnimationFrame(() => {
    searchFocusFeedbackFrame = 0
    searchFocusCommitFrame = window.requestAnimationFrame(() => {
      searchFocusCommitFrame = 0
      if (homeActive.value && searchOpen.value && run === interactionRun)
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
    const first = document.querySelector<HTMLElement>('.lnl-node-card-item a, .lnl-node-card-item [role="button"], .lnl-node-list a, .lnl-node-list [role="button"], .lnl-node-list tr[tabindex]')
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

function clearNodeSearch() {
  beginSearchReorderMotion()
  searchText.value = ''
  debouncedSearchText.value = ''
  finishSearchReorderMotionLater()
  void nextTick(() => {
    document.querySelector<HTMLInputElement>('#node-search')?.focus({ preventScroll: true })
  })
}

function resetEmptyFilter() {
  cancelCardReveal()
  beginSearchReorderMotion()
  appStore.resetNodeFilters()
  appStore.nodeShowHidden = true
  appStore.nodeSelectedGroup = 'all'
  debouncedSearchText.value = ''
  finishSearchReorderMotionLater()
  announce('已重置全部筛选条件')
}

function handleGlobalKeydown(event: KeyboardEvent) {
  if (!homeActive.value || appStore.isEditorial || appStore.introActive || pingDialogOpen.value)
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
  void toggleNodeSearch()
}

onMounted(() => {
  applyQueryFiltersFromRoute()
  setSharedPingPollingPaused(false)
  window.addEventListener('keydown', handleGlobalKeydown)
})

const groups = computed(() => [
  { tab: '全部节点', name: 'all' },
  ...nodesStore.groups.map(g => ({ tab: g, name: g })),
])

watch(
  [() => nodesStore.initialized, () => nodesStore.groups],
  ([initialized, gs]) => {
    if (!initialized)
      return
    const cur = appStore.nodeSelectedGroup
    if (cur !== 'all' && !gs.includes(cur)) {
      appStore.nodeSelectedGroup = 'all'
    }
  },
  { immediate: true },
)

const selectedPingNode = computed(() => {
  if (!selectedPingNodeUuid.value)
    return null
  return nodesStore.nodesByUuid.get(selectedPingNodeUuid.value) ?? null
})

watch(pingDialogOpen, (open) => {
  if (pingDialogCleanupTimer !== null) {
    window.clearTimeout(pingDialogCleanupTimer)
    pingDialogCleanupTimer = null
  }
  if (!open) {
    if (!homeActive.value) {
      selectedPingNodeUuid.value = null
      return
    }
    pingDialogCleanupTimer = window.setTimeout(() => {
      selectedPingNodeUuid.value = null
      pingDialogCleanupTimer = null
    }, 340)
  }
})

function handleNodeClick(node: typeof nodesStore.nodes[number]) {
  closeAppearancePanel(false)
  router.push({ name: 'instance-detail', params: { id: node.uuid } })
}

function handlePingClick(node: NodeData) {
  closeAppearancePanel(false)
  if (pingDialogCleanupTimer !== null) {
    window.clearTimeout(pingDialogCleanupTimer)
    pingDialogCleanupTimer = null
  }
  selectedPingNodeUuid.value = node.uuid
  const run = interactionRun
  nextTick(() => {
    if (homeActive.value && run === interactionRun)
      pingDialogOpen.value = true
  })
}

function cancelHomeInteractionTasks() {
  interactionRun += 1
  window.cancelAnimationFrame(viewModeFeedbackFrame)
  window.cancelAnimationFrame(viewModeCommitFrame)
  window.cancelAnimationFrame(searchFocusFeedbackFrame)
  window.cancelAnimationFrame(searchFocusCommitFrame)
  if (pingDialogCleanupTimer !== null)
    window.clearTimeout(pingDialogCleanupTimer)
  if (searchReorderMotionTimer !== null)
    window.clearTimeout(searchReorderMotionTimer)
  if (searchDebounceTimer !== null)
    window.clearTimeout(searchDebounceTimer)
  pingDialogCleanupTimer = null
  searchReorderMotionTimer = null
  searchDebounceTimer = null
  searchReorderMotionActive.value = false
  isViewSwapping.value = false
  pendingViewMode.value = appStore.nodeViewMode
  debouncedSearchText.value = searchText.value
}

function resumeHomeStatus() {
  if (homeActive.value && !appStore.isEditorial && documentVisibility.value === 'visible') {
    resumeClock()
    if (expiringNodes.value.length > 1)
      resumeExpiryRotation()
    else
      pauseExpiryRotation()
  }
  else {
    pauseClock()
    pauseExpiryRotation()
  }
}

watch([documentVisibility, () => appStore.isEditorial, () => expiringNodes.value.length], ([visibility]) => {
  resumeHomeStatus()
  if (visibility !== 'visible')
    cancelHomeInteractionTasks()
}, { immediate: true })

onDeactivated(() => {
  homeActive.value = false
  setSharedPingPollingPaused(true)
  cancelHomeInteractionTasks()
  pingDialogOpen.value = false
  selectedPingNodeUuid.value = null
  pauseExpiryRotation()
  pauseClock()
  clearNodeLoadingStateTimer()
  showNodeLoadingState.value = false
  appStore.homeScrollPosition = window.scrollY
})

onBeforeUnmount(() => {
  if (viewSwapResetTimer !== null) {
    window.clearTimeout(viewSwapResetTimer)
    viewSwapResetTimer = null
  }
  if (announceDebounceTimer !== null) {
    window.clearTimeout(announceDebounceTimer)
    announceDebounceTimer = null
  }
  window.removeEventListener('keydown', handleGlobalKeydown)
  homeActive.value = false
  setSharedPingPollingPaused(false)
  cancelHomeInteractionTasks()
  clearNodeLoadingStateTimer()
})

function getNodeItemTransitionStyle(index: number): Record<string, string> {
  return {
    '--node-item-delay': `${Math.min(index, nodeItemStaggerLimit) * nodeItemStaggerMs}ms`,
    '--lnl-rise-delay': `${Math.min(index, 11) * 52}ms`,
  }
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
</script>

<template>
  <div class="home-shell-root">
    <EditorialHomeView v-if="appStore.isEditorial" />
    <div v-else class="home-view" :class="{ 'is-motion-reduced': motionReduced }">
      <section
        class="lnl-dashboard-head"
        :class="`is-${appStore.homeHeroLayout}`"
        aria-labelledby="overview-title"
      >
        <div v-if="appStore.homeHeroLayout !== 'hidden'" class="lnl-dashboard-copy">
          <span class="lnl-kicker">{{ appStore.brandHeroKicker }}</span>
          <h1 id="overview-title">
            {{ appStore.brandHeroTitle }}
          </h1>
          <p>{{ appStore.brandHeroDescription }}</p>
        </div>
        <h1 v-else id="overview-title" class="sr-only">
          {{ appStore.brandHeroTitle }}
        </h1>
        <dl class="lnl-dashboard-status">
          <div>
            <dt>ONLINE</dt>
            <dd>
              <button
                v-if="offlineTotalCount > 0 || appStore.nodeStatusFilter === 'offline'"
                type="button"
                class="lnl-status-action"
                :class="{ 'is-active': appStore.nodeStatusFilter === 'offline' }"
                :aria-pressed="appStore.nodeStatusFilter === 'offline'"
                :title="appStore.nodeStatusFilter === 'offline' ? '点击恢复全部节点' : `点击筛选 ${offlineTotalCount} 台离线节点`"
                @click="handleOnlineStatusClick"
              >
                {{ onlineNodeCount }}<span>/ {{ totalNodeCount }}</span>
              </button>
              <template v-else>
                {{ onlineNodeCount }}<span>/ {{ totalNodeCount }}</span>
              </template>
            </dd>
          </div>
          <div>
            <dt>TRANSPORT</dt>
            <dd>
              <button
                type="button"
                class="lnl-status-action"
                :disabled="isRetryingConnection"
                title="点击刷新并尝试重连"
                @click="handleRetryConnection"
              >
                {{ (nodesStore.activeTransport || appStore.rpcTransportMode).toUpperCase() }}
              </button>
            </dd>
          </div>
          <div class="lnl-dashboard-status-aux" :class="{ 'is-urgent': auxiliaryStatus.urgent }">
            <Transition :name="motionReduced ? undefined : 'status-rotate'" :mode="motionReduced ? undefined : 'out-in'">
              <div
                :key="auxiliaryStatus.key"
                class="lnl-dashboard-status-aux-inner"
              >
                <dt>{{ auxiliaryStatus.label }}</dt>
                <DataTooltip as="dd" portal placement="bottom" :content="auxiliaryStatus.value" class="block" content-class="whitespace-nowrap px-2 py-1 text-[11px]">
                  <span class="lnl-dashboard-status-value">{{ auxiliaryStatus.value }}</span>
                  <small>{{ auxiliaryStatus.meta }}</small>
                </DataTooltip>
              </div>
            </Transition>
          </div>
        </dl>
      </section>
      <div v-if="appStore.connectionError" class="alert lnl-link-interruption px-4">
        <Alert
          variant="destructive"
          role="alert"
          :class="pickSurfaceClass('border border-red-500/20 bg-red-400/8 rounded-[var(--lnl-radius-card)]', 'border border-red-400/25 bg-red-400/10 rounded-[var(--lnl-radius-card)]')"
        >
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div>
              <AlertTitle>RPC 服务错误</AlertTitle>
              <AlertDescription>连接服务器失败，请检查网络设置或点击右侧按钮重试。</AlertDescription>
            </div>
            <Button
              variant="outline"
              size="sm"
              class="shrink-0 rounded-full text-xs"
              :disabled="isRetryingConnection"
              @click="handleRetryConnection"
            >
              <Icon icon="tabler:refresh" :width="13" :height="13" :class="isRetryingConnection ? 'animate-spin' : ''" aria-hidden="true" />
              {{ isRetryingConnection ? '重连中…' : '立即重试' }}
            </Button>
          </div>
        </Alert>
      </div>

      <div v-if="appStore.alertEnabled && (appStore.alertTitle || appStore.alertContent.trim())" class="alert px-4">
        <Alert :class="pickSurfaceClass('border-none bg-background rounded-md', 'border-none bg-background/60 backdrop-blur-xs rounded-md')">
          <AlertTitle v-if="appStore.alertTitle">
            {{ appStore.alertTitle }}
          </AlertTitle>
          <AlertDescription v-if="appStore.alertContent.trim()">
            <MarkdownRenderer :content="appStore.alertContent" />
          </AlertDescription>
        </Alert>
      </div>

      <NodeGeneralCards
        v-if="appStore.earthViewMode !== 'hide'"
        :nodes="groupNodeList"
        :globe-nodes="sampledGroupNodeList"
        :transition-key="appStore.nodeSelectedGroup"
      />

      <div class="node-info p-4 pt-0 flex flex-col gap-4 relative z-10 md:pointer-events-none" :class="appStore.earthViewMode === 'hide' && 'pt-4'">
        <div class="nodes">
          <Tabs v-model="appStore.nodeSelectedGroup" class="w-full flex-col gap-4">
            <div
              class="lnl-node-toolbar"
              data-vt="node-toolbar"
              :class="{ 'is-searching': searchOpen, 'is-motion-reduced': motionReduced }"
            >
              <div class="lnl-node-tabs overflow-x-auto py-1 -my-1 px-1 -mx-1 rounded-sm md:pointer-events-auto">
                <TabsList :class="pickSurfaceClass('w-max h-8 bg-background/60 rounded-md', 'w-max h-8 bg-background/50 backdrop-blur-xl rounded-md')">
                  <TabsTrigger
                    v-for="g in groups" :key="g.name" :value="g.name"
                    class="lnl-group-tab h-6.5 flex-none shrink-0 text-xs border-none data-[state=active]:text-[var(--lnl-green)] shadow-none rounded-sm"
                  >
                    {{ g.tab }}
                  </TabsTrigger>
                </TabsList>
              </div>
              <div class="lnl-node-actions ml-auto search flex gap-2 items-center pointer-events-auto">
                <div
                  class="lnl-view-segmented"
                  :class="pickSurfaceClass('bg-background/90 border-[var(--lnl-line)]', 'bg-background/50 border-[var(--lnl-line)] backdrop-blur-xs')"
                  :style="{ '--view-index': pendingViewMode === 'list' ? 1 : 0 }"
                >
                  <span class="lnl-view-segmented-thumb" aria-hidden="true" />
                  <Button
                    variant="ghost" size="icon" aria-label="卡片视图"
                    :aria-pressed="appStore.nodeViewMode === 'card'"
                    class="lnl-view-mode-btn relative z-[1] h-7 w-7 border-none bg-transparent shadow-none rounded-md hover:bg-transparent"
                    :class="[pendingViewMode === 'card' ? 'is-active !text-[var(--lnl-green)]' : '']"
                    @click="setNodeViewMode('card')"
                  >
                    <Icon icon="tabler:layout-grid" :width="14" :height="14" />
                  </Button>
                  <Button
                    variant="ghost" size="icon" aria-label="列表视图"
                    :aria-pressed="appStore.nodeViewMode === 'list'"
                    class="lnl-view-mode-btn relative z-[1] h-7 w-7 border-none bg-transparent shadow-none rounded-md hover:bg-transparent"
                    :class="[pendingViewMode === 'list' ? 'is-active !text-[var(--lnl-green)]' : '']"
                    @click="setNodeViewMode('list')"
                  >
                    <Icon icon="tabler:table" :width="14" :height="14" />
                  </Button>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  class="lnl-node-search-toggle h-8 w-8 border-none shadow-none"
                  :aria-label="searchOpen ? '关闭节点搜索' : '打开节点搜索'"
                  :aria-expanded="searchOpen"
                  aria-controls="node-search"
                  @click="toggleNodeSearch"
                >
                  <Transition :name="motionReduced ? undefined : 'lnl-icon-swap'" :mode="motionReduced ? undefined : 'out-in'">
                    <Icon :key="searchOpen ? 'close' : 'open'" :icon="searchOpen ? 'tabler:x' : 'tabler:search'" :width="14" :height="14" />
                  </Transition>
                </Button>
              </div>
              <div class="lnl-node-search-drawer" :class="{ 'is-open': searchOpen }" :inert="!searchOpen">
                <div class="lnl-node-search-drawer-inner">
                  <div class="lnl-node-search-field" @keydown="handleSearchKeydown">
                    <span class="lnl-node-search-icon" aria-hidden="true">
                      <Icon icon="tabler:search" :width="14" :height="14" />
                    </span>
                    <Input
                      id="node-search"
                      v-model="searchText"
                      type="search"
                      name="node-search"
                      aria-label="搜索节点"
                      placeholder="搜索节点名称、地区、系统..."
                      :tabindex="searchOpen ? 0 : -1"
                      :aria-hidden="!searchOpen"
                      class="lnl-node-search-input"
                    />
                    <div class="lnl-node-search-trailing">
                      <Transition name="lnl-clear-pop" :css="!motionReduced">
                        <button
                          v-if="searchText"
                          type="button"
                          class="lnl-node-search-clear"
                          aria-label="清空搜索"
                          :tabindex="searchOpen ? 0 : -1"
                          @click="clearNodeSearch"
                        >
                          <Icon icon="tabler:x" :width="12" :height="12" />
                        </button>
                      </Transition>
                      <span
                        class="lnl-node-search-meta"
                        :class="{ 'is-filtered': hasAnyActiveFilter }"
                      >{{ hasAnyActiveFilter ? `${nodeList.length} / ${groupNodeList.length}` : `${groupNodeList.length} 个节点` }}</span>
                      <kbd class="lnl-node-search-kbd hidden sm:inline-flex" aria-hidden="true">ESC</kbd>
                    </div>
                  </div>
                </div>
              </div>
            </div>
            <div v-if="showFilterBar" class="lnl-filter-bar pointer-events-auto">
              <div v-if="offlineGroupCount > 0 || appStore.nodeStatusFilter !== 'all'" class="lnl-filter-pills" role="group" aria-label="在线状态筛选">
                <button
                  type="button"
                  class="lnl-filter-pill"
                  :class="{ 'is-active': appStore.nodeStatusFilter === 'all' }"
                  :aria-pressed="appStore.nodeStatusFilter === 'all'"
                  @click="appStore.nodeStatusFilter = 'all'"
                >
                  全部
                </button>
                <button
                  type="button"
                  class="lnl-filter-pill"
                  :class="{ 'is-active': appStore.nodeStatusFilter === 'online' }"
                  :aria-pressed="appStore.nodeStatusFilter === 'online'"
                  @click="appStore.nodeStatusFilter = 'online'"
                >
                  在线
                </button>
                <button
                  type="button"
                  class="lnl-filter-pill"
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
                class="lnl-filter-chip"
                :aria-label="`移除地区筛选：${formattedRegionFilter}`"
                @click="clearRegionFilter"
              >
                地区：{{ formattedRegionFilter }} <Icon icon="lucide:x" :width="11" :height="11" aria-hidden="true" />
              </button>
              <button
                v-if="appStore.nodeTagFilter"
                type="button"
                class="lnl-filter-chip"
                :aria-label="`移除标签筛选：${appStore.nodeTagFilter}`"
                @click="clearTagFilter"
              >
                标签：{{ appStore.nodeTagFilter }} <Icon icon="lucide:x" :width="11" :height="11" aria-hidden="true" />
              </button>
              <button
                v-if="hasHiddenNodes"
                type="button"
                class="lnl-filter-pill"
                :class="{ 'is-active': appStore.nodeShowHidden }"
                :aria-pressed="appStore.nodeShowHidden"
                @click="appStore.nodeShowHidden = !appStore.nodeShowHidden"
              >
                {{ appStore.nodeShowHidden ? '显示隐藏节点' : '已过滤隐藏节点' }}
              </button>
              <button v-if="hasAnyActiveFilter" type="button" class="lnl-filter-reset" @click="resetEmptyFilter">
                重置全部筛选
              </button>
              <div v-if="appStore.nodeViewMode === 'card' && groupNodeList.length > 1" class="lnl-card-sort-group ml-auto">
                <label class="lnl-card-sort">
                  <span class="sr-only">卡片排序</span>
                  <select :value="appStore.nodeSortKey || ''" aria-label="卡片排序" @change="handleCardSortChange">
                    <option v-for="opt in CARD_SORT_OPTIONS" :key="opt.value || 'default'" :value="opt.value">{{ opt.label }}</option>
                  </select>
                </label>
                <button
                  v-if="appStore.nodeSortKey"
                  type="button"
                  class="lnl-card-sort-dir"
                  :aria-label="appStore.nodeSortOrder === 'asc' ? '当前升序，点击切换为降序' : '当前降序，点击切换为升序'"
                  :title="appStore.nodeSortOrder === 'asc' ? '升序' : '降序'"
                  @click="handleToggleSortOrder"
                >
                  <Icon :icon="appStore.nodeSortOrder === 'asc' ? 'tabler:arrow-up' : 'tabler:arrow-down'" :width="13" :height="13" aria-hidden="true" />
                </button>
              </div>
            </div>
            <TabsContent :value="appStore.nodeSelectedGroup" class="pointer-events-auto">
              <Transition
                v-if="nodeList.length !== 0"
                :name="motionReduced ? undefined : 'lnl-view-swap'"
                :mode="motionReduced ? undefined : 'out-in'"
                @after-enter="isViewSwapping = false"
                @enter-cancelled="isViewSwapping = false"
              >
                <TransitionGroup
                  v-if="appStore.nodeViewMode === 'card'"
                  key="card"
                  :appear="!motionReduced && !shellMorphActive && !isViewSwapping"
                  :css="!motionReduced"
                  :move-class="nodeMoveClass"
                  name="node-card-switch"
                  tag="div"
                  class="relative gap-4 grid auto-rows-fr grid-cols-1 sm:grid-cols-[repeat(auto-fill,minmax(344px,1fr))]"
                  @before-leave="freezeLeavingNodeRect"
                  @leave-cancelled="clearLeavingNodeRect"
                >
                  <div
                    v-for="(node, index) in nodeList"
                    :key="node.uuid"
                    :data-vt-node-card="node.uuid"
                    class="lnl-node-card-item min-w-0"
                    :class="{ 'is-initial-rise': cardRevealActive }"
                    :style="getNodeItemTransitionStyle(index)"
                  >
                    <NodeCard :node="node" @click="handleNodeClick(node)" @ping-click="handlePingClick" />
                  </div>
                </TransitionGroup>
                <NodeList
                  v-else
                  key="list"
                  :nodes="nodeList"
                  :transition-key="appStore.nodeSelectedGroup"
                  :suppress-appear="isViewSwapping"
                  @click="handleNodeClick"
                  @ping-click="handlePingClick"
                />
              </Transition>
              <div
                v-else-if="!nodesStore.initialized"
                class="lnl-node-loading-stage"
                aria-label="正在载入节点"
                aria-busy="true"
              >
                <div v-if="showNodeLoadingState" class="lnl-node-loading-indicator" role="status">
                  <Icon icon="tabler:loader-2" :width="18" :height="18" aria-hidden="true" />
                  <span>
                    <strong>正在同步节点</strong>
                    <small>读取 Komari 实时状态</small>
                  </span>
                </div>
              </div>
              <div v-else class="text-muted-foreground text-center py-8 flex flex-col items-center gap-3">
                <Empty :description="emptyFilterDescription" />
                <Button
                  v-if="hasAnyActiveFilter && nodesStore.nodes.length > 0"
                  variant="outline"
                  size="sm"
                  class="rounded-full text-xs"
                  @click="resetEmptyFilter"
                >
                  重置全部筛选
                </Button>
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </div>

      <Dialog v-model:open="pingDialogOpen">
        <DialogContent
          v-if="selectedPingNode"
          class="lnl-ping-dialog w-[calc(100vw-1rem)] max-w-[1240px] gap-0 overflow-hidden rounded-[var(--lnl-radius-card)] p-0 sm:w-[calc(100vw-2rem)]"
          :class="[pickSurfaceClass('bg-background', 'bg-background/94'), { 'is-motion-reduced': motionReduced }]"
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
              class="lnl-ping-detail-link shrink-0"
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
  </div>
</template>

<style scoped>
.lnl-node-loading-stage {
  display: grid;
  min-height: 8rem;
  place-items: center;
}

.lnl-node-loading-indicator {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border: 1px solid var(--lnl-line);
  border-radius: var(--lnl-radius-control);
  background: color-mix(in srgb, var(--lnl-surface-raised) 88%, transparent);
  color: var(--muted-foreground);
  animation: lnl-node-loading-enter 220ms ease both;
}

.lnl-node-loading-indicator > svg {
  flex: none;
  color: var(--lnl-green);
  animation: lnl-node-loading-spin 900ms linear infinite;
}

.lnl-node-loading-indicator span {
  display: grid;
  gap: 2px;
}

.lnl-node-loading-indicator strong {
  color: var(--foreground);
  font-size: 12px;
  font-weight: 620;
}

.lnl-node-loading-indicator small {
  font: 10px/1.2 var(--font-mono);
  letter-spacing: 0.04em;
}

@keyframes lnl-node-loading-enter {
  from {
    opacity: 0;
    transform: translate3d(0, 4px, 0);
  }
}

@keyframes lnl-node-loading-spin {
  to {
    transform: rotate(1turn);
  }
}

.lnl-view-mode-btn.is-active {
  color: var(--lnl-green) !important;
}

.lnl-link-interruption :deep([role='alert']) {
  box-shadow: 0 14px 34px color-mix(in srgb, var(--destructive) 9%, transparent);
}

.lnl-node-search-drawer {
  grid-column: 1 / -1;
  display: grid;
  z-index: 2;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  box-sizing: border-box;
  grid-template-rows: 0fr;
  overflow: hidden;
  pointer-events: none;
  transition: grid-template-rows 220ms var(--lnl-ease-out);
}

.lnl-node-search-drawer.is-open {
  grid-template-rows: 1fr;
  pointer-events: auto;
  transition: grid-template-rows var(--lnl-motion-standard) var(--lnl-ease-emphasis);
}

.lnl-node-search-drawer-inner {
  display: flex;
  width: 100%;
  max-width: 100%;
  min-height: 0;
  min-width: 0;
  box-sizing: border-box;
  justify-content: flex-end;
  padding: 0 4px;
  overflow: hidden;
  opacity: 0;
  transform: translate3d(0, -8px, 0);
  transition:
    opacity 150ms ease,
    transform 220ms var(--lnl-ease-out),
    padding-top 220ms var(--lnl-ease-out),
    padding-bottom 220ms var(--lnl-ease-out);
}

.lnl-node-search-drawer.is-open .lnl-node-search-drawer-inner {
  padding: 10px 4px 10px;
  opacity: 1;
  transform: none;
  transition:
    opacity var(--lnl-motion-fast) ease,
    transform var(--lnl-motion-standard) var(--lnl-ease-emphasis),
    padding-top var(--lnl-motion-standard) var(--lnl-ease-emphasis),
    padding-bottom var(--lnl-motion-standard) var(--lnl-ease-emphasis);
}

.lnl-node-search-field {
  position: relative;
  display: flex;
  flex: 0 1 620px;
  width: clamp(280px, 52vw, 620px);
  max-width: calc(100% - 8px);
  min-width: 0;
  min-height: 44px;
  box-sizing: border-box;
  align-items: center;
  gap: 8px;
  padding: 4px 10px 4px 8px;
  border: 1px solid color-mix(in srgb, var(--lnl-line) 86%, var(--foreground) 10%);
  border-radius: 12px;
  background: color-mix(in srgb, var(--lnl-surface-raised, var(--card)) 94%, transparent);
  box-shadow:
    inset 0 1px 0 rgb(255 255 255 / 5%),
    var(--lnl-shadow-soft, 0 8px 24px rgb(0 0 0 / 8%));
  transition:
    border-color 160ms ease,
    box-shadow 180ms ease,
    background-color 160ms ease;
}

.lnl-node-search-icon {
  display: inline-grid;
  width: 28px;
  height: 28px;
  flex: none;
  place-items: center;
  border-radius: 8px;
  background: color-mix(in srgb, var(--lnl-surface-inner) 84%, transparent);
  color: var(--muted-foreground);
  transition:
    background-color 160ms ease,
    color 160ms ease;
}

.lnl-node-search-field:focus-within {
  border-color: color-mix(in srgb, var(--lnl-green) 62%, var(--lnl-line));
  box-shadow:
    0 0 0 3px color-mix(in srgb, var(--lnl-green) 16%, transparent),
    var(--lnl-shadow-soft, 0 8px 24px rgb(0 0 0 / 8%));
}

.lnl-node-search-field:focus-within .lnl-node-search-icon {
  background: color-mix(in srgb, var(--lnl-green) 14%, transparent);
  color: var(--lnl-green);
}

.lnl-node-search-trailing {
  position: static;
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.lnl-node-search-clear {
  position: relative;
  display: inline-grid;
  width: 22px;
  height: 22px;
  place-items: center;
  border: 0;
  border-radius: 999px;
  background: color-mix(in srgb, var(--muted-foreground) 14%, transparent);
  color: var(--muted-foreground);
  cursor: pointer;
  transition:
    background-color 140ms ease,
    color 140ms ease,
    transform 120ms var(--lnl-ease-out);
}

.lnl-node-search-clear::after {
  content: '';
  position: absolute;
  inset: -6px;
}

.lnl-node-search-clear:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--lnl-green) 46%, transparent);
  outline-offset: 1px;
}

@media (hover: hover) and (pointer: fine) {
  .lnl-node-search-clear:hover {
    background: color-mix(in srgb, var(--lnl-green) 16%, transparent);
    color: var(--lnl-green);
  }
}

.lnl-node-search-clear:active {
  transform: scale(0.9);
}

.lnl-node-search-meta {
  padding: 4px 8px;
  border: 1px solid var(--lnl-line);
  border-radius: 999px;
  background: color-mix(in srgb, var(--lnl-surface-inner) 78%, transparent);
  color: var(--muted-foreground);
  font: 600 10.5px/1 var(--font-num);
  font-variant-numeric: tabular-nums;
  font-feature-settings: 'tnum' 1;
  white-space: nowrap;
  transition:
    background-color 160ms ease,
    border-color 160ms ease,
    color 160ms ease;
}

.lnl-node-search-meta.is-filtered {
  border-color: color-mix(in srgb, var(--lnl-green) 36%, var(--lnl-line));
  background: color-mix(in srgb, var(--lnl-green) 13%, transparent);
  color: var(--lnl-green);
}

.lnl-node-search-kbd {
  align-items: center;
  justify-content: center;
  height: 22px;
  padding: 0 6px;
  border: 1px solid var(--lnl-line);
  border-bottom-width: 2px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--lnl-surface-inner) 82%, transparent);
  color: var(--muted-foreground);
  font: 600 9.5px/1 var(--font-mono);
  letter-spacing: 0.04em;
}

.lnl-clear-pop-enter-active,
.lnl-clear-pop-leave-active {
  transition:
    opacity 130ms ease,
    transform 150ms var(--lnl-ease-out);
}

.lnl-clear-pop-enter-from,
.lnl-clear-pop-leave-to {
  opacity: 0;
  transform: scale(0.78);
}

.lnl-node-toolbar {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: start;
  gap: 0 8px;
}

@media (max-width: 640px) {
  .lnl-node-toolbar {
    width: 100%;
  }

  .lnl-node-toolbar .lnl-node-tabs {
    width: 100%;
    min-width: 0;
  }

  .lnl-node-toolbar .lnl-node-actions {
    width: auto;
    min-width: 0;
    margin-left: 0;
  }

  .lnl-node-search-meta {
    font-size: 10px;
  }

  .lnl-node-search-field {
    flex-basis: auto;
    width: calc(100% - 8px);
    max-width: calc(100% - 8px);
  }
}

.lnl-view-segmented {
  position: relative;
  isolation: isolate;
  display: inline-grid;
  grid-template-columns: repeat(2, 28px);
  gap: 2px;
  padding: 2px;
  border: 1px solid;
  border-radius: calc(var(--lnl-radius-control) + 1px);
  box-shadow: inset 0 1px 0 rgb(255 255 255 / 4%);
}

.lnl-view-segmented-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  z-index: 0;
  width: 28px;
  height: 28px;
  border-radius: calc(var(--lnl-radius-control) - 2px);
  background: color-mix(in srgb, var(--lnl-green) 14%, var(--background));
  box-shadow:
    inset 0 0 0 1px color-mix(in srgb, var(--lnl-green) 28%, transparent),
    0 1px 3px rgb(0 0 0 / 8%);
  transform: translate3d(calc(var(--view-index, 0) * 30px), 0, 0);
  transition: transform 260ms var(--lnl-ease-spring, cubic-bezier(0.34, 1.32, 0.64, 1));
  pointer-events: none;
}

.lnl-filter-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  margin-top: 8px;
}

.lnl-filter-pills {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.lnl-filter-pill,
.lnl-filter-chip,
.lnl-filter-reset {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 10px;
  border: 1px solid var(--lnl-line);
  border-radius: 999px;
  background: var(--lnl-surface-inner);
  color: var(--muted-foreground);
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  transition:
    color 150ms var(--lnl-ease-out),
    border-color 150ms var(--lnl-ease-out),
    background-color 150ms var(--lnl-ease-out),
    transform 120ms var(--lnl-ease-out);
}

.lnl-status-action {
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
  border-radius: 6px;
  transition:
    color 150ms var(--lnl-ease-out),
    opacity 150ms var(--lnl-ease-out);
}

.lnl-status-action:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--lnl-green) 52%, transparent);
  outline-offset: 2px;
}

.lnl-status-action.is-active {
  color: var(--lnl-green);
}

@media (hover: hover) and (pointer: fine) {
  .lnl-status-action:hover:not(:disabled) {
    color: var(--lnl-green);
  }
}

.lnl-status-action:disabled {
  opacity: 0.6;
  cursor: default;
}

.lnl-ping-detail-link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 11px;
  border: 1px solid var(--lnl-line);
  border-radius: 999px;
  background: var(--lnl-surface-inner);
  color: var(--foreground);
  font-size: 11.5px;
  font-weight: 500;
  text-decoration: none;
  transition:
    color 150ms var(--lnl-ease-out),
    border-color 150ms var(--lnl-ease-out),
    background-color 150ms var(--lnl-ease-out),
    transform 120ms var(--lnl-ease-out);
}

.lnl-ping-detail-link:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--lnl-green) 52%, transparent);
  outline-offset: 2px;
}

.lnl-ping-detail-link:active {
  transform: scale(0.96);
}

@media (hover: hover) and (pointer: fine) {
  .lnl-ping-detail-link:hover {
    border-color: color-mix(in srgb, var(--lnl-green) 42%, var(--lnl-line));
    background: color-mix(in srgb, var(--lnl-green) 11%, var(--lnl-surface-raised));
    color: var(--lnl-green);
  }
}

.lnl-filter-pill:focus-visible,
.lnl-filter-chip:focus-visible,
.lnl-filter-reset:focus-visible,
.lnl-card-sort-dir:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--lnl-green) 52%, transparent);
  outline-offset: 2px;
}

@media (hover: hover) and (pointer: fine) {
  .lnl-filter-pill:hover:not(.is-active),
  .lnl-filter-reset:hover {
    border-color: color-mix(in srgb, var(--lnl-green) 36%, var(--lnl-line));
    color: var(--foreground);
  }

  .lnl-filter-chip:hover {
    border-color: color-mix(in srgb, var(--lnl-green) 56%, var(--lnl-line));
  }

  .lnl-card-sort-dir:hover {
    border-color: color-mix(in srgb, var(--lnl-green) 42%, var(--lnl-line));
    color: var(--lnl-green);
  }
}

.lnl-filter-pill:active,
.lnl-filter-chip:active,
.lnl-filter-reset:active,
.lnl-card-sort-dir:active {
  transform: scale(0.96);
}

.lnl-filter-pill.is-active,
.lnl-filter-chip {
  border-color: color-mix(in srgb, var(--lnl-green) 42%, var(--lnl-line));
  background: color-mix(in srgb, var(--lnl-green) 11%, var(--lnl-surface-raised));
  color: var(--lnl-green);
}

.lnl-filter-reset {
  border-style: dashed;
  background: transparent;
}

.lnl-card-sort-group {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.lnl-card-sort select {
  height: 26px;
  padding: 0 8px;
  border: 1px solid var(--lnl-line);
  border-radius: 999px;
  background: var(--lnl-surface-inner);
  color: var(--muted-foreground);
  font-size: 11px;
  cursor: pointer;
}

.lnl-card-sort-dir {
  display: inline-grid;
  width: 26px;
  height: 26px;
  place-items: center;
  border: 1px solid var(--lnl-line);
  border-radius: 999px;
  background: var(--lnl-surface-inner);
  color: var(--muted-foreground);
  cursor: pointer;
  transition:
    color 150ms var(--lnl-ease-out),
    border-color 150ms var(--lnl-ease-out),
    transform 120ms var(--lnl-ease-out);
}

.lnl-card-sort select:focus-visible {
  outline: 2px solid color-mix(in srgb, var(--lnl-green) 52%, transparent);
  outline-offset: 2px;
}

.lnl-view-mode-btn {
  transition:
    color var(--lnl-motion-fast) ease,
    transform var(--lnl-motion-fast) ease;
}

.lnl-view-mode-btn:active {
  transform: scale(0.92);
}

.lnl-icon-swap-enter-active,
.lnl-icon-swap-leave-active {
  transition:
    opacity 110ms ease,
    transform 150ms cubic-bezier(0.22, 1, 0.36, 1);
}

.lnl-icon-swap-enter-from {
  opacity: 0;
  transform: rotate(-45deg) scale(0.76);
}

.lnl-icon-swap-leave-to {
  opacity: 0;
  transform: rotate(45deg) scale(0.76);
}

.lnl-view-swap-enter-active {
  transition:
    opacity 150ms var(--lnl-ease-out),
    transform 180ms var(--lnl-ease-out);
}

.lnl-view-swap-leave-active {
  transition:
    opacity 120ms var(--lnl-ease-in),
    transform 120ms var(--lnl-ease-in);
}

.lnl-view-swap-enter-from {
  opacity: 0;
  transform: translate3d(0, 6px, 0);
}

.lnl-view-swap-leave-to {
  opacity: 0;
  transform: translate3d(0, -4px, 0);
}

.lnl-node-search-input {
  display: block;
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
  font-size: 14px;
  line-height: 1.4;
}

.lnl-node-search-input:focus,
.lnl-node-search-input:focus-visible {
  border: 0 !important;
  background: transparent !important;
  box-shadow: none !important;
  outline: 0 !important;
}

.lnl-node-search-toggle {
  flex: 0 0 32px;
  border: 1px solid transparent;
  transition:
    color var(--lnl-motion-fast) ease,
    border-color var(--lnl-motion-fast) ease,
    background-color var(--lnl-motion-fast) ease,
    transform var(--lnl-motion-standard) var(--lnl-ease-emphasis);
}

.lnl-node-search-toggle:active {
  transform: scale(0.94);
}

.lnl-node-toolbar.is-searching .lnl-node-search-toggle {
  border-color: color-mix(in srgb, var(--lnl-green) 42%, var(--lnl-line));
  background: color-mix(in srgb, var(--lnl-green) 10%, transparent);
  color: var(--lnl-green);
}

.lnl-node-toolbar.is-searching .lnl-node-search-toggle:active {
  transform: scale(0.94);
}

@media (pointer: coarse) {
  .lnl-node-search-input {
    font-size: 16px;
  }

  .lnl-view-segmented {
    grid-template-columns: repeat(2, 36px);
  }

  .lnl-view-segmented-thumb {
    width: 36px;
    height: 36px;
    transform: translate3d(calc(var(--view-index, 0) * 38px), 0, 0);
  }

  .lnl-view-mode-btn {
    width: 36px;
    height: 36px;
  }

  .lnl-node-search-toggle {
    flex: 0 0 40px;
    width: 40px;
    height: 40px;
  }

  .lnl-filter-pill,
  .lnl-filter-chip,
  .lnl-filter-reset,
  .lnl-card-sort select,
  .lnl-card-sort-dir,
  .lnl-ping-detail-link {
    min-height: 44px;
    height: auto;
    padding-inline: 12px;
  }

  .lnl-card-sort-dir {
    width: 44px;
    padding-inline: 0;
  }
}

.lnl-node-card-item {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.lnl-node-card-item.is-initial-rise {
  animation: lnl-node-rise-up 520ms var(--lnl-rise-delay, 0ms) cubic-bezier(0.22, 1, 0.36, 1) both;
}

@keyframes lnl-node-rise-up {
  from {
    opacity: 0;
    transform: translate3d(0, 20px, 0);
  }
  to {
    opacity: 1;
    transform: translate3d(0, 0, 0);
  }
}

.node-card-switch-enter-active {
  transition:
    opacity 320ms var(--lnl-ease-out),
    transform 460ms var(--lnl-ease-emphasis);
  transition-delay: var(--node-item-delay, 0ms);
}

.node-card-switch-leave-active {
  z-index: 0;
  transition:
    opacity 190ms var(--lnl-ease-in),
    transform 220ms var(--lnl-ease-in);
}

.node-card-switch-move {
  transition: transform 360ms var(--lnl-ease-out);
}

.node-card-switch-enter-from {
  opacity: 0;
  transform: translate3d(0, 18px, 0);
}

.node-card-switch-leave-to {
  opacity: 0;
  transform: translate3d(0, -6px, 0);
}

@media (prefers-reduced-motion: reduce) {
  .lnl-node-card-item.is-initial-rise {
    animation: none;
  }

  .lnl-node-loading-indicator,
  .lnl-node-loading-indicator > svg {
    animation: none;
  }

  .node-card-switch-enter-active,
  .node-card-switch-leave-active,
  .node-card-switch-move {
    transition: none;
    transition-delay: 0ms;
  }

  .node-card-switch-enter-from,
  .node-card-switch-leave-to {
    opacity: 1;
    transform: none;
  }

  .lnl-node-search-drawer,
  .lnl-node-search-drawer-inner,
  .lnl-node-search-input,
  .lnl-node-search-toggle,
  .lnl-view-segmented-thumb,
  .lnl-icon-swap-enter-active,
  .lnl-icon-swap-leave-active,
  .lnl-clear-pop-enter-active,
  .lnl-clear-pop-leave-active,
  .lnl-view-swap-enter-active,
  .lnl-view-swap-leave-active,
  .lnl-view-mode-btn {
    transition: none;
  }
}

.lnl-node-toolbar.is-motion-reduced .lnl-node-search-drawer,
.lnl-node-toolbar.is-motion-reduced .lnl-node-search-drawer-inner,
.lnl-node-toolbar.is-motion-reduced .lnl-node-search-input,
.lnl-node-toolbar.is-motion-reduced .lnl-node-search-toggle,
.lnl-node-toolbar.is-motion-reduced .lnl-view-segmented-thumb,
.lnl-node-toolbar.is-motion-reduced .lnl-view-mode-btn {
  transition: none;
}

.home-view.is-motion-reduced .lnl-node-card-item.is-initial-rise {
  animation: none;
}
</style>
