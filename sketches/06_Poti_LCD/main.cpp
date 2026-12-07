// 06_Poti_LCD
// Liest die Spannung des Potis R50 an PA0 mit dem AD-Wandler (12 Bit) und zeigt
// Rohwert und Spannung auf dem LCD und dem Seriellen Monitor.
//
// 12 Bit: 0 V -> 0, 3,3 V -> 4095.   Spannung in mV = Rohwert * 3300 / 4095
#include <Arduino.h>
#include <LCD.h>

lcd mylcd;

const int P_POTI = PA0;

void setup() {
  Serial.begin(9600);
  analogReadResolution(12);

  mylcd.init();                 // ohne init() bleibt das Display leer!
  mylcd.cls();
  mylcd.locate(0, 0);           // Spalte 0, Zeile 0
  mylcd.printf("Roh:");
  mylcd.locate(0, 1);           // Spalte 0, Zeile 1
  mylcd.printf("U  :");
}

void loop() {
  unsigned int rohwert = analogRead(P_POTI);
  unsigned int millivolt = rohwert * 3300 / 4095;

  mylcd.locate(5, 0);
  mylcd.printf("%4d", rohwert);
  mylcd.locate(5, 1);
  mylcd.printf("%4d mV", millivolt);

  Serial.printf("Rohwert = %4d   U = %4d mV\n", rohwert, millivolt);
  delay(250);
}
