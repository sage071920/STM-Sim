// Timer model (TIM2..TIM11) behind analogWrite() and HardwareTimer.
//
// PWM belongs to a timer channel, not to a pin: PC6 and PC7 are both channels of TIM3 and
// therefore share one frequency. As in the real core, every analogWrite() re-programs the
// frequency of the whole timer while the compare values of the other channels stay as
// they are.
#include "core.h"

#include <cmath>

#include <Arduino.h>

namespace sim {
namespace {

constexpr uint32_t kTimerClockHz = 32000000;
constexpr uint32_t kMaxReload = 0xFFFF;
constexpr vtime kMinInterruptPeriod = 20 * kUs;
constexpr int kChannels = 4;

struct Channel {
  TimerModes_t mode = TIMER_NOT_USED;
  uint32_t ccr = 0;
  std::function<void()> callback;
};

struct Timer {
  uint32_t prescaler = 1; // factor, i.e. PSC register + 1
  uint32_t arr = kMaxReload;
  bool running = false;
  vtime startedAt = 0;
  uint32_t pausedCount = 0;
  Channel ch[kChannels];
  std::function<void()> updateCallback;
  EventId updateEvent = 0;
  EventId compareEvent[kChannels] = {};
};

struct Timers {
  Timer slots[kTimerSlots];
};

Timers *g_timers = nullptr;

Timers &timers()
{
  if (!g_timers) {
    g_timers = new Timers();
  }
  return *g_timers;
}

int slotForInstance(const TIM_TypeDef *instance)
{
  static const int numbers[kTimerSlots] = { 2, 3, 4, 5, 6, 7, 9, 10, 11 };
  if (!instance) {
    return -1;
  }
  for (int i = 0; i < kTimerSlots; i++) {
    if (numbers[i] == instance->index) return i;
  }
  return -1;
}

double frequencyOf(const Timer &t)
{
  return static_cast<double>(kTimerClockHz) / t.prescaler / (static_cast<double>(t.arr) + 1.0);
}

vtime periodOf(const Timer &t)
{
  return std::max<vtime>(1, static_cast<vtime>(std::llround(1e9 / frequencyOf(t))));
}

/** Duration of one counter tick in nanoseconds (31.25 ns at prescaler 1). */
double tickNs(const Timer &t)
{
  return 1e9 * t.prescaler / kTimerClockHz;
}

double dutyOf(const Timer &t, int channel)
{
  const Channel &c = t.ch[channel];
  const double ratio = std::min(1.0, c.ccr / (static_cast<double>(t.arr) + 1.0));
  switch (c.mode) {
    case TIMER_OUTPUT_COMPARE_PWM1: return ratio;
    case TIMER_OUTPUT_COMPARE_PWM2: return 1.0 - ratio;
    case TIMER_OUTPUT_COMPARE_FORCED_ACTIVE: return 1.0;
    default: return 0.0;
  }
}

bool wantsInterrupts(const Timer &t)
{
  if (t.updateCallback) return true;
  for (const Channel &c : t.ch) {
    if (c.callback) return true;
  }
  return false;
}

void cancelEvents(Timer &t)
{
  cancelEvent(t.updateEvent);
  t.updateEvent = 0;
  for (EventId &id : t.compareEvent) {
    cancelEvent(id);
    id = 0;
  }
}

void scheduleCycle(int slot, vtime cycleStart);

void onOverflow(int slot, vtime at)
{
  Timer &t = timers().slots[slot];
  t.updateEvent = 0;
  if (!t.running) {
    return;
  }
  if (t.updateCallback) {
    raiseIrq(kIrqTimerBase + slot * 5);
  }
  scheduleCycle(slot, at);
}

/** Period used for interrupts: very fast timers are throttled so the host is not flooded. */
vtime interruptPeriod(const Timer &t)
{
  const vtime period = periodOf(t);
  if (period >= kMinInterruptPeriod) {
    return period;
  }
  warnOnce("timer-fast", "TIM", "Timer-Interrupt schneller als 50 kHz – der Simulator begrenzt die Rate. "
           "Auf dem Board bliebe bei so kurzen Perioden kaum Rechenzeit für loop().");
  return kMinInterruptPeriod;
}

void scheduleCycle(int slot, vtime cycleStart)
{
  Timer &t = timers().slots[slot];
  const vtime period = interruptPeriod(t);
  const vtime current = now();
  for (int c = 0; c < kChannels; c++) {
    if (!t.ch[c].callback) continue;
    const vtime offset = static_cast<vtime>(period * std::min(1.0, t.ch[c].ccr / (t.arr + 1.0)));
    if (cycleStart + offset < current) continue; // already passed in the running cycle
    t.compareEvent[c] = scheduleAt(cycleStart + offset, [slot, c](vtime) {
      timers().slots[slot].compareEvent[c] = 0;
      raiseIrq(kIrqTimerBase + slot * 5 + 1 + c);
    });
  }
  t.updateEvent = scheduleAt(cycleStart + period, [slot](vtime at) { onOverflow(slot, at); });
}

// Re-plans the interrupts after a configuration change. The counter keeps running: the
// current cycle is continued, so changing a compare value does not delay the next overflow.
void reschedule(int slot)
{
  Timer &t = timers().slots[slot];
  cancelEvents(t);
  if (!t.running || !wantsInterrupts(t)) {
    return;
  }
  const vtime current = now();
  const vtime elapsed = current > t.startedAt ? current - t.startedAt : 0;
  scheduleCycle(slot, current - elapsed % interruptPeriod(t));
}

/** Virtual time at which a counter that now shows `count` was at zero. */
vtime startTimeForCount(const Timer &t, uint32_t count)
{
  const vtime offset = static_cast<vtime>(std::llround(count * tickNs(t)));
  const vtime current = now();
  return current > offset ? current - offset : 0;
}

void installHandlers(int slot)
{
  setIrqHandler(kIrqTimerBase + slot * 5, [slot] {
    const std::function<void()> cb = timers().slots[slot].updateCallback;
    if (cb) cb();
  });
  for (int c = 0; c < kChannels; c++) {
    setIrqHandler(kIrqTimerBase + slot * 5 + 1 + c, [slot, c] {
      const std::function<void()> cb = timers().slots[slot].ch[c].callback;
      if (cb) cb();
    });
  }
}

void resetTimer(int slot)
{
  Timer &t = timers().slots[slot];
  gpioBeforeTimerChange();
  cancelEvents(t);
  t = Timer();
  gpioAfterTimerChange();
}

// HardwareTimer::setOverflow with integer maths exactly like the real implementation.
void setOverflow(Timer &t, uint32_t overflow, TimerFormat_t format)
{
  uint32_t periodTicks = overflow;
  if (format == MICROSEC_FORMAT || format == HERTZ_FORMAT) {
    if (format == HERTZ_FORMAT && overflow == 0) {
      warnOnce("timer-zero", "TIM", "Timer-/PWM-Frequenz 0 Hz ist nicht möglich – die Einstellung wird ignoriert.");
      return;
    }
    const uint32_t cycles = format == HERTZ_FORMAT ? kTimerClockHz / overflow : overflow * (kTimerClockHz / 1000000);
    t.prescaler = cycles / 0x10000 + 1;
    periodTicks = cycles / t.prescaler;
  }
  t.arr = periodTicks > 0 ? periodTicks - 1 : 0;
}

void setCompare(Timer &t, int channel, uint32_t compare, TimerCompareFormat_t format)
{
  uint32_t ccr = compare;
  if (format == MICROSEC_COMPARE_FORMAT) {
    ccr = (compare * (kTimerClockHz / 1000000)) / t.prescaler;
  } else if (format == HERTZ_COMPARE_FORMAT) {
    ccr = compare == 0 ? 0 : kTimerClockHz / (compare * t.prescaler);
  } else if (format == PERCENT_COMPARE_FORMAT) {
    ccr = ((t.arr + 1) * compare) / 100;
  } else if (format >= RESOLUTION_1B_COMPARE_FORMAT && format <= RESOLUTION_16B_COMPARE_FORMAT) {
    ccr = ((t.arr + 1) * compare) / ((1u << format) - 1);
  }
  if (t.arr == kMaxReload && ccr == kMaxReload + 1) {
    ccr = kMaxReload;
  }
  t.ch[channel].ccr = ccr;
}

struct TimerPin {
  int8_t port;
  int8_t bit;
  int8_t timerNumber;
  int8_t channel; // 1-based
};

// PinMap_TIM of the L152RE variant (first, non-alternate entry per pin).
const TimerPin kTimerPins[] = {
  { kPortA, 0, 2, 1 },  { kPortA, 1, 2, 2 },  { kPortA, 2, 2, 3 },   { kPortA, 3, 2, 4 },   { kPortA, 5, 2, 1 },
  { kPortA, 6, 3, 1 },  { kPortA, 7, 3, 2 },  { kPortA, 15, 2, 1 },  { kPortB, 0, 3, 3 },   { kPortB, 1, 3, 4 },
  { kPortB, 3, 2, 2 },  { kPortB, 4, 3, 1 },  { kPortB, 5, 3, 2 },   { kPortB, 6, 4, 1 },   { kPortB, 7, 4, 2 },
  { kPortB, 8, 4, 3 },  { kPortB, 9, 4, 4 },  { kPortB, 10, 2, 3 },  { kPortB, 11, 2, 4 },  { kPortB, 12, 10, 1 },
  { kPortB, 13, 9, 1 }, { kPortB, 14, 9, 2 }, { kPortB, 15, 11, 1 }, { kPortC, 6, 3, 1 },   { kPortC, 7, 3, 2 },
  { kPortC, 8, 3, 3 },  { kPortC, 9, 3, 4 },
};

int slotForNumber(int number)
{
  const TIM_TypeDef instance{ static_cast<uint8_t>(number) };
  return slotForInstance(&instance);
}

bool validChannel(uint32_t channel)
{
  return channel >= 1 && channel <= kChannels;
}

/** PinName (port in the high nibble) to a pin of the model; invalid for NC and unknown ports. */
Pin pinFromPinName(PinName name)
{
  const uint32_t value = static_cast<uint32_t>(name);
  const uint32_t port = value >> 4;
  if (name == NC || port >= static_cast<uint32_t>(kPortCount)) {
    return Pin{};
  }
  return Pin{ static_cast<int8_t>(port), static_cast<int8_t>(value & 0x0F) };
}

} // namespace

bool timerForPin(Pin pin, int &slot, int &channel)
{
  for (const TimerPin &entry : kTimerPins) {
    if (entry.port == pin.port && entry.bit == pin.bit) {
      slot = slotForNumber(entry.timerNumber);
      channel = entry.channel - 1;
      return true;
    }
  }
  return false;
}

// pwm_start() of the real core.
void pwmStart(Pin pin, uint32_t hz, uint32_t value, int resolutionBits)
{
  int slot = 0;
  int channel = 0;
  if (!timerForPin(pin, slot, channel)) {
    return;
  }
  Timer &t = timers().slots[slot];
  gpioBeforeTimerChange();
  const bool wasPwm = t.ch[channel].mode == TIMER_OUTPUT_COMPARE_PWM1;
  if (!wasPwm) {
    t.ch[channel].mode = TIMER_OUTPUT_COMPARE_PWM1;
  }
  setOverflow(t, hz, HERTZ_FORMAT);
  setCompare(t, channel, value, static_cast<TimerCompareFormat_t>(resolutionBits));
  if (!wasPwm && !t.running) {
    t.running = true;
    t.startedAt = now();
  }
  gpioAfterTimerChange();
  if (!wasPwm) {
    // Only the first analogWrite() on a channel switches the pin to the timer output
    // (the real pwm_start() skips setMode() when the channel already is in PWM mode).
    gpioEnableClock(pin.port);
    gpioSetFunction(pin, kFuncPwm, slot, channel);
    gpioConfigure(pin, kModeAlternate, kPullUp, false);
  }
  reschedule(slot);
}

// pwm_stop() of the real core deletes the HardwareTimer: the whole timer stops, including
// the other channels.
void pwmStop(Pin pin)
{
  int slot = 0;
  int channel = 0;
  if (timerForPin(pin, slot, channel)) {
    resetTimer(slot);
  }
  gpioSetFunction(pin, kFuncNone);
}

double timerChannelDuty(int slot, int channel)
{
  if (slot < 0 || slot >= kTimerSlots || channel < 0 || channel >= kChannels) {
    return 0;
  }
  const Timer &t = timers().slots[slot];
  return t.running ? dutyOf(t, channel) : 0.0;
}

double timerFrequency(int slot)
{
  if (slot < 0 || slot >= kTimerSlots) {
    return 0;
  }
  return frequencyOf(timers().slots[slot]);
}

bool timerChannelLevel(int slot, int channel, vtime t)
{
  const double duty = timerChannelDuty(slot, channel);
  if (duty <= 0) return false;
  if (duty >= 1) return true;
  const Timer &timer = timers().slots[slot];
  const vtime period = std::max<vtime>(1, periodOf(timer));
  const vtime phase = (t - timer.startedAt) % period;
  return static_cast<double>(phase) < duty * static_cast<double>(period);
}

} // namespace sim

