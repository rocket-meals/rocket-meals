<script setup lang="ts">
/**
 * Page "Sammel Events": one collectible event at a glance. How long it still runs (countdown and
 * progress), how many took part and how many items they collected, how the items are spread over
 * the participants (box plot and distribution), how the participants came in day by day, which
 * hiding places were found how often, and a list of all events to switch between them.
 *
 * Participants and collected items are asked every 10 seconds (`collectible-event-stats` endpoint,
 * the same numbers the app shows) and count up to the new value instead of jumping. Everything
 * else reloads once a minute, the countdown ticks on its own. The data rules live in
 * `CollectibleEventsStatsHelper`.
 */
import { useApi } from '@directus/extensions-sdk';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { useAppExtensionTranslate } from '../../helpers/app-extensions/useAppExtensionTranslate';
import { CollectibleEventPhase, CollectibleEventsStatsHelper, type CollectibleStatsEvent, type CollectibleStatsParticipant } from '../../helpers/rocket-meals-module/CollectibleEventsStatsHelper';
import { RocketMealsModulePages } from '../../helpers/rocket-meals-module/RocketMealsModulePages';
import { BackendTranslationKeys } from '../../helpers/translations/BackendTranslationKeys';
import { CollectibleEventStatsHelper } from 'repo-depkit-common/src/CollectibleEvents';
import ModuleNavigation from '../module-navigation.vue';
import CountUpNumber from './count-up-number.vue';

const props = defineProps<{ eventId?: string }>();

const api = useApi();
const router = useRouter();
const { translate, language } = useAppExtensionTranslate();

const page = RocketMealsModulePages.COLLECTIBLE_EVENTS;
const Helper = CollectibleEventsStatsHelper;

const now = ref(new Date());
const loading = ref(false);
const loadError = ref(false);
const eventsLoaded = ref(false);
const events = ref<CollectibleStatsEvent[]>([]);
const participantsPerEvent = ref<Record<string, number>>({});
const participants = ref<CollectibleStatsParticipant[]>([]);
const participantsEventId = ref<string | undefined>();
const contactDetailsCount = ref<number | undefined>();
const timers: { refresh?: ReturnType<typeof setInterval>; clock?: ReturnType<typeof setInterval>; live?: ReturnType<typeof setInterval> } = {};
/** Totals of the endpoint, polled every 10 seconds. */
const liveStats = ref<{ eventId: string; participants: number; collectedItems: number } | undefined>();

// ---------------------------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------------------------

const selectedEvent = computed<CollectibleStatsEvent | undefined>(() => {
  if (props.eventId) {
    return events.value.find(event => String(event.id) === props.eventId);
  }
  return Helper.chooseDefaultEvent(events.value, now.value);
});

async function loadEvents() {
  const [eventsResponse, perEventResponse] = await Promise.all([api.get(Helper.EVENTS_ENDPOINT, { params: Helper.buildEventsQuery() }), api.get(Helper.PARTICIPANTS_ENDPOINT, { params: Helper.buildParticipantsPerEventQuery() }).catch(() => undefined)]);
  events.value = (eventsResponse.data?.data ?? []) as CollectibleStatsEvent[];
  participantsPerEvent.value = Helper.readParticipantsPerEvent(perEventResponse?.data?.data);
  eventsLoaded.value = true;
}

async function loadParticipants(event: CollectibleStatsEvent | undefined) {
  if (!event) {
    participants.value = [];
    participantsEventId.value = undefined;
    contactDetailsCount.value = undefined;
    return;
  }
  const eventId = String(event.id);
  const [participantsResponse, contactResponse] = await Promise.all([api.get(Helper.PARTICIPANTS_ENDPOINT, { params: Helper.buildParticipantsQuery(eventId) }), event.ask_for_contact_details ? api.get(Helper.PARTICIPANTS_ENDPOINT, { params: Helper.buildContactDetailsCountQuery(eventId) }).catch(() => undefined) : Promise.resolve(undefined)]);
  // Another event was chosen while this one loaded: keep the newer one.
  if (selectedEvent.value && String(selectedEvent.value.id) !== eventId) {
    return;
  }
  participants.value = (participantsResponse.data?.data ?? []) as CollectibleStatsParticipant[];
  participantsEventId.value = eventId;
  contactDetailsCount.value = contactResponse ? Helper.readAggregateCount(contactResponse.data?.data) : undefined;
}

async function loadLiveStats() {
  const event = selectedEvent.value;
  if (!event) {
    return;
  }
  const eventId = String(event.id);
  try {
    const response = await api.get(CollectibleEventStatsHelper.getPath(eventId));
    const stats = CollectibleEventStatsHelper.parseResponse(response.data);
    if (stats && selectedEvent.value && String(selectedEvent.value.id) === eventId) {
      liveStats.value = { eventId, participants: stats.participants, collectedItems: stats.collected_items };
    }
  } catch {
    // The full reload still shows the numbers, they just do not move between two reloads.
  }
}

async function reload() {
  if (loading.value) {
    return;
  }
  loading.value = true;
  try {
    await loadEvents();
    await Promise.all([loadParticipants(selectedEvent.value), loadLiveStats()]);
    loadError.value = false;
  } catch {
    loadError.value = true;
  } finally {
    loading.value = false;
  }
}

watch(
  () => props.eventId,
  async () => {
    if (!eventsLoaded.value) {
      return;
    }
    liveStats.value = undefined;
    try {
      await Promise.all([loadParticipants(selectedEvent.value), loadLiveStats()]);
      loadError.value = false;
    } catch {
      loadError.value = true;
    }
  }
);

onMounted(() => {
  void reload();
  timers.refresh = setInterval(reload, Helper.REFRESH_INTERVAL_MS);
  timers.live = setInterval(loadLiveStats, CollectibleEventStatsHelper.POLL_INTERVAL_MS);
  timers.clock = setInterval(() => {
    now.value = new Date();
  }, Helper.CLOCK_INTERVAL_MS);
});

