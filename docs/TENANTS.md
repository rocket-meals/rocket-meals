# Tenants im Backend

Mehrere Tenants (z. B. Studierendenwerke) können sich ein Backend teilen. Erster Anwendungsfall:
Darmstadt als Tenant auf dem Testserver, erreichbar als Web-App unter
`https://rocket-meals.de/rocket-meals/darmstadt/`.

## Datenmodell

| Collection | Zweck |
| --- | --- |
| `tenants` | Ein Tenant: `alias` (Pfad in der App, z. B. `darmstadt`), `name`, `food_parser` |
| `app_settings` | War ein Singleton, ist jetzt eine Tabelle: die Zeile **ohne** Tenant sind die Einstellungen des Servers (wie bisher), dazu höchstens eine Zeile **pro Tenant**. Neue Felder `project_name`, `project_descriptor`, `project_logo`, `project_color` ersetzen in der App Name, Logo und Farbe aus den Directus-Einstellungen. |

Ein M2O-Feld `tenant` (auf `tenants`) haben: `canteens`, `foods`, `markings`, `buildings`,
`apartments`, `news`, `forms`. Weil es eine Relation ist und kein Textfeld, kann ein Tenant
umbenannt werden (Alias oder Name), ohne dass ein einziger Datensatz angefasst wird.

**Leeres `tenant`-Feld heißt: gehört keinem Tenant.** Bestehende Server (swosy, studi-futter)
brauchen nichts zu tun, dort bleibt alles wie bisher.

## Frontend

- `CustomerConfig.backendTenantAlias` (in `apps/frontend/app/config.ts`) legt den Tenant fest.
  Ohne Alias lädt die App alles vom Backend, wie bisher.
- `helper/TenantScope.ts` hängt an jede Listenabfrage einer Collection mit `tenant`-Feld den
  Filter `tenant.alias = <alias>` (in `CollectionHelper.readItems`, also an einer Stelle für alle).
  Einzelabrufe per ID bleiben ungefiltert.
- `AppSettingsHelper.fetchAppSettings` lädt die Zeile des Servers und die des Tenants und legt die
  gesetzten Felder des Tenants darüber (`TenantScope.mergeAppSettings`). Leere Felder, leere
  Übersetzungslisten und das Wartungsfenster (`maintenance_*`) bleiben beim Server. Server ohne
  Tenant-Feld (alter Singleton) werden weiter als Singleton gelesen.
- `ServerStatusLoader` legt `project_name`, `project_logo`, `project_color` der Tenant-Einstellungen
  über `serverInfo.info.project`. Damit zeigen alle Stellen, die Projektname, Logo und Farbe lesen,
  automatisch die Werte des Tenants.

## app_settings als Tabelle: Wartungsfenster

Das Wartungsfenster gehört immer zur Zeile ohne Tenant. `scripts/maintenance-window.mjs` und der
Wartungsserver (`apps/maintenance-server`) können beides: Singleton (alter Stand, z. B. beim Setzen
des Fensters vor dem Neustart) und Tabelle (neuer Stand nach dem Neustart). Das Backend liest mit
`AppSettingsHelper.getAppSettings()` die Zeile des Servers, `getTenantAppSettings()` die der Tenants.

## Speiseplan-Import pro Tenant

- `tenants.food_parser` wählt einen Parser aus `TENANT_FOOD_PARSERS` (`food-sync-hook/index.ts`).
  Jeder Parser hat einen eigenen Workflow `food-sync-tenant-<parser>` (stündlich), der neben dem
  normalen `food-sync` des Servers läuft.
- `ParseSchedule` bekommt die Tenant-ID: Mensen, Speisen und Kennzeichnungen des Imports bekommen
  den Tenant, und das Aufräumen von Mensen, die nicht im Report stehen, betrifft nur Mensen desselben
  Tenants. Normaler Import und Tenant-Import löschen sich so nie gegenseitig die Speiseangebote.
- Parser Darmstadt (`food-sync-hook/darmstadt/`): liest die Seiten
  `https://studierendenwerkdarmstadt.de/hochschulgastronomie/speisen/<standort>/`, eine Mensa pro
  Standort und Ausgabe (z. B. „Lichtwiese Bistro“). Allergene und Zusatzstoffe stammen aus der Legende
  der Wochenkarte (PDF), die Kategorien (Vegan, Vegetarisch, Geflügel, …) aus der Filterliste der
  Seite. Alle externen IDs beginnen mit `darmstadt_`, damit sie nie mit anderen Parsern kollidieren.
  Die Seite zeigt nur den Studierendenpreis.

## KI-Bilder für Speisen

Der Workflow `food-image-ai-generation` erzeugt wie bisher Bilder für alle Speisen ohne Bild, wenn
`foods_image_ai_generation_enabled` in den Einstellungen des Servers an ist. Ist es dort aus, aber in
der `app_settings`-Zeile eines Tenants an, bekommen nur die Speisen dieses Tenants Bilder (OpenAI,
`OPENAI_API_KEY`).

## Neuen Tenant einrichten

1. In `tenants` einen Eintrag anlegen (Alias, Name).
2. In `app_settings` die Zeile des Servers „Als Kopie speichern“, in der Kopie den Tenant setzen und Name, Logo, Farbe und alles Abweichende anpassen. Felder, die leer bleiben, kommen vom Server.
3. Mensen, News, Gebäude, … dem Tenant zuordnen (oder einen `food_parser` wählen, der die Mensen anlegt).
4. Im Frontend eine `CustomerConfig` mit `backendTenantAlias` anlegen (Muster: `darmstadtConfig`).
