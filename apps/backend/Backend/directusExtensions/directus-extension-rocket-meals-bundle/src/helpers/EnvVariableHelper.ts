import { DateHelperTimezone, STUDI_FUTTER_APP_STORE_IDS, SWOSY_APP_STORE_IDS } from 'repo-depkit-common';

export enum SyncForCustomerEnum {
  TEST = 'Test',
  // Real customers
  OSNABRUECK = 'Osnabrück',
  HANNOVER = 'Hannover',
  // Test customer for development purposes
  AACHEN = 'Aachen',
  MUENSTER = 'Münster',
}

export class EnvVariableHelper {
  public static getEnvVariable(name: string): string | undefined {
    let envVariable = process.env[name];
    //if (envVariable == null) {
    //    throw new Error("Environment Variable " + name + " not set.");
    //}
    return envVariable;
  }

  public static isInsideDocker() {
    let isInsideDocker = !process.env.JEST_WORKER_ID; // Falls Jest gesetzt ist, dann ist es ein lokaler Test
    return isInsideDocker;
  }

  static getTimeZoneString(): DateHelperTimezone {
    let envTimeZone = this.getEnvVariable('TZ');
    if (envTimeZone && envTimeZone.length > 0) {
      return envTimeZone as any as DateHelperTimezone;
    }
    return DateHelperTimezone.GERMANY;
  }

  static getFoodSyncMode() {
    return this.getEnvVariable('FOOD_SYNC_MODE'); // Options: "TL1CSV", "TL1WEB", "SWOSY"
  }

  static getFoodSyncTL1FileExportCsvFilePath() {
    return this.getEnvVariable('FOOD_SYNC_TL1FILE_EXPORT_CSV_FILE_PATH');
  }

  static getMarkingSyncTL1FileCreateOnlyFromExportCsvFile() {
    return this.getEnvVariable('MARKING_SYNC_TL1FILE_CREATE_ONLY_FROM_EXPORT_CSV_FILE') === 'true';
  }

  static getFoodSyncTL1FileExportCsvFileEncoding() {
    return (this.getEnvVariable('FOOD_SYNC_TL1FILE_EXPORT_CSV_FILE_ENCODING') || 'latin1') as BufferEncoding;
  }

  static getFoodSyncTL1WebExportUrl() {
    return this.getEnvVariable('FOOD_SYNC_TL1WEB_EXPORT_URL');
  }

  static getHousingContractCsvFilePath() {
    return this.getEnvVariable('HOUSING_CONTRACT_SYNC_TL1FILE_EXPORT_CSV_FILE_PATH');
  }

  private static secretCache: string | null = null;
  static getSecret() {
    let secretFromEnv = this.getEnvVariable('SECRET');
    if (secretFromEnv) {
      return secretFromEnv;
    }
    if (!this.secretCache) {
      this.secretCache = 'secret';
    }
    return this.secretCache;
  }

  static getAccessTokenTTL() {
    return this.getEnvVariable('ACCESS_TOKEN_TTL');
  }

  static getRefreshTTL() {
    return this.getEnvVariable('REFRESH_TOKEN_TTL');
  }

  static getFoodImageSyncSwosyApiServerUrl() {
    return this.getEnvVariable('FOOD_IMAGE_SYNC_SWOSY_API_SERVER_URL');
  }

  static getOpenAiToken() {
    return this.getEnvVariable('OPENAI_API_KEY');
  }

  /** Optional: OpenAI image model for the AI food images, e.g. "gpt-image-2.6-flare". Tried first, the defaults of ImageRawGeneratorChatGpt follow as fallback. */
  static getOpenAiImageModel() {
    return this.getEnvVariable('OPENAI_IMAGE_MODEL');
  }

  static getMarkingSyncMode() {
    return this.getEnvVariable('MARKING_SYNC_MODE'); // Options: "TL1CSV", "TL1WEB", "SWOSY"
  }

  static getMarkingSyncTL1FileExportCsvFileEncoding(): any {
    return this.getEnvVariable('MARKING_SYNC_TL1FILE_EXPORT_CSV_FILE_ENCODING') || ('utf8' as BufferEncoding);
  }

  static getEnvFieldNameForAutoTranslateApiKey(): string {
    return 'AUTO_TRANSLATE_API_KEY';
  }

  static getAutoTranslateApiKey() {
    return this.getEnvVariable(EnvVariableHelper.getEnvFieldNameForAutoTranslateApiKey());
  }

  static getAutoTranslateProvider() {
    return this.getEnvVariable('AUTO_TRANSLATE_PROVIDER'); // Options: "ai" (default, provider from Directus Settings → AI), "deepl"
  }

  static getAutoTranslateModel() {
    return this.getEnvVariable('AUTO_TRANSLATE_MODEL'); // Optional, overrides the first model of the Directus AI settings
  }

  static getFoodImportStaleWarningDays() {
    return this.getEnvVariable('FOOD_IMPORT_STALE_WARNING_DAYS'); // Optional, default 7
  }

  static getFoodImportStaleWarningRecipient() {
    return this.getEnvVariable('FOOD_IMPORT_STALE_WARNING_RECIPIENT'); // Optional, default MailAdresses.SupportMail
  }

  static getAdminEmail() {
    return this.getEnvVariable('ADMIN_EMAIL');
  }

  static getAdminPassword() {
    return this.getEnvVariable('ADMIN_PASSWORD');
  }

  static getEnvFieldNameForAppStoreConnectPrivateKey(): string {
    return 'APP_STORE_CONNECT_PRIVATE_KEY';
  }

  static getAppStoreConnectPrivateKey() {
    return this.getEnvVariable(this.getEnvFieldNameForAppStoreConnectPrivateKey());
  }

  static getEnvFieldNameForGooglePlayServiceAccountKeyJson(): string {
    return 'GOOGLE_PLAY_SERVICE_ACCOUNT_KEY_JSON';
  }

  static getGooglePlayServiceAccountKeyJson() {
    return this.getEnvVariable(this.getEnvFieldNameForGooglePlayServiceAccountKeyJson());
  }

  static getSyncForCustomer(): SyncForCustomerEnum | null {
    let value = this.getEnvVariable('SYNC_FOR_CUSTOMER');
    // check if value is a valid enum value
    if (Object.values(SyncForCustomerEnum).includes(value as SyncForCustomerEnum)) {
      return value as SyncForCustomerEnum;
    } else {
      return null;
    }
  }

  static getAppleAppId(): string | null {
    switch (this.getSyncForCustomer()) {
      case SyncForCustomerEnum.OSNABRUECK:
        return SWOSY_APP_STORE_IDS.appleAppId ?? null;
      case SyncForCustomerEnum.HANNOVER:
        return STUDI_FUTTER_APP_STORE_IDS.appleAppId ?? null;
      default:
        return null;
    }
  }

  static getGooglePlayPackageName(): string | null {
    switch (this.getSyncForCustomer()) {
      case SyncForCustomerEnum.OSNABRUECK:
        return SWOSY_APP_STORE_IDS.googlePlayPackageName ?? null;
      case SyncForCustomerEnum.HANNOVER:
        return STUDI_FUTTER_APP_STORE_IDS.googlePlayPackageName ?? null;
      default:
        return null;
    }
  }
}
