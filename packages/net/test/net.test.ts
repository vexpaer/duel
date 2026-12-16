import { describe, expect, it } from 'vitest';
import {
  BUTTON,
  createDefaultCS2Ruleset,
  createEmptyUserCmd,
  mergeRulesetOverrides,
  type MapDocument,
} from '@duel/core';
import {
  decodeSnapshotDelta,
  decodeUserCmdBatch,
  encodeSnapshotDelta,
  encodeUserCmdBatch,
  MatchSimulation,
  type WorldSnapshotPacket,
} from '../src/index';
import { getMapById, PRESET_CS2_CARGO_SHIP } from '../../presets/src/index';

function buildDuelTestMap(): MapDocument {
  return {
    version: 1,
    id: 'net_duel',
    name: 'Net Duel',
    description: '',
    tags: [],
    bounds: { min: { x: -30, y: -5, z: -30 }, max: { x: 30, y: 20, z: 30 } },
    baseGeometry: [
      { id: 'floor', min: { x: -20, y: -1, z: -20 }, max: { x: 20, y: 0, z: 20 }, material: 'concrete' },
    ],
    structuralElements: [],
    semanticZones: [
      { id: 'st', kind: 'spawn_t', min: { x: -1, y: 0, z: 4 }, max: { x: 1, y: 2, z: 6 }, yaw: 0 },
      { id: 'sct', kind: 'spawn_ct', min: { x: -1, y: 0, z: -6 }, max: { x: 1, y: 2, z: -4 }, yaw: Math.PI },
    ],
    interactives: [],
  };
}

