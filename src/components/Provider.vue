<script setup lang="ts">
import { onBeforeUnmount, provide, ref, watch } from 'vue'
import CustomCursor from '@/components/CustomCursor.vue'
import { BackTop } from '@/components/ui/back-top'
import { EDITORIAL_THEME_COLORS, PALETTE_THEME_COLORS, useAppStore } from '@/stores/app'
import { cleanupPwaIdentity, syncPwaIdentity } from '@/utils/pwaIdentity'

const appStore = useAppStore()

const isScrolled = ref(false)
provide('isScrolled', isScrolled)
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
      ? EDITORIAL_THEME_COLORS[mode]
      : PALETTE_THEME_COLORS[palette][mode]
    document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
      ?.setAttribute('content', themeColor)
  },
  { immediate: true },
)

let pendingPwaSyncHandle: { kind: 'idle' | 'timer', id: number } | null = null

function cancelScheduledPwaSync(): void {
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

watch(
  () => [
    appStore.brandName,
    appStore.brandShortName,
    appStore.brandHeroDescription,
    appStore.brandLogoUrl,
    Boolean(appStore.publicSettings),
  ] as const,
  ([brandName, brandShortName, description, brandLogoUrl]) => {
    document.querySelector<HTMLMetaElement>('meta[name="application-name"]')
      ?.setAttribute('content', brandName)
    document.querySelector<HTMLMetaElement>('meta[name="apple-mobile-web-app-title"]')
      ?.setAttribute('content', brandName)

    schedulePwaIdentitySync(() => {
      const mode = appStore.resolvedThemeMode
      const themeColor = appStore.uiStyle === 'editorial'
        ? EDITORIAL_THEME_COLORS[mode]
        : PALETTE_THEME_COLORS[appStore.colorPalette][mode]
      void syncPwaIdentity({
        brandName,
        brandShortName,
        description,
        brandLogoUrl,
        themeColor,
        backgroundColor: themeColor,
      })
    })
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  cancelScheduledPwaSync()
  cleanupPwaIdentity()
})

watch(
  () => [appStore.backgroundEnabled, appStore.isEditorial] as const,
  ([enabled, isEditorial]) => {
    const body = document.body
    if (enabled && !isEditorial)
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
