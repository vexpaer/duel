import type { StanceKind, TeamId } from '@duel/core';
import type { ReplayFile, ReplayPlayerFrame } from './types';

const MAGIC_BYTES = new TextEncoder().encode('DUELRPL1');
const FORMAT_VERSION = 1;

const TEAM_TO_CODE: Record<TeamId, number> = { T: 0, CT: 1, SPECTATOR: 2, FFA: 3 };
const CODE_TO_TEAM: TeamId[] = ['T', 'CT', 'SPECTATOR', 'FFA'];

const STANCE_TO_CODE: Record<StanceKind, number> = {
  standing: 0,
  crouching: 1,
  air_crouching: 2,
};
const CODE_TO_STANCE: StanceKind[] = ['standing', 'crouching', 'air_crouching'];

// Byte stride per quantized ReplayPlayerFrame:
// id(u16=2) + flags(u8=1: team2 + stance2 + alive1 + helmet1) + activeSlot(u8=1) + weaponIdx(u16=2)
// + pos(3*f32=12) + vel(3*f32=12) + yaw/pitch/roll(3*i16=6)
// + hp(u16=2) + armor(u16=2) + mag(u16=2) + reserve(u16=2) + kills(u16=2) + deaths(u16=2)
// + reload(u16=2, ms) + flash(u16=2, ms) + scope(u8=1) + pad(u8=1) + damage(u32=4) = 58 bytes
const PLAYER_STRIDE = 58;

async function pumpStream(
  readable: ReadableStream<Uint8Array>,
  writable: WritableStream<BufferSource>,
  input: Uint8Array,
): Promise<Uint8Array> {
  const reader = readable.getReader();
  const writer = writable.getWriter();

  const readAll = (async () => {
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        total += value.byteLength;
      }
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.byteLength;
    }
    return out;
  })();

  const writeAll = (async () => {
    await writer.write(new Uint8Array(input));
    await writer.close();
  })();

  const [out] = await Promise.all([readAll, writeAll]);
  return out;
}

async function compressGzip(input: Uint8Array): Promise<{ bytes: Uint8Array; compressed: boolean }> {
  if (typeof CompressionStream === 'undefined') {
    return { bytes: input, compressed: false };
  }
  try {
    const cs = new CompressionStream('gzip');
    const out = await pumpStream(cs.readable, cs.writable, input);
    return { bytes: out, compressed: true };
  } catch {
    return { bytes: input, compressed: false };
  }
}

async function decompressGzip(input: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('DecompressionStream is unavailable in this environment');
  }
  const ds = new DecompressionStream('gzip');
  return pumpStream(ds.readable, ds.writable, input);
}

/**
 * Encodes a ReplayFile using:
 * - Magic header "DUELRPL1" + version + flags (16 bytes)
 * - Quantized binary table for all per-tick ReplayPlayerFrame snapshots
 * - Compact JSON block for header, bookmarks, keyframes, world mutations & events
 * - Gzip stream compression
 */
