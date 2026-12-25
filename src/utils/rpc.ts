import type { UuidCollection } from '@/utils/nodeResponse'
import { publicGpuHistoryParams } from '@/utils/gpuHistory'
import { normalizeUuidCollection } from '@/utils/nodeResponse'
import { normalizeTimedRecordCollection } from '@/utils/recordResponse'

/**
 * Komari RPC2 Client SDK
 * @see https://www.komari.wiki/dev/rpc.html
 */

// ==================== 类型定义 ====================

/** JSON-RPC 2.0 请求结构 */
interface JsonRpcRequest {
  jsonrpc: '2.0'
  method: string
  params?: Record<string, unknown> | unknown[]
  id: number | string
}

/** JSON-RPC 2.0 成功响应 */
interface JsonRpcSuccessResponse<T = unknown> {
  jsonrpc: '2.0'
  result: T
  id: number | string
}

/** JSON-RPC 2.0 错误响应 */
interface JsonRpcErrorResponse {
  jsonrpc: '2.0'
  error: {
    code: number
    message: string
    data?: unknown
  }
  id: number | string | null
}

/** JSON-RPC 2.0 响应 */
type JsonRpcResponse<T = unknown> = JsonRpcSuccessResponse<T> | JsonRpcErrorResponse

const HTTP_PROTOCOL_PREFIX = 'http://'
const HTTPS_PROTOCOL_PREFIX = 'https://'
const WS_PROTOCOL_PREFIX = 'ws://'
const WSS_PROTOCOL_PREFIX = 'wss://'
const DEFAULT_RPC_API_BASE = '/api'
const DEFAULT_RPC_ENDPOINT = `${DEFAULT_RPC_API_BASE}/rpc2`
function normalizeHttpBaseUrl(baseUrl: string): string {
  const trimmedBaseUrl = baseUrl.trim()

  if (!trimmedBaseUrl) {
    return DEFAULT_RPC_ENDPOINT
  }

  if (trimmedBaseUrl.startsWith(WS_PROTOCOL_PREFIX)) {
    return `${HTTP_PROTOCOL_PREFIX}${trimmedBaseUrl.slice(WS_PROTOCOL_PREFIX.length)}`
  }

  if (trimmedBaseUrl.startsWith(WSS_PROTOCOL_PREFIX)) {
    return `${HTTPS_PROTOCOL_PREFIX}${trimmedBaseUrl.slice(WSS_PROTOCOL_PREFIX.length)}`
  }

  return trimmedBaseUrl
}

function getBrowserOrigin(): string {
  if (typeof window !== 'undefined') {
    return window.location.origin
  }

  return 'http://localhost'
}

/**
 * Safari/iOS 对 WebSocket URL 更严格，必须显式使用 ws:// 或 wss://。
 */
function buildWebSocketUrl(baseUrl: string): string {
  const resolvedUrl = new URL(normalizeHttpBaseUrl(baseUrl), getBrowserOrigin())

  if (resolvedUrl.protocol === 'http:') {
    resolvedUrl.protocol = 'ws:'
  }
  else if (resolvedUrl.protocol === 'https:') {
    resolvedUrl.protocol = 'wss:'
  }
  else if (resolvedUrl.protocol !== 'ws:' && resolvedUrl.protocol !== 'wss:') {
    throw new RpcError(-32000, `Unsupported WebSocket protocol: ${resolvedUrl.protocol}`)
  }

  return resolvedUrl.toString()
}

/** RPC 方法元数据 */
export interface MethodMeta {
  name: string
  summary: string
  description: string
  params: ParamMeta[]
  returns: string
}

/** 参数元数据 */
export interface ParamMeta {
  name: string
  type: string
  description: string
}

/** 节点客户端信息 */
export interface Client {
  uuid: string
  token?: string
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
  traffic_limit_type: string
  /** Komari 1.6.2+ / 1.7.0+ traffic ledger cycle fields (optional additive fields). */
  traffic_cycle_mode?: string
  traffic_mode?: string
  traffic_reset_day?: number
  traffic_fixed_days?: number
  traffic_cycle_anchor?: string | null
  traffic_start?: string | null
  traffic_timezone?: string
  created_at: string
  updated_at: string
}

