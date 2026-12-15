import type {
  IWorldQuery,
  MatchState,
  PlayerState,
  SimEvent,
  WorldMutation,
} from '@duel/core';
import type {
  ReplayBookmark,
  ReplayDeltaFrame,
  ReplayFile,
  ReplayHeader,
  ReplayKeyframe,
  ReplayPlayerFrame,
} from './types';

export const REPLAY_KEYFRAME_INTERVAL = 320; // ~5 seconds at 64Hz

function snapshotPlayerFrame(p: PlayerState): ReplayPlayerFrame {
  const activeRt =
    p.activeSlot === 0
      ? p.primaryWeapon
      : p.activeSlot === 1
        ? p.secondaryWeapon
        : p.activeSlot === 2
          ? p.meleeWeapon
          : null;

  const grenadeWeaponId =
    p.activeSlot === 3
      ? 'cs2_hegrenade'
      : p.activeSlot === 4
        ? 'cs2_flashbang'
        : p.activeSlot === 5
          ? 'cs2_smoke'
          : p.activeSlot === 6
            ? 'cs2_molotov'
            : p.meleeWeapon.weaponId;

  return {
    id: p.id,
    name: p.name,
    team: p.team,
    alive: p.alive,
    pos: { x: p.pos.x, y: p.pos.y, z: p.pos.z },
    vel: { x: p.vel.x, y: p.vel.y, z: p.vel.z },
    yaw: p.yaw,
    pitch: p.pitch,
    cameraRollDeg: p.cameraRollDeg,
    stance: p.stance,
    hp: p.hp,
    armor: p.armor,
    hasHelmet: p.hasHelmet,
    weaponId: activeRt ? activeRt.weaponId : grenadeWeaponId,
    magAmmo: activeRt ? activeRt.magAmmo : 0,
    reserveAmmo: activeRt ? activeRt.reserveAmmo : 0,
    scopeLevel: activeRt ? activeRt.scopeLevel : 0,
    reloadRemaining: activeRt ? activeRt.reloadRemaining : 0,
    flashBlindRemaining: p.flashBlindRemaining,
    activeSlot: p.activeSlot,
    kills: p.kills,
    deaths: p.deaths,
    damageDealt: p.damageDealt,
  };
}

export class ReplayRecorder {
  private header: ReplayHeader;
  private bookmarks: ReplayBookmark[] = [];
  private keyframes: ReplayKeyframe[] = [];
  private frames: ReplayDeltaFrame[] = [];
  private recentKillTicksByPlayer = new Map<number, number[]>();

  constructor(initialState: MatchState, replayCode = '') {
    this.header = {
      magic: 'DUELRPL1',
      formatVersion: 1,
      matchId: initialState.matchId,
      replayCode,
      createdAt: new Date().toISOString(),
      mapId: initialState.ruleset.map.selection.mapId,
      ruleset: JSON.parse(JSON.stringify(initialState.ruleset)),
      tickRate: initialState.ruleset.global.rules.tickRate,
      totalTicks: 0,
      roster: initialState.players.map((p) => ({
        id: p.id,
        name: p.name,
        team: p.team,
        isBot: p.isBot,
      })),
    };
  }

  setReplayCode(code: string): void {
    this.header.replayCode = code;
  }

  recordTick(
    state: MatchState,
    events: SimEvent[],
    mutations: WorldMutation[],
    world: IWorldQuery,
  ): void {
    const tickRate = this.header.tickRate;
    const playerFrames = state.players.map(snapshotPlayerFrame);
    const grenadesCopy = state.grenades.map((g) => ({ ...g, pos: { ...g.pos }, vel: { ...g.vel } }));
    const smokesCopy = state.smokes.map((s) => ({
      ...s,
      center: { ...s.center },
      carvedHoles: s.carvedHoles.map((h) => ({ ...h })),
    }));
    const firesCopy = state.fires.map((f) => ({ ...f, center: { ...f.center } }));

    // Sync roster with any mid-match joiners
    for (const p of state.players) {
      if (!this.header.roster.some((r) => r.id === p.id)) {
        this.header.roster.push({ id: p.id, name: p.name, team: p.team, isBot: p.isBot });
      }
    }

    const isRoundBoundary = events.some((e) => e.type === 'round_start');
    if (
      this.keyframes.length === 0 ||
      state.tick % REPLAY_KEYFRAME_INTERVAL === 0 ||
      isRoundBoundary
    ) {
      this.keyframes.push({
        tick: state.tick,
        phase: state.phase,
        roundNumber: state.roundNumber,
        phaseRemainingSec: state.phaseRemainingSec,
        scoreT: state.scoreT,
        scoreCT: state.scoreCT,
        worldMutationSeq: world.getMutationSeq(),
        worldSnapshot: world.captureDestructionSnapshot(),
        players: playerFrames,
        grenades: grenadesCopy,
        smokes: smokesCopy,
        fires: firesCopy,
      });
    }

    this.frames.push({
      tick: state.tick,
      phase: state.phase,
      roundNumber: state.roundNumber,
      phaseRemainingSec: state.phaseRemainingSec,
      scoreT: state.scoreT,
      scoreCT: state.scoreCT,
      players: playerFrames,
      grenades: grenadesCopy,
      smokes: smokesCopy,
      fires: firesCopy,
      events: events.map((e) => ({ ...e })),
      mutations: mutations.map((m) => ({ ...m })),
    });

    // Generate Timeline Bookmarks
    const timeSec = state.tick / tickRate;
    for (const ev of events) {
      if (ev.type === 'round_start') {
        this.bookmarks.push({
          tick: state.tick,
          timeSec,
          type: 'round_start',
          label: `Round ${ev.roundNumber} Start`,
        });
      } else if (ev.type === 'round_end') {
        this.bookmarks.push({
          tick: state.tick,
          timeSec,
          type: 'round_end',
          label: `Round ${ev.roundNumber} (${ev.winnerTeam})`,
        });
      } else if (ev.type === 'kill') {
        const killer = state.players.find((p) => p.id === ev.attackerId);
        const victim = state.players.find((p) => p.id === ev.victimId);
        const history = this.recentKillTicksByPlayer.get(ev.attackerId) ?? [];
        const windowTicks = 4 * tickRate;
        const recent = history.filter((t) => state.tick - t <= windowTicks);
        recent.push(state.tick);
        this.recentKillTicksByPlayer.set(ev.attackerId, recent);

        const isMultikill = recent.length >= 2;
        this.bookmarks.push({
          tick: state.tick,
          timeSec,
          type: isMultikill ? 'multikill' : ev.headshot ? 'headshot' : 'kill',
          actorId: ev.attackerId,
          targetId: ev.victimId,
          weaponId: ev.weaponId,
          label: `${killer?.name ?? `#${ev.attackerId}`} ${ev.headshot ? '[HS]' : ''}→ ${victim?.name ?? `#${ev.victimId}`}`,
        });
      } else if (ev.type === 'wall_break') {
        this.bookmarks.push({
          tick: state.tick,
          timeSec,
          type: 'wall_break',
          label: `Destruction (${ev.material})`,
        });
      }
    }

    this.header.totalTicks = state.tick;
  }

  finalize(): ReplayFile {
    return {
      header: { ...this.header },
      bookmarks: [...this.bookmarks],
      keyframes: [...this.keyframes],
      frames: [...this.frames],
    };
  }
}
