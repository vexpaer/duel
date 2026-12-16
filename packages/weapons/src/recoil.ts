import type { ActiveWeaponRuntime, Xoshiro128 } from '@duel/core';
import type { IRecoilModule, RecoilStepResult } from './interfaces';

export interface RecoilPoint {
  pitchDeg: number;
  yawDeg: number;
}

/**
 * CS2 deterministic fixed 2D recoil pattern lookup table.
 * Matches docs/research_cs2.md:
 * - Visual aimPunch = pattern * 0.5
 * - Actual bullet recoil offset = pattern (2x aimPunch)
 */
export class FixedPatternRecoil implements IRecoilModule {
  readonly kind = 'fixed_pattern' as const;
  readonly recoveryTimeSec: number;
  readonly pattern: readonly RecoilPoint[];
  readonly punchVisualRatio: number;

  constructor(
    pattern: readonly RecoilPoint[],
    recoveryTimeSec = 0.34,
    punchVisualRatio = 0.5,
  ) {
    this.pattern = pattern;
    this.recoveryTimeSec = recoveryTimeSec;
    this.punchVisualRatio = punchVisualRatio;
  }

  onShot(runtime: ActiveWeaponRuntime, _rng: Xoshiro128, scale: number): RecoilStepResult {
    const idx = Math.min(runtime.recoilShots, this.pattern.length - 1);
    const pt = this.pattern[idx];
    runtime.recoilShots++;
    runtime.recoilPitchDeg = pt.pitchDeg * scale;
    runtime.recoilYawDeg = pt.yawDeg * scale;
    runtime.recoilRecoveryTimer = this.recoveryTimeSec;

    return {
      pitchDeg: runtime.recoilPitchDeg,
      yawDeg: runtime.recoilYawDeg,
      aimPunchPitchDeg: runtime.recoilPitchDeg * this.punchVisualRatio,
      aimPunchYawDeg: runtime.recoilYawDeg * this.punchVisualRatio,
    };
  }

  onTickRecovery(runtime: ActiveWeaponRuntime, dt: number): void {
    if (runtime.recoilShots === 0 && runtime.recoilPitchDeg === 0 && runtime.recoilYawDeg === 0) {
      return;
    }
    const factor = Math.pow(0.05, dt / Math.max(0.05, this.recoveryTimeSec));
    runtime.recoilPitchDeg *= factor;
    runtime.recoilYawDeg *= factor;
    if (runtime.recoilRecoveryTimer > 0) {
      runtime.recoilRecoveryTimer = Math.max(0, runtime.recoilRecoveryTimer - dt);
    }
    if (runtime.recoilRecoveryTimer === 0 || (Math.abs(runtime.recoilPitchDeg) < 0.04 && Math.abs(runtime.recoilYawDeg) < 0.04)) {
      runtime.recoilShots = Math.max(0, Math.floor(runtime.recoilShots * factor));
      if (runtime.recoilRecoveryTimer === 0) {
        runtime.recoilShots = 0;
        runtime.recoilPitchDeg = 0;
        runtime.recoilYawDeg = 0;
      }
    }
  }
}

/**
 * Valorant seeded semi-random horizontal sway recoil (pre-built extensible plugin).
 */
export class SeededSwayRecoil implements IRecoilModule {
  readonly kind = 'seeded_sway' as const;
  readonly recoveryTimeSec: number;
  private readonly verticalShots: number;
  private readonly verticalStep: number;
  private readonly maxPitch: number;
  private readonly swayStep: number;
  private readonly maxYaw: number;

  constructor(opts: {
    verticalShots: number;
    verticalStep: number;
    maxPitch: number;
    swayStep: number;
    maxYaw: number;
    recoveryTimeSec: number;
  }) {
    this.verticalShots = opts.verticalShots;
    this.verticalStep = opts.verticalStep;
    this.maxPitch = opts.maxPitch;
    this.swayStep = opts.swayStep;
    this.maxYaw = opts.maxYaw;
    this.recoveryTimeSec = opts.recoveryTimeSec;
  }

