<script setup lang="ts">
import { Icon } from '@iconify/vue'
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useMotionPreference } from '@/composables/useMotionPreference'
import { useAppStore } from '@/stores/app'

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

const appStore = useAppStore()
const { motionReduced } = useMotionPreference()
const closeBtnRef = ref<HTMLButtonElement | null>(null)
let lastFocusedElement: HTMLElement | null = null

const shortcuts: Array<{ keys: string[], label: string, scope: string }> = [
  { keys: ['/'], label: '展开并聚焦节点搜索', scope: '首页' },
  { keys: ['Enter'], label: '跳转唯一命中节点', scope: '搜索框' },
  { keys: ['↓'], label: '聚焦首张节点卡片 / 行', scope: '搜索框' },
  { keys: ['v'], label: '切换卡片 / 列表视图', scope: '首页' },
  { keys: ['r'], label: '立即刷新节点状态', scope: '全局' },
  { keys: ['['], label: '切换上一个节点', scope: '详情页' },
  { keys: [']'], label: '切换下一个节点', scope: '详情页' },
  { keys: ['k'], label: '打开快速节点切换器', scope: '详情页' },
  { keys: ['Esc'], label: '关闭浮层 / 取消管理转场', scope: '全局' },
  { keys: ['?'], label: '打开 / 关闭快捷键速查', scope: '全局' },
]

function close() {
  emit('close')
}

function handleKeydown(event: KeyboardEvent) {
  if (!props.open)
    return
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopImmediatePropagation()
    close()
  }
}

watch(() => props.open, async (isOpen) => {
  if (isOpen) {
    lastFocusedElement = document.activeElement instanceof HTMLElement ? document.activeElement : null
    await nextTick()
    closeBtnRef.value?.focus({ preventScroll: true })
  }
  else {
    lastFocusedElement?.focus({ preventScroll: true })
    lastFocusedElement = null
  }
})

onMounted(() => {
  document.addEventListener('keydown', handleKeydown, true)
})

onBeforeUnmount(() => {
  document.removeEventListener('keydown', handleKeydown, true)
})
</script>

<template>
  <Teleport to="body">
    <Transition name="lnl-shortcut-fade" :css="!motionReduced">
      <div
        v-if="open"
        class="lnl-shortcut-backdrop"
        :class="{ 'is-editorial': appStore.isEditorial }"
        @click.self="close"
      >
        <section
          id="lnl-shortcut-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="lnl-shortcut-title"
          class="lnl-shortcut-dialog"
          :class="{ 'is-editorial': appStore.isEditorial }"
        >
          <header class="lnl-shortcut-head">
            <div>
              <span class="lnl-shortcut-kicker">KEYBOARD SHORTCUTS</span>
              <h2 id="lnl-shortcut-title">
                快捷键速查
              </h2>
            </div>
            <button
              ref="closeBtnRef"
              type="button"
              class="lnl-shortcut-close"
              aria-label="关闭快捷键速查"
              @click="close"
            >
              <Icon icon="lucide:x" :width="16" :height="16" aria-hidden="true" />
            </button>
          </header>
          <ul class="lnl-shortcut-list">
            <li v-for="item in shortcuts" :key="item.label" class="lnl-shortcut-row">
              <span class="lnl-shortcut-keys">
                <kbd v-for="key in item.keys" :key="key">{{ key }}</kbd>
              </span>
              <span class="lnl-shortcut-desc">{{ item.label }}</span>
              <span class="lnl-shortcut-scope">{{ item.scope }}</span>
            </li>
          </ul>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.lnl-shortcut-backdrop {
  position: fixed;
  inset: 0;
  z-index: var(--lnl-z-dialog, 95);
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgb(4 12 10 / 48%);
  backdrop-filter: blur(8px);
}

.lnl-shortcut-backdrop.is-editorial {
  background: rgb(20 18 15 / 42%);
}

.lnl-shortcut-dialog {
  width: min(440px, 100%);
  max-height: calc(100dvh - 32px);
  overflow-y: auto;
  border: 1px solid var(--lnl-line-strong, var(--border));
  border-radius: var(--lnl-radius-card, 16px);
  background: var(--lnl-surface-raised, var(--popover));
  color: var(--foreground);
  box-shadow: 0 24px 64px rgb(0 0 0 / 28%);
}

