<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { computed, nextTick, onBeforeUnmount, ref, useId, useSlots, watch } from 'vue'
import { useMotionPreference } from '@/composables/useMotionPreference'
import { cn } from '@/lib/utils'

type DataTooltipPlacement = 'top' | 'bottom' | 'left' | 'right'

interface Props {
  /** 提示文本，留空且无 #content 插槽时不渲染气泡 */
  content?: string
  /** 气泡相对触发元素的方位 */
  placement?: DataTooltipPlacement
  /** 气泡宽度，number 视为 px；默认由内容撑起 */
  width?: number | string
  /** 气泡高度，number 视为 px；默认由内容撑起 */
  height?: number | string
  /** 包裹元素标签，默认 div */
  as?: string
  /** 包裹元素的附加类 */
  class?: HTMLAttributes['class']
  /** 气泡的附加类 */
  contentClass?: HTMLAttributes['class']
  /** 将气泡传送到 body，避免被滚动区或图表面板裁切 */
  portal?: boolean
  /** 触控设备行为：toggle 点击切换气泡；ignore 不拦截触控，留给内部按钮直接响应 */
  touchMode?: 'toggle' | 'ignore'
  /** 禁用气泡渲染与事件拦截 */
  disabled?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  placement: 'top',
  as: 'div',
  touchMode: 'toggle',
  disabled: false,
})
const slots = useSlots()
const tooltipId = useId()
const { motionReduced } = useMotionPreference()

const rootRef = ref<HTMLElement | null>(null)
const tooltipRef = ref<HTMLElement | null>(null)
const isOpen = ref(false)
const isHoverOpen = ref(false)
const isFocusOpen = ref(false)
const portalPosition = ref<Record<string, string>>({})
const portalReady = ref(false)
const resolvedPlacement = ref<DataTooltipPlacement>(props.placement)
let positionRaf = 0
let lastTouchPointerDownAt = 0
let lastTouchOpenAt = 0
let shouldStopNextClick = false

const hasTooltip = computed(() => !props.disabled && Boolean(props.content || slots.content))
const tooltipVisible = computed(() => hasTooltip.value && (isOpen.value || isHoverOpen.value || isFocusOpen.value))

const placementClass: Record<DataTooltipPlacement, string> = {
  top: 'bottom-full left-1/2 mb-2 -translate-x-1/2',
  bottom: 'top-full left-1/2 mt-2 -translate-x-1/2',
  left: 'top-1/2 right-full mr-2 -translate-y-1/2',
  right: 'top-1/2 left-full ml-2 -translate-y-1/2',
}

const sizeStyle = computed(() => {
  const style: Record<string, string> = {}
  if (props.width != null)
    style.width = typeof props.width === 'number' ? `${props.width}px` : props.width
  if (props.height != null)
    style.height = typeof props.height === 'number' ? `${props.height}px` : props.height
  return style
})

const tooltipStyle = computed(() => ({
  ...sizeStyle.value,
  ...(props.portal ? portalPosition.value : {}),
}))

function isTouchLikePointer(event: PointerEvent) {
  if (event.pointerType === 'touch')
    return true
  if (event.pointerType === 'mouse')
    return false
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(hover: none), (pointer: coarse)').matches
}

function closeTooltip() {
  isOpen.value = false
  isHoverOpen.value = false
  isFocusOpen.value = false
}

function removeDocumentListeners() {
  if (typeof document === 'undefined')
    return

  document.removeEventListener('pointerdown', handleDocumentPointerDown, true)
  document.removeEventListener('keydown', handleDocumentKeydown, true)
}

function removePositionListeners() {
  if (typeof window === 'undefined')
    return
  if (positionRaf) {
    window.cancelAnimationFrame(positionRaf)
    positionRaf = 0
  }
  window.removeEventListener('resize', schedulePortalPosition)
  window.removeEventListener('scroll', schedulePortalPosition, true)
}

function schedulePortalPosition() {
  if (positionRaf || typeof window === 'undefined')
    return
  positionRaf = window.requestAnimationFrame(() => {
    positionRaf = 0
    updatePortalPosition()
  })
}

