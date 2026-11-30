# KI-Bilder für Speisen

Workflow `food-image-ai-generation` (Backend), Prompt in
`helpers/ai/image/ImageSafeGeneratorFood.ts` (`buildPrompt`), Modell `gpt-image-1-mini`, Qualität
`medium` (etwa 1,1 Cent pro Bild).

## Was beim Prompt hilft

Der frühere Prompt („typical cafeteria meal on a white plate … The meal is: X“) machte aus jedem
Namen ein volles Tellergericht: „Erbsen“ mit Schnitzel und Kartoffeln, „Pizza Kebap“ mit Pommes,
Chia-Pudding mit Nudeln. Geholfen hat:

- Den Namen wörtlich in Anführungszeichen übergeben: `exactly this university canteen food item: "<Name>"`.
- `Show ONLY what the name describes` plus eine ausdrückliche Verbotsliste: keine Beilagen, kein
  zusätzliches Gemüse, keine Pommes, kein Salat, keine Sauce, kein Brot, keine Getränke, keine Deko,
  kein Besteck.
- Eine Regel für Einzelzutaten („Erbsen“, „Pommes Frites“ = nur eine Portion davon) und für
  Aufzählungen (mit, und, dazu, an = genau diese Bestandteile).
- Das Gefäß vorgeben: Teller, Suppen und Eintöpfe in der Schale, Desserts im Glas oder Schälchen.
- Einheitlicher Look: heller neutraler Hintergrund, Tageslicht, 45 Grad von oben, keine Schrift,
  keine Personen, keine Hände, keine Logos.

Damit waren beim Tenant Darmstadt 75 von 82 Bildern auf Anhieb richtig.

## Typische Ausreißer und der Zusatzhinweis, der sie behoben hat

| Fall | Problem | Zusatzhinweis am Prompt-Ende |
| --- | --- | --- |
| Hinweistext statt Gericht („Besuchen Sie unsere Salatausgabe“) | Modell erfindet ein Tellergericht | Sagen, dass es ein Schild ist, und das Motiv nennen (Schüssel gemischter Salat) |
| Quark-Desserts | sieht aus wie Hüttenkäse | „Quark is a smooth, creamy German fresh cheese (not cottage cheese, no lumps)“ |
| Kohlrabi | sieht aus wie Kartoffel oder Knödel | „pale green vegetable, cut into sticks or slices, must not look like a potato or dumpling“ |
| Nougatcreme | weiß statt braun | „light brown nougat-chocolate cream“ |
| Solero-Dessert | wirkt wie Saft | „creamy layered dessert, spoonable, not a drink“ |
| Lange Aufzählung (Burger mit acht Bestandteilen) | Teile fehlen, Extras kommen dazu | Bestandteile im Hinweis noch einmal nennen und „No extra meat pieces“ |

## Ablauf für eine neue Bildrunde

1. Bilder lokal erzeugen, nicht direkt in Directus.
2. Jedes Bild ansehen (Kontaktbögen 3 × 3 mit Nummer und Speisename reichen).
3. Ausreißer mit Zusatzhinweis neu erzeugen und wieder ansehen.
4. Erst dann hochladen: Ordner „Public Images / Foods“, an der Speise `image` setzen und
   `image_generated: true`.

Neue OpenAI-Konten haben ein Bild-Limit von etwa 5 pro Minute: einzeln erzeugen und bei HTTP 429
etwa 40 Sekunden warten.
