import { FoodofferPriceHelper } from 'repo-depkit-common';
import { ContentTranslationHelper } from '../ContentTranslationHelper';
import type { AiConnectAccountDataSource } from './AiConnectAccountTools';

/**
 * Die fachlichen Werkzeuge des eigenen MCP-Servers von `ai-connect`.
 *
 * Für die häufigsten Fragen (Was gibt es heute, was passt zu mir) gibt es Werkzeuge mit kurzen, schon
 * aufbereiteten Antworten: Namen in der Sprache des Nutzers, der Preis seiner Preisgruppe, welche seiner
 * gemiedenen Kennzeichnungen (Allergene, …) in einem Gericht stecken. Das spart dem Nutzer Kontingent
 * beim Anbieter, weil die KI nicht erst die Datenbank erkunden muss.
 *
 * Diese Werkzeuge lesen nur. Die Daten kommen über {@link AiConnectDataSource}, damit die Aufbereitung
 * ohne Datenbank testbar ist. Schreiben und alles andere, was der Nutzer in der App kann, geht über die
 * allgemeinen Werkzeuge in `AiConnectAccountTools.ts`, mit den Rechten des Nutzers.
 */

export type TranslationRow = { languages_code?: unknown; name?: string | null; description?: string | null };

export type AiConnectProfile = {
  canteen: string | null;
  price_group: string | null;
  language: string | null;
  markings: { markings_id: string; like: boolean | null; dislike: boolean | null }[];
};

export type AiConnectCanteen = { id: string; alias: string | null };

export type AiConnectMarking = { id: string; alias: string | null; short_code: string | null; translations: TranslationRow[] };

export type AiConnectFood = {
  id: string;
  alias: string | null;
  image: string | null;
  rating_average: number | null;
  rating_amount: number | null;
  translations: TranslationRow[];
};

export type AiConnectFoodoffer = {
  id: string;
  date: string | null;
  alias: string | null;
  price_student: number | null;
  price_employee: number | null;
  price_guest: number | null;
  food: AiConnectFood | null;
  markings: string[];
};

export type AiConnectFoodFeedback = { food: AiConnectFood | null; rating: number | null; comment: string | null; date_updated: string | null };

export interface AiConnectDataSource {
  getProfile(profileId: string): Promise<AiConnectProfile | null>;
  getCanteens(): Promise<AiConnectCanteen[]>;
  getMarkings(): Promise<AiConnectMarking[]>;
  getFoodoffers(canteenId: string, date: string): Promise<AiConnectFoodoffer[]>;
  getFoodFeedbacks(profileId: string): Promise<AiConnectFoodFeedback[]>;
}

export type AiConnectToolContext = {
  profileId: string;
  dataSource: AiConnectDataSource;
  /** Adresse des Backends, für Bild-Links (`<publicUrl>/assets/<id>`). */
  publicUrl: string;
  now: Date;
  /** Directus im Namen des Nutzers, für die allgemeinen Werkzeuge. */
  account: AiConnectAccountDataSource;
};

export type JsonSchema = Record<string, unknown>;

export type AiConnectTool = {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchema;
  /** MCP Tool Annotations. Ohne Angabe: nur lesend. */
  annotations?: { readOnlyHint: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint: boolean };
  run: (args: Record<string, unknown>, context: AiConnectToolContext) => Promise<unknown>;
};

export class AiConnectToolError extends Error {}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const IMAGE_WIDTH = 512;

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** Heute im Format `YYYY-MM-DD`, in der Zeitzone des Servers (`TZ`, Europe/Berlin). */
export function formatLocalDate(date: Date): string {
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

function translate(translations: TranslationRow[] | null | undefined, language: string | null, field: 'name' | 'description', fallback: string | null): string | null {
  const value = ContentTranslationHelper.getTranslation((translations ?? []) as any[], language ?? ContentTranslationHelper.DefaultLanguage, field);
  return typeof value === 'string' && value.length > 0 ? value : fallback;
}

function buildImageUrl(publicUrl: string, fileId: string | null): string | null {
  return fileId ? publicUrl + '/assets/' + fileId + '?width=' + IMAGE_WIDTH : null;
}

async function loadProfile(context: AiConnectToolContext): Promise<AiConnectProfile> {
  const profile = await context.dataSource.getProfile(context.profileId);
  if (!profile) {
    throw new AiConnectToolError('The profile of this connection no longer exists.');
  }
  return profile;
}

function markingNames(markingIds: string[], markingsById: Map<string, AiConnectMarking>, language: string | null): string[] {
  return markingIds.map((id) => {
    const marking = markingsById.get(id);
    return marking ? (translate(marking.translations, language, 'name', marking.alias ?? marking.short_code) ?? id) : id;
  });
}

function mapFood(food: AiConnectFood | null, language: string | null, publicUrl: string) {
  if (!food) {
    return null;
  }
  return {
    food_id: food.id,
    name: translate(food.translations, language, 'name', food.alias),
    description: translate(food.translations, language, 'description', null),
    rating_average: food.rating_average,
    rating_amount: food.rating_amount,
    image_url: buildImageUrl(publicUrl, food.image),
  };
}

const getMyPreferences: AiConnectTool = {
  name: 'get_my_preferences',
  title: 'My preferences',
  description:
    'Returns the preferences the user set in the Rocket Meals app: default canteen, price group (student, employee or guest), language and the food markings (allergens, additives, diets) they avoid or like. Call this first to personalize answers.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  run: async (_args, context) => {
    const [profile, canteens, markings] = await Promise.all([loadProfile(context), context.dataSource.getCanteens(), context.dataSource.getMarkings()]);
    const markingsById = new Map(markings.map((marking) => [marking.id, marking]));
    const canteen = canteens.find((entry) => entry.id === profile.canteen);
    return {
      canteen: canteen ? { canteen_id: canteen.id, name: canteen.alias } : null,
      price_group: profile.price_group ?? 'student',
      language: profile.language,
      avoided_markings: markingNames(
        profile.markings.filter((entry) => entry.dislike).map((entry) => entry.markings_id),
        markingsById,
        profile.language,
      ),
      liked_markings: markingNames(
        profile.markings.filter((entry) => entry.like).map((entry) => entry.markings_id),
        markingsById,
        profile.language,
      ),
    };
  },
};

