<script setup lang="ts">
/**
 * Page "Zusammenfassung" of the feature wishes (`feature-wishes/summary`): all published wishes
 * ranked by likes (duplicates count as likes of their original), to see at a glance what users want
 * most. The list can be downloaded as PDF, JSON, Excel or CSV (see `FeatureWishSummaryHelper`).
 */
import { useApi, useStores } from '@directus/extensions-sdk';
import { jsPDF } from 'jspdf';
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useAppExtensionTranslate } from '../../helpers/app-extensions/useAppExtensionTranslate';
import { FeatureWishModuleHelper, type FeatureWishListItem } from '../../helpers/rocket-meals-module/FeatureWishModuleHelper';
import { FeatureWishSummaryExportFormat, FeatureWishSummaryHelper, type FeatureWishSummaryHeaders, type FeatureWishSummaryRow } from '../../helpers/rocket-meals-module/FeatureWishSummaryHelper';
import { RocketMealsModulePages } from '../../helpers/rocket-meals-module/RocketMealsModulePages';
import { BackendTranslationKeys } from '../../helpers/translations/BackendTranslationKeys';
import ModuleNavigation from '../module-navigation.vue';
import ListContent from '../module-list/list-content.vue';
import FeatureWishChip from './feature-wish-chip.vue';

const api = useApi();
const router = useRouter();
const { useNotificationsStore } = useStores();
const notificationsStore = useNotificationsStore();
const { translate, formatDateTime } = useAppExtensionTranslate();

const page = RocketMealsModulePages.FEATURE_WISHES;

const wishes = ref<FeatureWishListItem[]>([]);
const loading = ref(false);
const loadError = ref(false);
const exporting = ref<FeatureWishSummaryExportFormat | null>(null);

/** Format names are names of file types, the same in every language. */
const FORMAT_LABELS: Record<FeatureWishSummaryExportFormat, string> = {
  [FeatureWishSummaryExportFormat.PDF]: 'PDF',
  [FeatureWishSummaryExportFormat.JSON]: 'JSON',
  [FeatureWishSummaryExportFormat.XLSX]: 'Excel',
  [FeatureWishSummaryExportFormat.CSV]: 'CSV',
};
const FORMAT_ICONS: Record<FeatureWishSummaryExportFormat, string> = {
  [FeatureWishSummaryExportFormat.PDF]: 'picture_as_pdf',
  [FeatureWishSummaryExportFormat.JSON]: 'data_object',
  [FeatureWishSummaryExportFormat.XLSX]: 'table_view',
  [FeatureWishSummaryExportFormat.CSV]: 'csv',
};

function getProgressLabel(progress: string | null | undefined): string {
  const presentation = FeatureWishModuleHelper.getProgressPresentation(progress);
  return presentation ? translate(presentation.labelKey) : '';
}

/** The wishes in the order of the rows, to show chips and open a wish. */
const rankedWishes = computed<FeatureWishListItem[]>(() => FeatureWishSummaryHelper.rank(wishes.value));
const rows = computed<FeatureWishSummaryRow[]>(() => FeatureWishSummaryHelper.buildRows(rankedWishes.value, { progressLabel: getProgressLabel, date: formatDateTime }));

const headers = computed<FeatureWishSummaryHeaders>(() => ({
  rank: translate(BackendTranslationKeys.rocket_meals_module_feature_wish_summary_rank),
  title: translate(BackendTranslationKeys.rocket_meals_module_feature_wish_summary_title),
  description: translate(BackendTranslationKeys.rocket_meals_module_feature_wish_summary_description),
  likes: translate(BackendTranslationKeys.rocket_meals_module_feature_wish_summary_likes),
  progress: translate(BackendTranslationKeys.rocket_meals_module_feature_wish_progress),
  date_created: translate(BackendTranslationKeys.rocket_meals_module_feature_wish_summary_date),
}));

const pageTitle = computed(() => `${translate(page.labelKey)}: ${translate(BackendTranslationKeys.rocket_meals_module_feature_wish_summary)}`);

