<script setup lang="ts">
import type { BillingDisplayPeriod } from '@/stores/app'
import { Icon } from '@iconify/vue'
import {
  DropdownMenuContent,
  DropdownMenuItemIndicator,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuRoot,
  DropdownMenuTrigger,
} from 'reka-ui'
import { computed } from 'vue'
import { useAppStore } from '@/stores/app'
import { BILLING_PERIOD_LABELS } from '@/utils/financeHelper'

const props = withDefaults(defineProps<{
  text: string
  tooltip: string
  variant?: 'card' | 'list'
  disabled?: boolean
}>(), {
  disabled: false,
})

const appStore = useAppStore()
const periods = Object.entries(BILLING_PERIOD_LABELS) as Array<[BillingDisplayPeriod, string]>
const selectedPeriodIndex = computed(() =>
  Math.max(0, periods.findIndex(([value]) => value === appStore.billingDisplayPeriod)),
)
const displayLabel = computed(() => props.disabled ? '一次性' : BILLING_PERIOD_LABELS[appStore.billingDisplayPeriod])

function updatePeriod(value: unknown) {
  if (value === 'monthly' || value === 'quarterly' || value === 'yearly')
    appStore.updateBillingDisplayPeriod(value)
}
</script>

<template>
  <div
    v-if="disabled"
    class="lnl-billing-trigger is-static"
    :class="`is-${variant ?? 'card'}`"
    :title="tooltip"
  >
    <Icon icon="tabler:calendar-dollar" :width="15" :height="15" />
    <span>{{ displayLabel }}</span>
    <strong>{{ text }}</strong>
  </div>
  <DropdownMenuRoot v-else :modal="false">
    <DropdownMenuTrigger as-child>
      <button
        type="button"
        class="lnl-billing-trigger"
        :class="`is-${variant ?? 'card'}`"
        :title="tooltip"
        :aria-label="`${displayLabel}${text}，切换费用展示周期`"
        @click.stop
        @pointerdown.stop
        @keydown.enter.stop
        @keydown.space.stop
      >
        <Icon icon="tabler:calendar-dollar" :width="15" :height="15" />
        <span>{{ displayLabel }}</span>
        <strong>{{ text }}</strong>
        <Icon class="lnl-billing-chevron" icon="tabler:chevron-down" :width="13" :height="13" />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent
        class="lnl-billing-menu"
        :side-offset="6"
        align="end"
        :collision-padding="8"
        @click.stop
      >
        <div class="lnl-billing-menu-title">
          费用周期
        </div>
        <DropdownMenuRadioGroup
          class="lnl-billing-menu-group"
          :style="{ '--period-index': selectedPeriodIndex }"
          :model-value="appStore.billingDisplayPeriod"
          @update:model-value="updatePeriod"
        >
          <span class="lnl-billing-menu-slider" aria-hidden="true" />
          <DropdownMenuRadioItem
            v-for="([value, label]) in periods"
            :key="value"
            :value="value"
            class="lnl-billing-menu-item"
          >
            <DropdownMenuItemIndicator class="lnl-billing-menu-check">
              <Icon icon="tabler:check" :width="14" :height="14" />
            </DropdownMenuItemIndicator>
            <span>{{ label }}</span>
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </DropdownMenuRoot>
</template>

<style>
.lnl-billing-trigger {
  width: 100%;
  height: 100%;
  min-width: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  cursor: pointer;
  transition: transform 120ms var(--lnl-ease-out);
}

.lnl-billing-trigger:not(.is-static):active {
  transform: scale(0.97);
}

.lnl-billing-trigger.is-card {
  display: grid;
  grid-template-columns: 15px minmax(0, 1fr) 18px;
  grid-template-rows: auto auto;
  align-items: center;
  column-gap: 3px;
  text-align: left;
}

.lnl-billing-trigger.is-card > svg:first-child {
  grid-column: 1;
  grid-row: 1;
  color: var(--lnl-green);
}

.lnl-billing-trigger.is-card > span {
  grid-column: 2;
  grid-row: 1;
  color: var(--muted-foreground);
  font-size: 10px;
}

.lnl-billing-trigger.is-card > strong {
  grid-column: 1 / 3;
  grid-row: 2;
  min-width: 0;
  overflow: hidden;
  font-size: 10px;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.lnl-billing-trigger.is-card .lnl-billing-chevron {
  grid-column: 3;
  grid-row: 1 / 3;
}

.lnl-billing-trigger.is-list {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 18px;
  gap: 2px 4px;
  padding: 0;
  text-align: left;
}

.lnl-billing-trigger.is-list > svg:first-child {
  display: none;
}

.lnl-billing-trigger.is-list > span {
  grid-column: 1;
  grid-row: 1;
  color: var(--muted-foreground);
  font-size: 10px;
}

.lnl-billing-trigger.is-list > strong {
  grid-column: 1;
  grid-row: 2;
  min-width: 0;
  overflow: hidden;
  font-size: 11px;
  font-weight: 650;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.lnl-billing-trigger.is-list .lnl-billing-chevron {
  grid-column: 2;
  grid-row: 1 / 3;
}

.lnl-billing-chevron {
  align-self: center;
  justify-self: end;
  box-sizing: border-box;
  width: 18px;
  height: 18px;
  padding: 4px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--lnl-green) 8%, transparent);
  color: var(--muted-foreground);
  transition:
    color var(--lnl-motion-fast) ease,
    background-color var(--lnl-motion-fast) ease,
    transform var(--lnl-motion-standard) var(--lnl-ease-out);
}

