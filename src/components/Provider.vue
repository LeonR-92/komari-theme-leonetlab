<script setup lang="ts">
import { onBeforeUnmount, provide, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import CustomCursor from '@/components/CustomCursor.vue'
import { BackTop } from '@/components/ui/back-top'
import { useMotionPreference } from '@/composables/useMotionPreference'
import { EDITORIAL_THEME_COLORS, PALETTE_THEME_COLORS, useAppStore } from '@/stores/app'
import { useNodesStore } from '@/stores/nodes'
import { cleanupPwaIdentity, syncPwaIdentity } from '@/utils/pwaIdentity'

const appStore = useAppStore()
const nodesStore = useNodesStore()
const route = useRoute()
const { motionReduced } = useMotionPreference()

const isScrolled = ref(false)
provide('isScrolled', isScrolled)

watch(
  motionReduced,
  (reduced) => {
    document.documentElement.classList.toggle('is-motion-reduced', reduced)
  },
  { immediate: true },
)
watch(
  () => [appStore.resolvedThemeMode, appStore.colorPalette, appStore.uiStyle, appStore.editorialAccent] as const,
  ([mode, palette, uiStyle, editorialAccent]) => {
    const dark = mode === 'dark'
    const root = document.documentElement
    root.classList.toggle('dark', dark)
    root.dataset.palette = palette
    root.dataset.uiStyle = uiStyle
    root.dataset.editorialAccent = editorialAccent
    root.style.colorScheme = dark ? 'dark' : 'light'
    const themeColor = uiStyle === 'editorial'
      ? (EDITORIAL_THEME_COLORS[editorialAccent]?.[mode] ?? EDITORIAL_THEME_COLORS.terracotta[mode])
      : PALETTE_THEME_COLORS[palette][mode]
    document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
      ?.setAttribute('content', themeColor)
  },
  { immediate: true },
)

let pendingPwaSyncHandle: { kind: 'idle' | 'timer', id: number } | null = null
let pwaFallbackTimer: number | null = null

function cancelScheduledPwaSync(): void {
  if (pwaFallbackTimer !== null) {
    window.clearTimeout(pwaFallbackTimer)
    pwaFallbackTimer = null
  }
  if (!pendingPwaSyncHandle)
    return
  if (pendingPwaSyncHandle.kind === 'idle' && typeof window.cancelIdleCallback === 'function')
    window.cancelIdleCallback(pendingPwaSyncHandle.id)
  else
    window.clearTimeout(pendingPwaSyncHandle.id)
  pendingPwaSyncHandle = null
}

function schedulePwaIdentitySync(task: () => void): void {
  cancelScheduledPwaSync()
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(() => {
      pendingPwaSyncHandle = null
      task()
    }, { timeout: 250 })
    pendingPwaSyncHandle = { kind: 'idle', id }
    return
  }
  const id = window.setTimeout(() => {
    pendingPwaSyncHandle = null
    task()
  }, 60)
  pendingPwaSyncHandle = { kind: 'timer', id }
}

function runPwaIdentitySync(): void {
  const mode = appStore.resolvedThemeMode
  const themeColor = appStore.uiStyle === 'editorial'
    ? (EDITORIAL_THEME_COLORS[appStore.editorialAccent]?.[mode] ?? EDITORIAL_THEME_COLORS.terracotta[mode])
    : PALETTE_THEME_COLORS[appStore.colorPalette][mode]
  void syncPwaIdentity({
    brandName: appStore.brandName,
    brandShortName: appStore.brandShortName,
    description: appStore.brandHeroDescription,
    brandLogoUrl: appStore.brandLogoUrl,
    themeColor,
    backgroundColor: themeColor,
  })
}

watch(
  () => [
    appStore.brandName,
    appStore.brandShortName,
    appStore.brandHeroDescription,
    appStore.brandLogoUrl,
    Boolean(appStore.publicSettings),
  ] as const,
  ([brandName, _brandShortName, description, _brandLogoUrl, settingsReady]) => {
    document.querySelector<HTMLMetaElement>('meta[name="application-name"]')
      ?.setAttribute('content', brandName)
    document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]')
      ?.setAttribute('content', brandName)
    if (settingsReady && description) {
      document.querySelector<HTMLMetaElement>('meta[name="description"]')
        ?.setAttribute('content', description)
    }

    if (!settingsReady) {
      if (pwaFallbackTimer === null) {
        pwaFallbackTimer = window.setTimeout(() => {
          pwaFallbackTimer = null
          schedulePwaIdentitySync(runPwaIdentitySync)
        }, 1500)
      }
      return
    }

    schedulePwaIdentitySync(runPwaIdentitySync)
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  cancelScheduledPwaSync()
  cleanupPwaIdentity()
})

watch(
  () => [
    Boolean(appStore.publicSettings),
    appStore.brandName,
    route.name,
    route.params.id,
    nodesStore.nodesByUuid,
  ] as const,
  ([settingsReady, brandName, routeName, routeId, nodesMap]) => {
    if (!settingsReady)
      return
    const rawId = Array.isArray(routeId) ? (routeId[0] ?? '') : String(routeId ?? '')
    const node = routeName === 'instance-detail' && rawId ? nodesMap.get(rawId) : undefined
    document.title = node?.name ? `${node.name} · ${brandName}` : brandName
  },
  { immediate: true },
)

watch(
  () => [appStore.backgroundEnabled, appStore.currentBackgroundUrl] as const,
  ([enabled, currentUrl]) => {
    const active = enabled && Boolean(currentUrl)
    document.documentElement.classList.toggle('has-custom-bg', active)
    const body = document.body
    if (active)
      body.style.setProperty('background-color', 'transparent', 'important')
    else
      body.style.removeProperty('background-color')
  },
  { immediate: true },
)
</script>

<template>
  <slot />
  <CustomCursor />
  <BackTop :visibility-height="1" @scrolled="isScrolled = $event" />
</template>
