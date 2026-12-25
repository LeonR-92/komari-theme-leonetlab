import type { Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'

const themeManifest = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../komari-theme.json'), 'utf8')) as { version: string }
const introSessionKey = `komari-observatory:intro:${themeManifest.version}`
const bootRecoveryKey = `komari-observatory:boot-recovery:${themeManifest.version}`
const introEnabledCacheKey = 'komari-observatory:intro-enabled:v1'

async function emulateStandaloneDisplayMode(page: Page) {
  await page.addInitScript(() => {
    const nativeMatchMedia = window.matchMedia.bind(window)
    window.matchMedia = ((query: string) => {
      if (query === '(display-mode: standalone)') {
        return {
          matches: true,
          media: query,
          onchange: null,
          addListener: () => {},
          removeListener: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => true,
        } as MediaQueryList
      }
      return nativeMatchMedia(query)
    }) as typeof window.matchMedia
  })
}

test.beforeEach(async ({ page }, testInfo) => {
  if (testInfo.title.includes('applies the managed palette to the intro'))
    return
  await page.addInitScript((key) => {
    sessionStorage.setItem(key, 'seen')
  }, introSessionKey)
})

test('recovers once when the desktop entry asset is replaced by stale HTML', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'One deterministic desktop engine covers pre-mount recovery.')
  let entryRequests = 0

  await page.addInitScript(() => {
    const increment = (key: string) => sessionStorage.setItem(key, String(Number(sessionStorage.getItem(key) || 0) + 1))
    const originalDelete = CacheStorage.prototype.delete
    CacheStorage.prototype.delete = function (...args) {
      increment('__lnl_boot_cache_deletes')
      return originalDelete.apply(this, args)
    }
    const originalUnregister = ServiceWorkerRegistration.prototype.unregister
    ServiceWorkerRegistration.prototype.unregister = function (...args) {
      increment('__lnl_boot_unregisters')
      return originalUnregister.apply(this, args)
    }
  })

  await page.route('**/assets/index-*.js', async (route) => {
    if (route.request().resourceType() !== 'script') {
      await route.continue()
      return
    }
    entryRequests += 1
    if (entryRequests === 1) {
      await route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: '<!doctype html><title>stale theme response</title>',
      })
      return
    }
    await route.continue()
  })

  await page.goto('/')
  await expect(page.getByText('Tokyo Fixture', { exact: true }).first()).toBeVisible({ timeout: 15_000 })
  expect(entryRequests).toBeGreaterThanOrEqual(2)
  await expect(page.locator('#lnl-boot-fallback')).toHaveCount(0)
  await expect.poll(() => page.evaluate(key => ({
    attempt: sessionStorage.getItem(key),
    cacheDeletes: Number(sessionStorage.getItem('__lnl_boot_cache_deletes') || 0),
    recoveryQuery: new URL(location.href).searchParams.has('__komari_boot_recovery'),
    unregisters: Number(sessionStorage.getItem('__lnl_boot_unregisters') || 0),
  }), bootRecoveryKey)).toEqual({ attempt: null, cacheDeletes: 0, recoveryQuery: false, unregisters: 0 })
})

test('applies compact, standard and hidden managed homepage layouts', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'One desktop engine covers the managed hero layout contract.')
  let layout: 'compact' | 'standard' | 'hidden' = 'compact'
  await page.route('**/api/public', async (route) => {
    const response = await route.fetch()
    const payload = await response.json() as { data?: { theme_settings?: Record<string, unknown> } }
    if (payload.data?.theme_settings)
      payload.data.theme_settings.homeHeroLayout = layout
    await route.fulfill({ response, json: payload })
  })

  await page.goto('/')
  const hero = page.locator('.lnl-dashboard-head')
  await expect(hero).toHaveClass(/is-compact/)
  const compactSize = Number.parseFloat(await hero.locator('h1').evaluate(element => getComputedStyle(element).fontSize))
  expect(compactSize).toBeLessThanOrEqual(52)

  layout = 'standard'
  await page.reload()
  await expect(hero).toHaveClass(/is-standard/)
  const standardSize = Number.parseFloat(await hero.locator('h1').evaluate(element => getComputedStyle(element).fontSize))
  expect(standardSize).toBeGreaterThan(compactSize)

  layout = 'hidden'
  await page.reload()
  await expect(hero).toHaveClass(/is-hidden/)
  await expect(hero.locator('.lnl-dashboard-copy')).toHaveCount(0)
  await expect(hero.locator('h1')).toHaveClass(/sr-only/)
  await expect(hero.locator('.lnl-dashboard-status')).toBeVisible()
})

test('renders the Komari 1.6.0 fixture without viewport overflow', async ({ page }, testInfo) => {
  const pageErrors: string[] = []
  const iconifyRequests: string[] = []
  page.on('pageerror', error => pageErrors.push(error.message))
  page.on('request', (request) => {
    if (request.url().includes('api.iconify.design'))
      iconifyRequests.push(request.url())
  })

  await page.goto('/')
  await expect(page.getByText('Tokyo Fixture', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('Frankfurt Fixture', { exact: true })).toBeVisible()

  const geometry = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }))
  expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.clientWidth + 1)
  expect(pageErrors).toEqual([])
  expect(iconifyRequests).toEqual([])

  const cards = page.locator('.node-card')
  const liveBadges = cards.locator('.lnl-node-live-state')
  await expect(liveBadges.first()).toHaveText(/在线 \d+天/)
  const badgeWidths = await liveBadges.evaluateAll(elements => elements.map(element => element.getBoundingClientRect().width))
  expect(Math.max(...badgeWidths) - Math.min(...badgeWidths)).toBeLessThanOrEqual(0.5)

  const lifecycleItems = cards.first().locator('.lnl-node-lifecycle-item')
  await expect(lifecycleItems).toHaveCount(3)
  const lifecycleGeometry = await lifecycleItems.evaluateAll(elements => elements.map((element) => {
    const htmlElement = element as HTMLElement
    return {
      width: htmlElement.getBoundingClientRect().width,
      contained: htmlElement.scrollWidth <= htmlElement.clientWidth + 1,
    }
  }))
  expect(lifecycleGeometry.every(item => item.contained)).toBe(true)
  expect(Math.max(...lifecycleGeometry.map(item => item.width)) - Math.min(...lifecycleGeometry.map(item => item.width))).toBeLessThanOrEqual(1)

  if (testInfo.project.name === 'chromium-desktop') {
    const viewportMatrix = [
      { width: 320, height: 568 },
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 820, height: 768 },
      { width: 844, height: 390 },
      { width: 1440, height: 900 },
      { width: 1920, height: 1080 },
    ]

    for (const viewport of viewportMatrix) {
      await page.setViewportSize(viewport)
      await page.reload()
      await expect(page.getByText('Tokyo Fixture', { exact: true }).first()).toBeVisible()
      const widths = await page.evaluate(() => ({
        client: document.documentElement.clientWidth,
        scroll: document.documentElement.scrollWidth,
      }))
      expect(widths.scroll, `${viewport.width}x${viewport.height} overflow`).toBeLessThanOrEqual(widths.client + 1)
    }
  }
})

