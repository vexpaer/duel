import type { Vec3 } from './math';
import type { HitboxZone, StanceKind } from './hitbox';
import type { MatchRuleset } from './ruleset';
import type { MaterialType, WorldMutation } from './worldTypes';

export type TeamId = 'T' | 'CT' | 'SPECTATOR' | 'FFA';

export type MatchPhase =
  | 'lobby'
  | 'warmup'
  | 'round_freeze'
  | 'round_active'
  | 'round_post'
  | 'post_match';

export type GrenadeKind = 'flashbang' | 'smoke' | 'hegrenade' | 'molotov';

export interface ActiveWeaponRuntime {
  weaponId: string;
  magAmmo: number;
  reserveAmmo: number;
  fireCooldown: number;
  reloadRemaining: number;
  reloadTotal: number;
  deployRemaining: number;
  deployTotal: number;
  scopeLevel: number; // 0 = unscoped, 1 = zoom1, 2 = zoom2
  silencerDetached: boolean;
  burstRemaining: number;
  burstTimer: number;
  burstModeEnabled: boolean;
  recoilShots: number;
  recoilPitchDeg: number;
  recoilYawDeg: number;
  recoilRecoveryTimer: number;
  inaccuracyFire: number;
  inaccuracyLand: number;
  shotSeq: number;
  inspectRemaining: number;
  meleeSwingCount: number;
  lastMeleeHeavy: boolean;
}

export interface GrenadeInventory {
  flashbang: number;
  smoke: number;
  hegrenade: number;
  molotov: number;
}

export interface PlayerState {
  id: number;
  name: string;
  team: TeamId;
  isBot: boolean;
  connected: boolean;
  ready: boolean;
  alive: boolean;

  pos: Vec3;
  vel: Vec3;
  yaw: number;
  pitch: number;
  cameraRollDeg: number;

  stance: StanceKind;
  onGround: boolean;
  onLadder: boolean;
  surfaceFriction: number;
  crouchRatio: number;
  crouchStamina: number;
  stamina: number;
  jumpHeldPrev: boolean;
  crouchHeldPrev: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;

  // Extended movement module states (parameterized for TF2 / Finals / OW2 / Val)
  isSprinting: boolean;
  sprintStamina: number;
  isSliding: boolean;
  slideTimer: number;
  slideBoostCooldown: number;
  extraJumpsRemaining: number;
  isWallrunning: boolean;
  wallrunTimer: number;
  wallAttachCooldown: number;
  wallNormal: Vec3;
  wallSide: number; // -1 left, +1 right
  lastWallNormal: Vec3 | null;
  lurchTimer: number;

  // Tagging & Aim Punch
  taggingRemaining: number;
  taggingDuration: number;
  taggedSpeedCap: number;
  aimPunchPitchDeg: number;
  aimPunchYawDeg: number;

  // Vitality & Economy
  hp: number;
  maxHp: number;
  armor: number;
  maxArmor: number;
  hasHelmet: boolean;
  lastDamagedTimeSec: number;
  flashBlindRemaining: number;
  flashBlindTotal: number;
  money: number;
  lossStreak: number;

  // Loadout
  activeSlot: number; // 0 primary, 1 secondary, 2 knife, 3-6 grenades
  previousSlot: number;
  primaryWeapon: ActiveWeaponRuntime | null;
  secondaryWeapon: ActiveWeaponRuntime | null;
  meleeWeapon: ActiveWeaponRuntime;
  grenades: GrenadeInventory;
  grenadePinPulled: boolean;
  grenadePullTime: number;
  grenadeThrowAnim: number;

  // Stats
  kills: number;
  deaths: number;
  assists: number;
  headshots: number;
  damageDealt: number;
  pingMs: number;
  lastProcessedInputSeq: number;
  bodyScale: number;
  activeSpeedMultiplier: number;
}

export interface GrenadeProjectileState {
  id: number;
  kind: GrenadeKind;
  ownerId: number;
  team: TeamId;
  pos: Vec3;
  vel: Vec3;
  fuseRemaining: number;
  settledTimer: number;
  bounces: number;
}

export interface SmokeVolumeState {
  id: number;
  ownerId: number;
  center: Vec3;
  radius: number;
  remainingSec: number;
  heClearedUntilTick: number;
  carvedHoles: Array<{ origin: Vec3; dir: Vec3; expiresAtTick: number }>;
}

