export interface PwaIdentityOptions {
  brandName: string
  brandShortName: string
  description: string
  brandLogoUrl: string
  themeColor: string
  backgroundColor: string
}

interface ManifestIconEntry {
  src: string
  sizes: string
  type?: string
  purpose?: string
}

const BUNDLED_ICON_SIZES = [44, 55, 66, 88, 176, 192, 256, 512] as const
const DEFAULT_MANIFEST_NAME = 'Komari Network Observatory'
const DEFAULT_BRAND_NAMES = new Set(['Komari Monitor', DEFAULT_MANIFEST_NAME])
const DEFAULT_MANIFEST_SHORT_NAME = 'Komari'
const DEFAULT_MANIFEST_DESCRIPTION = 'A live network telemetry observatory powered by Komari Monitor.'
const DEFAULT_MASKABLE_BACKDROP = '#faf9f5'

interface ResolvedIconState {
  icons: ManifestIconEntry[]
  appleTouchHref: string
  tabIconHref: string | null
  isBundledDefault: boolean
}

let currentManifestBlobUrl: string | null = null
let activeSyncRunId = 0
let lastAppliedSignature = ''
let cachedIconSignature = ''
let cachedIconResult: ResolvedIconState | null = null
let lastAppliedTabIconHref = ''

export function computeByteFingerprint(bytes: Uint8Array): string {
  let h1 = 0x811C9DC5
  let h2 = 0x9E3779B9
  for (let i = 0; i < bytes.length; i++) {
    const byte = bytes[i]!
    h1 ^= byte
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= byte ^ (i & 0xFF)
    h2 = Math.imul(h2, 0x85EBCA6B)
  }
  return `${bytes.length}:${(h1 >>> 0).toString(16).padStart(8, '0')}:${(h2 >>> 0).toString(16).padStart(8, '0')}`
}

function buildBundledIcons(): ManifestIconEntry[] {
  const origin = location.origin
  return [
    ...BUNDLED_ICON_SIZES.map(size => ({
      src: new URL(`/icons/pwa-${size}.png`, origin).href,
      sizes: `${size}x${size}`,
      type: 'image/png',
      purpose: 'any',
    })),
    ...[192, 512].map(size => ({
      src: new URL(`/icons/pwa-maskable-${size}.png`, origin).href,
      sizes: `${size}x${size}`,
      type: 'image/png',
      purpose: 'maskable',
    })),
  ]
}

function loadHtmlImage(src: string, useCors: boolean, timeoutMs = 6_000): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    let settled = false
    const timer = window.setTimeout(() => {
      if (settled)
        return
      settled = true
      img.onload = null
      img.onerror = null
      reject(new Error(`Timed out decoding icon: ${src}`))
    }, timeoutMs)
    const cleanup = () => {
      window.clearTimeout(timer)
      img.onload = null
      img.onerror = null
    }
    if (useCors)
      img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.onload = () => {
      if (settled)
        return
      settled = true
      cleanup()
      resolve(img)
    }
    img.onerror = () => {
      if (settled)
        return
      settled = true
      cleanup()
      reject(new Error(`Failed to decode icon: ${src}`))
    }
    img.src = src
  })
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string')
        resolve(reader.result)
      else
        reject(new Error('Failed to read blob as data URL'))
    }
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read blob as data URL'))
    reader.readAsDataURL(blob)
  })
}

async function rasterizeIconToPngDataUrl(
  img: HTMLImageElement,
  size: number,
  options: { paddingRatio?: number, backgroundColor?: string } = {},
): Promise<string | null> {
  try {
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (!ctx)
      return null

    if (options.backgroundColor) {
      ctx.fillStyle = options.backgroundColor
      ctx.fillRect(0, 0, size, size)
    }

    const padding = size * (options.paddingRatio ?? 0)
    const box = size - padding * 2
    const naturalWidth = img.naturalWidth || 512
    const naturalHeight = img.naturalHeight || 512
    const scale = Math.min(box / naturalWidth, box / naturalHeight)
    const drawWidth = naturalWidth * scale
    const drawHeight = naturalHeight * scale
    const dx = (size - drawWidth) / 2
    const dy = (size - drawHeight) / 2

    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, dx, dy, drawWidth, drawHeight)

    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
    if (!blob)
      return null
    return await blobToDataUrl(blob)
  }
  catch {
    return null
  }
}

