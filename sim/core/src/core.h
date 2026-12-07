// Internal interfaces of the simulator core. Not visible to sketches.
#pragma once

#include <cstddef>
#include <cstdint>
#include <functional>
#include <string>
#include <vector>

namespace sim {

// ---- virtual time ---------------------------------------------------------------------------

using vtime = uint64_t; // nanoseconds since reset

constexpr vtime kUs = 1000ull;
constexpr vtime kMs = 1000ull * kUs;
constexpr vtime kSec = 1000ull * kMs;

// How much simulated time an operation takes on the 32 MHz Cortex-M3 (rough, but in the
// right order of magnitude so that timing-related mistakes show up like on the board).
namespace cost {
constexpr vtime kBasicBlock = 250;        // one basic block of sketch code
constexpr vtime kRegister = 200;          // GPIOx->ODR = ...
constexpr vtime kDigital = 2 * kUs;       // digitalWrite / digitalRead
constexpr vtime kPinMode = 6 * kUs;
constexpr vtime kAnalogRead = 100 * kUs;
constexpr vtime kAnalogWrite = 30 * kUs;
constexpr vtime kTimeCall = 1 * kUs;      // millis / micros
constexpr vtime kLoop = 1 * kUs;          // one pass through the core's loop()
constexpr vtime kIsrEntry = 2 * kUs;
constexpr vtime kLcdByte = 6 * kMs;       // school LCD lib: 6 I2C writes + 6 busy waits
constexpr vtime kLcdNibble = 3 * kMs;
} // namespace cost

// ---- scheduler.cpp --------------------------------------------------------------------------

vtime now();
void tick(vtime ns);    // called for every API call and every basic block of the sketch
void advance(vtime ns); // delay(): runs events and interrupts until the time has passed

using EventId = uint64_t;
// Hardware events change simulator state only; they must not run sketch code.
EventId scheduleAt(vtime at, std::function<void(vtime at)> fn);
void cancelEvent(EventId id);

constexpr int kIrqExtiBase = 0;   // 16 EXTI lines
constexpr int kIrqTimerBase = 16; // per timer slot: update, then 4 compare channels
constexpr int kTimerSlots = 9;
constexpr int kIrqCount = kIrqTimerBase + kTimerSlots * 5;

void setIrqHandler(int irq, std::function<void()> handler);
void raiseIrq(int irq);
bool inInterrupt();
void setInterruptsEnabled(bool enabled);

void boot();
bool isHeadless();
void setSpeed(double factor);
void setPaused(bool paused);

// ---- gpio.cpp -------------------------------------------------------------------------------

enum Port : int8_t { kPortA = 0, kPortB, kPortC, kPortD, kPortE, kPortH, kPortCount };

struct Pin {
  int8_t port = -1;
  int8_t bit = 0;
  explicit operator bool() const { return port >= 0; }
  bool operator==(const Pin &o) const { return port == o.port && bit == o.bit; }
};

Pin pinFromArduino(uint32_t arduinoPin);
Pin pinFromToken(const std::string &token); // "A5", "C13"
std::string pinName(Pin pin);               // "PA5"

enum PinModeBits { kModeInput = 0, kModeOutput = 1, kModeAlternate = 2, kModeAnalog = 3 };
enum PinPull { kPullNone = 0, kPullUp = 1, kPullDown = 2 };
enum PinFunction : uint8_t { kFuncNone = 0, kFuncPwm, kFuncDac, kFuncUart };

uint32_t gpioRegRead(int port, int reg);
void gpioRegWrite(int port, int reg, uint32_t value);

void gpioEnableClock(int port);
bool gpioClockEnabled(int port);
void gpioConfigure(Pin pin, int mode, int pull, bool openDrain);
void gpioSetModeKeepPull(Pin pin, int mode);
int gpioMode(Pin pin);
bool gpioIsFloatingInput(Pin pin);
void gpioWrite(Pin pin, bool high);
bool gpioOutputLatch(Pin pin);
bool gpioRead(Pin pin);  // with diagnostics for floating pins
bool gpioLevel(Pin pin); // plain electrical level
void gpioSetFunction(Pin pin, PinFunction func, int timerSlot = -1, int channel = -1);
PinFunction gpioFunction(Pin pin);
void gpioSetDac(Pin pin, uint32_t value12);
void gpioBeforeTimerChange();
void gpioAfterTimerChange();
void gpioExternalDrive(Pin pin, int state); // 0, 1 or -1 (nothing connected / switch open)
void gpioExternalMilliVolt(Pin pin, int mV); // -1 removes the source
int gpioMilliVolt(Pin pin);
void gpioSetGenerator(Pin pin, bool level); // invalid pin detaches the frequency generator
void gpioAppendFrame(std::string &json, vtime frameEnd);

// ---- exti.cpp -------------------------------------------------------------------------------

void extiAttach(Pin pin, std::function<void()> callback, uint32_t mode);
void extiDetach(Pin pin);
void extiPoll();

// ---- timers.cpp -----------------------------------------------------------------------------

bool timerForPin(Pin pin, int &slot, int &channel);
void pwmStart(Pin pin, uint32_t hz, uint32_t value, int resolutionBits);
void pwmStop(Pin pin);
double timerChannelDuty(int slot, int channel);
double timerFrequency(int slot);
bool timerChannelLevel(int slot, int channel, vtime t);

// ---- stepper.cpp ----------------------------------------------------------------------------

void stepperUpdate(unsigned coils, vtime t);
void stepperAppendFrame(std::string &json, vtime t);

// ---- serial.cpp / lcd.cpp / fgen.cpp --------------------------------------------------------

void serialPushRx(const uint8_t *data, size_t count);
void lcdEmitIfDirty();
void generatorConfigure(Pin pin, double hz);

// ---- protocol.cpp ---------------------------------------------------------------------------

bool protoEnabled();
void protoEmit(const std::string &jsonLine);
void protoSerialByte(uint8_t c);
void protoFlush();
[[noreturn]] void quit(); // flushes the sketch's stdout, then ends the process
void protoStartReader();
bool protoTakeCommands(std::vector<std::string> &out);
void protoWaitForCommand(int timeoutMs);
void runCommand(const std::string &line);
void runInitCommands(bool pinsOnly);
std::string jsonEscape(const std::string &text);
// Shows a hint in the UI once per (code, subject).
void warnOnce(const std::string &code, const std::string &subject, const std::string &message);

} // namespace sim
