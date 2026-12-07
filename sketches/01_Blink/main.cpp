// 01_Blink
// Die grüne LED LD2 auf dem Nucleo (PA5) blinkt im Sekundentakt,
// die rote LED LC0 auf dem Base-Shield (PC0) blinkt im Gegentakt.
#include <Arduino.h>

const int P_LED_BOARD = PA5;  // LD2 auf dem Nucleo (auch: D13 oder LED_BUILTIN)
const int P_LED_ROT = PC0;    // LC0 auf dem Base-Shield

void setup() {
  pinMode(P_LED_BOARD, OUTPUT);
  pinMode(P_LED_ROT, OUTPUT);

  Serial.begin(9600);
  Serial.println("01_Blink gestartet");
}

void loop() {
  digitalWrite(P_LED_BOARD, HIGH);
  digitalWrite(P_LED_ROT, LOW);
  Serial.println("LD2 an");
  delay(1000);

  digitalWrite(P_LED_BOARD, LOW);
  digitalWrite(P_LED_ROT, HIGH);
  Serial.println("LD2 aus");
  delay(1000);
}
