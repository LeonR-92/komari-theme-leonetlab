import type { Client, GPUDeviceInfo, NodeStatus, NodeStatusPing } from '@/utils/rpc'
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { parseNodeGroups } from '@/utils/groupHelper'
import { normalizeUuidCollection } from '@/utils/nodeResponse'
import { normalizeNodeGpuSnapshot } from '@/utils/nodeStatus'

/** 流量限制类型 */
export type TrafficLimitType = 'up' | 'down' | 'min' | 'max' | 'sum'

/** 节点完整信息（合并 Client 和 Status） */
export interface NodeData {
  uuid: string
  // Client 信息
  name: string
  cpu_name: string
  virtualization: string
  arch: string
  cpu_cores: number
  os: string
  kernel_version: string
  gpu_name?: string
  ipv4?: string
  ipv6?: string
  region: string
  remark?: string
  public_remark: string
  mem_total: number
  swap_total: number
  disk_total: number
  version?: string
  weight: number
  price: number
  billing_cycle: number
  auto_renewal: boolean
  currency: string
  /** 过期时间；后端 ExpiredAt 未设置时 JSON 为 null */
  expired_at: string | null
  group: string
  tags: string
  hidden: boolean
  traffic_limit: number
  traffic_limit_type: TrafficLimitType
  traffic_cycle_mode?: string
  traffic_reset_day?: number
  traffic_fixed_days?: number
  traffic_cycle_anchor?: string | null
  traffic_timezone?: string
  created_at: string
  updated_at: string
  // Status 信息
  online: boolean
  time: string
  cpu: number
  gpu: number
  gpu_count?: number
  gpu_average_usage?: number
  gpu_detailed_info?: GPUDeviceInfo[]
  ram: number
  swap: number
  load: number
  load5: number
  load15: number
  temp: number
  disk: number
  net_in: number
  net_out: number
  net_total_up: number
  net_total_down: number
  traffic_cycle_start?: string | null
  traffic_cycle_end?: string | null
  traffic_calibrated?: boolean
  process: number
  connections: number
  connections_udp: number
  uptime: number
  ping?: Record<string, NodeStatusPing>
}

/** WebSocket 连接状态 */
export type WsConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting'

/** 状态数据（用于更新） */
interface StatusData {
  online: boolean
  time: string
  cpu: number
  gpu: number
  gpu_count?: number
  gpu_average_usage?: number
  gpu_detailed_info?: GPUDeviceInfo[]
  ram: number
  swap: number
  load: number
  load5: number
  load15: number
  temp: number
  disk: number
  net_in: number
  net_out: number
  net_total_up: number
  net_total_down: number
  traffic_cycle_mode?: string
  traffic_fixed_days?: number
  traffic_cycle_start?: string | null
  traffic_cycle_end?: string | null
  traffic_calibrated?: boolean
  process: number
  connections: number
  connections_udp: number
  uptime: number
  ping?: Record<string, NodeStatusPing>
}

const EARTH_SNAPSHOT_INTERVAL_MS = 60_000

