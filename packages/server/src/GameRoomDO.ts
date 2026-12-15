import type { DurableObjectState, WebSocket as CFWebSocket } from '@cloudflare/workers-types';
import { MatchRulesetSchema, type MatchRuleset } from '@duel/core';
import { encodeReplayBinary } from '@duel/replay';
import {
  decodeClientMessage,
  encodeServerMessage,
  MatchSimulation,
  MSG,
  type RoomControlMessage,
} from '@duel/net';
import { getMapById, getPresetById } from '@duel/presets';
import type { Env } from './env';

interface PeerSession {
  ws: CFWebSocket;
  playerId: number;
  name: string;
}

export class GameRoomDO {
  private state: DurableObjectState;
  private env: Env;
  private roomCode = 'ROOM';
  private roomName = 'DUEL Arena';
  private isPublic = true;
  private sim: MatchSimulation | null = null;
  private peers = new Map<CFWebSocket, PeerSession>();
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private tickCounter = 0;
  private replaySavedForCurrentMatch = false;

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
    this.state.blockConcurrencyWhile(async () => {
      this.state.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS replay_blobs (
          code TEXT PRIMARY KEY,
          data BLOB NOT NULL,
          created_at INTEGER NOT NULL
        );
      `);
    });
  }

  private ensureSim(presetId = 'cs2_duel_1v1', customRuleset?: MatchRuleset): MatchSimulation {
    if (this.sim) return this.sim;
    const ruleset = customRuleset ?? getPresetById(presetId);
    const mapDoc = getMapById(ruleset.map.selection.mapId);
    this.sim = new MatchSimulation({
      matchId: `${this.roomCode}-${Date.now()}`,
      matchSeed: (Date.now() & 0x7fffffff) || 1337,
      roomCode: this.roomCode,
      roomName: this.roomName,
      ruleset,
      mapDoc,
      mapResolver: getMapById,
    });
    return this.sim;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'POST' && url.pathname === '/init') {
      const body = (await request.json()) as {
        code: string;
        name?: string;
        presetId?: string;
        isPublic?: boolean;
        ruleset?: MatchRuleset;
      };
      this.roomCode = body.code.toUpperCase();
      this.roomName = body.name || `DUEL Room ${this.roomCode}`;
      this.isPublic = body.isPublic !== false;
      this.sim = null;
      this.ensureSim(body.presetId, body.ruleset);
      return Response.json({ ok: true, code: this.roomCode });
    }

    if (request.method === 'GET' && url.pathname.startsWith('/replay/')) {
      const code = url.pathname.split('/')[2]?.toUpperCase();
      if (!code) return new Response('Bad code', { status: 400 });
      const rows = this.state.storage.sql
        .exec('SELECT data FROM replay_blobs WHERE code = ?', code)
        .toArray();
      if (rows.length === 0) return new Response('Replay blob not found', { status: 404 });
      const blob = rows[0].data as ArrayBuffer | Uint8Array;
      const bytes = blob instanceof Uint8Array ? blob : new Uint8Array(blob);
      return new Response(bytes as unknown as BodyInit, {
        headers: {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': `attachment; filename="duel-${code}.duelreplay"`,
        },
      });
    }

    if (request.method === 'GET' && url.pathname === '/info') {
      const sim = this.ensureSim();
      return Response.json(sim.buildRoomStatePayload());
    }

    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const codeParam = url.searchParams.get('code');
      if (codeParam) this.roomCode = codeParam.toUpperCase();

      const pair = new WebSocketPair();
      const [clientWs, serverWs] = Object.values(
        pair,
      ) as unknown as [CFWebSocket, CFWebSocket];
      serverWs.accept();
      this.attachWebSocket(serverWs, url.searchParams.get('name') ?? 'Player');

      return new Response(null, {
        status: 101,
        webSocket: clientWs as unknown as WebSocket,
      });
    }

    return new Response('Not found', { status: 404 });
  }

  private attachWebSocket(ws: CFWebSocket, initialName: string): void {
    const sim = this.ensureSim();
    if (sim.state.players.filter((p) => !p.isBot).length >= sim.state.ruleset.global.match.maxPlayers) {
      // Allow joining as spectator if permitted
      if (!sim.state.ruleset.global.match.allowSpectators) {
        ws.send(encodeServerMessage({ type: MSG.ERROR, message: 'Room is full' }));
        ws.close(1008, 'Room full');
        return;
      }
    }

    const player = sim.addPlayer(initialName);
    const session: PeerSession = { ws, playerId: player.id, name: player.name };
    this.peers.set(ws, session);

    ws.send(
      encodeServerMessage({
        type: MSG.WELCOME,
        playerId: player.id,
        roomCode: this.roomCode,
        tickRate: sim.state.ruleset.global.rules.tickRate,
      }),
    );
    this.broadcastRoomState();
    this.ensureTickLoopRunning();
    void this.sendDirectoryHeartbeat();

    ws.addEventListener('message', (ev) => {
      try {
        const raw =
          ev.data instanceof ArrayBuffer
            ? new Uint8Array(ev.data)
            : typeof ev.data === 'string'
              ? new TextEncoder().encode(ev.data)
              : null;
        if (!raw) return;
        const msg = decodeClientMessage(raw);
        if (msg.type === MSG.JOIN_ROOM) {
          player.name = msg.playerName.slice(0, 24) || player.name;
          if (msg.preferredTeam) sim.switchTeam(player.id, msg.preferredTeam);
          this.broadcastRoomState();
        } else if (msg.type === MSG.USER_CMD_BATCH) {
          sim.enqueueUserCmds(player.id, msg.cmds);
        } else if (msg.type === MSG.ROOM_CONTROL) {
          this.handleControl(session, msg.control);
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    const onDisconnect = () => {
      const existing = this.peers.get(ws);
      if (!existing) return;
      this.peers.delete(ws);
      sim.removePlayer(existing.playerId);
      if (this.peers.size === 0) {
        this.stopTickLoop();
      } else {
        this.broadcastRoomState();
      }
      void this.sendDirectoryHeartbeat();
    };

    ws.addEventListener('close', onDisconnect);
    ws.addEventListener('error', onDisconnect);
  }

  private handleControl(session: PeerSession, ctrl: RoomControlMessage): void {
    const sim = this.ensureSim();
    const isHost = sim.state.hostPlayerId === session.playerId;

    switch (ctrl.action) {
      case 'ping':
        session.ws.send(
          encodeServerMessage({
            type: MSG.PONG,
            clientTs: ctrl.clientTs,
            serverTs: Date.now(),
          }),
        );
        return;
      case 'switch_team':
        sim.switchTeam(session.playerId, ctrl.team);
        break;
      case 'set_ready':
        sim.setReady(session.playerId, ctrl.ready);
        break;
      case 'chat':
        sim.addChat(session.name, ctrl.text);
        break;
      case 'buy_item':
        sim.buyItem(session.playerId, ctrl.itemId);
        break;
      case 'select_loadout':
        sim.selectLoadout(session.playerId, ctrl.primaryId, ctrl.secondaryId);
        break;
      case 'start_match':
        if (isHost) {
          this.replaySavedForCurrentMatch = false;
          sim.startMatch();
          this.restartTickLoopRate();
        }
        break;
      case 'return_lobby':
        if (isHost) {
          sim.returnToLobby();
        }
        break;
      case 'add_bot':
        if (isHost) {
          if (ctrl.difficulty) sim.setBotDifficulty(ctrl.difficulty);
          sim.addPlayer('BOT Alpha', ctrl.team, true);
        }
        break;
      case 'remove_bot':
        if (isHost) {
          const targetBot =
            ctrl.playerId !== undefined
              ? sim.state.players.find((p) => p.id === ctrl.playerId && p.isBot)
              : sim.state.players.find((p) => p.isBot);
          if (targetBot) sim.removePlayer(targetBot.id);
        }
        break;
      case 'set_bot_difficulty':
        if (isHost) sim.setBotDifficulty(ctrl.difficulty);
        break;
      case 'update_ruleset':
        if (isHost) {
          const parsed = MatchRulesetSchema.safeParse(ctrl.ruleset);
          if (parsed.success) {
            sim.updateRuleset(parsed.data);
            this.restartTickLoopRate();
          }
        }
        break;
      case 'save_replay':
        void this.persistAndAnnounceReplay();
        return;
    }

    this.broadcastRoomState();
    void this.sendDirectoryHeartbeat();
  }

  private ensureTickLoopRunning(): void {
    if (this.tickTimer !== null || this.peers.size === 0) return;
    const sim = this.ensureSim();
    const intervalMs = Math.max(7, Math.round(1000 / sim.state.ruleset.global.rules.tickRate));
    this.tickTimer = setInterval(() => this.onServerTick(), intervalMs);
  }

  private stopTickLoop(): void {
    if (this.tickTimer !== null) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  private restartTickLoopRate(): void {
    this.stopTickLoop();
    this.ensureTickLoopRunning();
  }

  private onServerTick(): void {
    if (this.peers.size === 0) {
      this.stopTickLoop();
      return;
    }
    const sim = this.ensureSim();
    if (sim.state.phase === 'lobby') return;

    const prevPhase = sim.state.phase;
    sim.stepTick();
    this.tickCounter++;

    const snapBytes = encodeServerMessage({
      type: MSG.SNAPSHOT_DELTA,
      snapshot: sim.buildSnapshotPacket(),
    });

    for (const [ws] of this.peers) {
      try {
        ws.send(snapBytes);
      } catch {
        // Ignore dead socket; close event will clean up
      }
    }

    if (sim.state.phase !== prevPhase || this.tickCounter % 128 === 0) {
      this.broadcastRoomState();
      void this.sendDirectoryHeartbeat();
    }

    if (
      sim.state.phase === 'post_match' &&
      !this.replaySavedForCurrentMatch &&
      sim.state.ruleset.global.rules.replayRecordingEnabled
    ) {
      this.replaySavedForCurrentMatch = true;
      void this.persistAndAnnounceReplay();
    }
  }

  private async persistAndAnnounceReplay(): Promise<void> {
    if (!this.sim) return;
    const code = Math.random().toString(36).slice(2, 8).toUpperCase();
    const replayFile = this.sim.finalizeReplay(code);
    if (!replayFile || replayFile.frames.length === 0) return;

    const binary = await encodeReplayBinary(replayFile);

    if (this.env.REPLAY_BUCKET) {
      await this.env.REPLAY_BUCKET.put(`replays/${code}.duelreplay`, binary);
    } else {
      this.state.storage.sql.exec(
        'INSERT OR REPLACE INTO replay_blobs (code, data, created_at) VALUES (?, ?, ?)',
        code,
        binary,
        Date.now(),
      );
      // Keep last 5 replays per room DO to bound SQLite storage cleanly
      this.state.storage.sql.exec(
        `DELETE FROM replay_blobs WHERE code NOT IN (
           SELECT code FROM replay_blobs ORDER BY created_at DESC LIMIT 5
         )`,
      );
    }

    try {
      const dirId = this.env.ROOM_DIRECTORY.idFromName('global');
      const dirStub = this.env.ROOM_DIRECTORY.get(dirId);
      await dirStub.fetch('https://dir/replays', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          roomCode: this.roomCode,
          matchId: replayFile.header.matchId,
          mapId: replayFile.header.mapId,
          totalTicks: replayFile.header.totalTicks,
        }),
      });
    } catch {
      // Directory registration optional
    }

    const msgBytes = encodeServerMessage({
      type: MSG.REPLAY_AVAILABLE,
      replayCode: code,
      matchId: replayFile.header.matchId,
      totalTicks: replayFile.header.totalTicks,
      mapId: replayFile.header.mapId,
    });
    for (const [ws] of this.peers) {
      try {
        ws.send(msgBytes);
      } catch {
        // ignore
      }
    }
  }

  private broadcastRoomState(): void {
    if (!this.sim) return;
    const bytes = encodeServerMessage({
      type: MSG.ROOM_STATE,
      state: this.sim.buildRoomStatePayload(),
    });
    for (const [ws] of this.peers) {
      try {
        ws.send(bytes);
      } catch {
        // ignore
      }
    }
  }

  private async sendDirectoryHeartbeat(): Promise<void> {
    if (!this.sim) return;
    try {
      const dirId = this.env.ROOM_DIRECTORY.idFromName('global');
      const dirStub = this.env.ROOM_DIRECTORY.get(dirId);
      const humanCount = this.sim.state.players.filter((p) => !p.isBot).length;
      if (humanCount === 0 && this.peers.size === 0) {
        await dirStub.fetch(`https://dir/rooms/${this.roomCode}`, { method: 'DELETE' });
        return;
      }
      await dirStub.fetch(`https://dir/rooms/${this.roomCode}/heartbeat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: this.roomName,
          presetId: this.sim.state.ruleset.id,
          mapId: this.sim.state.ruleset.map.selection.mapId,
          players: humanCount,
          maxPlayers: this.sim.state.ruleset.global.match.maxPlayers,
          phase: this.sim.state.phase,
          isPublic: this.isPublic,
        }),
      });
    } catch {
      // ignore directory errors
    }
  }
}