// ---- HardwareTimer ------------------------------------------------------------------------------

using sim::kChannels;
using sim::kTimerSlots;
using sim::timers;

#define SIM_TIMER_OR_RETURN(...)                         \
  if (_index < 0 || _index >= kTimerSlots) {             \
    return __VA_ARGS__;                                  \
  }                                                      \
  sim::Timer &t = timers().slots[_index]

HardwareTimer::HardwareTimer() {}

HardwareTimer::HardwareTimer(TIM_TypeDef *instance)
{
  setup(instance);
}

void HardwareTimer::setup(TIM_TypeDef *instance)
{
  _index = sim::slotForInstance(instance);
  if (_index < 0) {
    return;
  }
  sim::resetTimer(_index);
  sim::installHandlers(_index);
}

void HardwareTimer::pause(void)
{
  SIM_TIMER_OR_RETURN();
  if (!t.running) return;
  sim::gpioBeforeTimerChange();
  t.pausedCount = getCount();
  t.running = false;
  sim::gpioAfterTimerChange();
  sim::reschedule(_index);
}

void HardwareTimer::pauseChannel(uint32_t channel)
{
  SIM_TIMER_OR_RETURN();
  if (!sim::validChannel(channel)) return;
  sim::gpioBeforeTimerChange();
  t.ch[channel - 1].mode = TIMER_OUTPUT_DISABLED;
  sim::gpioAfterTimerChange();
}

