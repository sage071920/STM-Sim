// pinMode / digitalWrite / digitalRead on top of the register model, following
// cores/arduino/wiring_digital.c of the real core.
#include "core.h"

#include <Arduino.h>

namespace {

void stopAnalogOutput(sim::Pin pin)
{
  switch (sim::gpioFunction(pin)) {
    case sim::kFuncPwm:
      sim::pwmStop(pin);
      break;
    case sim::kFuncDac:
      sim::gpioSetFunction(pin, sim::kFuncNone);
      break;
    default:
      break;
  }
}

void warnNotConfigured(sim::Pin pin, const std::string &call, const std::string &hint)
{
  const std::string name = sim::pinName(pin);
  sim::warnOnce("pinmode", name + call,
                name + ": " + call + "() ohne vorheriges pinMode() – der Port ist noch nicht eingeschaltet. " + hint);
}

} // namespace

void pinMode(uint32_t ulPin, uint32_t ulMode)
{
  const sim::Pin pin = sim::pinFromArduino(ulPin);
  sim::tick(sim::cost::kPinMode);
  if (!pin) {
    return;
  }
  stopAnalogOutput(pin);
  sim::gpioEnableClock(pin.port);
  switch (ulMode) {
    case INPUT:
      sim::gpioConfigure(pin, sim::kModeInput, sim::kPullNone, false);
      break;
    case INPUT_PULLUP:
      sim::gpioConfigure(pin, sim::kModeInput, sim::kPullUp, false);
      break;
    case INPUT_PULLDOWN:
      sim::gpioConfigure(pin, sim::kModeInput, sim::kPullDown, false);
      break;
    case INPUT_ANALOG:
      sim::gpioConfigure(pin, sim::kModeAnalog, sim::kPullNone, false);
      break;
    case OUTPUT:
      sim::gpioConfigure(pin, sim::kModeOutput, sim::kPullNone, false);
      break;
    case OUTPUT_OPEN_DRAIN:
      sim::gpioConfigure(pin, sim::kModeOutput, sim::kPullNone, true);
      break;
    default:
      sim::warnOnce("pinmode-arg", sim::pinName(pin),
                    sim::pinName(pin) + ": unbekannter Modus bei pinMode(). Erlaubt sind INPUT, INPUT_PULLUP, "
                    "INPUT_PULLDOWN und OUTPUT.");
      break;
  }
}

void digitalWrite(uint32_t ulPin, uint32_t ulVal)
{
  const sim::Pin pin = sim::pinFromArduino(ulPin);
  sim::tick(sim::cost::kDigital);
  if (!pin) {
    return;
  }
  if (!sim::gpioClockEnabled(pin.port)) {
    warnNotConfigured(pin, "digitalWrite", "Der Pin gibt nichts aus. Abhilfe: pinMode(" + sim::pinName(pin) +
                      ", OUTPUT) in setup().");
    return;
  }
  sim::gpioWrite(pin, ulVal != 0);
  if (sim::gpioMode(pin) == sim::kModeInput || sim::gpioMode(pin) == sim::kModeAnalog) {
    const std::string name = sim::pinName(pin);
    sim::warnOnce("write-input", name,
                  name + ": digitalWrite() auf einen Pin, der kein Ausgang ist – am Pin ändert sich nichts. "
                  "Fehlt pinMode(" + name + ", OUTPUT)? (Achtung: ein PortOut/PortIn-Objekt auf demselben "
                  "Port stellt alle Pins des Ports um.)");
  }
}

int digitalRead(uint32_t ulPin)
{
  const sim::Pin pin = sim::pinFromArduino(ulPin);
  sim::tick(sim::cost::kDigital);
  if (!pin) {
    return LOW;
  }
  if (!sim::gpioClockEnabled(pin.port)) {
    warnNotConfigured(pin, "digitalRead", "Es wird immer 0 gelesen. Abhilfe: pinMode(" + sim::pinName(pin) +
                      ", INPUT_PULLDOWN) in setup().");
    return LOW;
  }
  return sim::gpioRead(pin) ? HIGH : LOW;
}

void digitalToggle(uint32_t ulPin)
{
  const sim::Pin pin = sim::pinFromArduino(ulPin);
  sim::tick(sim::cost::kDigital);
  if (pin && sim::gpioClockEnabled(pin.port)) {
    sim::gpioWrite(pin, !sim::gpioOutputLatch(pin));
  }
}

void shiftOut(uint32_t dataPin, uint32_t clockPin, uint32_t bitOrder, uint32_t value)
{
  for (int i = 0; i < 8; i++) {
    const int bit = bitOrder == LSBFIRST ? i : 7 - i;
    digitalWrite(dataPin, (value >> bit) & 1u);
    digitalWrite(clockPin, HIGH);
    digitalWrite(clockPin, LOW);
  }
}

uint32_t shiftIn(uint32_t dataPin, uint32_t clockPin, uint32_t bitOrder)
{
  uint32_t value = 0;
  for (int i = 0; i < 8; i++) {
    digitalWrite(clockPin, HIGH);
    const int bit = bitOrder == LSBFIRST ? i : 7 - i;
    value |= static_cast<uint32_t>(digitalRead(dataPin)) << bit;
    digitalWrite(clockPin, LOW);
  }
  return value;
}
