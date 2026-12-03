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
const DEFAULT_MANIFEST_SHORT_NAME = 'Komari'
const DEFAULT_MANIFEST_DESCRIPTION = 'A live network telemetry observatory powered by Komari Monitor.'
const DEFAULT_MASKABLE_BACKDROP = '#faf9f5'

let currentManifestBlobUrl: string | null = null
let activeSyncRunId = 0
let lastAppliedSignature = ''
let cachedIconSignature = ''
let cachedIconResult: { icons: ManifestIconEntry[], appleTouchHref: string, isBundledDefault: boolean } | null = null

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

function loadHtmlImage(src: string, useCors: boolean): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    if (useCors)
      img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error(`Failed to decode icon: ${src}`))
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
    const naturalWidth = img.naturalWidth || size
    const naturalHeight = img.naturalHeight || size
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

async function resolveSiteIcons(brandLogoUrl: string): Promise<{ icons: ManifestIconEntry[], appleTouchHref: string, isBundledDefault: boolean }> {
  const normalizedUrl = new URL(brandLogoUrl || '/favicon.ico', location.origin).href
  const isDefaultFaviconEndpoint = new URL(normalizedUrl).pathname === '/favicon.ico'
  const cacheKey = normalizedUrl
  if (cachedIconSignature === cacheKey && cachedIconResult)
    return cachedIconResult

  let customObjectUrl: string | null = null
  try {
    let imageSource = normalizedUrl
    let isSameOriginBlob = false

    if (isDefaultFaviconEndpoint) {
      const response = await fetch(normalizedUrl, { cache: 'no-cache' })
      if (!response.ok) {
        const bundled = {
          icons: buildBundledIcons(),
          appleTouchHref: new URL('/icons/pwa-192.png', location.origin).href,
          isBundledDefault: true,
        }
        cachedIconSignature = cacheKey
        cachedIconResult = bundled
        return bundled
      }
      const buffer = await response.arrayBuffer()
      const fingerprint = computeByteFingerprint(new Uint8Array(buffer))
      if (fingerprint && __BUNDLED_FAVICON_FINGERPRINT__ && fingerprint === __BUNDLED_FAVICON_FINGERPRINT__) {
        const bundled = {
          icons: buildBundledIcons(),
          appleTouchHref: new URL('/icons/pwa-192.png', location.origin).href,
          isBundledDefault: true,
        }
        cachedIconSignature = cacheKey
        cachedIconResult = bundled
        return bundled
      }

      const contentType = response.headers.get('content-type') || 'image/x-icon'
      const blob = new Blob([buffer], { type: contentType })
      customObjectUrl = URL.createObjectURL(blob)
      imageSource = customObjectUrl
      isSameOriginBlob = true
    }

    const useCors = !isSameOriginBlob && new URL(normalizedUrl).origin !== location.origin
    const img = await loadHtmlImage(imageSource, useCors)
    const [png192, png512, maskable192, maskable512] = await Promise.all([
      rasterizeIconToPngDataUrl(img, 192),
      rasterizeIconToPngDataUrl(img, 512),
      rasterizeIconToPngDataUrl(img, 192, { paddingRatio: 0.14, backgroundColor: DEFAULT_MASKABLE_BACKDROP }),
      rasterizeIconToPngDataUrl(img, 512, { paddingRatio: 0.14, backgroundColor: DEFAULT_MASKABLE_BACKDROP }),
    ])

    if (png192 && png512) {
      const customIcons: ManifestIconEntry[] = [
        { src: png192, sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: png512, sizes: '512x512', type: 'image/png', purpose: 'any' },
      ]
      if (maskable192)
        customIcons.push({ src: maskable192, sizes: '192x192', type: 'image/png', purpose: 'maskable' })
      if (maskable512)
        customIcons.push({ src: maskable512, sizes: '512x512', type: 'image/png', purpose: 'maskable' })

      const resolved = { icons: customIcons, appleTouchHref: png192, isBundledDefault: false }
      cachedIconSignature = cacheKey
      cachedIconResult = resolved
      return resolved
    }
  }
  catch {
    // Fall back to direct icon URL when canvas readback or custom image fetch cannot be rasterized.
  }
  finally {
    if (customObjectUrl)
      URL.revokeObjectURL(customObjectUrl)
  }

  if (!isDefaultFaviconEndpoint) {
    const fallback = {
      icons: [{ src: normalizedUrl, sizes: 'any', purpose: 'any' }],
      appleTouchHref: normalizedUrl,
      isBundledDefault: false,
    }
    cachedIconSignature = cacheKey
    cachedIconResult = fallback
    return fallback
  }

  const defaultResult = {
    icons: buildBundledIcons(),
    appleTouchHref: new URL('/icons/pwa-192.png', location.origin).href,
    isBundledDefault: true,
  }
  cachedIconSignature = cacheKey
  cachedIconResult = defaultResult
  return defaultResult
}

function updateAppleTouchIcon(href: string): void {
  const link = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]')
  if (!link)
    return
  if (link.href !== href)
    link.href = href
}

export async function syncPwaIdentity(options: PwaIdentityOptions): Promise<void> {
  if (typeof document === 'undefined' || typeof location === 'undefined')
    return

  const runId = ++activeSyncRunId
  const iconState = await resolveSiteIcons(options.brandLogoUrl)
  if (runId !== activeSyncRunId)
    return

  updateAppleTouchIcon(iconState.appleTouchHref)

  const resolvedName = options.brandName || DEFAULT_MANIFEST_NAME
  const resolvedShortName = options.brandShortName || options.brandName || DEFAULT_MANIFEST_SHORT_NAME
  const resolvedDescription = options.description || DEFAULT_MANIFEST_DESCRIPTION
  const manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')

  if (
    iconState.isBundledDefault
    && resolvedName === DEFAULT_MANIFEST_NAME
    && resolvedShortName === DEFAULT_MANIFEST_SHORT_NAME
    && resolvedDescription === DEFAULT_MANIFEST_DESCRIPTION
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
  if (currentManifestBlobUrl) {
    URL.revokeObjectURL(currentManifestBlobUrl)
    currentManifestBlobUrl = null
  }
}
