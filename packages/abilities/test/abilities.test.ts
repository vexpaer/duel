import { describe, expect, it } from 'vitest';
import {
  createDefaultCS2Ruleset,
  createDefaultWeaponRuntime,
  type FireZoneState,
  type GrenadeProjectileState,
  type MapDocument,
  type MatchRuleset,
  type PlayerState,
  type SimEvent,
  type SmokeVolumeState,
  type TeamId,
} from '@duel/core';
import { ChunkedWorld } from '@duel/world';
import {
  applyFlashbangDetonation,
  detonateCS2Grenade,
  spawnGrenadeProjectile,
  stepActiveZones,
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

function createAbilityTestMap(): MapDocument {
  return {
    version: 1,
    id: 'grenade_lab',
    name: 'Grenade Lab',
    description: '',
    tags: [],
    bounds: { min: { x: -30, y: -5, z: -30 }, max: { x: 30, y: 20, z: 30 } },
    baseGeometry: [
      { id: 'floor', min: { x: -20, y: -1, z: -20 }, max: { x: 20, y: 0, z: 20 }, material: 'concrete' },
    ],
    structuralElements: [
      {
        id: 201,
        name: 'l1_glass',
        min: { x: -1, y: 0, z: -3.2 },
        max: { x: 1, y: 2, z: -3.0 },
        material: 'glass',
        destructible: true,
        maxHp: 40,
      },
    ],
    semanticZones: [],
    interactives: [],
  };
}

describe('@duel/abilities CS2 Grenades', () => {
  it('inherits 1.25x thrower velocity on spawnGrenadeProjectile', () => {
    const ruleset = createDefaultCS2Ruleset();
    const stillPlayer = makePlayer(1, 'Still', 'T', ruleset);
    const movingPlayer = makePlayer(2, 'Moving', 'T', ruleset);
    movingPlayer.vel = { x: 4.0, y: 0, z: 0 };

    const gStill = spawnGrenadeProjectile(1, 'flashbang', stillPlayer, 'full', ruleset);
    const gMoving = spawnGrenadeProjectile(2, 'flashbang', movingPlayer, 'full', ruleset);

    expect(gMoving.vel.x - gStill.vel.x).toBeCloseTo(4.0 * 1.25, 4);
  });

  it('applies CS2 flashbang view-angle attenuation (facing >> turned away)', () => {
    const ruleset = createDefaultCS2Ruleset();
    const world = new ChunkedWorld(createAbilityTestMap());

    const looking = makePlayer(1, 'Looking', 'T', ruleset);
    looking.pos = { x: 0, y: 0, z: 0 };
    looking.yaw = 0;

    const away = makePlayer(2, 'Away', 'CT', ruleset);
    away.pos = { x: 0, y: 0, z: 0 };
    away.yaw = Math.PI;

    applyFlashbangDetonation({ x: 0, y: 1.5, z: -2.2 }, [looking, away], world);

    expect(looking.flashBlindRemaining).toBeGreaterThan(3.0);
    expect(away.flashBlindRemaining).toBeLessThan(1.2);
    expect(looking.flashBlindRemaining).toBeGreaterThan(away.flashBlindRemaining * 2);
  });

  it('smoke extinguishes molotov fire and HE disperses smoke + breaks L1 destructibles', () => {
    const ruleset = createDefaultCS2Ruleset();
    const world = new ChunkedWorld(createAbilityTestMap());
    const smokes: SmokeVolumeState[] = [];
    const fires: FireZoneState[] = [];
    const events: SimEvent[] = [];
    let volId = 1;

    // Detonate molotov at z = -2
    const molly: GrenadeProjectileState = {
      id: 1,
      kind: 'molotov',
      ownerId: 1,
      team: 'T',
      pos: { x: 0, y: 0.4, z: -2 },
      vel: { x: 0, y: 0, z: 0 },
      fuseRemaining: 0,
      settledTimer: 0,
      bounces: 1,
    };
    detonateCS2Grenade({
      grenade: molly,
      tick: 10,
      players: [],
      smokes,
      fires,
      world,
      ruleset,
      nextVolumeId: () => volId++,
      onDamageElement: (el, d, dir) => world.applyDamageToElement(el, d, dir, 10),
      events,
    });
    expect(fires).toHaveLength(1);

    // Detonate smoke over the fire -> extinguishes immediately
    const smokeG: GrenadeProjectileState = {
      id: 2,
      kind: 'smoke',
      ownerId: 2,
      team: 'CT',
      pos: { x: 0, y: 0.2, z: -2.2 },
      vel: { x: 0, y: 0, z: 0 },
      fuseRemaining: 0,
      settledTimer: 1,
      bounces: 1,
    };
    detonateCS2Grenade({
      grenade: smokeG,
      tick: 20,
      players: [],
      smokes,
      fires,
      world,
      ruleset,
      nextVolumeId: () => volId++,
      onDamageElement: (el, d, dir) => world.applyDamageToElement(el, d, dir, 20),
      events,
    });
    expect(smokes).toHaveLength(1);
    expect(fires).toHaveLength(0);

    // Step zones gently to confirm fire stays gone
    stepActiveZones({ dt: 1 / 64, tick: 21, players: [], smokes, fires, ruleset, events });
    expect(fires).toHaveLength(0);

    // Detonate HE near smoke AND L1 glass wall (#201 at z=-3.1)
    const heG: GrenadeProjectileState = {
      id: 3,
      kind: 'hegrenade',
      ownerId: 1,
      team: 'T',
      pos: { x: 0, y: 0.6, z: -2.7 },
      vel: { x: 0, y: 0, z: 0 },
      fuseRemaining: 0,
      settledTimer: 0,
      bounces: 0,
    };
    detonateCS2Grenade({
      grenade: heG,
      tick: 40,
      players: [],
      smokes,
      fires,
      world,
      ruleset,
      nextVolumeId: () => volId++,
      onDamageElement: (el, d, dir) => world.applyDamageToElement(el, d, dir, 40),
      events,
    });

    expect(smokes[0].heClearedUntilTick).toBeGreaterThan(40);
    expect(events.some((e) => e.type === 'wall_break')).toBe(true);
    const rayThroughGlass = world.raycast({ x: 0, y: 1.0, z: 0 }, { x: 0, y: 0, z: -1 }, 6);
    expect(rayThroughGlass.hit).toBe(false);
  });
});
