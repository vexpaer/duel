import type {
  FireZoneState,
  GrenadeProjectileState,
  MatchPhase,
  MatchRuleset,
  SimEvent,
  SmokeVolumeState,
  StanceKind,
  TeamId,
  Vec3,
  WorldDestructionSnapshot,
  WorldMutation,
} from '@duel/core';

export type ReplayBookmarkType =
  | 'round_start'
  | 'round_end'
  | 'kill'
  | 'headshot'
  | 'multikill'
  | 'wall_break';

export interface ReplayBookmark {
  tick: number;
  timeSec: number;
  type: ReplayBookmarkType;
  actorId?: number;
  targetId?: number;
  weaponId?: string;
  label: string;
}

export interface ReplayRosterEntry {
  id: number;
  name: string;
  team: TeamId;
  isBot: boolean;
}

export interface ReplayHeader {
  magic: 'DUELRPL1';
  formatVersion: 1;
  matchId: string;
  replayCode: string;
  createdAt: string;
  mapId: string;
  ruleset: MatchRuleset;
  tickRate: number;
  totalTicks: number;
  roster: ReplayRosterEntry[];
}

export interface ReplayPlayerFrame {
  id: number;
  name: string;
  team: TeamId;
  alive: boolean;
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  pitch: number;
  cameraRollDeg: number;
  stance: StanceKind;
  hp: number;
  armor: number;
  hasHelmet: boolean;
  weaponId: string;
  magAmmo: number;
  reserveAmmo: number;
  scopeLevel: number;
  reloadRemaining: number;
  flashBlindRemaining: number;
  activeSlot: number;
  kills: number;
  deaths: number;
  damageDealt: number;
}

export interface ReplayKeyframe {
  tick: number;
  phase: MatchPhase;
  roundNumber: number;
  phaseRemainingSec: number;
  scoreT: number;
  scoreCT: number;
  worldMutationSeq: number;
  worldSnapshot: WorldDestructionSnapshot;
  players: ReplayPlayerFrame[];
  grenades: GrenadeProjectileState[];
  smokes: SmokeVolumeState[];
  fires: FireZoneState[];
}

export interface ReplayDeltaFrame {
  tick: number;
  phase: MatchPhase;
  roundNumber: number;
  phaseRemainingSec: number;
  scoreT: number;
  scoreCT: number;
  players: ReplayPlayerFrame[];
  grenades: GrenadeProjectileState[];
  smokes: SmokeVolumeState[];
  fires: FireZoneState[];
  events: SimEvent[];
  mutations: WorldMutation[];
}

export interface ReplayFile {
  header: ReplayHeader;
  bookmarks: ReplayBookmark[];
  keyframes: ReplayKeyframe[];
  frames: ReplayDeltaFrame[];
}

export type ReplayCameraMode = '1p' | '3p' | 'freecam' | 'overhead';

export type ReplaySpeed = 0.1 | 0.25 | 0.5 | 1 | 1.5 | 2 | 4;

export interface CameraBookmark {
  slot: number;
  position: Vec3;
  yaw: number;
  pitch: number;
  fov: number;
}
