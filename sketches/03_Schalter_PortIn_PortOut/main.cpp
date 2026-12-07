// 03_Schalter_PortIn_PortOut
// Die acht DIP-Schalter (PB7..PB0) werden als eine Zahl eingelesen und
// auf den acht LEDs (PC7..PC0) angezeigt. Die Zahl steht zusätzlich auf dem
// Seriellen Monitor (dezimal, hexadezimal und binär).
#include <Arduino.h>
#include <PortOut.h>
#include <PortIn.h>

PortIn P_schalter(PortB, 0xFF);   // Maske 0xFF: PB0..PB7 sind Eingänge
PortOut P_leds(PortC, 0xFF);      // Maske 0xFF: PC0..PC7 sind Ausgänge

int alterWert = -1;

void setup() {
  P_schalter.mode(PullDown);      // Schalter offen -> sicher 0
  Serial.begin(9600);
}

void loop() {
  int wert = P_schalter;          // kurz für P_schalter.read()
  P_leds = wert;                  // kurz für P_leds.write(wert)

  if (wert != alterWert) {
    alterWert = wert;
    Serial.printf("Schalter: %3d = 0x%02X = ", wert, wert);
    Serial.println(wert, BIN);
  }
  delay(20);
}
