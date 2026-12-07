// External interrupts: 16 EXTI lines, one per pin number (PA1 and PB1 share line 1),
// like on the real MCU.
#include "core.h"

#include <Arduino.h>

namespace sim {
namespace {

struct Line {
  bool active = false;
  Pin pin;
  uint32_t mode = RISING;
  std::function<void()> callback;
  bool lastLevel = false;
};

struct Exti {
  Line lines[16];
  uint16_t activeMask = 0;
};

Exti *g_exti = nullptr;

Exti &exti()
{
  if (!g_exti) {
    g_exti = new Exti();
  }
  return *g_exti;
}

bool edgeMatches(uint32_t mode, bool rising)
{
  switch (mode) {
    case CHANGE: return true;
    case FALLING:
    case LOW: return !rising; // the L1 has no level interrupts: LOW behaves like FALLING
    default: return rising;   // RISING, HIGH and anything else
  }
}

} // namespace

void extiAttach(Pin pin, std::function<void()> callback, uint32_t mode)
{
  Exti &e = exti();
  Line &line = e.lines[pin.bit];
  if (line.active && !(line.pin == pin)) {
    warnOnce("exti-shared", pinName(pin),
             pinName(pin) + " und " + pinName(line.pin) + " teilen sich die Interrupt-Leitung EXTI" +
             std::to_string(pin.bit) + ". Es kann nur einer von beiden einen Interrupt auslösen – der zuletzt "
             "mit attachInterrupt() angemeldete Pin gewinnt.");
  }
  // Like stm32_interrupt_enable(): port clock on, pin becomes an input, pull stays as it is.
  gpioEnableClock(pin.port);
  gpioSetModeKeepPull(pin, kModeInput);
  if (gpioIsFloatingInput(pin)) {
    warnOnce("floating", pinName(pin),
             pinName(pin) + " löst Interrupts aus, ist aber ein Eingang ohne Pull-Widerstand (offener Eingang). "
             "Solange der Taster nicht gedrückt ist, kippt der Pegel zufällig und erzeugt Fehlauslösungen. "
             "Abhilfe: vor attachInterrupt() pinMode(" + pinName(pin) + ", INPUT_PULLDOWN) aufrufen.");
  }
  line.active = true;
  line.pin = pin;
  line.mode = mode;
  line.callback = std::move(callback);
  line.lastLevel = gpioLevel(pin);
  e.activeMask |= static_cast<uint16_t>(1u << pin.bit);
  const int bit = pin.bit;
  setIrqHandler(kIrqExtiBase + bit, [bit] {
    const std::function<void()> cb = exti().lines[bit].callback;
    if (cb) {
      cb();
    }
  });
}

void extiDetach(Pin pin)
{
  Exti &e = exti();
  Line &line = e.lines[pin.bit];
  if (!line.active || !(line.pin == pin)) {
    return;
  }
  line.active = false;
  line.callback = nullptr;
  e.activeMask &= static_cast<uint16_t>(~(1u << pin.bit));
  setIrqHandler(kIrqExtiBase + pin.bit, nullptr);
}

void extiPoll()
{
  Exti &e = exti();
  if (e.activeMask == 0) {
    return;
  }
  for (int i = 0; i < 16; i++) {
    Line &line = e.lines[i];
    if (!line.active) continue;
    const bool level = gpioLevel(line.pin);
    if (level == line.lastLevel) continue;
    line.lastLevel = level;
    if (edgeMatches(line.mode, level)) {
      raiseIrq(kIrqExtiBase + i);
    }
  }
}

} // namespace sim

// ---- Arduino API ------------------------------------------------------------------------------

void attachInterrupt(uint32_t pin, callback_function_t callback, uint32_t mode)
{
  const sim::Pin p = sim::pinFromArduino(pin);
  if (p) {
    sim::extiAttach(p, std::move(callback), mode);
  }
  sim::tick(sim::cost::kPinMode);
}

void attachInterrupt(uint32_t pin, void (*callback)(void), uint32_t mode)
{
  attachInterrupt(pin, callback_function_t(callback), mode);
}

void detachInterrupt(uint32_t pin)
{
  const sim::Pin p = sim::pinFromArduino(pin);
  if (p) {
    sim::extiDetach(p);
  }
  sim::tick(sim::cost::kPinMode);
}

void __enable_irq(void)
{
  sim::setInterruptsEnabled(true);
  sim::tick(sim::cost::kRegister);
}

void __disable_irq(void)
{
  sim::setInterruptsEnabled(false);
}
