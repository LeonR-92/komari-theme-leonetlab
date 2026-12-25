<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useAppStore } from '@/stores/app'

const appStore = useAppStore()
const buildVersion = __BUILD_VERSION__
const versionInfo = computed(() => appStore.serverVersion ?? { version: '', hash: '' })

function openShortcutHelp() {
  window.dispatchEvent(new CustomEvent('komari-observatory:open-shortcuts'))
}

onMounted(() => {
  void appStore.loadServerVersion()
})
</script>

<template>
  <footer class="ed-footer" :class="{ 'has-visitor': appStore.visitorInfoCardEnabled }">
    <div class="ed-footer-inner mx-auto max-w-[1520px]">
      <div class="ed-footer-main">
        <span v-if="appStore.brandFooterEyebrow" class="ed-footer-eyebrow">{{ appStore.brandFooterEyebrow }}</span>
        <span class="ed-footer-brand ed-serif">{{ appStore.brandName }}</span>
        <span class="ed-footer-copy">
          Powered by Komari Monitor.
          <template v-if="versionInfo.version">
            Komari {{ versionInfo.version }}<template v-if="versionInfo.hash"> ({{ versionInfo.hash.slice(0, 7) }})</template>
          </template>
        </span>
      </div>

      <div class="ed-footer-meta">
        <span>Theme v{{ buildVersion }} · Editorial Shell</span>
        <button
          type="button"
          class="ed-footer-link inline-flex items-center gap-1 bg-transparent border-0 p-0 cursor-pointer"
          @click="openShortcutHelp"
        >
          <kbd class="rounded border border-[color:var(--ed-line-strong)] px-1 py-px font-mono text-[10px] leading-none">?</kbd>
          <span>快捷键</span>
        </button>
        <a
          href="https://github.com/LeonR-92/komari-theme-leonetlab"
          target="_blank"
          rel="noopener noreferrer"
          class="ed-footer-link"
        >
          GitHub
        </a>
        <a
          v-if="appStore.icpEnabled && appStore.icpNumber"
          :href="appStore.icpUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="ed-footer-link"
        >
          {{ appStore.icpNumber }}
        </a>
        <a
          v-if="appStore.policeEnabled && appStore.policeNumber && appStore.policeUrl"
          :href="appStore.policeUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="ed-footer-link"
        >
          {{ appStore.policeNumber }}
        </a>
        <span
          v-else-if="appStore.policeEnabled && appStore.policeNumber"
          class="ed-footer-copy"
        >
          {{ appStore.policeNumber }}
        </span>
      </div>
    </div>
  </footer>
</template>

<style scoped>
.ed-footer {
  position: relative;
  z-index: 1;
  margin-top: 40px;
  padding-bottom: var(--lnl-safe-bottom, env(safe-area-inset-bottom, 0px));
  border-top: 1px solid var(--ed-line);
  background: var(--ed-surface-soft);
  color: var(--ed-muted);
}

.ed-footer.has-visitor {
  padding-bottom: max(84px, calc(var(--lnl-safe-bottom, env(safe-area-inset-bottom, 0px)) + 64px));
}

.ed-footer-inner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px 24px;
  padding: 24px max(clamp(16px, 2.6vw, 36px), var(--lnl-safe-right, env(safe-area-inset-right, 0px))) 24px
    max(clamp(16px, 2.6vw, 36px), var(--lnl-safe-left, env(safe-area-inset-left, 0px)));
  font-size: 12.5px;
}

@media (max-width: 640px) {
  .ed-footer-inner {
    padding: 20px max(14px, var(--lnl-safe-right, env(safe-area-inset-right, 0px))) 20px
      max(14px, var(--lnl-safe-left, env(safe-area-inset-left, 0px)));
  }
}

.ed-footer-main {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px 12px;
}

.ed-footer-eyebrow {
  padding-right: 10px;
  border-right: 1px solid var(--ed-line-strong);
  color: var(--ed-accent);
  font: 600 10.5px/1.2 var(--font-mono);
  letter-spacing: 0.12em;
  text-transform: uppercase;
}

.ed-footer-brand {
  color: var(--ed-ink);
  font-size: 15px;
  font-weight: 600;
}

.ed-footer-copy {
  color: var(--ed-muted);
}

.ed-footer-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 14px;
  font: 500 11.5px/1.3 var(--font-mono);
}

.ed-footer-link {
  color: var(--ed-muted);
  text-decoration: underline;
  text-decoration-color: var(--ed-line-strong);
  text-underline-offset: 3px;
  transition:
    color 140ms ease,
    text-decoration-color 140ms ease;
}

.ed-footer-link:hover {
  color: var(--ed-accent);
  text-decoration-color: var(--ed-accent);
}
</style>
