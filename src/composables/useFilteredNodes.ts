import type { MaybeRefOrGetter } from 'vue'
import { computed, toValue } from 'vue'
import { useAppStore } from '@/stores/app'
import { useNodesStore } from '@/stores/nodes'
import { getCountryCodeFromRegion } from '@/utils/geoHelper'
import { isNodeInGroup } from '@/utils/groupHelper'
import { isNodeMatchSearch } from '@/utils/helper'
import { getRegionByAlias, isRegionMatch } from '@/utils/regionHelper'
import { parseTags } from '@/utils/tagHelper'

export interface CardSortOption {
  value: string
  label: string
}

export const CARD_SORT_OPTIONS: readonly CardSortOption[] = [
  { value: '', label: '默认顺序' },
  { value: 'name', label: '名称' },
  { value: 'status', label: '在线状态' },
  { value: 'cpu', label: 'CPU' },
  { value: 'mem', label: '内存' },
  { value: 'disk', label: '磁盘' },
  { value: 'speed', label: '速率' },
  { value: 'traffic', label: '流量' },
  { value: 'uptime', label: '运行时间' },
]

export function isOverlayBlockingShortcuts(): boolean {
  if (typeof document === 'undefined')
    return false
  return Boolean(
    document.querySelector('[role="dialog"][data-state="open"]')
    || document.querySelector('#lnl-appearance-panel')
    || document.querySelector('[data-finance-popover].is-open')
    || document.querySelector('#ed-finance-popover')
    || document.querySelector('#lnl-shortcut-dialog')
    || document.querySelector('#lnl-node-switcher')
    || document.querySelector('[role="menu"][data-state="open"]')
    || document.querySelector('[role="listbox"]'),
  )
}

export function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement))
    return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

export function matchesRegionFilter(nodeRegion: string | undefined | null, filterValue: string): boolean {
  const target = filterValue.trim().toUpperCase()
  if (!target)
    return true
  const raw = (nodeRegion ?? '').trim()
  if (!raw)
    return false
  const code = getCountryCodeFromRegion(raw)
  if (code && code.toUpperCase() === target)
    return true
  return isRegionMatch(raw, target)
}

export function formatRegionFilterLabel(filterValue: string): string {
  const trimmed = filterValue.trim()
  if (!trimmed)
    return ''
  const upper = trimmed.toUpperCase()
  const entry = getRegionByAlias(upper) ?? getRegionByAlias(trimmed)
  if (entry)
    return entry.code ? `${entry.zh} (${entry.code})` : entry.zh
  return upper
}

export function matchesExactTagFilter(nodeTags: string | undefined | null, filterTag: string): boolean {
  const target = filterTag.trim().toLowerCase()
  if (!target)
    return true
  return parseTags(nodeTags ?? '').some(tag => tag.text.trim().toLowerCase() === target)
}

export function compareNodesByKey(
  a: {
    name: string
    online: boolean
    cpu: number
    ram: number
    mem_total: number
    disk: number
    disk_total: number
    net_in: number
    net_out: number
    net_total_up: number
    net_total_down: number
    uptime: number
  },
  b: {
    name: string
    online: boolean
    cpu: number
    ram: number
    mem_total: number
    disk: number
    disk_total: number
    net_in: number
    net_out: number
    net_total_up: number
    net_total_down: number
    uptime: number
  },
  key: string,
  order: 'asc' | 'desc',
): number {
  const dir = order === 'asc' ? 1 : -1
  let result = 0
  switch (key) {
    case 'name':
      result = (a.name ?? '').localeCompare(b.name ?? '', 'zh-CN', { numeric: true, sensitivity: 'base' })
      break
    case 'status':
      result = (a.online ? 1 : 0) - (b.online ? 1 : 0)
      break
    case 'cpu':
      result = (a.online ? a.cpu : -1) - (b.online ? b.cpu : -1)
      break
    case 'mem': {
      const ratioA = a.online && a.mem_total > 0 ? a.ram / a.mem_total : -1
      const ratioB = b.online && b.mem_total > 0 ? b.ram / b.mem_total : -1
      result = ratioA - ratioB
      break
    }
    case 'disk': {
      const ratioA = a.online && a.disk_total > 0 ? a.disk / a.disk_total : -1
      const ratioB = b.online && b.disk_total > 0 ? b.disk / b.disk_total : -1
      result = ratioA - ratioB
      break
    }
    case 'speed':
    case 'rate':
      result = (a.online ? a.net_in + a.net_out : -1) - (b.online ? b.net_in + b.net_out : -1)
      break
    case 'traffic':
      result = (a.net_total_up + a.net_total_down) - (b.net_total_up + b.net_total_down)
      break
    case 'uptime':
      result = (a.online ? a.uptime : -1) - (b.online ? b.uptime : -1)
      break
    default:
      return 0
  }
  return result * dir
}

