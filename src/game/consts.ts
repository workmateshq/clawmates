/**
 * One claw machine, in metres, in the cabinet's own space: x across (0 = centre),
 * y up (0 = the arcade floor), z toward the player. A wide "big prize" style
 * machine: a prize bed about 140 × 80 cm, plushies 13-16 cm tall.
 */

/** inside of the glass box: half width (x) and half depth (z) */
export const HX = 1.2;
export const HZ = 0.42;
/** top of the prize bed (the felt the plushies sit on) */
export const BED_Y = 0.88;
/** top of the glass */
export const GLASS_TOP = 1.8;
/** where the gantries run, just under the roof */
export const GANTRY_Y = 1.72;
/** outside of the cabinet */
export const CAB_W = 2.52;
export const CAB_D = 1.0;
export const CAB_H = 1.88;

/**
 * Four lanes across the machine, one claw each, all over one shared pile. Each
 * lane has its own prize chute in the front of the bed (a hole behind a low
 * acrylic wall) and its own joystick, button and prize door. A plush that goes
 * down your chute is yours, whoever knocked it in.
 */
export const LANES = 4;
export const LANE_W = (HX * 2) / LANES;
export const laneX = (i: number) => -HX + LANE_W * (i + 0.5);
export const CHUTE_W = 0.26;
export const CHUTE_WALL_H = 0.1;
export const chute = (i: number) => ({ x0: laneX(i) - CHUTE_W / 2, x1: laneX(i) + CHUTE_W / 2, z0: HZ - CHUTE_W, z1: HZ });

/** open prongs reach this far from the cable, so the claw keeps this far off the glass */
export const REACH = 0.15;
export interface Travel { x0: number; x1: number; z0: number; z1: number }
/** a lane's claw stays in its lane (multiplayer) */
export const laneTravel = (i: number): Travel => ({ x0: laneX(i) - LANE_W / 2 + 0.06, x1: laneX(i) + LANE_W / 2 - 0.06, z0: -HZ + REACH, z1: HZ - REACH });
/** solo: one claw has the run of the whole machine */
export const SOLO_TRAVEL: Travel = { x0: -HX + REACH, x1: HX - REACH, z0: -HZ + REACH, z1: HZ - REACH };
/** where a claw waits and drops prizes: over its lane's chute */
export const home = (i: number) => ({ x: laneX(i), z: HZ - REACH });

/** gantry and winch speeds (m/s): about what a real machine does */
export const MOVE_SPEED = 0.24;
export const MOVE_ACCEL = 0.9;
export const DROP_SPEED = 0.24;
export const LIFT_SPEED = 0.17;
/** cable length at the top, and the lowest the claw goes (prong tips near the felt) */
export const CABLE_MIN = 0.06;

/** the claw head (hub) and its three prongs */
export const HUB_R = 0.05;
export const HUB_H = 0.08;
/** prong pivot radius, under the hub */
export const PIVOT_R = 0.038;
/** prong motor targets (radians outward); closed goes past the middle, so the motor keeps squeezing */
export const PRONG_OPEN = 0.72;
export const PRONG_CLOSED = -0.18;
export const PRONG_LIMITS: [number, number] = [-0.22, 0.8];

/**
 * Difficulty. The prongs are real motor-driven joints: GRIP is the most torque
 * (N·m) each one squeezes with while grabbing; at the top of the lift the
 * machine drops to HOLD of that (like real machines do), so a plush grabbed
 * off-centre slips out on the way to the chute and a good grab holds.
 */
export const GRIP = 0.2;
export const HOLD = 0.42;

/**
 * Solo: TRIES goes, AIM_TIME seconds to aim each. Multiplayer: a ROUND_TIME
 * race, as many goes as you can fit in; a grab that's under way at the buzzer
 * still finishes (and its prize counts).
 */
export const TRIES = 3;
export const AIM_TIME = 20;
export const ROUND_TIME = 120;

/** how many plushies a full machine holds */
export const PLUSH_COUNT = 76;

/** the camera stands where a player would, a little back from the glass */
export const CAMERA = { x: 0, y: 1.6, z: 1.95, lookY: 1.29, lookZ: -0.06 };

/** distance between neighbouring cabinet centres */
export const CAB_PITCH = 2.8;

/** the four players' colours (lane order), also each lane's neon */
export const PLAYER_COLOURS = [0xff6fb5, 0x3d8bff, 0xffb13d, 0x8a6bff];
/** neighbouring cabinets' neon */
export const ACCENTS = [0xff6fb5, 0x3d8bff, 0x8a6bff, 0x37e0a0, 0x2fd0ff, 0xffb13d];
/** cabinet paint, by slot: yours is mint, the neighbours other pastels */
export const PAINTS = [0x8fe5c9, 0xc4b2ff, 0xffb8d2, 0x9fd4ff, 0xffd59a, 0xb8f0a8];

/** collision groups: (membership << 16) | filter */
export const G_STATIC = 0x0001;
export const G_PLUSH = 0x0002;
export const G_CLAW = 0x0004;
export const groups = (member: number, filter: number) => (member << 16) | filter;