export async function encodeReplayBinary(file: ReplayFile): Promise<Uint8Array> {
  const weaponTable: string[] = [];
  const weaponIdxMap = new Map<string, number>();
  const nameMap = new Map<number, string>();

  const getWeaponIdx = (id: string): number => {
    let idx = weaponIdxMap.get(id);
    if (idx === undefined) {
      idx = weaponTable.length;
      weaponTable.push(id);
      weaponIdxMap.set(id, idx);
    }
    return idx;
  };

  let totalPlayerRecords = 0;
  for (const f of file.frames) {
    totalPlayerRecords += f.players.length;
    for (const p of f.players) {
      getWeaponIdx(p.weaponId);
      nameMap.set(p.id, p.name);
    }
  }

  const playerTableBuf = new ArrayBuffer(totalPlayerRecords * PLAYER_STRIDE);
  const pv = new DataView(playerTableBuf);
  const framePlayerCounts: number[] = [];

  let recordIdx = 0;
  for (const f of file.frames) {
    framePlayerCounts.push(f.players.length);
    for (const p of f.players) {
      const off = recordIdx * PLAYER_STRIDE;
      pv.setUint16(off + 0, p.id, true);
      const flags =
        (TEAM_TO_CODE[p.team] & 0x3) |
        ((STANCE_TO_CODE[p.stance] & 0x3) << 2) |
        ((p.alive ? 1 : 0) << 4) |
        ((p.hasHelmet ? 1 : 0) << 5);
      pv.setUint8(off + 2, flags);
      pv.setUint8(off + 3, p.activeSlot & 0xff);
      pv.setUint16(off + 4, getWeaponIdx(p.weaponId), true);

      pv.setFloat32(off + 6, p.pos.x, true);
      pv.setFloat32(off + 10, p.pos.y, true);
      pv.setFloat32(off + 14, p.pos.z, true);
      pv.setFloat32(off + 18, p.vel.x, true);
      pv.setFloat32(off + 22, p.vel.y, true);
      pv.setFloat32(off + 26, p.vel.z, true);

      pv.setInt16(off + 30, Math.round((p.yaw / Math.PI) * 32767), true);
      pv.setInt16(off + 32, Math.round((p.pitch / Math.PI) * 32767), true);
      pv.setInt16(off + 34, Math.round((p.cameraRollDeg / 180) * 32767), true);

      pv.setUint16(off + 36, Math.max(0, Math.round(p.hp)), true);
      pv.setUint16(off + 38, Math.max(0, Math.round(p.armor)), true);
      pv.setUint16(off + 40, Math.max(0, p.magAmmo), true);
      pv.setUint16(off + 42, Math.max(0, p.reserveAmmo), true);
      pv.setUint16(off + 44, Math.max(0, p.kills), true);
      pv.setUint16(off + 46, Math.max(0, p.deaths), true);
      pv.setUint16(off + 48, Math.min(65535, Math.round(p.reloadRemaining * 1000)), true);
      pv.setUint16(off + 50, Math.min(65535, Math.round(p.flashBlindRemaining * 1000)), true);
      pv.setUint8(off + 52, p.scopeLevel & 0xff);
      pv.setUint8(off + 53, 0);
      pv.setUint32(off + 54, Math.max(0, Math.round(p.damageDealt)), true);

      recordIdx++;
    }
  }

  const metaEnvelope = {
    header: file.header,
    bookmarks: file.bookmarks,
    keyframes: file.keyframes,
    weaponTable,
    names: Array.from(nameMap.entries()),
    framesMeta: file.frames.map((f, idx) => ({
      tick: f.tick,
      phase: f.phase,
      roundNumber: f.roundNumber,
      phaseRemainingSec: Number(f.phaseRemainingSec.toFixed(3)),
      scoreT: f.scoreT,
      scoreCT: f.scoreCT,
      playerCount: framePlayerCounts[idx],
      grenades: f.grenades,
      smokes: f.smokes,
      fires: f.fires,
      events: f.events,
      mutations: f.mutations,
    })),
  };

  const jsonBytes = new TextEncoder().encode(JSON.stringify(metaEnvelope));
  const rawPayload = new Uint8Array(8 + jsonBytes.byteLength + playerTableBuf.byteLength);
  const rv = new DataView(rawPayload.buffer);
  rv.setUint32(0, jsonBytes.byteLength, true);
  rv.setUint32(4, totalPlayerRecords, true);
  rawPayload.set(jsonBytes, 8);
  rawPayload.set(new Uint8Array(playerTableBuf), 8 + jsonBytes.byteLength);

  const { bytes: finalPayload, compressed } = await compressGzip(rawPayload);

  const output = new Uint8Array(16 + finalPayload.byteLength);
  output.set(MAGIC_BYTES, 0);
  const ov = new DataView(output.buffer);
  ov.setUint32(8, FORMAT_VERSION, true);
  ov.setUint32(12, compressed ? 1 : 0, true);
  output.set(finalPayload, 16);

  return output;
}

