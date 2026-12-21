import type { KomariRpc, MetricDefinition } from '@/utils/rpc'
import { isMetricCapabilityUnavailable } from '@/utils/metricCompatibility'
import { getSharedRpc, RpcError } from '@/utils/rpc'

export { isMetricCapabilityUnavailable } from '@/utils/metricCompatibility'

const TRANSIENT_UNAVAILABLE_RETRY_MS = 60_000

let definitionsRequest: Promise<MetricDefinition[]> | null = null
let definitionsRetryAfter = 0

/** Fetch once per application session; transient -32603 store startup errors retry after a bounded TTL. */
export function listAvailableMetricDefinitions(rpc: KomariRpc = getSharedRpc()): Promise<MetricDefinition[]> {
  if (definitionsRequest && (definitionsRetryAfter === 0 || Date.now() < definitionsRetryAfter))
    return definitionsRequest

  definitionsRetryAfter = 0
  definitionsRequest = rpc.listMetricDefinitions()
    .then(definitions => Array.isArray(definitions) ? definitions : [])
    .catch((error) => {
      if (isMetricCapabilityUnavailable(error)) {
        if (error instanceof RpcError && error.code === -32603)
          definitionsRetryAfter = Date.now() + TRANSIENT_UNAVAILABLE_RETRY_MS
        return []
      }
      definitionsRequest = null
      throw error
    })

  return definitionsRequest
}

export function resetMetricDefinitionsForTests(): void {
  definitionsRequest = null
  definitionsRetryAfter = 0
}

let gpuHistoryUnsupportedForSession = false
export function isGpuHistoryUnsupportedForSession(): boolean {
  return gpuHistoryUnsupportedForSession
}
export function markGpuHistoryUnsupportedForSession(): void {
  gpuHistoryUnsupportedForSession = true
}

export interface PingMetricCapabilityEntry {
  supported: boolean
  retryAt: number
}
export const sharedPingMetricCapabilityCache = new Map<string, PingMetricCapabilityEntry>()
