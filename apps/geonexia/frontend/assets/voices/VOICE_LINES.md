# Ansagen für eigene Stimmen

Diese Datei wird von `scripts/generate-voice-packs.js` erzeugt. Nicht von Hand ändern.

Jede Zeile unten ist eine eigene Audio Datei. Der Dateiname ist die ID plus Endung (`.mp3`, `.m4a`, `.aac` oder `.wav`).
Die Dateien kommen nach `assets/voices/<stimme>/<sprache>/`, zum Beispiel `assets/voices/nils/de/too_fast.mp3`.
Danach `yarn workspace geonexia generate:voices` ausführen und committen.
Dieselbe Liste als `voice-lines-<sprache>.tsv` (ID, Tab, Text) eignet sich für Stapelverarbeitung, zum Beispiel mit OmniVoice.

Die App setzt jede Ansage aus diesen Bausteinen zusammen. Fehlt für eine Ansage auch nur ein Baustein, liest die Systemstimme die ganze Ansage vor.
Am besten jede Datei ohne lange Stille am Anfang und Ende aufnehmen.

Eine `voice.json` im Ordner der Stimme setzt den Namen, der in der App angezeigt wird: `{ "name": "Nils" }`.

## Deutsch (`de`), 131 Dateien

- Stimme `nils`: 131 von 131 aufgenommen

