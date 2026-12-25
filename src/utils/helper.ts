import dayjs from 'dayjs'
import { isRegionMatch } from './regionHelper.ts'

/** 字节单位常量 */
const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'] as const
const LAST_BYTE_UNIT = BYTE_UNITS.at(-1)

/** 时间单位配置（秒为单位） */
const TIME_UNITS = [
  { value: 86400, label: '天' },
  { value: 3600, label: '小时' },
  { value: 60, label: '分钟' },
  { value: 1, label: '秒' },
] as const

/** 运行时间格式化精度类型 */
export type UptimeFormat = 'day' | 'hour' | 'minute' | 'second'

/** 字节格式化精度配置 */
export interface ByteDecimalsConfig {
  /** B 精确位数，-1 为不显示此单位 */
  B?: number
  /** KB 精确位数，-1 为不显示此单位 */
  KB?: number
  /** MB 精确位数，-1 为不显示此单位 */
  MB?: number
  /** GB 精确位数，-1 为不显示此单位 */
  GB?: number
  /** TB 及以上精确位数，-1 为不显示此单位 */
  TB?: number
}

/** 默认字节精度配置 */
const DEFAULT_BYTE_DECIMALS: ByteDecimalsConfig = {
  B: 0,
  KB: 0,
  MB: 1,
  GB: 1,
  TB: 1,
}

/**
 * 格式化字节数为可读单位
 * @param bytes 字节数
 * @param decimals 小数位数
 * @returns 格式化后的字符串，如 "1.5 GB"
 */
export function formatBytes(bytes: number, decimals = 1): string {
  // 非法输入（NaN/Infinity/负数）直接返回占位，避免出现 "NaN PB"
  if (!Number.isFinite(bytes) || bytes < 0)
    return '0 B'

  if (bytes === 0)
    return '0 B'

  const k = 1024
  const i = Math.min(Math.max(Math.floor(Math.log(bytes) / Math.log(k)), 0), BYTE_UNITS.length - 1)
  const unit = BYTE_UNITS[i] ?? LAST_BYTE_UNIT
  return `${(bytes / k ** i).toFixed(decimals)} ${unit}`
}

/**
 * 格式化字节数为可读单位（支持自定义精度配置）
 * @param bytes 字节数
 * @param config 精度配置
 * @returns 格式化后的字符串，如 "1.5 GB"
 */
export function formatBytesWithConfig(bytes: number, config?: ByteDecimalsConfig): string {
  const mergedConfig = { ...DEFAULT_BYTE_DECIMALS, ...config }

  // 非法输入（NaN/Infinity/负数）按 0 处理，避免出现 "NaN PB"
  if (!Number.isFinite(bytes) || bytes < 0)
    bytes = 0

  if (bytes === 0) {
    // 0 字节时，检查 B 是否被禁用
    if (mergedConfig.B === -1)
      return '0 KB'
    return '0 B'
  }

  const k = 1024
  const i = Math.min(Math.max(Math.floor(Math.log(bytes) / Math.log(k)), 0), BYTE_UNITS.length - 1)

  // 获取对应单位的精度配置
  const unitKey = BYTE_UNITS[i]
  // PB 及以上单位使用 TB 的精度配置
  const decimals = (unitKey === 'TB' || unitKey === 'PB') ? mergedConfig.TB : mergedConfig[unitKey as keyof ByteDecimalsConfig]

  // 如果当前单位被禁用，向上查找可用单位
  if (decimals === -1) {
    for (let j = i + 1; j < BYTE_UNITS.length; j++) {
      const nextUnitKey = BYTE_UNITS[j]
      const nextDecimals = (nextUnitKey === 'TB' || nextUnitKey === 'PB') ? mergedConfig.TB : mergedConfig[nextUnitKey as keyof ByteDecimalsConfig]
      if (nextDecimals !== -1) {
        const unit = BYTE_UNITS[j]
        return `${(bytes / k ** j).toFixed(nextDecimals)} ${unit}`
      }
    }
    // 所有单位都被禁用，使用默认行为
    const unit = BYTE_UNITS[i] ?? LAST_BYTE_UNIT
    return `${(bytes / k ** i).toFixed(1)} ${unit}`
  }

  const unit = BYTE_UNITS[i] ?? LAST_BYTE_UNIT
  return `${(bytes / k ** i).toFixed(decimals)} ${unit}`
}

/**
 * 格式化字节数为分离的数值和单位（支持自定义精度配置）
 * @param bytes 字节数
 * @param config 精度配置
 * @returns 分离的数值和单位，如 { value: "1.5", unit: "GB" }
 */
