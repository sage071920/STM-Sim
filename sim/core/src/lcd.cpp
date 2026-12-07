// LCD 16x2: the public methods send the same command sequences as the school library
// "LCD_i2c_GSOE_V2"; underneath sits a model of the HD44780 controller instead of the
// bit-banged I2C transport (PCF8574 on PA12/PA11).
#include "core.h"

#include <cstring>

#include <LCD.h>

namespace {

constexpr int kColumns = 16;
constexpr int kLineLength = 40; // DDRAM characters per line
constexpr size_t kPrintfBuffer = 20;
constexpr size_t kPrintfMaxChars = 16;

const sim::Pin kSdaPin{ sim::kPortA, 12 };
const sim::Pin kSclPin{ sim::kPortA, 11 };

struct Hd44780 {
  bool eightBit = true; // state after power-on
  bool twoLine = false;
  bool displayOn = false;
  bool cursorOn = false;
  bool blinkOn = false;
  bool increment = true;
  bool shiftOnWrite = false;
  uint8_t ddram[2 * kLineLength];
  uint8_t cgram[64] = {};
  uint8_t address = 0; // DDRAM address (0x00.., 0x40..) or CGRAM address
  bool addressIsCgram = false;
  int shift = 0;
  bool haveHighNibble = false;
  uint8_t highNibble = 0;
  bool dirty = true;
  bool used = false;

