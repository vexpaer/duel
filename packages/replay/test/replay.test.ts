import { describe, expect, it } from 'vitest';
import {
  createDefaultCS2Ruleset,
  createDefaultWeaponRuntime,
  type MapDocument,
  type MatchRuleset,
  type MatchState,
  type PlayerState,
  type SimEvent,
  type TeamId,
  type WorldMutation,
} from '@duel/core';
import { ChunkedWorld } from '@duel/world';
import {
  decodeReplayBinary,
  encodeReplayBinary,
  ReplayPlayer,
  ReplayRecorder,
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
    pos: { x: 0, y: 0, z: 2 },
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

function buildReplayTestWorld() {
  const map: MapDocument = {
    version: 1,
    id: 'replay_arena',
    name: 'Replay Arena',
    description: '',
    tags: [],
    bounds: { min: { x: -30, y: -5, z: -30 }, max: { x: 30, y: 20, z: 30 } },
    baseGeometry: [
      { id: 'floor', min: { x: -20, y: -1, z: -20 }, max: { x: 20, y: 0, z: 20 }, material: 'concrete' },
    ],
    structuralElements: [
      {
        id: 50,
        name: 'break_glass',
        min: { x: -2, y: 0, z: -5.1 },
        max: { x: 2, y: 2.5, z: -4.9 },
        material: 'glass',
        destructible: true,
        maxHp: 40,
      },
    ],
    semanticZones: [],
    interactives: [],
  };
  return { map, world: new ChunkedWorld(map) };
}

describe('@duel/replay Binary Codec & Bidirectional World Seek', () => {
  it('records, encodes/decodes .duelreplay, and seeks backward/forward restoring destroyed walls', async () => {
    const ruleset = createDefaultCS2Ruleset();
    const { world } = buildReplayTestWorld();
    const p1 = makePlayer(1, 'Alpha', 'T', ruleset);

    const state: MatchState = {
      matchId: 'match_rpl_1',
      matchSeed: 999,
      tick: 0,
      elapsedSec: 0,
      phase: 'round_active',
      phaseRemainingSec: 60,
      roundNumber: 1,
      scoreT: 0,
      scoreCT: 0,
      ruleset,
      players: [p1],
      grenades: [],
      smokes: [],
      fires: [],
      hostPlayerId: 1,
    };

    const recorder = new ReplayRecorder(state, 'RPL42');

    // Run 350 ticks (> REPLAY_KEYFRAME_INTERVAL=320 so multiple keyframes exist), break glass at tick 200
    for (let tick = 1; tick <= 350; tick++) {
      state.tick = tick;
      state.elapsedSec = tick / 64;
      p1.pos.z = 2 - tick * 0.01;
      const events: SimEvent[] = [];
      const muts: WorldMutation[] = [];

      if (tick === 200) {
        const mut = world.applyDamageToElement(50, 80, { x: 0, y: 0, z: -1 }, tick);
        if (mut) {
          muts.push(mut);
          events.push({
            type: 'wall_break',
            tick,
            mutation: mut,
            pos: { x: 0, y: 1, z: -5 },
            material: 'glass',
          });
        }
      }

      recorder.recordTick(state, events, muts, world);
    }

    const recorded = recorder.finalize();
    expect(recorded.frames).toHaveLength(350);
    expect(recorded.keyframes.length).toBeGreaterThanOrEqual(2);
    expect(recorded.bookmarks.some((b) => b.type === 'wall_break' && b.tick === 200)).toBe(true);

    // Binary encode/decode roundtrip
    const encoded = await encodeReplayBinary(recorded);
    const decoded = await decodeReplayBinary(encoded);

    expect(decoded.header.magic).toBe('DUELRPL1');
    expect(decoded.header.replayCode).toBe('RPL42');
    expect(decoded.frames).toHaveLength(350);
    expect(decoded.bookmarks).toHaveLength(recorded.bookmarks.length);
    expect(decoded.frames[199].mutations).toHaveLength(1);

    // Bidirectional ReplayPlayer seek check on fresh ChunkedWorld
    const { world: playbackWorld } = buildReplayTestWorld();
    const player = new ReplayPlayer(decoded, playbackWorld);

    // Seek forward past tick 200 -> wall should be broken
    player.seekToTick(260);
    const hitAfter = playbackWorld.raycast({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: -1 }, 10);
    expect(hitAfter.hit).toBe(false);

    // Seek backward before tick 200 -> wall MUST be restored!
    player.seekToTick(100);
    const hitBefore = playbackWorld.raycast({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: -1 }, 10);
    expect(hitBefore.hit).toBe(true);
    expect(hitBefore.elementId).toBe(50);

    const interp = player.getInterpolatedState();
    expect(interp.players[0].pos.z).toBeCloseTo(2 - 100 * 0.01, 2);

    // Seek forward again past keyframe 320 -> wall should be broken again!
    player.seekToTick(340);
    const hitEnd = playbackWorld.raycast({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: -1 }, 10);
    expect(hitEnd.hit).toBe(false);
  });
});