export function formatBytesSplit(bytes: number, config?: ByteDecimalsConfig): { value: string, unit: string } {
  const mergedConfig = { ...DEFAULT_BYTE_DECIMALS, ...config }

  // 非法输入（NaN/Infinity/负数）按 0 处理，避免出现 "NaN PB"
  if (!Number.isFinite(bytes) || bytes < 0)
    bytes = 0

  if (bytes === 0) {
    if (mergedConfig.B === -1)
      return { value: '0', unit: 'KB' }
    return { value: '0', unit: 'B' }
  }

  const k = 1024
  const i = Math.min(Math.max(Math.floor(Math.log(bytes) / Math.log(k)), 0), BYTE_UNITS.length - 1)

  const unitKey = BYTE_UNITS[i]
  const decimals = (unitKey === 'TB' || unitKey === 'PB') ? mergedConfig.TB : mergedConfig[unitKey as keyof ByteDecimalsConfig]

  if (decimals === -1) {
    for (let j = i + 1; j < BYTE_UNITS.length; j++) {
      const nextUnitKey = BYTE_UNITS[j]
      const nextDecimals = (nextUnitKey === 'TB' || nextUnitKey === 'PB') ? mergedConfig.TB : mergedConfig[nextUnitKey as keyof ByteDecimalsConfig]
      if (nextDecimals !== -1) {
        const unit = BYTE_UNITS[j]
        return { value: (bytes / k ** j).toFixed(nextDecimals), unit: `${unit}` }
      }
    }
    const unit = BYTE_UNITS[i] ?? LAST_BYTE_UNIT
    return { value: (bytes / k ** i).toFixed(1), unit: `${unit}` }
  }

  const unit = BYTE_UNITS[i] ?? LAST_BYTE_UNIT
  return { value: (bytes / k ** i).toFixed(decimals), unit: `${unit}` }
}

/**
 * 格式化字节速率为分离的数值和单位（支持自定义精度配置）
 * @param bytes 字节速率
 * @param config 精度配置
 * @returns 分离的数值和单位，如 { value: "1.5", unit: "GB/s" }
 */
export function formatBytesPerSecondSplit(bytes: number, config?: ByteDecimalsConfig): { value: string, unit: string } {
  const result = formatBytesSplit(bytes, config)
  return { value: result.value, unit: `${result.unit}/s` }
}

/**
 * 格式化字节速率为可读单位
 * @param bytes 字节速率
 * @returns 格式化后的字符串，如 "1.5 GB/s"
 */
export function formatBytesPerSecond(bytes: number): string {
  return `${formatBytes(bytes)}/s`
}

/**
 * 格式化字节速率为可读单位（支持自定义精度配置）
 * @param bytes 字节速率
 * @param config 精度配置
 * @returns 格式化后的字符串，如 "1.5 GB/s"
 */
export function formatBytesPerSecondWithConfig(bytes: number, config?: ByteDecimalsConfig): string {
  return `${formatBytesWithConfig(bytes, config)}/s`
}

/**
 * 格式化运行时间
 * @param seconds 秒数
 * @returns 格式化后的字符串，如 "2 天 3 小时 15 分钟"
 */
export function formatUptime(seconds: number): string {
  if (!seconds || seconds <= 0)
    return '0 秒'

  const parts: string[] = []
  let remaining = seconds

  for (const { value, label } of TIME_UNITS) {
    const amount = Math.floor(remaining / value)
    if (amount > 0) {
      parts.push(`${amount} ${label}`)
      remaining %= value
    }
  }

  return parts.length > 0 ? parts.join(' ') : '0 秒'
}

/**
 * 格式化运行时间（支持自定义精度）
 * @param seconds 秒数
 * @param format 精度格式：'day' | 'hour' | 'minute' | 'second'
 * - 'day': 只显示天（如 "2 天"），不满一天时显示"不足 1 天"
 * - 'hour': 显示天和小时（如 "2 天 3 小时"），不满一小时时显示"不足 1 小时"
 * - 'minute': 显示天、小时、分钟（如 "2 天 3 小时 15 分钟"），不满一分钟时显示"不足 1 分钟"
 * - 'second': 显示天、小时、分钟、秒（如 "2 天 3 小时 15 分钟 30 秒"）
 * @returns 格式化后的字符串
 */
