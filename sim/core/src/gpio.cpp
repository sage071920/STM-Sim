// Register-level model of the STM32L1 GPIO ports plus the electrical view of each pin:
// what the MCU drives, what the outside world drives, and what an input therefore reads.
#include "core.h"

#include <cmath>
#include <cstdio>
#include <cstdlib>

#include <stm32_regs.h>

namespace sim {
namespace {

constexpr int kPins = 16;
constexpr int kDigitRightPin = 11; // PC11 enables the right 7-segment digit (ones)
constexpr int kDigitLeftPin = 12;  // PC12 enables the left digit (tens)
constexpr vtime kNoiseBucket = 40 * kMs;

struct PortState {
  uint32_t moder = 0;
  uint32_t pupdr = 0;
  uint32_t ospeedr = 0;
  uint32_t afr[2] = { 0, 0 };
  uint16_t otyper = 0;
  uint16_t odr = 0;
  bool clock = false;

  uint16_t extKnown = 0;  // something on the board is wired to this pin
  uint16_t extDriven = 0; // ... and currently drives it
  uint16_t extLevel = 0;
  int extMilliVolt[kPins];

  PinFunction func[kPins];
  int8_t timerSlot[kPins];
  int8_t channel[kPins];

  double frac[kPins]; // share of time the MCU drives the pin high (0..1)
  double acc[kPins];  // integral of frac since the last frame
  vtime lastIntegrate = 0;
};

struct Gpio {
  PortState ports[kPortCount];
  uint32_t rcc[16] = {};
  double segAcc[2][8] = {};
  uint16_t dac[kPins] = {};
  Pin generatorPin;
  bool generatorLevel = false;
  uint16_t traceMask[kPortCount] = {};
  vtime frameStart = 0;
};

Gpio *g_gpio = nullptr;

void parseTraceMask(Gpio &g)
{
  const char *trace = getenv("STM_SIM_TRACE");
  if (!trace) {
    return;
  }
  std::string text(trace);
  size_t start = 0;
  while (start < text.size()) {
    size_t end = text.find(',', start);
    if (end == std::string::npos) {
      end = text.size();
    }
    const Pin pin = pinFromToken(text.substr(start, end - start));
    if (pin) {
      g.traceMask[pin.port] |= static_cast<uint16_t>(1u << pin.bit);
    }
    start = end + 1;
  }
}

Gpio &gpio()
{
  if (!g_gpio) {
    g_gpio = new Gpio();
    for (PortState &p : g_gpio->ports) {
      for (int i = 0; i < kPins; i++) {
        p.extMilliVolt[i] = -1;
        p.func[i] = kFuncNone;
        p.timerSlot[i] = -1;
        p.channel[i] = -1;
        p.frac[i] = 0;
        p.acc[i] = 0;
      }
    }
    // Reset values from the reference manual (JTAG/SWD pins).
    g_gpio->ports[kPortA].moder = 0xA8000000;
    g_gpio->ports[kPortA].pupdr = 0x64000000;
    g_gpio->ports[kPortB].moder = 0x00000280;
    g_gpio->ports[kPortB].pupdr = 0x00000100;
    g_gpio->ports[kPortB].ospeedr = 0x000000C0;
    parseTraceMask(*g_gpio);
    runInitCommands(true);
  }
  return *g_gpio;
}

inline int modeOf(const PortState &p, int bit)
{
  return static_cast<int>((p.moder >> (2 * bit)) & 3u);
}

inline int pullOf(const PortState &p, int bit)
{
  return static_cast<int>((p.pupdr >> (2 * bit)) & 3u);
}

inline bool bitOf(uint16_t value, int bit)
{
  return ((value >> bit) & 1u) != 0;
}

uint64_t mix(uint64_t x)
{
  x += 0x9E3779B97F4A7C15ull;
  x = (x ^ (x >> 30)) * 0xBF58476D1CE4E5B9ull;
  x = (x ^ (x >> 27)) * 0x94D049BB133111EBull;
  return x ^ (x >> 31);
}

// An open CMOS input picks up noise: it flips at random moments (deterministic per pin).
uint64_t floatingNoise(int port, int bit, vtime t)
{
  return mix((t / kNoiseBucket) * 1000003ull + static_cast<uint64_t>(port * kPins + bit));
}

struct External {
  bool driven;
  bool level;
};

External externalOf(const Gpio &g, int port, int bit)
{
  const PortState &p = g.ports[port];
  External ext{ bitOf(p.extDriven, bit), bitOf(p.extLevel, bit) };
  if (g.generatorPin.port == port && g.generatorPin.bit == bit) {
    ext.level = (ext.driven && ext.level) || g.generatorLevel;
    ext.driven = true;
  }
  return ext;
}

bool isFloating(const Gpio &g, int port, int bit)
{
  const PortState &p = g.ports[port];
  const int mode = modeOf(p, bit);
  const bool listens = mode == kModeInput || (mode == kModeOutput && bitOf(p.otyper, bit) && bitOf(p.odr, bit));
  if (!listens || externalOf(g, port, bit).driven) {
    return false;
  }
  const int pull = pullOf(p, bit);
  return pull != kPullUp && pull != kPullDown;
}

// Level seen from outside when the MCU does not drive the pin.
bool passiveLevel(const Gpio &g, int port, int bit, vtime t)
{
  const External ext = externalOf(g, port, bit);
  if (ext.driven) {
    return ext.level;
  }
  const int pull = pullOf(g.ports[port], bit);
  if (pull == kPullUp) return true;
  if (pull == kPullDown) return false;
  return (floatingNoise(port, bit, t) & 1u) != 0;
}

bool levelOf(const Gpio &g, int port, int bit, vtime t)
{
  const PortState &p = g.ports[port];
  switch (modeOf(p, bit)) {
    case kModeOutput:
      if (bitOf(p.otyper, bit) && bitOf(p.odr, bit)) {
        return passiveLevel(g, port, bit, t); // open drain, released
      }
      return bitOf(p.odr, bit);
    case kModeAlternate:
      if (p.func[bit] == kFuncPwm) {
        return timerChannelLevel(p.timerSlot[bit], p.channel[bit], t);
      }
      return p.func[bit] == kFuncUart ? true : passiveLevel(g, port, bit, t);
    case kModeAnalog:
      return false; // Schmitt trigger is switched off
    default:
      return passiveLevel(g, port, bit, t);
  }
}

double driveFraction(const Gpio &g, int port, int bit)
{
  const PortState &p = g.ports[port];
  switch (modeOf(p, bit)) {
    case kModeOutput:
      return bitOf(p.odr, bit) && !bitOf(p.otyper, bit) ? 1.0 : 0.0;
    case kModeAlternate:
      return p.func[bit] == kFuncPwm ? timerChannelDuty(p.timerSlot[bit], p.channel[bit]) : 0.0;
    case kModeAnalog:
      return p.func[bit] == kFuncDac ? g.dac[bit] / 4095.0 : 0.0;
    default:
      return 0.0;
  }
}

void integrate(Gpio &g, int port, vtime t)
{
  PortState &p = g.ports[port];
  if (t <= p.lastIntegrate) {
    return;
  }
  const double dt = static_cast<double>(t - p.lastIntegrate);
  for (int i = 0; i < kPins; i++) {
    if (p.frac[i] != 0) {
      p.acc[i] += p.frac[i] * dt;
    }
  }
  if (port == kPortC) {
    const double digit[2] = { p.frac[kDigitRightPin], p.frac[kDigitLeftPin] };
    for (int d = 0; d < 2; d++) {
      if (digit[d] == 0) continue;
      for (int s = 0; s < 8; s++) {
        g.segAcc[d][s] += p.frac[s] * digit[d] * dt;
      }
    }
  }
  p.lastIntegrate = t;
}

void emitTrace(int port, int bit, double value, vtime t)
{
  char line[96];
  snprintf(line, sizeof line, "{\"t\":\"tr\",\"pin\":\"%c%d\",\"v\":%.4g,\"us\":%.3f}", "ABCDEH"[port], bit, value,
           static_cast<double>(t) / 1e3);
  protoEmit(line);
}

void checkConflicts(const Gpio &g, int port)
{
  const PortState &p = g.ports[port];
  for (int i = 0; i < kPins; i++) {
    if (modeOf(p, i) != kModeOutput || bitOf(p.otyper, i) || !bitOf(p.extDriven, i)) {
      continue;
    }
    if (bitOf(p.odr, i) != bitOf(p.extLevel, i)) {
      const std::string name = pinName(Pin{ static_cast<int8_t>(port), static_cast<int8_t>(i) });
      warnOnce("conflict", name,
               name + " ist als Ausgang geschaltet und gibt " + (bitOf(p.odr, i) ? "HIGH" : "LOW") +
               " aus, gleichzeitig legt ein Schalter/Taster " + (bitOf(p.extLevel, i) ? "3,3 V" : "0 V") +
               " an. Der Ausgang gewinnt – als Eingang ist dieser Pin so nicht lesbar "
               "(z. B. PortIn-Maske prüfen: Pins außerhalb der Maske werden Ausgänge).");
    }
  }
}

// Recomputes what the MCU drives after any change to registers, timers or the outside world.
void refresh(Gpio &g, int port)
{
  PortState &p = g.ports[port];
  const vtime t = now();
  for (int i = 0; i < kPins; i++) {
    const double frac = driveFraction(g, port, i);
    if (frac != p.frac[i]) {
      p.frac[i] = frac;
      if (bitOf(g.traceMask[port], i)) {
        emitTrace(port, i, frac, t);
      }
    }
  }
  if (port == kPortC) {
    unsigned coils = 0;
    for (int i = 0; i < 4; i++) {
      coils |= p.frac[i] >= 0.5 ? 1u << i : 0u;
    }
    stepperUpdate(coils, t);
  }
  checkConflicts(g, port);
  extiPoll();
}

template <class Mutation>
void mutate(int port, Mutation &&change)
{
  if (port < 0 || port >= kPortCount) {
    return;
  }
  Gpio &g = gpio();
  integrate(g, port, now());
  change(g.ports[port]);
  refresh(g, port);
}

void setField2(uint32_t &reg, int bit, int value)
{
  reg = (reg & ~(3u << (2 * bit))) | (static_cast<uint32_t>(value) << (2 * bit));
}

void warnFloating(Pin pin)
{
  const std::string name = pinName(pin);
  warnOnce("floating", name,
           name + " ist ein Eingang ohne Pull-Widerstand, an dem gerade nichts anliegt (offener Eingang). "
                  "Der gelesene Wert ist zufällig. Abhilfe: pinMode(" + name + ", INPUT_PULLDOWN) bzw. "
                  "bei PortIn .mode(PullDown).");
}

uint32_t readIdr(Gpio &g, int port)
{
  const PortState &p = g.ports[port];
  const vtime t = now();
  uint32_t value = 0;
  for (int i = 0; i < kPins; i++) {
    if (levelOf(g, port, i, t)) {
      value |= 1u << i;
    }
    if (bitOf(p.extKnown, i) && isFloating(g, port, i)) {
      warnFloating(Pin{ static_cast<int8_t>(port), static_cast<int8_t>(i) });
    }
  }
  return value;
}

void warnClockOff(int port)
{
  const std::string name = std::string("GPIO") + "ABCDEH"[port];
  warnOnce("clock", name,
           name + ": Der Takt dieses Ports ist nicht eingeschaltet – Registerzugriffe werden ignoriert und "
                  "Lesen liefert 0. Abhilfe: pinMode() für einen Pin des Ports aufrufen oder "
                  "RCC->AHBENR |= (1 << " + std::to_string(port == kPortH ? 5 : port) + ");");
}

void writeRcc(Gpio &g, int reg, uint32_t value)
{
  g.rcc[reg] = value;
  if (reg != kRccAHBENR) {
    return;
  }
  static const int bitForPort[kPortCount] = { 0, 1, 2, 3, 4, 5 };
  for (int port = 0; port < kPortCount; port++) {
    g.ports[port].clock = ((value >> bitForPort[port]) & 1u) != 0;
  }
}

void writeGpioRegister(PortState &p, int reg, uint32_t value)
{
  switch (reg) {
    case kMODER: p.moder = value; break;
    case kOTYPER: p.otyper = static_cast<uint16_t>(value); break;
    case kOSPEEDR: p.ospeedr = value; break;
    case kPUPDR: p.pupdr = value; break;
    case kODR: p.odr = static_cast<uint16_t>(value); break;
    case kBSRR: // set wins over reset, like on the chip
      p.odr = static_cast<uint16_t>((p.odr & ~(value >> 16)) | (value & 0xFFFFu));
      break;
    case kBRR: p.odr = static_cast<uint16_t>(p.odr & ~value); break;
    case kAFRL: p.afr[0] = value; break;
    case kAFRH: p.afr[1] = value; break;
    default: break; // IDR and LCKR: writes have no effect in the model
  }
}

uint32_t readGpioRegister(Gpio &g, int port, int reg)
{
  const PortState &p = g.ports[port];
  switch (reg) {
    case kMODER: return p.moder;
    case kOTYPER: return p.otyper;
    case kOSPEEDR: return p.ospeedr;
    case kPUPDR: return p.pupdr;
    case kIDR: return readIdr(g, port);
    case kODR: return p.odr;
    case kAFRL: return p.afr[0];
    case kAFRH: return p.afr[1];
    default: return 0; // BSRR and BRR are write-only
  }
}

void appendPortFrame(std::string &json, Gpio &g, int port, vtime frameEnd, double span)
{
  PortState &p = g.ports[port];
  integrate(g, port, frameEnd);
  char modes[kPins + 1];
  uint32_t levels = 0;
  uint32_t floating = 0;
  for (int i = 0; i < kPins; i++) {
    const int pull = pullOf(p, i);
    switch (modeOf(p, i)) {
      case kModeOutput: modes[i] = bitOf(p.otyper, i) ? 'q' : 'o'; break;
      case kModeAlternate: modes[i] = p.func[i] == kFuncPwm ? 'p' : 'f'; break;
      case kModeAnalog: modes[i] = p.func[i] == kFuncDac ? 'x' : 'a'; break;
      default: modes[i] = pull == kPullUp ? 'u' : pull == kPullDown ? 'd' : 'i'; break;
    }
    if (!p.clock && modes[i] == 'i') {
      modes[i] = '-'; // never configured
    }
    // Open inputs are reported separately instead of as a flickering level: the UI shows
    // them as "undefined", and frames stay identical while nothing really changes.
    if (p.clock && isFloating(g, port, i)) {
      floating |= 1u << i;
    } else if (p.clock && levelOf(g, port, i, frameEnd)) {
      levels |= 1u << i;
    }
  }
  modes[kPins] = '\0';
  char head[80];
  snprintf(head, sizeof head, ",\"%c\":{\"m\":\"%s\",\"l\":%u,\"z\":%u,\"b\":[", "ABCDEH"[port], modes, levels,
           floating);
  json += head;
  for (int i = 0; i < kPins; i++) {
    const int value = static_cast<int>(std::lround(255.0 * std::min(1.0, p.acc[i] / span)));
    json += std::to_string(value);
    json += i + 1 < kPins ? "," : "]}";
    p.acc[i] = 0;
  }
}

void appendPwmFrame(std::string &json, const Gpio &g)
{
  json += ",\"pwm\":{";
  bool first = true;
  for (int port = kPortA; port <= kPortC; port++) {
    const PortState &p = g.ports[port];
    for (int i = 0; i < kPins; i++) {
      if (modeOf(p, i) != kModeAlternate || p.func[i] != kFuncPwm) continue;
      char entry[64];
      snprintf(entry, sizeof entry, "%s\"%c%d\":[%.6g,%.6g]", first ? "" : ",", "ABC"[port], i,
               timerFrequency(p.timerSlot[i]), timerChannelDuty(p.timerSlot[i], p.channel[i]));
      json += entry;
      first = false;
    }
  }
  json += "}";
}

} // namespace

// ---- pin naming -----------------------------------------------------------------------------

Pin pinFromArduino(uint32_t arduinoPin)
{
  // digitalPin[] and analogInputPin[] of variant_NUCLEO_L152RE.cpp
  static const uint8_t digital[51] = {
    0x03, 0x02, 0x0A, 0x13, 0x15, 0x14, 0x1A, 0x08, 0x09, 0x27, 0x16, 0x07, 0x06, 0x05, 0x19, 0x18, 0x2A,
    0x2C, 0x0D, 0x0E, 0x0F, 0x17, 0x2D, 0x2E, 0x2F, 0x50, 0x51, 0x22, 0x23, 0x2B, 0x32, 0x29, 0x28, 0x26,
    0x25, 0x0C, 0x0B, 0x1C, 0x1B, 0x12, 0x11, 0x1F, 0x1E, 0x1D, 0x24, 0x00, 0x01, 0x04, 0x10, 0x21, 0x20
  };
  static const uint8_t analog[21] = { 45, 46, 47, 48, 49, 50, 11, 12, 27, 28, 34,
                                      37, 40, 41, 42, 43, 44, 39, 13, 1, 0 };
  uint32_t index = arduinoPin & 0xFFu;
  if (index >= 51) {
    if ((arduinoPin & 0xC0u) != 0xC0u || (arduinoPin & 0x3Fu) >= 21) {
      return Pin{};
    }
    index = analog[arduinoPin & 0x3Fu];
  }
  const uint8_t name = digital[index];
  const int8_t port = static_cast<int8_t>((name >> 4) == 5 ? kPortH : (name >> 4));
  return Pin{ port, static_cast<int8_t>(name & 0x0F) };
}

Pin pinFromToken(const std::string &token)
{
  if (token.size() < 2) {
    return Pin{};
  }
  const char letter = token[0];
  const int port = letter == 'A' ? kPortA : letter == 'B' ? kPortB : letter == 'C' ? kPortC
                 : letter == 'D' ? kPortD : letter == 'H' ? kPortH : -1;
  const int bit = atoi(token.c_str() + 1);
  if (port < 0 || bit < 0 || bit >= kPins) {
    return Pin{};
  }
  return Pin{ static_cast<int8_t>(port), static_cast<int8_t>(bit) };
}

std::string pinName(Pin pin)
{
  if (!pin) {
    return "?";
  }
  return std::string("P") + "ABCDEH"[pin.port] + std::to_string(pin.bit);
}

// ---- register access (sketch: GPIOx->..., RCC->...) -------------------------------------------

uint32_t regRead(uint8_t block, uint8_t reg)
{
  Gpio &g = gpio();
  tick(cost::kRegister);
  if (block == kBlockRcc) {
    return g.rcc[reg & 15];
  }
  return block < kPortCount ? gpioRegRead(block, reg) : 0;
}

void regWrite(uint8_t block, uint8_t reg, uint32_t value)
{
  Gpio &g = gpio();
  if (block == kBlockRcc) {
    writeRcc(g, reg & 15, value);
  } else if (block < kPortCount) {
    gpioRegWrite(block, reg, value);
  }
  tick(cost::kRegister);
}

uint32_t gpioRegRead(int port, int reg)
{
  Gpio &g = gpio();
  if (!g.ports[port].clock) {
    warnClockOff(port);
    return 0;
  }
  return readGpioRegister(g, port, reg);
}

void gpioRegWrite(int port, int reg, uint32_t value)
{
  if (!gpio().ports[port].clock) {
    warnClockOff(port);
    return;
  }
  mutate(port, [reg, value](PortState &p) { writeGpioRegister(p, reg, value); });
}

// ---- access for the Arduino layer -------------------------------------------------------------

void gpioEnableClock(int port)
{
  Gpio &g = gpio();
  writeRcc(g, kRccAHBENR, g.rcc[kRccAHBENR] | (1u << port));
}

bool gpioClockEnabled(int port)
{
  return gpio().ports[port].clock;
}

void gpioConfigure(Pin pin, int mode, int pull, bool openDrain)
{
  mutate(pin.port, [=](PortState &p) {
    setField2(p.moder, pin.bit, mode);
    setField2(p.pupdr, pin.bit, pull);
    p.otyper = static_cast<uint16_t>((p.otyper & ~(1u << pin.bit)) | (openDrain ? 1u << pin.bit : 0u));
  });
}

void gpioSetModeKeepPull(Pin pin, int mode)
{
  mutate(pin.port, [=](PortState &p) { setField2(p.moder, pin.bit, mode); });
}

int gpioMode(Pin pin)
{
  return modeOf(gpio().ports[pin.port], pin.bit);
}

bool gpioIsFloatingInput(Pin pin)
{
  return isFloating(gpio(), pin.port, pin.bit);
}

void gpioWrite(Pin pin, bool high)
{
  mutate(pin.port, [=](PortState &p) {
    p.odr = static_cast<uint16_t>(high ? p.odr | (1u << pin.bit) : p.odr & ~(1u << pin.bit));
  });
}

bool gpioOutputLatch(Pin pin)
{
  return bitOf(gpio().ports[pin.port].odr, pin.bit);
}

bool gpioRead(Pin pin)
{
  Gpio &g = gpio();
  if (isFloating(g, pin.port, pin.bit)) {
    warnFloating(pin);
  }
  return levelOf(g, pin.port, pin.bit, now());
}

bool gpioLevel(Pin pin)
{
  return levelOf(gpio(), pin.port, pin.bit, now());
}

void gpioSetFunction(Pin pin, PinFunction func, int timerSlot, int channel)
{
  mutate(pin.port, [=](PortState &p) {
    p.func[pin.bit] = func;
    p.timerSlot[pin.bit] = static_cast<int8_t>(timerSlot);
    p.channel[pin.bit] = static_cast<int8_t>(channel);
  });
}

PinFunction gpioFunction(Pin pin)
{
  return gpio().ports[pin.port].func[pin.bit];
}

void gpioSetDac(Pin pin, uint32_t value12)
{
  Gpio &g = gpio();
  integrate(g, pin.port, now());
  g.dac[pin.bit] = static_cast<uint16_t>(std::min<uint32_t>(value12, 4095));
  refresh(g, pin.port);
}

void gpioBeforeTimerChange()
{
  Gpio &g = gpio();
  for (int port = kPortA; port <= kPortC; port++) {
    integrate(g, port, now());
  }
}

void gpioAfterTimerChange()
{
  Gpio &g = gpio();
  for (int port = kPortA; port <= kPortC; port++) {
    refresh(g, port);
  }
}

// ---- outside world ----------------------------------------------------------------------------

void gpioExternalDrive(Pin pin, int state)
{
  mutate(pin.port, [=](PortState &p) {
    const uint16_t mask = static_cast<uint16_t>(1u << pin.bit);
    p.extKnown |= mask;
    p.extDriven = static_cast<uint16_t>(state < 0 ? p.extDriven & ~mask : p.extDriven | mask);
    p.extLevel = static_cast<uint16_t>(state > 0 ? p.extLevel | mask : p.extLevel & ~mask);
  });
}

void gpioExternalMilliVolt(Pin pin, int mV)
{
  gpio().ports[pin.port].extMilliVolt[pin.bit] = mV;
}

int gpioMilliVolt(Pin pin)
{
  Gpio &g = gpio();
  const PortState &p = g.ports[pin.port];
  if (p.extMilliVolt[pin.bit] >= 0) {
    return p.extMilliVolt[pin.bit];
  }
  const External ext = externalOf(g, pin.port, pin.bit);
  if (ext.driven) {
    return ext.level ? 3300 : 0;
  }
  const int pull = pullOf(p, pin.bit);
  if (pull == kPullUp) return 3300;
  if (pull == kPullDown) return 0;
  const std::string name = pinName(pin);
  warnOnce("adc-open", name,
           name + ": analogRead an einem Pin, an dem keine Spannungsquelle hängt – der Messwert ist zufällig. "
                  "Das Poti liegt an PA0.");
  return 150 + static_cast<int>(floatingNoise(pin.port, pin.bit, now()) % 1400);
}

void gpioSetGenerator(Pin pin, bool level)
{
  Gpio &g = gpio();
  const Pin previous = g.generatorPin;
  if (previous && !(previous == pin)) {
    integrate(g, previous.port, now());
  }
  if (pin) {
    integrate(g, pin.port, now());
  }
  g.generatorPin = pin;
  g.generatorLevel = level;
  if (previous && !(previous == pin)) {
    refresh(g, previous.port);
  }
  if (pin) {
    refresh(g, pin.port);
  }
}

// ---- frame for the UI -------------------------------------------------------------------------

void gpioAppendFrame(std::string &json, vtime frameEnd)
{
  Gpio &g = gpio();
  const double span = std::max(1.0, static_cast<double>(frameEnd - g.frameStart));
  for (int port = kPortA; port <= kPortC; port++) {
    appendPortFrame(json, g, port, frameEnd, span);
  }
  json += ",\"seg\":[";
  for (int d = 0; d < 2; d++) {
    json += d == 0 ? "[" : ",[";
    for (int s = 0; s < 8; s++) {
      json += std::to_string(static_cast<int>(std::lround(255.0 * std::min(1.0, g.segAcc[d][s] / span))));
      json += s < 7 ? "," : "]";
      g.segAcc[d][s] = 0;
    }
  }
  json += "]";
  appendPwmFrame(json, g);
  g.frameStart = frameEnd;
}

} // namespace sim
