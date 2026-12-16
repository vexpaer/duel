import { describe, expect, it } from 'vitest';
import {
  applyMovementTagging,
  BUTTON,
  COLLISION_MASK,
  computePlayerHitboxes,
  computeRulesetDiff,
  createDefaultCS2Ruleset,
  createDefaultWeaponRuntime,
  createEmptyUserCmd,
  decodeRulesetShareCode,
  encodeRulesetShareCode,
  getEyeHeight,
  hashParts,
  lengthXZ,
  MatchRulesetSchema,
  mergeRulesetOverrides,
  MovementPipeline,
  raycastPlayerHitboxes,
  Xoshiro128,
  type AABB,
  type IWorldQuery,
  type MatchRuleset,
  type PlayerState,
  type SweepHit,
  type TeamId,
  type Vec3,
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

function createFlatFloorWorld(stepHeightBox?: AABB): IWorldQuery {
  const stepBox = stepHeightBox ?? null;
  const bounds: AABB = {
    min: { x: -50, y: -2, z: -50 },
    max: { x: 50, y: 20, z: 50 },
  };
  return {
    getMapId: () => 'test_flat',
    getBounds: () => bounds,
    sweepAABB(box: AABB, delta: Vec3): SweepHit {
      // Floor plane at y = 0
      let bestFraction = 1;
      let hit = false;
      let normal: Vec3 = { x: 0, y: 1, z: 0 };

      if (delta.y < 0 && box.min.y >= -0.01 && box.min.y + delta.y < 0) {
        const frac = Math.max(0, Math.min(1, -box.min.y / delta.y));
        if (frac < bestFraction) {
          bestFraction = frac;
          hit = true;
          normal = { x: 0, y: 1, z: 0 };
        }
      }

      if (stepBox && box.min.y < stepBox.max.y - 0.001 && box.max.y > stepBox.min.y) {
        if (
          box.max.x + delta.x > stepBox.min.x &&
          box.min.x + delta.x < stepBox.max.x &&
          box.max.z + delta.z > stepBox.min.z &&
          box.min.z + delta.z < stepBox.max.z
        ) {
          // Simple blocking slab check on Z axis
          if (box.max.z <= stepBox.min.z && delta.z > 0) {
            const frac = Math.max(0, (stepBox.min.z - box.max.z) / delta.z);
            if (frac < bestFraction) {
              bestFraction = frac;
              hit = true;
              normal = { x: 0, y: 0, z: -1 };
            }
          }
        }
      }

      return {
        hit,
        fraction: bestFraction,
        point: {
          x: (box.min.x + box.max.x) * 0.5 + delta.x * bestFraction,
          y: box.min.y + delta.y * bestFraction,
          z: (box.min.z + box.max.z) * 0.5 + delta.z * bestFraction,
        },
        normal,
        startedSolid: false,
        allSolid: false,
        material: 'concrete',
      };
    },
    sweepCapsule: () => ({
      hit: false,
      fraction: 1,
      point: { x: 0, y: 0, z: 0 },
      normal: { x: 0, y: 1, z: 0 },
      startedSolid: false,
      allSolid: false,
      material: 'concrete',
    }),
    raycast: (origin, dir, maxDist, _mask = COLLISION_MASK.ALL_WORLD) => {
      if (dir.y < -1e-6 && origin.y >= 0 && origin.y + dir.y * maxDist <= 0) {
        const dist = -origin.y / dir.y;
        return {
          hit: true,
          distance: dist,
          point: { x: origin.x + dir.x * dist, y: 0, z: origin.z + dir.z * dist },
          normal: { x: 0, y: 1, z: 0 },
          material: 'concrete',
        };
      }
      return {
        hit: false,
        distance: maxDist,
        point: { x: origin.x + dir.x * maxDist, y: origin.y + dir.y * maxDist, z: origin.z + dir.z * maxDist },
        normal: { x: 0, y: 1, z: 0 },
        material: 'concrete',
      };
    },
    sphereCast: (_o, _d, _r, maxDist) => ({
      hit: false,
      distance: maxDist,
      point: { x: 0, y: 0, z: 0 },
      normal: { x: 0, y: 1, z: 0 },
      material: 'concrete',
    }),
    raycastPenetration: (_o, _d, _m, _p, baseDmg) => ({
      segments: [],
      endPoint: { x: 0, y: 0, z: 0 },
      stoppedInWall: false,
      remainingDamage: baseDmg,
    }),
    overlapSphere: () => [],
    getSemanticZones: () => [],
    isInsideZone: () => null,
    getInteractives: () => [],
    getRenderBoxes: () => [],
    getMutationSeq: () => 0,
    captureDestructionSnapshot: () => ({ mutationSeq: 0, elementStates: [], dynamicBlocks: [] }),
    restoreDestructionSnapshot: () => {},
    applyMutation: () => {},
  };
}

describe('@duel/core PRNG & Ruleset', () => {
  it('Xoshiro128 produces deterministic sequences per seed and diverges across seeds', () => {
    const a = new Xoshiro128(hashParts(1337, 42, 7));
    const b = new Xoshiro128(hashParts(1337, 42, 7));
    const c = new Xoshiro128(hashParts(1337, 42, 8));

    const seqA = Array.from({ length: 12 }, () => a.nextFloat());
    const seqB = Array.from({ length: 12 }, () => b.nextFloat());
    const seqC = Array.from({ length: 12 }, () => c.nextFloat());

    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);
    for (const v of seqA) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('validates, merges, diffs, and share-code roundtrips MatchRuleset', () => {
    const base = createDefaultCS2Ruleset();
    expect(() => MatchRulesetSchema.parse(base)).not.toThrow();

    const custom = mergeRulesetOverrides(base, {
      global: { match: { winScore: 13 }, rules: { tickRate: 128 } },
      movement: { ground: { groundAccel: 6.5 } },
    });
    const diff = computeRulesetDiff(base, custom);
    expect(diff).toContain('global.match.winScore');
    expect(diff).toContain('global.rules.tickRate');
    expect(diff).toContain('movement.ground.groundAccel');

    const share = encodeRulesetShareCode(custom);
    expect(share.startsWith('DUEL1:')).toBe(true);
    const decoded = decodeRulesetShareCode(share);
    expect(decoded).toEqual(custom);
  });
});

describe('@duel/core 12-Capsule Hitboxes', () => {
  it('distinguishes head, chest, legs, miss, and crouch height', () => {
    const standCaps = computePlayerHitboxes({ x: 0, y: 0, z: 0 }, 0, 0, 'standing');
    expect(standCaps).toHaveLength(12);

    const eyeY = getEyeHeight('standing');
    const headHit = raycastPlayerHitboxes(
      { x: 0, y: eyeY, z: 5 },
      { x: 0, y: 0, z: -1 },
      20,
      standCaps,
    );
    expect(headHit.hit).toBe(true);
    expect(headHit.zone).toBe('head');

    const chestHit = raycastPlayerHitboxes(
      { x: 0, y: 1.38, z: 5 },
      { x: 0, y: 0, z: -1 },
      20,
      standCaps,
    );
    expect(chestHit.hit).toBe(true);
    expect(chestHit.zone).toBe('chest');

    const legHit = raycastPlayerHitboxes(
      { x: 0.11, y: 0.35, z: 5 },
      { x: 0, y: 0, z: -1 },
      20,
      standCaps,
    );
    expect(legHit.hit).toBe(true);
    expect(legHit.zone).toBe('legs');

    const miss = raycastPlayerHitboxes(
      { x: 1.5, y: 1.4, z: 5 },
      { x: 0, y: 0, z: -1 },
      20,
      standCaps,
    );
    expect(miss.hit).toBe(false);

    // Same head-height ray passes cleanly over crouched player
    const crouchCaps = computePlayerHitboxes({ x: 0, y: 0, z: 0 }, 0, 0, 'crouching');
    const overCrouch = raycastPlayerHitboxes(
      { x: 0, y: eyeY, z: 5 },
      { x: 0, y: 0, z: -1 },
      20,
      crouchCaps,
    );
    expect(overCrouch.hit).toBe(false);
  });
});

describe('@duel/core CS2 MovementPipeline Physics', () => {
  it('hits CS2 jump apex (~1.45m), counter-strafes faster than friction, air-strafes, crouch-jumps, and applies tagging', () => {
    const ruleset = createDefaultCS2Ruleset();
    const world = createFlatFloorWorld();
    const pipe = new MovementPipeline();
    const dt = 1 / 64;

    // 1. Jump Apex check
    const jumper = makePlayer(1, 'Jumper', 'T', ruleset);
    jumper.alive = true;
    jumper.pos = { x: 0, y: 0, z: 0 };
    jumper.onGround = true;

    let maxY = 0;
    for (let t = 0; t < 64; t++) {
      const cmd = createEmptyUserCmd(t + 1, t + 1);
      if (t === 0) cmd.buttons = BUTTON.JUMP;
      pipe.step(
        {
          player: jumper,
          cmd,
          dt,
          config: ruleset.movement,
          world,
          weaponMaxSpeed: 6.35,
          isScoped: false,
          isADS: false,
          freezeMovement: false,
        },
        null,
      );
      if (jumper.pos.y > maxY) maxY = jumper.pos.y;
    }
    expect(maxY).toBeGreaterThan(1.32);
    expect(maxY).toBeLessThan(1.58);

    // 2. Counter-strafe stops below 34% speed threshold strictly faster than passive friction
    const runAndStop = (counterStrafe: boolean): number => {
      const p = makePlayer(2, 'Runner', 'T', ruleset);
      p.alive = true;
      p.onGround = true;
      const weaponMax = 5.461; // AK-47 215u/s

      // Accelerate for 32 ticks
      for (let t = 0; t < 32; t++) {
        const cmd = createEmptyUserCmd(t + 1, t + 1);
        cmd.forwardMove = 1;
        pipe.step(
          {
            player: p,
            cmd,
            dt,
            config: ruleset.movement,
            world,
            weaponMaxSpeed: weaponMax,
            isScoped: false,
            isADS: false,
            freezeMovement: false,
          },
          null,
        );
      }

      const accurateLimit = weaponMax * 0.34;
      for (let t = 0; t < 40; t++) {
        const cmd = createEmptyUserCmd(40 + t, 40 + t);
        cmd.forwardMove = counterStrafe ? -1 : 0;
        pipe.step(
          {
            player: p,
            cmd,
            dt,
            config: ruleset.movement,
            world,
            weaponMaxSpeed: weaponMax,
            isScoped: false,
            isADS: false,
            freezeMovement: false,
          },
          null,
        );
        if (lengthXZ(p.vel) <= accurateLimit) return t + 1;
      }
      return 999;
    };

    const passiveTicks = runAndStop(false);
    const counterTicks = runAndStop(true);
    expect(counterTicks).toBeLessThan(passiveTicks);
    expect(counterTicks).toBeLessThanOrEqual(8);

    // 3. Air-strafing gains horizontal speed & crouch-jump lifts feet
    const bhopper = makePlayer(3, 'Strafe', 'T', ruleset);
    bhopper.alive = true;
    bhopper.onGround = true;
    bhopper.vel = { x: 0, y: 0, z: -6.35 };
    let yaw = 0;
    const jumpCmd = createEmptyUserCmd(1, 1);
    jumpCmd.buttons = BUTTON.JUMP;
    jumpCmd.forwardMove = 1;
    pipe.step(
      {
        player: bhopper,
        cmd: jumpCmd,
        dt,
        config: ruleset.movement,
        world,
        weaponMaxSpeed: 6.35,
        isScoped: false,
        isADS: false,
        freezeMovement: false,
      },
      null,
    );
    const launchSpeed = lengthXZ(bhopper.vel);

    for (let t = 2; t <= 24; t++) {
      yaw -= 0.035; // Smooth mouse turn right while holding D
      const cmd = createEmptyUserCmd(t, t);
      cmd.yaw = yaw;
      cmd.sideMove = 1;
      cmd.buttons = BUTTON.CROUCH;
      pipe.step(
        {
          player: bhopper,
          cmd,
          dt,
          config: ruleset.movement,
          world,
          weaponMaxSpeed: 6.35,
          isScoped: false,
          isADS: false,
          freezeMovement: false,
        },
        null,
      );
    }
    expect(lengthXZ(bhopper.vel)).toBeGreaterThan(launchSpeed);
    expect(bhopper.stance).toBe('air_crouching');

    // 4. Tagging slows player horizontal speed immediately
    const preTagSpeed = lengthXZ(jumper.vel);
    jumper.vel = { x: 0, y: 0, z: -5.461 };
    applyMovementTagging(jumper, ruleset.movement, 0.85, 5.461);
    expect(lengthXZ(jumper.vel)).toBeLessThan(5.461);
    expect(jumper.taggingRemaining).toBeGreaterThan(0);
    expect(preTagSpeed).toBeGreaterThanOrEqual(0);
  });
});