export function formatUptimeWithFormat(seconds: number, format: UptimeFormat = 'day'): string {
  if (!seconds || seconds <= 0)
    return '0 秒'

  // 根据格式确定最大单位索引（从天开始）
  const formatMaxUnitIndexMap: Record<UptimeFormat, number> = {
    day: 0, // 只到天
    hour: 1, // 到小时
    minute: 2, // 到分钟
    second: 3, // 到秒
  }

  const maxUnitIndex = formatMaxUnitIndexMap[format]
  const parts: string[] = []
  let remaining = seconds

  for (let i = 0; i < TIME_UNITS.length; i++) {
    const unit = TIME_UNITS[i]
    if (!unit)
      continue
    const { value, label } = unit
    const amount = Math.floor(remaining / value)
    if (amount > 0) {
      parts.push(`${amount} ${label}`)
      remaining %= value
    }
    // 达到最大单位索引时停止
    if (i >= maxUnitIndex) {
      break
    }
  }

  // 如果没有任何单位有值，显示"不足 1 X"
  if (parts.length === 0) {
    const fallbackUnit = TIME_UNITS[maxUnitIndex]
    const fallbackLabel = fallbackUnit?.label ?? '秒'
    return `不足 1 ${fallbackLabel}`
  }

  return parts.join(' ')
}

/**
 * 计算占用百分比
 * @param used 已使用量
 * @param total 总量
 * @returns 百分比（0-100）
 */
export function calcPercentage(used: number, total: number): number {
  if (total === 0)
    return 0
  return (used / total) * 100
}

/** 状态阈值配置 */
const STATUS_THRESHOLDS = {
  success: 60,
  warning: 80,
} as const

/**
 * 根据占用百分比返回状态
 * @param percentage 百分比
 * @returns 状态类型
 */
export function getStatus(percentage: number): 'success' | 'warning' | 'error' {
  if (percentage < STATUS_THRESHOLDS.success)
    return 'success'
  if (percentage < STATUS_THRESHOLDS.warning)
    return 'warning'
  return 'error'
}

function parseValidTimestampMs(timestamp: string | Date | null | undefined): number | null {
  if (!timestamp)
    return null
  const date = dayjs(timestamp)
  if (!date.isValid() || date.year() <= 1970)
    return null
  return date.valueOf()
}

/**
 * 格式化时间戳为可读日期时间（过滤 Go 零值时间 `0001-01-01`）
 * @param timestamp 时间戳字符串或 Date 对象
 * @returns 格式化后的字符串，如 "2024-01-15 14:30:00"
 */
export function formatDateTime(timestamp: string | Date | null | undefined, format = 'YYYY-MM-DD HH:mm:ss'): string {
  const ms = parseValidTimestampMs(timestamp)
  if (ms === null)
    return '-'

  return dayjs(ms).format(format)
}

/**
 * 格式化流量计费/统计方向策略说明
 */
export function formatTrafficLimitPolicy(type?: string): string {
  switch (type) {
    case 'up':
      return '仅统计上行'
    case 'down':
      return '仅统计下行'
    case 'max':
      return '取单向最大值'
    case 'min':
      return '取单向最小值'
    case 'sum':
    default:
      return '双向合计'
  }
}

/**
 * 格式化下次流量周期重置倒计时（过滤 Go 零值或无效时间）
 */
export function formatTrafficCycleCountdown(
  cycleEnd?: string | null,
  nowMs = Date.now(),
): string | null {
  const endMs = parseValidTimestampMs(cycleEnd)
  if (endMs === null)
    return null

  const remainingMs = endMs - nowMs
  if (remainingMs <= 0)
    return '即将重置'

  const hours = Math.ceil(remainingMs / 3_600_000)
  if (hours < 48)
    return `距重置 ${Math.max(1, hours)} 小时`

  const days = Math.ceil(remainingMs / 86_400_000)
  return `距重置 ${days} 天`
}

/**
 * 计算当前流量统计周期已推进百分比（0-100）
 */
export function computeTrafficCycleProgress(
  cycleStart?: string | null,
  cycleEnd?: string | null,
  nowMs = Date.now(),
): number | null {
  const startMs = parseValidTimestampMs(cycleStart)
  const endMs = parseValidTimestampMs(cycleEnd)
  if (startMs === null || endMs === null || endMs <= startMs)
    return null

  const raw = ((nowMs - startMs) / (endMs - startMs)) * 100
  return Math.min(100, Math.max(0, Math.round(raw * 10) / 10))
}

function formatMonthDayInTimeZone(ms: number, timeZone?: string | null): string {
  const tz = typeof timeZone === 'string' ? timeZone.trim() : ''
  if (tz) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(ms)
      const month = parts.find(part => part.type === 'month')?.value
      const day = parts.find(part => part.type === 'day')?.value
      if (month && day)
        return `${month}/${day}`
    }
    catch {
      // Fall back to local timezone when server timezone string is unrecognized.
    }
  }
  return dayjs(ms).format('MM/DD')
}

/**
 * 格式化 Komari 1.6.2+ / 1.7.0+ 流量周期标签（服务端账本配置 + 运行期周期区间/校准状态，遵循节点或站点账本时区）
 */
