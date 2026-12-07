// Stepper motor 28BYJ-48 on a ULN2003 driver board, IN1..IN4 = PC0..PC3.
//
// The decoder follows the coil pattern on every change (half-step and full-step sequences).
// The rotor follows the magnetic field with a limited speed; if the sketch steps faster than
// the motor can turn, it loses lock and only hums - like the real one without a pause
// between the steps.
#include "core.h"

#include <cmath>
#include <cstdio>

namespace sim {
namespace {

// Half-step sequence, bit 0 = IN1 (PC0) ... bit 3 = IN4 (PC3).
const unsigned kHalfSteps[8] = { 0b1000, 0b1100, 0b0100, 0b0110, 0b0010, 0b0011, 0b0001, 0b1001 };
constexpr double kMaxHalfStepsPerSecond = 1100.0; // about 16 rpm, the limit of a 28BYJ-48 at 5 V
constexpr double kLockRange = 4.0;                // half an electrical cycle
constexpr vtime kRelockInterval = 1200 * kUs;
constexpr vtime kStallDisplayTime = 300 * kMs;

struct Stepper {
  bool seen = false;
  int index = -1;
  unsigned coils = 0;
  double field = 0; // where the coils want the rotor to be (half steps)
  double rotor = 0;
  vtime lastMove = 0;
  vtime lastStep = 0;
  bool stalled = false;
  vtime stalledAt = 0;
  bool everStalled = false;
};

Stepper &stepper()
{
  static Stepper instance;
  return instance;
}

int sequenceIndex(unsigned coils)
{
  for (int i = 0; i < 8; i++) {
    if (kHalfSteps[i] == coils) return i;
  }
  return -1;
}

void moveRotor(Stepper &s, vtime t)
{
  const double seconds = static_cast<double>(t - s.lastMove) / 1e9;
  s.lastMove = t;
  if (s.stalled) {
    return;
  }
  const double reach = kMaxHalfStepsPerSecond * seconds;
  const double distance = s.field - s.rotor;
  s.rotor += std::max(-reach, std::min(reach, distance));
}

void loseLock(Stepper &s, vtime t)
{
  s.stalled = true;
  s.stalledAt = t;
  s.everStalled = true;
  s.field = s.rotor;
  warnOnce("stepper-stall", "Schrittmotor",
           "Schrittmotor: Die Schritte kommen schneller, als der Motor drehen kann – er verliert Schritte und "
           "brummt nur. Zwischen zwei Schritten braucht der 28BYJ-48 etwa 1 ms Pause (delay(1)).");
}

} // namespace

void stepperUpdate(unsigned coils, vtime t)
{
  Stepper &s = stepper();
  if (coils == s.coils) {
    return;
  }
  moveRotor(s, t);
  s.coils = coils;
  const int index = sequenceIndex(coils);
  if (index < 0) {
    return; // coils off or an invalid pattern: the rotor stays where it is
  }
  if (s.index < 0) {
    s.index = index;
    s.seen = true;
    s.lastStep = t;
    return;
  }
  int delta = (index - s.index + 8) % 8;
  if (delta > 4) {
    delta -= 8;
  }
  s.index = index;
  const vtime interval = t - s.lastStep;
  s.lastStep = t;
  if (delta == 4 || delta == 0) {
    return; // opposite pattern: no defined direction
  }
  if (s.stalled) {
    if (interval < kRelockInterval) {
      return;
    }
    s.stalled = false;
  }
  s.field += delta;
  if (std::fabs(s.field - s.rotor) > kLockRange) {
    loseLock(s, t);
  }
}

void stepperAppendFrame(std::string &json, vtime t)
{
  Stepper &s = stepper();
  if (!s.seen) {
    return;
  }
  moveRotor(s, t);
  const bool showStall = s.stalled || (s.everStalled && t - s.stalledAt < kStallDisplayTime);
  char text[80];
  snprintf(text, sizeof text, ",\"st\":{\"pos\":%.2f,\"stall\":%d}", s.rotor, showStall ? 1 : 0);
  json += text;
}

} // namespace sim
