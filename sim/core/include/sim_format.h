// printf-style formatting with the argument rules of the real target (32-bit ARM, newlib).
//
// The real core forwards Serial.printf() to newlib's vdprintf(). On the host a C variadic
// would use 64-bit `long`, reject register proxies and silently accept wrong types, so the
// simulator collects the arguments type-safely and formats them itself.
#ifndef SIM_FORMAT_H
#define SIM_FORMAT_H

#include <cstddef>
#include <cstdint>
#include <string>
#include <type_traits>

class String;
class Print;
struct SimReg;

namespace sim {

struct FmtArg {
  enum Kind : uint8_t { None, Signed, Unsigned, Floating, CString, Pointer, StringObject };
  Kind kind = None;
  long long i = 0;
  unsigned long long u = 0;
  double d = 0;
  const char *s = nullptr;
  const void *p = nullptr;
};

FmtArg stringObjectArg(const String &value);
FmtArg registerArg(const SimReg &value);

template <class T>
constexpr bool isCharLike = std::is_same_v<T, char> || std::is_same_v<T, signed char> ||
                            std::is_same_v<T, unsigned char>;

template <class T>
FmtArg toFmtArg(const T &value)
{
  using D = std::decay_t<T>;
  FmtArg arg;
  if constexpr (std::is_same_v<D, bool>) {
    arg.kind = FmtArg::Signed;
    arg.i = value ? 1 : 0;
  } else if constexpr (std::is_enum_v<D>) {
    arg.kind = FmtArg::Signed;
    arg.i = static_cast<long long>(value);
  } else if constexpr (std::is_integral_v<D> && std::is_signed_v<D>) {
    arg.kind = FmtArg::Signed;
    arg.i = value;
  } else if constexpr (std::is_integral_v<D>) {
    arg.kind = FmtArg::Unsigned;
    arg.u = value;
  } else if constexpr (std::is_floating_point_v<D>) {
    arg.kind = FmtArg::Floating;
    arg.d = static_cast<double>(value);
  } else if constexpr (std::is_same_v<D, String>) {
    arg = stringObjectArg(value);
  } else if constexpr (std::is_same_v<D, SimReg>) {
    arg = registerArg(value);
  } else if constexpr (std::is_null_pointer_v<D>) {
    arg.kind = FmtArg::Pointer;
  } else if constexpr (std::is_pointer_v<D>) {
    using Pointee = std::remove_pointer_t<D>;
    if constexpr (std::is_function_v<Pointee>) {
      arg.kind = FmtArg::Pointer;
      arg.p = reinterpret_cast<const void *>(value);
    } else {
      // Covers pointers and arrays (string literals arrive as `const char[N]`).
      const Pointee *pointer = value;
      if constexpr (isCharLike<std::remove_cv_t<Pointee>>) {
        arg.kind = FmtArg::CString;
        arg.s = reinterpret_cast<const char *>(pointer);
      } else {
        arg.kind = FmtArg::Pointer;
        arg.p = pointer;
      }
    }
  } else {
    static_assert(std::is_void_v<D>,
                  "printf: Dieser Datentyp kann nicht ausgegeben werden (nur Zahlen, char, "
                  "C-Strings und Zeiger).");
  }
  return arg;
}

// Formats like newlib on the NUCLEO-L152RE: int/long are 32 bit, char is unsigned.
std::string formatString(const char *format, const FmtArg *args, size_t count);

template <class... Args>
std::string formatArgs(const char *format, const Args &... args)
{
  const FmtArg list[] = { toFmtArg(args)..., FmtArg{} };
  return formatString(format, list, sizeof...(Args));
}

template <class... Args>
int printFormatted(Print &out, const char *format, const Args &... args);

} // namespace sim

#endif
