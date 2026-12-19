# isolated-vm Prebuilds

Fertig gebaute Binärdateien von `isolated-vm` 5.0.3 (kommt über Directus) für Node 22 (ABI 127), geladen von den GitHub Releases des Pakets.

Warum: Beim Installieren lädt `isolated-vm` diese Datei sonst von GitHub. Lief dieser Download in einen Timeout, wurde aus dem Quellcode gebaut, und das scheitert mit neueren Compilern. Dadurch sind CI Läufe immer wieder rot geworden.

Der Patch `.yarn/patches/isolated-vm-npm-5.0.3-local-prebuilds.patch` sorgt dafür, dass das Installskript zuerst hier nachschaut. Fehlt die passende Datei (andere Node Version oder Plattform), wird wie bisher geladen und notfalls gebaut.

Bei einem Update von `isolated-vm` oder Node die passenden Dateien von https://github.com/laverdet/isolated-vm/releases hier ablegen und den Patch auf die neue Version anpassen.
