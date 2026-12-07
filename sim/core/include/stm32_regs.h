// Simulated STM32L1 peripheral registers.
//
// `GPIOC->ODR = 0x3F;`, `GPIOB->IDR & 0xFF` or `RCC->AHBENR |= (1 << 2);` compile like on
// the real target. Every access is forwarded to the simulator's register model, so code
// that talks to the hardware directly (e.g. the school's PortOut/PortIn) behaves the same.
#ifndef SIM_STM32_REGS_H
#define SIM_STM32_REGS_H

#include <stdint.h>

namespace sim {
uint32_t regRead(uint8_t block, uint8_t reg);
void regWrite(uint8_t block, uint8_t reg, uint32_t value);

enum RegBlock : uint8_t { kBlockGpioA = 0, kBlockGpioB, kBlockGpioC, kBlockGpioD, kBlockGpioE, kBlockGpioH, kBlockRcc = 8 };
enum GpioReg : uint8_t { kMODER = 0, kOTYPER, kOSPEEDR, kPUPDR, kIDR, kODR, kBSRR, kLCKR, kAFRL, kAFRH, kBRR };
enum RccReg : uint8_t { kRccCR = 0, kRccICSCR, kRccCFGR, kRccCIR, kRccAHBRSTR, kRccAPB2RSTR, kRccAPB1RSTR,
                        kRccAHBENR, kRccAPB2ENR, kRccAPB1ENR, kRccAHBLPENR, kRccAPB2LPENR, kRccAPB1LPENR, kRccCSR };
} // namespace sim

// Stands in for one `__IO uint32_t` register.
struct SimReg {
  uint8_t block;
  uint8_t reg;

  constexpr SimReg(uint8_t b, uint8_t r) : block(b), reg(r) {}
  SimReg(const SimReg &) = default;

  operator uint32_t() const { return sim::regRead(block, reg); }

  SimReg &operator=(uint32_t value) { sim::regWrite(block, reg, value); return *this; }
  // Register-to-register copy transfers the value, not the proxy.
  SimReg &operator=(const SimReg &other) { return *this = static_cast<uint32_t>(other); }

  SimReg &operator|=(uint32_t v) { return *this = static_cast<uint32_t>(*this) | v; }
  SimReg &operator&=(uint32_t v) { return *this = static_cast<uint32_t>(*this) & v; }
  SimReg &operator^=(uint32_t v) { return *this = static_cast<uint32_t>(*this) ^ v; }
  SimReg &operator+=(uint32_t v) { return *this = static_cast<uint32_t>(*this) + v; }
  SimReg &operator-=(uint32_t v) { return *this = static_cast<uint32_t>(*this) - v; }
  SimReg &operator<<=(uint32_t v) { return *this = static_cast<uint32_t>(*this) << v; }
  SimReg &operator>>=(uint32_t v) { return *this = static_cast<uint32_t>(*this) >> v; }
};

struct GPIO_TypeDef {
  SimReg MODER, OTYPER, OSPEEDR, PUPDR, IDR, ODR, BSRR, LCKR;
  SimReg AFR[2];
  SimReg BRR;

  constexpr explicit GPIO_TypeDef(uint8_t b)
    : MODER(b, sim::kMODER), OTYPER(b, sim::kOTYPER), OSPEEDR(b, sim::kOSPEEDR), PUPDR(b, sim::kPUPDR),
      IDR(b, sim::kIDR), ODR(b, sim::kODR), BSRR(b, sim::kBSRR), LCKR(b, sim::kLCKR),
      AFR{ SimReg(b, sim::kAFRL), SimReg(b, sim::kAFRH) }, BRR(b, sim::kBRR) {}
};

struct RCC_TypeDef {
  SimReg CR, ICSCR, CFGR, CIR, AHBRSTR, APB2RSTR, APB1RSTR, AHBENR, APB2ENR, APB1ENR, AHBLPENR, APB2LPENR,
         APB1LPENR, CSR;

  constexpr RCC_TypeDef()
    : CR(sim::kBlockRcc, sim::kRccCR), ICSCR(sim::kBlockRcc, sim::kRccICSCR), CFGR(sim::kBlockRcc, sim::kRccCFGR),
      CIR(sim::kBlockRcc, sim::kRccCIR), AHBRSTR(sim::kBlockRcc, sim::kRccAHBRSTR),
      APB2RSTR(sim::kBlockRcc, sim::kRccAPB2RSTR), APB1RSTR(sim::kBlockRcc, sim::kRccAPB1RSTR),
      AHBENR(sim::kBlockRcc, sim::kRccAHBENR), APB2ENR(sim::kBlockRcc, sim::kRccAPB2ENR),
      APB1ENR(sim::kBlockRcc, sim::kRccAPB1ENR), AHBLPENR(sim::kBlockRcc, sim::kRccAHBLPENR),
      APB2LPENR(sim::kBlockRcc, sim::kRccAPB2LPENR), APB1LPENR(sim::kBlockRcc, sim::kRccAPB1LPENR),
      CSR(sim::kBlockRcc, sim::kRccCSR) {}
};

// Timers are only reachable through HardwareTimer / analogWrite, not through registers.
struct TIM_TypeDef {
  uint8_t index;
};

// Constant-initialised, so they are usable from constructors of global objects.
inline GPIO_TypeDef sim_gpio_a{ sim::kBlockGpioA };
inline GPIO_TypeDef sim_gpio_b{ sim::kBlockGpioB };
inline GPIO_TypeDef sim_gpio_c{ sim::kBlockGpioC };
inline GPIO_TypeDef sim_gpio_d{ sim::kBlockGpioD };
inline GPIO_TypeDef sim_gpio_e{ sim::kBlockGpioE };
inline GPIO_TypeDef sim_gpio_h{ sim::kBlockGpioH };
inline RCC_TypeDef sim_rcc{};
inline TIM_TypeDef sim_tim2{ 2 }, sim_tim3{ 3 }, sim_tim4{ 4 }, sim_tim5{ 5 }, sim_tim6{ 6 }, sim_tim7{ 7 },
       sim_tim9{ 9 }, sim_tim10{ 10 }, sim_tim11{ 11 };

#define GPIOA (&sim_gpio_a)
#define GPIOB (&sim_gpio_b)
#define GPIOC (&sim_gpio_c)
#define GPIOD (&sim_gpio_d)
#define GPIOE (&sim_gpio_e)
#define GPIOH (&sim_gpio_h)
#define RCC (&sim_rcc)

#define TIM2 (&sim_tim2)
#define TIM3 (&sim_tim3)
#define TIM4 (&sim_tim4)
#define TIM5 (&sim_tim5)
#define TIM6 (&sim_tim6)
#define TIM7 (&sim_tim7)
#define TIM9 (&sim_tim9)
#define TIM10 (&sim_tim10)
#define TIM11 (&sim_tim11)

#define RCC_AHBENR_GPIOAEN (1UL << 0)
#define RCC_AHBENR_GPIOBEN (1UL << 1)
#define RCC_AHBENR_GPIOCEN (1UL << 2)
#define RCC_AHBENR_GPIODEN (1UL << 3)
#define RCC_AHBENR_GPIOEEN (1UL << 4)
#define RCC_AHBENR_GPIOHEN (1UL << 5)

#endif