const listCanteens: AiConnectTool = {
  name: 'list_canteens',
  title: 'Canteens',
  description: 'Lists all canteens with their id. Use the id with get_menu to see the menu of another canteen than the user default.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  run: async (_args, context) => {
    const canteens = await context.dataSource.getCanteens();
    return { canteens: canteens.map((canteen) => ({ canteen_id: canteen.id, name: canteen.alias })) };
  },
};

const listMarkings: AiConnectTool = {
  name: 'list_markings',
  title: 'Food markings',
  description: 'Lists all food markings (allergens, additives, diets like vegan) with id, short code and name in the language of the user.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  run: async (_args, context) => {
    const [profile, markings] = await Promise.all([loadProfile(context), context.dataSource.getMarkings()]);
    return {
      markings: markings.map((marking) => ({
        marking_id: marking.id,
        short_code: marking.short_code,
        name: translate(marking.translations, profile.language, 'name', marking.alias),
        description: translate(marking.translations, profile.language, 'description', null),
      })),
    };
  },
};

const getMenu: AiConnectTool = {
  name: 'get_menu',
  title: 'Menu of a day',
  description:
    'Returns the food offers of one canteen on one day, with name, description, price for the price group of the user, markings, rating and an image url. Each offer lists which of the markings the user avoids it contains (contains_avoided_markings) so you can warn about allergens. Defaults: today and the default canteen of the user.',
  inputSchema: {
    type: 'object',
    properties: {
      date: { type: 'string', description: 'Day in the format YYYY-MM-DD. Default: today.', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      canteen_id: { type: 'string', description: 'Id from list_canteens. Default: the canteen the user selected in the app.' },
    },
    additionalProperties: false,
  },
  run: async (args, context) => {
    const date = typeof args['date'] === 'string' && args['date'].length > 0 ? args['date'] : formatLocalDate(context.now);
    if (!DATE_PATTERN.test(date)) {
      throw new AiConnectToolError('date must have the format YYYY-MM-DD.');
    }
    const [profile, canteens, markings] = await Promise.all([loadProfile(context), context.dataSource.getCanteens(), context.dataSource.getMarkings()]);
    const canteenId = typeof args['canteen_id'] === 'string' && args['canteen_id'].length > 0 ? args['canteen_id'] : profile.canteen;
    const canteen = canteens.find((entry) => entry.id === canteenId);
    if (!canteen) {
      throw new AiConnectToolError(canteenId ? 'Unknown canteen_id. Use list_canteens.' : 'The user has no default canteen. Ask which one and use list_canteens.');
    }
    const markingsById = new Map(markings.map((marking) => [marking.id, marking]));
    const avoided = new Set(profile.markings.filter((entry) => entry.dislike).map((entry) => entry.markings_id));
    const liked = new Set(profile.markings.filter((entry) => entry.like).map((entry) => entry.markings_id));
    const priceGroup = profile.price_group ?? 'student';
    const offers = await context.dataSource.getFoodoffers(canteen.id, date);
    return {
      date,
      canteen: { canteen_id: canteen.id, name: canteen.alias },
      price_group: priceGroup,
      offers: offers.map((offer) => ({
        foodoffer_id: offer.id,
        ...mapFood(offer.food, profile.language, context.publicUrl),
        name: translate(offer.food?.translations, profile.language, 'name', offer.food?.alias ?? offer.alias),
        price: FoodofferPriceHelper.getPriceForPriceGroup(offer, priceGroup),
        prices: { student: offer.price_student, employee: offer.price_employee, guest: offer.price_guest },
        markings: markingNames(offer.markings, markingsById, profile.language),
        contains_avoided_markings: markingNames(
          offer.markings.filter((id) => avoided.has(id)),
          markingsById,
          profile.language,
        ),
        contains_liked_markings: markingNames(
          offer.markings.filter((id) => liked.has(id)),
          markingsById,
          profile.language,
        ),
      })),
    };
  },
};

const getMyFoodRatings: AiConnectTool = {
  name: 'get_my_food_ratings',
  title: 'My food ratings',
  description: 'Returns the dishes the user rated or commented in the app, newest first. Use it to learn what the user likes.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  run: async (_args, context) => {
    const [profile, feedbacks] = await Promise.all([loadProfile(context), context.dataSource.getFoodFeedbacks(context.profileId)]);
    return {
      ratings: feedbacks.map((feedback) => ({
        ...mapFood(feedback.food, profile.language, context.publicUrl),
        my_rating: feedback.rating,
        my_comment: feedback.comment,
        date: feedback.date_updated,
      })),
    };
  },
};

export const AI_CONNECT_TOOLS: readonly AiConnectTool[] = [getMyPreferences, getMenu, listCanteens, listMarkings, getMyFoodRatings];