test('keeps compact viewports in a two-column Ping probe grid', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Chromium mobile covers compact probe geometry and selection semantics.')

  for (const viewport of [{ width: 320, height: 720 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport)
    await page.goto('/')
    await page.getByRole('button', { name: /延迟.+查看 Tokyo Fixture Ping 详情/ }).click()
    const probes = page.locator('.lnl-ping-probe')
    await expect(probes).toHaveCount(3)
    // Wait for staggered probe entrance transforms to settle before reading row tops.
    await expect.poll(() => probes.evaluateAll(cards => cards.every(card => card.getAnimations().every(animation => animation.playState === 'finished')))).toBe(true)

    const geometry = await page.locator('.lnl-ping-probe-list').evaluate((list) => {
      const cards = [...list.querySelectorAll<HTMLElement>('.lnl-ping-probe')]
      return {
        overflow: list.scrollWidth - list.clientWidth,
        rows: new Set(cards.map(card => Math.round(card.getBoundingClientRect().top))).size,
        widths: cards.map(card => card.getBoundingClientRect().width),
        labels: cards.map(card => card.textContent || ''),
        protocols: cards.map(card => card.querySelector('.lnl-ping-probe-proto')?.textContent?.trim()),
      }
    })
    expect(geometry.overflow).toBeLessThanOrEqual(1)
    expect(geometry.rows).toBe(2)
    expect(Math.max(...geometry.widths) - Math.min(...geometry.widths)).toBeLessThanOrEqual(1)
    expect(geometry.labels.every(label => label.includes('ms') && label.includes('丢包'))).toBe(true)
    expect(geometry.protocols).toEqual(['ICMP', 'TCP', 'TCP'])
    expect(geometry.labels.every(label => !/JIT|P50|P99|σ/.test(label))).toBe(true)

    await expect(probes.first()).toHaveAttribute('aria-pressed', 'true')
    await probes.first().click()
    await expect(probes.first()).toHaveAttribute('aria-pressed', 'false')
    await page.getByRole('button', { name: '清空', exact: true }).click()
    await expect.poll(() => probes.evaluateAll(cards => cards.every(card => card.getAttribute('aria-pressed') === 'false'))).toBe(true)
    await page.getByRole('tab', { name: '6 小时', exact: true }).click()
    await expect.poll(() => probes.evaluateAll(cards => cards.every(card => card.getAttribute('aria-pressed') === 'false'))).toBe(true)
    await page.getByRole('button', { name: '全选', exact: true }).click()
    await expect.poll(() => probes.evaluateAll(cards => cards.every(card => card.getAttribute('aria-pressed') === 'true'))).toBe(true)
  }
})

test('persists visitor appearance overrides and restores managed defaults', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'One desktop engine covers appearance persistence and managed defaults.')
  await page.addInitScript(() => {
    localStorage.setItem('komari-observatory:palette', 'amber')
    localStorage.setItem('komari-observatory:palette:override', '1')
    localStorage.setItem('komari-observatory:cursor-style', 'native')
    localStorage.setItem('komari-observatory:cursor-style:override', '1')
  })
  await page.route('**/api/public', async (route) => {
    const response = await route.fetch()
    const payload = await response.json() as { data?: { theme_settings?: Record<string, unknown> } }
    if (payload.data?.theme_settings) {
      payload.data.theme_settings.defaultColorPalette = 'cobalt'
      payload.data.theme_settings.defaultCursorStyle = 'halo'
    }
    await route.fulfill({ response, json: payload })
  })

  await page.goto('/')
  await expect(page.getByText('Tokyo Fixture', { exact: true }).first()).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('data-palette', 'amber')
  await page.locator('[data-action="toggleAppearance"]').click()
  await expect(page.locator('[data-color-palette="amber"]')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('[data-cursor-style="native"]')).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: '恢复站点默认' }).click()
  await expect.poll(() => page.locator('html').getAttribute('data-palette')).toBe('cobalt')
  await expect(page.locator('[data-cursor-style="halo"]')).toHaveAttribute('aria-pressed', 'true')
  expect(await page.evaluate(() => localStorage.getItem('komari-observatory:palette:override'))).toBeNull()
  expect(await page.evaluate(() => localStorage.getItem('komari-observatory:cursor-style:override'))).toBeNull()
})

test('applies every palette in light and dark mode without semantic-state drift', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'One deterministic engine covers the palette token matrix.')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await expect(page.getByText('Tokyo Fixture', { exact: true }).first()).toBeVisible()
  await page.locator('[data-action="toggleAppearance"]').click()
  for (const palette of ['emerald', 'aurora', 'cobalt', 'amber', 'violet', 'crimson', 'glacier', 'graphite']) {
    await page.locator(`[data-color-palette="${palette}"]`).click()
    for (const mode of ['light', 'dark']) {
      await page.locator(`[data-theme-mode="${mode}"]`).click()
      await expect(page.locator('html')).toHaveAttribute('data-palette', palette)
      await expect.poll(() => page.locator('html').evaluate(root => root.classList.contains('dark'))).toBe(mode === 'dark')
      await expect(page.locator('.lnl-node-live-state').first()).toContainText('在线')
    }
  }
})

test('applies the managed palette to the intro and recolors the existing globe in place', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'One deterministic engine covers intro and WebGL palette inheritance.')
  await page.route('**/api/public', async (route) => {
    const response = await route.fetch()
    const payload = await response.json() as { data?: { theme_settings?: Record<string, unknown> } }
    if (payload.data?.theme_settings) {
      payload.data.theme_settings.introAnimationEnabled = true
      payload.data.theme_settings.defaultColorPalette = 'cobalt'
      payload.data.theme_settings.defaultThemeMode = 'dark'
    }
    await route.fulfill({ response, json: payload })
  })

  await page.goto('/')
  const intro = page.locator('.lnl-intro')
  await expect(intro).toBeVisible()
  await expect(intro).toHaveAttribute('data-intro-palette', 'cobalt')
  const introGlobe = page.locator('.node-earth-globe.is-intro')
  await expect(introGlobe).toHaveAttribute('data-globe-palette', 'cobalt')
  await expect(introGlobe).toHaveAttribute('data-globe-mode', 'dark')
  const canvas = await introGlobe.locator('canvas').elementHandle()
  expect(canvas).not.toBeNull()

  await page.getByRole('button', { name: '跳过' }).click()
  await expect(intro).toHaveCount(0, { timeout: 6_000 })
  const dashboardGlobe = page.locator('.node-earth-globe')
  await expect(dashboardGlobe).toHaveAttribute('data-globe-palette', 'cobalt')
  expect(await canvas?.evaluate(element => element === document.querySelector('.node-earth-globe canvas'))).toBe(true)

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.locator('[data-action="toggleAppearance"]').click()
  await page.locator('[data-color-palette="amber"]').click()
  await expect(dashboardGlobe).toHaveAttribute('data-globe-palette', 'amber')
  expect(await canvas?.evaluate(element => element === document.querySelector('.node-earth-globe canvas'))).toBe(true)
})

