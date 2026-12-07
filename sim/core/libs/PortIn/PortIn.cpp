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

#include "PortIn.h"

PortIn::PortIn(PortName port, u_int16_t mask) 
{
    _port = port;

    uint32_t mask_moder = 0x00000000;

    for (int i = 15; i >= 0; i--) 
    {
        uint8_t bit = (mask >> i) & 1;

        mask_moder <<= 2;
        
        if (bit == 1)   { mask_moder |= 0b00; } 
        else            { mask_moder |= 0b01; }
    }

    switch(_port)
    {
        case PortA: RCC->AHBENR |= (1<<0);      // Enable the GPIOA clock
                    GPIOA->MODER = mask_moder;  // Set PortBits to input         
                    break;  
        case PortB: RCC->AHBENR |= (1<<1);      // Enable the GPIOB clock
                    GPIOB->MODER = mask_moder;  // Set PortBits to output           
                    break;
        case PortC: RCC->AHBENR |= (1<<2);      // Enable the GPIOC clock
                    GPIOC->MODER = mask_moder;  // Set PortBits to output
                    break;
    }
}

void PortIn::mode(PinMode mode)
{
    switch(_port)
    {
        case PortA: GPIOA->PUPDR = mode == PullDown ? 0xaaaa : 0x5555; break; 
        case PortB: GPIOB->PUPDR = mode == PullDown ? 0xaaaa : 0x5555; break;
        case PortC: GPIOC->PUPDR = mode == PullDown ? 0xaaaa : 0x5555; break;    
    }    
}

int PortIn::read()
{
    switch(_port)
    {
        case PortA: return GPIOA->IDR;
        case PortB: return GPIOB->IDR;
        case PortC: return GPIOC->IDR;
    }
    return 0;
}