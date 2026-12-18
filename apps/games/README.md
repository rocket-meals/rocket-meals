# Games

Eine Expo App als Spielwiese: mehrere kleine Spiele in einer App, damit neue Spielideen ohne eigenes Repo ausprobiert werden können und trotzdem vom Monorepo profitieren (`repo-depkit-common`, `repo-depkit-common-ui`, CI, OTA Updates, TestFlight).

## Aufbau

- `frontend/app/index.tsx`: die Spielesammlung (Startseite).
- `frontend/games/registry.ts`: Liste aller Spiele. Das Seitenmenü zeigt in der Sammlung alle Spiele. Ist ein Spiel offen, steht oben „Zurück zur Sammlung“ und darunter das Menü dieses Spiels.
- `frontend/app/<spiel>/`: Routen eines Spiels, `frontend/games/<spiel>/`: Logik und Komponenten.
- Texte kommen aus `frontend/locales/` (Deutsch und Englisch), siehe Regeln in `AGENTS.md`.

### Neues Spiel hinzufügen

1. Ordner `frontend/games/<id>/` und Routen `frontend/app/<id>/index.tsx` (weitere Menüpunkte als eigene Routen) anlegen. Nur englische Ordnernamen.
2. Eintrag in `GAMES` in `frontend/games/registry.ts` (Titel, Beschreibung, Icon, Farbe, Menü).
3. Texte in `frontend/locales/keys.ts` und `translations.json` ergänzen.
4. `getVersionPatch()` in `frontend/config.ts` erhöhen (bei nativen Änderungen `getBuildNumber()`).

## Spiel 1: Wer war's? (`lineup`)

Krimi Rätsel: Eine Überwachungskamera zeigt eine maskierte Person vor einer Messlatte. Größe, Frisur, Haarfarbe und Brille sind zu erkennen. Zeugen haben die Person vorher ohne Maske gesehen (Bart, Kleidung, Farbe), ihre Aussagen sind sofort sichtbar, jeweils mit einem kleinen Bild. Ein gelöster Fall bringt je nach Schwierigkeit 50, 75 oder 100 Punkte. In der Gegenüberstellung passt genau eine Person zu allen Hinweisen.

- Die Figuren nutzen die Avatar Library (`MyAvatar`, DiceBear avataaars) aus `repo-depkit-common-ui`, mit Körper und Messlatte darunter.
- `frontend/games/lineup/LineupCase.ts` erzeugt jeden Fall reproduzierbar aus einem Seed. Jede unschuldige Person unterscheidet sich in mindestens einem Merkmal vom Täter. Die Tests (`frontend/__tests__/LineupCase.test.ts`) prüfen für hunderte Seeds, dass es immer genau eine Lösung gibt.
- Schwierigkeit: Leicht 4 Personen, Mittel 5, Schwer 6.
- Keine Verräter bei Mittel und Schwer: Kein Merkmal hat nur eine einzige Person (sonst ist sofort klar, dass sie es nicht war), und der Täter ist nie allein die „typischste“ Person der Reihe. Dafür unterscheiden sich nur drei bis vier Merkmale, jedes mit einem gemeinsamen anderen Wert. `getGiveawayScore` misst das, die Tests prüfen es für hunderte Seeds.
- Größen liegen nur bei ca. 170, 180 oder 190 cm (je höchstens 2 cm daneben), damit man sie an der Messlatte ablesen kann. Der Hinweis nennt nur die runde Zahl.
- Antippen einer Person: einmal ausschließen, zweimal verdächtigen, dreimal zurücksetzen.

## Spiel 2: Bergsee (`lake`)

Ein 3D See in den Bergen zum Schwimmen oder mit Kajak, Ruderboot oder Motorboot. Der Bildschirm gehört ganz der Szene (kein Header, kein Wischen für das Seitenmenü).

- Ziehen über den Bildschirm: waagerecht lenken, senkrecht die Kamera neigen. Tempo mit Minus und Plus unten.
- Ohne Berührung blenden Steuerung und Buttons nach 3,5 Sekunden aus, die nächste Berührung holt sie zurück.
- Oben links zurück zur Sammlung, oben rechts das Modal mit Tageszeit, Fahrzeug und Wellen. Die Auswahl wird gespeichert.
- `frontend/games/lake/LakeSceneHtml.ts` ist eine eigenständige HTML Seite mit einem WebGL Fragment Shader (Himmel nach Tageszeit, Berge mit Spiegelung, Wellen, Kielwasser, Fahrzeuge als Distanzfelder). Sie läuft nativ in einer WebView (`LakeView.tsx`) und im Web in einem iframe (`LakeView.web.tsx`) und braucht weder Assets noch Netz. Der Screen schickt nur `look` und `settings` Nachrichten.

