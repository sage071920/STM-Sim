// Frequency generator of the Base-Shield (poti R49, 200..1000 Hz): a square wave that a
// jumper connects to PA1 or PA7.
#include "core.h"

#include <cmath>

namespace sim {
namespace {

constexpr double kMinHz = 1.0;
constexpr double kMaxHz = 20000.0;

struct Generator {
  Pin pin;
  vtime halfPeriod = 0;
  bool level = false;
  EventId event = 0;
};

Generator &generator()
{
  static Generator instance;
  return instance;
}

void toggle(vtime at)
{
  Generator &g = generator();
  g.level = !g.level;
  gpioSetGenerator(g.pin, g.level);
  g.event = scheduleAt(at + g.halfPeriod, toggle);
}

} // namespace

void generatorConfigure(Pin pin, double hz)
{
  Generator &g = generator();
  cancelEvent(g.event);
  g.event = 0;
  g.level = false;
  g.pin = pin && hz > 0 ? pin : Pin{};
  gpioSetGenerator(g.pin, false);
  if (!g.pin) {
    return;
  }
  const double clamped = std::min(kMaxHz, std::max(kMinHz, hz));
  g.halfPeriod = static_cast<vtime>(std::llround(0.5e9 / clamped));
  g.event = scheduleAt(now() + g.halfPeriod, toggle);
}

} // namespace sim
