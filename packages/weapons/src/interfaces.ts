import type {
  ActiveWeaponRuntime,
  HitboxZone,
  IWorldQuery,
  MatchRuleset,
  PlayerState,
  Vec3,
  Xoshiro128,
} from '@duel/core';

export type WeaponCategory =
  | 'rifle'
  | 'smg'
  | 'sniper'
  | 'dmr'
  | 'shotgun'
  | 'lmg'
  | 'pistol'
  | 'bow_thrown'
  | 'projectile_launcher'
  | 'beam'
  | 'melee_heavy'
  | 'melee'
  | 'shield_deflect';

export type WeaponSlotCategory = 'primary' | 'secondary' | 'melee';

export interface IFireTrigger {
  readonly kind: 'full_auto' | 'semi_auto' | 'burst' | 'charge_release' | 'combo_melee' | 'custom';
  rpm: number;
  burstCount?: number;
  burstDelaySec?: number;
  chargeDurationSec?: number;
}

export interface IBallisticsModule {
  readonly kind:
    | 'hitscan_penetration'
    | 'fat_ray_hitscan'
    | 'gravity_projectile'
    | 'explosive_projectile'
    | 'continuous_beam'
    | 'swept_arc_melee';
  maxRangeMeters: number;
  penetrationPower: number;
  pelletCount?: number;
  pelletSpreadRad?: number;
  projectileSpeed?: number;
  projectileGravity?: number;
  rayRadius?: number;
  meleePrimaryRangeMeters?: number;
  meleeAltRangeMeters?: number;
}

export interface RecoilStepResult {
  pitchDeg: number;
  yawDeg: number;
  aimPunchPitchDeg: number;
  aimPunchYawDeg: number;
}

export interface IRecoilModule {
  readonly kind: 'fixed_pattern' | 'seeded_sway' | 'linear_vertical' | 'alternating_horiz' | 'none';
  recoveryTimeSec: number;
  onShot(runtime: ActiveWeaponRuntime, rng: Xoshiro128, scale: number): RecoilStepResult;
  onTickRecovery(runtime: ActiveWeaponRuntime, dt: number): void;
}

export interface SpreadSpec {
  inaccuracyStand: number;
  inaccuracyCrouch: number;
  inaccuracyMove: number;
  inaccuracyJump: number;
  inaccuracyJumpAlt: number;
  inaccuracyLand: number;
  inaccuracyFire: number;
  inaccuracyAlt?: number;
  baseSpread: number;
  accurateSpeedRatio: number;
  recoveryTimeStand: number;
  recoveryTimeCrouch: number;
}

export interface ISpreadModule {
  readonly kind: 'cs_inaccuracy' | 'val_deadzone' | 'zero' | 'cone';
  spec: SpreadSpec;
  computeTotalSpreadRad(
    player: PlayerState,
    runtime: ActiveWeaponRuntime,
    weapon: WeaponDefinition,
    ruleset: MatchRuleset,
  ): number;
  sampleSpreadOffsetsRad(
    totalSpreadRad: number,
    rng: Xoshiro128,
  ): { pitchRad: number; yawRad: number };
  onShot(runtime: ActiveWeaponRuntime, player: PlayerState): void;
  onTick(runtime: ActiveWeaponRuntime, player: PlayerState, dt: number): void;
}

export interface IAltFireModule {
  readonly kind:
    | 'none'
    | 'dual_scope'
    | 'ads_zoom'
    | 'burst_toggle'
    | 'silencer_toggle'
    | 'heavy_stab'
    | 'charge_lunge'
    | 'shield_deflect';
  scopeFovLevels?: number[]; // Horizontal 4:3/deg equivalent or scale targets
  adsFov?: number;
  scopedMoveSpeed?: number;
  inaccuracyAltStand?: number;
}

export interface IReloadModule {
  readonly kind: 'magazine' | 'single_shell' | 'infinite_no_reload';
  magazineSize: number;
  reserveMax: number;
  reloadTimeSec: number;
}

export interface IImpactPolicy {
  readonly kind: 'wallbang_penetration' | 'structural_breach' | 'no_penetration';
  wallDamageScale: number;
  destructibleDamageMultiplier: number;
}

export interface WeaponDamageSpec {
  baseDamage: number;
  armorPenetration: number; // 0..1
  rangeModifierPer500u: number; // e.g. 0.98
  headshotMultiplier: number; // 4.0 default CS2, 3.9 Deagle
  stomachMultiplier: number; // 1.25 CS2
  legMultiplier: number; // 0.75 CS2
  taggingPower: number; // 0..1
  aimPunchUnarmored: number;
  meleePrimaryDmg?: number;
  meleeChainDmg?: number;
  meleeAltDmg?: number;
  meleeBackstabDmg?: number;
}

export interface WeaponDefinition {
  id: string;
  name: string;
  shortName: string;
  slotCategory: WeaponSlotCategory;
  category: WeaponCategory;
  price: number;
  killReward: number;
  maxMoveSpeed: number; // SI m/s
  deployTimeSec: number;
  silenced?: boolean;

  trigger: IFireTrigger;
  ballistics: IBallisticsModule;
  recoil: IRecoilModule;
  spread: ISpreadModule;
  altFire: IAltFireModule;
  reload: IReloadModule;
  impactPolicy: IImpactPolicy;
  damage: WeaponDamageSpec;

  /** Extensible hook for arbitrary bespoke weapons (bows, beams, etc.) */
  customShootHook?: (ctx: {
    player: PlayerState;
    runtime: ActiveWeaponRuntime;
    world: IWorldQuery;
    origin: Vec3;
    dir: Vec3;
  }) => void;
}

export interface HitDamageBreakdown {
  hpDamage: number;
  armorDamage: number;
  zone: HitboxZone;
}

export class WeaponRegistry {
  private weapons = new Map<string, WeaponDefinition>();

  register(def: WeaponDefinition): void {
    this.weapons.set(def.id, def);
  }

  get(id: string): WeaponDefinition | undefined {
    return this.weapons.get(id);
  }

  getOrThrow(id: string): WeaponDefinition {
    const def = this.weapons.get(id);
    if (!def) throw new Error(`Unknown weapon id: ${id}`);
    return def;
  }

  listAll(): WeaponDefinition[] {
    return Array.from(this.weapons.values());
  }

  listByCategory(cat: WeaponCategory): WeaponDefinition[] {
    return this.listAll().filter((w) => w.category === cat);
  }
}

export const weaponRegistry = new WeaponRegistry();