/** 公开站点信息 */
export interface PublicInfo {
  cors_origin_check_enabled: boolean
  custom_body: string
  custom_head: string
  description: string
  disable_password_login: boolean
  oauth_enable: boolean
  oauth_provider: string
  ping_record_preserve_time: number
  private_site: boolean
  record_enabled: boolean
  record_preserve_time: number
  sitename: string
  theme: string
  theme_settings: Record<string, unknown>
  /** 新版统一指标保留天数（天），作旧版 record_preserve_time/ping_record_preserve_time 缺失时的前瞻兜底 */
  metric_retention_days?: number
  /** Komari 1.6.2+ global default traffic ledger timezone. */
  traffic_default_timezone?: string
}

export interface GpuHistoryRecord {
  client?: string
  time: string
  device_index: number
  device_name: string
  mem_total: number
  mem_used: number
  utilization: number
  temperature: number
}

export interface GpuDeviceHistory {
  device_index: number
  device_name: string
  records: GpuHistoryRecord[]
}

export interface LoadRecordsResult {
  records: StatusRecord[]
  count: number
  from?: string
  to?: string
}

/** 版本信息 */
export interface VersionInfo {
  version: string
  hash: string
}

/**
 * 单个 Ping 任务的最新探测汇总
 * 注意：该字段在 getNodesLatestStatus 响应中实际存在，但官方文档与旧类型定义遗漏，键为 task_id 字符串
 */
export interface NodeStatusPing {
  name: string
  /** 最新一次非丢包样本的延迟（毫秒）；官方实现会跳过丢包样本，-1 表示窗口内无有效样本 */
  latest: number
  avg: number
  tail: number
  /** 丢包率（%） */
  loss: number
  min: number
  max: number
}

/** Komari 1.5 agent-reported GPU device snapshot. */
export interface GPUDeviceInfo {
  name: string
  memory_total: number
  memory_used: number
  utilization: number
  temperature: number
}

/** 节点状态 */
export interface NodeStatus {
  client: string
  time: string
  cpu: number
  gpu: number
  /** Komari 1.5+ optional detailed GPU snapshot fields. */
  gpu_count?: number
  gpu_average_usage?: number
  gpu_detailed_info?: GPUDeviceInfo[]
  ram: number
  ram_total: number
  swap: number
  swap_total: number
  load: number
  load5: number
  load15: number
  temp: number
  disk: number
  disk_total: number
  net_in: number
  net_out: number
  net_total_up: number
  net_total_down: number
  /** Komari 1.6.2+ / 1.7.0+ runtime Traffic Ledger snapshot window (optional additive fields). */
  traffic_cycle_mode?: string
  traffic_mode?: string
  traffic_fixed_days?: number
  traffic_cycle_start?: string | null
  traffic_cycle_end?: string | null
  traffic_calibrated?: boolean
  process: number
  connections: number
  connections_udp: number
  online: boolean
  uptime: number
  /** 各 Ping 任务最新探测汇总，键为 task_id 字符串 */
  ping?: Record<string, NodeStatusPing>
}

/** 状态记录 */
export interface StatusRecord {
  client: string
  time: string
  cpu: number
  gpu: number
  ram: number
  ram_total: number
  swap: number
  swap_total: number
  load: number
  /** 官方 flatRecord 不含 load5/load15，故为可选 */
  load5?: number
  /** 官方 flatRecord 不含 load5/load15，故为可选 */
  load15?: number
  temp: number
  disk: number
  disk_total: number
  net_in: number
  net_out: number
  net_total_up: number
  net_total_down: number
  /** Komari 1.6.2+ / 1.7.0+ runtime Traffic Ledger snapshot window (optional additive fields). */
  traffic_cycle_mode?: string
  traffic_mode?: string
  traffic_fixed_days?: number
  traffic_cycle_start?: string | null
  traffic_cycle_end?: string | null
  traffic_calibrated?: boolean
  process: number
  connections: number
  connections_udp: number
}

