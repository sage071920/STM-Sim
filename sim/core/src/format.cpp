// printf formatting with the rules of newlib on a 32-bit ARM target.
#include "core.h"

#include <cstdio>
#include <cstring>

#include <WString.h>
#include <sim_format.h>
#include <stm32_regs.h>

namespace sim {
namespace {

struct Spec {
  std::string flags;
  int width = -1;
  int precision = -1;
  std::string length;
  char conversion = '\0';
};

struct ArgCursor {
  const FmtArg *args;
  size_t count;
  size_t next = 0;

  const FmtArg *take()
  {
    return next < count ? &args[next++] : nullptr;
  }
};

void warnFormat(const std::string &code, const std::string &message)
{
  warnOnce("printf-" + code, "printf", message);
}

int takeInt(ArgCursor &cursor)
{
  const FmtArg *arg = cursor.take();
  if (!arg) return 0;
  return arg->kind == FmtArg::Unsigned ? static_cast<int>(arg->u) : static_cast<int>(arg->i);
}

// Parses everything after '%'. Leaves p behind the conversion character.
Spec parseSpec(const char *&p, ArgCursor &cursor)
{
  Spec spec;
  while (*p && strchr("-+ #0", *p)) {
    spec.flags += *p++;
  }
  if (*p == '*') {
    spec.width = takeInt(cursor);
    if (spec.width < 0) {
      spec.flags += '-';
      spec.width = -spec.width;
    }
    p++;
  } else if (*p >= '0' && *p <= '9') {
    spec.width = 0;
    while (*p >= '0' && *p <= '9') spec.width = spec.width * 10 + (*p++ - '0');
  }
  if (*p == '.') {
    p++;
    spec.precision = 0;
    if (*p == '*') {
      spec.precision = std::max(0, takeInt(cursor));
      p++;
    } else {
      while (*p >= '0' && *p <= '9') spec.precision = spec.precision * 10 + (*p++ - '0');
    }
  }
  while (*p && strchr("hlLjzt", *p)) {
    spec.length += *p++;
  }
  spec.conversion = *p;
  if (*p) p++;
  return spec;
}

std::string hostSpec(const Spec &spec, const char *lengthModifier)
{
  std::string text = "%" + spec.flags;
  if (spec.width >= 0) text += std::to_string(spec.width);
  if (spec.precision >= 0) text += "." + std::to_string(spec.precision);
  text += lengthModifier;
  text += spec.conversion;
  return text;
}

template <class Value>
std::string render(const std::string &hostFormat, Value value)
{
  const int size = snprintf(nullptr, 0, hostFormat.c_str(), value);
  if (size <= 0) return "";
  std::string text(static_cast<size_t>(size) + 1, '\0');
  snprintf(&text[0], text.size(), hostFormat.c_str(), value);
  text.resize(static_cast<size_t>(size));
  return text;
}

// The integer a variadic function on the target would pick up for this argument.
bool integerValue(const FmtArg &arg, long long &value)
{
  switch (arg.kind) {
    case FmtArg::Signed: value = arg.i; return true;
    case FmtArg::Unsigned: value = static_cast<long long>(arg.u); return true;
    case FmtArg::Floating: {
      // A double where an int is expected: the target reads the first 4 bytes of it.
      uint64_t bits;
      memcpy(&bits, &arg.d, sizeof bits);
      value = static_cast<int32_t>(bits & 0xFFFFFFFFu);
      warnFormat("float-as-int", "printf: Für eine Kommazahl wurde %d/%u/%x verwendet – auf dem Board erscheint "
                 "eine unsinnige Zahl. Für float/double %f verwenden.");
      return true;
    }
    default:
      value = static_cast<long long>(reinterpret_cast<uintptr_t>(arg.kind == FmtArg::Pointer ? arg.p : arg.s));
      return true;
  }
}

std::string formatInteger(const Spec &spec, const FmtArg &arg)
{
  long long raw = 0;
  integerValue(arg, raw);
  const bool isSigned = spec.conversion == 'd' || spec.conversion == 'i';
  const std::string &len = spec.length;
  if (isSigned) {
    long long value;
    if (len == "ll" || len == "j") value = raw;
    else if (len == "hh") value = static_cast<int8_t>(raw);
    else if (len == "h") value = static_cast<int16_t>(raw);
    else value = static_cast<int32_t>(raw); // int and long are both 32 bit on the target
    return render(hostSpec(spec, "ll"), value);
  }
  unsigned long long value;
  if (len == "ll" || len == "j") value = static_cast<unsigned long long>(raw);
  else if (len == "hh") value = static_cast<uint8_t>(raw);
  else if (len == "h") value = static_cast<uint16_t>(raw);
  else value = static_cast<uint32_t>(raw);
  return render(hostSpec(spec, "ll"), value);
}

std::string formatFloating(const Spec &spec, const FmtArg &arg)
{
  double value = arg.d;
  if (arg.kind != FmtArg::Floating) {
    value = 0.0;
    warnFormat("int-as-float", "printf: Für eine ganze Zahl wurde %f verwendet – auf dem Board erscheint ein "
               "unsinniger Wert. Für int %d verwenden oder die Zahl nach float wandeln.");
  }
  return render(hostSpec(spec, ""), value);
}

std::string formatText(const Spec &spec, const FmtArg &arg)
{
  if (arg.kind == FmtArg::StringObject) {
    warnFormat("string-object", "printf mit %s und einem String-Objekt funktioniert auf dem Board nicht (es "
               "erscheinen falsche Zeichen). %s erwartet ein char-Array – nimm z. B. text.c_str().");
    return render(hostSpec(spec, ""), "\xEF\xBF\xBD\xEF\xBF\xBD\xEF\xBF\xBD");
  }
  if (arg.kind != FmtArg::CString) {
    warnFormat("not-a-string", "printf: %s erwartet einen Text (char-Array), übergeben wurde eine Zahl – auf dem "
               "Board stürzt das Programm an dieser Stelle meist ab.");
    return "?";
  }
  return render(hostSpec(spec, ""), arg.s ? arg.s : "(null)");
}

std::string formatOne(const Spec &spec, ArgCursor &cursor)
{
  const FmtArg *arg = cursor.take();
  if (!arg) {
    warnFormat("missing-arg", "printf: Im Formatstring stehen mehr Platzhalter (%d, %f, ...) als Werte übergeben "
               "wurden – auf dem Board erscheinen dort zufällige Werte.");
    return "";
  }
  switch (spec.conversion) {
    case 'd': case 'i': case 'u': case 'x': case 'X': case 'o':
      return formatInteger(spec, *arg);
    case 'c': {
      long long value = 0;
      integerValue(*arg, value);
      return render(hostSpec(spec, ""), static_cast<int>(value & 0xFF));
    }
    case 'f': case 'F': case 'e': case 'E': case 'g': case 'G': case 'a': case 'A':
      return formatFloating(spec, *arg);
    case 's':
      return formatText(spec, *arg);
    case 'p': {
      long long value = 0;
      integerValue(*arg, value);
      Spec hex = spec;
      hex.conversion = 'x';
      return "0x" + render(hostSpec(hex, "ll"), static_cast<unsigned long long>(static_cast<uint32_t>(value)));
    }
    default:
      return "";
  }
}

bool isKnownConversion(char c)
{
  return c != '\0' && strchr("diuxXocfFeEgGaAsp", c) != nullptr;
}

} // namespace

FmtArg stringObjectArg(const String &value)
{
  FmtArg arg;
  arg.kind = FmtArg::StringObject;
  arg.s = value.c_str();
  return arg;
}

FmtArg registerArg(const SimReg &value)
{
  FmtArg arg;
  arg.kind = FmtArg::Unsigned;
  arg.u = static_cast<uint32_t>(value);
  return arg;
}

std::string formatString(const char *format, const FmtArg *args, size_t count)
{
  std::string out;
  if (!format) {
    return out;
  }
  ArgCursor cursor{ args, count };
  const char *p = format;
  while (*p) {
    if (*p != '%') {
      out += *p++;
      continue;
    }
    p++;
    if (*p == '%') {
      out += *p++;
      continue;
    }
    const Spec spec = parseSpec(p, cursor);
    if (isKnownConversion(spec.conversion)) {
      out += formatOne(spec, cursor);
    } else if (spec.conversion != '\0') {
      // newlib prints an unknown conversion character itself and consumes no argument.
      out += spec.conversion;
      warnFormat(std::string("unknown-") + spec.conversion,
                 std::string("printf: Der Platzhalter %") + spec.conversion + " wird auf dem Board nicht "
                 "unterstützt (z. B. gibt es kein %b für bool oder Binärzahlen).");
    }
  }
  return out;
}

} // namespace sim
