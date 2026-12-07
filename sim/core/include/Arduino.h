// Arduino API of the STM32duino core for the NUCLEO-L152RE, provided by STM-Sim.
//
// Sketches include this exactly like on the real board: #include <Arduino.h>
#ifndef SIM_ARDUINO_H
#define SIM_ARDUINO_H

#include <math.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/types.h>

#include <algorithm>
#include <cmath>
#include <functional>
#include <string>

#include "wiring_constants.h"
#include "binary.h"
#include "stm32_regs.h"
#include "PortNames.h"
#include "pins_nucleo_l152re.h"

// --- Digital I/O (wiring_digital.h) ------------------------------------------------------
void pinMode(uint32_t pin, uint32_t mode);
void digitalWrite(uint32_t pin, uint32_t value);
int digitalRead(uint32_t pin);
void digitalToggle(uint32_t pin);

// --- Analog I/O (wiring_analog.h) --------------------------------------------------------
uint32_t analogRead(uint32_t pin);
void analogWrite(uint32_t pin, uint32_t value);
void analogReadResolution(int res);
void analogWriteResolution(int res);
void analogWriteFrequency(uint32_t freq);

// --- Time (wiring_time.h) ----------------------------------------------------------------
uint32_t millis(void);
uint32_t micros(void);
void delay(uint32_t ms);
void delayMicroseconds(uint32_t us);
void yield(void);

// --- Pulse / shift / tone ----------------------------------------------------------------
uint32_t pulseIn(uint32_t pin, uint32_t state, uint32_t timeout = 1000000L);
uint32_t pulseInLong(uint32_t pin, uint32_t state, uint32_t timeout = 1000000L);
void shiftOut(uint32_t dataPin, uint32_t clockPin, uint32_t bitOrder, uint32_t value);
uint32_t shiftIn(uint32_t dataPin, uint32_t clockPin, uint32_t bitOrder);
void tone(uint8_t pin, unsigned int frequency, unsigned long duration = 0);
void noTone(uint8_t pin, bool destruct = false);

// --- Interrupts (WInterrupts.h) ----------------------------------------------------------
using callback_function_t = std::function<void(void)>;
void attachInterrupt(uint32_t pin, callback_function_t callback, uint32_t mode);
void attachInterrupt(uint32_t pin, void (*callback)(void), uint32_t mode);
void detachInterrupt(uint32_t pin);
void __enable_irq(void);
void __disable_irq(void);
#define digitalPinToInterrupt(p) (p)

#include "WCharacter.h"
#include "WMath.h"
#include "WString.h"
#include "itoa.h"
#include "avr/dtostrf.h"
#include "Print.h"
#include "Stream.h"
#include "HardwareSerial.h"
#include "HardwareTimer.h"

void setup(void);
void loop(void);

// --- printf family ------------------------------------------------------------------------
// With at least one argument these templates win over the C library variadics, so the
// conversion rules are those of the 32-bit target (e.g. "%lu" with millis()).
#ifndef SIM_CORE_BUILD
#undef printf
#undef sprintf
#undef snprintf

template <class First, class... Rest>
int printf(const char *format, const First &first, const Rest &... rest)
{
  const std::string text = sim::formatArgs(format, first, rest...);
  fwrite(text.data(), 1, text.size(), stdout);
  return static_cast<int>(text.size());
}

template <class First, class... Rest>
int sprintf(char *buffer, const char *format, const First &first, const Rest &... rest)
{
  const std::string text = sim::formatArgs(format, first, rest...);
  memcpy(buffer, text.c_str(), text.size() + 1);
  return static_cast<int>(text.size());
}

template <class First, class... Rest>
int snprintf(char *buffer, size_t size, const char *format, const First &first, const Rest &... rest)
{
  const std::string text = sim::formatArgs(format, first, rest...);
  if (size > 0) {
    const size_t count = std::min(size - 1, text.size());
    memcpy(buffer, text.data(), count);
    buffer[count] = '\0';
  }
  return static_cast<int>(text.size());
}
#endif // SIM_CORE_BUILD

#endif