/** Ping 记录 */
export interface PingRecord {
  client: string
  task_id: number
  time: string
  value: number
}

/** Public metric metadata introduced by Komari's metric repository. */
export interface MetricDefinition {
  name: string
  description: string
  type: string
  unit: string
  retention_days: number
  metadata?: Record<string, string>
  created_at?: string
  updated_at?: string
}

export interface MetricPoint {
  time: string
  value: number | null
  count?: number
  tags?: Record<string, string>
  labels?: Record<string, string>
}

export interface MetricSeries {
  metric_key: string
  entity_id: string
  type?: string
  unit?: string
  retention_days?: number
  tags?: Record<string, string>
  downsampled?: boolean
  downsample_algorithm?: string
  fill_empty?: boolean
  max_points?: number
  interval_seconds?: number
  count: number
  points: MetricPoint[]
}

export interface MetricQueryParams {
  metric_key?: string
  metric_keys?: string[]
  metrics?: string[]
  entity_id?: string
  entity_ids?: string[]
  start?: string | number
  end?: string | number
  hours?: number
  tags?: Record<string, string>
  fill_empty?: boolean
  max_points?: number
  aggregation?: string
  aggregation_by_metric?: Record<string, string>
}

export interface MetricQueryResponse {
  start: string
  end: string
  server_downsample_default?: boolean
  default_points?: number
  series: MetricSeries[]
  count: number
}

/** RPC 错误 */
export class RpcError extends Error {
  code: number
  data?: unknown

  constructor(code: number, message: string, data?: unknown) {
    super(message)
    this.name = 'RpcError'
    this.code = code
    this.data = data
  }
}

/** RpcClient 配置选项 */
interface RpcClientOptions {
  baseUrl?: string
  timeout?: number
  /** 是否使用 WebSocket，默认 false */
  useWebSocket?: boolean
}

export interface RpcWebSocketCloseInfo {
  event: CloseEvent
  manuallyClosed: boolean
  url: string
}

export interface RpcWebSocketErrorInfo {
  event: Event
  url: string
}

/** JSON-RPC 2.0 客户端 */
export class RpcClient {
  private baseUrl: string
  private timeout: number
  private useWebSocket: boolean
  private ws: WebSocket | null = null
  private pendingRequests: Map<number | string, {
    resolve: (value: unknown) => void
    reject: (reason: unknown) => void
    timer: ReturnType<typeof setTimeout>
  }> = new Map()

  private requestId = 0
  /** WebSocket 连接 Promise（用于等待正在进行的连接） */
  private wsConnectPromise: Promise<void> | null = null
  private abortPendingConnect: (() => void) | null = null
  private manualClosedSockets = new WeakSet<WebSocket>()
  private wsCloseListeners: Set<(info: RpcWebSocketCloseInfo) => void> = new Set()
  private wsErrorListeners: Set<(info: RpcWebSocketErrorInfo) => void> = new Set()

  constructor(options: RpcClientOptions = {}) {
    const apiBase = import.meta.env.VITE_API_BASE || DEFAULT_RPC_API_BASE
    this.baseUrl = normalizeHttpBaseUrl(options.baseUrl || `${apiBase}/rpc2`)
    this.timeout = options.timeout || 30000
    this.useWebSocket = options.useWebSocket || false
  }

  private rejectPendingRequests(error: RpcError): void {
    this.pendingRequests.forEach((pending, id) => {
      clearTimeout(pending.timer)
      pending.reject(error)
      this.pendingRequests.delete(id)
    })
  }

  private notifyWebSocketClose(info: RpcWebSocketCloseInfo): void {
    this.wsCloseListeners.forEach(listener => listener(info))
  }

  private notifyWebSocketError(info: RpcWebSocketErrorInfo): void {
    this.wsErrorListeners.forEach(listener => listener(info))
  }

  /**
   * 调用 RPC 方法（HTTP POST）
   */
  private async callHttp<T>(method: string, params?: Record<string, unknown> | unknown[], timeoutMs = this.timeout): Promise<T> {
    const id = ++this.requestId
    const request: JsonRpcRequest = {
      jsonrpc: '2.0',
      method,
      params,
      id,
    }

    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs)