  Hd44780() { memset(ddram, ' ', sizeof ddram); }
};

Hd44780 &controller()
{
  static Hd44780 instance;
  return instance;
}

int ddramIndex(const Hd44780 &lcd, uint8_t address)
{
  if (!lcd.twoLine) {
    return address % (2 * kLineLength);
  }
  return address >= 0x40 ? kLineLength + (address - 0x40) % kLineLength : address % kLineLength;
}

uint8_t stepAddress(const Hd44780 &lcd, uint8_t address, int direction)
{
  int index = ddramIndex(lcd, address) + direction;
  index = (index + 2 * kLineLength) % (2 * kLineLength);
  if (!lcd.twoLine) {
    return static_cast<uint8_t>(index);
  }
  return static_cast<uint8_t>(index >= kLineLength ? 0x40 + index - kLineLength : index);
}

void writeData(Hd44780 &lcd, uint8_t data)
{
  if (lcd.addressIsCgram) {
    lcd.cgram[lcd.address & 63] = data & 0x1F;
    lcd.address = (lcd.address + (lcd.increment ? 1 : 63)) & 63;
    return;
  }
  lcd.ddram[ddramIndex(lcd, lcd.address)] = data;
  lcd.address = stepAddress(lcd, lcd.address, lcd.increment ? 1 : -1);
  if (lcd.shiftOnWrite) {
    lcd.shift += lcd.increment ? 1 : -1;
  }
}

void clearDisplay(Hd44780 &lcd)
{
  memset(lcd.ddram, ' ', sizeof lcd.ddram);
  lcd.address = 0;
  lcd.addressIsCgram = false;
  lcd.shift = 0;
  lcd.increment = true;
}

void moveOrShift(Hd44780 &lcd, uint8_t command)
{
  const bool right = (command & 0x04) != 0;
  if (command & 0x08) {
    // Shifting the display right moves the text right: the window slides left over DDRAM.
    lcd.shift += right ? -1 : 1;
  } else if (!lcd.addressIsCgram) {
    lcd.address = stepAddress(lcd, lcd.address, right ? 1 : -1);
  }
}

void execute(Hd44780 &lcd, uint8_t byte, bool rs)
{
  lcd.dirty = true;
  if (rs) {
    writeData(lcd, byte);
  } else if (byte & 0x80) {
    lcd.address = byte & 0x7F;
    lcd.addressIsCgram = false;
  } else if (byte & 0x40) {
    lcd.address = byte & 0x3F;
    lcd.addressIsCgram = true;
  } else if (byte & 0x20) {
    lcd.eightBit = (byte & 0x10) != 0;
    lcd.twoLine = (byte & 0x08) != 0;
    lcd.haveHighNibble = false;
  } else if (byte & 0x10) {
    moveOrShift(lcd, byte);
  } else if (byte & 0x08) {
    lcd.displayOn = (byte & 0x04) != 0;
    lcd.cursorOn = (byte & 0x02) != 0;
    lcd.blinkOn = (byte & 0x01) != 0;
  } else if (byte & 0x04) {
    lcd.increment = (byte & 0x02) != 0;
    lcd.shiftOnWrite = (byte & 0x01) != 0;
  } else if (byte & 0x02) {
    lcd.address = 0;
    lcd.addressIsCgram = false;
    lcd.shift = 0;
  } else if (byte & 0x01) {
    clearDisplay(lcd);
  }
}

// One pulse on the E line with four data bits. After power-on the controller is in 8-bit
// mode and takes every pulse as a complete command (D3..D0 are not connected).
void pulse(Hd44780 &lcd, uint8_t nibble, bool rs)
{
  nibble &= 0x0F;
  if (lcd.eightBit) {
    execute(lcd, static_cast<uint8_t>(nibble << 4), rs);
  } else if (!lcd.haveHighNibble) {
    lcd.highNibble = nibble;
    lcd.haveHighNibble = true;
  } else {
    lcd.haveHighNibble = false;
    execute(lcd, static_cast<uint8_t>((lcd.highNibble << 4) | nibble), rs);
  }
}

// SoftI2C releases both bus lines after every transfer by calling pinMode(INPUT_PULLUP),
// which also repairs the pins if something else reconfigured port A in between.
void releaseBus()
{
  sim::gpioEnableClock(sim::kPortA);
  for (const sim::Pin pin : { kSdaPin, kSclPin }) {
    sim::gpioConfigure(pin, sim::kModeInput, sim::kPullUp, false);
  }
}

void checkUsage(Hd44780 &lcd, bool isCommand)
{
  if (sim::inInterrupt()) {
    sim::warnOnce("lcd-isr", "LCD", "Das LCD wird in einer Interrupt-Routine angesprochen. Jedes Zeichen dauert "
                  "ca. 6 ms – auf dem Board darf das LCD in ISRs nicht verwendet werden.");
  }
  if (!isCommand && (lcd.eightBit || !lcd.twoLine)) {
    sim::warnOnce("lcd-init", "LCD", "LCD: init() wurde nicht aufgerufen. Nach dem Einschalten zeigt das echte "
                  "Display dann nur eine Balkenzeile. Abhilfe: in setup() zuerst mylcd.init() aufrufen.");
  }
}

void appendCodes(std::string &json, const uint8_t *codes, int count)
{
  json += '[';
  for (int i = 0; i < count; i++) {
    json += std::to_string(codes[i]);
    json += i + 1 < count ? "," : "]";
  }
}

std::string describe(const Hd44780 &lcd)
{
  std::string json = "{\"t\":\"lcd\",\"init\":";
  json += lcd.twoLine && !lcd.eightBit ? "true" : "false";
  json += ",\"on\":";
  json += lcd.displayOn ? "true" : "false";
  json += ",\"cur\":";
  json += lcd.cursorOn ? "true" : "false";
  json += ",\"blink\":";
  json += lcd.blinkOn ? "true" : "false";

  int cursorRow = -1;
  int cursorColumn = -1;
  if (!lcd.addressIsCgram) {
    const int index = ddramIndex(lcd, lcd.address);
    const int column = ((index % kLineLength - lcd.shift) % kLineLength + kLineLength) % kLineLength;
    if (column < kColumns) {
      cursorRow = index / kLineLength;
      cursorColumn = column;
    }
  }
  json += ",\"row\":" + std::to_string(cursorRow) + ",\"col\":" + std::to_string(cursorColumn) + ",\"rows\":[";
  for (int row = 0; row < 2; row++) {
    uint8_t visible[kColumns];
    for (int column = 0; column < kColumns; column++) {
      const int source = ((column + lcd.shift) % kLineLength + kLineLength) % kLineLength;
      visible[column] = lcd.ddram[row * kLineLength + source];
    }
    appendCodes(json, visible, kColumns);
    json += row == 0 ? "," : "]";
  }
  json += ",\"cg\":[";
  for (int glyph = 0; glyph < 8; glyph++) {
    appendCodes(json, lcd.cgram + glyph * 8, 8);
    json += glyph < 7 ? "," : "]";
  }
  return json + "}";
}

} // namespace

