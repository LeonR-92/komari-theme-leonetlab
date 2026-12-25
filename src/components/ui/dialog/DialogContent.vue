<script setup lang="ts">
import type { DialogContentEmits, DialogContentProps } from 'reka-ui'
import type { HTMLAttributes } from 'vue'
import { Icon } from '@iconify/vue'
import { reactiveOmit } from '@vueuse/core'
import {
  DialogClose,
  DialogContent,
  DialogOverlay,
  DialogPortal,
  useForwardPropsEmits,
} from 'reka-ui'
import { useMotionPreference } from '@/composables/useMotionPreference'
import { cn } from '@/lib/utils'

const props = withDefaults(defineProps<DialogContentProps & {
  class?: HTMLAttributes['class']
  overlayClass?: HTMLAttributes['class']
  showClose?: boolean
}>(), {
  showClose: true,
})

const emits = defineEmits<DialogContentEmits>()

const delegatedProps = reactiveOmit(props, 'class', 'overlayClass', 'showClose')
const forwarded = useForwardPropsEmits(delegatedProps, emits)
const { motionReduced } = useMotionPreference()
</script>

<template>
  <DialogPortal>
    <DialogOverlay
      :class="cn(
        'fixed inset-0 z-[94] bg-background/70 backdrop-blur-sm duration-300 ease-out data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 motion-reduce:animate-none',
        motionReduced && 'animate-none transition-none',
        props.overlayClass,
      )"
    />
    <DialogContent
      v-bind="forwarded"
      :class="cn(
        'fixed left-1/2 top-1/2 z-[95] grid w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 rounded-lg border bg-popover p-4 text-popover-foreground shadow-xl [box-shadow:inset_0_1px_0_color-mix(in_srgb,white_8%,transparent),0_24px_64px_rgba(0,0,0,0.28)] duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 motion-reduce:animate-none focus:outline-none',
        motionReduced && 'animate-none transition-none',
        props.class,
      )"
    >
      <slot />
      <DialogClose
        v-if="showClose"
        :class="cn(
          'absolute right-3 top-3 inline-flex size-7 [@media(pointer:coarse)]:size-11 items-center justify-center rounded-sm text-muted-foreground transition-[color,background-color,transform] duration-150 hover:bg-accent hover:text-foreground active:scale-94 motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none',
          motionReduced && 'transition-none active:scale-100',
        )"
        aria-label="关闭"
      >
        <Icon icon="lucide:x" class="size-4" />
      </DialogClose>
    </DialogContent>
  </DialogPortal>
</template>