    try {
      const response = await fetch(this.baseUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(request),
        signal: controller.signal,
      })

      if (!response.ok) {
        throw new RpcError(response.status, `HTTP error: ${response.status}`)
      }

      const data: JsonRpcResponse<T> = await response.json()
      return this.handleResponse(data)
    }
    catch (error) {
      if (error instanceof RpcError)
        throw error
      if (error instanceof Error && error.name === 'AbortError')
        throw new RpcError(-32001, `Request timeout after ${timeoutMs}ms`)
      throw new RpcError(-32000, `Network error: ${error instanceof Error ? error.message : String(error)}`)
    }
    finally {
      // Headers can arrive before a stalled JSON body. Keep the deadline active
      // through parsing so every request still reaches success or timeout.
      clearTimeout(timeoutId)
    }
  }

  /**
   * 确保 WebSocket 连接已建立并就绪
   * 如果已有连接正在建立中，等待其完成
   */
  private async ensureWebSocketReady(connectTimeoutMs = this.timeout): Promise<void> {
    // 已连接，直接返回
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      return
    }

    // 有正在进行的连接，等待它
    if (this.wsConnectPromise) {
      return this.wsConnectPromise
    }

    // 创建新连接
    const connectPromise = this.initWebSocket(connectTimeoutMs)
    this.wsConnectPromise = connectPromise
    try {
      await connectPromise
    }
    finally {
      if (this.wsConnectPromise === connectPromise) {
        this.wsConnectPromise = null
      }
    }
  }

  /**
   * 初始化 WebSocket 连接
   */
  private initWebSocket(connectTimeoutMs = this.timeout): Promise<void> {
    return new Promise((resolve, reject) => {
      const wsUrl = buildWebSocketUrl(this.baseUrl)
      let isSettled = false
      let connectTimeoutId: ReturnType<typeof setTimeout> | null = null

      let abortConnect: (() => void) | null = null

      const settle = (callback: () => void) => {
        if (isSettled) {
          return
        }

        isSettled = true
        if (connectTimeoutId) {
          clearTimeout(connectTimeoutId)
          connectTimeoutId = null
        }
        if (abortConnect && this.abortPendingConnect === abortConnect) {
          this.abortPendingConnect = null
        }
        callback()
      }

      abortConnect = () => {
        settle(() => {
          reject(new RpcError(-32000, 'WebSocket closed by client'))
        })
      }

      // 关闭现有连接（如果有），并拒绝其挂起请求
      if (this.ws) {
        const previousSocket = this.ws
        this.ws = null
        this.manualClosedSockets.add(previousSocket)
        previousSocket.onopen = null
        previousSocket.onerror = null
        previousSocket.onmessage = null
        previousSocket.onclose = null
        this.rejectPendingRequests(new RpcError(-32000, 'WebSocket replaced'))
        if (previousSocket.readyState !== WebSocket.CLOSED) {
          previousSocket.close()
        }
      }

      let socket: WebSocket

      try {
        socket = new WebSocket(wsUrl)
      }
      catch (error) {
        reject(new RpcError(-32000, `WebSocket connection failed: ${error instanceof Error ? error.message : String(error)}`))
        return
      }

      this.ws = socket
      this.abortPendingConnect = abortConnect

      connectTimeoutId = setTimeout(() => {
        if (this.ws === socket && socket.readyState !== WebSocket.OPEN) {
          this.manualClosedSockets.add(socket)
          socket.close()
        }

        settle(() => {
          reject(new RpcError(-32001, `WebSocket connection timeout after ${connectTimeoutMs}ms`))
        })
      }, connectTimeoutMs)

      socket.onopen = () => {
        if (this.ws !== socket) {
          this.manualClosedSockets.add(socket)
          socket.close()
          return
        }

        settle(() => resolve())
      }

      socket.onerror = (event) => {
        this.notifyWebSocketError({ event, url: wsUrl })

        settle(() => {
          reject(new RpcError(-32000, 'WebSocket connection error'))
        })
      }

      socket.onmessage = (event) => {
        try {
          const data: JsonRpcResponse = JSON.parse(event.data)
          if (!data || typeof data !== 'object' || data.id === null)
            return
          const pending = this.pendingRequests.get(data.id)
          if (pending) {
            clearTimeout(pending.timer)
            this.pendingRequests.delete(data.id)
            try {
              pending.resolve(this.handleResponse(data))
            }
            catch (error) {
              pending.reject(error)
            }
          }
        }
        catch {
          // Ignore parse errors
        }
      }

      socket.onclose = (event) => {
        const isCurrentSocket = this.ws === socket
        const closeReason = event.reason || `WebSocket closed (code ${event.code})`
        const closeInfo: RpcWebSocketCloseInfo = {
          event,
          manuallyClosed: this.manualClosedSockets.has(socket),
          url: wsUrl,
        }

        if (isCurrentSocket) {
          this.ws = null
          this.rejectPendingRequests(new RpcError(-32000, closeReason))
          this.notifyWebSocketClose(closeInfo)
        }

        if (!isSettled) {
          settle(() => {
            reject(new RpcError(-32000, closeReason))
          })
        }
      }
    })
  }

  /**
   * 调用 RPC 方法（WebSocket）
   */
  private async callWebSocket<T>(method: string, params?: Record<string, unknown> | unknown[], timeoutMs = this.timeout): Promise<T> {
    await this.ensureWebSocketReady(timeoutMs)

    return new Promise((resolve, reject) => {
      const id = ++this.requestId
      const request: JsonRpcRequest = {
        jsonrpc: '2.0',
        method,
        params,
        id,
      }
      const activeSocket = this.ws

      const timer = setTimeout(() => {
        this.pendingRequests.delete(id)
        reject(new RpcError(-32001, `Request timeout after ${timeoutMs}ms`))
        // 半开/僵尸连接超时后立即剥离并同步通知关闭，避免 InitManager 卡死在 WS 状态
        if (activeSocket && this.ws === activeSocket) {
          this.ws = null
          this.manualClosedSockets.add(activeSocket)
          activeSocket.onopen = null
          activeSocket.onerror = null
          activeSocket.onmessage = null
          activeSocket.onclose = null
          this.rejectPendingRequests(new RpcError(-32001, 'WebSocket request timeout'))
          const url = activeSocket.url
          try {
            activeSocket.close()
          }
          catch {}
          const closeEvent = typeof CloseEvent === 'function'
            ? new CloseEvent('close', { code: 4000, reason: 'Request timeout', wasClean: false })
            : ({ code: 4000, reason: 'Request timeout', wasClean: false } as CloseEvent)
          this.notifyWebSocketClose({
            event: closeEvent,
            manuallyClosed: false,
            url,
          })
        }
      }, timeoutMs)

      this.pendingRequests.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        timer,
      })

      // 此时 WebSocket 应该已经打开
      if (activeSocket && activeSocket.readyState === WebSocket.OPEN) {
        try {
          activeSocket.send(JSON.stringify(request))
        }
        catch (error) {
          this.pendingRequests.delete(id)
          clearTimeout(timer)
          reject(new RpcError(-32000, `WebSocket send failed: ${error instanceof Error ? error.message : String(error)}`))
        }
      }
      else {
        // 异常情况：连接断开了，拒绝请求
        this.pendingRequests.delete(id)
        clearTimeout(timer)
        reject(new RpcError(-32000, 'WebSocket not connected'))
      }
    })
  }

  /**
   * 处理响应
   */
  private handleResponse<T>(response: JsonRpcResponse<T>): T {
    if (!response || typeof response !== 'object') {
      throw new RpcError(-32603, 'Invalid JSON-RPC response')
    }
    if ('error' in response && response.error) {
      throw new RpcError(response.error.code, response.error.message, response.error.data)
    }
    return (response as { result: T }).result
  }

  /**
   * 调用 RPC 方法
   */
  async call<T>(method: string, params?: Record<string, unknown> | unknown[], timeoutMs = this.timeout): Promise<T> {
    if (this.useWebSocket) {
      return this.callWebSocket<T>(method, params, timeoutMs)
    }
    return this.callHttp<T>(method, params, timeoutMs)
  }

  /**
   * 切换传输方式
   */
  setTransport(useWebSocket: boolean): void {
    if (this.useWebSocket !== useWebSocket) {
      this.useWebSocket = useWebSocket
      if (!useWebSocket) {
        this.close()
      }
    }
  }

  /**
   * 确保 WebSocket 连接已建立
   */
  async ensureWebSocketConnected(timeoutMs = this.timeout): Promise<void> {
    await this.ensureWebSocketReady(timeoutMs)
  }

  /**
   * 确保 WebSocket 连接已建立并通过 ping 验证
   */
  async ensureWebSocketConnectedWithPing(timeoutMs = 10000): Promise<void> {
    try {
      await this.ensureWebSocketReady(timeoutMs)
      await this.callWebSocket<string>('rpc.ping', undefined, timeoutMs)
    }
    catch (error) {
      this.close()
      throw error
    }
  }

  /**
   * 关闭连接
   */
  close(): void {
    const abortConnect = this.abortPendingConnect
    this.abortPendingConnect = null
    this.wsConnectPromise = null
    if (this.ws) {
      const socket = this.ws
      this.ws = null
      this.manualClosedSockets.add(socket)
      socket.onopen = null
      socket.onerror = null
      socket.onmessage = null
      socket.onclose = null
      this.rejectPendingRequests(new RpcError(-32000, 'WebSocket closed by client'))
      if (socket.readyState !== WebSocket.CLOSED) {
        socket.close()
      }
    }
    abortConnect?.()
  }

  /**
   * 获取 WebSocket 连接状态
   */
  getWsReadyState(): number {
    return this.ws?.readyState ?? WebSocket.CLOSED
  }

  /**
   * 获取 WebSocket 实例（用于状态监控）
   */
  getWebSocket(): WebSocket | null {
    return this.ws
  }

  onWebSocketClose(listener: (info: RpcWebSocketCloseInfo) => void): () => void {
    this.wsCloseListeners.add(listener)
    return () => {
      this.wsCloseListeners.delete(listener)
    }
  }

  onWebSocketError(listener: (info: RpcWebSocketErrorInfo) => void): () => void {
    this.wsErrorListeners.add(listener)
    return () => {
      this.wsErrorListeners.delete(listener)
    }
  }
}