void HardwareTimer::resume(void)
{
  SIM_TIMER_OR_RETURN();
  sim::installHandlers(_index);
  sim::gpioBeforeTimerChange();
  if (!t.running) {
    t.running = true;
    t.startedAt = sim::startTimeForCount(t, t.pausedCount); // continue where pause() stopped
  }
  sim::gpioAfterTimerChange();
  sim::reschedule(_index);
}

void HardwareTimer::resumeChannel(uint32_t /*channel*/)
{
  resume();
}

void HardwareTimer::setPrescaleFactor(uint32_t prescaler)
{
  SIM_TIMER_OR_RETURN();
  sim::gpioBeforeTimerChange();
  t.prescaler = prescaler == 0 ? 1 : prescaler;
  sim::gpioAfterTimerChange();
  sim::reschedule(_index);
}

uint32_t HardwareTimer::getPrescaleFactor()
{
  SIM_TIMER_OR_RETURN(1);
  return t.prescaler;
}

void HardwareTimer::setOverflow(uint32_t val, TimerFormat_t format)
{
  SIM_TIMER_OR_RETURN();
  sim::gpioBeforeTimerChange();
  sim::setOverflow(t, val, format);
  sim::gpioAfterTimerChange();
  sim::reschedule(_index);
}

uint32_t HardwareTimer::getOverflow(TimerFormat_t format)
{
  SIM_TIMER_OR_RETURN(0);
  const uint32_t ticks = t.arr + 1;
  if (format == MICROSEC_FORMAT) {
    return static_cast<uint32_t>((static_cast<uint64_t>(ticks) * t.prescaler * 1000000ull) / sim::kTimerClockHz);
  }
  if (format == HERTZ_FORMAT) {
    return sim::kTimerClockHz / (ticks * t.prescaler);
  }
  return ticks;
}

