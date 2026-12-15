import {
  clamp,
  METERS_TO_HAMMER,
  type HitboxZone,
  type MatchRuleset,
  type PlayerState,
} from '@duel/core';
import type { HitDamageBreakdown, WeaponDefinition } from './interfaces';

export function getZoneMultiplier(weapon: WeaponDefinition, zone: HitboxZone): number {
  switch (zone) {
    case 'head':
      return weapon.damage.headshotMultiplier;
    case 'chest':
    case 'arms':
      return 1.0;
    case 'stomach':
      return weapon.damage.stomachMultiplier;
    case 'legs':
      return weapon.damage.legMultiplier;
  }
}

export function computeCS2HitDamage(
  weapon: WeaponDefinition,
  distanceMeters: number,
  zone: HitboxZone,
  targetArmor: number,
  targetHasHelmet: boolean,
  ruleset: MatchRuleset,
  overrideBaseDamage?: number,
): HitDamageBreakdown {
  const gunplay = ruleset.arsenal.gunplay;
  if (gunplay.headshotOnly && zone !== 'head') {
    return { hpDamage: 0, armorDamage: 0, zone };
  }

  const base = overrideBaseDamage ?? weapon.damage.baseDamage;
  const distUnits = distanceMeters * METERS_TO_HAMMER;
  let dmg = base * Math.pow(weapon.damage.rangeModifierPer500u, distUnits / 500.0);

  let zoneMult = getZoneMultiplier(weapon, zone);
  if (zone === 'head' && gunplay.headshotMultiplierMode !== 'per_weapon') {
    zoneMult = gunplay.headshotMultiplierMode;
  }
  dmg *= zoneMult * gunplay.globalDamageScale;

  let armorDamage = 0;
  const armorSystem = ruleset.global.vitality.armorSystem;

  if (armorSystem === 'cs_kevlar' && targetArmor > 0) {
    const isArmoredZone =
      (zone === 'head' && targetHasHelmet && ruleset.global.vitality.helmetEnabled) ||
      zone === 'chest' ||
      zone === 'stomach' ||
      zone === 'arms';

    if (isArmoredZone) {
      const hpDmg = dmg * weapon.damage.armorPenetration;
      const armorLoss = (dmg - hpDmg) * 0.5;
      if (armorLoss > targetArmor) {
        const overflow = (armorLoss - targetArmor) * 2.0;
        armorDamage = targetArmor;
        dmg = hpDmg + overflow;
      } else {
        armorDamage = armorLoss;
        dmg = hpDmg;
      }
    }
  } else if (armorSystem === 'val_shield' && targetArmor > 0) {
    const absorbed = Math.min(targetArmor, Math.floor(dmg * 0.66));
    armorDamage = absorbed;
    dmg -= absorbed;
  }

  return {
    hpDamage: Math.max(0, Math.floor(dmg)),
    armorDamage: Math.max(0, Math.round(armorDamage)),
    zone,
  };
}

export function applyHitReactionToTarget(
  target: PlayerState,
  weapon: WeaponDefinition,
  zone: HitboxZone,
  hadArmorBeforeHit: boolean,
  ruleset: MatchRuleset,
): void {
  const gunplay = ruleset.arsenal.gunplay;
  if (!gunplay.aimPunchEnabled) return;

  const isHeadUnarmored = zone === 'head' && (!target.hasHelmet || !hadArmorBeforeHit);
  const isBodyUnarmored = !hadArmorBeforeHit;

  if (isHeadUnarmored) {
    target.aimPunchPitchDeg = clamp(
      target.aimPunchPitchDeg + 7.5 * gunplay.aimPunchScale,
      -12,
      12,
    );
    target.aimPunchYawDeg = clamp(target.aimPunchYawDeg + 1.8 * gunplay.aimPunchScale, -6, 6);
  } else if (isBodyUnarmored) {
    target.aimPunchPitchDeg = clamp(
      target.aimPunchPitchDeg + weapon.damage.aimPunchUnarmored * gunplay.aimPunchScale,
      -10,
      10,
    );
  } else {
    // Minor vest flinch
    target.aimPunchPitchDeg = clamp(
      target.aimPunchPitchDeg + 0.35 * gunplay.aimPunchScale,
      -5,
      5,
    );
  }
}
