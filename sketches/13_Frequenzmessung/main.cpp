// 13_Frequenzmessung
// Misst die Frequenz des Frequenzgenerators (Poti R49, 200..1000 Hz).
// Vorbereitung am Board: den Jumper FREQUENZ auf PA7 stecken (anklicken).
//
// Prinzip: Ein Interrupt zählt die steigenden Flanken. Nach genau einer Sekunde
// ist der Zählerstand die Frequenz in Hertz.
#include <Arduino.h>
#include <LCD.h>

lcd mylcd;

const int P_SIGNAL = PA7;

volatile unsigned long flanken = 0;

void ISR_flanke() {
  flanken++;
}

void setup() {
  Serial.begin(9600);
  pinMode(P_SIGNAL, INPUT_PULLDOWN);
  attachInterrupt(digitalPinToInterrupt(P_SIGNAL), ISR_flanke, RISING);

  mylcd.init();
  mylcd.cls();
  mylcd.printf("Frequenz an PA7");
}

void loop() {
  flanken = 0;
  delay(1000);                          // Messzeit: 1 Sekunde
  unsigned long frequenz = flanken;

  mylcd.locate(0, 1);
  mylcd.printf("f = %4lu Hz  ", frequenz);
  Serial.printf("f = %lu Hz\n", frequenz);
}