onBeforeUnmount(() => {
  clearInterval(timers.refresh);
  clearInterval(timers.clock);
  clearInterval(timers.live);
});

// ---------------------------------------------------------------------------------------------
// Event header
// ---------------------------------------------------------------------------------------------

function eventTitle(event: CollectibleStatsEvent): string {
  return Helper.getEventTitle(event, language.value) ?? translate(BackendTranslationKeys.rocket_meals_module_collectible_events_untitled);
}

function formatDate(value: string | Date | null | undefined, withTime = true): string {
  if (!value) {
    return '?';
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '?';
  }
  return new Intl.DateTimeFormat(language.value, withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' }).format(date);
}

function timeRange(event: CollectibleStatsEvent, withTime = true): string {
  return translate(BackendTranslationKeys.rocket_meals_module_collectible_events_time_range, { start: formatDate(event.date_start, withTime), end: formatDate(event.date_end, withTime) });
}

function phaseLabel(phase: CollectibleEventPhase): string {
  switch (phase) {
    case CollectibleEventPhase.UPCOMING:
      return translate(BackendTranslationKeys.rocket_meals_module_collectible_events_phase_upcoming);
    case CollectibleEventPhase.ENDED:
      return translate(BackendTranslationKeys.rocket_meals_module_collectible_events_phase_ended);
    default:
      return translate(BackendTranslationKeys.rocket_meals_module_collectible_events_phase_running);
  }
}

function statusLabel(status: string | null | undefined): string {
  switch (status) {
    case 'published':
      return translate(BackendTranslationKeys.rocket_meals_module_collectible_events_status_published);
    case 'archived':
      return translate(BackendTranslationKeys.archived);
    default:
      return translate(BackendTranslationKeys.draft);
  }
}

const eventChoices = computed(() => events.value.map(event => ({ text: `${eventTitle(event)} (${timeRange(event, false)})`, value: String(event.id) })));

function selectEvent(eventId: string | null) {
  if (eventId) {
    void router.push(Helper.getPageRoute(eventId));
  }
}

const countdown = computed(() => (selectedEvent.value ? Helper.getCountdown(selectedEvent.value, now.value) : undefined));

const countdownUnits = computed(() =>
  countdown.value
    ? [
        { key: 'days', value: countdown.value.days, label: translate(BackendTranslationKeys.rocket_meals_module_collectible_events_days) },
        { key: 'hours', value: countdown.value.hours, label: translate(BackendTranslationKeys.rocket_meals_module_collectible_events_hours) },
        { key: 'minutes', value: countdown.value.minutes, label: translate(BackendTranslationKeys.rocket_meals_module_collectible_events_minutes) },
      ]
    : []
);

// ---------------------------------------------------------------------------------------------
// Numbers
// ---------------------------------------------------------------------------------------------

/** The participants of the chosen event are loaded: before that the totals would count up from 0. */
const participantsLoaded = computed(() => Boolean(selectedEvent.value) && participantsEventId.value === String(selectedEvent.value?.id));
const shownParticipants = computed(() => (selectedEvent.value && participantsEventId.value === String(selectedEvent.value.id) ? participants.value : []));
const maxItems = computed(() => Helper.getMaxItems(selectedEvent.value));
const counts = computed(() => Helper.getCollectedCounts(shownParticipants.value));
const totalItems = computed(() => Helper.sum(counts.value));
const boxPlot = computed(() => Helper.buildBoxPlot(counts.value));
const completed = computed(() => Helper.countCompleted(counts.value, maxItems.value));
const days = computed(() => (selectedEvent.value ? Helper.buildParticipantsPerDay(shownParticipants.value, selectedEvent.value, now.value) : []));
const newToday = computed(() => {
  const todayKey = Helper.getLocalDayKey(now.value);
  return days.value.find(day => day.day === todayKey)?.count;
});
const spots = computed(() => Helper.buildSpotStats(shownParticipants.value, Helper.getEnabledSpots(selectedEvent.value)));

function number(value: number, fractionDigits = 1): string {
  return Helper.formatNumber(value, language.value, fractionDigits);
}

function percent(share: number): string {
  return Helper.formatPercent(share, language.value);
}

function shareOfParticipants(count: number | undefined): string | undefined {
  const total = shownParticipants.value.length;
  return count === undefined || total === 0 ? undefined : translate(BackendTranslationKeys.rocket_meals_module_collectible_events_share_of_participants, { percent: percent(count / total) });
}

/** `countUp`: the raw number, shown with `count-up-number` so it climbs to every new value. */
type Kpi = { key: string; icon: string; value: string; countUp?: number; label: string; note?: string; accent?: boolean };

const liveForSelected = computed(() => (liveStats.value && selectedEvent.value && liveStats.value.eventId === String(selectedEvent.value.id) ? liveStats.value : undefined));
/** The newer of both sources: the endpoint every 10 seconds, the participant list every minute. */
const totalParticipants = computed(() => Math.max(shownParticipants.value.length, liveForSelected.value?.participants ?? 0));
const totalCollectedItems = computed(() => Math.max(totalItems.value, liveForSelected.value?.collectedItems ?? 0));

const kpis = computed<Kpi[]>(() => {
  const list: Kpi[] = [
    {
      key: 'participants',
      icon: 'group',
      value: number(totalParticipants.value, 0),
      countUp: participantsLoaded.value ? totalParticipants.value : undefined,
      label: translate(BackendTranslationKeys.rocket_meals_module_collectible_events_participants),
      note: newToday.value && countdown.value?.phase === CollectibleEventPhase.RUNNING ? `+${number(newToday.value, 0)} ${translate(BackendTranslationKeys.rocket_meals_module_collectible_events_today)}` : undefined,
      accent: true,
    },
    {
      key: 'items',
      icon: 'redeem',
      value: number(totalCollectedItems.value, 0),
      countUp: participantsLoaded.value ? totalCollectedItems.value : undefined,
      label: translate(BackendTranslationKeys.rocket_meals_module_collectible_events_collected_items),
      note: maxItems.value > 0 ? translate(BackendTranslationKeys.rocket_meals_module_collectible_events_collected_items_of, { max: maxItems.value }) : undefined,
      accent: true,
    },
    {
      key: 'average',
      icon: 'functions',
      value: boxPlot.value ? number(boxPlot.value.mean) : '0',
      label: translate(BackendTranslationKeys.rocket_meals_module_collectible_events_average),
      note: boxPlot.value ? translate(BackendTranslationKeys.rocket_meals_module_collectible_events_median_hint, { median: number(boxPlot.value.median) }) : undefined,
    },
    {
      key: 'completed',
      icon: 'emoji_events',
      value: number(completed.value, 0),
      label: translate(BackendTranslationKeys.rocket_meals_module_collectible_events_completed),
      note: shareOfParticipants(completed.value),
    },
  ];
  if (selectedEvent.value?.ask_for_contact_details && contactDetailsCount.value !== undefined) {
    list.push({
      key: 'contact',
      icon: 'contact_mail',
      value: number(contactDetailsCount.value, 0),
      label: translate(BackendTranslationKeys.rocket_meals_module_collectible_events_contact_details),
      note: shareOfParticipants(contactDetailsCount.value),
    });
  }
  return list;
});

// ---------------------------------------------------------------------------------------------
// Box plot (horizontal, with every participant as a dot below the box)
// ---------------------------------------------------------------------------------------------

const BOX = { width: 420, left: 16, right: 16, boxTop: 18, boxHeight: 44, dotsTop: 78, dotsHeight: 34, axisY: 124, height: 146 };
const boxScaleMax = computed(() => Math.max(1, maxItems.value, boxPlot.value?.max ?? 0));
const boxTicks = computed(() => Helper.getAxisTicks(boxScaleMax.value, 10));

function boxX(value: number): number {
  return BOX.left + (value / boxScaleMax.value) * (BOX.width - BOX.left - BOX.right);
}

/** Every participant as a dot, spread a little up and down (always the same way) so equal values do not cover each other. */
const boxDots = computed(() =>
  counts.value.map((value, index) => ({
    key: index,
    x: boxX(value) + (((index * 7) % 5) - 2) * 1.2,
    y: BOX.dotsTop + (((index * 37) % 23) / 22) * BOX.dotsHeight,
  }))
);

const boxSummary = computed(() =>
  boxPlot.value
    ? [
        { key: 'min', label: translate(BackendTranslationKeys.rocket_meals_module_collectible_events_minimum), value: number(boxPlot.value.min) },
        { key: 'q1', label: translate(BackendTranslationKeys.rocket_meals_module_collectible_events_lower_quartile), value: number(boxPlot.value.q1) },
        { key: 'median', label: translate(BackendTranslationKeys.rocket_meals_module_collectible_events_median), value: number(boxPlot.value.median), strong: true },
        { key: 'q3', label: translate(BackendTranslationKeys.rocket_meals_module_collectible_events_upper_quartile), value: number(boxPlot.value.q3) },
        { key: 'max', label: translate(BackendTranslationKeys.rocket_meals_module_collectible_events_maximum), value: number(boxPlot.value.max) },
        { key: 'mean', label: translate(BackendTranslationKeys.rocket_meals_module_collectible_events_mean), value: number(boxPlot.value.mean) },
      ]
    : []
);

// ---------------------------------------------------------------------------------------------
// Distribution (histogram)
// ---------------------------------------------------------------------------------------------

const HIST = { height: 160, labelSpace: 20, valueSpace: 16, slotMin: 16, width: 420 };
const histogram = computed(() => Helper.buildHistogram(counts.value, maxItems.value));
const histogramMax = computed(() => Math.max(1, ...histogram.value.map(bar => bar.count)));
const histogramSlot = computed(() => Math.max(HIST.slotMin, HIST.width / Math.max(1, histogram.value.length)));
const histogramWidth = computed(() => histogramSlot.value * histogram.value.length);
const histogramLabelEvery = computed(() => Math.max(1, Math.ceil(histogram.value.length / 16)));
const histogramBars = computed(() =>
  histogram.value.map(bar => {
    const height = bar.count ? Math.max(2, (bar.count / histogramMax.value) * (HIST.height - HIST.valueSpace)) : 0;
    const width = histogramSlot.value * 0.7;
    return {
      ...bar,
      x: bar.items * histogramSlot.value + (histogramSlot.value - width) / 2,
      width,
      y: HIST.height - height,
      height,
      complete: maxItems.value > 0 && bar.items >= maxItems.value,
      title: translate(BackendTranslationKeys.rocket_meals_module_collectible_events_histogram_bar, { count: bar.count, items: bar.items }),
    };
  })
);

// ---------------------------------------------------------------------------------------------
// Participants over time
// ---------------------------------------------------------------------------------------------

const DAYS = { height: 160, labelSpace: 20, valueSpace: 18, slotMin: 14, width: 420 };
const daysSlot = computed(() => Math.max(DAYS.slotMin, DAYS.width / Math.max(1, days.value.length)));
const daysWidth = computed(() => daysSlot.value * Math.max(1, days.value.length));
const daysMax = computed(() => Math.max(1, ...days.value.map(day => day.count)));
const daysTotalMax = computed(() => Math.max(1, days.value[days.value.length - 1]?.total ?? 0));
const daysLabelEvery = computed(() => Math.max(1, Math.ceil(days.value.length / 12)));
const dayFormat = computed(() => new Intl.DateTimeFormat(language.value, { day: 'numeric', month: 'numeric' }));
const dayBars = computed(() =>
  days.value.map((day, index) => {
    const height = day.count ? Math.max(2, (day.count / daysMax.value) * (DAYS.height - DAYS.valueSpace)) : 0;
    const width = daysSlot.value * 0.62;
    return {
      ...day,
      index,
      label: dayFormat.value.format(day.date),
      x: index * daysSlot.value + (daysSlot.value - width) / 2,
      center: index * daysSlot.value + daysSlot.value / 2,
      width,
      y: DAYS.height - height,
      height,
      totalY: DAYS.height - (day.total / daysTotalMax.value) * (DAYS.height - DAYS.valueSpace),
      today: day.day === Helper.getLocalDayKey(now.value),
      title: translate(BackendTranslationKeys.rocket_meals_module_collectible_events_per_day_bar, { date: formatDate(day.date, false), count: day.count, total: day.total }),
    };
  })
);
const totalLine = computed(() => dayBars.value.map(bar => `${bar.center},${bar.totalY}`).join(' '));
const lastDayBar = computed(() => dayBars.value[dayBars.value.length - 1]);

// ---------------------------------------------------------------------------------------------
// All events
// ---------------------------------------------------------------------------------------------

const eventRows = computed(() =>
  events.value.map(event => ({
    event,
    id: String(event.id),
    title: eventTitle(event),
    range: timeRange(event, false),
    phase: Helper.getPhase(event, now.value),
    participants: participantsPerEvent.value[String(event.id)] ?? 0,
    selected: selectedEvent.value ? String(selectedEvent.value.id) === String(event.id) : false,
  }))
);
const eventRowsMax = computed(() => Math.max(1, ...eventRows.value.map(row => row.participants)));
</script>

<template>
  <private-view :title="translate(page.labelKey)" :icon="page.icon">
    <template #headline>
      <v-breadcrumb :items="[{ name: RocketMealsModulePages.MODULE_NAME, to: RocketMealsModulePages.getRoute() }]" />
    </template>

    <template #navigation>
      <module-navigation />
    </template>

    <template #actions>
      <div v-if="eventChoices.length > 1" class="event-select"><v-select :model-value="selectedEvent ? String(selectedEvent.id) : null" :items="eventChoices" :placeholder="translate(BackendTranslationKeys.rocket_meals_module_collectible_events_event)" @update:model-value="selectEvent" /></div>
      <v-button v-tooltip.bottom="translate(BackendTranslationKeys.rocket_meals_module_refresh)" rounded icon secondary :loading="loading" @click="reload">
        <v-icon name="refresh" />
      </v-button>
    </template>

    <div class="collectible-events">
      <v-notice v-if="loadError" type="danger">{{ translate(BackendTranslationKeys.rocket_meals_module_load_failed) }}</v-notice>

      <div v-if="eventsLoaded && !selectedEvent" class="empty-page">
        <v-icon name="redeem" x-large />
        <p>{{ translate(BackendTranslationKeys.rocket_meals_module_collectible_events_none) }}</p>
      </div>

      <template v-if="selectedEvent && countdown">
        <!-- Hero: title, time range and countdown -->
        <section class="hero" :class="`phase-${countdown.phase}`">
          <div class="hero-main">
            <div class="hero-chips">
              <span class="chip phase">
                <span v-if="countdown.phase === CollectibleEventPhase.RUNNING" class="pulse" aria-hidden="true" />
                {{ phaseLabel(countdown.phase) }}
              </span>
              <span v-if="selectedEvent.status !== 'published'" class="chip warning">
                <v-icon name="visibility_off" x-small />
                {{ statusLabel(selectedEvent.status) }}: {{ translate(BackendTranslationKeys.rocket_meals_module_collectible_events_not_published) }}
              </span>
              <span v-if="selectedEvent.repeat_every_year" class="chip">
                <v-icon name="event_repeat" x-small />
                {{ translate(BackendTranslationKeys.rocket_meals_module_collectible_events_repeats_yearly) }}
              </span>
            </div>
            <h1 class="hero-title">{{ eventTitle(selectedEvent) }}</h1>
            <div class="hero-range">
              <v-icon name="date_range" small />
              {{ timeRange(selectedEvent) }}
            </div>
            <router-link class="hero-edit" :to="Helper.getContentRoute(String(selectedEvent.id))">
              <v-icon name="edit" x-small />
              {{ translate(BackendTranslationKeys.rocket_meals_module_collectible_events_edit) }}
            </router-link>
          </div>

          <div class="hero-countdown">
            <template v-if="countdown.phase !== CollectibleEventPhase.ENDED">
              <div class="countdown-label type-label">
                {{ countdown.phase === CollectibleEventPhase.UPCOMING ? translate(BackendTranslationKeys.rocket_meals_module_collectible_events_starts_in) : translate(BackendTranslationKeys.rocket_meals_module_collectible_events_ends_in) }}
              </div>
              <div class="countdown-units">
                <div v-for="unit in countdownUnits" :key="unit.key" class="countdown-unit">
                  <span class="countdown-value">{{ unit.value }}</span>
                  <span class="countdown-unit-label">{{ unit.label }}</span>
                </div>
              </div>
            </template>
            <div v-else class="countdown-ended">
              <v-icon name="flag" />
              {{ translate(BackendTranslationKeys.rocket_meals_module_collectible_events_ended_on, { date: formatDate(selectedEvent.date_end) }) }}
            </div>
            <div class="progress" role="progressbar" :aria-valuenow="Math.round(countdown.progress * 100)" aria-valuemin="0" aria-valuemax="100">
              <div class="progress-fill" :style="{ inlineSize: `${countdown.progress * 100}%` }" />
            </div>
            <div class="progress-label type-note">
              <span v-if="countdown.phase !== CollectibleEventPhase.UPCOMING">{{ translate(BackendTranslationKeys.rocket_meals_module_collectible_events_progress, { day: countdown.currentDay, total: countdown.totalDays }) }}</span>
              <span>{{ percent(countdown.progress) }}</span>
            </div>
          </div>
        </section>

        <!-- KPIs -->
        <div class="kpis">
          <div v-for="kpi in kpis" :key="kpi.key" class="kpi" :class="{ accent: kpi.accent }">
            <div class="kpi-icon"><v-icon :name="kpi.icon" /></div>
            <div class="kpi-body">
              <span class="kpi-value"
                ><count-up-number v-if="kpi.key === 'participants' || kpi.key === 'items'" :value="kpi.countUp" :step-duration-ms="CollectibleEventStatsHelper.POLL_INTERVAL_MS" :language="language" /><template v-else>{{ kpi.value }}</template></span
              >
              <span class="kpi-label">{{ kpi.label }}</span>
              <span v-if="kpi.note" class="kpi-note type-note">{{ kpi.note }}</span>
            </div>
          </div>
        </div>

        <div v-if="shownParticipants.length === 0 && !loading" class="panel empty type-note">
          <v-icon name="hourglass_empty" />
          {{ translate(BackendTranslationKeys.rocket_meals_module_collectible_events_no_participants) }}
        </div>

        <template v-else>
          <div class="columns">
            <!-- Box plot -->
            <section class="panel">
              <h2 class="panel-title type-label">{{ translate(BackendTranslationKeys.rocket_meals_module_collectible_events_boxplot) }}</h2>
              <svg v-if="boxPlot" class="chart" :viewBox="`0 0 ${BOX.width} ${BOX.height}`" role="img" :aria-label="translate(BackendTranslationKeys.rocket_meals_module_collectible_events_boxplot)">
                <g class="grid">
                  <line v-for="tick in boxTicks" :key="`g${tick}`" :x1="boxX(tick)" :x2="boxX(tick)" :y1="BOX.boxTop - 8" :y2="BOX.axisY - 10" />
                </g>
                <!-- whiskers -->
                <line class="whisker" :x1="boxX(boxPlot.lowerWhisker)" :x2="boxX(boxPlot.q1)" :y1="BOX.boxTop + BOX.boxHeight / 2" :y2="BOX.boxTop + BOX.boxHeight / 2" />
                <line class="whisker" :x1="boxX(boxPlot.q3)" :x2="boxX(boxPlot.upperWhisker)" :y1="BOX.boxTop + BOX.boxHeight / 2" :y2="BOX.boxTop + BOX.boxHeight / 2" />
                <line class="whisker" :x1="boxX(boxPlot.lowerWhisker)" :x2="boxX(boxPlot.lowerWhisker)" :y1="BOX.boxTop + 10" :y2="BOX.boxTop + BOX.boxHeight - 10" />
                <line class="whisker" :x1="boxX(boxPlot.upperWhisker)" :x2="boxX(boxPlot.upperWhisker)" :y1="BOX.boxTop + 10" :y2="BOX.boxTop + BOX.boxHeight - 10" />
                <!-- box -->
                <rect class="box" :x="boxX(boxPlot.q1)" :y="BOX.boxTop" :width="Math.max(2, boxX(boxPlot.q3) - boxX(boxPlot.q1))" :height="BOX.boxHeight" rx="6">
                  <title>{{ translate(BackendTranslationKeys.rocket_meals_module_collectible_events_lower_quartile) }} {{ number(boxPlot.q1) }}, {{ translate(BackendTranslationKeys.rocket_meals_module_collectible_events_upper_quartile) }} {{ number(boxPlot.q3) }}</title>
                </rect>
                <line class="median" :x1="boxX(boxPlot.median)" :x2="boxX(boxPlot.median)" :y1="BOX.boxTop" :y2="BOX.boxTop + BOX.boxHeight">
                  <title>{{ translate(BackendTranslationKeys.rocket_meals_module_collectible_events_median) }} {{ number(boxPlot.median) }}</title>
                </line>
                <path class="mean" :d="`M ${boxX(boxPlot.mean)} ${BOX.boxTop + BOX.boxHeight / 2 - 6} l 6 6 l -6 6 l -6 -6 z`">
                  <title>{{ translate(BackendTranslationKeys.rocket_meals_module_collectible_events_mean) }} {{ number(boxPlot.mean) }}</title>
                </path>
                <!-- outliers -->
                <circle v-for="outlier in boxPlot.outliers" :key="`o${outlier.value}`" class="outlier" :cx="boxX(outlier.value)" :cy="BOX.boxTop + BOX.boxHeight / 2" r="5">
                  <title>{{ translate(BackendTranslationKeys.rocket_meals_module_collectible_events_outlier, { count: outlier.count, items: outlier.value }) }}</title>
                </circle>
                <!-- every participant -->
                <circle v-for="dot in boxDots" :key="`d${dot.key}`" class="dot" :cx="dot.x" :cy="dot.y" r="2.6" />
                <!-- axis -->
                <line class="axis" :x1="BOX.left" :x2="BOX.width - BOX.right" :y1="BOX.axisY - 10" :y2="BOX.axisY - 10" />
                <text v-for="tick in boxTicks" :key="`t${tick}`" class="tick" :x="boxX(tick)" :y="BOX.axisY + 6" text-anchor="middle">{{ tick }}</text>
                <text class="axis-title" :x="BOX.width - BOX.right" :y="BOX.height - 2" text-anchor="end">{{ translate(BackendTranslationKeys.rocket_meals_module_collectible_events_items_axis) }}</text>
              </svg>
              <div class="five-numbers">
                <div v-for="entry in boxSummary" :key="entry.key" class="five-number" :class="{ strong: entry.strong }">
                  <span class="five-number-value">{{ entry.value }}</span>
                  <span class="type-note">{{ entry.label }}</span>
                </div>
              </div>
              <p class="hint type-note">{{ translate(BackendTranslationKeys.rocket_meals_module_collectible_events_boxplot_hint) }}</p>
            </section>

            <!-- Distribution -->
            <section class="panel">
              <h2 class="panel-title type-label">{{ translate(BackendTranslationKeys.rocket_meals_module_collectible_events_histogram) }}</h2>
              <div class="chart-scroll">
                <svg class="chart" :viewBox="`0 0 ${histogramWidth} ${HIST.height + HIST.labelSpace}`" role="img" :aria-label="translate(BackendTranslationKeys.rocket_meals_module_collectible_events_histogram)">
                  <line class="axis" x1="0" :x2="histogramWidth" :y1="HIST.height" :y2="HIST.height" />
                  <g v-for="bar in histogramBars" :key="bar.items">
                    <rect class="bar" :class="{ complete: bar.complete }" :x="bar.x" :y="bar.y" :width="bar.width" :height="bar.height" rx="3">
                      <title>{{ bar.title }}</title>
                    </rect>
                    <text v-if="bar.count" class="bar-value" :x="bar.x + bar.width / 2" :y="bar.y - 4" text-anchor="middle">{{ bar.count }}</text>
                    <text v-if="bar.items % histogramLabelEvery === 0 || bar.complete" class="tick" :x="bar.x + bar.width / 2" :y="HIST.height + HIST.labelSpace - 5" text-anchor="middle">{{ bar.items }}</text>
                  </g>
                </svg>
              </div>
              <div class="legend type-note">
                <span><i class="swatch bar-swatch" />{{ translate(BackendTranslationKeys.rocket_meals_module_collectible_events_participants) }}</span>
                <span v-if="maxItems > 0"><i class="swatch complete-swatch" />{{ translate(BackendTranslationKeys.rocket_meals_module_collectible_events_completed) }}</span>
                <span class="legend-axis">{{ translate(BackendTranslationKeys.rocket_meals_module_collectible_events_items_axis) }}</span>
              </div>
            </section>
          </div>

          <div class="columns">
            <!-- Participants over time -->
            <section class="panel">
              <h2 class="panel-title type-label">{{ translate(BackendTranslationKeys.rocket_meals_module_collectible_events_per_day) }}</h2>
              <div class="chart-scroll">
                <svg class="chart" :viewBox="`0 0 ${daysWidth} ${DAYS.height + DAYS.labelSpace}`" role="img" :aria-label="translate(BackendTranslationKeys.rocket_meals_module_collectible_events_per_day)">
                  <line class="axis" x1="0" :x2="daysWidth" :y1="DAYS.height" :y2="DAYS.height" />
                  <g v-for="bar in dayBars" :key="bar.day">
                    <rect class="bar" :class="{ current: bar.today }" :x="bar.x" :y="bar.y" :width="bar.width" :height="bar.height" rx="3">
                      <title>{{ bar.title }}</title>
                    </rect>
                    <text v-if="bar.index % daysLabelEvery === 0" class="tick" :x="bar.center" :y="DAYS.height + DAYS.labelSpace - 5" text-anchor="middle">{{ bar.label }}</text>
                  </g>
                  <polyline class="total-line" :points="totalLine" />
                  <circle v-for="bar in dayBars" :key="`p${bar.day}`" class="total-point" :cx="bar.center" :cy="bar.totalY" r="2.5">
                    <title>{{ bar.title }}</title>
                  </circle>
                  <text v-if="lastDayBar" class="total-value" :x="Math.min(lastDayBar.center, daysWidth - 4)" :y="Math.max(12, lastDayBar.totalY - 7)" text-anchor="end">{{ lastDayBar.total }}</text>
                </svg>
              </div>
              <div class="legend type-note">
                <span><i class="swatch bar-swatch" />{{ translate(BackendTranslationKeys.rocket_meals_module_collectible_events_new_participants) }}</span>
                <span><i class="swatch line-swatch" />{{ translate(BackendTranslationKeys.rocket_meals_module_collectible_events_total_participants) }}</span>
              </div>
            </section>

            <!-- Hiding places -->
            <section class="panel">
              <h2 class="panel-title type-label">{{ translate(BackendTranslationKeys.rocket_meals_module_collectible_events_spots) }}</h2>
              <p class="hint type-note">{{ translate(BackendTranslationKeys.rocket_meals_module_collectible_events_spots_hint) }}</p>
              <div v-if="spots.length === 0" class="empty type-note">{{ translate(BackendTranslationKeys.rocket_meals_module_collectible_events_no_spots) }}</div>
              <ol v-else class="spots">
                <li v-for="(spot, index) in spots" :key="spot.spot" class="spot" :class="{ hardest: index >= spots.length - 3 && spots.length > 5 }">
                  <div class="spot-line">
                    <span class="spot-name">{{ translate(Helper.SPOT_LABEL_KEYS[spot.spot]) }}</span>
                    <span class="spot-value type-note">{{ translate(BackendTranslationKeys.rocket_meals_module_collectible_events_spot_count, { count: spot.count, total: shownParticipants.length }) }} · {{ percent(spot.share) }}</span>
                  </div>
                  <div class="spot-track">
                    <div class="spot-fill" :style="{ inlineSize: `${spot.share * 100}%` }" />
                  </div>
                </li>
              </ol>
            </section>
          </div>
        </template>

        <!-- All events -->
        <section v-if="eventRows.length > 1" class="panel">
          <h2 class="panel-title type-label">{{ translate(BackendTranslationKeys.rocket_meals_module_collectible_events_all_events) }}</h2>
          <div class="event-rows">
            <router-link v-for="row in eventRows" :key="row.id" class="event-row" :class="{ selected: row.selected }" :to="Helper.getPageRoute(row.id)">
              <div class="event-row-main">
                <span class="event-row-title">{{ row.title }}</span>
                <span class="type-note">{{ row.range }}</span>
              </div>
              <span class="chip small" :class="`phase-chip-${row.phase}`">{{ phaseLabel(row.phase) }}</span>
              <span v-if="row.event.status !== 'published'" class="chip small warning">{{ statusLabel(row.event.status) }}</span>
              <div class="event-row-bar">
                <div class="spot-track">
                  <div class="spot-fill" :style="{ inlineSize: `${(row.participants / eventRowsMax) * 100}%` }" />
                </div>
                <span class="type-note">{{ translate(BackendTranslationKeys.rocket_meals_module_collectible_events_participants_count, { count: row.participants }) }}</span>
              </div>
            </router-link>
          </div>
        </section>
      </template>
    </div>
  </private-view>
</template>

<style scoped>
.collectible-events {
  --ce-accent: var(--theme--primary);
  --ce-running: var(--theme--success, #2ecda7);
  --ce-upcoming: var(--theme--warning, #ffa439);
  --ce-ended: var(--theme--foreground-subdued);
  --ce-complete: var(--theme--success, #2ecda7);
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
  padding: var(--content-padding);
  padding-block-start: 0;
}

.event-select {
  inline-size: 24rem;
  max-inline-size: 40vw;
  margin-inline-end: 0.5rem;
}

.empty-page {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  align-items: center;
  padding: 4rem 1rem;
  color: var(--theme--foreground-subdued);
}

/* Hero */
.hero {
  --ce-phase: var(--ce-running);
  display: grid;
  grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
  gap: 1.5rem;
  padding: 1.5rem 1.75rem;
  background: radial-gradient(circle at 100% 0%, color-mix(in srgb, var(--ce-accent) 22%, transparent), transparent 60%), linear-gradient(135deg, color-mix(in srgb, var(--ce-accent) 10%, var(--theme--background-subdued)), var(--theme--background-subdued));
  border: var(--theme--border-width) solid color-mix(in srgb, var(--ce-accent) 30%, var(--theme--border-color-subdued));
  border-radius: calc(var(--theme--border-radius) * 2);
}

.hero.phase-upcoming {
  --ce-phase: var(--ce-upcoming);
}

.hero.phase-ended {
  --ce-phase: var(--ce-ended);
}

@media (max-width: 60rem) {
  .hero {
    grid-template-columns: minmax(0, 1fr);
  }
}

.hero-main {
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
  min-inline-size: 0;
}

.hero-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.chip {
  display: inline-flex;
  gap: 0.375rem;
  align-items: center;
  padding: 0.25rem 0.625rem;
  color: var(--theme--foreground);
  font-weight: 600;
  font-size: 0.8125rem;
  background: var(--theme--background);
  border: var(--theme--border-width) solid var(--theme--border-color-subdued);
  border-radius: 999px;
}

.chip.small {
  padding: 0.125rem 0.5rem;
  font-size: 0.75rem;
}

.chip.phase {
  color: var(--ce-phase);
  border-color: color-mix(in srgb, var(--ce-phase) 45%, transparent);
}

.chip.warning {
  color: var(--theme--warning, #ffa439);
  border-color: color-mix(in srgb, var(--theme--warning, #ffa439) 45%, transparent);
}

.phase-chip-running {
  color: var(--ce-running);
}

.phase-chip-upcoming {
  color: var(--ce-upcoming);
}

.phase-chip-ended {
  color: var(--ce-ended);
}

.pulse {
  inline-size: 0.5rem;
  block-size: 0.5rem;
  background: var(--ce-running);
  border-radius: 50%;
  animation: ce-pulse 1.8s infinite;
}

@keyframes ce-pulse {
  0% {
    box-shadow: 0 0 0 0 color-mix(in srgb, var(--ce-running) 60%, transparent);
  }
  100% {
    box-shadow: 0 0 0 0.5rem transparent;
  }
}

.hero-title {
  margin: 0;
  font-weight: 800;
  font-size: 2rem;
  line-height: 1.15;
}

.hero-range {
  display: inline-flex;
  gap: 0.375rem;
  align-items: center;
  color: var(--theme--foreground-subdued);
}

.hero-edit {
  display: inline-flex;
  gap: 0.25rem;
  align-items: center;
  align-self: flex-start;
  color: var(--ce-accent);
  font-size: 0.875rem;
  text-decoration: none;
}

.hero-edit:hover {
  text-decoration: underline;
}

.hero-countdown {
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
  justify-content: center;
}

.countdown-label {
  color: var(--theme--foreground-subdued);
}

.countdown-units {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.625rem;
}

.countdown-unit {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 0.75rem 0.5rem;
  background: var(--theme--background);
  border: var(--theme--border-width) solid var(--theme--border-color-subdued);
  border-radius: var(--theme--border-radius);
  box-shadow: 0 1px 2px color-mix(in srgb, var(--theme--foreground) 8%, transparent);
}

.countdown-value {
  color: var(--ce-phase);
  font-weight: 800;
  font-size: 2.5rem;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}

.countdown-unit-label {
  margin-block-start: 0.25rem;
  color: var(--theme--foreground-subdued);
  font-size: 0.8125rem;
}

.countdown-ended {
  display: inline-flex;
  gap: 0.5rem;
  align-items: center;
  font-weight: 700;
  font-size: 1.25rem;
}

.progress {
  block-size: 0.5rem;
  overflow: hidden;
  background: var(--theme--background-normal);
  border-radius: 999px;
}

.progress-fill {
  block-size: 100%;
  background: linear-gradient(90deg, color-mix(in srgb, var(--ce-phase) 60%, transparent), var(--ce-phase));
  border-radius: 999px;
  transition: inline-size 0.6s ease;
}

.progress-label {
  display: flex;
  justify-content: space-between;
}

/* KPIs */
.kpis {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
  gap: 0.75rem;
}

.kpi {
  display: flex;
  gap: 0.875rem;
  align-items: flex-start;
  padding: 1rem 1.125rem;
  background: var(--theme--background-subdued);
  border: var(--theme--border-width) solid var(--theme--border-color-subdued);
  border-radius: var(--theme--border-radius);
}

.kpi-icon {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  inline-size: 2.5rem;
  block-size: 2.5rem;
  color: var(--theme--foreground-subdued);
  background: var(--theme--background-normal);
  border-radius: 50%;
}

.kpi.accent .kpi-icon {
  color: var(--ce-accent);
  background: color-mix(in srgb, var(--ce-accent) 14%, transparent);
}

.kpi-body {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  min-inline-size: 0;
}

.kpi-value {
  font-weight: 800;
  font-size: 1.875rem;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
}

.kpi-label {
  font-weight: 600;
}

/* Panels */
.columns {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1.25rem;
  align-items: start;
}

@media (max-width: 70rem) {
  .columns {
    grid-template-columns: minmax(0, 1fr);
  }
}

.panel {
  display: flex;
  flex-direction: column;
  gap: 0.875rem;
  min-inline-size: 0;
  padding: 1rem 1.25rem;
  background: var(--theme--background-subdued);
  border: var(--theme--border-width) solid var(--theme--border-color-subdued);
  border-radius: var(--theme--border-radius);
}

.panel.empty {
  flex-direction: row;
  align-items: center;
  justify-content: center;
  padding: 2rem;
}

.panel-title {
  margin: 0;
}

.hint {
  margin: 0;
}

.chart-scroll {
  overflow-x: auto;
}

.chart {
  display: block;
  inline-size: 100%;
  block-size: auto;
  overflow: visible;
}

.chart .axis {
  stroke: var(--theme--border-color);
  stroke-width: 1;
}

.chart .grid line {
  stroke: var(--theme--border-color-subdued);
  stroke-dasharray: 2 4;
}

.chart .tick,
.chart .axis-title {
  fill: var(--theme--foreground-subdued);
  font-size: 11px;
}

.chart .bar {
  fill: color-mix(in srgb, var(--ce-accent) 55%, transparent);
}

.chart .bar.current {
  fill: var(--ce-accent);
}

.chart .bar.complete {
  fill: var(--ce-complete);
}

.chart .bar-value,
.chart .total-value {
  fill: var(--theme--foreground);
  font-weight: 600;
  font-size: 11px;
}

.chart .whisker {
  stroke: var(--theme--foreground-subdued);
  stroke-width: 2;
}

.chart .box {
  fill: color-mix(in srgb, var(--ce-accent) 22%, transparent);
  stroke: var(--ce-accent);
  stroke-width: 2;
}

.chart .median {
  stroke: var(--ce-accent);
  stroke-width: 4;
  stroke-linecap: round;
}

.chart .mean {
  fill: var(--theme--background);
  stroke: var(--theme--foreground);
  stroke-width: 1.5;
}

.chart .outlier {
  fill: var(--theme--background);
  stroke: var(--theme--danger);
  stroke-width: 2;
}

.chart .dot {
  fill: color-mix(in srgb, var(--ce-accent) 45%, transparent);
}

.chart .total-line {
  fill: none;
  stroke: var(--theme--foreground);
  stroke-width: 2;
  stroke-linejoin: round;
}

.chart .total-point {
  fill: var(--theme--foreground);
}

.five-numbers {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.5rem;
}

.five-number {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  padding: 0.5rem 0.625rem;
  background: var(--theme--background);
  border-radius: var(--theme--border-radius);
}

.five-number-value {
  font-weight: 700;
  font-size: 1.125rem;
  font-variant-numeric: tabular-nums;
}

.five-number.strong .five-number-value {
  color: var(--ce-accent);
}

.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem;
  align-items: center;
}

.legend span {
  display: inline-flex;
  gap: 0.375rem;
  align-items: center;
}

.legend-axis {
  margin-inline-start: auto;
}

.swatch {
  display: inline-block;
  inline-size: 0.75rem;
  block-size: 0.75rem;
  border-radius: 3px;
}

.bar-swatch {
  background: color-mix(in srgb, var(--ce-accent) 55%, transparent);
}

.complete-swatch {
  background: var(--ce-complete);
}

.line-swatch {
  block-size: 2px;
  background: var(--theme--foreground);
}

/* Hiding places */
.spots {
  display: flex;
  flex-direction: column;
  gap: 0.625rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.spot {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.spot-line {
  display: flex;
  gap: 0.75rem;
  justify-content: space-between;
}

.spot-name {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.spot-value {
  flex: none;
  font-variant-numeric: tabular-nums;
}

.spot-track {
  block-size: 0.5rem;
  overflow: hidden;
  background: var(--theme--background-normal);
  border-radius: 999px;
}

.spot-fill {
  block-size: 100%;
  background: var(--ce-accent);
  border-radius: 999px;
}

.spot.hardest .spot-fill {
  background: var(--theme--warning, #ffa439);
}

/* All events */
.event-rows {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}

.event-row {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) auto auto minmax(12rem, 1fr);
  gap: 0.75rem;
  align-items: center;
  padding: 0.625rem 0.75rem;
  color: inherit;
  text-decoration: none;
  border-radius: var(--theme--border-radius);
}

.event-row:hover {
  background: var(--theme--background-normal);
}

.event-row.selected {
  background: color-mix(in srgb, var(--ce-accent) 12%, transparent);
}

.event-row-main {
  display: flex;
  flex-direction: column;
  min-inline-size: 0;
}

.event-row-title {
  overflow: hidden;
  font-weight: 600;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.event-row-bar {
  display: grid;
  grid-column: 4;
  grid-template-columns: minmax(6rem, 1fr) auto;
  gap: 0.5rem;
  align-items: center;
}
</style>