function inferIconMimeType(url: string): string | undefined {
  try {
    const pathname = new URL(url, location.origin).pathname.toLowerCase()
    if (pathname.endsWith('.svg'))
      return 'image/svg+xml'
    if (pathname.endsWith('.png'))
      return 'image/png'
    if (pathname.endsWith('.webp'))
      return 'image/webp'
    if (pathname.endsWith('.jpg') || pathname.endsWith('.jpeg'))
      return 'image/jpeg'
    if (pathname.endsWith('.ico'))
      return 'image/x-icon'
  }
  catch {
    return undefined
  }
  return undefined
}

function detectCustomHeadIconUrl(defaultFaviconHref: string): string | null {
  if (typeof document === 'undefined')
    return null
  const links = document.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]:not([data-lnl-managed])')
  for (const link of links) {
    const rawHref = link.getAttribute('href')?.trim()
    if (!rawHref)
      continue
    try {
      const resolved = new URL(rawHref, location.origin).href
      if (resolved !== defaultFaviconHref && resolved !== lastAppliedTabIconHref)
        return resolved
    }
    catch {
      continue
    }
  }
  return null
}

function buildDirectManifestIcons(url: string, img?: HTMLImageElement): ManifestIconEntry[] {
  const type = inferIconMimeType(url)
  const baseEntry = (sizes: string): ManifestIconEntry => ({
    src: url,
    sizes,
    ...(type ? { type } : {}),
    purpose: 'any',
  })

  if (type === 'image/svg+xml') {
    return [baseEntry('any'), baseEntry('192x192'), baseEntry('512x512')]
  }

  const width = img?.naturalWidth || 0
  const height = img?.naturalHeight || 0
  const entries: ManifestIconEntry[] = []
  if (width > 0 && height > 0) {
    entries.push(baseEntry(`${width}x${height}`))
    if (width >= 144 && height >= 144 && (width !== 192 || height !== 192))
      entries.push(baseEntry('192x192'))
    if (width >= 384 && height >= 384 && (width !== 512 || height !== 512))
      entries.push(baseEntry('512x512'))
  }
  else {
    entries.push(baseEntry('192x192'), baseEntry('512x512'))
  }
  entries.push(baseEntry('any'))
  return entries
}

async function rasterizeLoadedImage(img: HTMLImageElement, maskableBg = DEFAULT_MASKABLE_BACKDROP): Promise<ManifestIconEntry[] | null> {
  const [png192, png512, maskable192, maskable512] = await Promise.all([
    rasterizeIconToPngDataUrl(img, 192),
    rasterizeIconToPngDataUrl(img, 512),
    rasterizeIconToPngDataUrl(img, 192, { paddingRatio: 0.14, backgroundColor: maskableBg }),
    rasterizeIconToPngDataUrl(img, 512, { paddingRatio: 0.14, backgroundColor: maskableBg }),
  ])
  if (!png192 || !png512)
    return null
  const customIcons: ManifestIconEntry[] = [
    { src: png192, sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: png512, sizes: '512x512', type: 'image/png', purpose: 'any' },
  ]
  if (maskable192)
    customIcons.push({ src: maskable192, sizes: '192x192', type: 'image/png', purpose: 'maskable' })
  if (maskable512)
    customIcons.push({ src: maskable512, sizes: '512x512', type: 'image/png', purpose: 'maskable' })
  return customIcons
}

