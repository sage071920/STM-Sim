// Serial port of the NUCLEO-L152RE (USART2 on PA2/PA3, wired to the ST-Link USB port).
#ifndef SIM_HARDWARESERIAL_H
#define SIM_HARDWARESERIAL_H

#include <stdint.h>
#include "Stream.h"

#define SERIAL_8N1 0x06
#define SERIAL_TX_BUFFER_SIZE 64
#define SERIAL_RX_BUFFER_SIZE 64

class HardwareSerial : public Stream {
  public:
    // Only the instance returned by sim_serial() is connected to the serial monitor.
    explicit HardwareSerial(bool connectedToMonitor = false) : _connected(connectedToMonitor) {}
    HardwareSerial(uint32_t /*rx*/, uint32_t /*tx*/) : _connected(false) {}

    void begin(unsigned long baud) { begin(baud, SERIAL_8N1); }
    void begin(unsigned long baud, uint8_t config);
    void end();

    int available() override;
    int peek() override;
    int read() override;
    int availableForWrite() override;
    void flush() override;
    size_t write(uint8_t c) override;
    using Print::write;

    operator bool() { return true; }

  private:
    bool _connected;
};

HardwareSerial &sim_serial();

// A macro (like the `#define Serial SerialX` of the real core) so that the object exists
// even when constructors of global objects print before main() runs.
#define Serial (sim_serial())

#endif