  onShot(runtime: ActiveWeaponRuntime, rng: Xoshiro128, scale: number): RecoilStepResult {
    runtime.recoilShots++;
    runtime.recoilPitchDeg = Math.min(
      this.maxPitch * scale,
      runtime.recoilPitchDeg + this.verticalStep * scale,
    );
    if (runtime.recoilShots > this.verticalShots) {
      const dir = rng.nextFloat() < 0.5 ? 1 : -1;
      runtime.recoilYawDeg = Math.max(
        -this.maxYaw * scale,
        Math.min(this.maxYaw * scale, runtime.recoilYawDeg + dir * this.swayStep * scale),
      );
    }
    runtime.recoilRecoveryTimer = this.recoveryTimeSec;
    return {
      pitchDeg: runtime.recoilPitchDeg,
      yawDeg: runtime.recoilYawDeg,
      aimPunchPitchDeg: runtime.recoilPitchDeg * 0.7,
      aimPunchYawDeg: runtime.recoilYawDeg * 0.7,
    };
  }

  onTickRecovery(runtime: ActiveWeaponRuntime, dt: number): void {
    const factor = Math.pow(0.05, dt / Math.max(0.05, this.recoveryTimeSec));
    runtime.recoilPitchDeg *= factor;
    runtime.recoilYawDeg *= factor;
    if (runtime.recoilRecoveryTimer > 0) {
      runtime.recoilRecoveryTimer = Math.max(0, runtime.recoilRecoveryTimer - dt);
    }
    if (runtime.recoilRecoveryTimer === 0) {
      runtime.recoilShots = 0;
      runtime.recoilPitchDeg = 0;
      runtime.recoilYawDeg = 0;
    }
  }
}

export class NoRecoil implements IRecoilModule {
  readonly kind = 'none' as const;
  readonly recoveryTimeSec = 0.1;
  onShot(): RecoilStepResult {
    return { pitchDeg: 0, yawDeg: 0, aimPunchPitchDeg: 0, aimPunchYawDeg: 0 };
  }
  onTickRecovery(): void {}
}

/**
 * Exact 30-shot AK-47 cumulative spray pattern from docs/research_cs2.md (deg, +pitch up, +yaw right).
 */
export const AK47_RECOIL_PATTERN: readonly RecoilPoint[] = [
  { pitchDeg: 0.25, yawDeg: 0.0 },
  { pitchDeg: 0.85, yawDeg: 0.05 },
  { pitchDeg: 1.75, yawDeg: -0.1 },
  { pitchDeg: 2.85, yawDeg: 0.15 },
  { pitchDeg: 4.1, yawDeg: 0.45 },
  { pitchDeg: 5.3, yawDeg: 0.95 },
  { pitchDeg: 6.25, yawDeg: 1.55 },
  { pitchDeg: 6.85, yawDeg: 1.3 },
  { pitchDeg: 7.1, yawDeg: 0.3 },
  { pitchDeg: 7.2, yawDeg: -0.95 },
  { pitchDeg: 7.35, yawDeg: -2.15 },
  { pitchDeg: 7.4, yawDeg: -2.85 },
  { pitchDeg: 7.35, yawDeg: -2.45 },
  { pitchDeg: 7.4, yawDeg: -1.4 },
  { pitchDeg: 7.5, yawDeg: -0.1 },
  { pitchDeg: 7.55, yawDeg: 1.2 },
  { pitchDeg: 7.6, yawDeg: 2.35 },
  { pitchDeg: 7.55, yawDeg: 3.15 },
  { pitchDeg: 7.6, yawDeg: 3.3 },
  { pitchDeg: 7.65, yawDeg: 2.7 },
  { pitchDeg: 7.7, yawDeg: 1.65 },
  { pitchDeg: 7.75, yawDeg: 0.45 },
  { pitchDeg: 7.7, yawDeg: -0.85 },
  { pitchDeg: 7.75, yawDeg: -1.85 },
  { pitchDeg: 7.8, yawDeg: -2.1 },
  { pitchDeg: 7.8, yawDeg: -1.35 },
  { pitchDeg: 7.85, yawDeg: -0.2 },
  { pitchDeg: 7.85, yawDeg: 0.95 },
  { pitchDeg: 7.9, yawDeg: 1.75 },
  { pitchDeg: 7.9, yawDeg: 2.1 },
];