namespace sim {

void lcdEmitIfDirty()
{
  Hd44780 &lcd = controller();
  if (!lcd.dirty || !lcd.used) {
    return;
  }
  lcd.dirty = false;
  protoEmit(describe(lcd));
}

} // namespace sim

// ---- class lcd: same call sequences as LCD.cpp of the school library ---------------------------

lcd::lcd(void) {}

void lcd::sendeByte(char b, uint8_t rw, uint8_t rs)
{
  Hd44780 &hd = controller();
  hd.used = true;
  checkUsage(hd, rs == 0);
  if ((rw & 1) == 0) {
    pulse(hd, static_cast<uint8_t>(b) >> 4, (rs & 1) != 0);
    pulse(hd, static_cast<uint8_t>(b) & 0x0F, (rs & 1) != 0);
  }
  releaseBus();
  sim::advance(sim::cost::kLcdByte);
}

void lcd::sendeNippel(char b, uint8_t rw, uint8_t rs)
{
  Hd44780 &hd = controller();
  hd.used = true;
  if ((rw & 1) == 0) {
    pulse(hd, static_cast<uint8_t>(b) & 0x0F, (rs & 1) != 0);
  }
  releaseBus();
  sim::advance(sim::cost::kLcdNibble);
}

void lcd::clear(void)
{
  sendeByte(0x01, 0, 0);
  cursorpos(0);
}

void lcd::locate(int column, int row)
{
  cursorpos(static_cast<uint8_t>(column + row * 0x40));
}

void lcd::putc(int c)
{
  sendeByte(static_cast<char>(c), 0, 1);
}

void lcd::cls()
{
  clear();
}

void lcd::cursorpos(uint8_t pos)
{
  sendeByte(static_cast<char>(0x80 + pos), 0, 0);
}

void lcd::init()
{
  releaseBus();
  delay(20);
  sendeNippel(0b0011, 0, 0);
  delay(5);
  sendeNippel(0b0011, 0, 0);
  delay(1);
  sendeNippel(0b0011, 0, 0);
  sendeNippel(0b0010, 0, 0);

  sendeByte(0b00101000, 0, 0); // 4 bit, 2 lines
  sendeByte(0b00000001, 0, 0); // display clear
  sendeByte(0b00000110, 0, 0); // increment cursor
  sendeByte(static_cast<char>(0b10000000), 0, 0); // home
  sendeByte(0b00001110, 0, 0); // display on, cursor on

  cursorpos(0x0);
}

int lcd::printText(const std::string &text)
{
  if (text.size() >= kPrintfBuffer) {
    sim::warnOnce("lcd-overflow", "LCD",
                  "LCD printf: Der Text ist länger als 19 Zeichen. Die Schul-Bibliothek formatiert in einen "
                  "Puffer mit 20 Bytes – auf dem Board wird dadurch Speicher überschrieben (Absturz möglich). "
                  "Ausgegeben werden ohnehin nur die ersten 16 Zeichen.");
  }
  for (size_t i = 0; i < kPrintfMaxChars && i < text.size(); i++) {
    if (static_cast<uint8_t>(text[i]) >= 0x80) {
      sim::warnOnce("lcd-umlaut", "LCD",
                    "LCD: Umlaute und Sonderzeichen (ä, ö, ü, ß, °) aus dem Quelltext erscheinen auf dem Display "
                    "als falsche Zeichen. Das Display hat eigene Codes: ä = 0xE1, ö = 0xEF, ü = 0xF5, "
                    "ß = 0xE2, ° = 0xDF – z. B. mylcd.putc(0xE1).");
    }
    sendeByte(text[i], 0, 1);
  }
  return 0;
}

void lcd::createChar(uint8_t adresse, uint8_t pattern[])
{
  adresse &= 0x7;
  sendeByte(static_cast<char>(LCD_SETCGRAMADDR | (adresse << 3)), 0, 0);
  for (int i = 0; i < 8; i++) {
    sendeByte(static_cast<char>(pattern[i]), 0, 1);
  }
}

void lcd::printUserChar(uint8_t adresse)
{
  adresse &= 0x7;
  sendeByte(static_cast<char>(adresse), 0, 1);
}
