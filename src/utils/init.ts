/**
 * 应用初始化模块
 * 负责应用启动时的初始化流程和 WebSocket 连接管理
 */

import type { Client, KomariRpc, NodeStatus } from '@/utils/rpc'
import { useAppStore } from '@/stores/app'
import { useNodesStore } from '@/stores/nodes'
import { getSharedApi } from '@/utils/api'
import { getSharedRpc, RpcError } from '@/utils/rpc'

/** 初始化配置 */
interface InitConfig {
  /** WebSocket 重连间隔（毫秒） */
  wsReconnectInterval?: number
  /** WebSocket 最大重连次数（失败后回落 POST） */
  wsMaxReconnectAttempts?: number
  /** 后端健康检查超时（毫秒） */
  healthCheckTimeout?: number
  /** POST 模式连续失败次数阈值 */
  postFailureThreshold?: number
}

const DEFAULT_CONFIG: Required<InitConfig> = {
  wsReconnectInterval: 3000,
  wsMaxReconnectAttempts: 5,
  healthCheckTimeout: 5000,
  postFailureThreshold: 3,
}

const CLIENT_METADATA_REFRESH_INTERVAL_MS = 60_000

/** 初始化状态管理 */
class InitManager {
  private config: Required<InitConfig>
  private rpc: KomariRpc
  private appStore: ReturnType<typeof useAppStore>
  private nodesStore: ReturnType<typeof useNodesStore>
  private pollTimer: ReturnType<typeof setInterval> | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private isPolling = false
  private isConnectingWs = false
  private isInitialized = false
  private initPromise: Promise<void> | null = null
  private destroyed = false
  private redirectingToAdmin = false
  private configuredUseWebSocket = true
  private useWebSocket: boolean | null = null // 当前会话是否尝试 WS（断线回落后可在联网/久歇后尝试恢复）
  private currentPollIntervalMs = 0
  private lastWsFallbackAt = 0
  private wsCloseUnsubscribe: (() => void) | null = null
  private wsErrorUnsubscribe: (() => void) | null = null
  private resumeListenersAttached = false
  /** POST 轮询连续失败次数（达到 postFailureThreshold 才亮错误） */
  private consecutivePollFailures = 0
  /** 节点静态信息不随实时状态高频刷新，避免每位访客持续放大服务端负载。 */
  private lastClientRefreshAt = 0
  private lastVisibilityCatchUpAt = 0
  constructor(config: InitConfig = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config }
    this.rpc = getSharedRpc()
    this.appStore = useAppStore()
    this.nodesStore = useNodesStore()
  }

  /**
   * 获取轮询间隔（毫秒）
   * 从 publicSettings.theme_settings.dataUpdateInterval 读取，默认 5 秒。
   * 所有设备统一设置 5 秒下限，避免过密轮询放大服务端与客户端负载。
   */
  private getPollInterval(): number {
    return this.appStore.dataUpdateIntervalMs
  }

  /**
   * 执行初始化流程
   */
  async init(onPublicSettingsReady?: () => void | Promise<void>): Promise<void> {
    if (this.isInitialized) {
      console.warn('[InitManager] Already initialized')
      return
    }
    if (this.initPromise) {
      return this.initPromise
    }

    this.initPromise = this.runInit(onPublicSettingsReady)
    try {
      await this.initPromise
    }
    finally {
      this.initPromise = null
    }
  }

  private async runInit(onPublicSettingsReady?: () => void | Promise<void>): Promise<void> {
    try {
      // 公开设置决定首访/骨架，应尽早提交到 UI；健康检查继续并行，
      // 不再让一个慢 ping 阻塞首帧和首访封面。
      const healthPromise = this.healthCheck().then<unknown>(
        () => null,
        error => error,
      )
      await this.fetchPublicSettings()
      if (this.destroyed || this.redirectingToAdmin)
        return

      // 私有站点先确认登录态再挂载业务壳与子节点请求，避免未鉴权预请求闪屏。
      const isPrivateSite = this.appStore.publicSettings?.private_site === true
      if (isPrivateSite) {
        await this.fetchUserInfo()
        if (this.destroyed || this.redirectingToAdmin)
          return
        if (!this.appStore.isLoggedIn) {
          this.redirectToAdminForAuth()
          return
        }
      }

      await onPublicSettingsReady?.()
      if (this.destroyed || this.redirectingToAdmin)
        return

      // 健康检查、用户状态和节点数据互不依赖。公开设置一旦绘制，
      // 三者立即并行，避免慢 ping 串行阻塞节点首屏。
      let nodesLoaded = false
      const [healthError, nodesError] = await Promise.all([
        healthPromise,
        this.fetchNodesData().then<unknown>(
          () => {
            nodesLoaded = true
            return null
          },
          error => error,
        ),
        isPrivateSite ? Promise.resolve() : this.fetchUserInfo(),
      ])
      if (this.destroyed || this.redirectingToAdmin)
        return

      if (this.appStore.publicSettings?.private_site && !this.appStore.isLoggedIn) {
        this.redirectToAdminForAuth()
        return
      }

      if (nodesLoaded) {
        // 节点数据已真实拉通，不因慢 ping 超时误亮错误横幅。
        this.appStore.connectionError = false
      }
      else if (nodesError) {
        throw nodesError
      }
      else if (healthError) {
        throw healthError
      }

      this.ensureRuntimeUpdatesStarted()
    }
    catch (error) {
      if (this.destroyed)
        return
      console.error('[InitManager] Initialization failed:', error)
      // 即使失败也解除加载状态，显示错误页面
      this.appStore.loading = false
      // 初始请求可能只遭遇一次网络抖动。只要不是私有站点跳转，仍启动
      // 运行期更新链，让后续轮询自行恢复节点和连接状态，避免空页面永久停住。
      this.ensureRuntimeUpdatesStarted()
      throw error
    }
  }

  private redirectToAdminForAuth(): void {
    if (this.destroyed || this.redirectingToAdmin)
      return
    console.warn('[InitManager] Private site or expired session detected, redirecting to /admin')
    this.redirectingToAdmin = true
    this.stopPolling()
    this.clearReconnectTimer()
    this.appStore.updateLoginState(false)
    this.appStore.loading = false
    location.href = '/admin'
  }

  /**
   * 健康检查 - 测试后端服务是否正常
   */
  private async healthCheck(): Promise<void> {
    try {
      const result = await this.rpc.ping(this.config.healthCheckTimeout)
      if (this.destroyed)
        return
      if (result !== 'pong') {
        throw new RpcError(-32000, 'Unexpected health check response')
      }
    }
    catch (error) {
      if (this.destroyed)
        return
      if (error instanceof RpcError && error.code === 401) {
        this.redirectToAdminForAuth()
        // 跳转前必须中止后续初始化，避免继续发送 fetchPublicSettings 等请求
        throw new Error('[InitManager] Initialization aborted: redirecting to /admin')
      }
      console.error('[InitManager] Health check failed:', error)
      this.appStore.connectionError = true
      throw new Error('Backend service unavailable')
    }
  }

  /**
   * 获取服务端公开属性
   */
  private async fetchPublicSettings(): Promise<void> {
    try {
      const api = getSharedApi()
      const publicSettings = await api.getPublicSettings()
      if (this.destroyed)
        return
      this.appStore.publicSettings = publicSettings
    }
    catch (error) {
      if (this.destroyed)
        return
      console.error('[InitManager] Failed to fetch public settings:', error)
      // 非关键错误，继续初始化
    }
  }

  /**
   * 获取用户信息
   */
  private async fetchUserInfo(): Promise<void> {
    try {
      const api = getSharedApi()
      const userInfo = await api.getMe()
      if (this.destroyed)
        return
      this.appStore.updateLoginState(userInfo.logged_in)
    }
    catch (error) {
      if (this.destroyed)
        return
      this.appStore.updateLoginState(false)
      console.error('[InitManager] Failed to fetch user info:', error)
      // 非关键错误，继续初始化
    }
  }

  /**
   * 获取节点数据和最新状态
   */
  private async fetchNodesData(): Promise<void> {
    try {
      // 并行获取节点信息和最新状态
      const [clientsResult, statusesResult] = await Promise.all([
        this.rpc.getNodes() as Promise<Record<string, Client>>,
        this.rpc.getNodesLatestStatus() as Promise<Record<string, NodeStatus>>,
      ])
      if (this.destroyed)
        return

      // 初始化节点数据
      this.nodesStore.initNodes(clientsResult, statusesResult)
      this.lastClientRefreshAt = Date.now()
    }
    catch (error) {
      if (this.destroyed)
        return
      if (error instanceof RpcError && error.code === 401) {
        this.redirectToAdminForAuth()
        return
      }
      console.error('[InitManager] Failed to fetch nodes data:', error)
      throw error
    }
  }

  /**
   * 启动 WebSocket 连接和轮询
   */
  private startWebSocketAndPolling(): void {
    if (this.destroyed)
      return
    // 根据主题配置决定初始连接模式
    const configuredMode = this.appStore.rpcTransportMode
    this.configuredUseWebSocket = configuredMode === 'websocket'
    this.useWebSocket = this.configuredUseWebSocket
    this.clearReconnectTimer()

    const client = this.rpc.getClient()
    // 建连/重连退避期先维持 HTTP，待 WS 握手与 ping 确认就绪后再切换，避免并发 RPC 绕过退避。
    client.setTransport(false)
    this.nodesStore.setActiveTransport('http')

    if (this.useWebSocket) {
      // 尝试建立 WebSocket 连接
      void this.connectWebSocket()
    }
    else {
      this.nodesStore.updateWsState('disconnected', this.config.wsMaxReconnectAttempts)
    }

    // 开始轮询（作为 WebSocket 的补充或备选方案）
    this.startPolling()
    this.attachResumeListeners()
  }

  private ensureRuntimeUpdatesStarted(): void {
    if (this.destroyed || this.redirectingToAdmin || this.isInitialized)
      return
    this.appStore.loading = false
    this.startWebSocketAndPolling()
    this.isInitialized = true
  }

  /**
   * 建立 WebSocket 连接
   */
  private async connectWebSocket(): Promise<void> {
    // 如果已回落到 POST 模式、配置为 HTTP 模式或正在建连，不再重复发起
    if (this.destroyed || this.redirectingToAdmin || this.useWebSocket === false || this.isConnectingWs) {
      return
    }

    this.isConnectingWs = true
    const client = this.rpc.getClient()
    this.nodesStore.updateWsState('connecting', this.nodesStore.wsReconnectAttempts)

    try {
      // 使用 ping 验证连接，10 秒超时（验证期间轮询仍安全走 HTTP）
      await client.ensureWebSocketConnectedWithPing(10000)
      if (this.destroyed || this.redirectingToAdmin || this.useWebSocket !== true) {
        client.close()
        return
      }
      client.setTransport(true)
      this.nodesStore.setActiveTransport('websocket')
      this.nodesStore.updateWsState('connected', 0)
      this.clearReconnectTimer()

      // 连接成功，重置错误状态
      this.appStore.connectionError = false

      // 监听连接状态变化
      this.monitorWebSocketConnection()
    }
    catch (error) {
      if (this.destroyed || this.redirectingToAdmin)
        return
      client.close()
      client.setTransport(false)
      this.nodesStore.setActiveTransport('http')
      console.error('[InitManager] WebSocket connection failed:', error)
      this.nodesStore.updateWsState('disconnected')
      this.scheduleReconnect()
    }
    finally {
      this.isConnectingWs = false
    }
  }

  /**
   * 监控 WebSocket 连接状态
   */
  private monitorWebSocketConnection(): void {
    if (this.destroyed)
      return
    const client = this.rpc.getClient()
    this.wsCloseUnsubscribe?.()
    this.wsErrorUnsubscribe?.()

    this.wsCloseUnsubscribe = client.onWebSocketClose(({ event, manuallyClosed, url }) => {
      if (this.destroyed)
        return
      console.warn('[InitManager] WebSocket closed:', {
        code: event.code,
        reason: event.reason,
        wasClean: event.wasClean,
        manuallyClosed,
        url,
      })

      if (this.useWebSocket !== true || manuallyClosed || this.isConnectingWs) {
        return
      }

      // 断线期间切回 HTTP 保障实时数据不中断，由退避定时器独占重连
      client.setTransport(false)
      this.nodesStore.setActiveTransport('http')
      this.nodesStore.updateWsState('disconnected')
      this.scheduleReconnect()
    })

    this.wsErrorUnsubscribe = client.onWebSocketError(({ url }) => {
      if (this.destroyed)
        return
      console.error('[InitManager] WebSocket error:', url)
    })
  }

  /**
   * 安排重连
   */
  private scheduleReconnect(): void {
    if (this.destroyed || this.redirectingToAdmin || this.useWebSocket !== true) {
      return
    }

    if (this.reconnectTimer) {
      return
    }

    // 后台标签页或设备离线时不消耗有限的重连次数，等待前台恢复或重新联网再重连。
    if (
      (typeof document !== 'undefined' && document.visibilityState === 'hidden')
      || (typeof navigator !== 'undefined' && navigator.onLine === false)
    ) {
      return
    }

    const attempts = this.nodesStore.wsReconnectAttempts

    // 达到最大重连次数，回落到 POST 模式
    if (attempts >= this.config.wsMaxReconnectAttempts) {
      console.error('[InitManager] Max reconnect attempts reached, falling back to POST mode')
      this.fallbackToPostMode()
      return
    }

    this.nodesStore.updateWsState('reconnecting', attempts + 1)

    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null

      if (this.destroyed || this.redirectingToAdmin || this.useWebSocket !== true) {
        return
      }

      try {
        const client = this.rpc.getClient()
        client.close()
        await this.connectWebSocket()
      }
      catch (error) {
        console.error('[InitManager] Reconnect failed:', error)
        this.scheduleReconnect()
      }
    }, this.config.wsReconnectInterval)
  }

  /**
   * 回落到 POST 模式
   */
  private fallbackToPostMode(): void {
    if (this.destroyed)
      return
    this.useWebSocket = false
    this.lastWsFallbackAt = Date.now()
    this.clearReconnectTimer()
    this.nodesStore.updateWsState('disconnected', this.config.wsMaxReconnectAttempts)
    this.nodesStore.setActiveTransport('http')

    // 关闭 WebSocket 连接
    const client = this.rpc.getClient()
    client.setTransport(false)
    client.close()

    // 显示提示
    window.$message?.warning('WebSocket 无法连接，尝试回落 POST 模式。')
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
  }

  /**
   * 开始轮询
   */
  private startPolling(): void {
    if (this.destroyed)
      return
    if (this.pollTimer) {
      clearInterval(this.pollTimer)
    }

    const intervalMs = this.getPollInterval()
    this.currentPollIntervalMs = intervalMs
    this.pollTimer = setInterval(() => {
      this.poll()
    }, intervalMs)
  }

  private handleResume = (event?: Event): void => {
    if (this.destroyed || this.redirectingToAdmin)
      return
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden')
      return
    if (typeof navigator !== 'undefined' && navigator.onLine === false)
      return
    const now = Date.now()
    const isOnlineEvent = event?.type === 'online'
    if (!isOnlineEvent && now - this.lastVisibilityCatchUpAt < 1500)
      return
    this.lastVisibilityCatchUpAt = now

    // 若配置为 WebSocket 但此前因断网/休眠临时回落到 HTTP，联网或回落满 60 秒后尝试恢复 WS。
    if (
      this.configuredUseWebSocket
      && this.useWebSocket === false
      && (isOnlineEvent || now - this.lastWsFallbackAt >= 60_000)
    ) {
      this.useWebSocket = true
      this.nodesStore.updateWsState('disconnected', 0)
    }

    if (this.useWebSocket === true && this.nodesStore.wsConnectionState !== 'connected' && !this.isConnectingWs) {
      this.clearReconnectTimer()
      void this.connectWebSocket()
    }
    void this.poll()
  }

  private attachResumeListeners(): void {
    if (this.resumeListenersAttached || typeof window === 'undefined' || typeof document === 'undefined')
      return
    document.addEventListener('visibilitychange', this.handleResume)
    window.addEventListener('online', this.handleResume)
    this.resumeListenersAttached = true
  }

  private detachResumeListeners(): void {
    if (!this.resumeListenersAttached || typeof window === 'undefined' || typeof document === 'undefined')
      return
    document.removeEventListener('visibilitychange', this.handleResume)
    window.removeEventListener('online', this.handleResume)
    this.resumeListenersAttached = false
  }

  /**
   * 执行轮询任务
   */
  private async poll(): Promise<void> {
    if (this.destroyed || this.redirectingToAdmin || this.isPolling) {
      return
    }

    // 后台标签页或离线状态不轮询：不可见或断网时的请求只会浪费资源或误报连接故障。
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      return
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return
    }

    this.isPolling = true

    try {
      if (!this.appStore.publicSettings) {
        await this.fetchPublicSettings()
        if (this.destroyed || this.redirectingToAdmin)
          return
        const recoveredSettings = this.appStore.$state.publicSettings
        if (recoveredSettings) {
          await this.fetchUserInfo()
          if (this.destroyed || this.redirectingToAdmin)
            return
          if (recoveredSettings.private_site && !this.appStore.isLoggedIn) {
            this.redirectToAdminForAuth()
            return
          }
          const nextIntervalMs = this.getPollInterval()
          if (nextIntervalMs !== this.currentPollIntervalMs) {
            this.startPolling()
          }
          const nextConfiguredWs = this.appStore.rpcTransportMode === 'websocket'
          if (nextConfiguredWs !== this.configuredUseWebSocket) {
            this.configuredUseWebSocket = nextConfiguredWs
            if (!nextConfiguredWs) {
              this.useWebSocket = false
              this.clearReconnectTimer()
              const client = this.rpc.getClient()
              client.setTransport(false)
              client.close()
              this.nodesStore.setActiveTransport('http')
              this.nodesStore.updateWsState('disconnected', this.config.wsMaxReconnectAttempts)
            }
            else if (this.useWebSocket === false) {
              this.useWebSocket = true
              this.nodesStore.updateWsState('disconnected', 0)
              void this.connectWebSocket()
            }
          }
        }
      }

      const shouldRefreshClients = Date.now() - this.lastClientRefreshAt >= CLIENT_METADATA_REFRESH_INTERVAL_MS
      const clientsPromise = shouldRefreshClients
        ? (this.rpc.getNodes() as Promise<Record<string, Client>>).catch((error) => {
            if (error instanceof RpcError && error.code === 401)
              throw error
            // 静态信息刷新失败不应阻断已成功返回的实时状态。
            console.warn('[InitManager] Node metadata refresh failed:', error)
            return null
          })
        : Promise.resolve(null)

      const [statusesResult, clientsResult] = await Promise.all([
        this.rpc.getNodesLatestStatus() as Promise<Record<string, NodeStatus>>,
        clientsPromise,
      ])
      if (this.destroyed || this.redirectingToAdmin)
        return

      if (clientsResult) {
        this.nodesStore.updateNodeClients(clientsResult)
        this.lastClientRefreshAt = Date.now()
      }

      this.nodesStore.updateNodeStatuses(statusesResult)

      // 连接恢复正常，清零连续失败计数并重置错误状态
      this.consecutivePollFailures = 0
      this.appStore.connectionError = false
    }
    catch (error) {
      if (this.destroyed)
        return
      if (error instanceof RpcError && error.code === 401) {
        this.redirectToAdminForAuth()
        return
      }
      if (error instanceof RpcError) {
        console.error('[InitManager] Poll RPC error:', error.message)
      }
      else {
        console.error('[InitManager] Poll error:', error)
      }

      // 连续失败达到阈值才亮错误，避免单次抖动打断界面
      this.consecutivePollFailures += 1
      if (this.consecutivePollFailures >= this.config.postFailureThreshold) {
        this.appStore.connectionError = true
      }
    }
    finally {
      this.isPolling = false
    }
  }

  /**
   * 停止轮询
   */
  stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer)
      this.pollTimer = null
    }
  }

  /**
   * 手动触发一次节点状态立即刷新
   */
  async refreshNow(): Promise<void> {
    if (this.destroyed || this.redirectingToAdmin)
      return
    this.lastClientRefreshAt = 0
    await this.poll()
  }

  /**
   * 手动重新尝试建立 WebSocket 长连接
   */
  async reconnectWebSocket(): Promise<void> {
    if (this.destroyed || this.redirectingToAdmin || !this.configuredUseWebSocket)
      return
    this.clearReconnectTimer()
    this.useWebSocket = true
    this.nodesStore.updateWsState('reconnecting', 0)
    await this.connectWebSocket()
    await this.refreshNow()
  }

  /**
   * 销毁管理器
   */
  destroy(): void {
    if (this.destroyed)
      return
    this.destroyed = true
    this.stopPolling()
    this.clearReconnectTimer()
    this.detachResumeListeners()
    this.wsCloseUnsubscribe?.()
    this.wsErrorUnsubscribe?.()
    this.wsCloseUnsubscribe = null
    this.wsErrorUnsubscribe = null
    this.rpc.close()
    this.nodesStore.clearNodes()
    this.isInitialized = false
  }
}

// 单例实例
let initManager: InitManager | null = null

/**
 * 初始化应用
 */
export async function initApp(onPublicSettingsReady?: () => void | Promise<void>): Promise<void> {
  if (!initManager) {
    initManager = new InitManager()
  }

  await initManager.init(onPublicSettingsReady)
}

/**
 * 获取初始化管理器实例
 */
export function getInitManager(): InitManager | null {
  return initManager
}

/**
 * 销毁初始化管理器
 */
export function destroyInitManager(): void {
  if (initManager) {
    initManager.destroy()
    initManager = null
  }
}