.lnl-shortcut-dialog.is-editorial {
  border-color: var(--ed-line-strong, var(--border));
  background: var(--ed-surface-raised, var(--popover));
  color: var(--ed-ink, var(--foreground));
}

.lnl-shortcut-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 16px 18px 12px;
  border-bottom: 1px solid var(--lnl-line, var(--border));
}

.lnl-shortcut-dialog.is-editorial .lnl-shortcut-head {
  border-bottom-color: var(--ed-line, var(--border));
}

.lnl-shortcut-kicker {
  display: block;
  font-family: var(--font-mono);
  font-size: 9.5px;
  font-weight: 600;
  letter-spacing: 0.14em;
  color: var(--lnl-green, var(--primary));
}

.lnl-shortcut-dialog.is-editorial .lnl-shortcut-kicker {
  color: var(--ed-accent-text, var(--ed-accent));
}

.lnl-shortcut-head h2 {
  margin: 2px 0 0;
  font-size: 16px;
  font-weight: 600;
  line-height: 1.3;
}

.lnl-shortcut-close {
  display: inline-grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border: 1px solid transparent;
  border-radius: 10px;
  background: transparent;
  color: var(--muted-foreground);
  cursor: pointer;
  transition:
    background-color 140ms var(--lnl-ease-out),
    color 140ms var(--lnl-ease-out),
    transform 120ms var(--lnl-ease-out);
}

.lnl-shortcut-close:active {
  transform: scale(0.94);
}

@media (hover: hover) and (pointer: fine) {
  .lnl-shortcut-close:hover {
    background: color-mix(in srgb, var(--foreground) 8%, transparent);
    color: var(--foreground);
  }
}

@media (pointer: coarse) {
  .lnl-shortcut-close {
    width: 44px;
    height: 44px;
  }
}

.lnl-shortcut-list {
  display: grid;
  gap: 2px;
  margin: 0;
  padding: 10px 14px 14px;
  list-style: none;
}

.lnl-shortcut-row {
  display: grid;
  grid-template-columns: 56px minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  padding: 7px 6px;
  border-radius: 8px;
  font-size: 13px;
}

.lnl-shortcut-keys {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.lnl-shortcut-keys kbd {
  display: inline-grid;
  min-width: 24px;
  height: 24px;
  padding: 0 6px;
  place-items: center;
  border: 1px solid var(--lnl-line-strong, var(--border));
  border-radius: 6px;
  background: var(--lnl-surface-inner, var(--muted));
  font-family: var(--font-mono);
  font-size: 11px;
  font-weight: 600;
  line-height: 1;
}

.lnl-shortcut-dialog.is-editorial .lnl-shortcut-keys kbd {
  border-color: var(--ed-line-strong, var(--border));
  background: var(--ed-surface-soft, var(--muted));
  color: var(--ed-ink, var(--foreground));
}

.lnl-shortcut-scope {
  font-size: 11px;
  color: var(--muted-foreground);
  white-space: nowrap;
}

.lnl-shortcut-dialog.is-editorial .lnl-shortcut-scope {
  color: var(--ed-subtle, var(--muted-foreground));
}

.lnl-shortcut-fade-enter-active {
  transition: opacity 180ms var(--lnl-ease-out);
}

.lnl-shortcut-fade-leave-active {
  transition: opacity 130ms var(--lnl-ease-in);
}

.lnl-shortcut-fade-enter-from,
.lnl-shortcut-fade-leave-to {
  opacity: 0;
}

.lnl-shortcut-fade-enter-active .lnl-shortcut-dialog {
  transition: transform 200ms var(--lnl-ease-out);
}

.lnl-shortcut-fade-leave-active .lnl-shortcut-dialog {
  transition: transform 130ms var(--lnl-ease-in);
}

.lnl-shortcut-fade-enter-from .lnl-shortcut-dialog,
.lnl-shortcut-fade-leave-to .lnl-shortcut-dialog {
  transform: translate3d(0, 8px, 0) scale(0.97);
}
</style>
