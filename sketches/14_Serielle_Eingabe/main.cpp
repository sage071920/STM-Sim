// 14_Serielle_Eingabe
// Befehle vom Seriellen Monitor empfangen. Tippe unten im Monitor z. B.:
//   an      -> LC0 ein
//   aus     -> LC0 aus
//   wert 37 -> zeigt die Zahl binär auf den LEDs PC0..PC7
#include <Arduino.h>
#include <PortOut.h>

PortOut P_leds(PortC, 0xFF);

void setup() {
  Serial.begin(9600);
  Serial.println("Befehle: an | aus | wert <0..255>");
}

void loop() {
  if (Serial.available() > 0) {
    String zeile = Serial.readStringUntil('\n');
    zeile.trim();                                 // Leerzeichen und \r entfernen

    if (zeile == "an") {
      P_leds = 0x01;
      Serial.println("LC0 ist an");
    } else if (zeile == "aus") {
      P_leds = 0x00;
      Serial.println("LC0 ist aus");
    } else if (zeile.startsWith("wert ")) {
      int wert = zeile.substring(5).toInt();
      P_leds = wert & 0xFF;
      Serial.printf("LEDs zeigen %d = 0x%02X\n", wert, wert & 0xFF);
    } else {
      Serial.print("Unbekannter Befehl: ");
      Serial.println(zeile);
    }
  }
}