const useNodesStore = defineStore('nodes', () => {
  // ===== 状态 =====
  const nodes = ref<NodeData[]>([])
  const earthNodes = ref<NodeData[]>([])
  const initialized = ref(false)
  const wsConnectionState = ref<WsConnectionState>('disconnected')
  const wsReconnectAttempts = ref<number>(0)
  const activeTransport = ref<'websocket' | 'http' | null>(null)
  let lastEarthSnapshotAt = 0

  // ===== 计算属性 =====
  /** 在线节点数量 */
  const onlineCount = computed(() => nodes.value.filter(n => n.online).length)

  /** 总节点数量 */
  const totalCount = computed(() => nodes.value.length)

  /** 所有分组 */
  let cachedGroups: string[] = []
  const groups = computed(() => {
    const groupSet = new Set<string>()
    nodes.value.forEach((n) => {
      parseNodeGroups(n.group).forEach(group => groupSet.add(group))
    })
    const nextGroups = Array.from(groupSet)
    if (
      nextGroups.length === cachedGroups.length
      && nextGroups.every((group, index) => group === cachedGroups[index])
    ) {
      return cachedGroups
    }
    cachedGroups = nextGroups
    return nextGroups
  })

  /** 按 UUID 索引的节点映射 */
  const nodesByUuid = computed(() => {
    const map = new Map<string, NodeData>()
    nodes.value.forEach((n) => {
      map.set(n.uuid, n)
    })
    return map
  })

  // ===== 方法 =====

  /**
   * 从 Client 对象创建节点数据
   */
  function createNodeFromClient(client: Client): NodeData {
    return {
      uuid: client.uuid,
      name: client.name,
      cpu_name: client.cpu_name,
      virtualization: client.virtualization,
      arch: client.arch,
      cpu_cores: client.cpu_cores,
      os: client.os,
      kernel_version: client.kernel_version,
      gpu_name: client.gpu_name,
      ipv4: client.ipv4,
      ipv6: client.ipv6,
      region: client.region,
      remark: client.remark,
      public_remark: client.public_remark,
      mem_total: client.mem_total,
      swap_total: client.swap_total,
      disk_total: client.disk_total,
      version: client.version,
      weight: client.weight,
      price: client.price,
      billing_cycle: client.billing_cycle,
      auto_renewal: client.auto_renewal,
      currency: client.currency,
      expired_at: client.expired_at,
      group: client.group,
      tags: client.tags,
      hidden: client.hidden,
      traffic_limit: client.traffic_limit,
      traffic_limit_type: client.traffic_limit_type as TrafficLimitType,
      traffic_cycle_mode: client.traffic_cycle_mode || client.traffic_mode,
      traffic_reset_day: client.traffic_reset_day,
      traffic_fixed_days: client.traffic_fixed_days,
      traffic_cycle_anchor: client.traffic_cycle_anchor ?? client.traffic_start,
      traffic_timezone: client.traffic_timezone,
      created_at: client.created_at,
      updated_at: client.updated_at,
      // Status 默认值
      online: false,
      time: '',
      cpu: 0,
      gpu: 0,
      gpu_count: undefined,
      gpu_average_usage: undefined,
      gpu_detailed_info: undefined,
      ram: 0,
      swap: 0,
      load: 0,
      load5: 0,
      load15: 0,
      temp: 0,
      disk: 0,
      net_in: 0,
      net_out: 0,
      net_total_up: 0,
      net_total_down: 0,
      traffic_cycle_start: undefined,
      traffic_cycle_end: undefined,
      traffic_calibrated: undefined,
      process: 0,
      connections: 0,
      connections_udp: 0,
      uptime: 0,
      ping: undefined,
    }
  }

  /**
   * 更新节点的状态数据
   */
  function updateNodeStatus(node: NodeData, status: StatusData): NodeData {
    return {
      ...node,
      online: status.online,
      time: status.time,
      cpu: status.cpu,
      gpu: status.gpu,
      gpu_count: status.gpu_count,
      gpu_average_usage: status.gpu_average_usage,
      gpu_detailed_info: status.gpu_detailed_info,
      ram: status.ram,
      swap: status.swap,
      load: status.load,
      load5: status.load5,
      load15: status.load15,
      temp: status.temp,
      disk: status.disk,
      net_in: status.net_in,
      net_out: status.net_out,
      net_total_up: status.net_total_up,
      net_total_down: status.net_total_down,
      traffic_cycle_mode: status.traffic_cycle_mode || node.traffic_cycle_mode,
      traffic_fixed_days: status.traffic_fixed_days ?? node.traffic_fixed_days,
      traffic_cycle_start: status.traffic_cycle_start,
      traffic_cycle_end: status.traffic_cycle_end,
      traffic_calibrated: status.traffic_calibrated,
      process: status.process,
      connections: status.connections,
      connections_udp: status.connections_udp,
      uptime: status.uptime,
      ping: status.ping,
    }
  }

  /**
   * 从 NodeStatus 提取状态数据
   */
  function extractStatusData(status: NodeStatus): StatusData {
    const gpuSnapshot = normalizeNodeGpuSnapshot(status)
    return {
      online: status.online,
      time: status.time,
      cpu: status.cpu,
      ...gpuSnapshot,
      ram: status.ram,
      swap: status.swap,
      load: status.load,
      load5: status.load5,
      load15: status.load15,
      temp: status.temp,
      disk: status.disk,
      net_in: status.net_in,
      net_out: status.net_out,
      net_total_up: status.net_total_up,
      net_total_down: status.net_total_down,
      traffic_cycle_mode: status.traffic_cycle_mode || status.traffic_mode,
      traffic_fixed_days: status.traffic_fixed_days,
      traffic_cycle_start: status.traffic_cycle_start,
      traffic_cycle_end: status.traffic_cycle_end,
      traffic_calibrated: status.traffic_calibrated,
      process: status.process,
      connections: status.connections,
      connections_udp: status.connections_udp,
      uptime: status.uptime,
      ping: status.ping,
    }
  }

  /**
   * Earth 视图共享采样快照，避免 globe / maps 各自维护定时器。
   */
  function refreshEarthNodes(force = false): void {
    const now = Date.now()
    if (!force && now - lastEarthSnapshotAt < EARTH_SNAPSHOT_INTERVAL_MS)
      return

    earthNodes.value = [...nodes.value]
    lastEarthSnapshotAt = now
  }

  /**
   * 初始化节点数据（首次加载）
   */
  function initNodes(clients: Record<string, Client> | Client[], statuses: Record<string, NodeStatus>): void {
    const normalizedClients = normalizeUuidCollection(clients)
    const uuids = Object.keys(normalizedClients)
    const indexByUuid = new Map(nodes.value.map((node, index) => [node.uuid, index]))

    // 更新现有节点或添加新节点
    uuids.forEach((uuid) => {
      const client = normalizedClients[uuid]
      if (!client)
        return

      const status = statuses[uuid]
      const index = indexByUuid.get(uuid)

      if (index !== undefined) {
        // 更新现有节点
        const baseNode = createNodeFromClient(client)
        nodes.value[index] = status
          ? updateNodeStatus(baseNode, extractStatusData(status))
          : baseNode
      }
      else {
        // 添加新节点
        const newNode = createNodeFromClient(client)
        nodes.value.push(status
          ? updateNodeStatus(newNode, extractStatusData(status))
          : newNode,
        )
        indexByUuid.set(uuid, nodes.value.length - 1)
      }
    })

    // 移除不存在的节点
    const newUuids = new Set(uuids)
    for (let i = nodes.value.length - 1; i >= 0; i--) {
      const node = nodes.value[i]
      if (node && !newUuids.has(node.uuid)) {
        nodes.value.splice(i, 1)
      }
    }

    // 按 weight 升序排序（weight 越小越靠前，与官方前端一致）
    sortNodesByWeight()
    refreshEarthNodes(true)
    initialized.value = true
  }

  /**
   * 按 weight 升序排序节点（weight 越小越靠前）
   */
  function sortNodesByWeight(): void {
    nodes.value.sort((a, b) => {
      const weightDiff = (a.weight ?? 0) - (b.weight ?? 0)
      if (weightDiff !== 0)
        return weightDiff
      return (a.name ?? '').localeCompare(b.name ?? '', 'zh-CN', { numeric: true, sensitivity: 'base' })
    })
  }

  /**
   * 更新节点状态（实时更新）
   */
  function updateNodeStatuses(statuses: Record<string, NodeStatus> | null | undefined): void {
    if (!statuses || typeof statuses !== 'object')
      return
    let hasChanges = false
    const nextNodes = [...nodes.value]
    const indexByUuid = new Map(nextNodes.map((node, index) => [node.uuid, index]))
    const reportedUuids = new Set<string>()

    Object.entries(statuses).forEach(([uuid, status]) => {
      reportedUuids.add(uuid)
      const index = indexByUuid.get(uuid)
      if (index === undefined)
        return

      const node = nextNodes[index]
      if (!node || !status || typeof status !== 'object')
        return

      nextNodes[index] = updateNodeStatus(node, extractStatusData(status))
      hasChanges = true
    })

    // 后端重启后内存状态表可能暂缺未重连节点；将此前在线但本次全量快照缺失的节点回落为离线。
    for (let index = 0; index < nextNodes.length; index++) {
      const node = nextNodes[index]
      if (node && node.online && !reportedUuids.has(node.uuid)) {
        nextNodes[index] = {
          ...node,
          online: false,
          cpu: 0,
          net_in: 0,
          net_out: 0,
          load: 0,
          load5: 0,
          load15: 0,
          ping: undefined,
        }
        hasChanges = true
      }
    }

    if (hasChanges) {
      nodes.value = nextNodes
      refreshEarthNodes()
    }
  }

  /**
   * 更新节点基本信息
   */
  function updateNodeClients(clients: Record<string, Client> | Client[] | null | undefined): void {
    const normalizedClients = normalizeUuidCollection(clients)
    const newUuids = new Set(Object.keys(normalizedClients))
    const indexByUuid = new Map(nodes.value.map((node, index) => [node.uuid, index]))

    // 更新现有节点信息或添加新节点
    Object.entries(normalizedClients).forEach(([uuid, client]) => {
      const index = indexByUuid.get(uuid)

      if (index !== undefined) {
        // 更新现有节点，保留状态信息
        const currentNode = nodes.value[index]
        if (!currentNode)
          return

        const baseNode = createNodeFromClient(client)
        const nextTrafficCycleMode = ('traffic_cycle_mode' in client || 'traffic_mode' in client)
          ? (client.traffic_cycle_mode || client.traffic_mode)
          : (!client.traffic_reset_day && !client.traffic_fixed_days && !currentNode.traffic_cycle_start ? '' : currentNode.traffic_cycle_mode)
        nodes.value[index] = updateNodeStatus(baseNode, {
          online: currentNode.online,
          time: currentNode.time,
          cpu: currentNode.cpu,
          gpu: currentNode.gpu,
          gpu_count: currentNode.gpu_count,
          gpu_average_usage: currentNode.gpu_average_usage,
          gpu_detailed_info: currentNode.gpu_detailed_info,
          ram: currentNode.ram,
          swap: currentNode.swap,
          load: currentNode.load,
          load5: currentNode.load5,
          load15: currentNode.load15,
          temp: currentNode.temp,
          disk: currentNode.disk,
          net_in: currentNode.net_in,
          net_out: currentNode.net_out,
          net_total_up: currentNode.net_total_up,
          net_total_down: currentNode.net_total_down,
          traffic_cycle_mode: nextTrafficCycleMode,
          traffic_fixed_days: client.traffic_fixed_days ?? currentNode.traffic_fixed_days,
          traffic_cycle_start: currentNode.traffic_cycle_start,
          traffic_cycle_end: currentNode.traffic_cycle_end,
          traffic_calibrated: currentNode.traffic_calibrated,
          process: currentNode.process,
          connections: currentNode.connections,
          connections_udp: currentNode.connections_udp,
          uptime: currentNode.uptime,
          ping: currentNode.ping,
        })
      }
      else {
        // 添加新节点（不带状态）
        nodes.value.push(createNodeFromClient(client))
        indexByUuid.set(uuid, nodes.value.length - 1)
      }
    })

    // 移除不存在的节点
    for (let i = nodes.value.length - 1; i >= 0; i--) {
      const node = nodes.value[i]
      if (node && !newUuids.has(node.uuid)) {
        nodes.value.splice(i, 1)
      }
    }

    // 按 weight 升序排序（weight 越小越靠前，与官方前端一致）
    sortNodesByWeight()
    refreshEarthNodes(true)
    // 初始节点请求失败后，运行期元数据轮询会通过本方法完成恢复。
    // 此时必须同步解除详情页骨架和页脚门控，不能只更新节点数组。
    initialized.value = true
  }

  /**
   * 更新 WebSocket 连接状态
   */
  function updateWsState(state: WsConnectionState, attempts?: number): void {
    wsConnectionState.value = state
    if (attempts !== undefined) {
      wsReconnectAttempts.value = attempts
    }
  }

  function setActiveTransport(mode: 'websocket' | 'http' | null): void {
    activeTransport.value = mode
  }

  /**
   * 清空所有节点数据
   */
  function clearNodes(): void {
    nodes.value = []
    initialized.value = false
    refreshEarthNodes(true)
  }

  return {
    // 状态
    nodes,
    earthNodes,
    initialized,
    wsConnectionState,
    wsReconnectAttempts,
    activeTransport,
    // 计算属性
    onlineCount,
    totalCount,
    groups,
    nodesByUuid,
    // 方法
    initNodes,
    updateNodeStatuses,
    updateNodeClients,
    sortNodesByWeight,
    updateWsState,
    setActiveTransport,
    clearNodes,
  }
})

export { useNodesStore }
