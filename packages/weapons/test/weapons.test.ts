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
  WEAPON_INSPECT_SECONDS,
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
    grenadePinPulled: false,
    grenadePullTime: 0,
    grenadeThrowAnim: 0,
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
  it('runs a full inspection only when deployed and clears it on switch', () => {
    const ruleset = createDefaultCS2Ruleset();
    const player = makePlayer(1, 'Shooter', 'T', ruleset);
    const rifle = player.primaryWeapon!;
    const world = new ChunkedWorld({
      version: 1, id: 'inspect', name: 'Inspect', description: '', tags: [],
      bounds: { min: { x: -5, y: -5, z: -5 }, max: { x: 5, y: 5, z: 5 } },
      baseGeometry: [], structuralElements: [], semanticZones: [], interactives: [],
    });
    function step(tick: number, buttons: number, slot = 255) {
      const cmd = createEmptyUserCmd(tick, tick);
      cmd.buttons = buttons;
      cmd.weaponSlot = slot;
      stepWeaponRuntime({
        player, allPlayers: [player], cmd, prevButtons: 0, dt: 1 / 64, tick, matchSeed: 1,
        ruleset, world, smokes: [], getPoseForLagComp: () => null, onDamageElement: () => null,
      });
    }
    rifle.deployRemaining = 2 / 64;
    step(1, BUTTON.INSPECT);
    expect(rifle.inspectRemaining).toBe(0);
    step(2, 0);
    step(3, BUTTON.INSPECT);
    expect(rifle.inspectRemaining).toBe(WEAPON_INSPECT_SECONDS);
    step(4, 0);
    expect(rifle.inspectRemaining).toBeCloseTo(WEAPON_INSPECT_SECONDS - 1 / 64);
    step(5, 0, 1);
    expect(rifle.inspectRemaining).toBe(0);
  });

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

  it('registers all 22 CS2 weapons and handles shotguns, ADS zoom, silencer toggle, and Zeus', () => {
    const ruleset = createDefaultCS2Ruleset();
    const expectedIds = [
      'cs2_ak47',
      'cs2_m4a4',
      'cs2_m4a1s',
      'cs2_galil',
      'cs2_famas',
      'cs2_aug',
      'cs2_sg553',
      'cs2_awp',
      'cs2_ssg08',
      'cs2_mac10',
      'cs2_mp9',
      'cs2_p90',
      'cs2_nova',
      'cs2_xm1014',
      'cs2_deagle',
      'cs2_usps',
      'cs2_glock',
      'cs2_p250',
      'cs2_fiveseven',
      'cs2_tec9',
      'cs2_zeus',
      'cs2_knife',
    ];
    expect(weaponRegistry.listAll().length).toBeGreaterThanOrEqual(22);
    for (const id of expectedIds) {
      expect(weaponRegistry.get(id)).toBeDefined();
    }

    const map: MapDocument = {
      version: 1,
      id: 'arsenal_range',
      name: 'Arsenal Range',
      description: '',
      tags: [],
      bounds: { min: { x: -30, y: -5, z: -30 }, max: { x: 30, y: 20, z: 30 } },
      baseGeometry: [
        { id: 'floor', min: { x: -20, y: -1, z: -20 }, max: { x: 20, y: 0, z: 20 }, material: 'concrete' },
      ],
      structuralElements: [],
      semanticZones: [],
      interactives: [],
    };
    const world = new ChunkedWorld(map);

    // 1. Nova multi-pellet shot & interruptible single-shell reload
    const sgPlayer = makePlayer(1, 'Shotgunner', 'T', ruleset);
    sgPlayer.primaryWeapon = createRuntimeForWeapon('cs2_nova', ruleset);
    sgPlayer.primaryWeapon.deployRemaining = 0;
    sgPlayer.activeSlot = 0;

    const fireCmd = createEmptyUserCmd(1, 1);
    fireCmd.buttons = BUTTON.FIRE;
    const novaShot = stepWeaponRuntime({
      player: sgPlayer,
      allPlayers: [sgPlayer],
      cmd: fireCmd,
      prevButtons: 0,
      dt: 1 / 64,
      tick: 1,
      matchSeed: 99,
      ruleset,
      world,
      smokes: [],
      getPoseForLagComp: () => null,
      onDamageElement: () => null,
    });
    expect(novaShot.events.filter((e) => e.type === 'shot').length).toBe(9);
    expect(sgPlayer.primaryWeapon.magAmmo).toBe(7);

    // Clear fire cooldown before reloading
    for (let t = 2; t <= 80; t++) {
      stepWeaponRuntime({
        player: sgPlayer,
        allPlayers: [sgPlayer],
        cmd: createEmptyUserCmd(t, t),
        prevButtons: 0,
        dt: 1 / 64,
        tick: t,
        matchSeed: 99,
        ruleset,
        world,
        smokes: [],
        getPoseForLagComp: () => null,
        onDamageElement: () => null,
      });
    }

    // Also fire 2 more shots so magAmmo drops to 5
    sgPlayer.primaryWeapon.magAmmo = 5;
    const relCmd = createEmptyUserCmd(81, 81);
    relCmd.buttons = BUTTON.RELOAD;
    stepWeaponRuntime({
      player: sgPlayer,
      allPlayers: [sgPlayer],
      cmd: relCmd,
      prevButtons: 0,
      dt: 1 / 64,
      tick: 81,
      matchSeed: 99,
      ruleset,
      world,
      smokes: [],
      getPoseForLagComp: () => null,
      onDamageElement: () => null,
    });
    expect(sgPlayer.primaryWeapon.reloadRemaining).toBeGreaterThan(0);

    // Step until one shell inserts cleanly
    let sawShell = false;
    for (let t = 82; t < 160; t++) {
      const rOut = stepWeaponRuntime({
        player: sgPlayer,
        allPlayers: [sgPlayer],
        cmd: createEmptyUserCmd(t, t),
        prevButtons: 0,
        dt: 1 / 64,
        tick: t,
        matchSeed: 99,
        ruleset,
        world,
        smokes: [],
        getPoseForLagComp: () => null,
        onDamageElement: () => null,
      });
      if (rOut.events.some((e) => e.type === 'shell_insert')) {
        sawShell = true;
        break;
      }
    }
    expect(sawShell).toBe(true);
    expect(sgPlayer.primaryWeapon.magAmmo).toBe(6);

    // Interrupt reload by pulling trigger immediately!
    const interruptCmd = createEmptyUserCmd(200, 200);
    interruptCmd.buttons = BUTTON.FIRE;
    const interruptOut = stepWeaponRuntime({
      player: sgPlayer,
      allPlayers: [sgPlayer],
      cmd: interruptCmd,
      prevButtons: 0,
      dt: 1 / 64,
      tick: 200,
      matchSeed: 99,
      ruleset,
      world,
      smokes: [],
      getPoseForLagComp: () => null,
      onDamageElement: () => null,
    });
    expect(interruptOut.events.some((e) => e.type === 'shot')).toBe(true);
    expect(sgPlayer.primaryWeapon.reloadRemaining).toBe(0);

    // 2. AUG ADS Zoom
    const augPlayer = makePlayer(2, 'Optic', 'CT', ruleset);
    augPlayer.primaryWeapon = createRuntimeForWeapon('cs2_aug', ruleset);
    augPlayer.primaryWeapon.deployRemaining = 0;
    augPlayer.activeSlot = 0;
    const adsCmd = createEmptyUserCmd(1, 1);
    adsCmd.buttons = BUTTON.ALT_FIRE;
    stepWeaponRuntime({
      player: augPlayer,
      allPlayers: [augPlayer],
      cmd: adsCmd,
      prevButtons: 0,
      dt: 1 / 64,
      tick: 1,
      matchSeed: 10,
      ruleset,
      world,
      smokes: [],
      getPoseForLagComp: () => null,
      onDamageElement: () => null,
    });
    expect(augPlayer.primaryWeapon.scopeLevel).toBe(1);

    // 3. USP-S Silencer Toggle
    const uspPlayer = makePlayer(3, 'Agent', 'CT', ruleset);
    uspPlayer.secondaryWeapon = createRuntimeForWeapon('cs2_usps', ruleset);
    uspPlayer.secondaryWeapon.deployRemaining = 0;
    uspPlayer.activeSlot = 1;
    const silCmd = createEmptyUserCmd(1, 1);
    silCmd.buttons = BUTTON.ALT_FIRE;
    const toggleOut = stepWeaponRuntime({
      player: uspPlayer,
      allPlayers: [uspPlayer],
      cmd: silCmd,
      prevButtons: 0,
      dt: 1 / 64,
      tick: 1,
      matchSeed: 10,
      ruleset,
      world,
      smokes: [],
      getPoseForLagComp: () => null,
      onDamageElement: () => null,
    });
    expect(uspPlayer.secondaryWeapon.silencerDetached).toBe(true);
    expect(toggleOut.events.some((e) => e.type === 'silencer_toggle' && e.detached)).toBe(true);

    // 4. Zeus x27 lethal hit at 2.5m
    const zAttacker = makePlayer(4, 'ZeusUser', 'T', ruleset);
    zAttacker.secondaryWeapon = createRuntimeForWeapon('cs2_zeus', ruleset);
    zAttacker.secondaryWeapon.deployRemaining = 0;
    zAttacker.activeSlot = 1;
    zAttacker.pos = { x: 0, y: 0, z: 2.5 };
    zAttacker.yaw = 0;
    const zTarget = makePlayer(5, 'ZeusTarget', 'CT', ruleset);
    zTarget.pos = { x: 0, y: 0, z: 0 };

    const zCmd = createEmptyUserCmd(1, 1);
    zCmd.buttons = BUTTON.FIRE;
    const zOut = stepWeaponRuntime({
      player: zAttacker,
      allPlayers: [zAttacker, zTarget],
      cmd: zCmd,
      prevButtons: 0,
      dt: 1 / 64,
      tick: 1,
      matchSeed: 10,
      ruleset,
      world,
      smokes: [],
      getPoseForLagComp: () => null,
      onDamageElement: () => null,
    });
    expect(zTarget.alive).toBe(false);
    expect(zOut.events.some((e) => e.type === 'kill' && e.weaponId === 'cs2_zeus')).toBe(true);
  });
});
