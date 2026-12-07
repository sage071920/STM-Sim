// Entry point of every simulated sketch: the same setup()/loop() cycle as main.cpp of the
// Arduino core.
#include "core.h"

#include <Arduino.h>

int main()
{
  sim::boot();
  setup();
  for (;;) {
    loop();
    sim::tick(sim::cost::kLoop);
  }
  return 0;
}
