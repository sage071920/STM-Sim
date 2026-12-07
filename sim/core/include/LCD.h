// I2C LCD 16x2 (HD44780) of the Base-Shield – same class and methods as the school
// library "LCD_i2c_GSOE_V2". The simulator replaces only the I2C transport: every method
// sends the same command sequence to a simulated HD44780 controller.
//
// Faithful quirks:
//  - the constructor does NOT initialise the display, call init() in setup()
//  - printf() outputs at most 16 characters and uses a 20 byte buffer on the real board
//  - '\n' is sent to the display as a character, it does not start a new line
//  - every character takes about 6 ms
#ifndef SIM_LCD_H
#define SIM_LCD_H

#include <Arduino.h>

#define LCD_SETCGRAMADDR 0x40

class lcd {
  public:
    lcd(void);

    // Clears the display and moves the cursor to the first position.
    void clear(void);

    // Positions the cursor: 0..0x0F first line, 0x40..0x4F second line.
    void cursorpos(uint8_t pos);

    template <class... Args>
    int printf(const char *format, const Args &... args)
    {
      return printText(sim::formatArgs(format, args...));
    }

    // column: 0..15 from the left, row: 0 (top) or 1 (bottom)
    void locate(int column, int row);

    // Clear the screen and locate to 0,0
    void cls();

    void putc(int c);

    void createChar(uint8_t location, uint8_t charmap[]);

    void printUserChar(uint8_t adresse);

    void init();

  private:
    int printText(const std::string &text);
    void sendeByte(char b, uint8_t rw, uint8_t rs);
    void sendeNippel(char b, uint8_t rw, uint8_t rs);
};

#endif
