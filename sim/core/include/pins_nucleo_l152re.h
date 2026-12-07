// Pin numbering of the NUCLEO-L152RE, identical to the STM32duino variant
// (variants/STM32L1xx/L151RET_L152RET_L162RET/variant_NUCLEO_L152RE.h).
#ifndef SIM_PINS_NUCLEO_L152RE_H
#define SIM_PINS_NUCLEO_L152RE_H

#include <stdint.h>

// PinName: port in the high nibble, pin number in the low nibble.
typedef enum {
  PA_0 = 0x00, PA_1, PA_2, PA_3, PA_4, PA_5, PA_6, PA_7, PA_8, PA_9, PA_10, PA_11, PA_12, PA_13, PA_14, PA_15,
  PB_0 = 0x10, PB_1, PB_2, PB_3, PB_4, PB_5, PB_6, PB_7, PB_8, PB_9, PB_10, PB_11, PB_12, PB_13, PB_14, PB_15,
  PC_0 = 0x20, PC_1, PC_2, PC_3, PC_4, PC_5, PC_6, PC_7, PC_8, PC_9, PC_10, PC_11, PC_12, PC_13, PC_14, PC_15,
  PD_2 = 0x32,
  PH_0 = 0x50, PH_1,
  NC = 0xFFFFFFFF
} PinName;

#define PNUM_ANALOG_BASE 0xC0
#define PNUM_ANALOG_INDEX 0x3F
#define NUM_DIGITAL_PINS 51
#define NUM_ANALOG_INPUTS 21
#define NOT_AN_INTERRUPT (uint32_t)NC

#define PIN_A0 (PNUM_ANALOG_BASE + 0)
#define PIN_A1 (PNUM_ANALOG_BASE + 1)
#define PIN_A2 (PNUM_ANALOG_BASE + 2)
#define PIN_A3 (PNUM_ANALOG_BASE + 3)
#define PIN_A4 (PNUM_ANALOG_BASE + 4)
#define PIN_A5 (PNUM_ANALOG_BASE + 5)
#define PIN_A6 (PNUM_ANALOG_BASE + 6)
#define PIN_A7 (PNUM_ANALOG_BASE + 7)
#define PIN_A8 (PNUM_ANALOG_BASE + 8)
#define PIN_A9 (PNUM_ANALOG_BASE + 9)
#define PIN_A10 (PNUM_ANALOG_BASE + 10)
#define PIN_A11 (PNUM_ANALOG_BASE + 11)
#define PIN_A12 (PNUM_ANALOG_BASE + 12)
#define PIN_A13 (PNUM_ANALOG_BASE + 13)
#define PIN_A14 (PNUM_ANALOG_BASE + 14)
#define PIN_A15 (PNUM_ANALOG_BASE + 15)
#define PIN_A16 (PNUM_ANALOG_BASE + 16)
#define PIN_A17 (PNUM_ANALOG_BASE + 17)
#define PIN_A18 (PNUM_ANALOG_BASE + 18)
#define PIN_A19 (PNUM_ANALOG_BASE + 19)
#define PIN_A20 (PNUM_ANALOG_BASE + 20)

static const uint8_t A0 = PIN_A0;
static const uint8_t A1 = PIN_A1;
static const uint8_t A2 = PIN_A2;
static const uint8_t A3 = PIN_A3;
static const uint8_t A4 = PIN_A4;
static const uint8_t A5 = PIN_A5;

// Arduino connector names.
enum {
  D0, D1, D2, D3, D4, D5, D6, D7, D8, D9, D10, D11, D12, D13, D14, D15, D16, D17, D18, D19, D20, D21, D22, D23,
  D24, D25, D26, D27, D28, D29, D30, D31, D32, D33, D34, D35, D36, D37, D38, D39, D40, D41, D42, D43, D44, D45,
  D46, D47, D48, D49, D50
};

// Arduino connector CN9 / CN5
#define PA3 PIN_A20
#define PA2 PIN_A19
#define PA10 2
#define PB3 3
#define PB5 4
#define PB4 5
#define PB10 6
#define PA8 7
#define PA9 8
#define PC7 9
#define PB6 10
#define PA7 PIN_A6
#define PA6 PIN_A7
#define PA5 PIN_A18
#define PB9 14
#define PB8 15
// ST Morpho CN7
#define PC10 16
#define PC12 17
#define PA13 18
#define PA14 19
#define PA15 20
#define PB7 21
#define PC13 22
#define PC14 23
#define PC15 24
#define PH0 25
#define PH1 26
#define PC2 PIN_A8
#define PC3 PIN_A9
#define PC11 29
#define PD2 30
// ST Morpho CN10
#define PC9 31
#define PC8 32
#define PC6 33
#define PC5 PIN_A10
#define PA12 35
#define PA11 36
#define PB12 PIN_A11
#define PB11 38
#define PB2 PIN_A17
#define PB1 PIN_A12
#define PB15 PIN_A13
#define PB14 PIN_A14
#define PB13 PIN_A15
#define PC4 PIN_A16
// Arduino connector CN8
#define PA0 PIN_A0
#define PA1 PIN_A1
#define PA4 PIN_A2
#define PB0 PIN_A3
#define PC1 PIN_A4
#define PC0 PIN_A5

#define LED_BUILTIN PA5
#define LED_GREEN LED_BUILTIN
#define USER_BTN PC13

#define PIN_SERIAL_RX PA3
#define PIN_SERIAL_TX PA2

#endif
