import { ROCKET_MEALS_WEB_HOST } from './AppLinks';
import { StringHelper } from './StringHelper';

export type ServerConfig = {
  server_url: string;
  // Web app that talks to this server, e.g. https://rocket-meals.de/swosy (no trailing slash).
  web_url?: string;
};

export class ServerHelper {
  public static readonly TEST_SERVER_CONFIG: ServerConfig = {
    server_url: 'https://test.rocket-meals.de/rocket-meals/api',
    web_url: ROCKET_MEALS_WEB_HOST + '/rocket-meals',
  };

  public static readonly SWOSY_SERVER_CONFIG: ServerConfig = {
    server_url: 'https://swosy.rocket-meals.de/rocket-meals/api',
    web_url: ROCKET_MEALS_WEB_HOST + '/swosy',
  };

  public static readonly STUDI_FUTTER_SERVER_CONFIG: ServerConfig = {
    server_url: 'https://studi-futter.rocket-meals.de/rocket-meals/api',
    web_url: ROCKET_MEALS_WEB_HOST + '/studi-futter',
  };

  // Web-only tenant (no native app yet), served from the central repository
  // under https://rocket-meals.de/rocket-meals/darmstadt/.
  public static readonly DARMSTADT_SERVER_CONFIG: ServerConfig = {
    server_url: 'https://darmstadt.rocket-meals.de/rocket-meals/api',
    web_url: ROCKET_MEALS_WEB_HOST + '/rocket-meals/darmstadt',
  };

  public static readonly SERVER_CONFIG_MUENSTER: ServerConfig = {
    server_url: 'https://muenster.rocket-meals.de/rocket-meals/api',
    web_url: ROCKET_MEALS_WEB_HOST + '/muenster',
  };

  public static readonly ALL_SERVER_CONFIGS: ServerConfig[] = [ServerHelper.TEST_SERVER_CONFIG, ServerHelper.SWOSY_SERVER_CONFIG, ServerHelper.STUDI_FUTTER_SERVER_CONFIG, ServerHelper.DARMSTADT_SERVER_CONFIG, ServerHelper.SERVER_CONFIG_MUENSTER];

  /** Web app of a known server (e.g. the backend's PUBLIC_URL), null for unknown servers like a local one. */
  public static findWebUrlForServerUrl(serverUrl: string | null | undefined): string | null {
    const normalize = (url: string) => StringHelper.replaceAllWithOptions({ str: url.trim(), find: '/+$', replace: '' }).toLowerCase();
    if (!serverUrl) return null;
    const wanted = normalize(serverUrl);
    const config = ServerHelper.ALL_SERVER_CONFIGS.find(candidate => normalize(candidate.server_url) === wanted);
    return config?.web_url ?? null;
  }
}