export async function decodeReplayBinary(bytes: Uint8Array): Promise<ReplayFile> {
  if (bytes.byteLength < 16) throw new Error('Invalid replay file: too short');
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== MAGIC_BYTES[i]) {
      throw new Error('Invalid replay file: bad magic header');
    }
  }
  const ov = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = ov.getUint32(8, true);
  if (version !== FORMAT_VERSION) {
    throw new Error(`Unsupported replay format version: ${version}`);
  }
  const flags = ov.getUint32(12, true);
  const payloadSlice = bytes.subarray(16);
  const rawPayload = (flags & 1) !== 0 ? await decompressGzip(payloadSlice) : payloadSlice;

  const rv = new DataView(rawPayload.buffer, rawPayload.byteOffset, rawPayload.byteLength);
  const jsonLen = rv.getUint32(0, true);
  const totalPlayerRecords = rv.getUint32(4, true);

  const jsonSlice = rawPayload.subarray(8, 8 + jsonLen);
  const metaEnvelope = JSON.parse(new TextDecoder().decode(jsonSlice)) as {
    header: ReplayFile['header'];
    bookmarks: ReplayFile['bookmarks'];
    keyframes: ReplayFile['keyframes'];
    weaponTable: string[];
    names: Array<[number, string]>;
    framesMeta: Array<{
      tick: number;
      phase: ReplayFile['frames'][number]['phase'];
      roundNumber: number;
      phaseRemainingSec: number;
      scoreT: number;
      scoreCT: number;
      playerCount: number;
      grenades: ReplayFile['frames'][number]['grenades'];
      smokes: ReplayFile['frames'][number]['smokes'];
      fires: ReplayFile['frames'][number]['fires'];
      events: ReplayFile['frames'][number]['events'];
      mutations: ReplayFile['frames'][number]['mutations'];
    }>;
  };

  const nameLookup = new Map<number, string>(metaEnvelope.names);
  const playerTableStart = 8 + jsonLen;
  const pv = new DataView(
    rawPayload.buffer,
    rawPayload.byteOffset + playerTableStart,
    totalPlayerRecords * PLAYER_STRIDE,
  );

  let recordIdx = 0;
  const frames: ReplayFile['frames'] = metaEnvelope.framesMeta.map((fm) => {
    const players: ReplayPlayerFrame[] = [];
    for (let i = 0; i < fm.playerCount; i++) {
      const off = recordIdx * PLAYER_STRIDE;
      const id = pv.getUint16(off + 0, true);
      const pFlags = pv.getUint8(off + 2);
      const team = CODE_TO_TEAM[pFlags & 0x3] ?? 'T';
      const stance = CODE_TO_STANCE[(pFlags >> 2) & 0x3] ?? 'standing';
      const alive = (pFlags & (1 << 4)) !== 0;
      const hasHelmet = (pFlags & (1 << 5)) !== 0;
      const activeSlot = pv.getUint8(off + 3);
      const weaponIdx = pv.getUint16(off + 4, true);

      players.push({
        id,
        name: nameLookup.get(id) ?? `Player ${id}`,
        team,
        alive,
        pos: {
          x: pv.getFloat32(off + 6, true),
          y: pv.getFloat32(off + 10, true),
          z: pv.getFloat32(off + 14, true),
        },
        vel: {
          x: pv.getFloat32(off + 18, true),
          y: pv.getFloat32(off + 22, true),
          z: pv.getFloat32(off + 26, true),
        },
        yaw: (pv.getInt16(off + 30, true) / 32767) * Math.PI,
        pitch: (pv.getInt16(off + 32, true) / 32767) * Math.PI,
        cameraRollDeg: (pv.getInt16(off + 34, true) / 32767) * 180,
        stance,
        hp: pv.getUint16(off + 36, true),
        armor: pv.getUint16(off + 38, true),
        hasHelmet,
        weaponId: metaEnvelope.weaponTable[weaponIdx] ?? 'cs2_ak47',
        magAmmo: pv.getUint16(off + 40, true),
        reserveAmmo: pv.getUint16(off + 42, true),
        kills: pv.getUint16(off + 44, true),
        deaths: pv.getUint16(off + 46, true),
        reloadRemaining: pv.getUint16(off + 48, true) / 1000,
        flashBlindRemaining: pv.getUint16(off + 50, true) / 1000,
        scopeLevel: pv.getUint8(off + 52),
        activeSlot,
        damageDealt: pv.getUint32(off + 54, true),
      });
      recordIdx++;
    }

    return {
      tick: fm.tick,
      phase: fm.phase,
      roundNumber: fm.roundNumber,
      phaseRemainingSec: fm.phaseRemainingSec,
      scoreT: fm.scoreT,
      scoreCT: fm.scoreCT,
      players,
      grenades: fm.grenades,
      smokes: fm.smokes,
      fires: fm.fires,
      events: fm.events,
      mutations: fm.mutations,
    };
  });

  return {
    header: metaEnvelope.header,
    bookmarks: metaEnvelope.bookmarks,
    keyframes: metaEnvelope.keyframes,
    frames,
  };
}
