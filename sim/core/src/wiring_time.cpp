// millis / micros / delay and friends on the virtual clock.
#include "core.h"

#include <Arduino.h>

uint32_t millis(void)
{
  sim::tick(sim::cost::kTimeCall);
  return static_cast<uint32_t>(sim::now() / sim::kMs);
}

uint32_t micros(void)
{
  sim::tick(sim::cost::kTimeCall);
  return static_cast<uint32_t>(sim::now() / sim::kUs);
}

void delay(uint32_t ms)
{
  sim::advance(static_cast<sim::vtime>(ms) * sim::kMs);
}

void delayMicroseconds(uint32_t us)
{
  sim::advance(static_cast<sim::vtime>(us) * sim::kUs);
}

void yield(void)
{
  sim::tick(sim::cost::kTimeCall);
}

namespace {

// Waits until the pin has the wanted level; false when the timeout is over.
bool waitForLevel(sim::Pin pin, bool level, sim::vtime deadline)
{
  while (sim::gpioLevel(pin) != level) {
    if (sim::now() >= deadline) {
      return false;
    }
    sim::tick(sim::kUs);
  }
  return true;
}

} // namespace

uint32_t pulseIn(uint32_t ulPin, uint32_t state, uint32_t timeout)
{
  const sim::Pin pin = sim::pinFromArduino(ulPin);
  if (!pin) {
    return 0;
  }
  const bool level = state != 0;
  const sim::vtime deadline = sim::now() + static_cast<sim::vtime>(timeout) * sim::kUs;
  // Wait for a running pulse to end, for the next one to start, then measure it.
  if (!waitForLevel(pin, !level, deadline) || !waitForLevel(pin, level, deadline)) {
    return 0;
  }
  const sim::vtime start = sim::now();
  if (!waitForLevel(pin, !level, deadline)) {
    return 0;
  }
  return static_cast<uint32_t>((sim::now() - start) / sim::kUs);
}

uint32_t pulseInLong(uint32_t ulPin, uint32_t state, uint32_t timeout)
{
  return pulseIn(ulPin, state, timeout);
}

// There is no buzzer on the Base-Shield; tone() only exists so that sketches compile.
void tone(uint8_t pin, unsigned int /*frequency*/, unsigned long /*duration*/)
{
  const sim::Pin p = sim::pinFromArduino(pin);
  sim::warnOnce("tone", sim::pinName(p), "tone() wird vom Simulator nicht ausgegeben (kein Lautsprecher auf dem "
                "Base-Shield).");
}

void noTone(uint8_t /*pin*/, bool /*destruct*/) {}
