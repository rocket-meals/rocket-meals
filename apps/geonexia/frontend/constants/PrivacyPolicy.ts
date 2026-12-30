/**
 * Bumped whenever the privacy policy changes in a way users should be made
 * aware of again (e.g. once accounts and route/world-map sharing ship). No
 * accept-flow reads this yet - it's the anchor for that flow to be wired up
 * against once Geonexia has a login screen.
 */
export const PRIVACY_POLICY_VERSION = 2;

export function getPrivacyPolicyMarkdown(): string {
	return `# Datenschutzerklärung – Geonexia

*Stand: Dezember 2026 (Version ${PRIVACY_POLICY_VERSION})*

## Kurz gesagt

Geonexia funktioniert aktuell **ohne Konto und ohne eigenen Server**. Alle Aktivitäten, Routen, GPS-Daten und dein Kartenfortschritt (Hex-Kacheln) werden **lokal auf deinem Gerät** gespeichert. Nur wenn du den Abgleich zwischen deinen Geräten selbst einschaltest, liegen Aktivitäten und Routen zusätzlich in **deinem eigenen Google Drive** (siehe unten). Es gibt (noch) kein eigenes Geonexia Konto, kein Teilen von Aktivitäten mit anderen Nutzern und keine geteilte Weltkarte. Es gibt kein Tracking, keine Werbung und keine Analyse-Dienste.

## GPS- und Aktivitätsdaten

Wenn du eine Aktivität (z. B. einen Lauf) aufzeichnest, erfasst die App deine GPS-Position, Höhe, Geschwindigkeit und Zeitstempel in kurzen Intervallen sowie daraus abgeleitete Werte (Strecke, Tempo, Kalorien, Schritte, Höhenmeter) und den Akkustand deines Geräts. GPS-Daten können Rückschlüsse auf Wohnort, Arbeitsplatz und Bewegungsgewohnheiten zulassen – deshalb werden sie besonders sorgfältig behandelt: Diese Daten verbleiben **lokal auf deinem Gerät** und werden nicht an uns übertragen. Es gibt zwei Ausnahmen: den Abgleich über dein eigenes Google Drive, wenn du ihn einschaltest, und den gerundeten Mittelpunkt einer Route für die Bilder in Aktivitäten und Routen, den du in den Einstellungen abschalten kannst (beides siehe unten). Du kannst einzelne Aktivitäten selbst als Datei exportieren, um sie z. B. mit anderen Apps oder Geräten zu teilen – das geschieht nur, wenn du es aktiv auslöst.

Du kannst alle Aktivitäten, Routen und deinen Kartenfortschritt jederzeit vollständig löschen, z. B. über **Einstellungen → Daten Verwaltung → „Alle Daten zurücksetzen"**, oder durch Deinstallation der App. Kopien in deinem Google Drive löschst du getrennt davon, wie im nächsten Abschnitt beschrieben.

## Abgleich über dein Google Drive (freiwillig)

Wenn du „Geräte abgleichen“ einschaltest und dich bei Google anmeldest, speichert die App deine **Aktivitäten einschließlich der GPS-Aufzeichnung** und deine **Routen** in deinem eigenen Google Drive, damit sie auf allen deinen Geräten gleich sind. Ohne diese Anmeldung passiert das nicht.

- Die Daten gehen direkt von deinem Gerät an Google. Wir haben keinen eigenen Server und können sie nicht sehen.
- Die App darf nur auf ihren eigenen versteckten Ordner zugreifen, nicht auf deine übrigen Dateien.
- Frühere und gelöschte Fassungen können noch etwa 30 Tage in diesem Ordner liegen.
- Die Anmeldung wird im geschützten Speicher deines Geräts abgelegt. Unter **Einstellungen → Datensicherung → „Von Google abmelden“** beendest du den Abgleich. Die Daten in deinem Google Drive bleiben dabei erhalten.
- Ganz löschen kannst du sie auf der Webseite von Google Drive unter **Einstellungen → Apps verwalten**. Dort werden die versteckten Daten aller Apps von Baumgartner Software gelöscht, die diesen Abgleich nutzen.

Für die Speicherung bei Google gilt die [Datenschutzerklärung von Google](https://policies.google.com/privacy).

## Kartendarstellung

Zur Anzeige der Karte lädt die App Kartenkacheln vom Open-Source-Dienst **OpenFreeMap** (basierend auf Daten von OpenStreetMap). Dabei wird – wie bei jedem Internet-Abruf – deine IP-Adresse technisch bedingt an den Kartendienst übermittelt. Wir erhalten dabei keine personenbezogenen Daten von OpenFreeMap und nutzen die Kartenfunktion nicht zu Analyse- oder Trackingzwecken.

## Bilder in Aktivitäten und Routen

Als Hintergrund der Aktivitäts- und Routenkarten zeigt die App ein freies Foto des Ortes oder die Karte. Für das Foto wird der ungefähre Mittelpunkt der Route (auf etwa 100 Meter gerundet) und gegebenenfalls der Routenname an **Wikipedia** (Wikimedia Foundation, https://wikimediafoundation.org) geschickt, um einen Artikel mit Foto in der Nähe zu finden. Das Foto wird anschließend von Wikimedia geladen, die Karte wie auf der Kartenansicht von **OpenFreeMap**. Dabei wird deine IP-Adresse technisch bedingt an diese Dienste übermittelt. Die eigentlichen GPS-Aufzeichnungen werden dabei nicht übertragen. Unter **Einstellungen → Karte → „Bild in Aktivitäten und Routen“** kannst du „Gezeichnete Karte“ wählen, dann werden keine Bilder geladen.

## App-Updates

Die App prüft beim Start über den Dienst **EAS Update** (Expo, https://expo.dev) auf Aktualisierungen. Dabei wird deine IP-Adresse technisch bedingt an Expo übermittelt; persönliche Daten werden nicht übertragen.

## Berechtigungen

Der Zugriff auf Standort (GPS) und Benachrichtigungen erfolgt nur nach deiner ausdrücklichen Freigabe über den System-Dialog und ausschließlich für die entsprechenden Funktionen der App (Aufzeichnung von Aktivitäten bzw. lokale Erinnerungen).

## Geplante Erweiterungen

Wir planen, Aktivitäten und Routen künftig optional an ein Nutzerkonto zu binden und erkundete Kartenbereiche (Weltkarte) mit anderen Nutzern zu teilen – nicht live, sondern erst nach Abschluss einer Aktivität –, um z. B. Laufrouten für andere bereitzustellen und Vergleiche oder gemeinsame Herausforderungen zu ermöglichen. Sobald diese Funktionen eingeführt werden, aktualisieren wir diese Datenschutzerklärung (Versionsnummer wird erhöht) und informieren dich in der App darüber.

## Verantwortlicher / Kontakt

Baumgartner Software
E-Mail: [nils@baumgartner-software.de](mailto:nils@baumgartner-software.de)

Bei Fragen zum Datenschutz kannst du dich jederzeit an die oben genannte E-Mail-Adresse wenden.`;
}
