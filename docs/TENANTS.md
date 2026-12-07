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
`apartments`, `news`, `forms`, `collectible_events`, dazu `wikis` und `app_feedbacks` (siehe unten).
Tabellen, die an diesen hängen (Speiseangebote, Speise-Feedback, Mensa-Feedback, Auslastung, …),
brauchen kein eigenes Feld: der Tenant ergibt sich über die Verknüpfung, z. B. Speise-Feedback
mit `food.tenant.alias = darmstadt`. Weil es eine Relation ist und kein Textfeld, kann ein Tenant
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

## app_settings als Tabelle, Route wie früher

`app_settings` ist eine normale Tabelle. Damit installierte Apps, Skripte und der Wartungsserver, die
noch den Singleton erwarten, weiter funktionieren, fängt der Hook `app-settings-singleton-route-hook`
die Route ohne ID ab:

- `GET /items/app_settings` **ohne** Listen-Parameter (`limit`, `offset`, `page`, `sort`, `meta`,
  `filter`, `search`, `aggregate`, `groupBy`) liefert wie früher **ein Objekt**: die Zeile ohne Tenant.
- `PATCH /items/app_settings` mit einem einzelnen Objekt ändert die Zeile ohne Tenant.
- Mit Listen-Parametern, mit ID (`/items/app_settings/2`) oder als Batch (`{ keys, data }`) geht die
  Anfrage unverändert an Directus. Die App lädt so Server- und Tenant-Zeile (`limit=-1` plus Filter).

Das Wartungsfenster gehört immer zur Zeile ohne Tenant. Der Wartungsserver antwortet während eines
Neustarts genauso (Objekt ohne Listen-Parameter, sonst Liste). Das Backend liest mit
`AppSettingsHelper.getAppSettings()` die Zeile des Servers, `getTenantAppSettings()` die der Tenants.

**Store-Links:** `app_stores_url_to_apple` und `app_stores_url_to_google` kommen nur aus der Zeile
des Tenants, nie vom Server. Leer heißt, die App des Tenants ist nicht im Store, und die Web-App
zeigt keinen „App laden“-Banner. Der Banner nutzt nur noch diese Links (kein Rückfall auf die
Store-IDs der `CustomerConfig`).

**Anmeldefoto:** `login_background_image` ist das Foto hinter der Anmeldung (läuft langsam und
endlos von rechts nach links, Foto und Spiegelbild im Wechsel, steht still bei „Bewegung reduzieren“). Der Workflow `login-background-popular-canteen` setzt es
täglich um 4 Uhr für den Server und jeden Tenant auf das Gebäudefoto der Mensa mit den meisten
Nutzern (Profil-Mensa). Es zählen nur Fotos im Ordner „Public Images“ (vor der Anmeldung darf die
App nur die laden), sonst die nächstbeliebte Mensa. Ohne Nutzer die erste Mensa nach Sortierung,
dann nach Anlage.
Mit `login_background_image_automatic` aus bleibt das eingetragene Foto. Wie die Store-Links
kommt es nur aus der Zeile des Tenants. Im breiten Web-Layout mit Willkommensfeld gibt es kein Foto.

## Wikis und App-Feedback

- **Wikis:** ohne Tenant gelten sie für den Server und alle Tenants, außer Menüeinträgen
  (`show_in_drawer`): die betreffen das Studierendenwerk des Servers (sein BAföG-Amt, seine
  Wohnheim-FAQ) und erscheinen in Tenant-Apps nur mit „Platzhalter ersetzen“. Menüeinträge eines
  Tenants bekommen den Tenant (Darmstadt: Links auf studierendenwerkdarmstadt.de). Ein Wiki mit Tenant ersetzt in
  der App dieses Tenants das Wiki ohne Tenant mit derselben `custom_id` (z. B. eigene
  Datenschutzerklärung). Die App des Servers zeigt nur Wikis ohne Tenant. Archivierte Wikis zeigt
  keine App (`TenantScope.getWikisFilter`, `pickWikisOfTenant`).
- **Platzhalter in Wikis:** ist an einem Wiki „Platzhalter ersetzen“ (`replace_variables`) an, ersetzt
  die App in Titel und Inhalt `{{app_name}}`, `{{app_description}}` und `{{organization_name}}`
  durch die Werte der jeweiligen App (App-Name und Beschreibung aus den App-Einstellungen des
  Tenants bzw. des Servers, Organisation aus `food_responsible_organization_name`). So reicht ein
  Wiki für alle Apps, ein eigenes Wiki pro Tenant nur, wenn der Text wirklich anders ist
  (`helper/WikiVariables.ts`).
- **App-Feedback:** die App eines Tenants setzt beim Anlegen `tenant`, so sieht man, aus welcher App
  ein Feedback kam.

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

## News-Import pro Tenant