export const M4A4_RECOIL_PATTERN: readonly RecoilPoint[] = [
  { pitchDeg: 0.2, yawDeg: 0.0 },
  { pitchDeg: 0.65, yawDeg: -0.05 },
  { pitchDeg: 1.35, yawDeg: 0.08 },
  { pitchDeg: 2.2, yawDeg: 0.2 },
  { pitchDeg: 3.1, yawDeg: 0.35 },
  { pitchDeg: 3.95, yawDeg: 0.1 },
  { pitchDeg: 4.65, yawDeg: -0.45 },
  { pitchDeg: 5.15, yawDeg: -1.1 },
  { pitchDeg: 5.45, yawDeg: -1.65 },
  { pitchDeg: 5.6, yawDeg: -1.4 },
  { pitchDeg: 5.7, yawDeg: -0.55 },
  { pitchDeg: 5.75, yawDeg: 0.55 },
  { pitchDeg: 5.8, yawDeg: 1.5 },
  { pitchDeg: 5.85, yawDeg: 2.2 },
  { pitchDeg: 5.85, yawDeg: 2.45 },
  { pitchDeg: 5.9, yawDeg: 1.95 },
  { pitchDeg: 5.9, yawDeg: 1.0 },
  { pitchDeg: 5.95, yawDeg: -0.1 },
  { pitchDeg: 5.95, yawDeg: -1.1 },
  { pitchDeg: 6.0, yawDeg: -1.75 },
  { pitchDeg: 6.0, yawDeg: -1.85 },
  { pitchDeg: 6.05, yawDeg: -1.3 },
  { pitchDeg: 6.05, yawDeg: -0.35 },
  { pitchDeg: 6.1, yawDeg: 0.65 },
  { pitchDeg: 6.1, yawDeg: 1.45 },
  { pitchDeg: 6.15, yawDeg: 1.75 },
  { pitchDeg: 6.15, yawDeg: 1.25 },
  { pitchDeg: 6.15, yawDeg: 0.4 },
  { pitchDeg: 6.2, yawDeg: -0.45 },
  { pitchDeg: 6.2, yawDeg: -0.95 },
];

export const M4A1S_RECOIL_PATTERN: readonly RecoilPoint[] = [
  { pitchDeg: 0.16, yawDeg: 0.0 },
  { pitchDeg: 0.5, yawDeg: 0.04 },
  { pitchDeg: 1.05, yawDeg: 0.1 },
  { pitchDeg: 1.75, yawDeg: 0.18 },
  { pitchDeg: 2.45, yawDeg: 0.1 },
  { pitchDeg: 3.1, yawDeg: -0.25 },
  { pitchDeg: 3.65, yawDeg: -0.75 },
  { pitchDeg: 4.0, yawDeg: -1.15 },
  { pitchDeg: 4.2, yawDeg: -1.1 },
  { pitchDeg: 4.3, yawDeg: -0.5 },
  { pitchDeg: 4.35, yawDeg: 0.35 },
  { pitchDeg: 4.4, yawDeg: 1.05 },
  { pitchDeg: 4.45, yawDeg: 1.4 },
  { pitchDeg: 4.45, yawDeg: 1.2 },
  { pitchDeg: 4.5, yawDeg: 0.6 },
  { pitchDeg: 4.5, yawDeg: -0.15 },
  { pitchDeg: 4.55, yawDeg: -0.8 },
  { pitchDeg: 4.55, yawDeg: -1.1 },
  { pitchDeg: 4.55, yawDeg: -0.65 },
  { pitchDeg: 4.6, yawDeg: 0.1 },
];

