// 10_Servo_Poti
// Das Poti an PA0 stellt den Winkel eines Servos SG90 an PC6 ein.
// (Baustein "Servo SG90 (180°)" unter dem Board anstecken.)
//
// Servo-Signal: PWM mit 50 Hz (Periodendauer 20 ms). Die Pulsweite bestimmt den Winkel.
// Mit 16 Bit Auflösung gilt: Tastgrad g = Pulsweite / 20 ms, Duty-Cycle = g * 65535.
// Laut Datenblatt 1 ms .. 2 ms, die Motoren in der Schule brauchen g = 0,03 .. 0,13.
#include <Arduino.h>
#include <LCD.h>

lcd mylcd;

const int P_POTI = PA0;
const int P_SERVO = PC6;      // PWM-fähig

const float G_MIN = 0.03;     // Tastgrad für 0 Grad
const float G_MAX = 0.13;     // Tastgrad für 180 Grad

void setup() {
  Serial.begin(9600);
  analogReadResolution(12);
  analogWriteFrequency(50);       // 50 Hz
  analogWriteResolution(16);      // Duty-Cycle 0..65535

  mylcd.init();
  mylcd.cls();
  mylcd.printf("Servo an PC6");
}

void loop() {
  float anteil = analogRead(P_POTI) / 4095.0;         // 0.0 .. 1.0
  float g = G_MIN + anteil * (G_MAX - G_MIN);
  unsigned int dutyCycle = (unsigned int)(g * 65535.0);

  analogWrite(P_SERVO, dutyCycle);

  mylcd.locate(0, 1);
  mylcd.printf("g=%5.3f DC=%5d", g, dutyCycle);
  Serial.printf("Tastgrad %5.3f  Duty-Cycle %5d  Winkel ca. %3d Grad\n", g, dutyCycle, (int)(anteil * 180));
  delay(100);
}
