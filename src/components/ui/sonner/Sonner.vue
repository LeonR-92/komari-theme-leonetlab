<script lang="ts" setup>
import type { ToasterProps } from 'vue-sonner'

import { Icon } from '@iconify/vue'
import { Toaster as Sonner } from 'vue-sonner'
import { cn } from '@/lib/utils'
import 'vue-sonner/style.css'

const props = defineProps<ToasterProps>()
</script>

<template>
  <Sonner
    :class="cn('toaster lnl-toaster group', props.class)" :style="{
      '--normal-bg': 'var(--popover)',
      '--normal-text': 'var(--popover-foreground)',
      '--normal-border': 'var(--border)',
      '--border-radius': 'var(--radius)',
    }" v-bind="props"
  >
    <template #success-icon>
      <Icon icon="lucide:circle-check" class="size-4" />
    </template>
    <template #info-icon>
      <Icon icon="lucide:info" class="size-4" />
    </template>
    <template #warning-icon>
      <Icon icon="lucide:triangle-alert" class="size-4" />
    </template>
    <template #error-icon>
      <Icon icon="lucide:octagon-x" class="size-4" />
    </template>
    <template #loading-icon>
      <div>
        <Icon icon="lucide:loader-2" class="size-4 animate-spin motion-reduce:animate-none" />
      </div>
    </template>
    <template #close-icon>
      <Icon icon="lucide:x" class="size-4" />
    </template>
  </Sonner>
</template>

<style>
.lnl-toaster[data-sonner-toaster] {
  --width: min(400px, calc(100vw - 24px));
  z-index: var(--lnl-z-toast, 115) !important;
  top: calc(var(--lnl-safe-top, env(safe-area-inset-top, 0px)) + 12px) !important;
  right: max(12px, var(--lnl-safe-right, env(safe-area-inset-right, 0px))) !important;
  left: auto !important;
  width: var(--width) !important;
  transform: none !important;
  font-family: var(--font-sans);
}

.lnl-toaster [data-sonner-toast] {
  width: 100%;
  min-height: 54px;
  padding: 12px 42px 12px 14px;
  overflow: hidden;
  border: 1px solid color-mix(in srgb, var(--lnl-green) 26%, var(--border));
  border-radius: var(--lnl-radius-inner, 12px);
  background: color-mix(in srgb, var(--popover) 96%, var(--lnl-green) 4%);
  box-shadow:
    inset 0 1px 0 color-mix(in srgb, white 10%, transparent),
    0 0 0 1px color-mix(in srgb, var(--background) 68%, transparent),
    0 16px 38px color-mix(in srgb, #00150e 20%, transparent);
  color: var(--popover-foreground);
}

html[data-ui-style='editorial'] .lnl-toaster [data-sonner-toast] {
  border-color: var(--ed-line-strong);
  background: var(--ed-surface-raised);
  box-shadow:
    inset 0 1px 0 color-mix(in srgb, white 28%, transparent),
    var(--ed-ring-card-hover, 0 12px 30px rgba(20, 20, 19, 0.12));
  color: var(--ed-ink);
}

.lnl-toaster [data-title] {
  overflow-wrap: anywhere;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.45;
}

.lnl-toaster [data-description] {
  margin-top: 3px;
  color: var(--muted-foreground);
  font-size: 11px;
  line-height: 1.45;
}

.lnl-toaster [data-close-button] {
  top: 50%;
  right: 10px;
  left: auto;
  width: 28px;
  height: 28px;
  border-color: color-mix(in srgb, var(--lnl-green) 22%, var(--border));
  background: var(--background);
  color: var(--muted-foreground);
  transform: translateY(-50%);
  transition:
    color var(--lnl-motion-fast) ease,
    border-color var(--lnl-motion-fast) ease,
    transform var(--lnl-motion-fast) var(--lnl-ease-out);
}

.lnl-toaster [data-close-button]:hover {
  border-color: var(--lnl-green);
  color: var(--lnl-green);
  transform: translateY(-50%) scale(1.05);
}

@media (max-width: 560px) {
  .lnl-toaster[data-sonner-toaster] {
    top: calc(var(--lnl-safe-top, env(safe-area-inset-top, 0px)) + 8px) !important;
    right: max(10px, var(--lnl-safe-right, env(safe-area-inset-right, 0px))) !important;
    left: max(10px, var(--lnl-safe-left, env(safe-area-inset-left, 0px))) !important;
    width: auto !important;
  }

  .lnl-toaster [data-sonner-toast] {
    min-height: 50px;
    padding-block: 10px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .lnl-toaster [data-sonner-toast],
  .lnl-toaster [data-close-button] {
    transition: none !important;
  }
}

html.is-motion-reduced .lnl-toaster [data-sonner-toast],
html.is-motion-reduced .lnl-toaster [data-close-button] {
  transition: none !important;
}

html.is-motion-reduced .lnl-toaster .animate-spin {
  animation: none !important;
}
</style>
