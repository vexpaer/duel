import type {
  FireZoneState,
  GrenadeInventory,
  GrenadeProjectileState,
  MatchPhase,
  MatchRuleset,
  SimEvent,
  SmokeVolumeState,
  StanceKind,
  TeamId,
  UserCmd,
  Vec3,
  WorldMutation,
} from '@duel/core';

export const MSG = {
  JOIN_ROOM: 0x01,
  USER_CMD_BATCH: 0x02,
  ROOM_CONTROL: 0x03,

  WELCOME: 0x11,
  ROOM_STATE: 0x12,
  SNAPSHOT_DELTA: 0x13,
  REPLAY_AVAILABLE: 0x14,
  PONG: 0x15,
  ERROR: 0x16,
} as const;

export type BotDifficulty = 'static' | 'strafe' | 'duel_easy' | 'duel_normal' | 'duel_hard';

export type RoomControlMessage =
  | { action: 'switch_team'; team: TeamId }
  | { action: 'set_ready'; ready: boolean }
  | { action: 'start_match' }
  | { action: 'return_lobby' }
  | { action: 'add_bot'; team?: TeamId; difficulty?: BotDifficulty }
  | { action: 'remove_bot'; playerId?: number }
  | { action: 'set_bot_difficulty'; difficulty: BotDifficulty }
  | { action: 'update_ruleset'; ruleset: MatchRuleset }
  | { action: 'buy_item'; itemId: string }
  | { action: 'select_loadout'; primaryId: string; secondaryId: string }
  | { action: 'save_replay' }
  | { action: 'chat'; text: string }
  | { action: 'ping'; clientTs: number };

export interface RoomRosterPlayer {
  id: number;
  name: string;
  team: TeamId;
  isBot: boolean;
  ready: boolean;
  pingMs: number;
  kills: number;
  deaths: number;
  damageDealt: number;
  money: number;
}

export interface RoomStatePayload {
  roomCode: string;
  roomName: string;
  hostPlayerId: number;
  phase: MatchPhase;
  roundNumber: number;
  scoreT: number;
  scoreCT: number;
  phaseRemainingSec: number;
  ruleset: MatchRuleset;
  roster: RoomRosterPlayer[];
  botDifficulty: BotDifficulty;
  chat: Array<{ sender: string; text: string; ts: number }>;
}

export interface SnapshotPlayerState {
  id: number;
  team: TeamId;
  alive: boolean;
  stance: StanceKind;
  hasHelmet: boolean;
  onGround: boolean;
  isSliding: boolean;
  isWallrunning: boolean;
  activeSlot: number;
  weaponId: string;
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  pitch: number;
  cameraRollDeg: number;
  hp: number;
  armor: number;
  magAmmo: number;
  reserveAmmo: number;
  scopeLevel: number;
  reloadRemaining: number;
  flashBlindRemaining: number;
  kills: number;
  deaths: number;
  damageDealt: number;
  money: number;
  pingMs: number;
  lastProcessedInputSeq: number;
  grenades: GrenadeInventory;
  aimPunchPitchDeg: number;
  aimPunchYawDeg: number;
  inaccuracyTotal: number;
  deployRemaining: number;
  deployTotal: number;
  reloadTotal: number;
  inspectRemaining: number;
  silencerDetached: boolean;
  meleeSwingCount: number;
  lastMeleeHeavy: boolean;
  grenadePinPulled: boolean;
  grenadeThrowAnim: number;
}

export interface WorldSnapshotPacket {
  tick: number;
  phase: MatchPhase;
  roundNumber: number;
  phaseRemainingSec: number;
  scoreT: number;
  scoreCT: number;
  players: SnapshotPlayerState[];
  grenades: GrenadeProjectileState[];
  smokes: SmokeVolumeState[];
  fires: FireZoneState[];
  events: SimEvent[];
  mutations: WorldMutation[];
}

export type ServerMessage =
  | { type: typeof MSG.WELCOME; playerId: number; roomCode: string; tickRate: number }
  | { type: typeof MSG.ROOM_STATE; state: RoomStatePayload }
  | { type: typeof MSG.SNAPSHOT_DELTA; snapshot: WorldSnapshotPacket }
  | { type: typeof MSG.REPLAY_AVAILABLE; replayCode: string; matchId: string; totalTicks: number; mapId: string }
  | { type: typeof MSG.PONG; clientTs: number; serverTs: number }
  | { type: typeof MSG.ERROR; message: string };