// ==================== KomariRpc 类 ====================

/**
 * Komari RPC 高级封装
 * 提供常用的 Komari API 方法
 */
export class KomariRpc {
  private client: RpcClient

  constructor(options: RpcClientOptions = {}) {
    this.client = new RpcClient(options)
  }

  /**
   * 获取底层 RpcClient 实例
   */
  getClient(): RpcClient {
    return this.client
  }

  // ==================== 内置方法 ====================

  /**
   * 获取所有可用方法
   */
  async getMethods(includeInternal = false): Promise<string[]> {
    return this.client.call<string[]>('rpc.methods', { internal: includeInternal })
  }

  /**
   * 获取帮助信息
   */
  async getHelp(method?: string): Promise<MethodMeta | MethodMeta[]> {
    return this.client.call<MethodMeta | MethodMeta[]>('rpc.help', method ? { method } : undefined)
  }

  /**
   * Ping 测试
   */
  async ping(timeoutMs?: number): Promise<string> {
    return this.client.call<string>('rpc.ping', undefined, timeoutMs)
  }

  /**
   * 获取版本信息
   */
  async getVersion(): Promise<string> {
    return this.client.call<string>('rpc.version')
  }

  // ==================== 通用方法 ====================

  /**
   * 获取所有节点信息
   */
  async getNodes(): Promise<Record<string, Client>> {
    const result = await this.client.call<UuidCollection<Client>>('common:getNodes')
    return normalizeUuidCollection(result)
  }

