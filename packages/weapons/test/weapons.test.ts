import { describe, expect, it } from 'vitest';
import {
  BUTTON,
  createDefaultCS2Ruleset,
  createDefaultWeaponRuntime,
  createEmptyUserCmd,
  Xoshiro128,
  type MapDocument,
  type MatchRuleset,
  type PlayerState,
  type TeamId,
} from '@duel/core';
import { ChunkedWorld } from '@duel/world';
import {
  computeCS2HitDamage,
  createRuntimeForWeapon,
  stepWeaponRuntime,
  weaponRegistry,
} from '../src/index';

function makePlayer(id: number, name: string, team: TeamId, ruleset: MatchRuleset): PlayerState {
  return {
    id,
    name,
    team,
    isBot: false,
    connected: true,
    ready: true,
    alive: true,
    pos: { x: 0, y: 0, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    yaw: 0,
    pitch: 0,
    cameraRollDeg: 0,
    stance: 'standing',
    onGround: true,
    onLadder: false,
    surfaceFriction: 1,
    crouchRatio: 0,
    crouchStamina: 1,
    stamina: 0,
    jumpHeldPrev: false,
    crouchHeldPrev: false,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    isSprinting: false,
    sprintStamina: ruleset.movement.sprint.maxStamina,
    isSliding: false,
    slideTimer: 0,
    slideBoostCooldown: 0,
    extraJumpsRemaining: ruleset.movement.air.extraAirJumps,
    isWallrunning: false,
    wallrunTimer: 0,
    wallAttachCooldown: 0,
    wallNormal: { x: 0, y: 0, z: 1 },
    wallSide: 1,
    lastWallNormal: null,
    lurchTimer: 0,
    taggingRemaining: 0,
    taggingDuration: 0.45,
    taggedSpeedCap: 6,
    aimPunchPitchDeg: 0,
    aimPunchYawDeg: 0,
    hp: 100,
    maxHp: 100,
    armor: 100,
    maxArmor: 100,
    hasHelmet: true,
    lastDamagedTimeSec: -999,
    flashBlindRemaining: 0,
    flashBlindTotal: 1,
    money: 16000,
    lossStreak: 0,
    activeSlot: 0,
    previousSlot: 1,
    primaryWeapon: createDefaultWeaponRuntime('cs2_ak47', 30, 90),
    secondaryWeapon: createDefaultWeaponRuntime('cs2_deagle', 7, 35),
    meleeWeapon: createDefaultWeaponRuntime('cs2_knife', 0, 0),
    grenades: { flashbang: 1, smoke: 1, hegrenade: 1, molotov: 1 },
    kills: 0,
    deaths: 0,
    assists: 0,
    headshots: 0,
    damageDealt: 0,
    pingMs: 0,
    lastProcessedInputSeq: 0,
    bodyScale: 1.0,
    activeSpeedMultiplier: 1.0,
  };
}

describe('@duel/weapons Recoil, Spread & CS2 Damage Matrix', () => {
  it('AK-47 FixedPatternRecoil produces deterministic 30-shot upward-then-sway pattern', () => {
    const ruleset = createDefaultCS2Ruleset();
    const ak = weaponRegistry.getOrThrow('cs2_ak47');
    const rtA = createRuntimeForWeapon('cs2_ak47', ruleset);
    const rtB = createRuntimeForWeapon('cs2_ak47', ruleset);
    const rng = new Xoshiro128(42);

    const ptsA = Array.from({ length: 30 }, () => ak.recoil.onShot(rtA, rng, 1.0));
    const ptsB = Array.from({ length: 30 }, () => ak.recoil.onShot(rtB, rng, 1.0));

    expect(ptsA).toEqual(ptsB);
    expect(ptsA[5].pitchDeg).toBeGreaterThan(ptsA[0].pitchDeg);
    expect(ptsA[15].pitchDeg).toBeGreaterThan(3.0);
    expect(Math.abs(ptsA[20].yawDeg)).toBeGreaterThan(0.5);
  });

  it('CSInaccuracyModel enforces 34% speed deadzone and airborne spread jump', () => {
    const ruleset = createDefaultCS2Ruleset();
    const ak = weaponRegistry.getOrThrow('cs2_ak47');
    const rt = createRuntimeForWeapon('cs2_ak47', ruleset);
    const p = makePlayer(1, 'Shooter', 'T', ruleset);
    p.onGround = true;

    p.vel = { x: 0, y: 0, z: 0 };
    const standSpread = ak.spread.computeTotalSpreadRad(p, rt, ak, ruleset);

    p.vel = { x: 1.8, y: 0, z: 0 };
    const deadzoneSpread = ak.spread.computeTotalSpreadRad(p, rt, ak, ruleset);
    expect(deadzoneSpread).toBeCloseTo(standSpread, 6);

    p.vel = { x: 5.3, y: 0, z: 0 };
    const runSpread = ak.spread.computeTotalSpreadRad(p, rt, ak, ruleset);
    expect(runSpread).toBeGreaterThan(standSpread * 8);

    p.onGround = false;
    p.vel = { x: 0, y: 4.0, z: 0 };
    const airSpread = ak.spread.computeTotalSpreadRad(p, rt, ak, ruleset);
    expect(airSpread).toBeGreaterThan(standSpread * 8);
  });

  it('matches CS2 damage matrix for AK-47, AWP, Deagle, and Knife backstab', () => {
    const ruleset = createDefaultCS2Ruleset();
    const ak = weaponRegistry.getOrThrow('cs2_ak47');
    const awp = weaponRegistry.getOrThrow('cs2_awp');
    const deagle = weaponRegistry.getOrThrow('cs2_deagle');

    const akHead = computeCS2HitDamage(ak, 5, 'head', 100, true, ruleset);
    expect(akHead.hpDamage).toBeGreaterThanOrEqual(100);

    const akChest = computeCS2HitDamage(ak, 5, 'chest', 100, true, ruleset);
    expect(akChest.hpDamage).toBeGreaterThanOrEqual(25);
    expect(akChest.hpDamage).toBeLessThan(35);

    const awpChest = computeCS2HitDamage(awp, 15, 'chest', 100, true, ruleset);
    const awpLegs = computeCS2HitDamage(awp, 15, 'legs', 100, true, ruleset);
    expect(awpChest.hpDamage).toBeGreaterThanOrEqual(100);
    expect(awpLegs.hpDamage).toBeLessThan(100);
    expect(awpLegs.hpDamage).toBeGreaterThan(75);

    const deagleHead = computeCS2HitDamage(deagle, 6, 'head', 100, true, ruleset);
    expect(deagleHead.hpDamage).toBeGreaterThanOrEqual(100);

    const map: MapDocument = {
      version: 1,
      id: 'knife_arena',
      name: 'Knife Arena',
      description: '',
      tags: [],
      bounds: { min: { x: -20, y: -5, z: -20 }, max: { x: 20, y: 15, z: 20 } },
      baseGeometry: [
        { id: 'floor', min: { x: -10, y: -1, z: -10 }, max: { x: 10, y: 0, z: 10 }, material: 'concrete' },
      ],
      structuralElements: [],
      semanticZones: [],
      interactives: [],
    };
    const world = new ChunkedWorld(map);

    const attacker = makePlayer(1, 'Attacker', 'T', ruleset);
    attacker.activeSlot = 2;
    attacker.meleeWeapon.deployRemaining = 0;
    attacker.pos = { x: 0, y: 0, z: 0.7 };
    attacker.yaw = 0;

    const victim = makePlayer(2, 'Victim', 'CT', ruleset);
    victim.pos = { x: 0, y: 0, z: 0 };
    victim.yaw = 0;

    const cmd = createEmptyUserCmd(1, 1);
    cmd.yaw = 0;
    cmd.buttons = BUTTON.ALT_FIRE;

    const out = stepWeaponRuntime({
      player: attacker,
      allPlayers: [attacker, victim],
      cmd,
      prevButtons: 0,
      dt: 1 / 64,
      tick: 1,
      matchSeed: 123,
      ruleset,
      world,
      smokes: [],
      getPoseForLagComp: () => null,
      onDamageElement: () => null,
    });

    expect(victim.alive).toBe(false);
    expect(victim.hp).toBe(0);
    expect(out.events.some((e) => e.type === 'kill' && e.weaponId === 'cs2_knife')).toBe(true);
  });
});