function updatePortalPosition() {
  if (!props.portal || !tooltipVisible.value)
    return
  const root = rootRef.value
  const tooltip = tooltipRef.value
  if (!root || !tooltip)
    return

  const anchor = root.getBoundingClientRect()
  if (
    (anchor.width === 0 && anchor.height === 0)
    || anchor.bottom < 0
    || anchor.top > window.innerHeight
    || anchor.right < 0
    || anchor.left > window.innerWidth
  ) {
    closeTooltip()
    return
  }

  const bubble = tooltip.getBoundingClientRect()
  const gap = 8
  const viewportGap = 8
  let placement = props.placement

  if (placement === 'top' && anchor.top - bubble.height - gap < viewportGap && anchor.bottom + bubble.height + gap <= window.innerHeight - viewportGap) {
    placement = 'bottom'
  }
  else if (placement === 'bottom' && anchor.bottom + bubble.height + gap > window.innerHeight - viewportGap && anchor.top - bubble.height - gap >= viewportGap) {
    placement = 'top'
  }
  else if (placement === 'left' && anchor.left - bubble.width - gap < viewportGap && anchor.right + bubble.width + gap <= window.innerWidth - viewportGap) {
    placement = 'right'
  }
  else if (placement === 'right' && anchor.right + bubble.width + gap > window.innerWidth - viewportGap && anchor.left - bubble.width - gap >= viewportGap) {
    placement = 'left'
  }

  resolvedPlacement.value = placement
  let left = anchor.left + (anchor.width - bubble.width) / 2
  let top = anchor.top - bubble.height - gap

  if (placement === 'bottom') {
    top = anchor.bottom + gap
  }
  else if (placement === 'left') {
    left = anchor.left - bubble.width - gap
    top = anchor.top + (anchor.height - bubble.height) / 2
  }
  else if (placement === 'right') {
    left = anchor.right + gap
    top = anchor.top + (anchor.height - bubble.height) / 2
  }

  left = Math.min(Math.max(viewportGap, left), Math.max(viewportGap, window.innerWidth - bubble.width - viewportGap))
  top = Math.min(Math.max(viewportGap, top), Math.max(viewportGap, window.innerHeight - bubble.height - viewportGap))
  portalPosition.value = {
    position: 'fixed',
    top: `${Math.round(top)}px`,
    left: `${Math.round(left)}px`,
  }
  portalReady.value = true
}

function handleDocumentPointerDown(event: PointerEvent) {
  const root = rootRef.value
  if (!root || !event.target || root.contains(event.target as Node))
    return

  closeTooltip()
}

function handleDocumentKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented || !tooltipVisible.value)
    return
  event.preventDefault()
  event.stopImmediatePropagation()
  closeTooltip()
}

function handlePointerDown(event: PointerEvent) {
  if (isTouchLikePointer(event))
    lastTouchPointerDownAt = Date.now()
  if (props.touchMode === 'ignore' || !hasTooltip.value || !isTouchLikePointer(event))
    return

  lastTouchOpenAt = Date.now()
  shouldStopNextClick = true
  if (isOpen.value || isHoverOpen.value) {
    closeTooltip()
  }
  else {
    isOpen.value = true
  }
}

function handleClick(event: MouseEvent) {
  if (props.touchMode === 'toggle' && shouldStopNextClick && Date.now() - lastTouchOpenAt < 800)
    event.stopPropagation()

  shouldStopNextClick = false
}

function openHoverTooltip(event?: Event) {
  if (!hasTooltip.value)
    return
  if (event instanceof PointerEvent && isTouchLikePointer(event))
    return
  isHoverOpen.value = true
}

function closeHoverTooltip() {
  isHoverOpen.value = false
}

function openFocusTooltip() {
  if (!hasTooltip.value || Date.now() - lastTouchPointerDownAt < 650)
    return
  isFocusOpen.value = true
}

function closeFocusTooltip(event: FocusEvent) {
  const root = rootRef.value
  if (root && event.relatedTarget instanceof Node && root.contains(event.relatedTarget))
    return
  isFocusOpen.value = false
}

function handleAfterLeave() {
  portalReady.value = false
}

watch(tooltipVisible, async (visible) => {
  removeDocumentListeners()
  removePositionListeners()
  if (!visible) {
    if (motionReduced.value)
      portalReady.value = false
    return
  }

  resolvedPlacement.value = props.placement
  portalReady.value = false

  if (typeof document !== 'undefined') {
    document.addEventListener('keydown', handleDocumentKeydown, true)
    if (isOpen.value)
      document.addEventListener('pointerdown', handleDocumentPointerDown, true)
  }

  if (!props.portal)
    return
  await nextTick()
  updatePortalPosition()
  window.addEventListener('resize', schedulePortalPosition, { passive: true })
  window.addEventListener('scroll', schedulePortalPosition, { passive: true, capture: true })
})

