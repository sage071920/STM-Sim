// Serial (USART2 on PA2/PA3 -> ST-Link -> serial monitor).
//
// Sending is modelled with the 64 byte transmit buffer of the real core: bytes leave at the
// baud rate, and print() blocks once the buffer is full. That is why chatty Serial output
// slows a sketch down (e.g. a multiplexed display starts to flicker), just like on the board.
#include "core.h"

#include <deque>

#include <Arduino.h>

namespace {

constexpr int kBitsPerByte = 10; // start + 8 data + stop

struct SerialState {
  bool begun = false;
  unsigned long baud = 9600;
  double txLevel = 0; // bytes waiting in the transmit buffer
  sim::vtime txUpdated = 0;
  std::deque<uint8_t> rx;   // receive buffer of the UART driver
  std::deque<uint8_t> wire; // bytes from the monitor that are still on their way
  bool receiving = false;
};

SerialState &state()
{
  static SerialState instance;
  return instance;
}

const sim::Pin kTxPin{ sim::kPortA, 2 };
const sim::Pin kRxPin{ sim::kPortA, 3 };

double bytesPerNs(const SerialState &s)
{
  return static_cast<double>(s.baud) / kBitsPerByte / 1e9;
}

void drain(SerialState &s)
{
  const sim::vtime t = sim::now();
  s.txLevel = std::max(0.0, s.txLevel - static_cast<double>(t - s.txUpdated) * bytesPerNs(s));
  s.txUpdated = t;
}

void waitForSpace(SerialState &s, double allowedLevel)
{
  drain(s);
  while (s.txLevel > allowedLevel) {
    const double ns = (s.txLevel - allowedLevel) / bytesPerNs(s);
    sim::advance(static_cast<sim::vtime>(ns) + 1);
    drain(s);
  }
}

bool txPinIsUart()
{
  return sim::gpioMode(kTxPin) == sim::kModeAlternate && sim::gpioFunction(kTxPin) == sim::kFuncUart;
}

} // namespace

HardwareSerial &sim_serial()
{
  static HardwareSerial instance(true);
  return instance;
}

namespace {

// Bytes typed into the serial monitor travel over the wire at the baud rate: one byte
// every 10 bit times. They only get lost if the sketch does not read fast enough and the
// 64 byte receive buffer overflows - like on the real UART.
void receiveNext(sim::vtime at)
{
  SerialState &s = state();
  if (s.wire.empty()) {
    s.receiving = false;
    return;
  }
  if (s.begun && s.rx.size() < SERIAL_RX_BUFFER_SIZE) {
    s.rx.push_back(s.wire.front());
  }
  s.wire.pop_front();
  const sim::vtime byteTime = static_cast<sim::vtime>(1.0 / bytesPerNs(s));
  sim::scheduleAt(at + byteTime, receiveNext);
}

} // namespace

namespace sim {

void serialPushRx(const uint8_t *data, size_t count)
{
  SerialState &s = state();
  if (!s.begun) {
    return; // receiver is off
  }
  s.wire.insert(s.wire.end(), data, data + count);
  if (!s.receiving) {
    s.receiving = true;
    scheduleAt(now() + static_cast<vtime>(1.0 / bytesPerNs(s)), receiveNext);
  }
}

} // namespace sim

void HardwareSerial::begin(unsigned long baud, uint8_t /*config*/)
{
  sim::tick(sim::cost::kPinMode);
  if (!_connected) {
    sim::warnOnce("serial-other", "Serial",
                  "Nur 'Serial' (USART2 an PA2/PA3) ist über USB mit dem PC verbunden. Andere serielle "
                  "Schnittstellen haben im Simulator keine Gegenstelle.");
    return;
  }
  SerialState &s = state();
  s.begun = true;
  s.baud = baud == 0 ? 9600 : baud;
  s.txLevel = 0;
  s.txUpdated = sim::now();
  sim::gpioEnableClock(sim::kPortA);
  for (const sim::Pin pin : { kTxPin, kRxPin }) {
    sim::gpioSetFunction(pin, sim::kFuncUart);
    sim::gpioConfigure(pin, sim::kModeAlternate, sim::kPullUp, false);
  }
  sim::protoEmit("{\"t\":\"baud\",\"v\":" + std::to_string(s.baud) + "}");
}

void HardwareSerial::end()
{
  if (_connected) {
    flush();
    state().begun = false;
  }
}

int HardwareSerial::available()
{
  sim::tick(sim::cost::kTimeCall);
  return _connected ? static_cast<int>(state().rx.size()) : 0;
}

int HardwareSerial::peek()
{
  sim::tick(sim::cost::kTimeCall);
  SerialState &s = state();
  return _connected && !s.rx.empty() ? s.rx.front() : -1;
}

int HardwareSerial::read()
{
  sim::tick(sim::cost::kTimeCall);
  SerialState &s = state();
  if (!_connected || s.rx.empty()) {
    return -1;
  }
  const int c = s.rx.front();
  s.rx.pop_front();
  return c;
}

int HardwareSerial::availableForWrite()
{
  SerialState &s = state();
  drain(s);
  return SERIAL_TX_BUFFER_SIZE - static_cast<int>(s.txLevel);
}

void HardwareSerial::flush()
{
  if (_connected && state().begun) {
    waitForSpace(state(), 0);
  }
}

size_t HardwareSerial::write(uint8_t c)
{
  SerialState &s = state();
  sim::tick(sim::cost::kTimeCall);
  if (!_connected) {
    return 1;
  }
  if (!s.begun) {
    sim::warnOnce("serial-begin", "Serial",
                  "Serial.print() ohne Serial.begin(9600): Es wird nichts gesendet. Serial.begin() gehört an "
                  "den Anfang von setup().");
    return 1;
  }
  if (!txPinIsUart()) {
    sim::warnOnce("serial-pin", "Serial",
                  "PA2 ist nicht mehr als Sendepin der seriellen Schnittstelle geschaltet (wurde z. B. durch "
                  "PortOut/PortIn auf PortA oder ein direktes Schreiben in GPIOA->MODER umgestellt) – die "
                  "Ausgabe kommt nicht mehr am PC an.");
    return 1;
  }
  waitForSpace(s, SERIAL_TX_BUFFER_SIZE - 1);
  s.txLevel += 1;
  sim::protoSerialByte(c);
  return 1;
}
