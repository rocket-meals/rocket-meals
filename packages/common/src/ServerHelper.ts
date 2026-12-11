import { StringHelper } from './StringHelper';

export type ServerConfig = {
  server_url: string;
  // URL scheme of the native app that talks to this server, e.g. app-rocket-meals-swosy (deep links scheme://path).
  app_scheme?: string;
};

export class ServerHelper {
  public static readonly TEST_SERVER_CONFIG: ServerConfig = {
    server_url: 'https://test.rocket-meals.de/rocket-meals/api',
    app_scheme: 'app-rocket-meals',
  };

  public static readonly SWOSY_SERVER_CONFIG: ServerConfig = {
    server_url: 'https://swosy.rocket-meals.de/rocket-meals/api',
    app_scheme: 'app-rocket-meals-swosy',
  };

  public static readonly STUDI_FUTTER_SERVER_CONFIG: ServerConfig = {
    server_url: 'https://studi-futter.rocket-meals.de/rocket-meals/api',
    app_scheme: 'app-rocket-meals-studi-futter',
  };

  // Web-only tenant (no native app yet), served from the central repository
  // under https://rocket-meals.de/rocket-meals/darmstadt/.
  public static readonly DARMSTADT_SERVER_CONFIG: ServerConfig = {
    server_url: 'https://darmstadt.rocket-meals.de/rocket-meals/api',
  };

  public static readonly SERVER_CONFIG_MUENSTER: ServerConfig = {
    server_url: 'https://muenster.rocket-meals.de/rocket-meals/api',
  };

  public static readonly ALL_SERVER_CONFIGS: ServerConfig[] = [ServerHelper.TEST_SERVER_CONFIG, ServerHelper.SWOSY_SERVER_CONFIG, ServerHelper.STUDI_FUTTER_SERVER_CONFIG, ServerHelper.DARMSTADT_SERVER_CONFIG, ServerHelper.SERVER_CONFIG_MUENSTER];

  /** Native app scheme of a known server (e.g. the backend's PUBLIC_URL), null for unknown servers or servers without an app. */
  public static findAppSchemeForServerUrl(serverUrl: string | null | undefined): string | null {
    const normalize = (url: string) => StringHelper.replaceAllWithOptions({ str: url.trim(), find: '/+$', replace: '' }).toLowerCase();
    if (!serverUrl) return null;
    const wanted = normalize(serverUrl);
    const config = ServerHelper.ALL_SERVER_CONFIGS.find(candidate => normalize(candidate.server_url) === wanted);
    return config?.app_scheme ?? null;
  }
}