watch(isOpen, (open) => {
  if (typeof document === 'undefined')
    return
  document.removeEventListener('pointerdown', handleDocumentPointerDown, true)
  if (open && tooltipVisible.value)
    document.addEventListener('pointerdown', handleDocumentPointerDown, true)
})

watch(hasTooltip, (value) => {
  if (!value)
    closeTooltip()
})

onBeforeUnmount(() => {
  removeDocumentListeners()
  removePositionListeners()
})
</script>

<template>
  <component
    :is="as"
    ref="rootRef"
    data-slot="data-tooltip"
    :data-state="tooltipVisible ? 'open' : 'closed'"
    :aria-describedby="tooltipVisible ? tooltipId : undefined"
    :class="cn('group/data-tooltip relative inline-block', props.class)"
    @pointerdown.capture="handlePointerDown"
    @pointerenter="openHoverTooltip"
    @pointerleave="closeHoverTooltip"
    @focusin="openFocusTooltip"
    @focusout="closeFocusTooltip"
    @click="handleClick"
  >
    <slot />
    <Teleport to="body" :disabled="!portal">
      <Transition name="lnl-tooltip-fade" :css="!motionReduced" @after-leave="handleAfterLeave">
        <span
          v-if="tooltipVisible"
          :id="tooltipId"
          ref="tooltipRef"
          role="tooltip"
          :data-placement="resolvedPlacement"
          :class="cn(
            'lnl-tooltip-bubble pointer-events-none z-[var(--lnl-z-tooltip)] rounded-lg border border-[color:var(--lnl-line)] bg-background/95 px-2 py-1 text-[10px] leading-none text-foreground shadow-lg backdrop-blur-md whitespace-normal break-words',
            portal ? 'fixed' : 'absolute',
            portal && !portalReady && 'opacity-0',
            !portal && placementClass[placement],
            props.contentClass,
          )"
          :style="tooltipStyle"
        >
          <slot name="content">{{ content }}</slot>
        </span>
      </Transition>
    </Teleport>
  </component>
</template>

<style scoped>
.lnl-tooltip-fade-enter-active {
  transition:
    opacity 130ms var(--lnl-ease-out, cubic-bezier(0.22, 1, 0.36, 1)),
    transform 150ms var(--lnl-ease-out, cubic-bezier(0.22, 1, 0.36, 1));
}

.lnl-tooltip-fade-leave-active {
  transition:
    opacity 100ms var(--lnl-ease-in, cubic-bezier(0.4, 0, 1, 1)),
    transform 100ms var(--lnl-ease-in, cubic-bezier(0.4, 0, 1, 1));
}

.lnl-tooltip-fade-enter-from,
.lnl-tooltip-fade-leave-to {
  opacity: 0;
}

.lnl-tooltip-bubble.lnl-tooltip-fade-enter-from[data-placement='top'],
.lnl-tooltip-bubble.lnl-tooltip-fade-leave-to[data-placement='top'] {
  transform: translate3d(0, 4px, 0) scale(0.97);
}

.lnl-tooltip-bubble.lnl-tooltip-fade-enter-from[data-placement='bottom'],
.lnl-tooltip-bubble.lnl-tooltip-fade-leave-to[data-placement='bottom'] {
  transform: translate3d(0, -4px, 0) scale(0.97);
}

.lnl-tooltip-bubble.lnl-tooltip-fade-enter-from[data-placement='left'],
.lnl-tooltip-bubble.lnl-tooltip-fade-leave-to[data-placement='left'] {
  transform: translate3d(4px, 0, 0) scale(0.97);
}

.lnl-tooltip-bubble.lnl-tooltip-fade-enter-from[data-placement='right'],
.lnl-tooltip-bubble.lnl-tooltip-fade-leave-to[data-placement='right'] {
  transform: translate3d(-4px, 0, 0) scale(0.97);
}

@media (prefers-reduced-motion: reduce) {
  .lnl-tooltip-fade-enter-active,
  .lnl-tooltip-fade-leave-active {
    transition: none;
  }
}
</style>

<style>
html[data-ui-style='editorial'] .lnl-tooltip-bubble {
  border-color: var(--ed-line-strong, var(--lnl-line));
  background: var(--ed-surface-raised, var(--background));
  color: var(--ed-ink, var(--foreground));
}
</style>
