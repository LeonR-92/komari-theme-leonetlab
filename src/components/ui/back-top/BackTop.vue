<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { useMotionPreference } from '@/composables/useMotionPreference'

interface Props {
  visibilityHeight?: number
  headerThreshold?: number
}

const props = withDefaults(defineProps<Props>(), {
  visibilityHeight: 240,
  headerThreshold: 8,
})

const emit = defineEmits<{
  scrolled: [boolean]
}>()

const { motionReduced } = useMotionPreference()
const show = ref(false)
const headerScrolled = ref(false)
let scrollFrame = 0

function handleScroll() {
  if (scrollFrame)
    return
  scrollFrame = window.requestAnimationFrame(() => {
    scrollFrame = 0
    const y = window.scrollY
    const nextHeaderScrolled = y > props.headerThreshold
    if (headerScrolled.value !== nextHeaderScrolled) {
      headerScrolled.value = nextHeaderScrolled
      emit('scrolled', nextHeaderScrolled)
    }
    show.value = y > props.visibilityHeight
  })
}

function scrollToTop(event: MouseEvent) {
  window.scrollTo({ top: 0, behavior: motionReduced.value ? 'auto' : 'smooth' })
  if (event.detail === 0) {
    const main = document.getElementById('main-content')
    main?.focus({ preventScroll: true })
  }
}

onMounted(() => {
  window.addEventListener('scroll', handleScroll, { passive: true })
  handleScroll()
})

onUnmounted(() => {
  window.removeEventListener('scroll', handleScroll)
  if (scrollFrame)
    window.cancelAnimationFrame(scrollFrame)
})
</script>

<template>
  <Transition
    :css="!motionReduced"
    enter-active-class="transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
    enter-from-class="opacity-0 translate-y-2 scale-95"
    enter-to-class="opacity-100 translate-y-0 scale-100"
    leave-active-class="transition-[opacity,transform] duration-150 ease-[cubic-bezier(0.4,0,1,1)] motion-reduce:transition-none"
    leave-from-class="opacity-100 translate-y-0 scale-100"
    leave-to-class="opacity-0 translate-y-2 scale-95"
  >
    <button
      v-show="show"
      type="button"
      class="lnl-back-top fixed bottom-8 right-8 z-[var(--lnl-z-floating)] size-11 rounded-full bg-background/90 backdrop-blur-md border shadow-[inset_0_1px_0_color-mix(in_srgb,white_12%,transparent),0_8px_24px_rgba(0,0,0,0.14)] flex items-center justify-center text-foreground active:scale-95 transition-[color,background-color,border-color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      aria-label="返回顶部"
      @click="scrollToTop"
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M12 19V5M5 12l7-7 7 7" />
      </svg>
    </button>
  </Transition>
</template>

<style scoped>
@media (hover: hover) and (pointer: fine) {
  .lnl-back-top:hover {
    background-color: var(--accent);
  }
}
</style>
