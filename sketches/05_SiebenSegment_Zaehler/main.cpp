// 05_SiebenSegment_Zaehler
// Zählt auf der zweistelligen 7-Segment-Anzeige von 00 bis 99.
// Taster PA1 gedrückt: es wird rückwärts gezählt.
//
// Multiplexbetrieb: Beide Stellen hängen an denselben Segmentleitungen (PC0..PC7).
// PC11 schaltet die rechte Stelle (Einer) ein, PC12 die linke (Zehner). Es leuchtet
// immer nur eine Stelle, der Wechsel ist so schnell, dass das Auge beide sieht.
// Tipp: Stell oben die Zeitlupe (0,05x) ein, dann siehst du das Umschalten.
#include <Arduino.h>
#include <PortOut.h>

const int P_EINER = PC11;
const int P_ZEHNER = PC12;
const int P_RUECKWAERTS = PA1;

PortOut P_segmente(PortC, 0xFF);

//                               0     1     2     3     4     5     6     7     8     9
const unsigned int ziffer[] = { 0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F };

int zahl = 0;

// Zeigt die Zahl etwa 20 ms lang an (je 10 ms pro Stelle).
void zeigeZahl(int wert) {
  int einer = wert % 10;
  int zehner = wert / 10;

  P_segmente = ziffer[einer];       // Achtung: PortOut setzt den ganzen Port, auch PC11/PC12 auf 0
  digitalWrite(P_EINER, HIGH);
  delay(10);
  digitalWrite(P_EINER, LOW);

  P_segmente = ziffer[zehner];
  digitalWrite(P_ZEHNER, HIGH);
  delay(10);
  digitalWrite(P_ZEHNER, LOW);
}

void setup() {
  // PortOut hat alle anderen Pins von Port C zu Eingängen gemacht ->
  // die beiden Stellen-Pins danach wieder als Ausgang einstellen.
  pinMode(P_EINER, OUTPUT);
  pinMode(P_ZEHNER, OUTPUT);
  pinMode(P_RUECKWAERTS, INPUT_PULLDOWN);
}

void loop() {
  // 25 Durchgänge x 20 ms = eine halbe Sekunde pro Zahl
  for (int i = 0; i < 25; i++) {
    zeigeZahl(zahl);
  }

  if (digitalRead(P_RUECKWAERTS) == HIGH) {
    zahl = (zahl + 99) % 100;   // eins zurück, von 0 auf 99
  } else {
    zahl = (zahl + 1) % 100;
  }
}
