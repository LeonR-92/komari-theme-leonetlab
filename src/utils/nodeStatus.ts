import type { GPUDeviceInfo, NodeStatus } from './rpc'

export interface NormalizedGpuSnapshot {
  gpu: number
  gpu_count?: number
  gpu_average_usage?: number
  gpu_detailed_info?: GPUDeviceInfo[]
}

function isOptionalFiniteNumber(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === 'number' && Number.isFinite(value))
}

/** Normalize additive Komari 1.5 GPU fields without changing older status semantics. */
export function normalizeNodeGpuSnapshot(status: Pick<NodeStatus, 'gpu' | 'gpu_count' | 'gpu_average_usage' | 'gpu_detailed_info'>): NormalizedGpuSnapshot {
  const hasAverage = typeof status.gpu_average_usage === 'number' && Number.isFinite(status.gpu_average_usage)
  const averageValue = hasAverage ? Math.max(0, status.gpu_average_usage!) : undefined
  const fallbackGpu = typeof status.gpu === 'number' && Number.isFinite(status.gpu) ? Math.max(0, status.gpu) : 0
  const details = Array.isArray(status.gpu_detailed_info)
    ? status.gpu_detailed_info
        .filter(device => device
          && typeof device.name === 'string'
          && device.name.trim().length > 0
          && isOptionalFiniteNumber(device.utilization)
          && isOptionalFiniteNumber(device.memory_total)
          && isOptionalFiniteNumber(device.memory_used)
          && isOptionalFiniteNumber(device.temperature)
          && (
            Number.isFinite(device.utilization)
            || Number.isFinite(device.memory_total)
            || Number.isFinite(device.memory_used)
            || Number.isFinite(device.temperature)
          ))
        .map(device => ({
          ...device,
          name: device.name.trim(),
          memory_total: Number.isFinite(device.memory_total) ? Math.max(0, device.memory_total) : 0,
          memory_used: Number.isFinite(device.memory_used) ? Math.max(0, device.memory_used) : 0,
          utilization: Number.isFinite(device.utilization) ? Math.max(0, device.utilization) : 0,
          temperature: Number.isFinite(device.temperature) ? Math.max(0, device.temperature) : 0,
        }))
    : undefined
  const count = typeof status.gpu_count === 'number' && Number.isFinite(status.gpu_count)
    ? Math.max(0, Math.trunc(status.gpu_count))
    : details?.length
  const hasMultiGpuSignal = (count ?? 0) > 0 || (details?.length ?? 0) > 0
  const useAverage = averageValue !== undefined && (hasMultiGpuSignal || averageValue > 0 || fallbackGpu === 0)

  return {
    gpu: useAverage ? averageValue : fallbackGpu,
    gpu_count: count,
    gpu_average_usage: averageValue,
    gpu_detailed_info: details,
  }
}