export type ClientMessage =
  | { type: typeof MSG.JOIN_ROOM; playerName: string; preferredTeam?: TeamId }
  | { type: typeof MSG.USER_CMD_BATCH; cmds: UserCmd[] }
  | { type: typeof MSG.ROOM_CONTROL; control: RoomControlMessage };

const PHASE_TO_CODE: Record<MatchPhase, number> = {
  lobby: 0,
  warmup: 1,
  round_freeze: 2,
  round_active: 3,
  round_post: 4,
  post_match: 5,
};
const CODE_TO_PHASE: MatchPhase[] = [
  'lobby',
  'warmup',
  'round_freeze',
  'round_active',
  'round_post',
  'post_match',
];

const TEAM_TO_CODE: Record<TeamId, number> = { T: 0, CT: 1, SPECTATOR: 2, FFA: 3 };
const CODE_TO_TEAM: TeamId[] = ['T', 'CT', 'SPECTATOR', 'FFA'];

const STANCE_TO_CODE: Record<StanceKind, number> = {
  standing: 0,
  crouching: 1,
  air_crouching: 2,
};
const CODE_TO_STANCE: StanceKind[] = ['standing', 'crouching', 'air_crouching'];

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function encodeJsonPacket(type: number, payload: unknown): Uint8Array {
  const jsonBytes = encoder.encode(JSON.stringify(payload));
  const out = new Uint8Array(1 + jsonBytes.byteLength);
  out[0] = type;
  out.set(jsonBytes, 1);
  return out;
}

const CMD_STRIDE = 20;

export function encodeUserCmdBatch(cmds: UserCmd[]): Uint8Array {
  const count = Math.min(255, cmds.length);
  const out = new Uint8Array(2 + count * CMD_STRIDE);
  out[0] = MSG.USER_CMD_BATCH;
  out[1] = count;
  const dv = new DataView(out.buffer);
  for (let i = 0; i < count; i++) {
    const c = cmds[i];
    const off = 2 + i * CMD_STRIDE;
    dv.setUint32(off + 0, c.seq >>> 0, true);
    dv.setUint32(off + 4, c.tick >>> 0, true);
    dv.setUint8(off + 8, Math.max(0, Math.min(255, Math.round(c.subtick * 255))));
    dv.setInt16(off + 9, Math.round((c.yaw / Math.PI) * 32767), true);
    dv.setInt16(off + 11, Math.round((c.pitch / Math.PI) * 32767), true);
    dv.setInt8(off + 13, c.forwardMove | 0);
    dv.setInt8(off + 14, c.sideMove | 0);
    dv.setUint16(off + 15, c.buttons & 0xffff, true);
    dv.setUint8(off + 17, c.weaponSlot & 0xff);
    dv.setUint8(off + 18, c.abilityTrigger & 0xff);
    dv.setUint8(off + 19, c.hasNewDirectionalPress ? 1 : 0);
  }
  return out;
}

export function decodeUserCmdBatch(bytes: Uint8Array): UserCmd[] {
  const count = bytes[1];
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: UserCmd[] = [];
  for (let i = 0; i < count; i++) {
    const off = 2 + i * CMD_STRIDE;
    if (off + CMD_STRIDE > bytes.byteLength) break;
    out.push({
      seq: dv.getUint32(off + 0, true),
      tick: dv.getUint32(off + 4, true),
      subtick: dv.getUint8(off + 8) / 255,
      yaw: (dv.getInt16(off + 9, true) / 32767) * Math.PI,
      pitch: (dv.getInt16(off + 11, true) / 32767) * Math.PI,
      forwardMove: dv.getInt8(off + 13),
      sideMove: dv.getInt8(off + 14),
      buttons: dv.getUint16(off + 15, true),
      weaponSlot: dv.getUint8(off + 17),
      abilityTrigger: dv.getUint8(off + 18),
      hasNewDirectionalPress: dv.getUint8(off + 19) !== 0,
    });
  }
  return out;
}

