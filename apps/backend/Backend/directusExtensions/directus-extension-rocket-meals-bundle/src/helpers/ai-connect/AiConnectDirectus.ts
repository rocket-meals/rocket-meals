import { CollectionNames, DatabaseTypes } from 'repo-depkit-common';
import { MyDatabaseHelper } from '../MyDatabaseHelper';
import { AiConnectionCreate, AiConnectionRecord, AiConnectionRepository, AiConnectionTokenFields } from './AiConnectOAuthService';
import { AiConnectCanteen, AiConnectDataSource, AiConnectFood, AiConnectFoodFeedback, AiConnectFoodoffer, AiConnectMarking, AiConnectProfile, TranslationRow } from './AiConnectTools';

/**
 * Die Anbindung von `ai-connect` an Directus: Verbindungen in `ai_connections` und die Daten für die
 * MCP-Werkzeuge. Gelesen wird mit den Rechten des Servers, eingeschränkt auf das Profil der Verbindung
 * und auf die wenigen Felder, die die Werkzeuge brauchen.
 */

const FOOD_FIELDS = ['food.id', 'food.alias', 'food.image', 'food.rating_average', 'food.rating_amount', 'food.translations.languages_code', 'food.translations.name', 'food.translations.description'];

const MAX_FOOD_FEEDBACKS = 200;

function relationId(value: unknown): string | null {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'object' && value !== null && 'id' in value) {
    const id = (value as { id?: unknown }).id;
    return typeof id === 'string' ? id : null;
  }
  return null;
}

function languageCode(value: unknown): string | null {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'object' && value !== null && 'code' in value) {
    const code = (value as { code?: unknown }).code;
    return typeof code === 'string' ? code : null;
  }
  return null;
}

function toTranslations(value: unknown): TranslationRow[] {
  return Array.isArray(value) ? (value.filter((row) => typeof row === 'object' && row !== null) as TranslationRow[]) : [];
}

function toFood(value: unknown): AiConnectFood | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const food = value as DatabaseTypes.Foods;
  return {
    id: food.id,
    alias: food.alias ?? null,
    image: relationId(food.image),
    rating_average: food.rating_average ?? null,
    rating_amount: food.rating_amount ?? null,
    translations: toTranslations(food.translations),
  };
}

export class AiConnectionDirectusRepository implements AiConnectionRepository {
  constructor(private readonly myDatabaseHelper: MyDatabaseHelper) {}

  private get helper() {
    return this.myDatabaseHelper.getItemsServiceHelper<DatabaseTypes.AiConnections>(CollectionNames.AI_CONNECTIONS);
  }

  async create(data: AiConnectionCreate): Promise<string> {
    return String(await this.helper.createOne(data));
  }

  async findById(id: string): Promise<AiConnectionRecord | null> {
    const rows = await this.helper.readByQuery({
      filter: { id: { _eq: id } },
      fields: ['id', 'profile', 'user', 'access_token_hash', 'access_token_expires', 'refresh_token_hash', 'refresh_token_expires', 'date_last_used'],
      limit: 1,
    });
    const row = rows[0];
    const profile = relationId(row?.profile);
    const user = relationId(row?.user);
    if (!row || !profile || !user) {
      return null;
    }
    return {
      id: row.id,
      profile,
      user,
      access_token_hash: row.access_token_hash ?? null,
      access_token_expires: row.access_token_expires ?? null,
      refresh_token_hash: row.refresh_token_hash ?? null,
      refresh_token_expires: row.refresh_token_expires ?? null,
      date_last_used: row.date_last_used ?? null,
    };
  }

  async update(id: string, data: Partial<AiConnectionTokenFields & { date_last_used: string }>): Promise<void> {
    await this.helper.updateOne(id, data);
  }

  async delete(id: string): Promise<void> {
    await this.helper.deleteOne(id);
  }
}

export class AiConnectDirectusDataSource implements AiConnectDataSource {
  constructor(private readonly myDatabaseHelper: MyDatabaseHelper) {}

