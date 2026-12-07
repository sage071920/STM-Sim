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

#ifndef _PORTOUT_H
#define _PORTOUT_H

#include <Arduino.h>
#include <PortNames.h>

class PortOut 
{
public:

    /** Create a PortOut, connected to the specified port
     *
     *  @param port Port to connect to 
     *  @param mask Bitmask defines which port pins are an output (0 - ignore, 1 - include)
     */
    PortOut(PortName port, u_int16_t mask = 0xFFFF);

    /** Write the value to the output port
     *
     *  @param value An integer specifying a bit to write for every corresponding PortOut pin
     */
    void write(int value);

    /** A shorthand for write()
     * \sa PortOut::write()
     */
    PortOut &operator= (int value)
    {
        write(value);
        return *this;
    }

private:
    PortName _port;
};

#endif