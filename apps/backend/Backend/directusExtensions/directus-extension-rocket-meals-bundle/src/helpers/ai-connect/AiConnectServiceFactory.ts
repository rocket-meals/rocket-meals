import { AiConnectHelper } from 'repo-depkit-common';
import { ApiContext } from '../ApiContext';
import { EnvVariableHelper } from '../EnvVariableHelper';
import { MyDatabaseHelper } from '../MyDatabaseHelper';
import { NanoidHelper } from '../NanoidHelper';
import { KeyValueStore } from '../RedisHelper';
import { AiConnectionDirectusRepository } from './AiConnectionDirectusRepository';
import { AiConnectOAuthHelper } from './AiConnectOAuthHelper';
import { AiConnectOAuthService } from './AiConnectOAuthService';

/** Baut den {@link AiConnectOAuthService} für Endpoint und Hook von `ai-connect`, mit Directus als Speicher. */
export class AiConnectServiceFactory {
  /** Directus env (auch aus einer `.env` Datei) zuerst, dann die Umgebung des Prozesses wie im Rest des Bundles. */
  static readEnv(apiContext: ApiContext, name: string): string | undefined {
    const value = (apiContext.env as Record<string, unknown> | undefined)?.[name];
    return typeof value === 'string' && value.length > 0 ? value : EnvVariableHelper.getEnvVariable(name) || undefined;
  }

  static create(apiContext: ApiContext, store: KeyValueStore): { myDatabaseHelper: MyDatabaseHelper; service: AiConnectOAuthService } {
    const myDatabaseHelper = new MyDatabaseHelper(apiContext);
    const service = new AiConnectOAuthService({
      store,
      connections: new AiConnectionDirectusRepository(myDatabaseHelper),
      randomString: length => NanoidHelper.getNanoid(length),
      now: () => new Date(),
      publicUrl: AiConnectHelper.normalizeBackendUrl(myDatabaseHelper.getServerUrl()),
      consentPageUrl: AiConnectServiceFactory.readEnv(apiContext, 'AI_CONNECT_CONSENT_URL') ?? null,
      allowedRedirectHosts: AiConnectOAuthHelper.parseRedirectHosts(AiConnectServiceFactory.readEnv(apiContext, 'AI_CONNECT_REDIRECT_HOSTS')),
    });
    return { myDatabaseHelper, service };
  }
}
