// Port names as in the STM32duino core (libraries/SrcWrapper/inc/PortNames.h).
#ifndef SIM_PORTNAMES_H
#define SIM_PORTNAMES_H

typedef enum {
  FirstPort = 0x00,
  PortA = FirstPort,
  PortB,
  PortC,
  PortD,
  PortE,
  PortH,
  PortZ,
  LastPort = PortZ - 1
} PortName;

#endif
