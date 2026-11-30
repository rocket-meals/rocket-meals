# Tenants im Backend

Mehrere Tenants (z. B. Studierendenwerke) können sich ein Backend teilen. Erster Anwendungsfall:
Darmstadt als Tenant auf dem Testserver, erreichbar als Web-App unter
`https://rocket-meals.de/rocket-meals/darmstadt/`.

## Datenmodell

| Collection | Zweck |
| --- | --- |
| `tenants` | Ein Tenant: `alias` (Pfad in der App, z. B. `darmstadt`), `name`, `app_appearance`, `food_parser`, `foods_image_ai_generation_enabled` |
| `app_appearances` | Was Directus sonst unter Einstellungen → Darstellung speichert, einmal pro Tenant: `project_name`, `project_descriptor`, `project_logo`, `project_color`, `public_foreground`, `public_background`, `public_favicon`, `public_note` |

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
- `ServerStatusLoader` lädt die `app_appearance` des Tenants und legt ihre Felder über
  `serverInfo.info.project`. Damit zeigen alle Stellen, die Projektname, Logo und Farbe lesen,
  automatisch die Darstellung des Tenants. Leere Felder behalten den Wert aus den Directus-Einstellungen.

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

Mit `ANTHROPIC_API_KEY` zeichnet Claude die Speise als SVG-Illustration (`ImageRawGeneratorClaudeSvg`,
Modell über `FOOD_IMAGE_AI_CLAUDE_MODEL`, Standard `claude-opus-5-5`), das Chromium aus dem
PDF-Export rendert sie zu einem PNG (1024 × 1024). Claude kann keine Fotos erzeugen, das Ergebnis ist
eine Illustration. Ohne Claude-Schlüssel wird wie bisher OpenAI (`OPENAI_API_KEY`) genutzt.

Der Workflow `food-image-ai-generation` erzeugt wie bisher Bilder für alle Speisen ohne Bild, wenn
`app_settings.foods_image_ai_generation_enabled` an ist. Ist das aus, aber ein Tenant hat
`foods_image_ai_generation_enabled`, bekommen nur die Speisen dieser Tenants Bilder.

## Neuen Tenant einrichten

1. In `tenants` einen Eintrag anlegen (Alias, Name), optional eine `app_appearances` dazu.
2. Mensen, News, Gebäude, … dem Tenant zuordnen (oder einen `food_parser` wählen, der die Mensen anlegt).
3. Im Frontend eine `CustomerConfig` mit `backendTenantAlias` anlegen (Muster: `darmstadtConfig`).