async function load() {
  loading.value = true;
  loadError.value = false;
  try {
    const response = await api.get(FeatureWishModuleHelper.FEATURE_WISHES_ENDPOINT, { params: FeatureWishSummaryHelper.buildSummaryQuery() });
    wishes.value = response.data?.data ?? [];
  } catch (error) {
    console.error('[rocket-meals-module] loading the feature wish summary failed', error);
    loadError.value = true;
  } finally {
    loading.value = false;
  }
}

function openWish(wish: FeatureWishListItem) {
  router.push(RocketMealsModulePages.getRoute(page, wish.id));
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** The list as PDF on A4 pages: rank, title and likes in bold, progress and description below. */
function buildPdf(now: Date): Blob {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  const margin = 15;
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const textWidth = pageWidth - 2 * margin;
  let y = margin;

  const ensureSpace = (height: number) => {
    if (y + height > pageHeight - margin) {
      pdf.addPage();
      y = margin;
    }
  };
  const writeLines = (text: string, size: number, style: 'normal' | 'bold' | 'italic', indent = 0) => {
    pdf.setFont('helvetica', style);
    pdf.setFontSize(size);
    const lineHeight = size * 0.45;
    for (const line of pdf.splitTextToSize(text, textWidth - indent) as string[]) {
      ensureSpace(lineHeight);
      pdf.text(line, margin + indent, y + lineHeight * 0.8);
      y += lineHeight;
    }
  };

  writeLines(pageTitle.value, 16, 'bold');
  writeLines(translate(BackendTranslationKeys.rocket_meals_module_feature_wish_summary_generated_at, { date: formatDateTime(now) }), 9, 'normal');
  writeLines(translate(BackendTranslationKeys.rocket_meals_module_feature_wish_summary_hint), 9, 'italic');
  y += 4;

  if (rows.value.length === 0) {
    writeLines(translate(BackendTranslationKeys.rocket_meals_module_feature_wish_summary_empty), 11, 'normal');
  }
  for (const row of rows.value) {
    ensureSpace(14);
    writeLines(`${row.rank}. ${row.title}  (${headers.value.likes}: ${row.likes})`, 11, 'bold');
    const meta = [row.progress ? `${headers.value.progress}: ${row.progress}` : '', `${headers.value.date_created}: ${row.date_created}`].filter(part => !!part).join('   ');
    writeLines(meta, 8, 'normal', 5);
    if (row.description) {
      writeLines(row.description, 9, 'normal', 5);
    }
    y += 3;
  }
  return pdf.output('blob');
}

function buildFile(format: FeatureWishSummaryExportFormat, now: Date): Blob {
  const type = FeatureWishSummaryHelper.MIME_TYPES[format];
  switch (format) {
    case FeatureWishSummaryExportFormat.PDF:
      return buildPdf(now);
    case FeatureWishSummaryExportFormat.JSON:
      return new Blob([FeatureWishSummaryHelper.toJson(rows.value)], { type });
    case FeatureWishSummaryExportFormat.XLSX:
      return new Blob([FeatureWishSummaryHelper.toXlsx(headers.value, rows.value, translate(BackendTranslationKeys.rocket_meals_module_feature_wish_summary)) as BlobPart], { type });
    case FeatureWishSummaryExportFormat.CSV:
      return new Blob([FeatureWishSummaryHelper.toCsv(headers.value, rows.value)], { type });
  }
}

function exportAs(format: FeatureWishSummaryExportFormat) {
  exporting.value = format;
  try {
    const now = new Date();
    downloadBlob(buildFile(format, now), FeatureWishSummaryHelper.getFileName(format, now));
  } catch (error) {
    console.error('[rocket-meals-module] exporting the feature wish summary failed', error);
    notificationsStore.add({ title: translate(BackendTranslationKeys.rocket_meals_module_feature_wish_summary_export_failed), type: 'error' });
  } finally {
    exporting.value = null;
  }
}

onMounted(load);
</script>

<template>
  <private-view :title="translate(BackendTranslationKeys.rocket_meals_module_feature_wish_summary)" icon="leaderboard" show-back :back-to="RocketMealsModulePages.getRoute(page)">
    <template #headline>
      <v-breadcrumb
        :items="[
          { name: RocketMealsModulePages.MODULE_NAME, to: RocketMealsModulePages.getRoute() },
          { name: translate(page.labelKey), to: RocketMealsModulePages.getRoute(page) },
        ]"
      />
    </template>

    <template #navigation>
      <module-navigation />
    </template>

    <template #actions>
      <v-button v-tooltip.bottom="translate(BackendTranslationKeys.rocket_meals_module_refresh)" rounded icon secondary :loading="loading" @click="load">
        <v-icon name="refresh" />
      </v-button>
    </template>

    <div class="summary">
      <v-notice type="info">{{ translate(BackendTranslationKeys.rocket_meals_module_feature_wish_summary_hint) }}</v-notice>

      <div class="exports">
        <v-button v-for="format in FeatureWishSummaryHelper.EXPORT_FORMATS" :key="format" small secondary :loading="exporting === format" :disabled="loading || loadError" @click="exportAs(format)">
          <v-icon :name="FORMAT_ICONS[format]" left small />
          {{ translate(BackendTranslationKeys.rocket_meals_module_feature_wish_summary_export, { format: FORMAT_LABELS[format] }) }}
        </v-button>
      </div>

      <list-content :loading="loading" :load-error="loadError" :empty="rows.length === 0">
        <template #empty>{{ translate(BackendTranslationKeys.rocket_meals_module_feature_wish_summary_empty) }}</template>
        <div v-for="(row, index) in rows" :key="rankedWishes[index]?.id ?? row.rank" class="summary-row" role="button" tabindex="0" @click="openWish(rankedWishes[index]!)" @keydown.enter="openWish(rankedWishes[index]!)">
          <div class="rank">{{ row.rank }}</div>
          <div class="likes">
            <v-icon name="thumb_up" small />
            <span class="likes-count">{{ row.likes }}</span>
          </div>
          <div class="wish-content">
            <div class="wish-header">
              <span class="title type-label">{{ row.title || translate(BackendTranslationKeys.rocket_meals_module_no_title) }}</span>
              <feature-wish-chip v-if="FeatureWishModuleHelper.getProgressPresentation(rankedWishes[index]?.progress)" :presentation="FeatureWishModuleHelper.getProgressPresentation(rankedWishes[index]?.progress)!" />
              <span class="spacer" />
              <span class="meta type-note">{{ row.date_created }}</span>
            </div>
            <q v-if="row.description" class="content">{{ row.description }}</q>
          </div>
        </div>
      </list-content>
    </div>
  </private-view>