test('keeps native cursor mode free of pointer tracking listeners', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'Desktop fine-pointer mode covers cursor listener lifecycle.')
  await page.addInitScript(() => {
    localStorage.setItem('komari-observatory:cursor-style', 'native')
    localStorage.setItem('komari-observatory:cursor-style:override', '1')
    const originalAdd = window.addEventListener.bind(window)
    const originalRemove = window.removeEventListener.bind(window)
    const counts = { added: 0, removed: 0 }
    Object.defineProperty(window, '__cursorListenerCounts', { value: counts })
    window.addEventListener = ((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
      if (type === 'pointermove')
        counts.added += 1
      originalAdd(type, listener, options)
    }) as typeof window.addEventListener
    window.removeEventListener = ((type: string, listener: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions) => {
      if (type === 'pointermove')
        counts.removed += 1
      originalRemove(type, listener, options)
    }) as typeof window.removeEventListener
  })
  await page.goto('/')
  await expect(page.getByText('Tokyo Fixture', { exact: true }).first()).toBeVisible()
  const baseline = await page.evaluate(() => ({
    ...(window as Window & { __cursorListenerCounts: { added: number, removed: number } }).__cursorListenerCounts,
    customActive: document.documentElement.classList.contains('lnl-custom-cursor-active'),
  }))
  expect(baseline.customActive).toBe(false)
  await page.locator('[data-action="toggleAppearance"]').click()
  await page.locator('[data-cursor-style="halo"]').click()
  await expect.poll(() => page.evaluate(() => (window as Window & { __cursorListenerCounts: { added: number } }).__cursorListenerCounts.added)).toBe(baseline.added + 1)
  await page.locator('[data-cursor-style="native"]').click()
  await expect.poll(() => page.evaluate(() => (window as Window & { __cursorListenerCounts: { removed: number } }).__cursorListenerCounts.removed)).toBe(baseline.removed + 1)
})

test('synchronizes and persists the billing display period', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'One desktop engine covers the shared billing preference.')
  await page.goto('/')
  await expect(page.getByText('Tokyo Fixture', { exact: true }).first()).toBeVisible()
  const triggers = page.locator('.lnl-billing-trigger')
  const annualTrigger = page.locator('.node-card').filter({ hasText: 'Tokyo Fixture' }).locator('.lnl-billing-trigger')
  await expect(triggers.first()).toContainText('月付')
  await expect(annualTrigger).toContainText('$9.92')
  await annualTrigger.click()
  const menuItems = page.getByRole('menuitemradio')
  await expect(menuItems).toHaveText(['月付', '季付', '年付'])
  expect(await menuItems.evaluateAll(items => items.every(item => item.scrollWidth <= item.clientWidth + 1))).toBe(true)
  await expect(page.locator('.lnl-billing-menu')).not.toContainText('×')
  await page.getByRole('menuitemradio', { name: /季付/ }).click()
  await expect(triggers).toContainText(['季付', '季付', '季付', '季付'])
  await expect(annualTrigger).toContainText('$29.75')
  expect(await page.evaluate(() => localStorage.getItem('komari-observatory:billing-period'))).toContain('quarterly')
  // The chevron rotates back from 180deg while the menu closes; measuring bounds
  // mid-transition reads the inflated rotated box and flakes on CI. Wait for the
  // rotation to settle before asserting static trigger geometry.
  await expect(annualTrigger.locator('.lnl-billing-chevron')).toHaveCSS('transform', 'none')
  const triggerGeometry = await triggers.evaluateAll(elements => elements.map((element) => {
    const triggerRect = element.getBoundingClientRect()
    const financeRect = element.parentElement?.getBoundingClientRect()
    const value = element.querySelector('strong')
    const visibleChildren = [...element.children].filter(child => getComputedStyle(child).display !== 'none')
    const chevronRect = element.querySelector('.lnl-billing-chevron')?.getBoundingClientRect()
    return {
      text: element.textContent?.replace(/\s+/g, ' ').trim(),
      valueFits: Boolean(value && value.scrollWidth <= value.clientWidth + 1),
      fillsFinanceCell: Boolean(financeRect && triggerRect.width >= financeRect.width - 20),
      chevronRightInset: chevronRect ? triggerRect.right - chevronRect.right : null,
      childrenContained: visibleChildren.every((child) => {
        const rect = child.getBoundingClientRect()
        return rect.left >= triggerRect.left - 0.5 && rect.right <= triggerRect.right + 0.5
      }),
    }
  }))
  expect(triggerGeometry.every(item => (
    item.valueFits
    && item.fillsFinanceCell
    && item.childrenContained
    && item.chevronRightInset !== null
    && item.chevronRightInset >= -0.5
    && item.chevronRightInset <= 1
  )), JSON.stringify(triggerGeometry)).toBe(true)
  const chevronCenterError = await triggers.first().evaluate((element) => {
    const triggerRect = element.getBoundingClientRect()
    const chevronRect = element.querySelector('.lnl-billing-chevron')?.getBoundingClientRect()
    if (!chevronRect)
      return Number.POSITIVE_INFINITY
    return Math.abs((triggerRect.top + triggerRect.height / 2) - (chevronRect.top + chevronRect.height / 2))
  })
  expect(chevronCenterError).toBeLessThanOrEqual(1)
  await annualTrigger.click()
  await page.getByRole('menuitemradio', { name: /年付/ }).click()
  await expect(annualTrigger).toContainText('$119')
  await page.reload()
  await expect(page.getByText('Tokyo Fixture', { exact: true }).first()).toBeVisible()
  const reloadedAnnualTrigger = page.locator('.node-card').filter({ hasText: 'Tokyo Fixture' }).locator('.lnl-billing-trigger')
  await expect(reloadedAnnualTrigger).toContainText('年付')
  await expect(reloadedAnnualTrigger).toContainText('$119')
})