export function encodeClientMessage(msg: ClientMessage): Uint8Array {
  if (msg.type === MSG.USER_CMD_BATCH) {
    return encodeUserCmdBatch(msg.cmds);
  }
  if (msg.type === MSG.JOIN_ROOM) {
    return encodeJsonPacket(MSG.JOIN_ROOM, {
      playerName: msg.playerName,
      preferredTeam: msg.preferredTeam,
    });
  }
  return encodeJsonPacket(MSG.ROOM_CONTROL, msg.control);
}

export function decodeClientMessage(bytes: Uint8Array): ClientMessage {
  const type = bytes[0];
  if (type === MSG.USER_CMD_BATCH) {
    return { type: MSG.USER_CMD_BATCH, cmds: decodeUserCmdBatch(bytes) };
  }
  const payload = JSON.parse(decoder.decode(bytes.subarray(1)));
  if (type === MSG.JOIN_ROOM) {
    return { type: MSG.JOIN_ROOM, ...payload };
  }
  return { type: MSG.ROOM_CONTROL, control: payload };
}

const SNAP_PLAYER_STRIDE = 78;

export function encodeSnapshotDelta(snap: WorldSnapshotPacket): Uint8Array {
  const weaponTable: string[] = [];
  const weaponIdx = new Map<string, number>();
  const getWIdx = (w: string): number => {
    let idx = weaponIdx.get(w);
    if (idx === undefined) {
      idx = weaponTable.length;
      weaponTable.push(w);
      weaponIdx.set(w, idx);
    }
    return idx;
  };
  for (const p of snap.players) getWIdx(p.weaponId);

  const tailObj = {
    weaponTable,
    grenades: snap.grenades,
    smokes: snap.smokes,
    fires: snap.fires,
    events: snap.events,
    mutations: snap.mutations,
  };
  const tailBytes = encoder.encode(JSON.stringify(tailObj));

  const headerSize = 14;
  const playersSize = snap.players.length * SNAP_PLAYER_STRIDE;
  const out = new Uint8Array(headerSize + playersSize + 4 + tailBytes.byteLength);
  const dv = new DataView(out.buffer);

  dv.setUint8(0, MSG.SNAPSHOT_DELTA);
  dv.setUint32(1, snap.tick >>> 0, true);
  dv.setUint8(5, PHASE_TO_CODE[snap.phase] ?? 0);
  dv.setUint16(6, snap.roundNumber, true);
  dv.setUint16(8, Math.min(65535, Math.round(snap.phaseRemainingSec * 100)), true);
  dv.setUint8(10, snap.scoreT & 0xff);
  dv.setUint8(11, snap.scoreCT & 0xff);
  dv.setUint16(12, snap.players.length, true);

  for (let i = 0; i < snap.players.length; i++) {
    const p = snap.players[i];
    const off = headerSize + i * SNAP_PLAYER_STRIDE;
    dv.setUint16(off + 0, p.id, true);
    const flags =
      (TEAM_TO_CODE[p.team] & 0x3) |
      ((STANCE_TO_CODE[p.stance] & 0x3) << 2) |
      ((p.alive ? 1 : 0) << 4) |
      ((p.hasHelmet ? 1 : 0) << 5) |
      ((p.onGround ? 1 : 0) << 6) |
      ((p.isSliding ? 1 : 0) << 7);
    dv.setUint8(off + 2, flags);
    dv.setUint8(off + 3, (p.activeSlot & 0x1f) | ((p.isWallrunning ? 1 : 0) << 5));
    dv.setUint16(off + 4, getWIdx(p.weaponId), true);

    dv.setFloat32(off + 6, p.pos.x, true);
    dv.setFloat32(off + 10, p.pos.y, true);
    dv.setFloat32(off + 14, p.pos.z, true);
    dv.setFloat32(off + 18, p.vel.x, true);
    dv.setFloat32(off + 22, p.vel.y, true);
    dv.setFloat32(off + 26, p.vel.z, true);

    dv.setInt16(off + 30, Math.round((p.yaw / Math.PI) * 32767), true);
    dv.setInt16(off + 32, Math.round((p.pitch / Math.PI) * 32767), true);
    dv.setInt16(off + 34, Math.round((p.cameraRollDeg / 180) * 32767), true);

    dv.setUint16(off + 36, Math.max(0, Math.round(p.hp)), true);
    dv.setUint16(off + 38, Math.max(0, Math.round(p.armor)), true);
    dv.setUint16(off + 40, Math.max(0, p.magAmmo), true);
    dv.setUint16(off + 42, Math.max(0, p.reserveAmmo), true);
    dv.setUint8(off + 44, p.scopeLevel & 0xff);
    dv.setUint8(off + 45, ((p.grenades.flashbang & 0x3) << 0) | ((p.grenades.smoke & 0x3) << 2) | ((p.grenades.hegrenade & 0x3) << 4) | ((p.grenades.molotov & 0x3) << 6));
    dv.setUint16(off + 46, Math.min(65535, Math.round(p.reloadRemaining * 1000)), true);
    dv.setUint16(off + 48, Math.min(65535, Math.round(p.flashBlindRemaining * 1000)), true);
    dv.setUint16(off + 50, p.kills, true);
    dv.setUint16(off + 52, p.deaths, true);
    dv.setUint16(off + 54, p.money, true);
    dv.setUint16(off + 56, Math.min(65535, Math.round(p.pingMs)), true);
    dv.setUint32(off + 58, p.lastProcessedInputSeq >>> 0, true);
    dv.setUint32(off + 62, Math.max(0, Math.round(p.damageDealt)), true);
    dv.setInt16(off + 66, Math.round(p.aimPunchPitchDeg * 100), true);
    dv.setInt16(off + 68, Math.round(p.aimPunchYawDeg * 100), true);
    dv.setUint16(off + 70, Math.min(65535, Math.round(p.inaccuracyTotal * 10000)), true);
    dv.setUint8(off + 72, Math.min(255, Math.round(p.deployRemaining * 100)));
    dv.setUint8(off + 73, Math.min(255, Math.round(p.deployTotal * 100)));
    dv.setUint8(off + 74, Math.min(255, Math.round(p.reloadTotal * 50)));
    dv.setUint8(off + 75, Math.min(255, Math.round(p.inspectRemaining * 50)));
    dv.setUint8(off + 76, Math.min(255, Math.round(p.grenadeThrowAnim * 200)));
    const flags2 =
      (p.silencerDetached ? 1 : 0) |
      (p.lastMeleeHeavy ? 2 : 0) |
      (p.grenadePinPulled ? 4 : 0) |
      ((p.meleeSwingCount & 0x1f) << 3);
    dv.setUint8(off + 77, flags2);
  }

  const tailLenOff = headerSize + playersSize;
  dv.setUint32(tailLenOff, tailBytes.byteLength, true);
  out.set(tailBytes, tailLenOff + 4);
  return out;
}

