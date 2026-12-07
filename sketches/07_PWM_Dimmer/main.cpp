// 07_PWM_Dimmer
// Das Poti an PA0 dimmt die LED LC6 (PC6) über PWM.
// PC6 ist PWM-fähig (Timer 3). Zum Vergleich bekommt PC0 denselben Wert:
// PC0 hat keinen Timer und kann deshalb nur ganz an oder ganz aus sein.
#include <Arduino.h>

const int P_POTI = PA0;
const int P_LED_PWM = PC6;
const int P_LED_OHNE_PWM = PC0;

void setup() {
  Serial.begin(9600);
  analogReadResolution(12);     // Poti: 0..4095
  analogWriteFrequency(200);    // PWM-Frequenz 200 Hz
  analogWriteResolution(8);     // Tastgrad 0..255
}

void loop() {
  int rohwert = analogRead(P_POTI);
  int tastgrad = map(rohwert, 0, 4095, 0, 255);

  analogWrite(P_LED_PWM, tastgrad);
  analogWrite(P_LED_OHNE_PWM, tastgrad);

  Serial.printf("Tastgrad %3d von 255 = %3d %%\n", tastgrad, tastgrad * 100 / 255);
  delay(100);
}