async function resolveDefaultFaviconCandidate(defaultFaviconHref: string, maskableBg: string): Promise<ResolvedIconState | null> {
  let customObjectUrl: string | null = null
  const controller = new AbortController()
  const timeoutId = window.setTimeout(() => controller.abort(), 6000)
  try {
    const response = await fetch(defaultFaviconHref, { cache: 'default', signal: controller.signal })
    if (!response.ok)
      return null

    const buffer = await response.arrayBuffer()
    const fingerprint = computeByteFingerprint(new Uint8Array(buffer))
    if (fingerprint && __BUNDLED_FAVICON_FINGERPRINT__ && fingerprint === __BUNDLED_FAVICON_FINGERPRINT__) {
      return {
        icons: buildBundledIcons(),
        appleTouchHref: new URL('/icons/pwa-192.png', location.origin).href,
        tabIconHref: null,
        isBundledDefault: true,
      }
    }

    const contentType = response.headers.get('content-type') || 'image/x-icon'
    const blob = new Blob([buffer], { type: contentType })
    customObjectUrl = URL.createObjectURL(blob)
    const img = await loadHtmlImage(customObjectUrl, false)
    const customIcons = await rasterizeLoadedImage(img, maskableBg)
    if (customIcons) {
      const maskable192 = customIcons.find(entry => entry.purpose === 'maskable' && entry.sizes === '192x192')
      return {
        icons: customIcons,
        appleTouchHref: maskable192?.src ?? customIcons[0]!.src,
        tabIconHref: null,
        isBundledDefault: false,
      }
    }

    return {
      icons: buildDirectManifestIcons(defaultFaviconHref, img),
      appleTouchHref: defaultFaviconHref,
      tabIconHref: null,
      isBundledDefault: false,
    }
  }
  catch {
    return null
  }
  finally {
    window.clearTimeout(timeoutId)
    if (customObjectUrl)
      URL.revokeObjectURL(customObjectUrl)
  }
}

async function resolveCustomUrlCandidate(url: string, syncTabIcon: boolean, maskableBg: string): Promise<ResolvedIconState | null> {
  const isCrossOrigin = new URL(url).origin !== location.origin
  try {
    const img = await loadHtmlImage(url, isCrossOrigin)
    const customIcons = await rasterizeLoadedImage(img, maskableBg)
    if (customIcons) {
      const maskable192 = customIcons.find(entry => entry.purpose === 'maskable' && entry.sizes === '192x192')
      return {
        icons: customIcons,
        appleTouchHref: maskable192?.src ?? customIcons[0]!.src,
        tabIconHref: syncTabIcon ? url : null,
        isBundledDefault: false,
      }
    }
    return {
      icons: buildDirectManifestIcons(url, img),
      appleTouchHref: url,
      tabIconHref: syncTabIcon ? url : null,
      isBundledDefault: false,
    }
  }
  catch {
    if (!isCrossOrigin)
      return null
    // Third-party image host without CORS headers: probe reachability without CORS
    // before emitting concrete image dimensions so Chrome still honors the icon.
    try {
      const probeImg = await loadHtmlImage(url, false)
      return {
        icons: buildDirectManifestIcons(url, probeImg),
        appleTouchHref: url,
        tabIconHref: syncTabIcon ? url : null,
        isBundledDefault: false,
      }
    }
    catch {
      return null
    }
  }
}

async function resolveSiteIcons(brandLogoUrl: string, maskableBg: string): Promise<ResolvedIconState> {
  const defaultFaviconHref = new URL('/favicon.ico', location.origin).href
  const normalizedUrl = new URL(brandLogoUrl || '/favicon.ico', location.origin).href
  const hasExplicitBrandLogo = normalizedUrl !== defaultFaviconHref
  const customHeadIconUrl = detectCustomHeadIconUrl(defaultFaviconHref)
  const cacheKey = `${normalizedUrl}|${customHeadIconUrl ?? ''}|${maskableBg}`
  if (cachedIconSignature === cacheKey && cachedIconResult)
    return cachedIconResult

  let resolved: ResolvedIconState | null = null
  if (hasExplicitBrandLogo)
    resolved = await resolveCustomUrlCandidate(normalizedUrl, true, maskableBg)

  if (!resolved && customHeadIconUrl)
    resolved = await resolveCustomUrlCandidate(customHeadIconUrl, false, maskableBg)

  if (!resolved)
    resolved = await resolveDefaultFaviconCandidate(defaultFaviconHref, maskableBg)

  if (!resolved) {
    resolved = {
      icons: buildBundledIcons(),
      appleTouchHref: new URL('/icons/pwa-192.png', location.origin).href,
      tabIconHref: null,
      isBundledDefault: true,
    }
  }

  cachedIconSignature = cacheKey
  cachedIconResult = resolved
  return resolved
}

function updateAppleTouchIcon(href: string): void {
  const link = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]')
  if (!link)
    return
  if (link.href !== href)
    link.href = href
}

