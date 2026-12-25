<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useAppStore } from '@/stores/app'

const appStore = useAppStore()
const buildVersion = __BUILD_VERSION__
const serverVersion = computed(() => appStore.serverVersion)
const shortServerHash = computed(() => {
  const hash = serverVersion.value?.hash?.trim()
  return hash ? hash.slice(0, 7) : ''
})
const showIcp = computed(() => appStore.icpEnabled && appStore.icpNumber)
const showPolice = computed(() => appStore.policeEnabled && appStore.policeNumber)
const showFiling = computed(() => showIcp.value || showPolice.value)

function openShortcutHelp() {
  window.dispatchEvent(new CustomEvent('komari-observatory:open-shortcuts'))
}

onMounted(() => {
  void appStore.loadServerVersion()
})
</script>

<template>
  <footer class="lnl-footer max-w-[1680px] mx-auto" :class="{ 'has-visitor': appStore.visitorInfoCardEnabled }">
    <div class="lnl-footer-rule">
      <span>{{ appStore.brandFooterEyebrow }}</span><i />
    </div>
    <div v-if="showFiling" class="lnl-filing">
      <a v-if="showIcp" :href="appStore.icpUrl" target="_blank" rel="noopener noreferrer">{{ appStore.icpNumber }}</a>
      <span v-if="showIcp && showPolice">/</span>
      <a v-if="showPolice && appStore.policeUrl" :href="appStore.policeUrl" target="_blank" rel="noopener noreferrer">{{ appStore.policeNumber }}</a>
      <span v-else-if="showPolice">{{ appStore.policeNumber }}</span>
    </div>
    <div class="lnl-footer-meta">
      <p>
        <a href="https://github.com/komari-monitor/komari" target="_blank" rel="noopener noreferrer">Powered by Komari Monitor.</a>
        <span v-if="serverVersion?.version">{{ serverVersion.version }}<template v-if="shortServerHash"> ({{ shortServerHash }})</template></span>
      </p>
      <p>
        <a href="https://github.com/LeonR-92/komari-theme-leonetlab" target="_blank" rel="noopener noreferrer">Komari Observatory</a>
        <span>v{{ buildVersion }}</span>
        · based on
        <a href="https://github.com/Tokinx/komari-theme-emerald" target="_blank" rel="noopener noreferrer">Komari Emerald</a>
        ·
        <button type="button" class="inline-flex items-center gap-1 text-muted-foreground transition-colors hover:text-foreground cursor-pointer" @click="openShortcutHelp">
          <kbd class="rounded border border-border px-1 py-px font-mono text-[10px] leading-none">?</kbd>
          <span>快捷键</span>
        </button>
      </p>
    </div>
  </footer>
</template>
