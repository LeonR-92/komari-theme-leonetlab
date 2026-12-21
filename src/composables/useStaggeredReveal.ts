import type { Ref } from 'vue'
import { onBeforeUnmount, ref, watch } from 'vue'

export interface StaggeredRevealOptions {
  itemCount: () => number
  isReady: () => boolean
  introActive: () => boolean
  motionReduced: Ref<boolean>
  suppressed: () => boolean
  triggerKey?: () => string | number
  stepMs: number
  maxSteps: number
  durationMs: number
}

/** Coordinates initial-load and view/group-switch staggered entrance for node cards and rows. */
export function useStaggeredReveal(options: StaggeredRevealOptions) {
  const revealActive = ref(false)
  const hasRevealed = ref(false)
  let cleanupTimer: number | null = null
  let rafA = 0
  let rafB = 0

  function clearPendingFrames(): void {
    if (rafA) {
      window.cancelAnimationFrame(rafA)
      rafA = 0
    }
    if (rafB) {
      window.cancelAnimationFrame(rafB)
      rafB = 0
    }
  }

  function clearCleanupTimer(): void {
    if (cleanupTimer !== null) {
      window.clearTimeout(cleanupTimer)
      cleanupTimer = null
    }
  }

  function cancelReveal(): void {
    clearPendingFrames()
    clearCleanupTimer()
    revealActive.value = false
    hasRevealed.value = true
  }

  function scheduleCleanup(count: number): void {
    clearCleanupTimer()
    const maxDelay = Math.min(Math.max(1, count), options.maxSteps) * options.stepMs
    cleanupTimer = window.setTimeout(() => {
      revealActive.value = false
      cleanupTimer = null
    }, maxDelay + options.durationMs + 80)
  }

  function armReveal(count: number): void {
    clearPendingFrames()
    clearCleanupTimer()
    hasRevealed.value = true
    revealActive.value = true
    scheduleCleanup(count)
  }

  function triggerReveal(): void {
    if (options.introActive() || options.motionReduced.value || options.suppressed())
      return
    const count = options.itemCount()
    if (!options.isReady() || count <= 0)
      return
    clearPendingFrames()
    clearCleanupTimer()
    revealActive.value = false
    rafA = window.requestAnimationFrame(() => {
      rafA = 0
      rafB = window.requestAnimationFrame(() => {
        rafB = 0
        if (options.introActive() || options.motionReduced.value || options.suppressed())
          return
        const nextCount = options.itemCount()
        if (!options.isReady() || nextCount <= 0)
          return
        armReveal(nextCount)
      })
    })
  }

  watch(
    [options.introActive, options.isReady, options.itemCount, options.motionReduced, options.suppressed],
    ([introActive, ready, count, reduced, suppressed]) => {
      if (introActive) {
        clearPendingFrames()
        clearCleanupTimer()
        revealActive.value = false
        hasRevealed.value = false
        return
      }

      if (reduced) {
        cancelReveal()
        return
      }

      if (suppressed) {
        clearPendingFrames()
        clearCleanupTimer()
        revealActive.value = false
        return
      }

      if (!ready || count <= 0 || hasRevealed.value)
        return

      armReveal(count)
    },
    { immediate: true, flush: 'post' },
  )

  if (options.triggerKey) {
    watch(
      options.triggerKey,
      (nextKey, prevKey) => {
        if (prevKey === undefined || nextKey === prevKey)
          return
        if (!hasRevealed.value)
          return
        triggerReveal()
      },
      { flush: 'post' },
    )
  }

  onBeforeUnmount(() => {
    clearPendingFrames()
    clearCleanupTimer()
  })

  return {
    revealActive,
    cancelReveal,
    triggerReveal,
  }
}
