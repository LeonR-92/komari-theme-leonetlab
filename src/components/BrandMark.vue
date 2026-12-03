<script setup lang="ts">
import { computed } from 'vue'
import { useAppStore } from '@/stores/app'

const props = withDefaults(defineProps<{
  mode?: 'auto' | 'light' | 'dark'
  size?: number | string
  roundedClass?: string
}>(), {
  mode: 'auto',
  size: '100%',
  roundedClass: '',
})

const appStore = useAppStore()

const isDarkAppearance = computed(() => {
  if (props.mode === 'dark')
    return true
  if (props.mode === 'light')
    return false
  return appStore.isDark
})

const surfaceFill = computed(() => isDarkAppearance.value ? '#1D1C1A' : '#F5EFE9')
const surfaceStroke = computed(() => isDarkAppearance.value ? 'rgba(245, 239, 233, 0.16)' : 'rgba(28, 27, 25, 0.08)')
const glyphFill = computed(() => isDarkAppearance.value ? '#F5EFE9' : '#1C1B19')
</script>

<template>
  <svg
    viewBox="0 0 100 100"
    :width="size"
    :height="size"
    :class="roundedClass"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <rect
      x="1.5"
      y="1.5"
      width="97"
      height="97"
      rx="25"
      :fill="surfaceFill"
      :stroke="surfaceStroke"
      stroke-width="1.2"
    />
    <!-- Outer L geometric stroke -->
    <path
      d="M42.8 25H52.5C54.6 25 56 27.2 55 29.1L37.4 64.5H76.4C78.8 64.5 80.3 67.1 79.1 69.2L76.9 72.8C76.2 74 74.9 74.6 73.5 74.6H23.2C20.5 74.6 18.8 71.8 20 69.4L40.1 26.8C40.7 25.7 41.7 25 42.8 25Z"
      :fill="glyphFill"
    />
    <!-- Nested A chevron -->
    <path
      d="M56.2 37.4C57.3 35.3 60.3 35.3 61.4 37.4L74.5 59.6C75.1 60.6 74.4 61.8 73.2 61.8H65.9C65.1 61.8 64.4 61.4 64 60.7L59.4 51.8C59.1 51.1 58.1 51.1 57.7 51.8L53.1 60.7C52.7 61.4 52 61.8 51.2 61.8H44.6C43.4 61.8 42.7 60.6 43.3 59.6L56.2 37.4Z"
      :fill="glyphFill"
    />
  </svg>
</template>
