# STM-Sim

Simulator für das **NUCLEO-L152RE** mit dem **Base-Shield V1.1** – zum Üben der
Mikrocontroller-Programmierung in C++ (Arduino-Framework, wie in der Schule mit PlatformIO).

Du schreibst deinen Code in VS Code oder CLion. Beim Speichern wird er automatisch übersetzt und
auf einem gerenderten Board im Browser ausgeführt: LEDs leuchten, die 7-Segment-Anzeige zählt, das
LCD zeigt Text, Schalter, Taster und Potis lassen sich bedienen.

Es läuft **derselbe Quelltext wie auf dem echten Board** – inklusive `#include <Arduino.h>`,
`<PortOut.h>`, `<PortIn.h>` und `<LCD.h>`.

## Starten

Voraussetzungen: macOS mit den Xcode Command Line Tools (`xcode-select --install`) und Node.js ≥ 22.18.

```bash
npm install     # einmalig
npm start       # Simulator starten, Browser öffnet sich (http://localhost:4152)
```

Danach:

1. Öffne den Projektordner in **VS Code** (oder CLion).
2. Bearbeite eine Datei unter `sketches/<programm>/main.cpp` und **speichere** sie.
3. Der Simulator übersetzt das Programm, startet es neu und wechselt automatisch zu dem Programm,
   das du zuletzt gespeichert hast.

Ein neues Programm legst du mit **„+ Neu"** in der Oberfläche an – oder du erstellst selbst einen
Ordner `sketches/<name>/` mit einer `main.cpp`.

### VS Code

