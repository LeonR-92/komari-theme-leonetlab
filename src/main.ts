import { createPinia } from 'pinia'
import { createApp } from 'vue'
import { setupIconify } from '@/utils/iconify'
import { message } from '@/utils/message'
import App from './App.vue'
import router from './router'

import './styles/fonts.css'
import './styles/main.css'

window.$message = message

try {
  setupIconify()
}
catch (err) {
  console.warn('[main] iconify init failed', err)
}

const pinia = createPinia()
const app = createApp(App)

app.use(pinia)
app.use(router)

const CHUNK_LOAD_ERROR_PATTERN = /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk/i

router.onError((error) => {
  const message = error instanceof Error ? error.message : String(error)
  if (CHUNK_LOAD_ERROR_PATTERN.test(message)) {
    window.dispatchEvent(new CustomEvent('komari-observatory:boot-failed'))
  }
})

app.mount('#app')
void router.isReady()
  .then(() => {
    window.dispatchEvent(new CustomEvent('komari-observatory:app-mounted'))
  })
  .catch(() => {
    window.dispatchEvent(new CustomEvent('komari-observatory:boot-failed'))
  })
