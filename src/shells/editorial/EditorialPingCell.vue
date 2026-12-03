<script setup lang="ts">
import type { NodeData } from '@/stores/nodes'
import { useNodePingDisplay } from '@/composables/useNodePingDisplay'

const props = defineProps<{
  node: NodeData
}>()

const {
  latencyDisplay,
  lossDisplay,
} = useNodePingDisplay(() => props.node.uuid, {
  liveNode: () => props.node,
})
</script>

<template>
  <span>{{ latencyDisplay }}</span>
  <small>{{ lossDisplay }}</small>
</template>
