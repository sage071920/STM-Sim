// Static artwork of the Base-Shield V1.1, laid out like the reference photo. The live and
// interactive parts (LEDs, display, switches, ...) are separate modules placed on top.
import { circle, dipIc, electrolytic, goldSocket, group, header, label, mountingHole, rect, resistor, transistor } from './art.ts';

export const SHIELD = { x: 30, y: 20, width: 815, height: 502 } as const;

function pcb(): SVGElement[] {
  const { x, y, width, height } = SHIELD;
  return [
    rect(x, y, width, height, 'pcb', 5),
    rect(x + 3, y + 3, width - 6, height - 6, 'pcb-edge', 4),
    mountingHole(36, 95, 7),
    mountingHole(828, 34, 5),
    mountingHole(828, 508, 5),
  ];
}

/** Infrared LED, receiver sockets and radio module sockets on the left edge (not simulated). */
function leftEdgeConnectors(): SVGElement[] {
  return [
    group(
      'part-ir',
      rect(18, 28, 46, 30, 'header-body', 2),
      circle(84, 26, 9, 'ir-led'),
      circle(84, 26, 5, 'ir-led-core'),
      transistor(86, 46),
      label(98, 24, 'IR_LED10', 'silk silk--small', { size: 5.5 }),
    ),
    electrolytic(82, 86, 17),
    header(48, 107, 3, 1, 8.5, true),
    label(20, 122, 'IR Empf.', 'silk silk--small', { size: 6.5 }),
    header(22, 127, 2, 4, 11.5, true),
    label(76, 190, 'JP15', 'silk', { rotate: -90, size: 7 }),
    label(26, 204, 'Wifi', 'silk', { rotate: -90, size: 9 }),
    rect(72, 217, 66, 26, 'header-body', 1.5),
    rect(100, 221, 16, 18, 'jumper'),
    rect(119, 221, 16, 18, 'jumper'),
    label(74, 214, 'EXT PWR', 'silk', { size: 7 }),
    label(26, 262, 'LAN', 'silk', { rotate: -90, size: 9 }),
    header(12, 270, 3, 5, 12.5, true),
    header(70, 252, 2, 7, 12, true),
    label(118, 300, 'PWR_SELECT', 'silk silk--small', { rotate: -90, size: 6 }),
  ];
}

/** Gold sockets of the high-current outputs PC0..PC7 and of PC8..PC15. */
function sockets(): SVGElement[] {
  const highCurrent: readonly (readonly [number, number, string, number, number])[] = [
    [122, 42, 'PC2', 24, -6],
    [167, 42, 'PC1', 0, -13],
    [198, 42, 'PC0', 0, -13],
    [122, 72, 'PC3', 26, 3],
    [122, 105, 'PC4', -25, 12],
    [122, 137, 'PC5', -25, 6],
    [122, 169, 'PC6', -25, 6],
    [120, 201, 'PC7', -25, 6],
  ];
  const upper: readonly (readonly [number, number, string, number, number])[] = [
    [369, 157, 'PC8', -22, 3],
    [420, 157, 'PC9', -22, 3],
    [345, 181, 'PC10', -19, 18],
    [395, 181, 'PC11', 25, 3],
    [369, 206, 'PC12', 0, 19],
    [420, 206, 'PC13', -24, 3],
    [345, 232, 'PC14', 22, 9],
    [395, 232, 'PC15', 25, 3],
  ];
  return [...highCurrent, ...upper].map(([x, y, name, dx, dy]) => goldSocket(x, y, name, dx, dy));
}

/** Driver ICs, jumper headers and passive parts in the middle of the shield. */
function middle(): SVGElement[] {
  const parts: SVGElement[] = [
    header(150, 75, 2, 9, 6.6, true),
    header(180, 82, 1, 8, 6.6, false),
    label(203, 110, 'JP10', 'silk', { rotate: -90, size: 7 }),
    header(150, 142, 2, 9, 6.6, true),
    header(180, 148, 1, 8, 6.6, false),
    label(203, 178, 'JP12', 'silk', { rotate: -90, size: 7 }),
    dipIc(212, 148, 106, 40, 9),
    dipIc(212, 220, 106, 40, 9),
    transistor(249, 104),
    transistor(287, 104),
    label(222, 108, 'Q3', 'silk silk--small', { size: 5.5 }),
    label(298, 108, 'Q4', 'silk silk--small', { size: 5.5 }),
    resistor(222, 128, 36),
    resistor(270, 128, 36),
    electrolytic(169, 265, 15),
  ];
  // series resistors of the segments (R43..) and of the LEDs (R32..)
  for (let row = 0; row < 8; row++) {
    const y = 34 + row * 12.3;
    parts.push(resistor(338, y, 44), resistor(390, y, 44));
  }
  // resistor column between the gold sockets and the pin headers
  for (let row = 0; row < 14; row++) {
    parts.push(resistor(454, 150 + row * 13.4, 40));
  }
  return parts;
}

/** Pin headers that carry all GPIOs next to the Nucleo, and the supply headers on top. */
function gpioHeaders(): SVGElement[] {
  return [
    header(500, 40, 1, 31, 6.6, false),
    label(516, 150, 'JP6 GPIOC', 'silk silk--small', { rotate: 90, size: 6 }),
    header(500, 250, 1, 16, 6.6, false),
    label(516, 290, 'JP5 GPIOB', 'silk silk--small', { rotate: 90, size: 6 }),
    header(552, 468, 34, 1, 6.6, true),
    label(520, 474, 'GPIOA', 'silk silk--small', { size: 6 }),
    goldSocket(596, 42, 'GND', 0, -13),
    header(618, 30, 5, 2, 6.6, false),
    goldSocket(693, 40, '5V', 0, -13),
    header(722, 46, 6, 1, 7, true),
    header(790, 46, 6, 1, 7, true),
    label(736, 40, 'JP26 5V', 'silk silk--small', { size: 6 }),
    label(800, 40, 'JP25 3,3V', 'silk silk--small', { size: 6 }),
    electrolytic(706, 60, 8),
    circle(676, 62, 5, 'tantalum'),
  ];
}

/** Sensor socket in the lower right corner. */
function sensorConnectors(): SVGElement[] {
  return [
    header(754, 490, 7, 1, 11.5, true),
    header(768, 506, 5, 1, 11.5, true),
    label(790, 486, 'Sensoren', 'silk', { size: 8 }),
    label(742, 486, 'JP14', 'silk silk--small', { size: 6 }),
  ];
}

export function buildShield(): SVGGElement {
  return group(
    'shield',
    ...pcb(),
    ...leftEdgeConnectors(),
    ...sockets(),
    ...middle(),
    ...gpioHeaders(),
    ...sensorConnectors(),
  );
}