</template>

<style scoped>
.summary {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  max-inline-size: 64rem;
  padding: var(--content-padding);
  padding-block-start: 0;
}

.exports {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.summary-row {
  display: flex;
  gap: 0.75rem;
  align-items: flex-start;
  padding: 0.75rem;
  background: var(--theme--background);
  border: var(--theme--border-width) solid var(--theme--border-color-subdued);
  border-radius: var(--theme--border-radius);
  cursor: pointer;
}

.summary-row:hover {
  border-color: var(--theme--border-color-accent);
}

.rank {
  flex: none;
  inline-size: 2rem;
  font-weight: 700;
  font-size: 1.25rem;
  line-height: 3rem;
  text-align: center;
  color: var(--theme--foreground-subdued);
}

.likes {
  --v-icon-color: var(--theme--primary);

  display: flex;
  flex: none;
  flex-direction: column;
  gap: 0.125rem;
  align-items: center;
  justify-content: center;
  inline-size: 3rem;
  block-size: 3rem;
  background: var(--theme--background-normal);
  border-radius: var(--theme--border-radius);
}

.likes-count {
  font-weight: 700;
  font-size: 0.875rem;
  line-height: 1;
}

.wish-content {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 0.5rem;
  min-inline-size: 0;
}

.wish-header {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
  align-items: center;
}

.title {
  overflow-wrap: anywhere;
}

.spacer {
  flex: 1;
}

.content {
  display: -webkit-box;
  overflow: hidden;
  font-style: italic;
  white-space: pre-line;
  overflow-wrap: anywhere;
  -webkit-line-clamp: 4;
  -webkit-box-orient: vertical;
}
</style>
