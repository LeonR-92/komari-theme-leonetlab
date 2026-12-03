import type { MessageApi } from '@/utils/message'

declare const __BUILD_VERSION__: string
declare const __BUILD_GIT_HASH__: string
declare const __BUNDLED_FAVICON_FINGERPRINT__: string

declare global {
  interface Window {
    $message: MessageApi
  }
}

export {}
