# Vendored files from Arduino_Core_STM32 (STM32duino)

Source: https://github.com/stm32duino/Arduino_Core_STM32, release 2.12.0
(PlatformIO package `framework-arduinoststm32` 4.21200.0), directory `cores/arduino/`.

Licence: GNU Lesser General Public License 2.1 (see the header of each file).

These files are used so that `String`, `Serial.print()/println()` and `Stream` behave exactly
like on the real NUCLEO-L152RE.

| File | State |
|---|---|
| `WString.h/.cpp`, `Stream.h/.cpp`, `Printable.h`, `itoa.h/.c`, `avr/dtostrf.h/.c`, `avr/pgmspace.h`, `WCharacter.h`, `WMath.h/.cpp`, `binary.h`, `wiring_constants.h` | unmodified |
| `Print.h`, `Print.cpp` | **modified** – every change is marked with `STM-Sim patch` |

Modification summary for `Print.*`: the original `printf()` is implemented with
`vdprintf((int)this, ...)` and a custom `_write()` syscall, which only works on a 32-bit target.
It was replaced by a template that forwards to the simulator's formatter
(`sim/core/include/sim_format.h`).