.lnl-billing-trigger.is-static.is-card {
  grid-template-columns: 15px minmax(0, 1fr);
}

.lnl-billing-trigger.is-static.is-list {
  grid-template-columns: minmax(0, 1fr);
}

.lnl-billing-trigger:focus-visible .lnl-billing-chevron,
.lnl-billing-trigger[data-state='open'] .lnl-billing-chevron {
  background: color-mix(in srgb, var(--lnl-green) 15%, transparent);
  color: var(--lnl-green);
}

@media (hover: hover) and (pointer: fine) {
  .lnl-billing-trigger:hover .lnl-billing-chevron {
    background: color-mix(in srgb, var(--lnl-green) 15%, transparent);
    color: var(--lnl-green);
  }
}

.lnl-billing-trigger[data-state='open'] .lnl-billing-chevron {
  transform: rotate(180deg);
}

.lnl-billing-trigger:focus-visible {
  border-radius: 7px;
  outline: 2px solid color-mix(in srgb, var(--lnl-green) 42%, transparent);
  outline-offset: 2px;
}

.lnl-billing-menu {
  z-index: var(--lnl-z-dropdown, 105);
  min-width: 132px;
  padding: 6px;
  border: 1px solid color-mix(in srgb, var(--lnl-green) 36%, var(--border));
  border-radius: var(--lnl-radius-control);
  background: var(--popover);
  box-shadow:
    inset 0 1px 0 color-mix(in srgb, white 10%, transparent),
    var(--lnl-shadow-card-hover);
  color: var(--popover-foreground);
  transform-origin: var(--reka-dropdown-menu-content-transform-origin);
}

.lnl-billing-menu[data-state='open'] {
  animation: lnl-billing-menu-in 160ms var(--lnl-ease-out);
}

.lnl-billing-menu[data-state='closed'] {
  animation: lnl-billing-menu-out 120ms cubic-bezier(0.4, 0, 1, 1) forwards;
}

.lnl-billing-menu[data-side='top'][data-state='open'] {
  animation: lnl-billing-menu-in-top 160ms var(--lnl-ease-out);
}

.lnl-billing-menu[data-side='top'][data-state='closed'] {
  animation: lnl-billing-menu-out-top 120ms cubic-bezier(0.4, 0, 1, 1) forwards;
}

.lnl-billing-menu-title {
  padding: 5px 8px 7px;
  color: var(--muted-foreground);
  font: 600 9.5px/1.2 var(--font-mono);
  letter-spacing: 0.1em;
}

.lnl-billing-menu-group {
  position: relative;
  isolation: isolate;
}

.lnl-billing-menu-slider {
  position: absolute;
  z-index: 0;
  top: 0;
  right: 0;
  left: 0;
  height: 36px;
  border: 1px solid color-mix(in srgb, var(--lnl-green) 28%, transparent);
  border-radius: 7px;
  background: color-mix(in srgb, var(--lnl-green) 11%, transparent);
  transform: translate3d(0, calc(var(--period-index, 0) * 36px), 0);
  transition: transform 240ms var(--lnl-ease-spring, cubic-bezier(0.34, 1.32, 0.64, 1));
  pointer-events: none;
}

.lnl-billing-menu-item {
  position: relative;
  z-index: 1;
  display: grid;
  grid-template-columns: 17px minmax(0, 1fr);
  align-items: center;
  height: 36px;
  min-height: 36px;
  padding: 0 8px;
  border-radius: 7px;
  outline: none;
  font-size: 12px;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color 140ms var(--lnl-ease-out),
    color 140ms var(--lnl-ease-out);
}

.lnl-billing-menu-item[data-highlighted] {
  background: color-mix(in srgb, var(--lnl-green) 9%, transparent);
}

.lnl-billing-menu-check {
  display: grid;
  place-items: center;
  color: var(--lnl-green);
  transition:
    opacity 140ms var(--lnl-ease-out),
    transform 160ms var(--lnl-ease-spring, cubic-bezier(0.34, 1.32, 0.64, 1));
}

@keyframes lnl-billing-menu-in {
  from {
    opacity: 0;
    transform: translate3d(0, -4px, 0) scale(0.97);
  }
}

@keyframes lnl-billing-menu-out {
  to {
    opacity: 0;
    transform: translate3d(0, -3px, 0) scale(0.97);
  }
}

@keyframes lnl-billing-menu-in-top {
  from {
    opacity: 0;
    transform: translate3d(0, 4px, 0) scale(0.97);
  }
}

@keyframes lnl-billing-menu-out-top {
  to {
    opacity: 0;
    transform: translate3d(0, 3px, 0) scale(0.97);
  }
}

@media (prefers-reduced-motion: reduce) {
  .lnl-billing-menu,
  .lnl-billing-chevron,
  .lnl-billing-menu-slider {
    animation: none;
    transition: none;
  }
}

html.is-motion-reduced .lnl-billing-menu,
html.is-motion-reduced .lnl-billing-chevron,
html.is-motion-reduced .lnl-billing-menu-slider {
  animation: none;
  transition: none;
}
</style>
