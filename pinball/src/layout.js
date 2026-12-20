/**
 * Shared table geometry for NEON Pinball (ORBIT ARCADE cabinet 02).
 * World space: X runs across the table, Z runs from the top (-Z) to the drain (+Z).
 */

export const FIXED = 1 / 180;
export const GRAVITY = 6.8;
export const MAX_SPEED = 27.5;
export const BALL_R = 0.28;

export const OUTER_X = 4.7;
export const INNER_R = 3.55;
export const ARC_CZ = -4.7;
export const LANE_BOTTOM_Z = 9.85;
export const DRAIN_Z = 10.42;
export const LANE_X = (INNER_R + OUTER_X) / 2;
export const READY_Z = 9.25;
export const WALL_R = 0.10;
export const ARC_R = 0.11;

export const FLIPPER_REST = 0.38;
export const FLIPPER_ACTIVE = -0.62;
export const FLIPPER_LENGTH = 1.6;
export const FLIPPER_PIVOT_Z = 6.9;
export const FLIPPER_LEFT_X = -2.48;
export const FLIPPER_RIGHT_X = 1.38;

export const BALL_SAVE_TIME = 8;
export const TARGET_Z = -1.1;
export const TARGET_HALF = 0.43;
export const TARGET_CENTERS = [-2.65, -1.25, 0.15, 1.55];
export const LANE_Z = -2.55;

export const SPINNER_X = -0.5;
export const SPINNER_Z = 1.72;
export const KICK_PAD = { x: -4.27, z: 8.65 };

export const BUMPER_DEFS = [
  { x: -1.8, z: -5.7, color: 0x57eaff, colorClass: 'cyan', label: 'CYAN' },
  { x: 0.8, z: -5.7, color: 0xff5ddb, colorClass: 'pink', label: 'PINK' },
  { x: -0.5, z: -3.95, color: 0xffd968, colorClass: 'gold', label: 'GOLD' },
];

export const SLING_DEFS = [
  {
    id: 0,
    side: -1,
    color: 0x5feaff,
    pts: [[-3.66, 3.15], [-2.55, 4.55], [-2.75, 5.55], [-3.72, 5.35]],
    cx: -3.17,
    cz: 4.55,
  },
  {
    id: 1,
    side: 1,
    color: 0xff62d8,
    pts: [[2.56, 3.15], [1.45, 4.55], [1.65, 5.55], [2.62, 5.35]],
    cx: 2.07,
    cz: 4.55,
  },
];

export const LANE_LETTERS = ['N', 'E', 'O', 'N'];

export const POST_DEFS = [
  { x: -3.55, z: -3.45, color: 0x5feaff },
  { x: 2.45, z: -3.45, color: 0xff5ddb },
  { x: -3.55, z: 0.35, color: 0x9a7cff },
  { x: 2.45, z: 0.35, color: 0xffd968 },
];

export const PLAYFIELD_TEXTURE = {
  width: 10.4,
  height: 20.8,
  xMin: -5.2,
  zMin: -9.85,
  scale: 1024 / 10.4,
};

export function arcPoint(radius, theta) {
  return {
    x: radius * Math.cos(theta),
    z: ARC_CZ - radius * Math.sin(theta),
  };
}
