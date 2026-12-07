/* mbed Microcontroller Library
 * Copyright (c) 2006-2019 ARM Limited
 * SPDX-License-Identifier: Apache-2.0
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

 //Angepasst für Arduino-Framework (RBS)
 
#ifndef PORTIN_H
#define PORTIN_H

#include <Arduino.h>
#include <PortNames.h>

enum PinMode
{
    PullUp = 0,
    PullDown = 1
};

class PortIn 
{
public:


    /** Create a PortIn, connected to the specified port
     *
     *  @param port Port to connect to (
     *  @param mask Bitmask defines which port pins should be an input (0 - ignore, 1 - include)
        */
    PortIn(PortName port, u_int16_t mask = 0xffff);

    /** Read the value input to the port
     *
     *  @returns
     *    An integer with each bit corresponding to the associated pin value
     */
    int read();

    /** Set the input pin mode
     *
     *  @param mode PullUp, PullDown
     */
    void mode(PinMode mode);

    /** A shorthand for read()
     */
    operator int()
    {
        return read();
    }

private:
    PortName _port;
};

#endif