export const MP9_RECOIL_PATTERN: readonly RecoilPoint[] = Array.from({ length: 30 }, (_, i) => ({
  pitchDeg: Math.min(4.8, 0.22 + i * 0.22),
  yawDeg: Math.sin(i * 0.45) * Math.min(1.6, i * 0.12),
}));

export const DEAGLE_RECOIL_PATTERN: readonly RecoilPoint[] = [
  { pitchDeg: 1.45, yawDeg: 0.0 },
  { pitchDeg: 2.95, yawDeg: 0.15 },
  { pitchDeg: 4.3, yawDeg: -0.2 },
  { pitchDeg: 5.5, yawDeg: 0.28 },
  { pitchDeg: 6.4, yawDeg: -0.35 },
  { pitchDeg: 7.1, yawDeg: 0.4 },
  { pitchDeg: 7.6, yawDeg: -0.25 },
];

export const PISTOL_LIGHT_RECOIL_PATTERN: readonly RecoilPoint[] = Array.from({ length: 20 }, (_, i) => ({
  pitchDeg: Math.min(3.5, 0.35 + i * 0.28),
  yawDeg: Math.sin(i * 0.8) * 0.18,
}));

export const SNIPER_KICK_PATTERN: readonly RecoilPoint[] = [
  { pitchDeg: 2.2, yawDeg: 0.0 },
];

export const SHOTGUN_KICK_PATTERN: readonly RecoilPoint[] = [
  { pitchDeg: 2.8, yawDeg: 0.0 },
  { pitchDeg: 4.5, yawDeg: 0.25 },
  { pitchDeg: 5.8, yawDeg: -0.2 },
];

export const FAMAS_RECOIL_PATTERN: readonly RecoilPoint[] = Array.from({ length: 25 }, (_, i) => ({
  pitchDeg: Math.min(5.7, 0.22 + i * 0.36 - Math.max(0, i - 10) * 0.2),
  yawDeg: Math.sin(i * 0.38) * Math.min(1.9, i * 0.14),
}));

export const GALIL_RECOIL_PATTERN: readonly RecoilPoint[] = Array.from({ length: 35 }, (_, i) => ({
  pitchDeg: Math.min(6.4, 0.24 + i * 0.34 - Math.max(0, i - 12) * 0.22),
  yawDeg: (i < 12 ? 0.1 * i : Math.sin((i - 12) * 0.34) * 2.45),
}));

export const AUG_RECOIL_PATTERN: readonly RecoilPoint[] = Array.from({ length: 30 }, (_, i) => ({
  pitchDeg: Math.min(5.9, 0.2 + i * 0.33 - Math.max(0, i - 11) * 0.22),
  yawDeg: Math.sin(i * 0.32) * Math.min(2.1, i * 0.13),
}));

export const SG553_RECOIL_PATTERN: readonly RecoilPoint[] = Array.from({ length: 30 }, (_, i) => ({
  pitchDeg: Math.min(6.8, 0.26 + i * 0.41 - Math.max(0, i - 10) * 0.26),
  yawDeg: (i < 14 ? -0.14 * i : Math.cos((i - 14) * 0.36) * 2.2),
}));

export const MAC10_RECOIL_PATTERN: readonly RecoilPoint[] = Array.from({ length: 30 }, (_, i) => ({
  pitchDeg: Math.min(5.1, 0.2 + i * 0.24 - Math.max(0, i - 11) * 0.12),
  yawDeg: Math.sin(i * 0.48) * Math.min(2.0, i * 0.14),
}));

export const P90_RECOIL_PATTERN: readonly RecoilPoint[] = Array.from({ length: 50 }, (_, i) => ({
  pitchDeg: Math.min(5.6, 0.18 + i * 0.19 - Math.max(0, i - 16) * 0.11),
  yawDeg: Math.sin(i * 0.35) * Math.min(2.5, i * 0.1),
}));

