import {
  clamp,
  lengthXZ,
  type ActiveWeaponRuntime,
  type MatchRuleset,
  type PlayerState,
  type Xoshiro128,
} from '@duel/core';
import type { ISpreadModule, SpreadSpec, WeaponDefinition } from './interfaces';

const SV_JUMP_IMPULSE_SI = 7.6706;

/**
 * CS2 exact inaccuracy model:
 * - Accurate horizontal speed deadzone <= 34% of weapon maxMoveSpeed
 * - Standing / Crouching / Moving / Jumping / Landing / Firing inaccuracy sum
 * - Exponential recovery decay based on standing/crouching recoveryTime
 */
export class CSInaccuracyModel implements ISpreadModule {
  readonly kind = 'cs_inaccuracy' as const;
  readonly spec: SpreadSpec;

  constructor(spec: SpreadSpec) {
    this.spec = spec;
  }

  computeTotalSpreadRad(
    player: PlayerState,
    runtime: ActiveWeaponRuntime,
    weapon: WeaponDefinition,
    ruleset: MatchRuleset,
  ): number {
    const gunplay = ruleset.arsenal.gunplay;
    const isScoped = runtime.scopeLevel > 0;
    const isCrouching = player.stance !== 'standing';

    const baseStand =
      isScoped && weapon.altFire.inaccuracyAltStand !== undefined
        ? weapon.altFire.inaccuracyAltStand
        : this.spec.inaccuracyStand;

    const baseInacc = isCrouching
      ? this.spec.inaccuracyCrouch * (1 - gunplay.crouchAccuracyBonus * 0.25)
      : baseStand;

    const deadzoneRatio =
      gunplay.accurateSpeedRatioOverride === 'per_weapon'
        ? this.spec.accurateSpeedRatio
        : gunplay.accurateSpeedRatioOverride;

    const maxSpd = isScoped && weapon.altFire.scopedMoveSpeed
      ? weapon.altFire.scopedMoveSpeed
      : weapon.maxMoveSpeed;

    const speed = lengthXZ(player.vel);
    const speedRatio = maxSpd > 0 ? speed / maxSpd : 0;

    let moveInacc = 0;
    if (!player.onGround) {
      const airScale = gunplay.airInaccuracyScale;
      moveInacc =
        (this.spec.inaccuracyJump +
          this.spec.inaccuracyJumpAlt * Math.min(1.5, Math.abs(player.vel.y) / SV_JUMP_IMPULSE_SI)) *
        airScale;
    } else if (speedRatio > deadzoneRatio) {
      const t = clamp((speedRatio - deadzoneRatio) / Math.max(0.05, 0.95 - deadzoneRatio), 0, 1);
      moveInacc = this.spec.inaccuracyMove * Math.pow(t, 0.25) * gunplay.moveInaccuracyScale;
    }

    const slidePenalty = player.isSliding ? ruleset.movement.slide.spreadScale : 1.0;

    const totalMilliRad =
      (this.spec.baseSpread + baseInacc + runtime.inaccuracyFire + runtime.inaccuracyLand + moveInacc) *
      gunplay.spreadScale *
      slidePenalty;

    return Math.max(0, totalMilliRad * 0.001);
  }

  sampleSpreadOffsetsRad(
    totalSpreadRad: number,
    rng: Xoshiro128,
  ): { pitchRad: number; yawRad: number } {
    if (totalSpreadRad <= 1e-7) return { pitchRad: 0, yawRad: 0 };
    // Weighted two-sample circular distribution matching CS2 dense core + edge spread
    const r = (rng.nextFloat() * 0.5 + rng.nextFloat() * 0.5) * totalSpreadRad;
    const theta = rng.nextFloat() * Math.PI * 2;
    return {
      pitchRad: Math.sin(theta) * r,
      yawRad: Math.cos(theta) * r,
    };
  }

  onShot(runtime: ActiveWeaponRuntime, _player: PlayerState): void {
    const add = runtime.scopeLevel > 0 && this.spec.inaccuracyAlt !== undefined
      ? this.spec.inaccuracyAlt
      : this.spec.inaccuracyFire;
    runtime.inaccuracyFire = Math.min(180, runtime.inaccuracyFire + add);
  }

  onTick(runtime: ActiveWeaponRuntime, player: PlayerState, dt: number): void {
    const recTime =
      player.stance !== 'standing' ? this.spec.recoveryTimeCrouch : this.spec.recoveryTimeStand;
    const decay = Math.pow(0.1, dt / Math.max(0.05, recTime));
    runtime.inaccuracyFire *= decay;
    runtime.inaccuracyLand *= decay;
    if (runtime.inaccuracyFire < 0.001) runtime.inaccuracyFire = 0;
    if (runtime.inaccuracyLand < 0.001) runtime.inaccuracyLand = 0;
  }
}

export class ZeroSpread implements ISpreadModule {
  readonly kind = 'zero' as const;
  readonly spec: SpreadSpec = {
    inaccuracyStand: 0,
    inaccuracyCrouch: 0,
    inaccuracyMove: 0,
    inaccuracyJump: 0,
    inaccuracyJumpAlt: 0,
    inaccuracyLand: 0,
    inaccuracyFire: 0,
    baseSpread: 0,
    accurateSpeedRatio: 1,
    recoveryTimeStand: 0.1,
    recoveryTimeCrouch: 0.1,
  };
  computeTotalSpreadRad(): number {
    return 0;
  }
  sampleSpreadOffsetsRad(): { pitchRad: number; yawRad: number } {
    return { pitchRad: 0, yawRad: 0 };
  }
  onShot(): void {}
  onTick(): void {}
}
