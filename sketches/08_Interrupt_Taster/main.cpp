// 08_Interrupt_Taster
// Zählt Tastendrücke an PA1 mit einem Interrupt, während loop() etwas ganz
// anderes tut (LD2 blinken lassen). Der Taster PA6 setzt den Zähler zurück.
// Der Zählerstand erscheint binär auf den LEDs PC0..PC7.
//
// Merke: Variablen, die in einer ISR geändert werden, müssen volatile sein.
// In einer ISR kein delay(), kein LCD und möglichst kein Serial.print().
#include <Arduino.h>

const int P_ZAEHLEN = PA1;
const int P_RESET = PA6;
const int P_LED_BOARD = PA5;
const int P_LEDS[8] = { PC0, PC1, PC2, PC3, PC4, PC5, PC6, PC7 };

volatile int zaehler = 0;

void ISR_zaehlen() {
  zaehler++;
}

void ISR_reset() {
  zaehler = 0;
}

void setup() {
  Serial.begin(9600);
  pinMode(P_LED_BOARD, OUTPUT);
  for (int i = 0; i < 8; i++) {
    pinMode(P_LEDS[i], OUTPUT);
  }

  // Erst den Pull-Down einstellen, dann den Interrupt anmelden.
  pinMode(P_ZAEHLEN, INPUT_PULLDOWN);
  pinMode(P_RESET, INPUT_PULLDOWN);
  attachInterrupt(digitalPinToInterrupt(P_ZAEHLEN), ISR_zaehlen, RISING);   // beim Drücken
  attachInterrupt(digitalPinToInterrupt(P_RESET), ISR_reset, RISING);
}

void loop() {
  for (int bit = 0; bit < 8; bit++) {
    digitalWrite(P_LEDS[bit], (zaehler >> bit) & 1);
  }
  Serial.printf("Zaehler = %d\n", zaehler);

  // loop() ist hier absichtlich "langsam" – der Interrupt geht trotzdem nicht verloren.
  digitalWrite(P_LED_BOARD, HIGH);
  delay(500);
  digitalWrite(P_LED_BOARD, LOW);
  delay(500);
}