void HardwareTimer::setPWM(uint32_t channel, PinName pin, uint32_t frequency, uint32_t dutycycle,
                           callback_function_t PeriodCallback, callback_function_t CompareCallback)
{
  setMode(channel, TIMER_OUTPUT_COMPARE_PWM1, pin);
  setOverflow(frequency, HERTZ_FORMAT);
  setCaptureCompare(channel, dutycycle, PERCENT_COMPARE_FORMAT);
  if (PeriodCallback) {
    attachInterrupt(PeriodCallback);
  }
  if (CompareCallback) {
    attachInterrupt(channel, CompareCallback);
  }
  resume();
}

void HardwareTimer::setPWM(uint32_t channel, uint32_t pin, uint32_t frequency, uint32_t dutycycle,
                           callback_function_t PeriodCallback, callback_function_t CompareCallback)
{
  const sim::Pin p = sim::pinFromArduino(pin);
  const PinName name = p ? static_cast<PinName>((p.port << 4) | p.bit) : NC;
  setPWM(channel, name, frequency, dutycycle, PeriodCallback, CompareCallback);
}

void HardwareTimer::setCount(uint32_t val, TimerFormat_t /*format*/)
{
  SIM_TIMER_OR_RETURN();
  t.startedAt = sim::startTimeForCount(t, val);
  t.pausedCount = val;
  sim::reschedule(_index);
}