test('loads capability-gated GPU telemetry only after the tab is opened', async ({ page }) => {
  const metricCalls: Array<Record<string, unknown>> = []
  page.on('request', (request) => {
    if (!request.url().endsWith('/api/rpc2') || request.method() !== 'POST')
      return
    try {
      const body = request.postDataJSON() as { method?: string, params?: Record<string, unknown> }
      if (body.method?.startsWith('public:'))
        metricCalls.push({ method: body.method, ...body.params })
    }
    catch {
    }
  })

  await page.goto('/instance/fixture-node-a')
  await expect(page.getByText('资源与系统记录')).toBeVisible()
  const gpuTab = page.getByRole('tab', { name: 'GPU', exact: true })
  await gpuTab.scrollIntoViewIfNeeded()
  await expect(gpuTab).toBeVisible()
  expect(metricCalls.some(call => call.method === 'public:listMetricDefinitions')).toBe(true)
  expect(metricCalls.some(call => Array.isArray(call.metric_keys) && call.metric_keys.includes('gpu.device.usage'))).toBe(false)

  await gpuTab.click()
  await expect.poll(() => metricCalls.some(call => Array.isArray(call.metric_keys) && call.metric_keys.includes('gpu.device.usage'))).toBe(true)
  await expect(page.locator('canvas').last()).toBeVisible()
})

test('keeps sparse long-range load history visible and deduplicates repeated ranges', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'One deterministic engine covers load-history RPC semantics.')
  const loadHours: number[] = []
  const sparseRollups = Array.from({ length: 7 }, (_, index) => ({
    client: 'fixture-node-a',
    time: new Date(Date.parse('2026-07-20T08:00:00Z') - (6 - index) * 11 * 60 * 60_000).toISOString(),
    cpu: 12 + index,
    load: 0.08 + index * 0.01,
    ram: 2_000_000_000 + index * 8_000_000,
    ram_total: 4_000_000_000,
    swap: 0,
    swap_total: 0,
    disk: 2_400_000_000 + index * 4_000_000,
    disk_total: 20_000_000_000,
    net_in: 2048 + index * 32,
    net_out: 1024 + index * 24,
    process: 70 + index,
    connections: 40 + index,
    connections_udp: index,
  }))
  await page.route('**/api/rpc2', async (route) => {
    const request = route.request()
    if (request.method() !== 'POST') {
      await route.continue()
      return
    }
    const body = request.postDataJSON() as { method?: string, params?: { type?: string, hours?: number } }
    if (body.method !== 'common:getRecords' || body.params?.type !== 'load' || body.params.hours !== 168) {
      await route.continue()
      return
    }
    const response = await route.fetch()
    const payload = await response.json() as { result?: unknown }
    payload.result = {
      count: sparseRollups.length,
      records: { 'fixture-node-a': sparseRollups },
      from: sparseRollups[0]?.time,
      to: sparseRollups.at(-1)?.time,
    }
    await route.fulfill({ response, json: payload })
  })
  page.on('request', (request) => {
    if (!request.url().endsWith('/api/rpc2') || request.method() !== 'POST')
      return
    const body = request.postDataJSON() as { method?: string, params?: { type?: string, hours?: number } }
    if (body.method === 'common:getRecords' && body.params?.type === 'load' && typeof body.params.hours === 'number')
      loadHours.push(body.params.hours)
  })

  await page.goto('/instance/fixture-node-a')
  const resourceSection = page.getByRole('region', { name: '资源与系统记录' })
  await resourceSection.getByRole('tab', { name: '1 天', exact: true }).click()
  await expect.poll(() => loadHours.includes(24)).toBe(true)
  await resourceSection.getByRole('tab', { name: '7 天', exact: true }).click()
  await expect.poll(() => loadHours.includes(168)).toBe(true)
  await expect(resourceSection.locator('.lnl-load-chart')).toHaveAttribute('data-history-display-interval', String(11 * 60 * 60))
  await expect(resourceSection.getByText('暂无可用负载数据')).toHaveCount(0)
  await resourceSection.getByText('网络', { exact: true }).scrollIntoViewIfNeeded()
  await expect.poll(() => resourceSection.locator('canvas').count()).toBeGreaterThanOrEqual(4)
  await page.waitForTimeout(700)
  await resourceSection.getByRole('tab', { name: '30 天', exact: true }).click()
  await expect.poll(() => loadHours.includes(720)).toBe(true)
  await expect(resourceSection.locator('canvas').first()).toBeVisible()

  await resourceSection.getByRole('tab', { name: '7 天', exact: true }).click()
  await page.waitForTimeout(150)
  expect(loadHours.filter(hours => hours === 168)).toHaveLength(1)
})

test('keeps realtime charts available when Komari history recording is disabled', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'One deterministic engine covers managed history boundaries.')
  await page.route('**/api/public', async (route) => {
    const response = await route.fetch()
    const payload = await response.json() as { data?: Record<string, unknown> }
    if (payload.data) {
      payload.data.record_enabled = false
      payload.data.record_preserve_time = 0
    }
    await route.fulfill({ response, json: payload })
  })

  await page.goto('/instance/fixture-node-a')
  const resourceSection = page.getByRole('region', { name: '资源与系统记录' })
  await expect(resourceSection.getByRole('tab', { name: '实时', exact: true })).toBeVisible()
  await expect(resourceSection.getByRole('tab', { name: '1 天', exact: true })).toHaveCount(0)
  await expect(resourceSection.getByText('后台未启用历史记录，当前仅显示实时数据')).toBeVisible()
  await expect(resourceSection.locator('canvas').first()).toBeVisible()
})

test('does not query Ping history when its backend retention is disabled', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'One deterministic engine covers the Ping retention boundary.')
  const pingHistoryCalls: string[] = []
  await page.route('**/api/public', async (route) => {
    const response = await route.fetch()
    const payload = await response.json() as { data?: Record<string, unknown> }
    if (payload.data)
      payload.data.ping_record_preserve_time = 0
    await route.fulfill({ response, json: payload })
  })
  page.on('request', (request) => {
    if (!request.url().endsWith('/api/rpc2') || request.method() !== 'POST')
      return
    const body = request.postDataJSON() as { method?: string, params?: { type?: string, metric_keys?: string[] } }
    const isModernPingHistory = body.method === 'public:getPingMetricStats'
      || (body.method === 'public:queryMetrics' && body.params?.metric_keys?.some(key => key.startsWith('ping.')))
    const isLegacyPingHistory = body.method === 'common:getRecords' && body.params?.type === 'ping'
    if (isModernPingHistory || isLegacyPingHistory)
      pingHistoryCalls.push(body.method ?? '')
  })

  await page.goto('/instance/fixture-node-a')
  const pingPanel = page.locator('.lnl-ping-panel')
  await expect(pingPanel.getByText('后台未启用 Ping 历史记录')).toBeVisible()
  await page.waitForTimeout(250)
  expect(pingHistoryCalls).toHaveLength(0)
})

