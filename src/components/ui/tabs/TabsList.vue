<script setup lang="ts">
import type { TabsListProps } from 'reka-ui'
import type { HTMLAttributes } from 'vue'
import type { TabsListVariants } from '.'
import { reactiveOmit } from '@vueuse/core'
import { TabsIndicator, TabsList } from 'reka-ui'
import { useMotionPreference } from '@/composables/useMotionPreference'
import { cn } from '@/lib/utils'
import { tabsListVariants } from '.'

const props = withDefaults(defineProps<TabsListProps & {
  class?: HTMLAttributes['class']
  variant?: TabsListVariants['variant']
}>(), {
  variant: 'default',
})

const delegatedProps = reactiveOmit(props, 'class', 'variant')
const { motionReduced } = useMotionPreference()
</script>

<template>
  <TabsList
    data-slot="tabs-list"
    :data-variant="variant"
    v-bind="delegatedProps"
    :class="cn('relative isolate', tabsListVariants({ variant }), props.class)"
  >
    <TabsIndicator
      v-if="variant !== 'line'"
      data-slot="tabs-indicator"
      class="lnl-tabs-indicator pointer-events-none absolute top-[3px] bottom-[3px] left-0 z-0 rounded-[calc(var(--lnl-radius-control)-2px)]"
      :class="{ 'is-motion-reduced': motionReduced }"
      aria-hidden="true"
    />
    <slot />
  </TabsList>
</template>

<style scoped>
.lnl-tabs-indicator {
  width: var(--reka-tabs-indicator-size, 0px);
  transform: translate3d(var(--reka-tabs-indicator-position, 0px), 0, 0);
  transition:
    transform 320ms var(--lnl-ease-spring, cubic-bezier(0.3, 1.14, 0.56, 1)),
    width 240ms var(--lnl-ease-out, cubic-bezier(0.22, 1, 0.36, 1)),
    opacity 160ms var(--lnl-ease-out, cubic-bezier(0.22, 1, 0.36, 1));
  will-change: transform, width;
}

.lnl-tabs-indicator.is-motion-reduced {
  transition: none;
}

@media (prefers-reduced-motion: reduce) {
  .lnl-tabs-indicator {
    transition: none;
  }
}
</style>

<style>
html.is-motion-reduced .lnl-tabs-indicator {
  transition: none;
}
</style>
