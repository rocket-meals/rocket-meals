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

Krimi Logikrätsel: In der Gegenüberstellung steht eine Reihe von Personen, darunter stehen ein paar Hinweise von der Kamera, von Zeugen und aus den Notizen der Ermittlerin. Genau eine Person passt zu allen Hinweisen. Ein gelöster Fall bringt je nach Schwierigkeit 50, 100 oder 200 Punkte.

- Die Figuren nutzen die Avatar Library (`MyAvatar`, DiceBear avataaars) aus `repo-depkit-common-ui`, mit Körper und Messlatte darunter.
- `frontend/games/lineup/LineupCase.ts` erzeugt jeden Fall reproduzierbar aus einem Seed: zufällige Reihe, zufälliger Täter, dann eine Auswahl an Hinweisen, die nur der Täter erfüllt. Die Tests (`frontend/__tests__/LineupCase.test.ts`) prüfen das für hunderte Seeds je Schwierigkeit.
- Hinweisarten (`ClueKind`): hat ein Merkmal, hat es nicht, ca. Größe, steht neben jemandem mit einem Merkmal, neben niemandem mit einem Merkmal, ist größer oder kleiner als eine bestimmte Person, steht ganz außen oder nicht, entweder das eine oder das andere Merkmal.
- Schwierigkeit: Leicht 4 Personen und 3 direkte Hinweise. Mittel 5 Personen, 3 bis 4 Hinweise, höchstens einer direkt, mindestens einer vergleicht mit der Reihe. Schwer 6 Personen, 4 bis 5 Hinweise, keiner direkt, mindestens drei vergleichen mit der Reihe, und jeder Hinweis schließt höchstens zwei Personen aus.
- Jeder Hinweis wird gebraucht (`needsEveryClue`): Lässt man einen weg, bleiben mindestens zwei Personen übrig. Kein Hinweis ist nutzlos.
- Mehr als 6 Personen passen auf dem Handy nicht in eine Zeile. Bricht die Reihe um, wird „neben“ mehrdeutig, deshalb ist 6 das Maximum.
- Größen liegen nur bei ca. 170, 180 oder 190 cm (je höchstens 2 cm daneben), damit man sie an der Messlatte ablesen kann. Der Hinweis nennt nur die runde Zahl.
- Antippen einer Person: einmal ausschließen, zweimal verdächtigen, dreimal zurücksetzen.

## Spiel 2: Bergsee (`lake`) mit Sierra Water