test('honors backend-managed telemetry switches and lazily loads Komari 1.4.3 GPU metrics', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'One deterministic engine covers managed telemetry selection.')
  const metricCalls: string[][] = []
  await page.route('**/api/public', async (route) => {
    const response = await route.fetch()
    const payload = await response.json() as { data?: { theme_settings?: Record<string, unknown> } }
    const settings = payload.data?.theme_settings
    if (settings) {
      settings.extendedTelemetryConnectionsEnabled = false
      settings.extendedTelemetryProcessEnabled = true
      settings.extendedTelemetryGpuUsageEnabled = false
      settings.extendedTelemetryGpuMemoryEnabled = true
      settings.extendedTelemetryGpuTemperatureEnabled = false
    }
    await route.fulfill({ response, json: payload })
  })
  page.on('request', (request) => {
    if (!request.url().endsWith('/api/rpc2') || request.method() !== 'POST')
      return
    const body = request.postDataJSON() as { method?: string, params?: { metric_keys?: string[] } }
    if (body.method === 'public:queryMetrics' && Array.isArray(body.params?.metric_keys))
      metricCalls.push(body.params.metric_keys)
  })

  await page.goto('/instance/fixture-node-a')
  const workspace = page.locator('[data-extended-telemetry]')
  await expect(workspace.getByRole('tab', { name: '连接', exact: true })).toHaveCount(0)
  await expect(workspace.getByRole('tab', { name: '进程', exact: true })).toBeVisible()
  await expect(workspace.getByRole('tab', { name: 'GPU', exact: true })).toHaveCount(0)
  await expect(workspace.getByRole('tab', { name: '温度', exact: true })).toHaveCount(0)
  const memoryTab = workspace.getByRole('tab', { name: '显存', exact: true })
  await memoryTab.click()
  await expect.poll(() => metricCalls.some(keys => keys.includes('gpu.memory.used') && keys.includes('gpu.memory.total'))).toBe(true)
  await expect(workspace.locator('canvas')).toBeVisible()
})

test('isolates GPU failures from connection and process telemetry', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'One deterministic engine covers optional telemetry error isolation.')
  let gpuAttempts = 0
  const publicGpuCalls: unknown[] = []
  await page.route('**/api/rpc2', async (route) => {
    const body = route.request().postDataJSON() as { id?: number, method?: string, params?: { metric_keys?: string[] } }
    if (body.method === 'public:getRecordsByUUID')
      publicGpuCalls.push(body.params)
    if (body.method !== 'public:queryMetrics' || !body.params?.metric_keys?.includes('gpu.device.usage')) {
      await route.continue()
      return
    }
    gpuAttempts += 1
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: body.id,
        error: gpuAttempts === 1
          ? { code: -32000, message: 'Fixture GPU query failed' }
          : { code: -32603, message: 'Internal error: metric store not initialized' },
      }),
    })
  })

  await page.goto('/instance/fixture-node-a')
  const workspace = page.locator('[data-extended-telemetry]')
  const gpuTab = workspace.getByRole('tab', { name: 'GPU', exact: true })
  await gpuTab.click()
  await expect(workspace.getByRole('button', { name: /查看 1 个 GPU 的实时状态/ })).toBeVisible()
  await expect(workspace.getByText('该指标暂时无法加载，请稍后重试')).toBeVisible()
  expect(publicGpuCalls).toHaveLength(0)

  await workspace.getByRole('tab', { name: '连接', exact: true }).click()
  await expect(workspace.getByText('该指标暂时无法加载，请稍后重试')).toHaveCount(0)
  await expect(workspace.locator('canvas')).toBeVisible()
  await workspace.getByRole('tab', { name: '进程', exact: true }).click()
  await expect(workspace.locator('canvas')).toBeVisible()

  await gpuTab.click()
  await expect.poll(() => gpuAttempts).toBe(2)
  await expect.poll(() => publicGpuCalls).toEqual([{ uuid: 'fixture-node-a', hours: '1', load_type: 'all' }])
  await expect(workspace.locator('canvas')).toBeVisible()
})

test('discards stale GPU responses and treats empty series as unavailable data', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'One deterministic engine covers optional telemetry request races.')
  let gpuAttempts = 0
  await page.route('**/api/rpc2', async (route) => {
    const body = route.request().postDataJSON() as { id?: number, method?: string, params?: { metric_keys?: string[] } }
    if (body.method === 'public:getRecordsByUUID') {
      await route.fulfill({ json: { jsonrpc: '2.0', id: body.id, result: { records: [], count: 0, has_gpu_data: false } } })
      return
    }
    if (body.method !== 'public:queryMetrics' || !body.params?.metric_keys?.includes('gpu.device.usage')) {
      await route.continue()
      return
    }
    gpuAttempts += 1
    if (gpuAttempts === 1)
      await new Promise(resolve => setTimeout(resolve, 450))
    await route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: body.id,
        result: {
          start: '2026-08-13T00:00:00Z',
          end: '2026-08-13T00:01:00Z',
          count: gpuAttempts === 1 ? 1 : 0,
          series: gpuAttempts === 1
            ? [{ metric_key: 'gpu.device.usage', entity_id: 'fixture-node-a', count: 1, points: [{ time: '2026-08-13T00:00:00Z', value: 42 }] }]
            : [],
        },
      }),
    })
  })

  await page.goto('/instance/fixture-node-a')
  const workspace = page.locator('[data-extended-telemetry]')
  const gpuTab = workspace.getByRole('tab', { name: 'GPU', exact: true })
  await gpuTab.click()
  await expect.poll(() => gpuAttempts).toBe(1)
  await workspace.getByRole('tab', { name: '连接', exact: true }).click()
  await expect(workspace.locator('canvas')).toBeVisible()
  await page.waitForTimeout(500)
  await expect(workspace.locator('canvas')).toBeVisible()

  await page.getByRole('tab', { name: '4 小时', exact: true }).click()
  await gpuTab.click()
  await expect.poll(() => gpuAttempts).toBe(2)
  await expect(workspace.getByText('该项历史采集未启用或暂无数据')).toBeVisible()
})