- `Cmd+Shift+B` startet den Simulator (Task „STM-Sim: Simulator starten").
- Compilerfehler erscheinen im **Problems-Panel** und sind anklickbar.
- Autovervollständigung für `pinMode`, `PortOut`, `lcd` usw. kommt von der C/C++-Erweiterung
  (wird beim Öffnen empfohlen).
- Tipp: `Cmd+Shift+P` → „Simple Browser: Show" → `http://localhost:4152` zeigt das Board direkt neben
  dem Code.

### CLion

- Ordner öffnen, das CMake-Projekt laden lassen → Autovervollständigung funktioniert.
- Simulator starten: im Terminal `npm start` (oder das npm-Script `start` ausführen).
- Bonus: Jedes Programm ist ein CMake-Target (`sketch_<name>`), das sich mit **Breakpoints debuggen**
  lässt. Es läuft dann ohne Board-Oberfläche, `Serial`-Ausgaben erscheinen in der Konsole.

## Was simuliert wird

| Bauteil | Pins | Bedienung / Anzeige |
|---|---|---|
| 8 LEDs LC0–LC7 | PC0–PC7 | leuchten in Originalfarbe, auch gedimmt (PWM) |
| 7-Segment-Anzeige, 2 Stellen | Segmente PC0–PC7, PC11 = rechts (Einer), PC12 = links (Zehner) | Multiplexbetrieb, flackert bei zu langsamem Umschalten |
| DIP-Schalter S1 | Schalter 1…8 = PB7…PB0 | anklicken; oben = ON = High |
| Taster beim DIP-Schalter | PB0, PB3, PB4 | gedrückt halten; high-aktiv |
| Taster unten | PA1, PA6, PA10 | gedrückt halten; high-aktiv |
| Poti R50 | PA0 | ziehen oder Pfeiltasten; 0…3,3 V |
| Frequenzgenerator (Poti R49) | Jumper auf PA1 oder PA7 | Rechtecksignal 200…1000 Hz, Jumper anklicken |
| Temperatursensor | PA4 | Spannung per Schieberegler |
| LCD 16×2 | über `LCD.h` | Punktmatrix mit Cursor |
| Nucleo | LD2 = PA5, User-Button = PC13 (low-aktiv), Reset | wie echt |
| Serielle Schnittstelle | `Serial` | Serieller Monitor mit Eingabezeile |
| Bausteine zum Anstecken | Schrittmotor PC0–PC3 · Servo 180°/360° an PC6 · DC-Motor: PA8/PC7 (M1), PA9/PB6 (M2) | animiert, mit Winkel/Drehzahl |

Unterstützte Programmierung: `pinMode`, `digitalWrite/Read`, `delay`, `millis`, `micros`,
`analogRead` (+ `analogReadResolution`), `analogWrite` (+ `analogWriteFrequency/Resolution`), `map`,
`Serial.print/println/printf/read…`, `String`, `PortOut`, `PortIn`, `lcd`, `attachInterrupt`,
`HardwareTimer` (Timer-Interrupts), direkte Registerzugriffe (`GPIOC->ODR`, `GPIOC->MODER`,
`RCC->AHBENR` …).

Taster rasten mit **Umschalt+Klick** ein. Oben rechts: **Reset**, **Pause** und **Zeitlupe**
(0,05× macht z. B. das Multiplexen der 7-Segment-Anzeige sichtbar).

## Verhält sich wie das echte Board – auch bei Fehlern

Der Simulator bildet die Eigenheiten der Hardware und der Schul-Bibliotheken nach. Typische Fehler
„funktionieren" deshalb auch hier nicht, und unter dem Board erscheint ein Hinweis, warum:

- **Eingang ohne Pull-Down** (`pinMode(pin, INPUT)` an Taster/Schalter): Der Pin ist offen, der
  gelesene Wert zufällig. Richtig: `INPUT_PULLDOWN` bzw. `.mode(PullDown)`.
- **`pinMode` vergessen:** Die LED bleibt dunkel.
- **`PortOut` schreibt den ganzen Port:** `P_segmente = 0x3F;` setzt auch PC11/PC12 auf 0 und macht
  im Konstruktor alle Pins außerhalb der Maske zu Eingängen. Darum nach dem Anlegen von `PortOut`
  `pinMode(PC11, OUTPUT)` aufrufen und die Stelle nach jedem Schreiben wieder einschalten.
- **`PortIn` macht Pins außerhalb der Maske zu Ausgängen**, `mode(PullDown)` wirkt nur auf Pin 0–7.
- **LCD:** ohne `mylcd.init()` zeigt das Display nur eine Balkenzeile. `printf` gibt höchstens
  16 Zeichen aus; Texte über 19 Zeichen überschreiben auf dem Board Speicher. `\n` ist kein
  Zeilenumbruch. Jedes Zeichen dauert ca. 6 ms.
- **PWM:** Nur bestimmte Pins können PWM (z. B. PC6–PC9). PC6 und PC7 hängen am selben Timer und
  haben deshalb immer dieselbe Frequenz.
- **Serial:** ohne `Serial.begin(9600)` kommt nichts an; viel Ausgabe bremst das Programm
  (64-Byte-Puffer bei 9600 Baud).
- **Schrittmotor:** ohne Pause zwischen den Schritten verliert er Schritte.
- **`char` ist vorzeichenlos** und `int`/`long` haben 32 Bit – wie auf dem ARM-Controller.

## Läuft es auch auf dem echten Board?

```bash
npm run check -- 06_Poti_LCD     # ein Programm mit dem echten PlatformIO-Compiler übersetzen
npm run check                    # alle Programme
npm run export -- 06_Poti_LCD    # fertiges PlatformIO-Projekt nach export/06_Poti_LCD/
```

`check` übersetzt für das NUCLEO-L152RE, ohne zu flashen (auch als Knopf „Mit echtem Compiler
prüfen" in der Oberfläche). `export` erzeugt einen Ordner mit `platformio.ini`, `src/` und `lib/`,
den du in der Schule öffnen und aufs Board laden kannst.

Dafür braucht es PlatformIO (`pio`) und die LCD-Bibliothek der Schule. Kopiere
`stm-sim.config.example.json` nach `stm-sim.config.json` und trage den `lib`-Ordner eines
Schulprojekts ein (die Datei bleibt lokal und wird nicht committet):

```json
{ "schoolLibraries": "~/Pfad/zu/deinem/Schulprojekt/lib" }
```

## Beispiele

Unter `sketches/` liegen 14 kommentierte Programme, vom Blinklicht über Taster, PortIn/PortOut,
7-Segment-Multiplex, Poti + LCD, PWM, Interrupts, Timer, Servo, Schrittmotor und DC-Motor bis zur
Frequenzmessung und seriellen Eingabe.

## Annahmen und Grenzen

- **Keine externen Pull-Down-Widerstände** an Tastern und DIP-Schaltern (laut Skript ist immer
  `INPUT_PULLDOWN` nötig). Falls das echte Shield doch welche hat: `releasedLevel` und
  `DIP_OFF_LEVEL` in `shared/board.ts` auf `0` setzen.
- **Zeit ist simuliert:** Jeder Befehl kostet ungefähr so viel Zeit wie auf dem 32-MHz-Controller.
  Das Timing stimmt in der Größenordnung, nicht auf die Mikrosekunde.
- **Servo-Kennlinie** wie im Unterricht gemessen (0,6 ms ≙ 0°, 2,6 ms ≙ 180°), nicht laut Datenblatt.
- **Temperatursensor:** nur als Spannung an PA4 (Sensortyp unbekannt).
- **LCD-Zeichensatz:** ASCII sowie ä (0xE1), ö (0xEF), ü (0xF5), ß (0xE2), ° (0xDF). Umlaute direkt
  im Quelltext erscheinen – wie auf dem echten Display – als falsche Zeichen.
- Nicht simuliert: Ultraschall-, IR-, WLAN-, Bluetooth- und LAN-Anschlüsse, Tasterprellen, `tone()`,
  I2C/SPI für eigene Bausteine.
- Getestet auf macOS (Apple Silicon). Der Compiler muss `clang++` sein.

## Aufbau des Projekts

```
sketches/            deine Programme und die Beispiele
sim/core/            simulierter Arduino-Core in C++ (Register, Timer, Interrupts, LCD, …)
  libs/              PortOut/PortIn der Schule (unverändert, Apache-2.0)
  vendor/stm32duino/ String/Print/Stream aus dem echten STM32duino-Core (LGPL-2.1)
server/              lokaler Server: beobachtet sketches/, kompiliert, startet, verbindet mit dem Browser
web/                 Oberfläche (gerendertes Board, Serieller Monitor, Pin-Monitor, Bausteine)
shared/              Pin-Belegung des Shields und Nachrichtenformate
tests/               automatische Tests (Programme laufen in simulierter Zeit)
```

Tests: `npm test` · Typprüfung: `npm run typecheck`