Das Spiel zeigt [Sierra Water](https://patch.gg/rehan/sierra-water) von @rehan (Three.js, Code MIT, Bilder CC BY 4.0, Texturen von Poly Haven CC0). Boot oder Kajak fahren, Willow Cove, Mirror Lake, den Fluss erkunden, den See ablassen oder das Papierboot Rennen.

- Der Quellcode liegt unverändert in `apps/games/sierra-water/` (Stand v1.2.1, Commit `263fa89`). Für ein Update den Ordner durch einen neuen Stand ersetzen und neu bauen.
- `apps/games/scripts/build-sierra.mjs` baut daraus mit Vite **eine** HTML Datei mit allem darin (Skript, Worker, Texturen, Töne): `frontend/assets/sierra/sierra.html`, rund 10 MB. Eine Datei, weil die native App sie per file:// in einer WebView lädt, wo getrennte Module, Worker und Texturdateien nicht zuverlässig laden. Bauen:
  ```bash
  cd apps/games/sierra-water && npm ci && cd ../../..
  node apps/games/scripts/build-sierra.mjs
  ```
- Die App bettet Sierra ein wie die Patch Seite und nutzt dessen eigenes Protokoll (`patch-block.js`): `hello`, `set` für `scene`, `light` und `wind`, `trigger` für `reset`, `visible` zum Pausieren. Nativ lädt die WebView eine kleine Host Seite mit Sierra im iframe, im Web ist die App selbst der Host (`LakeView.tsx`, `LakeView.web.tsx`).
- Der Build hängt eine kleine Brücke an (Kanal `games-host`): Berührungen gehen an die App, und die App blendet Sierras eigene Steuerung zusammen mit ihren Buttons aus.
- Ziehen schaut sich um, gelenkt wird mit Sierras Pfeilen (oder A, D, W, S). Ohne Berührung blenden nach 3,5 Sekunden alle Bedienelemente aus, die nächste Berührung holt sie zurück. Oben links zurück zur Sammlung, oben rechts die Einstellungen (Aktivität, Uferfahrt, Karte, Tageszeit, Wind, Grafik, neu starten, Lizenzhinweis).
- Beim Bündeln setzt `build-sierra.mjs` ein paar geprüfte Änderungen ein (`EDITS`, der Build bricht ab, wenn sich Sierras Code darunter ändert) und packt das Addon der App mit hinein: `scripts/sierra-addon/lake-addon.js`.
  - **Grafik** (Flüssig, Scharf, Maximal, Standard Scharf): Die App hängt `#quality=` an die URL der Szene, eine neue Wahl lädt die Szene neu. Flüssig ist Sierras eigene Wahl (auf Handys der leichte Renderer mit höchstens 680000 Pixeln, die Auflösung darf bis 58 % fallen). Scharf nutzt den leichten Renderer mit bis zu 1,5 Mio Pixeln und fällt höchstens auf 80 %. Maximal nutzt den vollen Renderer ohne Absenken.
  - **Am Ufer entlang fahren**: Ein Autopilot fährt Boot oder Kajak auf einer Runde am Ufer entlang (mit Abstand zu dem Bereich, den Sierra befahren lässt). Er lenkt nur, solange niemand einen Pfeil hält, Gas und Bremse bleiben beim Spieler. Wer ihn außerhalb von Boot und Kajak einschaltet, landet im Boot.
  - **Endlose Flussabfahrt** (Aktivität): eine eigene Endlos Engine im Stil von Sierra (`scripts/sierra-addon/endless/`). Ein Streckengenerator (`frontend/games/lake/endless/RiverCourse.ts`, mit Tests) erzeugt aus einem Startwert immer neue Stücke: Kurven, enge L Kurven, steile Rinnen, Wasserfälle, Inseln und Y Abzweige. Unter jedem Wasserfall läuft der Fluss erst ein kurzes, ruhiges Stück gerade aus, bevor eine Kurve, Stromschnelle oder ein Abzweig kommt. An den Y Abzweigen wählt das Kajak mit seiner eigenen Linie den Arm. Ein Ziel gibt es nicht. Entlang der Strecke entsteht das Tal in Abschnitten von 24 m nach Sierras Talprofil, gezeichnet mit Sierras eigenem Flussbett Material, dazu das Wasser mit Sierras eigenem Wasser Shader, genau wie auf Sierras offenem See (Windwellen, Dünung, Glitzern, Spiegelung, Brechung, Rollwalzen in den Rinnen). Dazu Sierras Kielwasser Simulation um Kajak und Paddel und Sierras Seewellen. Nur die Strömung kommt vom endlosen Flusslauf statt von Sierras Strömungslöser. Der Lauf mäandert wie Sierras Fluss, ist etwa 5 bis 10 m tief, auch in den Stromschnellen, und hat in Rinnen und Stromschnellen kleine Steine im Wasser mit Sierras Gischt (Sierras Spritzwasser Partikel und Material). In den Stromschnellen bekommt Sierras Wasser Shader, was sonst Sierras Strömungslöser liefert: Schaum, Turbulenz, stehende Wellen und die echte Wassertiefe. So schäumen sie wie Sierras eigener Fluss. An jedem Wasserfall stehen Sierras eigene Wasserfall Strahlen (`endless-falls.js`: der gläserne Kern, der belüftete Saum und die abreißenden Tropfen aus Sierras `falls.js`), verschoben, gedreht und auf Breite und Höhe des Falls skaliert, dazu Sierras Gischtwolke am Fuß. Die Wasseroberfläche endet wie bei Sierra an einer flachen Felsschwelle und beginnt wieder im Kolk. Die Wasserhöhe ist zwischen den Metern der Strecke glatt, damit Kajak und Kamera in Rinnen nicht über Stufen hüpfen. Die Kamera dreht sich nicht mit dem Kajak, sie schaut immer flussabwärts, so sieht man das Kajak sich drehen. Der Knopf oben rechts (zwei Pfeile) dreht sie flussaufwärts und wieder zurück. Sie folgt wie eine gedämpfte Feder und gleitet über den Vorhang eines Wasserfalls hinweg. Über einen Wasserfall fährt das Kajak wie in Sierras Fluss den fallenden Vorhang hinunter, der Bug kippt mit, am Fuß taucht es kurz ein und kommt in Sierras Gischtwolke wieder hoch. Je steiler der Fluss, desto schneller sein Wasser und das Kajak darin, Paddeln kommt obendrauf. Vor jedem Stein teilt sich die Strömung und schiebt das Kajak links oder rechts vorbei, in Stromschnellen drücken Walzen und Wirbel es hin und her, und wo Bug und Stern verschiedenes Wasser treffen, dreht es sich. Das Wasser fließt ungleichmäßig wie in einem echten Fluss: schnell in der Mitte, langsamer am Ufer, und darüber Wirbel verschiedener Größe (eine Stromfunktion, `riverEddies`), die Kajak und Wasserbild gleich spüren. Gepaddelt wird mit Sierras Paddelphysik vom See (`paddleLake`), nur im fließenden Wasser: der Paddler treibt das Kajak durchs Wasser dorthin, wohin der Bug zeigt, Sierras Ruder dreht es wie ein echtes Kajak mit höchstens etwa 40° pro Sekunde und mit Trägheit beim Anlaufen und Abstoppen (etwa 3 s bis quer), und beim Lenken paddelt der Paddler auf der Seite, zu der er lenkt, länger und kräftiger (nach links also mehr links), der Rhythmus verschiebt sich dabei sofort und fließend, und das Wasser trägt es mit der Geschwindigkeit und Richtung, die das Wasserbild zeigt. Wegen seiner Masse nimmt das Kajak eine Änderung der Strömung erst über etwa eine Sekunde an, Wirbel schubsen es also sanft statt es seitlich wegzureißen. So kann man sich ganz umdrehen und langsam gegen die Strömung paddeln. Ein Tipp auf Faster (oder W) schaltet das Paddeln an und aus, ohne Paddeln treibt das Kajak und das Wasser dreht es. Brake (oder S, gehalten) paddelt rückwärts, bis das Kajak über Grund steht, gegen die Strömung so weit es geht. Nahe am Ufer lenkt es wie Sierras Kajak am Seeufer zurück ins offene Wasser, solange man nicht selbst lenkt. Am Ufer liegen wie in Sierras Tal große Granitblöcke, zu zweit bis viert gehäuft, mehr an Stromschnellen. Der Fluss wird breiter und enger, und die Strömung ist an engen Stellen schneller. Am Ufer wächst dichtes Buschwerk. Ohne Lenkung hält die Strömung das Kajak vom Ufer fern, Sierras Bäume aus dem Baumatlas und Granitblöcke mit Sierras Fels Material. Sierras Renderer, Himmel, Sonne und Nebel bleiben. Das Kajak ist Sierras Kajak mit Paddler und fährt mit Sierras Abfahrtsphysik (Schub pro Schlag, Schwerkraft in Rinnen, Queren über die Strömung, Sierras Rumpf auf sieben Wellenpunkten). Ufer und Steine bremsen es wie bei Sierra. Die Strecke liegt weit oben in Sierras Tal (z um -4000), wo kein ortsgebundener Effekt von Sierra greift.
  - **Flussabfahrt mit Toren** (Aktivität): Sierras eigene Kajakstrecke mit ihren Pylonen über Sierras ganzen Fluss, oben im Tal los, über den 12 m Wasserfall und durch die unteren Stromschnellen. Kurz vor dem See blendet sie aus und beginnt wieder oben, ohne Ende. Ein Zähler zeigt die Meter.
  - **Test der endlosen Flussabfahrt**: `node apps/games/scripts/check-endless-river.mjs` (aus dem Repo Root, vorinstalliertes Chromium: `CHROMIUM_PATH=<pfad>`) lässt das Kajak ohne Lenkung über 1,3 km paddeln, Schritt für Schritt von Hand, damit das Ergebnis nicht von der Rechnerleistung abhängt. Es prüft, dass bei jedem Schritt Wasser unter dem Kajak liegt, der Fluss tief genug ist, das Kajak auf dem Wasser schwimmt oder frei fällt, nie im Bett steckt, zwischen den Ufern bleibt, vorankommt, durch Stromschnellen und über einen Wasserfall fährt, dass die Kamera über Wasser und Wasserfall bleibt und ohne Ruck gleitet, dass das Kajak im Gefälle schneller ist als auf flachem Wasser dass die Strömung es seitlich schiebt und dreht und dass es ohne Paddeln treibt und sich von allein dreht, dass es sich ganz umdrehen und gegen die Strömung paddeln lässt und dass Brake es zum Stehen bringt. Dazu Screenshots einer Stromschnelle und eines Wasserfalls. Der Workflow `.github/workflows/games-endless-river.yml` fährt den Test bei jedem Pull Request, der `apps/games` ändert.
  - **Karte** (Einstellungen, „Karte anzeigen“): Draufsicht auf den See mit Wasser, Felsen, befahrbarem Bereich, Uferroute und dem eigenen Boot. Hochkant ist sie um eine Vierteldrehung gedreht. Die Texte kommen übersetzt aus der App.
- Sierras eigene Beschriftungen (Brake, Paddle, Cast off) bleiben englisch, sie gehören zum übernommenen Projekt.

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
