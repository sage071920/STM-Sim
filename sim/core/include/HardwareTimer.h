// HardwareTimer of the STM32duino core (libraries/SrcWrapper/inc/HardwareTimer.h),
// backed by the simulator's timer model. Timer clock is 32 MHz like on the NUCLEO-L152RE.
#ifndef SIM_HARDWARETIMER_H
#define SIM_HARDWARETIMER_H

#include <stdint.h>
#include <functional>
#include "pins_nucleo_l152re.h"
#include "stm32_regs.h"

#define TIMER_CHANNELS 4

typedef enum {
  TIMER_OUTPUT_DISABLED,
  TIMER_OUTPUT_COMPARE_ACTIVE,
  TIMER_OUTPUT_COMPARE_INACTIVE,
  TIMER_OUTPUT_COMPARE_TOGGLE,
  TIMER_OUTPUT_COMPARE_PWM1,
  TIMER_OUTPUT_COMPARE_PWM2,
  TIMER_OUTPUT_COMPARE_FORCED_ACTIVE,
  TIMER_OUTPUT_COMPARE_FORCED_INACTIVE,
  TIMER_INPUT_CAPTURE_RISING,
  TIMER_INPUT_CAPTURE_FALLING,
  TIMER_INPUT_CAPTURE_BOTHEDGE,
  TIMER_INPUT_FREQ_DUTY_MEASUREMENT,
  TIMER_NOT_USED = 0xFFFF
} TimerModes_t;

#define TIMER_DISABLED TIMER_OUTPUT_DISABLED
#define TIMER_OUTPUT_COMPARE TIMER_OUTPUT_DISABLED

typedef enum {
  TICK_FORMAT, // default
  MICROSEC_FORMAT,
  HERTZ_FORMAT,
} TimerFormat_t;

typedef enum {
  RESOLUTION_1B_COMPARE_FORMAT = 1,
  RESOLUTION_2B_COMPARE_FORMAT,
  RESOLUTION_3B_COMPARE_FORMAT,
  RESOLUTION_4B_COMPARE_FORMAT,
  RESOLUTION_5B_COMPARE_FORMAT,
  RESOLUTION_6B_COMPARE_FORMAT,
  RESOLUTION_7B_COMPARE_FORMAT,
  RESOLUTION_8B_COMPARE_FORMAT,
  RESOLUTION_9B_COMPARE_FORMAT,
  RESOLUTION_10B_COMPARE_FORMAT,
  RESOLUTION_11B_COMPARE_FORMAT,
  RESOLUTION_12B_COMPARE_FORMAT,
  RESOLUTION_13B_COMPARE_FORMAT,
  RESOLUTION_14B_COMPARE_FORMAT,
  RESOLUTION_15B_COMPARE_FORMAT,
  RESOLUTION_16B_COMPARE_FORMAT,
  TICK_COMPARE_FORMAT = 0x80, // default
  MICROSEC_COMPARE_FORMAT,
  HERTZ_COMPARE_FORMAT,
  PERCENT_COMPARE_FORMAT,
} TimerCompareFormat_t;

typedef enum { FILTER_NONE = 0 } ChannelInputFilter_t;

using callback_function_t = std::function<void(void)>;

class HardwareTimer {
  public:
    HardwareTimer();
    explicit HardwareTimer(TIM_TypeDef *instance);
    void setup(TIM_TypeDef *instance);

    void pause(void);
    void pauseChannel(uint32_t channel);
    void resume(void);
    void resumeChannel(uint32_t channel);

    void setPrescaleFactor(uint32_t prescaler);
    uint32_t getPrescaleFactor();

    void setOverflow(uint32_t val, TimerFormat_t format = TICK_FORMAT);
    uint32_t getOverflow(TimerFormat_t format = TICK_FORMAT);

    void setPWM(uint32_t channel, PinName pin, uint32_t frequency, uint32_t dutycycle,
                callback_function_t PeriodCallback = nullptr, callback_function_t CompareCallback = nullptr);
    void setPWM(uint32_t channel, uint32_t pin, uint32_t frequency, uint32_t dutycycle,
                callback_function_t PeriodCallback = nullptr, callback_function_t CompareCallback = nullptr);

    void setCount(uint32_t val, TimerFormat_t format = TICK_FORMAT);
    uint32_t getCount(TimerFormat_t format = TICK_FORMAT);

    void setMode(uint32_t channel, TimerModes_t mode, PinName pin = NC, ChannelInputFilter_t filter = FILTER_NONE);
    void setMode(uint32_t channel, TimerModes_t mode, uint32_t pin, ChannelInputFilter_t filter = FILTER_NONE);
    TimerModes_t getMode(uint32_t channel);

    void setPreloadEnable(bool value);

    uint32_t getCaptureCompare(uint32_t channel, TimerCompareFormat_t format = TICK_COMPARE_FORMAT);
    void setCaptureCompare(uint32_t channel, uint32_t compare, TimerCompareFormat_t format = TICK_COMPARE_FORMAT);

    void setInterruptPriority(uint32_t preemptPriority, uint32_t subPriority);

    void attachInterrupt(callback_function_t callback);
    void detachInterrupt();
    bool hasInterrupt();

    void attachInterrupt(uint32_t channel, callback_function_t callback);
    void detachInterrupt(uint32_t channel);
    bool hasInterrupt(uint32_t channel);

    void timerHandleDeinit();
    void refresh(void);
    uint32_t getTimerClkFreq();

    bool isRunning();
    bool isRunningChannel(uint32_t channel);

  private:
    int _index = -1;
};

#endif