  async getProfile(profileId: string): Promise<AiConnectProfile | null> {
    const rows = await this.myDatabaseHelper.getProfilesHelper().readByQuery({
      filter: { id: { _eq: profileId } },
      fields: ['canteen', 'price_group', 'language', 'markings.markings_id', 'markings.like', 'markings.dislike'],
      limit: 1,
    });
    const profile = rows[0];
    if (!profile) {
      return null;
    }
    const markings = (Array.isArray(profile.markings) ? profile.markings : []) as DatabaseTypes.ProfilesMarkings[];
    return {
      canteen: relationId(profile.canteen),
      price_group: profile.price_group ?? null,
      language: languageCode(profile.language),
      markings: markings
        .map((entry) => ({ markings_id: relationId(entry.markings_id), like: entry.like ?? null, dislike: entry.dislike ?? null }))
        .filter((entry): entry is { markings_id: string; like: boolean | null; dislike: boolean | null } => entry.markings_id !== null),
    };
  }

  async getCanteens(): Promise<AiConnectCanteen[]> {
    const canteens = await this.myDatabaseHelper.getCanteensHelper().readByQuery({ fields: ['id', 'alias'], sort: ['sort', 'alias'], limit: -1 });
    return canteens.map((canteen) => ({ id: canteen.id, alias: canteen.alias ?? null }));
  }

  async getMarkings(): Promise<AiConnectMarking[]> {
    const markings = await this.myDatabaseHelper.getMarkingsHelper().readByQuery({
      fields: ['id', 'alias', 'short_code', 'translations.languages_code', 'translations.name', 'translations.description'],
      sort: ['sort', 'alias'],
      limit: -1,
    });
    return markings.map((marking) => ({ id: marking.id, alias: marking.alias ?? null, short_code: marking.short_code ?? null, translations: toTranslations(marking.translations) }));
  }

  async getFoodoffers(canteenId: string, date: string): Promise<AiConnectFoodoffer[]> {
    const offers = await this.myDatabaseHelper.getFoodoffersHelper().readByQuery({
      filter: {
        _and: [{ canteen: { _eq: canteenId } }, { date: { _eq: date } }, { _or: [{ is_component: { _null: true } }, { is_component: { _eq: false } }] }],
      },
      fields: ['id', 'date', 'alias', 'price_student', 'price_employee', 'price_guest', 'markings.markings_id', ...FOOD_FIELDS],
      sort: ['sort'],
      limit: -1,
    });
    return offers.map((offer) => ({
      id: offer.id,
      date: offer.date ?? null,
      alias: offer.alias ?? null,
      price_student: offer.price_student ?? null,
      price_employee: offer.price_employee ?? null,
      price_guest: offer.price_guest ?? null,
      food: toFood(offer.food),
      markings: ((Array.isArray(offer.markings) ? offer.markings : []) as DatabaseTypes.FoodoffersMarkings[])
        .map((entry) => relationId(entry.markings_id))
        .filter((id): id is string => id !== null),
    }));
  }

  async getFoodFeedbacks(profileId: string): Promise<AiConnectFoodFeedback[]> {
    const feedbacks = await this.myDatabaseHelper.getFoodFeedbacksHelper().readByQuery({
      filter: { _and: [{ profile: { _eq: profileId } }, { _or: [{ rating: { _nnull: true } }, { comment: { _nnull: true } }] }] },
      fields: ['rating', 'comment', 'date_updated', 'date_created', ...FOOD_FIELDS],
      sort: ['-date_updated', '-date_created'],
      limit: MAX_FOOD_FEEDBACKS,
    });
    return feedbacks.map((feedback) => ({
      food: toFood(feedback.food),
      rating: feedback.rating ?? null,
      comment: feedback.comment ?? null,
      date_updated: feedback.date_updated ?? feedback.date_created ?? null,
    }));
  }
}
