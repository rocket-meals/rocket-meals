/**
 * Decides whether the admin gets a warning mail because no new foodoffers arrived for a while,
 * and builds that mail. Kept free of Directus so it can be tested on its own.
 *
 * "New foodoffers" means newly created rows in `foodoffers`: the food sync only creates rows when the
 * source data changed, so the newest `date_created` is the last time the import really delivered something.
 */
export type FoodImportStaleWarningInput = {
  now: Date;
  staleAfterDays: number;
  projectName: string;
  serverUrl: string;
  /** date_created of the newest foodoffer, null when there is no foodoffer at all */
  newestFoodofferCreatedAt: string | null;
  /** furthest `date` of all foodoffers (YYYY-MM-DD) */
  furthestFoodofferDate: string | null;
  /** date_created of the last food-sync run with state success */
  lastSuccessfulImportAt: string | null;
  /** true when a warning mail was already created after the newest foodoffer (one mail per outage) */
  warningAlreadySent: boolean;
};

export type FoodImportStaleWarningMail = {
  subject: string;
  markdown_content: string;
};

export class FoodImportStaleWarning {
  static readonly DEFAULT_STALE_AFTER_DAYS = 7;
  static readonly SUBJECT_PREFIX = 'Warnung: keine neuen Speisen seit';

  private static readonly MS_PER_DAY = 24 * 60 * 60 * 1000;

  /** Reads the number of days from the env value, falls back to the default for empty or invalid values. */
  static parseStaleAfterDays(value: string | undefined): number {
    const parsed = Number.parseInt(value ?? '', 10);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return FoodImportStaleWarning.DEFAULT_STALE_AFTER_DAYS;
    }
    return parsed;
  }

  /** The point in time before which the newest foodoffer counts as stale. */
  static getStaleBefore(now: Date, staleAfterDays: number): Date {
    return new Date(now.getTime() - staleAfterDays * FoodImportStaleWarning.MS_PER_DAY);
  }

  static isStale(newestFoodofferCreatedAt: string | null, now: Date, staleAfterDays: number): boolean {
    if (!newestFoodofferCreatedAt) {
      // No foodoffers at all: this server does not import food, nothing to warn about.
      return false;
    }
    const newest = new Date(newestFoodofferCreatedAt);
    if (Number.isNaN(newest.getTime())) {
      return false;
    }
    return newest.getTime() < FoodImportStaleWarning.getStaleBefore(now, staleAfterDays).getTime();
  }

  /** Returns the mail to send, or null when no mail is needed. */
  static build(input: FoodImportStaleWarningInput): FoodImportStaleWarningMail | null {
    if (input.warningAlreadySent) {
      return null;
    }
    if (!FoodImportStaleWarning.isStale(input.newestFoodofferCreatedAt, input.now, input.staleAfterDays)) {
      return null;
    }

    const subject = `${FoodImportStaleWarning.SUBJECT_PREFIX} ${input.staleAfterDays} Tagen: ${input.projectName}`;
    const markdown_content =
      `Auf **${input.projectName}** (${input.serverUrl}) sind seit mindestens **${input.staleAfterDays} Tagen** keine neuen Speisen mehr angekommen.\n\n` +
      `- Letzte neue Speise importiert: ${FoodImportStaleWarning.formatDateTime(input.newestFoodofferCreatedAt)}\n` +
      `- Speiseplan reicht bis: ${input.furthestFoodofferDate ?? 'unbekannt'}\n` +
      `- Letzter erfolgreicher Import mit geänderten Daten: ${FoodImportStaleWarning.formatDateTime(input.lastSuccessfulImportAt)}\n\n` +
      `Der Import kann trotzdem fehlerfrei laufen, wenn die Quelle einfach keine neuen Daten liefert. Bitte die Datenquelle prüfen.\n\n` +
      `Diese Mail wird pro Ausfall nur einmal verschickt. Sobald wieder neue Speisen ankommen, ist die Warnung zurückgesetzt.`;

    return { subject, markdown_content };
  }

  private static formatDateTime(value: string | null): string {
    if (!value) {
      return 'unbekannt';
    }
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return value;
    }
    return date.toLocaleString('de-DE', { timeZone: 'Europe/Berlin' }) + ' Uhr';
  }
}
