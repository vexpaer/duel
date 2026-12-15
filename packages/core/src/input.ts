export const BUTTON = {
  JUMP: 1 << 0,
  CROUCH: 1 << 1,
  WALK: 1 << 2,
  SPRINT: 1 << 3,
  FIRE: 1 << 4,
  ALT_FIRE: 1 << 5,
  RELOAD: 1 << 6,
  USE: 1 << 7,
  INSPECT: 1 << 8,
  DROP: 1 << 9,
} as const;

export type WeaponSlotIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6;
// 0 = primary, 1 = secondary, 2 = knife, 3 = he/frag, 4 = flash, 5 = smoke, 6 = molotov

export interface UserCmd {
  seq: number;
  tick: number;
  /** Sub-tick fraction in [0, 1] for accurate shot lag compensation */
  subtick: number;
  yaw: number;
  pitch: number;
  /** -1 | 0 | 1 */
  forwardMove: number;
  /** -1 | 0 | 1 */
  sideMove: number;
  /** Bitmask of BUTTON flags */
  buttons: number;
  /** Requested weapon slot (255 = no change) */
  weaponSlot: number;
  /** Optional ability trigger slot (0 = none, 1..4 = ability slot) */
  abilityTrigger: number;
  /** True when a directional movement key had a rising edge this tick (Lurch / Tap-Strafe) */
  hasNewDirectionalPress: boolean;
}

export function createEmptyUserCmd(seq = 0, tick = 0): UserCmd {
  return {
    seq,
    tick,
    subtick: 0,
    yaw: 0,
    pitch: 0,
    forwardMove: 0,
    sideMove: 0,
    buttons: 0,
    weaponSlot: 255,
    abilityTrigger: 0,
    hasNewDirectionalPress: false,
  };
}

export function hasButton(cmd: UserCmd, flag: number): boolean {
  return (cmd.buttons & flag) !== 0;
}