  /**
   * 获取所有节点最新状态
   */
  async getNodesLatestStatus(): Promise<Record<string, NodeStatus>> {
    return this.client.call<Record<string, NodeStatus>>('common:getNodesLatestStatus')
  }

  /**
   * 获取节点最近状态记录
   * 注意：官方实现只解析 uuid 参数，不存在 limit 参数
   */
  async getNodeRecentStatus(uuid: string): Promise<{ count: number, records: StatusRecord[] }> {
    return this.client.call<{ count: number, records: StatusRecord[] }>('common:getNodeRecentStatus', { uuid })
  }

  /**
   * 获取公开的站点信息
   */
  async getPublicInfo(): Promise<PublicInfo> {
    return this.client.call<PublicInfo>('common:getPublicInfo')
  }

  /**
   * 获取后端版本
   */
  async getBackendVersion(): Promise<VersionInfo> {
    return this.client.call<VersionInfo>('common:getVersion')
  }

  /** List public metric definitions. Older Komari versions may return -32601. */
  async listMetricDefinitions(): Promise<MetricDefinition[]> {
    return this.client.call<MetricDefinition[]>('public:listMetricDefinitions')
  }

  /** Query public metrics. Capability checks remain the caller's responsibility. */
  async queryMetrics(params: MetricQueryParams): Promise<MetricQueryResponse> {
    return this.client.call<MetricQueryResponse>('public:queryMetrics', { ...params })
  }