export function formatTrafficCycleLabel(
  mode?: string,
  resetDay?: number,
  cycleStart?: string | null,
  cycleEnd?: string | null,
  calibrated?: boolean,
  timeZone?: string | null,
  fixedDays?: number,
): string | null {
  let base: string | null = null
  if (mode === 'monthly') {
    base = typeof resetDay === 'number' && Number.isInteger(resetDay) && resetDay >= 1 && resetDay <= 31
      ? `月度周期 · 每月 ${resetDay} 日重置`
      : '月度周期'
  }
  else if (mode === 'fixed_days') {
    base = typeof fixedDays === 'number' && Number.isInteger(fixedDays) && fixedDays > 0
      ? `固定 ${fixedDays} 天周期`
      : '固定天数周期'
  }
  else if (mode === 'manual') {
    base = '手动结算周期'
  }
  else if (calibrated) {
    base = '流量账本'
  }
  else {
    return null
  }

  const startMs = parseValidTimestampMs(cycleStart)
  const endMs = parseValidTimestampMs(cycleEnd)
  const startText = startMs !== null ? formatMonthDayInTimeZone(startMs, timeZone) : '-'
  const endText = endMs !== null ? formatMonthDayInTimeZone(endMs, timeZone) : '-'
  const windowText = startText !== '-' && endText !== '-' ? `（${startText}–${endText}）` : ''
  const calibratedText = calibrated ? ' · 已校准' : ''
  return `${base}${windowText}${calibratedText}`
}

/**
 * 格式化 Komari 1.6.2+ 流量周期短徽章文案
 */
export function formatTrafficCycleShortBadge(mode?: string): string | null {
  if (!mode || mode === 'agent')
    return null
  if (mode === 'monthly')
    return '月周期'
  if (mode === 'fixed_days')
    return '固定周期'
  if (mode === 'manual')
    return '手动周期'
  return null
}

/**
 * 估算当前流量账本周期的消耗速率与周期末预计使用占比（仅在周期推进 >= 5% 时返回）
 */
export function computeTrafficBurnForecast(
  usedPercent: number,
  cycleProgress: number | null,
): { projectedPercent: number, level: 'ok' | 'warn' | 'danger', label: string } | null {
  if (
    cycleProgress === null
    || !Number.isFinite(usedPercent)
    || !Number.isFinite(cycleProgress)
    || cycleProgress < 5
    || usedPercent <= 0
  ) {
    return null
  }
  const projected = Math.round((usedPercent / cycleProgress) * 1000) / 10
  const level: 'ok' | 'warn' | 'danger' = projected >= 100
    ? 'danger'
    : projected >= 85
      ? 'warn'
      : 'ok'
  const label = projected >= 100
    ? `预计超额至 ${Math.min(999, Math.round(projected))}%`
    : `预计周期末 ${projected.toFixed(0)}%`
  return { projectedPercent: projected, level, label }
}

/**
 * 严格校验 URL 安全性：仅放行相对路径（拒绝协议相对 `//` 与 `/\`）及 `http:` / `https:`。
 */
export function sanitizeSafeUrl(value: string, fallback = ''): string {
  const trimmed = value.trim()
  if (!trimmed)
    return fallback
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i)
    if (code <= 31 || code === 127)
      return fallback
  }
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//') && !trimmed.startsWith('/\\')
      ? trimmed
      : fallback
  }
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
      ? trimmed
      : fallback
  }
  catch {
    return fallback
  }
}

const HTML_ESCAPE_PATTERN = /[&<>"']/g

const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  '\'': '&#39;',
}

/**
 * 转义纯文本中的 HTML 特殊字符，用于 ECharts 等原始 HTML tooltip 格式化器。
 */
export function escapeHtmlText(text: string): string {
  return String(text ?? '').replace(HTML_ESCAPE_PATTERN, ch => HTML_ESCAPE_MAP[ch] ?? ch)
}

export interface SearchableNodeFields {
  name?: string | null
  region?: string | null
  os?: string | null
  cpu_name?: string | null
  group?: string | null
  tags?: string | null
  remark?: string | null
  public_remark?: string | null
}

/**
 * 双壳统一的节点搜索匹配（对可空字段做安全防空，覆盖名称、地域、系统、CPU、分组、标签与备注）。
 */
export function isNodeMatchSearch(node: SearchableNodeFields, query: string): boolean {
  const keyword = query.trim().toLowerCase()
  if (!keyword)
    return true
  return [
    node.name,
    node.region,
    node.os,
    node.cpu_name,
    node.group,
    node.tags,
    node.remark,
    node.public_remark,
  ].some(field => typeof field === 'string' && field.toLowerCase().includes(keyword))
  || (typeof node.region === 'string' && node.region.trim().length > 0 && isRegionMatch(node.region, keyword))
}