export interface FireZoneState {
  id: number;
  ownerId: number;
  team: TeamId;
  center: Vec3;
  radius: number;
  remainingSec: number;
  ageSec: number;
}

export type SimEvent =
  | {
      type: 'shot';
      tick: number;
      playerId: number;
      weaponId: string;
      origin: Vec3;
      endPoint: Vec3;
      wallbang: boolean;
      silenced: boolean;
      impactNormal?: Vec3;
      impactMaterial?: MaterialType;
      throughSmoke?: boolean;
    }
  | {
      type: 'hit';
      tick: number;
      attackerId: number;
      victimId: number;
      weaponId: string;
      zone: HitboxZone;
      damage: number;
      armorDamage: number;
      wallbang: boolean;
      throughSmoke: boolean;
      point: Vec3;
      fatal: boolean;
    }
  | {
      type: 'kill';
      tick: number;
      attackerId: number;
      victimId: number;
      weaponId: string;
      headshot: boolean;
      wallbang: boolean;
      throughSmoke: boolean;
    }
  | {
      type: 'footstep';
      tick: number;
      playerId: number;
      pos: Vec3;
      material: MaterialType;
      volume: number;
    }
  | {
      type: 'reload';
      tick: number;
      playerId: number;
      weaponId: string;
    }
  | {
      type: 'shell_insert';
      tick: number;
      playerId: number;
      weaponId: string;
    }
  | {
      type: 'weapon_deploy';
      tick: number;
      playerId: number;
      weaponId: string;
    }
  | {
      type: 'silencer_toggle';
      tick: number;
      playerId: number;
      weaponId: string;
      detached: boolean;
    }
  | {
      type: 'melee_swing';
      tick: number;
      playerId: number;
      heavy: boolean;
      hit: boolean;
    }
  | {
      type: 'grenade_throw';
      tick: number;
      playerId: number;
      kind: GrenadeKind;
    }
  | {
      type: 'grenade_bounce';
      tick: number;
      kind: GrenadeKind;
      pos: Vec3;
    }
  | {
      type: 'flash_detonate';
      tick: number;
      pos: Vec3;
      ownerId: number;
    }
  | {
      type: 'smoke_deploy';
      tick: number;
      pos: Vec3;
      radius: number;
    }
  | {
      type: 'he_detonate';
      tick: number;
      pos: Vec3;
      radius: number;
    }
  | {
      type: 'molotov_detonate';
      tick: number;
      pos: Vec3;
      radius: number;
    }
  | {
      type: 'wall_break';
      tick: number;
      mutation: WorldMutation;
      pos: Vec3;
      material: MaterialType;
    }
  | {
      type: 'round_start';
      tick: number;
      roundNumber: number;
    }
  | {
      type: 'round_end';
      tick: number;
      roundNumber: number;
      winnerTeam: TeamId | 'DRAW';
      reason: 'elimination' | 'time' | 'halftime';
    };

export interface MatchState {
  matchId: string;
  matchSeed: number;
  tick: number;
  elapsedSec: number;
  phase: MatchPhase;
  phaseRemainingSec: number;
  roundNumber: number;
  scoreT: number;
  scoreCT: number;
  hostPlayerId: number;
  ruleset: MatchRuleset;
  players: PlayerState[];
  grenades: GrenadeProjectileState[];
  smokes: SmokeVolumeState[];
  fires: FireZoneState[];
}

export function createDefaultWeaponRuntime(
  weaponId: string,
  magSize: number,
  reserveSize: number,
): ActiveWeaponRuntime {
  return {
    weaponId,
    magAmmo: magSize,
    reserveAmmo: reserveSize,
    fireCooldown: 0,
    reloadRemaining: 0,
    reloadTotal: 0,
    deployRemaining: 0,
    deployTotal: 0,
    scopeLevel: 0,
    silencerDetached: false,
    burstRemaining: 0,
    burstTimer: 0,
    burstModeEnabled: false,
    recoilShots: 0,
    recoilPitchDeg: 0,
    recoilYawDeg: 0,
    recoilRecoveryTimer: 0,
    inaccuracyFire: 0,
    inaccuracyLand: 0,
    shotSeq: 0,
    inspectRemaining: 0,
    meleeSwingCount: 0,
    lastMeleeHeavy: false,
  };
}