export function decodeSnapshotDelta(bytes: Uint8Array): WorldSnapshotPacket {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tick = dv.getUint32(1, true);
  const phase = CODE_TO_PHASE[dv.getUint8(5)] ?? 'lobby';
  const roundNumber = dv.getUint16(6, true);
  const phaseRemainingSec = dv.getUint16(8, true) / 100;
  const scoreT = dv.getUint8(10);
  const scoreCT = dv.getUint8(11);
  const playerCount = dv.getUint16(12, true);

  const headerSize = 14;
  const playersSize = playerCount * SNAP_PLAYER_STRIDE;
  const tailLenOff = headerSize + playersSize;
  const tailLen = dv.getUint32(tailLenOff, true);
  const tailObj = JSON.parse(
    decoder.decode(bytes.subarray(tailLenOff + 4, tailLenOff + 4 + tailLen)),
  ) as {
    weaponTable: string[];
    grenades: GrenadeProjectileState[];
    smokes: SmokeVolumeState[];
    fires: FireZoneState[];
    events: SimEvent[];
    mutations: WorldMutation[];
  };

  const players: SnapshotPlayerState[] = [];
  for (let i = 0; i < playerCount; i++) {
    const off = headerSize + i * SNAP_PLAYER_STRIDE;
    const id = dv.getUint16(off + 0, true);
    const flags = dv.getUint8(off + 2);
    const slotByte = dv.getUint8(off + 3);
    const weaponIdx = dv.getUint16(off + 4, true);
    const grenByte = dv.getUint8(off + 45);

    players.push({
      id,
      team: CODE_TO_TEAM[flags & 0x3] ?? 'T',
      stance: CODE_TO_STANCE[(flags >> 2) & 0x3] ?? 'standing',
      alive: (flags & (1 << 4)) !== 0,
      hasHelmet: (flags & (1 << 5)) !== 0,
      onGround: (flags & (1 << 6)) !== 0,
      isSliding: (flags & (1 << 7)) !== 0,
      activeSlot: slotByte & 0x1f,
      isWallrunning: (slotByte & (1 << 5)) !== 0,
      weaponId: tailObj.weaponTable[weaponIdx] ?? 'cs2_ak47',
      pos: {
        x: dv.getFloat32(off + 6, true),
        y: dv.getFloat32(off + 10, true),
        z: dv.getFloat32(off + 14, true),
      },
      vel: {
        x: dv.getFloat32(off + 18, true),
        y: dv.getFloat32(off + 22, true),
        z: dv.getFloat32(off + 26, true),
      },
      yaw: (dv.getInt16(off + 30, true) / 32767) * Math.PI,
      pitch: (dv.getInt16(off + 32, true) / 32767) * Math.PI,
      cameraRollDeg: (dv.getInt16(off + 34, true) / 32767) * 180,
      hp: dv.getUint16(off + 36, true),
      armor: dv.getUint16(off + 38, true),
      magAmmo: dv.getUint16(off + 40, true),
      reserveAmmo: dv.getUint16(off + 42, true),
      scopeLevel: dv.getUint8(off + 44),
      grenades: {
        flashbang: (grenByte >> 0) & 0x3,
        smoke: (grenByte >> 2) & 0x3,
        hegrenade: (grenByte >> 4) & 0x3,
        molotov: (grenByte >> 6) & 0x3,
      },
      reloadRemaining: dv.getUint16(off + 46, true) / 1000,
      flashBlindRemaining: dv.getUint16(off + 48, true) / 1000,
      kills: dv.getUint16(off + 50, true),
      deaths: dv.getUint16(off + 52, true),
      money: dv.getUint16(off + 54, true),
      pingMs: dv.getUint16(off + 56, true),
      lastProcessedInputSeq: dv.getUint32(off + 58, true),
      damageDealt: dv.getUint32(off + 62, true),
      aimPunchPitchDeg: dv.getInt16(off + 66, true) / 100,
      aimPunchYawDeg: dv.getInt16(off + 68, true) / 100,
      inaccuracyTotal: dv.getUint16(off + 70, true) / 10000,
      deployRemaining: dv.getUint8(off + 72) / 100,
      deployTotal: dv.getUint8(off + 73) / 100,
      reloadTotal: dv.getUint8(off + 74) / 50,
      inspectRemaining: dv.getUint8(off + 75) / 50,
      grenadeThrowAnim: dv.getUint8(off + 76) / 200,
      silencerDetached: (dv.getUint8(off + 77) & 1) !== 0,
      lastMeleeHeavy: (dv.getUint8(off + 77) & 2) !== 0,
      grenadePinPulled: (dv.getUint8(off + 77) & 4) !== 0,
      meleeSwingCount: (dv.getUint8(off + 77) >>> 3) & 0x1f,
    });
  }

  return {
    tick,
    phase,
    roundNumber,
    phaseRemainingSec,
    scoreT,
    scoreCT,
    players,
    grenades: tailObj.grenades,
    smokes: tailObj.smokes,
    fires: tailObj.fires,
    events: tailObj.events,
    mutations: tailObj.mutations,
  };
}

export function encodeServerMessage(msg: ServerMessage): Uint8Array {
  if (msg.type === MSG.SNAPSHOT_DELTA) {
    return encodeSnapshotDelta(msg.snapshot);
  }
  return encodeJsonPacket(msg.type, msg);
}

export function decodeServerMessage(bytes: Uint8Array): ServerMessage {
  const type = bytes[0];
  if (type === MSG.SNAPSHOT_DELTA) {
    return { type: MSG.SNAPSHOT_DELTA, snapshot: decodeSnapshotDelta(bytes) };
  }
  return JSON.parse(decoder.decode(bytes.subarray(1))) as ServerMessage;
}
