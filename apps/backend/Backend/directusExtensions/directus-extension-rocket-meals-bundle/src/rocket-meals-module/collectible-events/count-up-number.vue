<script setup lang="ts">
/**
 * A number that counts up instead of jumping: every new `value` is queued in a `CountUpBuffer`
 * (two values wait at most) and reached evenly over `stepDurationMs`, the poll interval of the
 * page. Digits keep their width (tabular numbers), so the number does not wobble while counting.
 */
import { CountUpBuffer } from 'repo-depkit-common/src/CountUpBuffer';
import { computed, onBeforeUnmount, ref, watch } from 'vue';

const props = withDefaults(defineProps<{ value?: number; stepDurationMs?: number; language?: string }>(), {
  value: undefined,
  stepDurationMs: CountUpBuffer.DEFAULT_STEP_DURATION_MS,
  language: undefined,
});

/** How often the shown value is updated while it climbs. */
const TICK_MS = 80;

const buffer = new CountUpBuffer({ stepDurationMs: props.stepDurationMs });
const shown = ref<number | undefined>();
const timer: { id?: ReturnType<typeof setInterval> } = {};

function tick() {
  const now = Date.now();
  shown.value = buffer.getValue(now);
  if (!buffer.isAnimating(now) && buffer.getQueueLength() === 0) {
    clearInterval(timer.id);
    timer.id = undefined;
  }
}

watch(
  () => props.value,
  value => {
    if (value === undefined || value === null) {
      return;
    }
    buffer.push(value, Date.now());
    tick();
    if (!timer.id && buffer.isAnimating(Date.now())) {
      timer.id = setInterval(tick, TICK_MS);
    }
  },
  { immediate: true }
);

onBeforeUnmount(() => clearInterval(timer.id));

const text = computed(() => (shown.value === undefined ? '…' : new Intl.NumberFormat(props.language).format(shown.value)));
</script>

<template>
  <span class="count-up-number">{{ text }}</span>
</template>

<style scoped>
.count-up-number {
  font-variant-numeric: tabular-nums;
}
</style>
