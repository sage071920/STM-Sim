// Virtual clock, hardware event queue, interrupt dispatch and synchronisation with real time.
//
// Sketch code never blocks the host: every API call and every basic block advances the
// virtual clock (tick). When the clock passes the next deadline, the slow path runs due
// hardware events, talks to the outside world (housekeeping) and dispatches interrupts.
#include "core.h"

#include <chrono>
#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <map>
#include <thread>
#include <unistd.h>
#include <unordered_map>

namespace sim {
namespace {

using Clock = std::chrono::steady_clock;

constexpr vtime kNever = ~0ull;
constexpr auto kFrameIntervalWall = std::chrono::microseconds(16667);
constexpr auto kHeartbeatWall = std::chrono::milliseconds(250);
constexpr auto kMaxLagWall = std::chrono::milliseconds(100);
constexpr vtime kHousekeepingInterval = 1 * kMs;

struct Scheduler {
  vtime now = 0;
  vtime deadline = kNever;
  vtime nextHousekeeping = kNever;

  std::map<std::pair<vtime, EventId>, std::function<void(vtime)>> events;
  std::unordered_map<EventId, vtime> eventTimes;
  EventId nextEventId = 1;

  uint64_t pendingIrqs = 0;
  std::function<void()> handlers[kIrqCount];
  bool irqEnabled = true;
  bool inIsr = false;

  bool started = false;
  bool headless = false;
  double speed = 1.0;
  bool paused = false;

  Clock::time_point wallAnchor;
  vtime virtAnchor = 0;
  Clock::time_point nextFrameWall;
  Clock::time_point lastFrameSentWall;

  vtime frameIntervalVirt = 10 * kMs; // headless only
  vtime nextFrameVirt = 0;
  vtime runLimit = 0;

