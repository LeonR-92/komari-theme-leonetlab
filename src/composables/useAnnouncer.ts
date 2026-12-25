import { readonly, ref } from 'vue'

const message = ref('')
let clearTimer: number | null = null
let announceTimer: number | null = null

export function useAnnouncer() {
  function announce(text: string) {
    const trimmed = text.trim()
    if (!trimmed || typeof window === 'undefined')
      return
    if (clearTimer !== null)
      window.clearTimeout(clearTimer)
    if (announceTimer !== null)
      window.clearTimeout(announceTimer)
    message.value = ''
    announceTimer = window.setTimeout(() => {
      announceTimer = null
      message.value = trimmed
      clearTimer = window.setTimeout(() => {
        clearTimer = null
        message.value = ''
      }, 4_000)
    }, 24)
  }

  return {
    announcement: readonly(message),
    announce,
  }
}
