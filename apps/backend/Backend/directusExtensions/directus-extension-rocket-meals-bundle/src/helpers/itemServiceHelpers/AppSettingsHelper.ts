import { CollectionNames, DatabaseTypes } from 'repo-depkit-common';

import { ApiContext } from '../ApiContext';
import { ItemsServiceCreator } from '../ItemsServiceCreator';
import { EventContext } from '@directus/types';

export class AppSettingsHelper {
  private readonly apiExtensionContext: ApiContext;
  private readonly eventContext?: EventContext;

  constructor(apiExtensionContext: ApiContext, eventContext?: EventContext) {
    this.apiExtensionContext = apiExtensionContext;
    this.eventContext = eventContext;
  }

  /**
   * The settings of the server: the row without tenant. app_settings used to be a singleton,
   * since tenants exist every tenant can have its own row (see getTenantAppSettings).
   */
  async getAppSettings(): Promise<Partial<DatabaseTypes.AppSettings> | undefined | null> {
    const itemsService = await this.getItemsService();
    try {
      const rows = await itemsService.readByQuery({ filter: { tenant: { _null: true } }, limit: 1 });
      return rows[0] ?? null;
    } catch (error) {
      // Schema not migrated yet (app_settings still a singleton without the tenant field)
      return await itemsService.readSingleton({});
    }
  }

  /** The rows of all tenants that have their own app settings. */
  async getTenantAppSettings(query: { fields?: string[]; filter?: Record<string, any> } = {}): Promise<Partial<DatabaseTypes.AppSettings>[]> {
    const itemsService = await this.getItemsService();
    const filter: any = { _and: [{ tenant: { _nnull: true } }, ...(query.filter ? [query.filter] : [])] };
    return await itemsService.readByQuery({ fields: query.fields ?? ['*'], filter, limit: -1 });
  }

  /** Every row: the server (without tenant) and each tenant. */
  async getAllRows(fields: string[] = ['*']): Promise<Partial<DatabaseTypes.AppSettings>[]> {
    const itemsService = await this.getItemsService();
    return await itemsService.readByQuery({ fields, limit: -1 });
  }

  async updateRow(id: number, data: Partial<DatabaseTypes.AppSettings>): Promise<void> {
    const itemsService = await this.getItemsService();
    await itemsService.updateOne(id, data);
  }

  private async getItemsService() {
    const itemsServiceCreator = new ItemsServiceCreator(this.apiExtensionContext);
    return await itemsServiceCreator.getItemsService<DatabaseTypes.AppSettings>(CollectionNames.APP_SETTINGS);
  }

  async getRedirectWhitelist(): Promise<string[] | undefined> {
    let settings = await this.getAppSettings();
    let redirect_whitelist = settings?.redirect_whitelist as string[] | undefined | null;
    if (!redirect_whitelist) {
      return undefined;
    }
    return redirect_whitelist;
  }
}