  std::string lastFrameBody;
};

Scheduler *g_sched = nullptr;

inline Scheduler &sched()
{
  if (!g_sched) {
    g_sched = new Scheduler();
  }
  return *g_sched;
}

void updateDeadline(Scheduler &s)
{
  vtime next = s.nextHousekeeping;
  if (!s.events.empty()) {
    next = std::min(next, s.events.begin()->first.first);
  }
  if (s.pendingIrqs != 0 && s.irqEnabled && !s.inIsr) {
    next = 0;
  }
  s.deadline = next;
}

void runDueEvents(Scheduler &s)
{
  while (!s.events.empty() && s.events.begin()->first.first <= s.now) {
    auto it = s.events.begin();
    const vtime at = it->first.first;
    std::function<void(vtime)> fn = std::move(it->second);
    s.eventTimes.erase(it->first.second);
    s.events.erase(it);
    fn(at);
  }
}

void emitFrame(Scheduler &s, bool force)
{
  std::string body;
  body.reserve(640);
  gpioAppendFrame(body, s.now);
  stepperAppendFrame(body, s.now);
  lcdEmitIfDirty();

  const auto wall = Clock::now();
  const bool changed = body != s.lastFrameBody;
  const bool heartbeat = !s.headless && wall - s.lastFrameSentWall >= kHeartbeatWall;
  if (!changed && !force && !heartbeat) {
    return;
  }
  char head[48];
  snprintf(head, sizeof head, "{\"t\":\"f\",\"ms\":%.3f", static_cast<double>(s.now) / 1e6);
  protoEmit(std::string(head) + body + "}");
  s.lastFrameBody = std::move(body);
  s.lastFrameSentWall = wall;
}

void reanchor(Scheduler &s)
{
  s.wallAnchor = Clock::now();
  s.virtAnchor = s.now;
}

void processCommands()
{
  std::vector<std::string> lines;
  if (!protoTakeCommands(lines)) {
    return;
  }
  for (const std::string &line : lines) {
    runCommand(line);
  }
}

void waitWhilePaused(Scheduler &s)
{
  if (!s.paused) {
    return;
  }
  emitFrame(s, true);
  protoFlush();
  while (s.paused) {
    protoWaitForCommand(50);
    processCommands();
    protoFlush();
  }
  reanchor(s);
}

void syncToWallClock(Scheduler &s)
{
  const double virtualNs = static_cast<double>(s.now - s.virtAnchor) / s.speed;
  const auto target = s.wallAnchor + std::chrono::nanoseconds(static_cast<int64_t>(virtualNs));
  const auto wall = Clock::now();
  if (target > wall) {
    std::this_thread::sleep_until(target);
  } else if (wall - target > kMaxLagWall) {
    // Debugger breakpoint, laptop sleep or a very slow host: do not fast-forward.
    reanchor(s);
  }
}

void housekeepHeadless(Scheduler &s)
{
  const bool finished = s.runLimit != 0 && s.now >= s.runLimit;
  if (finished || s.now >= s.nextFrameVirt) {
    emitFrame(s, finished);
    while (s.nextFrameVirt <= s.now) {
      s.nextFrameVirt += s.frameIntervalVirt;
    }
  }
  protoFlush();
  if (finished) {
    quit();
  }
  vtime next = std::min(s.now + kHousekeepingInterval, s.nextFrameVirt);
  if (s.runLimit != 0) {
    next = std::min(next, s.runLimit);
  }
  s.nextHousekeeping = next;
}

void housekeepRealtime(Scheduler &s)
{
  waitWhilePaused(s);
  syncToWallClock(s);
  const auto wall = Clock::now();
  if (wall >= s.nextFrameWall) {
    emitFrame(s, false);
    s.nextFrameWall = wall + kFrameIntervalWall;
  }
  protoFlush();
  const double quantum = static_cast<double>(kHousekeepingInterval) * s.speed;
  s.nextHousekeeping = s.now + std::max<vtime>(kUs, static_cast<vtime>(quantum));
}

void housekeeping(Scheduler &s)
{
  processCommands();
  extiPoll(); // floating pins change on their own
  if (s.headless) {
    housekeepHeadless(s);
  } else {
    housekeepRealtime(s);
  }
}

void dispatchIrqs(Scheduler &s)
{
  if (s.inIsr || !s.irqEnabled) {
    return;
  }
  while (s.pendingIrqs != 0 && s.irqEnabled) {
    const int irq = __builtin_ctzll(s.pendingIrqs);
    s.pendingIrqs &= ~(1ull << irq);
    const std::function<void()> handler = s.handlers[irq]; // copy: the ISR may detach itself
    if (!handler) {
      continue;
    }
    s.inIsr = true;
    s.now += cost::kIsrEntry;
    handler();
    s.inIsr = false;
    runDueEvents(s);
  }
  updateDeadline(s);
}

void slowPath(Scheduler &s)
{
  runDueEvents(s);
  if (s.started && s.now >= s.nextHousekeeping) {
    housekeeping(s);
  }
  updateDeadline(s);
  dispatchIrqs(s);
}

vtime envMs(const char *name, vtime fallback)
{
  const char *text = getenv(name);
  if (!text || !*text) {
    return fallback;
  }
  return static_cast<vtime>(atof(text) * 1e6);
}

// STM_SIM_SCRIPT="<ms> <command>;<ms> <command>" – inputs at exact virtual times (tests).
void scheduleScript()
{
  const char *script = getenv("STM_SIM_SCRIPT");
  if (!script) {
    return;
  }
  std::string text(script);
  size_t start = 0;
  while (start < text.size()) {
    size_t end = text.find(';', start);
    if (end == std::string::npos) {
      end = text.size();
    }
    const std::string entry = text.substr(start, end - start);
    start = end + 1;
    const size_t space = entry.find(' ');
    if (space == std::string::npos) {
      continue;
    }
    const vtime at = static_cast<vtime>(atof(entry.substr(0, space).c_str()) * 1e6);
    const std::string command = entry.substr(space + 1);
    scheduleAt(at, [command](vtime) { runCommand(command); });
  }
}

} // namespace

vtime now()
{
  return sched().now;
}

void tick(vtime ns)
{
  Scheduler &s = sched();
  s.now += ns;
  if (s.now >= s.deadline) {
    slowPath(s);
  }
}

void advance(vtime ns)
{
  Scheduler &s = sched();
  const vtime target = s.now + ns;
  while (s.now < target) {
    const vtime next = std::min(target, s.deadline);
    if (next > s.now) {
      s.now = next;
    }
    if (s.now >= s.deadline) {
      slowPath(s);
    }
  }
}

EventId scheduleAt(vtime at, std::function<void(vtime at)> fn)
{
  Scheduler &s = sched();
  const EventId id = s.nextEventId++;
  s.events.emplace(std::make_pair(at, id), std::move(fn));
  s.eventTimes.emplace(id, at);
  if (at < s.deadline) {
    s.deadline = at;
  }
  return id;
}

void cancelEvent(EventId id)
{
  Scheduler &s = sched();
  const auto it = s.eventTimes.find(id);
  if (it == s.eventTimes.end()) {
    return;
  }
  s.events.erase(std::make_pair(it->second, id));
  s.eventTimes.erase(it);
}

void setIrqHandler(int irq, std::function<void()> handler)
{
  if (irq < 0 || irq >= kIrqCount) {
    return;
  }
  Scheduler &s = sched();
  s.handlers[irq] = std::move(handler);
  if (!s.handlers[irq]) {
    s.pendingIrqs &= ~(1ull << irq);
  }
}

void raiseIrq(int irq)
{
  Scheduler &s = sched();
  if (irq < 0 || irq >= kIrqCount || !s.handlers[irq]) {
    return;
  }
  s.pendingIrqs |= 1ull << irq;
  updateDeadline(s);
}

bool inInterrupt()
{
  return sched().inIsr;
}

void setInterruptsEnabled(bool enabled)
{
  Scheduler &s = sched();
  s.irqEnabled = enabled;
  updateDeadline(s);
}

bool isHeadless()
{
  return sched().headless;
}

void setSpeed(double factor)
{
  Scheduler &s = sched();
  s.speed = std::min(100.0, std::max(0.001, factor));
  reanchor(s);
  s.nextHousekeeping = s.now;
  updateDeadline(s);
}

void setPaused(bool paused)
{
  sched().paused = paused;
}

void boot()
{
  Scheduler &s = sched();
  signal(SIGPIPE, SIG_IGN);
  setvbuf(stdout, nullptr, _IOLBF, 0);

  const char *mode = getenv("STM_SIM_MODE");
  s.headless = mode && std::string(mode) == "headless";
  s.frameIntervalVirt = std::max<vtime>(100 * kUs, envMs("STM_SIM_FRAME_MS", 10 * kMs));
  s.runLimit = envMs("STM_SIM_RUN_MS", 0);
  s.nextFrameVirt = s.now + s.frameIntervalVirt;

  runInitCommands(false);
  scheduleScript();
  protoStartReader();

  s.started = true;
  reanchor(s);
  s.nextFrameWall = s.wallAnchor;
  s.lastFrameSentWall = s.wallAnchor;
  s.nextHousekeeping = s.now;
  updateDeadline(s);
  protoEmit("{\"t\":\"hello\",\"v\":1}");
}

} // namespace sim

// ---- hooks called from instrumented sketch code (-fsanitize-coverage=trace-pc-guard) ----------

extern "C" void __sanitizer_cov_trace_pc_guard_init(uint32_t *start, uint32_t *stop)
{
  for (uint32_t *guard = start; guard < stop; guard++) {
    *guard = 1;
  }
}

extern "C" void __sanitizer_cov_trace_pc_guard(uint32_t *)
{
  sim::tick(sim::cost::kBasicBlock);
}
