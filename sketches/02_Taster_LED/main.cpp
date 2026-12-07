// 02_Taster_LED
// Taster PA1 (unten links am Shield) schaltet die LED LC0 (PC0),
// der blaue User-Button auf dem Nucleo schaltet LD2 (PA5).
//
// Wichtig: Die Taster des Shields sind high-aktiv und brauchen einen Pull-Down.
// Probier aus, was passiert, wenn du INPUT_PULLDOWN durch INPUT ersetzt.
#include <Arduino.h>

const int P_TASTER = PA1;      // Taster auf dem Shield, gedrückt = HIGH
const int P_USER = USER_BTN;   // blauer Taster (PC13), gedrückt = LOW
const int P_LED = PC0;
const int P_LED_BOARD = PA5;

void setup() {
  pinMode(P_LED, OUTPUT);
  pinMode(P_LED_BOARD, OUTPUT);

  pinMode(P_TASTER, INPUT_PULLDOWN);
  pinMode(P_USER, INPUT);        // hat auf dem Nucleo schon einen Pull-Up
}

void loop() {
  if (digitalRead(P_TASTER) == HIGH) {
    digitalWrite(P_LED, HIGH);
  } else {
    digitalWrite(P_LED, LOW);
  }

  // kurz: der Vergleich liefert direkt 1 oder 0
  digitalWrite(P_LED_BOARD, digitalRead(P_USER) == LOW);
}
