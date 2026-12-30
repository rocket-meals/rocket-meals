export function getPrivacyPolicyMarkdown(): string {
	return `# Datenschutzerklärung – Punktlandung (Score Tracker)

*Stand: Dezember 2026*

Diese Datenschutzerklärung gilt für die mobile App **Punktlandung** (interner Projektname „Score Tracker") für iOS und Android sowie deren Web-Version.

## Kurz gesagt

Die App funktioniert **ohne Konto und ohne eigene Server**. Alle Inhalte, die du anlegst – Spiele, Partien, Punkte, Freunde, Einstellungen und Bilder – werden **lokal auf deinem Gerät** gespeichert. Nur wenn du den Abgleich zwischen deinen Geräten selbst einschaltest, liegen Freunde, Spiele und Partien zusätzlich in **deinem eigenen Google Drive** (siehe unten). Es gibt **kein Tracking, keine Werbung und keine Analyse-Dienste**.

## Lokale Daten

Deine Daten verlassen dein Gerät nicht, außer du exportierst sie selbst (z. B. über die Export-Funktionen in die Zwischenablage) oder schaltest den Abgleich über dein Google Drive ein. Du kannst alle Daten auf dem Gerät jederzeit löschen:

- in der App unter **Einstellungen → Speicher → „Speicher leeren"**, oder
- durch Deinstallation der App.

Eine Datenübertragung an uns findet nicht statt; wir haben zu keinem Zeitpunkt Zugriff auf deine Inhalte.

## Abgleich über dein Google Drive (freiwillig, nur iOS)

Wenn du „Geräte abgleichen“ einschaltest und dich bei Google anmeldest, speichert die App deine **Freunde, Spiele (mit deren Bildern) und beendeten Partien** in deinem eigenen Google Drive, damit sie auf allen deinen Geräten gleich sind. Ohne diese Anmeldung passiert das nicht.

- Die Daten gehen direkt von deinem Gerät an Google. Wir haben keinen eigenen Server und können sie nicht sehen.
- Die App darf nur auf ihren eigenen versteckten Ordner zugreifen, nicht auf deine übrigen Dateien.
- Frühere und gelöschte Fassungen können noch etwa 30 Tage in diesem Ordner liegen.
- Die Anmeldung wird im geschützten Speicher deines Geräts abgelegt. Unter **Einstellungen → Datensicherung → „Von Google abmelden“** beendest du den Abgleich. Die Daten in deinem Google Drive bleiben dabei erhalten.
- Ganz löschen kannst du sie auf der Webseite von Google Drive unter **Einstellungen → Apps verwalten**. Dort werden die versteckten Daten aller Apps von Baumgartner Software gelöscht, die diesen Abgleich nutzen.

Für die Speicherung bei Google gilt die [Datenschutzerklärung von Google](https://policies.google.com/privacy).

## Bildersuche (optional)

Wenn du für ein Spiel die integrierte Bildersuche nutzt, wird dein Suchbegriff an öffentliche Bilddienste übertragen, um Ergebnisse zu laden:

- [Wikimedia Commons](https://commons.wikimedia.org)
- [Openverse](https://openverse.org)
- ggf. Google Programmable Search (nur wenn in der App-Auslieferung konfiguriert)

Dabei wird – wie bei jedem Internet-Abruf – deine IP-Adresse technisch bedingt an den jeweiligen Dienst übermittelt. Ausgewählte Bilder werden lokal gespeichert und nur bei eingeschaltetem Abgleich auch in deinem Google Drive.

## App-Updates

Die App prüft beim Start über den Dienst **EAS Update** (Expo, https://expo.dev) auf Aktualisierungen. Dabei wird deine IP-Adresse technisch bedingt an Expo übermittelt; persönliche Daten werden nicht übertragen.

## Fotos und Kamera

Der Zugriff auf deine Fotos oder die Kamera erfolgt nur, wenn du einem Spiel ein eigenes Bild geben möchtest, und erst nach deiner ausdrücklichen Freigabe über den System-Dialog. Die Bilder bleiben lokal auf dem Gerät, außer du schaltest den Abgleich über dein Google Drive ein.

## Verantwortlicher / Kontakt

Baumgartner Software
E-Mail: [nils@baumgartner-software.de](mailto:nils@baumgartner-software.de)

Bei Fragen zum Datenschutz kannst du dich jederzeit an die oben genannte E-Mail-Adresse wenden.

---

## Privacy Policy (English summary)

**Punktlandung** ("Score Tracker") works without accounts and without our own servers. Everything you create (games, matches, scores, friends, settings, images) is stored **locally on your device**. Only if you switch on the optional sync (iOS) and sign in with Google, your friends, games (including their images) and finished matches are also stored in a hidden app folder in **your own Google Drive**. They go directly from your device to Google, we cannot see them. Older and deleted versions may remain there for about 30 days. You can sign out in the settings and delete the data in Google Drive under Settings → Manage apps. There is no tracking, no advertising and no analytics. Optional features that access the internet: the game image search sends your search term to public image services (Wikimedia Commons, Openverse, optionally Google), and the app checks Expo's EAS Update service for app updates – in both cases your IP address is transmitted as part of the technical request, nothing more. Photos/camera are only accessed after your explicit permission and picked images stay on the device unless you switch on the sync. You can delete all data on the device at any time via Settings → Storage → "Clear storage" or by uninstalling the app.

Contact: Baumgartner Software, [nils@baumgartner-software.de](mailto:nils@baumgartner-software.de)`;
}
