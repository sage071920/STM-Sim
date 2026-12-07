# School libraries

`PortOut/` and `PortIn/` are the libraries used in class (adapted from the
mbed library, Apache-2.0 – see the header of each file). They are included **unmodified**: they
write the STM32 registers directly (`GPIOx->MODER`, `GPIOx->ODR`, `GPIOx->IDR`, `GPIOx->PUPDR`,
`RCC->AHBENR`), and the simulator provides those registers (`sim/core/include/stm32_regs.h`).

That is why their behaviour here is the same as on the real board, including the surprising parts:

- `PortOut` sets the whole `MODER` register (pins outside the mask become inputs) and `write()`
  replaces the whole `ODR`. The `switch` statements have no `break`, so a `PortOut` on port A also
  affects ports B and C, and one on port B also port C.
- `PortIn` turns the pins outside the mask into outputs; `mode()` only reaches pins 0–7.

Do not "fix" these files – sketches must behave like they do at school.

The LCD library of the school (`LCD_i2c_GSOE_V2`) cannot be compiled for the host (bit-banged I2C,
inline ARM assembly). The simulator therefore has its own `lcd` class with the same methods and
the same command sequences on top of an HD44780 model: `sim/core/include/LCD.h`,
`sim/core/src/lcd.cpp`.
