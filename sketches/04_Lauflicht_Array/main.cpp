// 04_Lauflicht_Array
// Lauflicht, das zwischen PC0 und PC7 hin- und herläuft.
// Die Muster stehen in einem Array, ausgegeben wird mit PortOut.
// Der Taster PA1 macht das Lauflicht schneller, solange er gedrückt ist.
#include <Arduino.h>
#include <PortOut.h>

PortOut P_leds(PortC, 0xFF);
const int P_SCHNELL = PA1;

const unsigned int muster[] = { 0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40, 0x80 };
const int ANZAHL = 8;

int pos = 0;
int schritt = 1;    // +1 = nach oben (Richtung PC7), -1 = zurück

void setup() {
  pinMode(P_SCHNELL, INPUT_PULLDOWN);
}

void loop() {
  P_leds = muster[pos];

  if (digitalRead(P_SCHNELL) == HIGH) {
    delay(40);
  } else {
    delay(150);
  }

  pos = pos + schritt;
  if (pos == ANZAHL - 1 || pos == 0) {
    schritt = -schritt;   // am Rand umkehren
  }
}
