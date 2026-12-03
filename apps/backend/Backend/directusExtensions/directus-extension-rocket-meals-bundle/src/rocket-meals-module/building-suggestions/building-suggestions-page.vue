<script setup lang="ts">
/**
 * Page "Gebäude-Vorschläge": buildings app users suggested and changes to existing buildings, oldest
 * first. Each card shows what is suggested beside what the building has now, the photo, the comment
 * and the author. "Annehmen" / "Ablehnen" set the recommendation to `accepted` / `rejected`, the
 * `building-suggestions-hook` then publishes or archives the draft, or writes the changes.
 */
import { useApi, useStores } from '@directus/extensions-sdk';
import { onMounted, ref } from 'vue';
import { useAppExtensionTranslate } from '../../helpers/app-extensions/useAppExtensionTranslate';
import { BuildingSuggestionModuleHelper, type BuildingSuggestionRow, type ModuleBuildingSuggestion, type ModuleSuggestedBuilding } from '../../helpers/rocket-meals-module/BuildingSuggestionModuleHelper';
import { RocketMealsModulePages } from '../../helpers/rocket-meals-module/RocketMealsModulePages';
import { BackendTranslationKeys } from '../../helpers/translations/BackendTranslationKeys';
import ModuleNavigation from '../module-navigation.vue';

const api = useApi();
const { useNotificationsStore } = useStores();
const notificationsStore = useNotificationsStore();
const { translate, formatDateTime } = useAppExtensionTranslate();

const page = RocketMealsModulePages.BUILDING_SUGGESTIONS;

const suggestions = ref<ModuleBuildingSuggestion[]>([]);
const buildings = ref<Record<string, ModuleSuggestedBuilding>>({});
const loading = ref(false);
const loadError = ref(false);
/** Id of the suggestion whose decision is being saved. */
const deciding = ref<string | null>(null);

const FIELD_LABELS: Record<BuildingSuggestionRow['field'], BackendTranslationKeys> = {
  alias: BackendTranslationKeys.rocket_meals_module_building_suggestion_name,
  url: BackendTranslationKeys.rocket_meals_module_building_suggestion_website,
  coordinates: BackendTranslationKeys.location,
  image: BackendTranslationKeys.image,
};

async function load() {
  loading.value = true;
  try {
    const result = await BuildingSuggestionModuleHelper.load(api);
    suggestions.value = result.suggestions;
    buildings.value = result.buildings;
    loadError.value = false;
  } catch (error) {
    console.error('[rocket-meals-module] loading building suggestions failed', error);
    loadError.value = true;
  } finally {
    loading.value = false;
  }
}

async function decide(suggestion: ModuleBuildingSuggestion, accept: boolean) {
  deciding.value = suggestion.id;
  try {
    await BuildingSuggestionModuleHelper.decide(api, suggestion.id, accept);
    suggestions.value = suggestions.value.filter(candidate => candidate.id !== suggestion.id);
  } catch (error) {
    console.error('[rocket-meals-module] deciding a building suggestion failed', error);
    notificationsStore.add({ title: translate(BackendTranslationKeys.rocket_meals_module_building_suggestion_decide_failed), type: 'error' });
  } finally {
    deciding.value = null;
  }
}

function getBuilding(suggestion: ModuleBuildingSuggestion): ModuleSuggestedBuilding | null {
  return suggestion.item ? (buildings.value[String(suggestion.item)] ?? null) : null;
}

function getTitle(suggestion: ModuleBuildingSuggestion): string {
  return getBuilding(suggestion)?.alias ?? translate(BackendTranslationKeys.unknown);
}

function getCurrentImageUrl(suggestion: ModuleBuildingSuggestion): string | null {
  return BuildingSuggestionModuleHelper.getImageUrl(BuildingSuggestionModuleHelper.getImageId(getBuilding(suggestion)?.image));
}

function getAuthorRoute(suggestion: ModuleBuildingSuggestion): string | null {
  const id = BuildingSuggestionModuleHelper.getAuthorId(suggestion);
  return id ? RocketMealsModulePages.getProfileRoute(id) : null;
}

