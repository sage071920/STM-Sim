// analogRead / analogWrite, following cores/arduino/wiring_analog.c of the real core
// (defaults: ADC 10 bit, PWM 8 bit at 1000 Hz, DAC on PA4/PA5).
#include "core.h"

#include <cmath>

#include <Arduino.h>

namespace {

constexpr int kMaxAdcResolution = 12;
constexpr int kMaxPwmResolution = 16;
constexpr int kDacResolution = 12;
constexpr int kReferenceMilliVolt = 3300;

struct AnalogConfig {
  int readResolution = 10;
  int internalReadResolution = 10;
  int writeResolution = 8;
  int internalWriteResolution = 8;
  uint32_t writeFrequency = 1000;
};

AnalogConfig &config()
{
  static AnalogConfig instance;
  return instance;
}

uint32_t mapResolution(uint32_t value, uint32_t from, uint32_t to)
{
  if (from != to) {
    if (from > to) {
      value = (value < static_cast<uint32_t>(1 << (from - to))) ? 0 : ((value + 1) >> (from - to)) - 1;
    } else if (value != 0) {
      value = ((value + 1) << (to - from)) - 1;
    }
  }
  return value;
}

bool isDacPin(sim::Pin pin)
{
  return pin.port == sim::kPortA && (pin.bit == 4 || pin.bit == 5);
}

// ADC channels of the L152RE: PA0..PA7, PB0, PB1, PB12..PB15, PC0..PC5.
bool isAdcPin(sim::Pin pin)
{
  switch (pin.port) {
    case sim::kPortA: return pin.bit <= 7;
    case sim::kPortB: return pin.bit <= 1 || pin.bit >= 12;
    case sim::kPortC: return pin.bit <= 5;
    default: return false;
  }
}

// Like analogInputToPinName() of the real core: 0..20 are analog input numbers
// (analogRead(0) == analogRead(A0)), otherwise only the analog pin names (PA0, A3, ...)
// are accepted. A plain digital pin number above 20 has no analog input.
sim::Pin analogInputPin(uint32_t ulPin)
{
  if (ulPin < NUM_ANALOG_INPUTS) {
    return sim::pinFromArduino(PNUM_ANALOG_BASE + ulPin);
  }
  const bool isAnalogName = (ulPin & PNUM_ANALOG_BASE) == PNUM_ANALOG_BASE && (ulPin & PNUM_ANALOG_INDEX) < NUM_ANALOG_INPUTS;
  return isAnalogName ? sim::pinFromArduino(ulPin) : sim::Pin{};
}

void warnNoAnalogInput(uint32_t ulPin)
{
  const std::string name = sim::pinName(sim::pinFromArduino(ulPin));
  sim::warnOnce("adc-pin", name,
                name + " hat keinen Analog-Eingang – analogRead() liefert 0. Analog-Pins sind z. B. PA0 (Poti), "
                "PA1, PA4, PB0, PC0, PC1.");
}

} // namespace

void analogReadResolution(int res)
{
  AnalogConfig &c = config();
  if (res <= 0 || res > 32) {
    return;
  }
  c.readResolution = res;
  if (res > kMaxAdcResolution) {
    c.internalReadResolution = kMaxAdcResolution;
  } else if (res <= 6) {
    c.internalReadResolution = 6;
  } else if (res <= 8) {
    c.internalReadResolution = 8;
  } else if (res <= 10) {
    c.internalReadResolution = 10;
  } else {
    c.internalReadResolution = 12;
  }
}

void analogWriteResolution(int res)
{
  AnalogConfig &c = config();
  if (res <= 0 || res > 32) {
    return;
  }
  c.writeResolution = res;
  c.internalWriteResolution = res > kMaxPwmResolution ? kMaxPwmResolution : res;
}

void analogWriteFrequency(uint32_t freq)
{
  config().writeFrequency = freq;
}

uint32_t analogRead(uint32_t ulPin)
{
  const AnalogConfig &c = config();
  const sim::Pin pin = analogInputPin(ulPin);
  sim::tick(sim::cost::kAnalogRead);
  if (!pin || !isAdcPin(pin)) {
    warnNoAnalogInput(ulPin);
    return 0;
  }
  // The ADC driver switches the pin to analog mode and leaves it there.
  sim::gpioEnableClock(pin.port);
  if (sim::gpioMode(pin) != sim::kModeAnalog) {
    sim::gpioConfigure(pin, sim::kModeAnalog, sim::kPullNone, false);
  }
  const int milliVolt = std::min(kReferenceMilliVolt, std::max(0, sim::gpioMilliVolt(pin)));
  const uint32_t fullScale = (1u << c.internalReadResolution) - 1;
  const uint32_t raw = static_cast<uint32_t>(std::lround(static_cast<double>(milliVolt) * fullScale / kReferenceMilliVolt));
  return mapResolution(raw, c.internalReadResolution, c.readResolution);
}

void analogWrite(uint32_t ulPin, uint32_t ulValue)
{
  const AnalogConfig &c = config();
  const sim::Pin pin = sim::pinFromArduino(ulPin);
  sim::tick(sim::cost::kAnalogWrite);
  if (!pin) {
    return;
  }
  int slot = 0;
  int channel = 0;
  if (isDacPin(pin)) {
    sim::gpioEnableClock(pin.port);
    if (sim::gpioFunction(pin) != sim::kFuncDac) {
      sim::gpioSetFunction(pin, sim::kFuncDac);
      sim::gpioConfigure(pin, sim::kModeAnalog, sim::kPullNone, false);
    }
    sim::gpioSetDac(pin, mapResolution(ulValue, c.writeResolution, kDacResolution));
  } else if (sim::timerForPin(pin, slot, channel)) {
    const uint32_t value = mapResolution(ulValue, c.writeResolution, c.internalWriteResolution);
    sim::pwmStart(pin, c.writeFrequency, value, c.internalWriteResolution);
  } else {
    // No timer on this pin: the real core falls back to a plain digital output.
    sim::warnOnce("no-pwm", sim::pinName(pin),
                  sim::pinName(pin) + " ist nicht PWM-fähig: analogWrite() schaltet den Pin nur ganz ein (Wert ab "
                  "der Hälfte) oder ganz aus. PWM-fähig sind z. B. PC6–PC9, PA6, PA7, PB6.");
    pinMode(ulPin, OUTPUT);
    digitalWrite(ulPin, mapResolution(ulValue, c.writeResolution, 8) < 128 ? LOW : HIGH);
  }
}
