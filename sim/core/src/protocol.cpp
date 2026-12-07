// Connection to the host process (server or test harness).
//
//   fd 3  core -> host   one JSON object per line (frames, serial text, LCD, hints)
//   fd 4  host -> core   one text command per line (switches, potis, serial input, speed)
//
// stdout/stderr stay free for the sketch's own printf(). Without STM_SIM_PROTO=1 the binary
// runs standalone (e.g. in a debugger): serial output goes to stdout, hints to stderr.
#include "core.h"

#include <atomic>
#include <cerrno>
#include <chrono>
#include <condition_variable>
#include <cstdio>
#include <cstdlib>
#include <mutex>
#include <set>
#include <sstream>
#include <thread>
#include <unistd.h>

namespace sim {
namespace {

constexpr int kFdOut = 3;
constexpr int kFdIn = 4;
constexpr size_t kFlushThreshold = 32 * 1024;

struct Protocol {
  bool enabled = false;
  std::string out;
  std::string serial;
  std::set<std::string> warned;

  std::mutex mutex;
  std::condition_variable wake;
  std::vector<std::string> incoming;
  std::atomic<bool> hasIncoming{ false };
};

Protocol *g_proto = nullptr;

Protocol &proto()
{
  if (!g_proto) {
    g_proto = new Protocol();
    const char *flag = getenv("STM_SIM_PROTO");
    g_proto->enabled = flag && flag[0] == '1';
  }
  return *g_proto;
}

void flushSerialInto(Protocol &p)
{
  if (p.serial.empty()) {
    return;
  }
  p.out += "{\"t\":\"ser\",\"d\":\"";
  p.out += jsonEscape(p.serial);
  p.out += "\"}\n";
  p.serial.clear();
}

} // namespace

void quit()
{
  fflush(stdout);
  fflush(stderr);
  _exit(0);
}

namespace {

void writeAll(int fd, const std::string &data)
{
  size_t done = 0;
  while (done < data.size()) {
    const ssize_t n = write(fd, data.data() + done, data.size() - done);
    if (n > 0) {
      done += static_cast<size_t>(n);
    } else if (n < 0 && errno == EINTR) {
      continue;
    } else {
      quit(); // host is gone
    }
  }
}

void readerLoop()
{
  Protocol &p = proto();
  std::string pending;
  char buffer[1024];
  for (;;) {
    const ssize_t n = read(kFdIn, buffer, sizeof buffer);
    if (n < 0 && errno == EINTR) {
      continue;
    }
    if (n <= 0) {
      quit(); // host closed the pipe: no orphan processes
    }
    pending.append(buffer, static_cast<size_t>(n));
    size_t newline;
    bool added = false;
    while ((newline = pending.find('\n')) != std::string::npos) {
      std::lock_guard<std::mutex> lock(p.mutex);
      p.incoming.push_back(pending.substr(0, newline));
      pending.erase(0, newline + 1);
      added = true;
    }
    if (added) {
      p.hasIncoming.store(true);
      p.wake.notify_all();
    }
  }
}

std::vector<std::string> splitWords(const std::string &line)
{
  std::istringstream in(line);
  std::vector<std::string> words;
  std::string word;
  while (in >> word) {
    words.push_back(word);
  }
  return words;
}

int hexNibble(char c)
{
  if (c >= '0' && c <= '9') return c - '0';
  if (c >= 'a' && c <= 'f') return c - 'a' + 10;
  if (c >= 'A' && c <= 'F') return c - 'A' + 10;
  return -1;
}

void commandSerialRx(const std::string &hex)
{
  std::vector<uint8_t> bytes;
  for (size_t i = 0; i + 1 < hex.size(); i += 2) {
    const int hi = hexNibble(hex[i]);
    const int lo = hexNibble(hex[i + 1]);
    if (hi < 0 || lo < 0) {
      return;
    }
    bytes.push_back(static_cast<uint8_t>(hi * 16 + lo));
  }
  serialPushRx(bytes.data(), bytes.size());
}

bool isPinCommand(const std::string &name)
{
  return name == "drv" || name == "adc";
}

} // namespace

bool protoEnabled()
{
  return proto().enabled;
}

std::string jsonEscape(const std::string &text)
{
  std::string out;
  out.reserve(text.size() + 8);
  for (const unsigned char c : text) {
    if (c == '"' || c == '\\') {
      out += '\\';
      out += static_cast<char>(c);
    } else if (c < 0x20 || c == 0x7F) {
      char escaped[8];
      snprintf(escaped, sizeof escaped, "\\u%04x", c);
      out += escaped;
    } else {
      out += static_cast<char>(c);
    }
  }
  return out;
}

void protoEmit(const std::string &jsonLine)
{
  Protocol &p = proto();
  if (!p.enabled) {
    return;
  }
  flushSerialInto(p);
  p.out += jsonLine;
  p.out += '\n';
  if (p.out.size() > kFlushThreshold) {
    protoFlush();
  }
}

// Serial bytes are raw bytes of the UART; they are transported as hex so that invalid
// UTF-8 (e.g. a wrong baud rate or binary data) survives the JSON line.
void protoSerialByte(uint8_t c)
{
  Protocol &p = proto();
  if (!p.enabled) {
    fputc(c, stdout);
    return;
  }
  static const char digits[] = "0123456789abcdef";
  p.serial += digits[c >> 4];
  p.serial += digits[c & 15];
  if (p.serial.size() > kFlushThreshold) {
    protoFlush();
  }
}

void protoFlush()
{
  Protocol &p = proto();
  if (!p.enabled) {
    return;
  }
  flushSerialInto(p);
  if (!p.out.empty()) {
    writeAll(kFdOut, p.out);
    p.out.clear();
  }
}

void protoStartReader()
{
  if (!proto().enabled) {
    return;
  }
  std::thread(readerLoop).detach();
}

bool protoTakeCommands(std::vector<std::string> &out)
{
  Protocol &p = proto();
  if (!p.hasIncoming.load(std::memory_order_relaxed)) {
    return false;
  }
  std::lock_guard<std::mutex> lock(p.mutex);
  out.swap(p.incoming);
  p.incoming.clear();
  p.hasIncoming.store(false);
  return !out.empty();
}

void protoWaitForCommand(int timeoutMs)
{
  Protocol &p = proto();
  std::unique_lock<std::mutex> lock(p.mutex);
  p.wake.wait_for(lock, std::chrono::milliseconds(timeoutMs), [&p] { return !p.incoming.empty(); });
}

void runCommand(const std::string &line)
{
  const std::vector<std::string> words = splitWords(line);
  if (words.empty()) {
    return;
  }
  const std::string &name = words[0];
  const std::string arg1 = words.size() > 1 ? words[1] : "";
  const std::string arg2 = words.size() > 2 ? words[2] : "";

  if (name == "drv") {
    const Pin pin = pinFromToken(arg1);
    if (pin) {
      gpioExternalDrive(pin, arg2 == "1" ? 1 : arg2 == "0" ? 0 : -1);
    }
  } else if (name == "adc") {
    const Pin pin = pinFromToken(arg1);
    if (pin) {
      gpioExternalMilliVolt(pin, arg2 == "z" || arg2.empty() ? -1 : atoi(arg2.c_str()));
    }
  } else if (name == "rx") {
    commandSerialRx(arg1);
  } else if (name == "speed") {
    setSpeed(atof(arg1.c_str()));
  } else if (name == "pause") {
    setPaused(true);
  } else if (name == "resume") {
    setPaused(false);
  } else if (name == "fgen") {
    generatorConfigure(arg1 == "off" ? Pin{} : pinFromToken(arg1), atof(arg2.c_str()));
  }
}

// STM_SIM_INIT="drv B0 z;adc A0 1650;speed 1" – state of the outside world at reset.
// Pin states are applied as soon as the GPIO model exists (constructors of global objects
// may already read pins), everything else when main() starts.
void runInitCommands(bool pinsOnly)
{
  const char *init = getenv("STM_SIM_INIT");
  if (!init) {
    return;
  }
  const std::string text(init);
  size_t start = 0;
  while (start < text.size()) {
    size_t end = text.find(';', start);
    if (end == std::string::npos) {
      end = text.size();
    }
    const std::string command = text.substr(start, end - start);
    start = end + 1;
    const std::vector<std::string> words = splitWords(command);
    if (!words.empty() && isPinCommand(words[0]) == pinsOnly) {
      runCommand(command);
    }
  }
}

void warnOnce(const std::string &code, const std::string &subject, const std::string &message)
{
  Protocol &p = proto();
  if (!p.warned.insert(code + "|" + subject).second) {
    return;
  }
  if (!p.enabled) {
    fprintf(stderr, "[STM-Sim Hinweis] %s\n", message.c_str());
    return;
  }
  char time[40];
  snprintf(time, sizeof time, "%.3f", static_cast<double>(now()) / 1e6);
  protoEmit("{\"t\":\"warn\",\"code\":\"" + jsonEscape(code) + "\",\"pin\":\"" + jsonEscape(subject) +
            "\",\"ms\":" + time + ",\"msg\":\"" + jsonEscape(message) + "\"}");
}

} // namespace sim