| Datei | Text zum Aufnehmen |
| --- | --- |
| `app_in_background` | Die App läuft im Hintergrund |
| `target_pace_reached` | Zielgeschwindigkeit erreicht |
| `too_fast` | Zu schnell |
| `too_slow` | Zu langsam |
| `current_pace` | Aktuelle Pace |
| `target_pace` | Ziel Pace |
| `average_pace` | Durchschnittliche Pace |
| `average_speed` | Durchschnittliche Geschwindigkeit |
| `pace` | Pace |
| `tempo` | Tempo |
| `one_kilometer` | Ein Kilometer |
| `kilometer` | Kilometer |
| `meter` | Meter |
| `one_hour` | Eine Stunde |
| `hours` | Stunden |
| `minutes` | Minuten |
| `seconds` | Sekunden |
| `per_kilometer` | pro Kilometer |
| `per_hour` | pro Stunde |
| `and` | und |
| `decimal_point` | Komma |
| `number_0` | Null |
| `number_1` | Eins |
| `number_2` | Zwei |
| `number_3` | Drei |
| `number_4` | Vier |
| `number_5` | Fünf |
| `number_6` | Sechs |
| `number_7` | Sieben |
| `number_8` | Acht |
| `number_9` | Neun |
| `number_10` | Zehn |
| `number_11` | Elf |
| `number_12` | Zwölf |
| `number_13` | Dreizehn |
| `number_14` | Vierzehn |
| `number_15` | Fünfzehn |
| `number_16` | Sechzehn |
| `number_17` | Siebzehn |
| `number_18` | Achtzehn |
| `number_19` | Neunzehn |
| `number_20` | Zwanzig |
| `number_21` | Einundzwanzig |
| `number_22` | Zweiundzwanzig |
| `number_23` | Dreiundzwanzig |
| `number_24` | Vierundzwanzig |
| `number_25` | Fünfundzwanzig |
| `number_26` | Sechsundzwanzig |
| `number_27` | Siebenundzwanzig |
| `number_28` | Achtundzwanzig |
| `number_29` | Neunundzwanzig |
| `number_30` | Dreißig |
| `number_31` | Einunddreißig |
| `number_32` | Zweiunddreißig |
| `number_33` | Dreiunddreißig |
| `number_34` | Vierunddreißig |
| `number_35` | Fünfunddreißig |
| `number_36` | Sechsunddreißig |
| `number_37` | Siebenunddreißig |
| `number_38` | Achtunddreißig |
| `number_39` | Neununddreißig |
| `number_40` | Vierzig |
| `number_41` | Einundvierzig |
| `number_42` | Zweiundvierzig |
| `number_43` | Dreiundvierzig |
| `number_44` | Vierundvierzig |
| `number_45` | Fünfundvierzig |
| `number_46` | Sechsundvierzig |
| `number_47` | Siebenundvierzig |
| `number_48` | Achtundvierzig |
| `number_49` | Neunundvierzig |
| `number_50` | Fünfzig |
| `number_51` | Einundfünfzig |
| `number_52` | Zweiundfünfzig |
| `number_53` | Dreiundfünfzig |
| `number_54` | Vierundfünfzig |
| `number_55` | Fünfundfünfzig |
| `number_56` | Sechsundfünfzig |
| `number_57` | Siebenundfünfzig |
| `number_58` | Achtundfünfzig |
| `number_59` | Neunundfünfzig |
| `number_60` | Sechzig |
| `number_61` | Einundsechzig |
| `number_62` | Zweiundsechzig |
| `number_63` | Dreiundsechzig |
| `number_64` | Vierundsechzig |
| `number_65` | Fünfundsechzig |
| `number_66` | Sechsundsechzig |
| `number_67` | Siebenundsechzig |
| `number_68` | Achtundsechzig |
| `number_69` | Neunundsechzig |
| `number_70` | Siebzig |
| `number_71` | Einundsiebzig |
| `number_72` | Zweiundsiebzig |
| `number_73` | Dreiundsiebzig |
| `number_74` | Vierundsiebzig |
| `number_75` | Fünfundsiebzig |
| `number_76` | Sechsundsiebzig |
| `number_77` | Siebenundsiebzig |
| `number_78` | Achtundsiebzig |
| `number_79` | Neunundsiebzig |
| `number_80` | Achtzig |
| `number_81` | Einundachtzig |
| `number_82` | Zweiundachtzig |
| `number_83` | Dreiundachtzig |
| `number_84` | Vierundachtzig |
| `number_85` | Fünfundachtzig |
| `number_86` | Sechsundachtzig |
| `number_87` | Siebenundachtzig |
| `number_88` | Achtundachtzig |
| `number_89` | Neunundachtzig |
| `number_90` | Neunzig |
| `number_91` | Einundneunzig |
| `number_92` | Zweiundneunzig |
| `number_93` | Dreiundneunzig |
| `number_94` | Vierundneunzig |
| `number_95` | Fünfundneunzig |
| `number_96` | Sechsundneunzig |
| `number_97` | Siebenundneunzig |
| `number_98` | Achtundneunzig |
| `number_99` | Neunundneunzig |
| `number_100` | Hundert |
| `number_200` | Zweihundert |
| `number_300` | Dreihundert |
| `number_400` | Vierhundert |
| `number_500` | Fünfhundert |
| `number_600` | Sechshundert |
| `number_700` | Siebenhundert |
| `number_800` | Achthundert |
| `number_900` | Neunhundert |
| `number_1000` | Tausend |

## Englisch (`en`), 130 Dateien