  // ==================== 历史记录方法 ====================

  /**
   * 获取历史记录（通用方法）
   */
  async getRecords(params: {
    type: 'load' | 'ping'
    uuid?: string
    hours?: number
    task_id?: number
    load_type?: string
    maxCount?: number
  }): Promise<unknown> {
    return this.client.call('common:getRecords', params)
  }

  /**
   * 获取负载记录
   */
  async getLoadRecords(uuid?: string, hours?: number, loadType?: string, maxCount?: number): Promise<LoadRecordsResult> {
    const result = await this.client.call<{
      records?: StatusRecord[] | Record<string, StatusRecord[]>
      count?: unknown
      from?: unknown
      to?: unknown
    }>('common:getRecords', {
      type: 'load',
      uuid,
      hours,
      load_type: loadType,
      maxCount,
    })

    const records = normalizeTimedRecordCollection(result?.records, uuid)
    return {
      records,
      count: typeof result?.count === 'number' && Number.isFinite(result.count) ? Math.max(0, Math.floor(result.count)) : records.length,
      from: typeof result?.from === 'string' ? result.from : undefined,
      to: typeof result?.to === 'string' ? result.to : undefined,
    }
  }

  /** Fetch per-device fallback data without processing unused general records. */
  async getPublicGpuHistory(uuid: string, hours: number): Promise<Record<string, GpuDeviceHistory> | undefined> {
    const result = await this.client.call<{ gpu_devices?: unknown }>(
      'public:getRecordsByUUID',
      publicGpuHistoryParams(uuid, hours),
    )
    return normalizeGpuDevices(result?.gpu_devices)
  }

  /**
   * 获取 Ping 记录
   */
  async getPingRecords(taskId?: number, hours?: number, maxCount?: number): Promise<{ records: PingRecord[] }> {
    return this.client.call<{ records: PingRecord[] }>('common:getRecords', {
      type: 'ping',
      task_id: taskId,
      hours,
      maxCount,
    })
  }

  /**
   * 关闭连接
   */
  close(): void {
    this.client.close()
  }
}

function normalizeGpuDevices(value: unknown): Record<string, GpuDeviceHistory> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return undefined

  const normalized: Record<string, GpuDeviceHistory> = Object.create(null)
  for (const [key, rawDevice] of Object.entries(value as Record<string, unknown>)) {
    if (!rawDevice || typeof rawDevice !== 'object')
      continue
    const candidate = rawDevice as Partial<GpuDeviceHistory>
    const rawRecords = Array.isArray(candidate.records) ? candidate.records : []
    const records = rawRecords.filter((rec): rec is GpuHistoryRecord => Boolean(
      rec
      && typeof rec === 'object'
      && typeof rec.time === 'string'
      && Number.isFinite(Date.parse(rec.time)),
    ))
    if (records.length === 0)
      continue
    const deviceIndex = typeof candidate.device_index === 'number' && Number.isFinite(candidate.device_index)
      ? Math.max(0, Math.trunc(candidate.device_index))
      : (Number.isInteger(Number(key)) ? Number(key) : 0)
    const deviceName = typeof candidate.device_name === 'string' && candidate.device_name.trim()
      ? candidate.device_name.trim()
      : (records[0]?.device_name || `GPU ${deviceIndex + 1}`)
    normalized[key] = {
      device_index: deviceIndex,
      device_name: deviceName,
      records,
    }
  }

  return Object.keys(normalized).length > 0 ? normalized : undefined
}

