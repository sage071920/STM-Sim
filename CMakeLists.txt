# CMake description of the simulator core and the sketches.
#
# The simulator itself does not use CMake (npm start compiles with clang++ directly).
# This file exists for IDEs: CLion gets code completion for Arduino.h and the libraries,
# and every sketch becomes a target that can be built and debugged natively with
# breakpoints (it then runs without the board UI; Serial output goes to the console).
cmake_minimum_required(VERSION 3.20)
project(STM_Sim LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS ON)
set(CMAKE_EXPORT_COMPILE_COMMANDS OFF)

if(NOT CMAKE_CXX_COMPILER_ID MATCHES "Clang")
  message(FATAL_ERROR "STM-Sim needs clang++ (the sketches are instrumented with -fsanitize-coverage).")
endif()

set(CORE_DIR ${CMAKE_SOURCE_DIR}/sim/core)

file(GLOB CORE_SOURCES CONFIGURE_DEPENDS
  ${CORE_DIR}/src/*.cpp
  ${CORE_DIR}/vendor/stm32duino/*.cpp
  ${CORE_DIR}/vendor/stm32duino/*.c
  ${CORE_DIR}/vendor/stm32duino/avr/*.c
  ${CORE_DIR}/libs/*/*.cpp)

add_library(simcore STATIC ${CORE_SOURCES})
target_include_directories(simcore PUBLIC
  ${CORE_DIR}/include
  ${CORE_DIR}/vendor/stm32duino
  ${CORE_DIR}/libs/PortOut
  ${CORE_DIR}/libs/PortIn)
# `char` is unsigned on the ARM target; sketches must see the same.
target_compile_options(simcore PUBLIC -funsigned-char)
target_compile_definitions(simcore PRIVATE SIM_CORE_BUILD)
target_compile_options(simcore PRIVATE -O2 -w)

file(GLOB SKETCH_DIRS CONFIGURE_DEPENDS ${CMAKE_SOURCE_DIR}/sketches/*)
foreach(SKETCH_DIR ${SKETCH_DIRS})
  if(IS_DIRECTORY ${SKETCH_DIR})
    file(GLOB_RECURSE SKETCH_SOURCES CONFIGURE_DEPENDS ${SKETCH_DIR}/*.cpp)
    if(SKETCH_SOURCES)
      get_filename_component(SKETCH_NAME ${SKETCH_DIR} NAME)
      string(REGEX REPLACE "[^A-Za-z0-9_]" "_" SKETCH_ID ${SKETCH_NAME})
      add_executable(sketch_${SKETCH_ID} ${SKETCH_SOURCES})
      target_include_directories(sketch_${SKETCH_ID} PRIVATE ${SKETCH_DIR})
      target_link_libraries(sketch_${SKETCH_ID} PRIVATE simcore)
      target_compile_definitions(sketch_${SKETCH_ID} PRIVATE
        _FORTIFY_SOURCE=0 ARDUINO=10819 ARDUINO_ARCH_STM32 ARDUINO_NUCLEO_L152RE STM32L1xx)
      target_compile_options(sketch_${SKETCH_ID} PRIVATE
        -O0 -g -fsanitize-coverage=trace-pc-guard -Wall -Wno-unused-variable -Wno-format)
    endif()
  endif()
endforeach()