| Datei | Text zum Aufnehmen |
| --- | --- |
| `app_in_background` | The app is running in the background |
| `target_pace_reached` | Target pace reached |
| `too_fast` | Too fast |
| `too_slow` | Too slow |
| `current_pace` | Current pace |
| `target_pace` | Target pace |
| `average_pace` | Average pace |
| `average_speed` | Average speed |
| `pace` | Pace |
| `kilometer` | Kilometer |
| `kilometers` | Kilometers |
| `meters` | Meters |
| `hour` | Hour |
| `hours` | Hours |
| `minutes` | Minutes |
| `seconds` | Seconds |
| `per_kilometer` | per kilometer |
| `per_hour` | per hour |
| `and` | and |
| `decimal_point` | point |
| `number_0` | Zero |
| `number_1` | One |
| `number_2` | Two |
| `number_3` | Three |
| `number_4` | Four |
| `number_5` | Five |
| `number_6` | Six |
| `number_7` | Seven |
| `number_8` | Eight |
| `number_9` | Nine |
| `number_10` | Ten |
| `number_11` | Eleven |
| `number_12` | Twelve |
| `number_13` | Thirteen |
| `number_14` | Fourteen |
| `number_15` | Fifteen |
| `number_16` | Sixteen |
| `number_17` | Seventeen |
| `number_18` | Eighteen |
| `number_19` | Nineteen |
| `number_20` | Twenty |
| `number_21` | Twenty-one |
| `number_22` | Twenty-two |
| `number_23` | Twenty-three |
| `number_24` | Twenty-four |
| `number_25` | Twenty-five |
| `number_26` | Twenty-six |
| `number_27` | Twenty-seven |
| `number_28` | Twenty-eight |
| `number_29` | Twenty-nine |
| `number_30` | Thirty |
| `number_31` | Thirty-one |
| `number_32` | Thirty-two |
| `number_33` | Thirty-three |
| `number_34` | Thirty-four |
| `number_35` | Thirty-five |
| `number_36` | Thirty-six |
| `number_37` | Thirty-seven |
| `number_38` | Thirty-eight |
| `number_39` | Thirty-nine |
| `number_40` | Forty |
| `number_41` | Forty-one |
| `number_42` | Forty-two |
| `number_43` | Forty-three |
| `number_44` | Forty-four |
| `number_45` | Forty-five |
| `number_46` | Forty-six |
| `number_47` | Forty-seven |
| `number_48` | Forty-eight |
| `number_49` | Forty-nine |
| `number_50` | Fifty |
| `number_51` | Fifty-one |
| `number_52` | Fifty-two |
| `number_53` | Fifty-three |
| `number_54` | Fifty-four |
| `number_55` | Fifty-five |
| `number_56` | Fifty-six |
| `number_57` | Fifty-seven |
| `number_58` | Fifty-eight |
| `number_59` | Fifty-nine |
| `number_60` | Sixty |
| `number_61` | Sixty-one |
| `number_62` | Sixty-two |
| `number_63` | Sixty-three |
| `number_64` | Sixty-four |
| `number_65` | Sixty-five |
| `number_66` | Sixty-six |
| `number_67` | Sixty-seven |
| `number_68` | Sixty-eight |
| `number_69` | Sixty-nine |
| `number_70` | Seventy |
| `number_71` | Seventy-one |
| `number_72` | Seventy-two |
| `number_73` | Seventy-three |
| `number_74` | Seventy-four |
| `number_75` | Seventy-five |
| `number_76` | Seventy-six |
| `number_77` | Seventy-seven |
| `number_78` | Seventy-eight |
| `number_79` | Seventy-nine |
| `number_80` | Eighty |
| `number_81` | Eighty-one |
| `number_82` | Eighty-two |
| `number_83` | Eighty-three |
| `number_84` | Eighty-four |
| `number_85` | Eighty-five |
| `number_86` | Eighty-six |
| `number_87` | Eighty-seven |
| `number_88` | Eighty-eight |
| `number_89` | Eighty-nine |
| `number_90` | Ninety |
| `number_91` | Ninety-one |
| `number_92` | Ninety-two |
| `number_93` | Ninety-three |
| `number_94` | Ninety-four |
| `number_95` | Ninety-five |
| `number_96` | Ninety-six |
| `number_97` | Ninety-seven |
| `number_98` | Ninety-eight |
| `number_99` | Ninety-nine |
| `number_100` | One hundred |
| `number_200` | Two hundred |
| `number_300` | Three hundred |
| `number_400` | Four hundred |
| `number_500` | Five hundred |
| `number_600` | Six hundred |
| `number_700` | Seven hundred |
| `number_800` | Eight hundred |
| `number_900` | Nine hundred |
| `number_1000` | One thousand |