function updateTabFavicon(tabIconHref: string | null): void {
  const defaultHref = new URL('/favicon.ico', location.origin).href
  const targetHref = tabIconHref || defaultHref
  const links = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]'))
  const managedLink = links.find(link => link.dataset.lnlManaged === 'icon')
    ?? links.find((link) => {
      try {
        const href = new URL(link.getAttribute('href') || '', location.origin).href
        return href === defaultHref || href === lastAppliedTabIconHref
      }
      catch {
        return false
      }
    })
  if (!managedLink)
    return
  managedLink.dataset.lnlManaged = 'icon'
  if (managedLink.href !== targetHref)
    managedLink.href = targetHref
  lastAppliedTabIconHref = targetHref
}

export async function syncPwaIdentity(options: PwaIdentityOptions): Promise<void> {
  if (typeof document === 'undefined' || typeof location === 'undefined')
    return

  const runId = ++activeSyncRunId
  const maskableBg = options.backgroundColor || DEFAULT_MASKABLE_BACKDROP
  const iconState = await resolveSiteIcons(options.brandLogoUrl, maskableBg)
  if (runId !== activeSyncRunId)
    return

  updateAppleTouchIcon(iconState.appleTouchHref)
  updateTabFavicon(iconState.tabIconHref)

  const resolvedName = options.brandName || DEFAULT_MANIFEST_NAME
  const resolvedShortName = options.brandShortName || options.brandName || DEFAULT_MANIFEST_SHORT_NAME
  const resolvedDescription = options.description || DEFAULT_MANIFEST_DESCRIPTION
  const manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')

  const isDefaultDescription = resolvedDescription === DEFAULT_MANIFEST_DESCRIPTION
    || resolvedDescription === `${resolvedName} 的实时状态、资源占用与网络质量。`

  if (
    iconState.isBundledDefault
    && DEFAULT_BRAND_NAMES.has(resolvedName)
    && (resolvedShortName === DEFAULT_MANIFEST_SHORT_NAME || DEFAULT_BRAND_NAMES.has(resolvedShortName))
    && isDefaultDescription
    && (options.themeColor || '').toLowerCase() === '#04100d'
  ) {
    const staticManifestHref = new URL('/manifest.webmanifest', location.origin).href
    if (manifestLink && manifestLink.href !== staticManifestHref)
      manifestLink.href = staticManifestHref
    if (currentManifestBlobUrl) {
      URL.revokeObjectURL(currentManifestBlobUrl)
      currentManifestBlobUrl = null
    }
    lastAppliedSignature = 'static-default-manifest'
    return
  }

  const originRoot = new URL('/', location.origin).href
  const manifestPayload = {
    id: originRoot,
    name: resolvedName,
    short_name: resolvedShortName,
    description: resolvedDescription,
    lang: document.documentElement.lang || 'zh-CN',
    dir: 'ltr',
    start_url: originRoot,
    scope: originRoot,
    display: 'standalone',
    orientation: 'any',
    background_color: options.backgroundColor,
    theme_color: options.themeColor,
    categories: ['utilities', 'productivity'],
    prefer_related_applications: false,
    icons: iconState.icons,
  }

  const serialized = JSON.stringify(manifestPayload)
  if (serialized === lastAppliedSignature)
    return

  const blob = new Blob([serialized], { type: 'application/manifest+json' })
  const nextBlobUrl = URL.createObjectURL(blob)
  if (!manifestLink) {
    URL.revokeObjectURL(nextBlobUrl)
    return
  }

  const previousBlobUrl = currentManifestBlobUrl
  currentManifestBlobUrl = nextBlobUrl
  lastAppliedSignature = serialized
  manifestLink.href = nextBlobUrl
  if (previousBlobUrl)
    URL.revokeObjectURL(previousBlobUrl)
}

export function cleanupPwaIdentity(): void {
  activeSyncRunId += 1
  lastAppliedSignature = ''
  if (currentManifestBlobUrl) {
    URL.revokeObjectURL(currentManifestBlobUrl)
    currentManifestBlobUrl = null
  }
  const manifestLink = typeof document !== 'undefined'
    ? document.querySelector<HTMLLinkElement>('link[rel="manifest"]')
    : null
  if (manifestLink && manifestLink.href.startsWith('blob:')) {
    manifestLink.setAttribute('href', '/manifest.webmanifest')
  }
}