test.describe('Chromium PWA handoff', () => {
  test.skip(({ browserName, isMobile }) => browserName !== 'chromium' || isMobile, 'One desktop service-worker engine covers the root worker handoff.')

  test('does not expose a theme-owned install prompt', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator('.lnl-header')).toBeVisible()
    await page.evaluate(() => {
      const event = new Event('beforeinstallprompt', { cancelable: true })
      Object.assign(event, {
        prompt: async () => {},
        userChoice: Promise.resolve({ outcome: 'accepted', platform: 'fixture' }),
      })
      window.dispatchEvent(event)
    })
    await expect(page.locator('[data-action="installPwa"]')).toHaveCount(0)
    await expect(page.locator('.lnl-pwa-panel')).toHaveCount(0)
  })

  test('does not register a root worker and serves only a migration worker', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByText('Tokyo Fixture', { exact: true }).first()).toBeVisible()

    const audit = await page.evaluate(async () => {
      const workerSource = await fetch('/sw.js', { cache: 'no-store' }).then(response => response.text())
      return {
        registrations: (await navigator.serviceWorker.getRegistrations()).length,
        workerSource,
      }
    })

    expect(audit.registrations).toBe(0)
    expect(audit.workerSource).toContain('LEGACY_THEME_CACHE_PREFIXES')
    expect(audit.workerSource).toContain('registration.unregister')
    expect(audit.workerSource).not.toMatch(/skipWaiting|clients\.claim|addEventListener\(['"]fetch|respondWith|caches\.(?:open|match)|cache\.(?:put|match)|WARM_THEME_ASSETS|SHELL_CACHE_KEY|OFFLINE_URL/)
  })

  test('plays the intro on every installed app load including manual reload', async ({ page }) => {
    await emulateStandaloneDisplayMode(page)
    await page.route('**/api/public', async (route) => {
      const response = await route.fetch()
      const payload = await response.json() as { data?: { theme_settings?: Record<string, unknown> } }
      if (payload.data?.theme_settings)
        payload.data.theme_settings.introAnimationEnabled = true
      await route.fulfill({ response, json: payload })
    })

    await page.goto('/')
    await expect(page.locator('.lnl-intro')).toBeVisible()
    await page.getByRole('button', { name: '跳过' }).click()
    await expect(page.locator('.lnl-intro')).toHaveCount(0, { timeout: 6_000 })

    await page.reload()
    await expect(page.locator('.lnl-intro')).toBeVisible()
    await page.getByRole('button', { name: '跳过' }).click()
    await expect(page.locator('.lnl-intro')).toHaveCount(0, { timeout: 6_000 })
  })

  test('waits for a slow fresh intro setting before using the fallback decision', async ({ page }) => {
    await emulateStandaloneDisplayMode(page)
    await page.addInitScript(key => localStorage.removeItem(key), introEnabledCacheKey)
    await page.route('**/api/public', async (route) => {
      await new Promise(resolve => setTimeout(resolve, 800))
      const response = await route.fetch()
      const payload = await response.json() as { data?: { theme_settings?: Record<string, unknown> } }
      if (payload.data?.theme_settings)
        payload.data.theme_settings.introAnimationEnabled = true
      await route.fulfill({ response, json: payload })
    })

    await page.goto('/')
    await expect(page.locator('.lnl-intro')).toBeVisible({ timeout: 4_000 })
  })

  test('uses the last successful intro setting only after the bounded startup window', async ({ page }) => {
    await emulateStandaloneDisplayMode(page)
    await page.addInitScript(key => localStorage.setItem(key, '1'), introEnabledCacheKey)
    await page.route('**/api/public', async (route) => {
      await new Promise(resolve => setTimeout(resolve, 1_500))
      await route.continue()
    })

    await page.goto('/')
    await expect(page.locator('.lnl-intro')).toBeVisible({ timeout: 2_000 })
  })
})

test('bounds steady globe rendering and removes the animated ocean canvas', async ({ page }, testInfo) => {
  test.skip(!['chromium-desktop', 'chromium-mobile'].includes(testInfo.project.name), 'Chromium desktop/mobile cover deterministic WebGL counters.')
  await page.addInitScript(() => {
    const counters = { draws: 0, widthWrites: 0, heightWrites: 0 }
    Object.defineProperty(window, '__lnlRenderCounters', { value: counters, configurable: true })
    for (const prototype of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]) {
      for (const method of ['drawArrays', 'drawElements'] as const) {
        const original = prototype[method]
        prototype[method] = function (...args: never[]) {
          counters.draws += 1
          return original.apply(this, args)
        } as typeof original
      }
    }
    for (const property of ['width', 'height'] as const) {
      const descriptor = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, property)
      if (!descriptor?.set)
        continue
      Object.defineProperty(HTMLCanvasElement.prototype, property, {
        configurable: descriptor.configurable,
        enumerable: descriptor.enumerable,
        get() {
          return descriptor.get?.call(this)
        },
        set(value: number) {
          if (property === 'width')
            counters.widthWrites += 1
          else
            counters.heightWrites += 1
          descriptor.set?.call(this, value)
        },
      })
    }
  })
  await page.goto('/')
  await expect(page.getByText('Tokyo Fixture', { exact: true }).first()).toBeVisible()
  await page.evaluate(() => {
    const counters = (window as unknown as { __lnlRenderCounters: { draws: number, widthWrites: number, heightWrites: number } }).__lnlRenderCounters
    counters.draws = 0
    counters.widthWrites = 0
    counters.heightWrites = 0
  })
  await page.waitForTimeout(5000)
  const metrics = await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('.node-earth-globe canvas')
    return {
      draws: (window as unknown as { __lnlRenderCounters: { draws: number } }).__lnlRenderCounters.draws,
      widthWrites: (window as unknown as { __lnlRenderCounters: { widthWrites: number } }).__lnlRenderCounters.widthWrites,
      heightWrites: (window as unknown as { __lnlRenderCounters: { heightWrites: number } }).__lnlRenderCounters.heightWrites,
      dpr: canvas && canvas.clientWidth > 0 ? canvas.width / canvas.clientWidth : 0,
      pixels: canvas ? canvas.width * canvas.height : 0,
      oceanCanvases: document.querySelectorAll('.lnl-data-ocean').length,
      depthPlanes: document.querySelectorAll('.lnl-background-depth').length,
    }
  })
  const mobile = testInfo.project.name === 'chromium-mobile'
  expect(metrics.draws).toBeLessThanOrEqual(mobile ? 155 : 230)
  expect(metrics.widthWrites).toBe(0)
  expect(metrics.heightWrites).toBe(0)
  expect(metrics.dpr).toBeGreaterThanOrEqual(0.98)
  expect(metrics.dpr).toBeLessThanOrEqual(2 + 0.02)
  expect(metrics.pixels).toBeLessThanOrEqual((mobile ? 480_000 : 820_000) * 1.05)
  expect(metrics.oceanCanvases).toBe(0)
  expect(metrics.depthPlanes).toBe(0)

  if (!mobile) {
    await page.evaluate(() => {
      const counters = (window as unknown as { __lnlRenderCounters: { widthWrites: number, heightWrites: number } }).__lnlRenderCounters
      counters.widthWrites = 0
      counters.heightWrites = 0
    })
    await page.setViewportSize({ width: 1360, height: 860 })
    await page.waitForTimeout(500)
    const resizeWrites = await page.evaluate(() => {
      const counters = (window as unknown as { __lnlRenderCounters: { widthWrites: number, heightWrites: number } }).__lnlRenderCounters
      return { width: counters.widthWrites, height: counters.heightWrites }
    })
    expect(resizeWrites.width).toBeGreaterThanOrEqual(1)
    expect(resizeWrites.height).toBeGreaterThanOrEqual(1)
    expect(resizeWrites.width).toBeLessThanOrEqual(2)
    expect(resizeWrites.height).toBeLessThanOrEqual(2)
  }
})

