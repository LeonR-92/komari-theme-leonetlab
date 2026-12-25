<script setup lang="ts">
defineProps<{
  kind?: 'load' | 'ping'
}>()
</script>

<template>
  <div class="lnl-detail-chart-skeleton" :data-kind="kind ?? 'load'" role="status" aria-label="图表正在加载">
    <div class="lnl-detail-chart-skeleton-tabs" aria-hidden="true">
      <span v-for="index in (kind === 'ping' ? 6 : 5)" :key="index" />
    </div>
    <div v-if="kind === 'ping'" class="lnl-detail-chart-skeleton-ping" aria-hidden="true">
      <div class="lnl-detail-chart-skeleton-probes">
        <span v-for="index in 4" :key="index" />
      </div>
      <div class="lnl-detail-chart-skeleton-canvas" />
    </div>
    <div v-else class="lnl-detail-chart-skeleton-grid" aria-hidden="true">
      <span v-for="index in 5" :key="index" />
    </div>
  </div>
</template>

<style scoped>
.lnl-detail-chart-skeleton {
  min-height: 432px;
  padding: 0.25rem 0;
}

.lnl-detail-chart-skeleton[data-kind='ping'] {
  min-height: 520px;
}

.lnl-detail-chart-skeleton-tabs {
  display: flex;
  gap: 0.35rem;
  height: 2rem;
  align-items: center;
}

.lnl-detail-chart-skeleton-tabs span {
  width: 3.25rem;
  height: 1.5rem;
  border-radius: 0.375rem;
  background: color-mix(in srgb, var(--foreground) 4%, transparent);
}

.lnl-detail-chart-skeleton-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 1rem;
  margin-top: 1rem;
}

.lnl-detail-chart-skeleton-grid span {
  position: relative;
  overflow: hidden;
  min-height: 11.75rem;
  border: 1px solid color-mix(in srgb, var(--lnl-green) 12%, color-mix(in srgb, var(--border) 72%, transparent));
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--card) 76%, transparent);
}

.lnl-detail-chart-skeleton-grid span::after,
.lnl-detail-chart-skeleton-probes span::after,
.lnl-detail-chart-skeleton-canvas::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(
    100deg,
    transparent 20%,
    color-mix(in srgb, var(--lnl-green) 5%, color-mix(in srgb, var(--foreground) 2.5%, transparent)) 50%,
    transparent 80%
  );
  transform: translate3d(-100%, 0, 0);
  animation: lnl-chart-skeleton 1.4s ease-in-out infinite;
  pointer-events: none;
}

.lnl-detail-chart-skeleton-ping {
  display: grid;
  gap: 0.75rem;
  margin-top: 0.85rem;
}

.lnl-detail-chart-skeleton-probes {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.5rem;
}

.lnl-detail-chart-skeleton-probes span {
  position: relative;
  overflow: hidden;
  height: 3.75rem;
  border: 1px solid color-mix(in srgb, var(--lnl-green) 12%, color-mix(in srgb, var(--border) 72%, transparent));
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--card) 76%, transparent);
}

.lnl-detail-chart-skeleton-canvas {
  position: relative;
  overflow: hidden;
  min-height: 21rem;
  border: 1px solid color-mix(in srgb, var(--lnl-green) 12%, color-mix(in srgb, var(--border) 72%, transparent));
  border-radius: var(--radius-md);
  background: color-mix(in srgb, var(--card) 76%, transparent);
}

.lnl-detail-chart-skeleton-grid span:last-child {
  grid-column: span 2;
}

@keyframes lnl-chart-skeleton {
  from {
    transform: translate3d(-100%, 0, 0);
  }

  to {
    transform: translate3d(100%, 0, 0);
  }
}

@media (max-width: 1279px) {
  .lnl-detail-chart-skeleton-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .lnl-detail-chart-skeleton-grid span:last-child {
    grid-column: auto;
  }
}

@media (max-width: 767px) {
  .lnl-detail-chart-skeleton,
  .lnl-detail-chart-skeleton[data-kind='ping'] {
    min-height: 360px;
  }

  .lnl-detail-chart-skeleton-grid {
    grid-template-columns: 1fr;
  }

  .lnl-detail-chart-skeleton-grid span:nth-child(n + 3) {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .lnl-detail-chart-skeleton-grid span::after {
    display: none;
    animation: none;
  }
}
</style>

<style>
html.is-motion-reduced .lnl-detail-chart-skeleton-grid span::after,
.is-motion-reduced .lnl-detail-chart-skeleton-grid span::after {
  display: none;
  animation: none;
}
</style>