export function useFilteredNodes(searchOverride?: MaybeRefOrGetter<string>) {
  const appStore = useAppStore()
  const nodesStore = useNodesStore()

  const visibleNodes = computed(() => {
    const base = nodesStore.nodes
    if (appStore.isLoggedIn && !appStore.nodeShowHidden)
      return base.filter(node => !node.hidden)
    return base
  })

  const groupNodes = computed(() => {
    const selectedGroup = appStore.nodeSelectedGroup
    if (selectedGroup === 'all')
      return [...visibleNodes.value].sort((a, b) => (a.weight ?? 0) - (b.weight ?? 0))
    return visibleNodes.value
      .filter(node => isNodeInGroup(node.group, selectedGroup))
      .sort((a, b) => (a.weight ?? 0) - (b.weight ?? 0))
  })

  const hasActiveSubFilters = computed(() =>
    appStore.nodeStatusFilter !== 'all'
    || Boolean(appStore.nodeRegionFilter.trim())
    || Boolean(appStore.nodeTagFilter.trim())
    || (appStore.isLoggedIn && !appStore.nodeShowHidden),
  )

  const filteredNodes = computed(() => {
    let list = groupNodes.value
    if (appStore.nodeStatusFilter === 'online')
      list = list.filter(node => node.online)
    else if (appStore.nodeStatusFilter === 'offline')
      list = list.filter(node => !node.online)

    if (appStore.nodeRegionFilter.trim())
      list = list.filter(node => matchesRegionFilter(node.region, appStore.nodeRegionFilter))

    if (appStore.nodeTagFilter.trim())
      list = list.filter(node => matchesExactTagFilter(node.tags, appStore.nodeTagFilter))

    const rawSearch = searchOverride !== undefined ? toValue(searchOverride) : appStore.nodeSearchQuery
    const trimmedSearch = rawSearch.trim()
    if (trimmedSearch)
      list = list.filter(node => isNodeMatchSearch(node, trimmedSearch))

    if (appStore.nodeSortKey) {
      const sortKey = appStore.nodeSortKey
      const sortOrder = appStore.nodeSortOrder
      list = [...list].sort((a, b) => compareNodesByKey(a, b, sortKey, sortOrder))
    }

    return list
  })

  const hasAnyActiveFilter = computed(() => {
    const rawSearch = searchOverride !== undefined ? toValue(searchOverride) : appStore.nodeSearchQuery
    return Boolean(rawSearch.trim())
      || appStore.nodeSelectedGroup !== 'all'
      || hasActiveSubFilters.value
  })

  function toggleListSort(key: string) {
    if (appStore.nodeSortKey !== key) {
      appStore.nodeSortKey = key
      appStore.nodeSortOrder = key === 'name' ? 'asc' : 'desc'
      return
    }
    if (key === 'name') {
      if (appStore.nodeSortOrder === 'asc') {
        appStore.nodeSortOrder = 'desc'
      }
      else {
        appStore.nodeSortKey = null
        appStore.nodeSortOrder = 'asc'
      }
    }
    else {
      if (appStore.nodeSortOrder === 'desc') {
        appStore.nodeSortOrder = 'asc'
      }
      else {
        appStore.nodeSortKey = null
        appStore.nodeSortOrder = 'asc'
      }
    }
  }

  function setCardSortKey(key: string) {
    if (!key) {
      appStore.nodeSortKey = null
      appStore.nodeSortOrder = 'asc'
      return
    }
    appStore.nodeSortKey = key
    appStore.nodeSortOrder = key === 'name' ? 'asc' : 'desc'
  }

  function toggleSortOrder() {
    if (!appStore.nodeSortKey)
      return
    appStore.nodeSortOrder = appStore.nodeSortOrder === 'asc' ? 'desc' : 'asc'
  }

  return {
    visibleNodes,
    groupNodes,
    filteredNodes,
    hasActiveSubFilters,
    hasAnyActiveFilter,
    toggleListSort,
    setCardSortKey,
    toggleSortOrder,
  }
}
