// 12_DC_Motor
// Gleichstrommotor an der H-Brücke Pololu DRV8835, Motor 1:
//   PA8 = Richtung, PC7 = PWM (Drehzahl)
// (Baustein "DC-Motor (DRV8835)" unter dem Board anstecken.)
//
// Das Poti an PA0 stellt die Drehzahl ein, der Taster PA1 wechselt die Richtung.
#include <Arduino.h>
#include <LCD.h>

lcd mylcd;

const int P_POTI = PA0;
const int P_TASTER = PA1;
const int P_MOTOR1_RICHTUNG = PA8;
const int P_MOTOR1_PWM = PC7;       // PWM-fähig

void motorStellen(bool rechtslauf, int tastgrad) {
  digitalWrite(P_MOTOR1_RICHTUNG, rechtslauf);
  analogWrite(P_MOTOR1_PWM, tastgrad);
}

void setup() {
  pinMode(P_MOTOR1_RICHTUNG, OUTPUT);
  pinMode(P_TASTER, INPUT_PULLDOWN);

  analogReadResolution(12);
  analogWriteFrequency(1000);
  analogWriteResolution(8);         // Tastgrad 0..255

  mylcd.init();
  mylcd.cls();
  mylcd.printf("H-Bruecke M1");
}

void loop() {
  int tastgrad = map(analogRead(P_POTI), 0, 4095, 0, 255);
  bool rechtslauf = digitalRead(P_TASTER) == LOW;

  motorStellen(rechtslauf, tastgrad);

  mylcd.locate(0, 1);
  mylcd.printf("%s %3d%% ", rechtslauf ? "rechts" : "links ", tastgrad * 100 / 255);
  delay(100);
}