describe('@duel/net Binary Protocol & 1v1 MatchSimulation', () => {
  it('encodes and decodes UserCmdBatch and SnapshotDelta losslessly', () => {
    const cmd = createEmptyUserCmd(42, 128);
    cmd.subtick = 0.5;
    cmd.yaw = 1.25;
    cmd.pitch = -0.35;
    cmd.forwardMove = 1;
    cmd.sideMove = -1;
    cmd.buttons = BUTTON.FIRE | BUTTON.JUMP;
    cmd.weaponSlot = 0;

    const batchBytes = encodeUserCmdBatch([cmd]);
    const decodedCmds = decodeUserCmdBatch(batchBytes);
    expect(decodedCmds).toHaveLength(1);
    expect(decodedCmds[0].seq).toBe(42);
    expect(decodedCmds[0].tick).toBe(128);
    expect(decodedCmds[0].yaw).toBeCloseTo(1.25, 3);
    expect(decodedCmds[0].pitch).toBeCloseTo(-0.35, 3);
    expect(decodedCmds[0].buttons).toBe(BUTTON.FIRE | BUTTON.JUMP);

    const snap: WorldSnapshotPacket = {
      tick: 300,
      phase: 'round_active',
      roundNumber: 2,
      phaseRemainingSec: 45.5,
      scoreT: 1,
      scoreCT: 0,
      players: [
        {
          id: 1,
          team: 'T',
          alive: true,
          stance: 'standing',
          hasHelmet: true,
          onGround: true,
          isSliding: false,
          isWallrunning: false,
          activeSlot: 0,
          weaponId: 'cs2_ak47',
          pos: { x: 1.5, y: 0, z: 4.25 },
          vel: { x: 0.2, y: 0, z: -2.1 },
          yaw: 0.4,
          pitch: -0.1,
          cameraRollDeg: 0,
          hp: 84,
          armor: 96,
          magAmmo: 27,
          reserveAmmo: 90,
          scopeLevel: 0,
          reloadRemaining: 0,
          flashBlindRemaining: 0,
          kills: 1,
          deaths: 0,
          damageDealt: 111,
          money: 3500,
          pingMs: 18,
          lastProcessedInputSeq: 42,
          grenades: { flashbang: 1, smoke: 1, hegrenade: 0, molotov: 1 },
          aimPunchPitchDeg: 0.8,
          aimPunchYawDeg: -0.2,
          inaccuracyTotal: 0.008,
          deployRemaining: 0.35,
          deployTotal: 1.0,
          reloadTotal: 2.5,
          inspectRemaining: 1.2,
          silencerDetached: false,
          meleeSwingCount: 3,
          lastMeleeHeavy: true,
          grenadePinPulled: false,
          grenadeThrowAnim: 0.12,
        },
      ],
      grenades: [],
      smokes: [],
      fires: [],
      events: [],
      mutations: [],
    };

    const snapBytes = encodeSnapshotDelta(snap);
    const decodedSnap = decodeSnapshotDelta(snapBytes);
    expect(decodedSnap.tick).toBe(300);
    expect(decodedSnap.phase).toBe('round_active');
    expect(decodedSnap.scoreT).toBe(1);
    expect(decodedSnap.players).toHaveLength(1);
    expect(decodedSnap.players[0].weaponId).toBe('cs2_ak47');
    expect(decodedSnap.players[0].hp).toBe(84);
    expect(decodedSnap.players[0].money).toBe(3500);
    expect(decodedSnap.players[0].deployRemaining).toBeCloseTo(0.35, 2);
    expect(decodedSnap.players[0].deployTotal).toBeCloseTo(1.0, 2);
    expect(decodedSnap.players[0].reloadTotal).toBeCloseTo(2.5, 2);
    expect(decodedSnap.players[0].inspectRemaining).toBeCloseTo(1.2, 2);
    expect(decodedSnap.players[0].silencerDetached).toBe(false);
    expect(decodedSnap.players[0].meleeSwingCount).toBe(3);
    expect(decodedSnap.players[0].lastMeleeHeavy).toBe(true);
    expect(decodedSnap.players[0].grenadePinPulled).toBe(false);
    expect(decodedSnap.players[0].grenadeThrowAnim).toBeCloseTo(0.12, 2);
  });

  it('runs a full 1v1 duel round: shot registration, kill, score/economy, and replay output', () => {
    const ruleset = mergeRulesetOverrides(createDefaultCS2Ruleset(), {
      global: {
        match: {
          warmupEnabled: false,
          freezeTimeSec: 0,
          postRoundTimeSec: 1.5,
        },
        rules: {
          economyMode: 'free_loadout',
          replayRecordingEnabled: true,
        },
      },
    });

    const sim = new MatchSimulation({
      matchId: 'test_match_1v1',
      matchSeed: 777,
      ruleset,
      mapDoc: buildDuelTestMap(),
    });

    const pT = sim.addPlayer('Shooter', 'T', false);
    const pCT = sim.addPlayer('Target', 'CT', false);
    sim.startMatch();

    // Advance 1 tick so freeze time ends immediately
    sim.stepTick();
    expect(sim.state.phase).toBe('round_active');

    // Align T at (0, 0, 5) aiming straight -Z toward CT at (0, 0, -5) head height
    pT.pos = { x: 0, y: 0, z: 5 };
    pT.vel = { x: 0, y: 0, z: 0 };
    pT.activeSlot = 0;
    if (pT.primaryWeapon) pT.primaryWeapon.deployRemaining = 0;

    pCT.pos = { x: 0, y: 0, z: -5 };
    pCT.vel = { x: 0, y: 0, z: 0 };

    // Fire 1 AK-47 bullet directly into CT head (head center is ~1.63m vs eye ~1.6256m)
    const fireCmd = createEmptyUserCmd(10, sim.state.tick + 1);
    fireCmd.yaw = 0;
    fireCmd.pitch = 0;
    fireCmd.buttons = BUTTON.FIRE;
    sim.enqueueUserCmds(pT.id, [fireCmd]);

    const res = sim.stepTick();
    expect(res.events.some((e) => e.type === 'hit' && e.attackerId === pT.id)).toBe(true);
    expect(res.events.some((e) => e.type === 'kill' && e.victimId === pCT.id)).toBe(true);
    expect(pCT.alive).toBe(false);
    expect(sim.state.scoreT).toBe(1);
    expect(sim.state.phase).toBe('round_post');

    const replay = sim.finalizeReplay('NET1V1');
    expect(replay).not.toBeNull();
    expect(replay?.header.replayCode).toBe('NET1V1');
    expect(replay?.bookmarks.some((b) => b.type === 'kill' || b.type === 'headshot')).toBe(true);
  });

  it('supports CS2 hold-to-pull-pin and release-to-throw grenade lifecycle', () => {
    const ruleset = mergeRulesetOverrides(createDefaultCS2Ruleset(), {
      global: {
        match: { warmupEnabled: false, freezeTimeSec: 0 },
        rules: { economyMode: 'free_loadout' },
      },
    });
    const sim = new MatchSimulation({
      matchId: 'test_nade_pin',
      matchSeed: 101,
      ruleset,
      mapDoc: buildDuelTestMap(),
    });
    const pT = sim.addPlayer('Thrower', 'T', false);
    sim.addPlayer('Target', 'CT', false);
    sim.startMatch();
    sim.stepTick();
    expect(sim.state.phase).toBe('round_active');

    pT.activeSlot = 3; // HE Grenade
    const startCount = pT.grenades.hegrenade;
    expect(startCount).toBeGreaterThanOrEqual(1);

    // Tick 1: pull pin (hold FIRE) -> projectile NOT yet spawned
    const pullCmd = createEmptyUserCmd(10, sim.state.tick + 1);
    pullCmd.buttons = BUTTON.FIRE;
    sim.enqueueUserCmds(pT.id, [pullCmd]);
    sim.stepTick();
    expect(pT.grenadePinPulled).toBe(true);
    expect(sim.state.grenades).toHaveLength(0);

    // Tick 2: release trigger -> grenade launches and throw animation starts
    const releaseCmd = createEmptyUserCmd(11, sim.state.tick + 1);
    releaseCmd.buttons = 0;
    sim.enqueueUserCmds(pT.id, [releaseCmd]);
    const throwOut = sim.stepTick();
    expect(pT.grenadePinPulled).toBe(false);
    expect(pT.grenadeThrowAnim).toBeGreaterThan(0);
    expect(sim.state.grenades).toHaveLength(1);
    expect(sim.state.grenades[0].kind).toBe('hegrenade');
    expect(pT.grenades.hegrenade).toBe(startCount - 1);
    expect(throwOut.events.some((e) => e.type === 'grenade_throw' && e.kind === 'hegrenade')).toBe(true);
  });

  it('allows free_loadout weapon swapping and overwrites on PRESET_CS2_CARGO_SHIP', () => {
    const sim = new MatchSimulation({
      matchId: 'test_cargo_buy',
      matchSeed: 202,
      ruleset: PRESET_CS2_CARGO_SHIP,
      mapDoc: getMapById('cargo_ship'),
      mapResolver: getMapById,
    });
    const pT = sim.addPlayer('Buyer', 'T', false);
    sim.addPlayer('BotCT', 'CT', true);
    sim.startMatch();

    expect(pT.primaryWeapon?.weaponId).toBe('cs2_ak47');

    // Swap primary: AK-47 -> M4A1-S -> AWP
    expect(sim.buyItem(pT.id, 'cs2_m4a1s')).toBe(true);
    expect(pT.primaryWeapon?.weaponId).toBe('cs2_m4a1s');
    expect(pT.primaryWeapon?.magAmmo).toBe(20);
    expect(pT.activeSlot).toBe(0);

    expect(sim.buyItem(pT.id, 'cs2_awp')).toBe(true);
    expect(pT.primaryWeapon?.weaponId).toBe('cs2_awp');
    expect(pT.primaryWeapon?.magAmmo).toBe(5);
    expect(pT.activeSlot).toBe(0);

    // Swap secondary: Deagle -> USP-S -> Zeus
    expect(sim.buyItem(pT.id, 'cs2_usps')).toBe(true);
    expect(pT.secondaryWeapon?.weaponId).toBe('cs2_usps');
    expect(pT.activeSlot).toBe(1);

    expect(sim.buyItem(pT.id, 'cs2_zeus')).toBe(true);
    expect(pT.secondaryWeapon?.weaponId).toBe('cs2_zeus');
    expect(pT.activeSlot).toBe(1);
  });
});
