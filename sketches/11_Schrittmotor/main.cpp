// 11_Schrittmotor
// Schrittmotor 28BYJ-48 am Treiber ULN2003: IN1..IN4 an PC0..PC3.
// (Baustein "Schrittmotor" unter dem Board anstecken.)
//
// Halbschrittbetrieb: 8 Muster pro Zyklus, 4096 Halbschritte = eine Umdrehung.
// Taster PA1 gedrückt -> andere Drehrichtung.
// Taster PA6 gedrückt -> doppelte Pause (halbe Drehzahl).
// Probier aus, was ohne delay() passiert: Der Motor kommt nicht mehr mit.
#include <Arduino.h>
#include <PortOut.h>

const int P_RICHTUNG = PA1;
const int P_LANGSAM = PA6;

PortOut P_motor(PortC, 0x0F);     // nur PC0..PC3

//                      IN4 IN3 IN2 IN1
const int halbschritt[8] = { 0b1000, 0b1100, 0b0100, 0b0110, 0b0010, 0b0011, 0b0001, 0b1001 };

int schritt = 0;

void setup() {
  pinMode(P_RICHTUNG, INPUT_PULLDOWN);
  pinMode(P_LANGSAM, INPUT_PULLDOWN);
}

void loop() {
  P_motor = halbschritt[schritt];

  if (digitalRead(P_RICHTUNG) == HIGH) {
    schritt = (schritt + 7) % 8;    // einen Schritt zurück
  } else {
    schritt = (schritt + 1) % 8;
  }

  if (digitalRead(P_LANGSAM) == HIGH) {
    delay(2);
  } else {
    delay(1);                       // der Motor braucht etwa 1 ms pro Halbschritt
  }
}