Gleiches Muster wie beim Speiseplan, aber nur für Importe, deren Quelle je Tenant anders ist.
Workflows, die auf vorhandenen Daten arbeiten (Erinnerungen, Berichte, Auslastung), und die
Wartung des Servers (Aufräumen von Logs, Dateien, Nutzern) brauchen keine Fassung pro Tenant.

- `tenants.news_parser` wählt einen Parser aus `TENANT_NEWS_PARSERS` (`news-sync-hook/index.ts`),
  Workflow `news-sync-tenant-<parser>` (stündlich) neben dem `news-sync` des Servers.
- `NewsParseSchedule` bekommt die Tenant-ID: News werden mit dem Tenant gesucht und angelegt.
  Quellen ohne Datum bekommen beim ersten Fund das aktuelle Datum, spätere Läufe behalten es.
- Parser Darmstadt (`news-sync-hook/darmstadt/`): Das Studierendenwerk hat keine News-Liste. News
  sind die Einträge im Slider der Startseite (Bildunterschrift als Titel, ohne die Werbung für eine
  andere Mensa-App) und der Text auf `hochschulgastronomie/aktuelles/` (erster Satz als Titel). Ein
  neuer Text wird eine neue News, die alte bleibt.

## Wohnheim-Import pro Tenant

- Dazu über die WordPress-Schnittstelle (`/wp-json/wp/v2/pages`, Blog-Posts gibt es nicht): jede
  Unterseite der Veranstaltungen (Seite 4932) und die 10 neuesten Pressemitteilungen (Seite 72854)
  als News mit dem Veröffentlichungsdatum der Seite, und von „Studienfinanzierung > Aktuelles“ die
  Abschnitte (getrennt durch Linien) mit einem vollen Datum, z. B. Weihnachtspause, Infoveranstaltung.
- AGB: der Rechtstext aus dem Code nennt `{{organization_name}}`, die App setzt
  `food_responsible_organization_name` der App Settings ein (beim Tenant dessen Zeile).
- `tenants.housing_parser` wählt einen Parser aus `TENANT_HOUSING_PARSERS` (`housing-sync-hook/index.ts`),
  Workflow `housing-sync-tenant-<parser>` (täglich 4 Uhr). `ApartmentsParseSchedule` legt
  Wohnheime und ihre Gebäude mit dem Tenant an.
- Links und Text oben im Wohnen-Screen: `app_settings.housing_translations` (Markdown) der
  Tenant-Zeile, sonst greift die Beschreibung der Server-Zeile.
- Parser Darmstadt (`housing-sync-hook/darmstadt/`): alle Seiten unter
  `wohnservice/wohnheime/`, eine Übersichtsseite mit Unterseiten (Karlshof) zählt nur über ihre
  Unterseiten. Name aus dem Seitentitel, erstes Foto, „rollstuhlgerecht“, „Familienwohnung“,
  „Einzelappartement“ und „Erstbezug <Jahr>“ aus dem Text. Freie Plätze nennt die Seite nicht.

## Sammel Events

- `collectible_events` hat ein `tenant`-Feld. Die App eines Tenants zeigt nur dessen Sammel Events.
  Die Teilnahmen (`collectible_event_participants`) brauchen kein eigenes Feld, der Tenant ergibt
  sich über `collectible_event`.
- Der Workflow `collectible-events-repeat` übernimmt beim Kopieren ins neue Jahr den Tenant und
  prüft Überschneidungen nur mit Events desselben Tenants. Ein Event von Darmstadt blockiert so
  nie das des Servers.

## KI-Bilder für Speisen

Der Workflow `food-image-ai-generation` erzeugt wie bisher Bilder für alle Speisen ohne Bild, wenn
`foods_image_ai_generation_enabled` in den Einstellungen des Servers an ist. Ist es dort aus, aber in
der `app_settings`-Zeile eines Tenants an, bekommen nur die Speisen dieses Tenants Bilder (OpenAI,
`OPENAI_API_KEY`). Standard ist das günstigste Bildmodell `gpt-image-2` in Qualität `low`, mit
`gpt-image-2.6-flare` als Ausweichmodell, falls OpenAI ein Modell abschaltet. `OPENAI_IMAGE_MODEL` setzt
ein anderes Modell an die erste Stelle, z. B. `gpt-image-2.6-sunburst`. Nach jedem Import mit neuem Speiseplan startet der Workflow
sofort, sonst täglich um 4 Uhr.

## Neuen Tenant einrichten

1. In `tenants` einen Eintrag anlegen (Alias, Name).
2. In `app_settings` die Zeile des Servers „Als Kopie speichern“, in der Kopie den Tenant setzen und Name, Logo, Farbe und alles Abweichende anpassen. Felder, die leer bleiben, kommen vom Server.
3. Mensen, News, Gebäude, … dem Tenant zuordnen (oder einen `food_parser` bzw. `news_parser` wählen, der sie anlegt).
4. Im Frontend eine `CustomerConfig` mit `backendTenantAlias` anlegen (Muster: `darmstadtConfig`).