onMounted(load);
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
      <v-button v-tooltip.bottom="translate(BackendTranslationKeys.rocket_meals_module_refresh)" rounded icon secondary :loading="loading" @click="load">
        <v-icon name="refresh" />
      </v-button>
    </template>

    <div class="building-suggestions">
      <div class="type-note">{{ translate(page.descriptionKey) }}</div>

      <v-notice v-if="loadError" type="danger">{{ translate(BackendTranslationKeys.rocket_meals_module_load_failed) }}</v-notice>

      <div v-else-if="!loading && suggestions.length === 0" class="empty type-note">{{ translate(BackendTranslationKeys.rocket_meals_module_building_suggestion_none) }}</div>

      <div v-else class="list" :class="{ loading }">
        <article v-for="suggestion in suggestions" :key="suggestion.id" class="card">
          <header class="card-header">
            <v-chip small :class="{ 'chip-new': BuildingSuggestionModuleHelper.isNewBuilding(suggestion) }">
              {{
                translate(
                  BuildingSuggestionModuleHelper.isNewBuilding(suggestion)
                    ? BackendTranslationKeys.rocket_meals_module_building_suggestion_new
                    : BackendTranslationKeys.rocket_meals_module_building_suggestion_change
                )
              }}
            </v-chip>
            <span class="title">{{ getTitle(suggestion) }}</span>
            <span class="type-note">{{ formatDateTime(suggestion.date_created) }}</span>
          </header>

          <div class="images">
            <figure v-if="!BuildingSuggestionModuleHelper.isNewBuilding(suggestion) && BuildingSuggestionModuleHelper.getSuggestedImageId(suggestion)">
              <img v-if="getCurrentImageUrl(suggestion)" :src="getCurrentImageUrl(suggestion) ?? ''" alt="" />
              <div v-else class="no-image"><v-icon name="hide_image" /></div>
              <figcaption class="type-note">{{ translate(BackendTranslationKeys.rocket_meals_module_building_suggestion_current) }}</figcaption>
            </figure>
            <figure v-if="BuildingSuggestionModuleHelper.getSuggestedImageId(suggestion)">
              <img :src="BuildingSuggestionModuleHelper.getImageUrl(BuildingSuggestionModuleHelper.getSuggestedImageId(suggestion)) ?? ''" alt="" />
              <figcaption class="type-note">{{ translate(BackendTranslationKeys.rocket_meals_module_building_suggestion_suggested) }}</figcaption>
            </figure>
          </div>

          <table v-if="BuildingSuggestionModuleHelper.getRows(suggestion, getBuilding(suggestion)).length > 0" class="rows">
            <thead>
              <tr>
                <th></th>
                <th v-if="!BuildingSuggestionModuleHelper.isNewBuilding(suggestion)">{{ translate(BackendTranslationKeys.rocket_meals_module_building_suggestion_current) }}</th>
                <th>{{ translate(BackendTranslationKeys.rocket_meals_module_building_suggestion_suggested) }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in BuildingSuggestionModuleHelper.getRows(suggestion, getBuilding(suggestion))" :key="row.field">
                <th>{{ translate(FIELD_LABELS[row.field]) }}</th>
                <td v-if="!BuildingSuggestionModuleHelper.isNewBuilding(suggestion)" class="current">{{ row.current ?? '' }}</td>
                <td>
                  <a v-if="row.href" :href="row.href" target="_blank" rel="noopener noreferrer">{{ row.suggested }}</a>
                  <span v-else>{{ row.suggested }}</span>
                </td>
              </tr>
            </tbody>
          </table>

          <blockquote v-if="suggestion.reason" class="comment">
            <span class="type-label">{{ translate(BackendTranslationKeys.rocket_meals_module_building_suggestion_comment) }}</span>
            {{ suggestion.reason }}
          </blockquote>

          <footer class="card-footer">
            <router-link v-if="getAuthorRoute(suggestion)" class="author" :to="getAuthorRoute(suggestion) ?? ''">
              <v-icon name="person" small />
              {{ BuildingSuggestionModuleHelper.getAuthorName(suggestion) }}
            </router-link>
            <span class="spacer" />
            <v-button v-if="suggestion.item" secondary small :to="BuildingSuggestionModuleHelper.getBuildingContentRoute(String(suggestion.item))">
              <v-icon name="open_in_new" left small />
              {{ translate(BackendTranslationKeys.rocket_meals_module_building_suggestion_open_building) }}
            </v-button>
            <v-button secondary small :disabled="deciding !== null" :loading="deciding === suggestion.id" @click="decide(suggestion, false)">
              <v-icon name="close" left small />
              {{ translate(BackendTranslationKeys.rocket_meals_module_building_suggestion_reject) }}
            </v-button>
            <v-button small :disabled="deciding !== null" :loading="deciding === suggestion.id" @click="decide(suggestion, true)">
              <v-icon name="check" left small />
              {{ translate(BackendTranslationKeys.rocket_meals_module_building_suggestion_accept) }}
            </v-button>
          </footer>
        </article>
      </div>
    </div>
  </private-view>
</template>

<style scoped>
.building-suggestions {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  max-inline-size: 56rem;
  padding: var(--content-padding);
  padding-block-start: 0;
}

.list {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  transition: opacity var(--fast) var(--transition);
}

.list.loading {
  opacity: 0.6;
}

.card {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  padding: 1rem;
  background: var(--theme--background-subdued);
  border: var(--theme--border-width) solid var(--theme--border-color-subdued);
  border-radius: var(--theme--border-radius);
}

.card-header,
.card-footer {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
}

.title {
  font-weight: 600;
}

.chip-new {
  --v-chip-color: var(--theme--success);
  --v-chip-background-color: var(--theme--success-background);
}

.images {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem;
}

.images:empty {
  display: none;
}

figure {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  margin: 0;
}

figure img,
.no-image {
  inline-size: 15rem;
  block-size: 10rem;
  object-fit: cover;
  border-radius: var(--theme--border-radius);
}

.no-image {
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--theme--background-normal);
}

.rows {
  border-collapse: collapse;
}

.rows th,
.rows td {
  padding: 0.25rem 0.75rem 0.25rem 0;
  text-align: start;
  vertical-align: top;
}

.rows tbody th {
  font-weight: 600;
  white-space: nowrap;
}

.current {
  color: var(--theme--foreground-subdued);
}

.comment {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  margin: 0;
  padding: 0.5rem 0.75rem;
  white-space: pre-wrap;
  background: var(--theme--background-normal);
  border-inline-start: 3px solid var(--theme--primary);
  border-radius: var(--theme--border-radius);
}

.author {
  display: inline-flex;
  gap: 0.25rem;
  align-items: center;
  color: inherit;
}

.spacer {
  flex: 1;
}

.empty {
  padding: 2rem 0;
  text-align: center;
}
</style>
