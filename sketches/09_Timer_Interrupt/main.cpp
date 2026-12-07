// 09_Timer_Interrupt
// Ein Hardware-Timer ruft zweimal pro Sekunde eine Funktion auf (Timer-Interrupt).
// Dadurch blinkt LD2 gleichmäßig, obwohl loop() gleichzeitig ein Lauflicht mit
// delay() ausgibt.
#include <Arduino.h>
#include <PortOut.h>

const int P_LED_BOARD = PA5;

HardwareTimer *timer;            // wird in setup() angelegt
PortOut P_leds(PortC, 0xFF);

volatile bool ledAn = false;
volatile unsigned long ticks = 0;

// Wird vom Timer aufgerufen – kurz halten!
void ISR_timer() {
  ledAn = !ledAn;
  digitalWrite(P_LED_BOARD, ledAn);
  ticks++;
}

void setup() {
  Serial.begin(9600);
  pinMode(P_LED_BOARD, OUTPUT);

  timer = new HardwareTimer(TIM2);
  timer->setOverflow(2, HERTZ_FORMAT);  // 2 Überläufe pro Sekunde
  timer->attachInterrupt(ISR_timer);
  timer->resume();                      // Timer starten
}

void loop() {
  for (int pos = 0; pos < 8; pos++) {
    P_leds = 1 << pos;
    delay(120);
  }
  Serial.printf("Timer-Interrupts bisher: %lu\n", ticks);
}