uint32_t HardwareTimer::getCount(TimerFormat_t format)
{
  SIM_TIMER_OR_RETURN(0);
  uint32_t ticks = t.pausedCount;
  if (t.running) {
    const double elapsedTicks = static_cast<double>(sim::now() - t.startedAt) / sim::tickNs(t);
    ticks = static_cast<uint32_t>(std::fmod(elapsedTicks, static_cast<double>(t.arr) + 1.0));
  }
  if (format == MICROSEC_FORMAT) {
    return static_cast<uint32_t>((static_cast<uint64_t>(ticks) * t.prescaler * 1000000ull) / sim::kTimerClockHz);
  }
  if (format == HERTZ_FORMAT) {
    return ticks == 0 ? 0 : sim::kTimerClockHz / (ticks * t.prescaler);
  }
  return ticks;
}

void HardwareTimer::setMode(uint32_t channel, TimerModes_t mode, PinName pin, ChannelInputFilter_t /*filter*/)
{
  SIM_TIMER_OR_RETURN();
  if (!sim::validChannel(channel)) return;
  sim::gpioBeforeTimerChange();
  t.ch[channel - 1].mode = mode;
  sim::gpioAfterTimerChange();
  const sim::Pin p = sim::pinFromPinName(pin);
  if (!p) {
    return; // NC or not a pin of this MCU
  }
  sim::gpioEnableClock(p.port);
  sim::gpioSetFunction(p, sim::kFuncPwm, _index, static_cast<int>(channel) - 1);
  sim::gpioConfigure(p, sim::kModeAlternate, sim::kPullUp, false);
}

