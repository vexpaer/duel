import type { DurableObjectState } from '@cloudflare/workers-types';
import type { Env } from './env';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function randomCode(len = 6): string {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < len; i++) {
    out += CODE_CHARS[bytes[i] % CODE_CHARS.length];
  }
  return out;
}

export class RoomDirectoryDO {
  private state: DurableObjectState;

  constructor(state: DurableObjectState, _env: Env) {
    this.state = state;
    this.state.blockConcurrencyWhile(async () => {
      this.state.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS rooms (
          code TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          preset_id TEXT NOT NULL,
          map_id TEXT NOT NULL,
          players INTEGER NOT NULL DEFAULT 0,
          max_players INTEGER NOT NULL DEFAULT 2,
          is_public INTEGER NOT NULL DEFAULT 1,
          phase TEXT NOT NULL DEFAULT 'lobby',
          updated_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS replays (
          code TEXT PRIMARY KEY,
          room_code TEXT NOT NULL,
          match_id TEXT NOT NULL,
          map_id TEXT NOT NULL,
          total_ticks INTEGER NOT NULL,
          created_at TEXT NOT NULL
        );
      `);
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const now = Date.now();

    if (request.method === 'GET' && path === '/rooms') {
      const cutoff = now - 60_000;
      const rows = this.state.storage.sql
        .exec(
          `SELECT code, name, preset_id, map_id, players, max_players, is_public, phase, updated_at
           FROM rooms
           WHERE is_public = 1 AND updated_at >= ?
           ORDER BY updated_at DESC
           LIMIT 50`,
          cutoff,
        )
        .toArray();
      return Response.json({
        rooms: rows.map((r) => ({
          code: String(r.code),
          name: String(r.name),
          presetId: String(r.preset_id),
          mapId: String(r.map_id),
          players: Number(r.players),
          maxPlayers: Number(r.max_players),
          phase: String(r.phase),
          updatedAt: Number(r.updated_at),
        })),
      });
    }

    if (request.method === 'POST' && path === '/rooms') {
      const body = (await request.json().catch(() => ({}))) as {
        name?: string;
        presetId?: string;
        mapId?: string;
        maxPlayers?: number;
        isPublic?: boolean;
      };

      let code = randomCode(6);
      for (let attempt = 0; attempt < 8; attempt++) {
        const existing = this.state.storage.sql
          .exec('SELECT code FROM rooms WHERE code = ?', code)
          .toArray();
        if (existing.length === 0) break;
        code = randomCode(6);
      }

      this.state.storage.sql.exec(
        `INSERT INTO rooms (code, name, preset_id, map_id, players, max_players, is_public, phase, updated_at)
         VALUES (?, ?, ?, ?, 0, ?, ?, 'lobby', ?)`,
        code,
        (body.name ?? `DUEL Room ${code}`).slice(0, 48),
        body.presetId ?? 'cs2_duel_1v1',
        body.mapId ?? 'aim_redline_duel',
        body.maxPlayers ?? 2,
        body.isPublic === false ? 0 : 1,
        now,
      );

      return Response.json({ code });
    }

    if (request.method === 'POST' && path.startsWith('/rooms/') && path.endsWith('/heartbeat')) {
      const code = path.split('/')[2]?.toUpperCase();
      if (!code) return new Response('Bad code', { status: 400 });
      const body = (await request.json()) as {
        name?: string;
        presetId?: string;
        mapId?: string;
        players?: number;
        maxPlayers?: number;
        phase?: string;
        isPublic?: boolean;
      };

      const existing = this.state.storage.sql
        .exec('SELECT code FROM rooms WHERE code = ?', code)
        .toArray();
      if (existing.length === 0) {
        this.state.storage.sql.exec(
          `INSERT INTO rooms (code, name, preset_id, map_id, players, max_players, is_public, phase, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          code,
          body.name ?? `DUEL Room ${code}`,
          body.presetId ?? 'cs2_duel_1v1',
          body.mapId ?? 'aim_redline_duel',
          body.players ?? 0,
          body.maxPlayers ?? 2,
          body.isPublic === false ? 0 : 1,
          body.phase ?? 'lobby',
          now,
        );
      } else {
        this.state.storage.sql.exec(
          `UPDATE rooms
           SET name = COALESCE(?, name),
               preset_id = COALESCE(?, preset_id),
               map_id = COALESCE(?, map_id),
               players = COALESCE(?, players),
               max_players = COALESCE(?, max_players),
               phase = COALESCE(?, phase),
               updated_at = ?
           WHERE code = ?`,
          body.name ?? null,
          body.presetId ?? null,
          body.mapId ?? null,
          body.players ?? null,
          body.maxPlayers ?? null,
          body.phase ?? null,
          now,
          code,
        );
      }
      return Response.json({ ok: true });
    }

    if (request.method === 'DELETE' && path.startsWith('/rooms/')) {
      const code = path.split('/')[2]?.toUpperCase();
      if (code) {
        this.state.storage.sql.exec('DELETE FROM rooms WHERE code = ?', code);
      }
      return Response.json({ ok: true });
    }

    if (request.method === 'POST' && path === '/replays') {
      const body = (await request.json()) as {
        code?: string;
        roomCode: string;
        matchId: string;
        mapId: string;
        totalTicks: number;
      };
      const code = (body.code || randomCode(6)).toUpperCase();
      this.state.storage.sql.exec(
        `INSERT OR REPLACE INTO replays (code, room_code, match_id, map_id, total_ticks, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        code,
        body.roomCode,
        body.matchId,
        body.mapId,
        body.totalTicks,
        new Date().toISOString(),
      );
      return Response.json({ code });
    }

    if (request.method === 'GET' && path.startsWith('/replays/')) {
      const code = path.split('/')[2]?.toUpperCase();
      if (!code) return new Response('Not found', { status: 404 });
      const rows = this.state.storage.sql
        .exec('SELECT code, room_code, match_id, map_id, total_ticks, created_at FROM replays WHERE code = ?', code)
        .toArray();
      if (rows.length === 0) return new Response('Replay not found', { status: 404 });
      const r = rows[0];
      return Response.json({
        code: String(r.code),
        roomCode: String(r.room_code),
        matchId: String(r.match_id),
        mapId: String(r.map_id),
        totalTicks: Number(r.total_ticks),
        createdAt: String(r.created_at),
      });
    }

    return new Response('Not found', { status: 404 });
  }
}