## Nach jeder Änderung: im Browser prüfen (Workflow für KI und Menschen)

Ein Spiel gilt erst als fertig, wenn es im echten Browser spielbar ist und die Screenshots angesehen wurden. Tests allein reichen nicht, weil sie nicht zeigen, ob man etwas **erkennen** kann.

1. `yarn workspace games test` und `npx tsc --noEmit -p apps/games/frontend` (Logik: jeder Fall hat genau eine Lösung).
2. `yarn workspace games export:web`
3. `node apps/games/scripts/check-in-browser.mjs --cases 3 --out <ordner>` (nur ein Spiel: `--games lake`, vorinstalliertes Chromium: `CHROMIUM_PATH=<pfad>`) (aus dem Repo Root, nutzt Playwright aus `node_modules`). Das Skript
   - startet die Sammlung, tippt „Spielen“ und prüft, dass `/lineup` öffnet (kein „Unmatched Route“), dazu alle Menüseiten,
   - spielt für Leicht, Mittel und Schwer je einen Fall auf Handy (390 px), kleinem Handy (320 px) und Tablet (1024 px) im Dunkelmodus: Antippen (ausschließen, auswählen, zurücksetzen), drei Zeugenaussagen sichtbar, falsch beschuldigen, denselben Fall erneut laden und den Täter richtig beschuldigen,
   - meldet Browserfehler und endet mit Exit Code 1, wenn etwas fehlschlägt,
   - legt Screenshots von Kamera, Gegenüberstellung und Ergebnis ab.
4. **Screenshots selbst ansehen** (nicht nur den Exit Code) und gegen die Checkliste prüfen:
   - Kamera: Größe an der Messlatte ablesbar, Frisur und Haarfarbe klar vor der Wand, Brille sichtbar (falls vorhanden), auch bei kleinen Personen.
   - Gegenüberstellung: alle Gesichter vollständig, Bart erkennbar, Oberteil (Art und Farbe) sichtbar, keine überlangen Oberkörper, Buchstaben und Namen lesbar.
   - Zeugenaussagen: alle sofort sichtbar, das Bild zeigt Bart, Kleidungsart oder Farbe eindeutig.
   - Ausgeschlossene Personen: Kreuz auf dem Gesicht, Name durchgestrichen.
   - Nichts abgeschnitten oder überlappend auf 320 px, Tablet nutzt die Breite sinnvoll.
   - Alles, was ein Zeuge oder die Kamera als Hinweis nennt, muss im Bild auch zu sehen sein.
5. Erst danach Pull Request mit einem der Screenshots (siehe `AGENTS.md`), bei einer sichtbaren Änderung Vorher und Nachher.

Neue Spiele ergänzen das Skript um ihren eigenen Durchlauf (`data-testid` über `testID` in den Komponenten).

## Build, TestFlight, OTA

Wie bei den anderen Apps über `.github/workflows/ci.yml` (Jobs `games-check-build`, `games-build-ios`, `games-expo-update`):

- Beim ersten Lauf legt `eas init` das EAS Projekt an, die Projekt ID wird automatisch in `frontend/app.config.ts` eingetragen.
- Die iOS Credentials und die Bundle ID `de.baumgartner-software.games` entstehen headless über den App Store Connect API Key.
- **Einmaliger manueller Schritt für TestFlight:** Die App muss in App Store Connect angelegt werden (Apples API kann keine Apps anlegen). App Store Connect → Apps → + → Neue App, Plattform iOS, Name z. B. „Games (Baumgartner)“, Bundle ID `de.baumgartner-software.games`, SKU `games`. Danach die Apple ID der App (App Informationen) in `frontend/config.ts` als `appleAppId` eintragen, `yarn workspace games generate:eas` ausführen und `getBuildNumber()` erhöhen. Ab dann lädt die CI jeden Build automatisch zu TestFlight hoch. Bis dahin baut sie nur.

## Entwicklung

```bash
yarn games                        # Expo Dev Server
yarn workspace games test         # Jest Tests (Fall Generator, Übersetzungen)
yarn workspace games export:web   # Web Export
```