test('does not flash false empty node cards while initial nodes are loading', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'One deterministic engine covers the delayed loading contract.')
  await page.route('**/api/rpc2', async (route) => {
    let method = ''
    try {
      method = String(route.request().postDataJSON()?.method ?? '')
    }
    catch {
    }
    if (method === 'common:getNodes')
      await new Promise(resolve => setTimeout(resolve, 520))
    await route.continue()
  })

  await page.goto('/')
  await expect(page.locator('.lnl-node-skeleton-card')).toHaveCount(0)
  await expect(page.locator('.lnl-node-loading-indicator')).toBeVisible()
  await expect(page.getByText('Tokyo Fixture', { exact: true }).first()).toBeVisible()
  await expect(page.locator('.lnl-node-loading-indicator')).toHaveCount(0)
})

test('recovers a direct detail page after the initial node request fails', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'One deterministic engine covers startup recovery state.')
  let nodeAttempts = 0
  await page.route('**/api/rpc2', async (route) => {
    const request = route.request()
    if (request.method() !== 'POST') {
      await route.continue()
      return
    }

    const body = request.postDataJSON() as { id?: number, method?: string }
    if (body.method !== 'common:getNodes') {
      await route.continue()
      return
    }

    nodeAttempts += 1
    if (nodeAttempts === 1) {
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          error: { code: -32000, message: 'Fixture transient node failure' },
        }),
      })
      return
    }

    await route.continue()
  })

  await page.goto('/instance/fixture-node-a')
  await expect(page.locator('.lnl-detail-node-loading')).toBeVisible()
  await expect.poll(() => nodeAttempts, { timeout: 12_000 }).toBeGreaterThanOrEqual(2)
  await expect(page.getByText('Tokyo Fixture', { exact: true }).first()).toBeVisible({ timeout: 12_000 })
  await expect(page.locator('.lnl-detail-node-loading')).toHaveCount(0)
  await expect(page.locator('.lnl-footer')).toBeVisible()
})

test('supports keyboard search, FLIP reordering, and Ping details', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Tokyo Fixture', { exact: true }).first()).toBeVisible()

  const searchToggle = page.locator('button[aria-controls="node-search"]')
  await searchToggle.focus()
  await expect(searchToggle).toBeFocused()
  await searchToggle.press('Enter')

  const searchInput = page.locator('#node-search')
  const tokyoCardTitle = page.locator('.lnl-node-title', { hasText: 'Tokyo Fixture' })
  await expect(searchInput).toBeFocused()
  await searchInput.fill('Frankfurt')
  await expect(page.getByText('Frankfurt Fixture', { exact: true })).toBeVisible()
  await expect(tokyoCardTitle).toBeHidden()

  await searchInput.press('Escape')
  await expect(searchToggle).toBeFocused()
  await expect(tokyoCardTitle).toBeVisible()
  await expect(page.locator('.node-card-switch-move')).toHaveCount(0)

  await page.locator('[data-node-ping-panel="latency"]').first().click()
  await expect(page.locator('.lnl-ping-dialog')).toBeVisible()
  const centerErrors = await page.locator('.lnl-ping-dialog').evaluate(async (dialog) => {
    const errors: number[] = []
    for (let index = 0; index < 8; index += 1) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
      const rect = dialog.getBoundingClientRect()
      errors.push(Math.max(
        Math.abs(rect.left + rect.width / 2 - innerWidth / 2),
        Math.abs(rect.top + rect.height / 2 - innerHeight / 2),
      ))
    }
    return errors
  })
  expect(Math.max(...centerErrors)).toBeLessThanOrEqual(1)
  await expect(page.getByText('Tokyo route probe', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.lnl-ping-dialog')).toBeHidden()
})

test('settles an active theme transition when reduced motion changes at runtime', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.startsWith('chromium-'), 'Runtime reduced-motion media changes are deterministic in Chromium projects.')
  await page.addInitScript(() => {
    localStorage.setItem('appearance', 'light')
    localStorage.setItem('leonetlab:appearance:user-override', '1')
  })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  await expect(page.getByText('Tokyo Fixture', { exact: true }).first()).toBeVisible()

  const appearanceToggle = page.locator('[data-action="toggleAppearance"]')
  await appearanceToggle.click()
  await page.locator('[data-theme-mode="dark"]').click()
  await page.waitForTimeout(120)
  await expect.poll(() => page.locator('html').evaluate(element => element.classList.contains('lnl-theme-transitioning'))).toBe(true)

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect.poll(() => page.locator('html').evaluate(element => element.classList.contains('lnl-theme-transitioning'))).toBe(false)
  await expect(page.locator('.lnl-theme-wipe')).toHaveCount(0)
})