void HardwareTimer::setMode(uint32_t channel, TimerModes_t mode, uint32_t pin, ChannelInputFilter_t filter)
{
  const sim::Pin p = sim::pinFromArduino(pin);
  setMode(channel, mode, p ? static_cast<PinName>((p.port << 4) | p.bit) : NC, filter);
}

TimerModes_t HardwareTimer::getMode(uint32_t channel)
{
  SIM_TIMER_OR_RETURN(TIMER_DISABLED);
  return sim::validChannel(channel) ? t.ch[channel - 1].mode : TIMER_DISABLED;
}

void HardwareTimer::setPreloadEnable(bool /*value*/) {}

uint32_t HardwareTimer::getCaptureCompare(uint32_t channel, TimerCompareFormat_t format)
{
  SIM_TIMER_OR_RETURN(0);
  if (!sim::validChannel(channel)) return 0;
  const uint32_t ccr = t.ch[channel - 1].ccr;
  if (format == PERCENT_COMPARE_FORMAT) {
    return (ccr * 100) / (t.arr + 1);
  }
  if (format == MICROSEC_COMPARE_FORMAT) {
    return static_cast<uint32_t>((static_cast<uint64_t>(ccr) * t.prescaler * 1000000ull) / sim::kTimerClockHz);
  }
  return ccr;
}

void HardwareTimer::setCaptureCompare(uint32_t channel, uint32_t compare, TimerCompareFormat_t format)
{
  SIM_TIMER_OR_RETURN();
  if (!sim::validChannel(channel)) return;
  sim::gpioBeforeTimerChange();
  sim::setCompare(t, static_cast<int>(channel) - 1, compare, format);
  sim::gpioAfterTimerChange();
  sim::reschedule(_index);
}

void HardwareTimer::setInterruptPriority(uint32_t /*preemptPriority*/, uint32_t /*subPriority*/) {}

void HardwareTimer::attachInterrupt(callback_function_t callback)
{
  SIM_TIMER_OR_RETURN();
  t.updateCallback = std::move(callback);
  sim::installHandlers(_index);
  sim::reschedule(_index);
}

void HardwareTimer::detachInterrupt()
{
  SIM_TIMER_OR_RETURN();
  t.updateCallback = nullptr;
  sim::reschedule(_index);
}

bool HardwareTimer::hasInterrupt()
{
  SIM_TIMER_OR_RETURN(false);
  return static_cast<bool>(t.updateCallback);
}

void HardwareTimer::attachInterrupt(uint32_t channel, callback_function_t callback)
{
  SIM_TIMER_OR_RETURN();
  if (!sim::validChannel(channel)) return;
  t.ch[channel - 1].callback = std::move(callback);
  sim::installHandlers(_index);
  sim::reschedule(_index);
}

void HardwareTimer::detachInterrupt(uint32_t channel)
{
  SIM_TIMER_OR_RETURN();
  if (!sim::validChannel(channel)) return;
  t.ch[channel - 1].callback = nullptr;
  sim::reschedule(_index);
}

bool HardwareTimer::hasInterrupt(uint32_t channel)
{
  SIM_TIMER_OR_RETURN(false);
  return sim::validChannel(channel) && static_cast<bool>(t.ch[channel - 1].callback);
}

void HardwareTimer::timerHandleDeinit()
{
  if (_index >= 0) {
    sim::resetTimer(_index);
  }
}

void HardwareTimer::refresh(void)
{
  SIM_TIMER_OR_RETURN();
  t.startedAt = sim::now();
  sim::reschedule(_index);
}

uint32_t HardwareTimer::getTimerClkFreq()
{
  return sim::kTimerClockHz;
}

bool HardwareTimer::isRunning()
{
  SIM_TIMER_OR_RETURN(false);
  return t.running;
}

bool HardwareTimer::isRunningChannel(uint32_t channel)
{
  SIM_TIMER_OR_RETURN(false);
  return t.running && sim::validChannel(channel) && t.ch[channel - 1].mode != TIMER_NOT_USED;
}