export function synthesizeGpuMetricSeriesFromDevices(
  uuid: string,
  gpuDevices: Record<string, GpuDeviceHistory> | undefined,
  tab: 'gpu' | 'gpu-memory' | 'gpu-temperature',
): MetricSeries[] {
  if (!gpuDevices || typeof gpuDevices !== 'object')
    return []

  const entries = Object.entries(gpuDevices).sort(([, a], [, b]) => a.device_index - b.device_index)
  const series: MetricSeries[] = []

  for (const [, device] of entries) {
    const sortedRecords = device.records
      .map(record => ({ record, time: Date.parse(record.time) }))
      .sort((a, b) => a.time - b.time)
      .map(({ record }) => record)
    if (sortedRecords.length === 0)
      continue
    const maxPoints = 400
    const sampledRecords = sortedRecords.length <= maxPoints
      ? sortedRecords
      : Array.from({ length: maxPoints }, (_, index) => sortedRecords[Math.round(index * (sortedRecords.length - 1) / (maxPoints - 1))]!)
    const tags: Record<string, string> = {
      device_index: String(device.device_index),
      device_name: device.device_name,
    }

    if (tab === 'gpu') {
      const points = sampledRecords.map(r => ({
        time: r.time,
        value: typeof r.utilization === 'number' && Number.isFinite(r.utilization) ? r.utilization : null,
      }))
      if (points.some(p => p.value !== null)) {
        series.push({
          metric_key: 'gpu.device.usage',
          entity_id: uuid,
          tags,
          count: points.length,
          points,
        })
      }
      continue
    }

    if (tab === 'gpu-memory') {
      const usedPoints = sampledRecords.map(r => ({
        time: r.time,
        value: typeof r.mem_used === 'number' && Number.isFinite(r.mem_used) ? r.mem_used : null,
      }))
      const totalPoints = sampledRecords.map(r => ({
        time: r.time,
        value: typeof r.mem_total === 'number' && Number.isFinite(r.mem_total) ? r.mem_total : null,
      }))
      if (usedPoints.some(p => p.value !== null)) {
        series.push({
          metric_key: 'gpu.memory.used',
          entity_id: uuid,
          tags,
          count: usedPoints.length,
          points: usedPoints,
        })
      }
      if (totalPoints.some(p => p.value !== null)) {
        series.push({
          metric_key: 'gpu.memory.total',
          entity_id: uuid,
          tags,
          count: totalPoints.length,
          points: totalPoints,
        })
      }
      continue
    }

    if (tab === 'gpu-temperature') {
      const tempPoints = sampledRecords.map(r => ({
        time: r.time,
        value: typeof r.temperature === 'number' && Number.isFinite(r.temperature) ? r.temperature : null,
      }))
      if (tempPoints.some(p => p.value !== null)) {
        series.push({
          metric_key: 'gpu.temperature',
          entity_id: uuid,
          tags,
          count: tempPoints.length,
          points: tempPoints,
        })
      }
    }
  }

  return series
}

// ==================== 单例 ====================

let sharedRpc: KomariRpc | null = null

/**
 * 获取共享的 KomariRpc 实例
 */
export function getSharedRpc(): KomariRpc {
  if (!sharedRpc) {
    sharedRpc = new KomariRpc()
  }
  return sharedRpc
}

/**
 * 重置共享实例
 */
export function resetSharedRpc(): void {
  if (sharedRpc) {
    sharedRpc.close()
    sharedRpc = null
  }
}