test('reveals the new theme snapshot from the toggle button without rebuilding the page', async ({ page }, testInfo) => {
  test.skip(!['chromium-desktop', 'chromium-mobile'].includes(testInfo.project.name), 'Chromium desktop and mobile cover View Transition timing.')
  await page.addInitScript(() => {
    localStorage.setItem('appearance', 'light')
    localStorage.setItem('leonetlab:appearance:user-override', '1')
  })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  await expect(page.getByText('Tokyo Fixture', { exact: true }).first()).toBeVisible()

  await page.locator('[data-action="toggleAppearance"]').click()
  const result = await page.locator('[data-theme-mode="dark"]').evaluate(async (option) => {
    const button = document.querySelector('[data-action="toggleAppearance"]') as HTMLElement
    const root = document.documentElement
    const rect = button.getBoundingClientRect()
    const expectedX = rect.left + rect.width / 2
    const expectedY = rect.top + rect.height / 2
    const expectedRadius = Math.hypot(
      Math.max(expectedX, innerWidth - expectedX),
      Math.max(expectedY, innerHeight - expectedY),
    )
    const canvas = document.querySelector('canvas')
    const scrollXBefore = scrollX
    const scrollYBefore = scrollY
    let starts = 0
    let ends = 0
    const endPromise = new Promise<void>((resolve) => {
      window.addEventListener('leonetlab:theme-transition-start', () => starts += 1)
      window.addEventListener('leonetlab:theme-transition-end', () => {
        ends += 1
        resolve()
      }, { once: true })
    })
    const startedAt = performance.now()
    ;(option as HTMLButtonElement).click()
    let revealAnimation: Animation | undefined
    const animationDeadline = performance.now() + 400
    while (!revealAnimation && performance.now() < animationDeadline) {
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
      revealAnimation = document.getAnimations().find((animation) => {
        const effect = animation.effect as KeyframeEffect & { pseudoElement?: string } | null
        return effect?.pseudoElement === '::view-transition-new(root)'
          || (animation as CSSAnimation).animationName === 'lnl-theme-reveal'
      })
    }
    const revealEffect = revealAnimation?.effect as KeyframeEffect | null
    const timing = revealEffect?.getTiming()
    const revealKeyframes = revealEffect?.getKeyframes()
    const originX = Number.parseFloat(root.style.getPropertyValue('--theme-x'))
    const originY = Number.parseFloat(root.style.getPropertyValue('--theme-y'))
    const radius = Number.parseFloat(root.style.getPropertyValue('--theme-radius'))
    await Promise.race([endPromise, new Promise<void>(resolve => setTimeout(resolve, 1500))])
    return {
      supported: typeof (document as Document & { startViewTransition?: unknown }).startViewTransition === 'function',
      duration: Number(timing?.duration ?? 0),
      easing: revealKeyframes?.[0]?.easing ?? '',
      elapsed: performance.now() - startedAt,
      x: originX,
      y: originY,
      radius,
      expectedX,
      expectedY,
      expectedRadius,
      starts,
      ends,
      dark: root.classList.contains('dark'),
      colorScheme: root.style.colorScheme,
      themeColor: document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.content,
      fallbackMounted: Boolean(document.querySelector('.lnl-theme-wipe')),
      canvasSame: canvas === document.querySelector('canvas'),
      scrollUnchanged: scrollX === scrollXBefore && scrollY === scrollYBefore,
      finished: !root.classList.contains('lnl-theme-transitioning'),
    }
  })

  expect(result.supported).toBe(true)
  expect(result.duration).toBe(680)
  expect(result.easing.replaceAll(' ', '')).toBe('cubic-bezier(0.22,1,0.36,1)')
  expect(Math.abs(result.x - result.expectedX)).toBeLessThanOrEqual(1)
  expect(Math.abs(result.y - result.expectedY)).toBeLessThanOrEqual(1)
  expect(result.radius).toBeGreaterThanOrEqual(result.expectedRadius)
  expect(result.starts).toBe(1)
  expect(result.ends).toBe(1)
  expect(result.dark).toBe(true)
  expect(result.colorScheme).toBe('dark')
  expect(result.themeColor).toBe('#04100d')
  expect(result.fallbackMounted).toBe(false)
  expect(result.canvasSame).toBe(true)
  expect(result.scrollUnchanged).toBe(true)
  expect(result.finished).toBe(true)

  await page.locator('[data-theme-mode="light"]').click()
  await expect.poll(() => page.locator('html').evaluate(root => root.classList.contains('dark'))).toBe(false)
  await expect.poll(() => page.locator('html').evaluate(root => root.classList.contains('lnl-theme-transitioning'))).toBe(false)
  await expect.poll(() => page.evaluate(() => localStorage.getItem('appearance'))).toBe('light')
})

test('uses the lightweight circular fallback when View Transitions are unavailable', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'One deterministic engine covers the legacy fallback.')
  await page.addInitScript(() => {
    localStorage.setItem('appearance', 'light')
    localStorage.setItem('leonetlab:appearance:user-override', '1')
    Object.defineProperty(document, 'startViewTransition', { configurable: true, value: undefined })
  })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  await expect(page.getByText('Tokyo Fixture', { exact: true }).first()).toBeVisible()

  const button = page.locator('[data-action="toggleAppearance"]')
  const rect = await button.boundingBox()
  await button.click()
  await page.locator('[data-theme-mode="dark"]').click()
  const wipe = page.locator('.lnl-theme-wipe.is-revealing')
  await expect(wipe).toBeVisible()
  const fallback = await wipe.evaluate((element) => {
    const root = document.documentElement
    const timing = element.getAnimations()[0]?.effect?.getTiming()
    return {
      duration: Number(timing?.duration ?? 0),
      x: Number.parseFloat(root.style.getPropertyValue('--theme-x')),
      y: Number.parseFloat(root.style.getPropertyValue('--theme-y')),
    }
  })
  expect(fallback.duration).toBe(680)
  expect(Math.abs(fallback.x - ((rect?.x ?? 0) + (rect?.width ?? 0) / 2))).toBeLessThanOrEqual(1)
  expect(Math.abs(fallback.y - ((rect?.y ?? 0) + (rect?.height ?? 0) / 2))).toBeLessThanOrEqual(1)
  await expect.poll(() => page.locator('html').evaluate(root => root.classList.contains('dark'))).toBe(true)
  await expect(page.locator('.lnl-theme-wipe')).toHaveCount(0)
  await expect.poll(() => page.locator('html').evaluate(root => root.classList.contains('lnl-theme-transitioning'))).toBe(false)
})

test('keeps only the final request during rapid theme toggles', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-desktop', 'One deterministic engine covers queued transitions.')
  await page.addInitScript(() => {
    localStorage.setItem('appearance', 'light')
    localStorage.setItem('leonetlab:appearance:user-override', '1')
  })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  await expect(page.getByText('Tokyo Fixture', { exact: true }).first()).toBeVisible()

  await page.locator('[data-action="toggleAppearance"]').click()
  const result = await page.locator('[data-theme-mode="dark"]').evaluate(async (darkOption) => {
    let starts = 0
    let ends = 0
    window.addEventListener('leonetlab:theme-transition-start', () => starts += 1)
    window.addEventListener('leonetlab:theme-transition-end', () => ends += 1)
    ;(darkOption as HTMLButtonElement).click()
    await new Promise(resolve => setTimeout(resolve, 40))
    ;(document.querySelector('[data-color-palette="aurora"]') as HTMLButtonElement).click()
    ;(document.querySelector('[data-color-palette="amber"]') as HTMLButtonElement).click()
    await new Promise(resolve => setTimeout(resolve, 2600))
    return {
      starts,
      ends,
      appearance: localStorage.getItem('appearance'),
      palette: localStorage.getItem('komari-observatory:palette'),
      dark: document.documentElement.classList.contains('dark'),
      active: document.documentElement.classList.contains('lnl-theme-transitioning'),
    }
  })

  expect(result.starts).toBe(2)
  expect(result.ends).toBe(2)
  expect(result.appearance).toBe('dark')
  expect(result.palette).toBe('amber')
  expect(result.dark).toBe(true)
  expect(result.active).toBe(false)
})

test('keeps touch controls and node cards inside compact viewports', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Compact touch geometry is covered by mobile and tablet projects.')
  await page.goto('/')
  await expect(page.getByText('Tokyo Fixture', { exact: true }).first()).toBeVisible()

  const searchToggle = page.locator('button[aria-controls="node-search"]')
  await searchToggle.scrollIntoViewIfNeeded()
  const controls = await searchToggle.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    return {
      left: rect.left,
      right: rect.right,
      top: rect.top,
      bottom: rect.bottom,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
    }
  })
  expect(controls.left).toBeGreaterThanOrEqual(0)
  expect(controls.right).toBeLessThanOrEqual(controls.viewportWidth)
  expect(controls.top).toBeGreaterThanOrEqual(0)
  expect(controls.bottom).toBeLessThanOrEqual(controls.viewportHeight)

  await page.locator('[data-node-ping-panel="latency"]').first().click()
  await expect(page.locator('.lnl-ping-dialog')).toBeVisible()
})
