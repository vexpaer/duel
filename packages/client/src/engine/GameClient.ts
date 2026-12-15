import {
  clamp,
  createDefaultWeaponRuntime,
  getEyeHeight,
  lengthXZ,
  type MatchPhase,
  type MatchRuleset,
  type PlayerState,
  type SimEvent,
  type TeamId,
} from '@duel/core';
import { ChunkedWorld } from '@duel/world';
import { weaponRegistry } from '@duel/weapons';
import { decodeReplayBinary, encodeReplayBinary, ReplayCameraController, ReplayPlayer, type ReplayFile } from '@duel/replay';
import {
  ClientPredictor,
  createLoopbackTransportPair,
  decodeClientMessage,
  decodeServerMessage,
  encodeClientMessage,
  encodeServerMessage,
  EntityInterpolator,
  MatchSimulation,
  MSG,
  WebSocketTransport,
  type BotDifficulty,
  type ITransport,
  type RoomControlMessage,
  type SnapshotPlayerState,
  type WorldSnapshotPacket,
} from '@duel/net';
import { getMapById } from '@duel/presets';
import { tr as i18n } from '../i18n';
import { useAppStore } from '../store/appStore';
import { useSettingsStore } from '../store/settingsStore';
import { AudioEngine } from './AudioEngine';
import { InputController } from './InputController';
import { FpsRenderer, type RenderPlayerInput } from './Renderer';

export interface KillfeedEntry {
  id: number;
  killerName: string;
  killerTeam: TeamId;
  victimName: string;
  victimTeam: TeamId;
  weaponShort: string;
  headshot: boolean;
  wallbang: boolean;
  throughSmoke: boolean;
  expiresAtMs: number;
}

export interface HudState {
  phase: MatchPhase;
  roundNumber: number;
  phaseRemainingSec: number;
  scoreT: number;
  scoreCT: number;
  hp: number;
  armor: number;
  hasHelmet: boolean;
  money: number;
  alive: boolean;
  team: TeamId;
  weaponId: string;
  weaponName: string;
  magAmmo: number;
  reserveAmmo: number;
  reloading: boolean;
  scopeLevel: number;
  flashAlpha: number;
  speedMs: number;
  speedUnits: number;
  onGround: boolean;
  accurateMove: boolean;
  spreadRad: number;
  aimPunchPitchDeg: number;
  aimPunchYawDeg: number;
  grenades: { flashbang: number; smoke: number; hegrenade: number; molotov: number };
  activeSlot: number;
  hitmarkerAlpha: number;
  hitmarkerHeadshot: boolean;
  scoreboardHeld: boolean;
  pointerLocked: boolean;
  players: SnapshotPlayerState[];
  killfeed: KillfeedEntry[];
}

export class GameClient {
  private renderer: FpsRenderer | null = null;
  private audio = new AudioEngine();
  readonly input: InputController;

  private transport: ITransport | null = null;
  private localSim: MatchSimulation | null = null;
  private localServerTransport: ITransport | null = null;
  private localServerInterval: ReturnType<typeof setInterval> | null = null;
  private pingInterval: ReturnType<typeof setInterval> | null = null;
  private simAccum = 0;

  private predictor = new ClientPredictor();
  private interpolator = new EntityInterpolator(38);
  private clientWorld: ChunkedWorld | null = null;
  private latestSnapshot: WorldSnapshotPacket | null = null;
  private localPredictedPlayer: PlayerState | null = null;
  private localPlayerId = 1;
  private activeSlotCycleGrenade = 4;

  // Replay mode
  private replayPlayer: ReplayPlayer | null = null;
  private replayWorld: ChunkedWorld | null = null;
  readonly replayCam = new ReplayCameraController();
  private replayKeys = new Set<string>();

  private rafId: number | null = null;
  private lastFrameMs = 0;
  private hudSubscribers = new Set<(hud: HudState) => void>();
  private replaySubscribers = new Set<() => void>();
  private killfeed: KillfeedEntry[] = [];
  private nextKillfeedId = 1;
  private hitmarkerAlpha = 0;
  private hitmarkerHeadshot = false;
  private processedEventTicks = new Set<number>();
  private replayAutoSaved = false;

  constructor() {
    this.input = new InputController({
      onToggleBuyMenu: () => {
        const app = useAppStore.getState();
        if (app.screen !== 'playing') return;
        const next = !app.buyMenuOpen;
        app.setBuyMenuOpen(next);
        if (next) this.input.exitLock();
        else this.input.requestLock();
      },
      onTogglePauseMenu: () => {
        const app = useAppStore.getState();
        if (app.screen === 'playing') {
          if (app.buyMenuOpen) {
            app.setBuyMenuOpen(false);
            this.input.requestLock();
            return;
          }
          if (app.settingsOpen) {
            app.setSettingsOpen(false);
            return;
          }
          const next = !app.pauseMenuOpen;
          app.setPauseMenuOpen(next);
          if (next) this.input.exitLock();
          else this.input.requestLock();
        }
      },
      onScoreboardChange: () => {},
      onQuickSwitch: () => {
        const me = this.latestSnapshot?.players.find((p) => p.id === this.localPlayerId);
        if (me) {
          this.input.setPendingSlot(me.activeSlot === 0 ? 1 : me.activeSlot === 1 ? 0 : 0);
        }
      },
      onWeaponSlot: (slot) => {
        if (slot === 4) {
          // Cycle available grenades cleanly with key 4
          const me = this.latestSnapshot?.players.find((p) => p.id === this.localPlayerId);
          if (me) {
            const order: Array<{ slot: number; count: number }> = [
              { slot: 4, count: me.grenades.flashbang },
              { slot: 5, count: me.grenades.smoke },
              { slot: 3, count: me.grenades.hegrenade },
              { slot: 6, count: me.grenades.molotov },
            ];
            const available = order.filter((o) => o.count > 0);
            if (available.length > 0) {
              const curIdx = available.findIndex((o) => o.slot === this.activeSlotCycleGrenade);
              const next = available[(curIdx + 1) % available.length];
              this.activeSlotCycleGrenade = next.slot;
              this.input.setPendingSlot(next.slot);
            }
          }
        }
      },
    });
  }

  attachCanvas(canvas: HTMLCanvasElement): void {
    this.renderer = new FpsRenderer(canvas);
    this.input.attach(canvas);
    this.syncSettingsToRenderer();
    this.startRafLoop();
  }

  detachCanvas(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.input.detach();
    this.renderer?.dispose();
    this.renderer = null;
  }

  syncSettingsToRenderer(): void {
    if (!this.renderer) return;
    const s = useSettingsStore.getState();
    const rs = useAppStore.getState().roomState?.ruleset;
    const pack =
      rs && rs.global.visuals.visualPackPolicy === 'force_room'
        ? rs.global.visuals.visualPack
        : s.visualPackOverride === 'room_default'
          ? rs?.global.visuals.visualPack ?? 'whitebox_pro'
          : s.visualPackOverride;

    this.renderer.setGraphicsOptions({
      resolutionScale: s.resolutionScale,
      shadows: s.shadows,
    });
    this.renderer.applyVisualPack(pack, rs?.global.visuals.lightingPreset ?? 'daylight_comp');
  }

  subscribeHud(cb: (hud: HudState) => void): () => void {
    this.hudSubscribers.add(cb);
    return () => this.hudSubscribers.delete(cb);
  }

  subscribeReplay(cb: () => void): () => void {
    this.replaySubscribers.add(cb);
    return () => this.replaySubscribers.delete(cb);
  }

  getReplayPlayer(): ReplayPlayer | null {
    return this.replayPlayer;
  }

  getRenderer(): FpsRenderer | null {
    return this.renderer;
  }

  async startLocalRoom(ruleset: MatchRuleset, botDifficulty: BotDifficulty, autoStart = true): Promise<void> {
    this.disconnect();
    this.audio.ensureContext();
    const s = useSettingsStore.getState();

    const mapDoc = getMapById(ruleset.map.selection.mapId);
    const sim = new MatchSimulation({
      matchId: `LOCAL-${Date.now()}`,
      matchSeed: (Date.now() & 0x7fffffff) || 4242,
      roomCode: 'LOCAL',
      roomName: ruleset.name,
      ruleset,
      mapDoc,
      mapResolver: getMapById,
    });
    sim.setBotDifficulty(botDifficulty);
    const human = sim.addPlayer(s.playerName, 'T', false);
    if (ruleset.global.match.mode !== 'sandbox') {
      sim.addPlayer('BOT Alpha', 'CT', true);
    }

    const [clientTr, serverTr] = createLoopbackTransportPair(0);
    this.localSim = sim;
    this.localServerTransport = serverTr;
    this.transport = clientTr;
    this.localPlayerId = human.id;
    this.clientWorld = new ChunkedWorld(mapDoc, ruleset.map);
    this.replayAutoSaved = false;
    this.killfeed = [];
    this.processedEventTicks.clear();

    this.bindClientTransport(clientTr);

    serverTr.onMessage((raw) => {
      this.handleLocalServerMessage(raw);
    });

    const app = useAppStore.getState();
    app.setRoomInfo({
      roomState: sim.buildRoomStatePayload(),
      localPlayerId: human.id,
      isLocalRoom: true,
    });

    const tickMs = Math.max(7, Math.round(1000 / sim.state.ruleset.global.rules.tickRate));
    this.localServerInterval = setInterval(() => {
      if (!this.localSim || !this.localServerTransport) return;
      if (this.localSim.state.phase === 'lobby') return;
      const prevPhase = this.localSim.state.phase;
      this.localSim.stepTick();
      const snap = this.localSim.buildSnapshotPacket();
      this.localServerTransport.sendUnreliable(
        encodeServerMessage({ type: MSG.SNAPSHOT_DELTA, snapshot: snap }),
      );
      if (this.localSim.state.phase !== prevPhase) {
        this.pushLocalRoomState();
      }
      if (
        this.localSim.state.phase === 'post_match' &&
        !this.replayAutoSaved &&
        this.localSim.state.ruleset.global.rules.replayRecordingEnabled
      ) {
        this.replayAutoSaved = true;
        void this.saveLocalReplaySnapshot();
      }
    }, tickMs);

    if (autoStart) {
      sim.startMatch();
      this.pushLocalRoomState();
      app.setScreen('playing');
      app.setPauseMenuOpen(false);
      app.setBuyMenuOpen(false);
      this.syncSettingsToRenderer();
    } else {
      app.setScreen('lobby');
    }
  }

  private pushLocalRoomState(): void {
    if (!this.localSim) return;
    useAppStore.getState().setRoomInfo({
      roomState: this.localSim.buildRoomStatePayload(),
      localPlayerId: this.localPlayerId,
      isLocalRoom: true,
    });
    this.syncSettingsToRenderer();
  }

  private handleLocalServerMessage(raw: Uint8Array): void {
    if (!this.localSim) return;
    const m = decodeClientMessage(raw);
    if (m.type === MSG.USER_CMD_BATCH) {
      this.localSim.enqueueUserCmds(this.localPlayerId, m.cmds);
    } else if (m.type === MSG.ROOM_CONTROL) {
      this.applyLocalControl(m.control);
    }
  }

  private applyLocalControl(ctrl: RoomControlMessage): void {
    const sim = this.localSim;
    if (!sim) return;
    switch (ctrl.action) {
      case 'switch_team':
        sim.switchTeam(this.localPlayerId, ctrl.team);
        break;
      case 'set_ready':
        sim.setReady(this.localPlayerId, ctrl.ready);
        break;
      case 'start_match':
        this.replayAutoSaved = false;
        this.killfeed = [];
        sim.startMatch();
        useAppStore.getState().setScreen('playing');
        useAppStore.getState().setPauseMenuOpen(false);
        break;
      case 'return_lobby':
        sim.returnToLobby();
        this.input.exitLock();
        useAppStore.getState().setScreen('lobby');
        useAppStore.getState().setPauseMenuOpen(false);
        break;
      case 'add_bot':
        if (ctrl.difficulty) sim.setBotDifficulty(ctrl.difficulty);
        sim.addPlayer(`BOT ${sim.state.players.filter((p) => p.isBot).length + 1}`, ctrl.team, true);
        break;
      case 'remove_bot': {
        const b = sim.state.players.find((p) => p.isBot);
        if (b) sim.removePlayer(b.id);
        break;
      }
      case 'set_bot_difficulty':
        sim.setBotDifficulty(ctrl.difficulty);
        break;
      case 'update_ruleset':
        sim.updateRuleset(ctrl.ruleset);
        this.clientWorld = new ChunkedWorld(
          getMapById(ctrl.ruleset.map.selection.mapId),
          ctrl.ruleset.map,
        );
        break;
      case 'buy_item':
        sim.buyItem(this.localPlayerId, ctrl.itemId);
        break;
      case 'select_loadout':
        sim.selectLoadout(this.localPlayerId, ctrl.primaryId, ctrl.secondaryId);
        break;
      case 'save_replay':
        void this.saveLocalReplaySnapshot(true);
        return;
      case 'chat':
        sim.addChat(useSettingsStore.getState().playerName, ctrl.text);
        break;
    }
    this.pushLocalRoomState();
  }

  async saveLocalReplaySnapshot(openAfter = false): Promise<ReplayFile | null> {
    if (!this.localSim) return null;
    const code = Math.random().toString(36).slice(2, 8).toUpperCase();
    const file = this.localSim.finalizeReplay(code);
    if (!file || file.frames.length === 0) {
      useAppStore.getState().showToast(i18n('当前尚无录制帧。', 'No recorded frames yet.'));
      return null;
    }
    const binary = await encodeReplayBinary(file);
    useAppStore.getState().addReplay({
      id: file.header.matchId,
      replayCode: code,
      mapId: file.header.mapId,
      createdAt: file.header.createdAt,
      totalTicks: file.header.totalTicks,
      tickRate: file.header.tickRate,
      file,
      binary,
    });
    useAppStore.getState().showToast(i18n(`回放已保存（短码：${code}）`, `Replay saved (${code})`));
    if (openAfter) {
      this.openReplay(file);
    }
    return file;
  }

  async createAndJoinRemoteRoom(opts: {
    name: string;
    presetId: string;
    ruleset: MatchRuleset;
    isPublic: boolean;
  }): Promise<void> {
    const res = await fetch('/api/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: opts.name,
        presetId: opts.presetId,
        mapId: opts.ruleset.map.selection.mapId,
        maxPlayers: opts.ruleset.global.match.maxPlayers,
        isPublic: opts.isPublic,
        ruleset: opts.ruleset,
      }),
    });
    if (!res.ok) throw new Error('Failed to create remote room (is Wrangler server running?)');
    const data = (await res.json()) as { code: string };
    await this.joinRemoteRoom(data.code);
  }

  async joinRemoteRoom(roomCode: string): Promise<void> {
    this.disconnect();
    this.audio.ensureContext();
    const cleanCode = roomCode.trim().toUpperCase();
    const name = encodeURIComponent(useSettingsStore.getState().playerName);
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/api/rooms/${cleanCode}/ws?name=${name}`;
    const ws = new WebSocket(wsUrl);
    const tr = new WebSocketTransport(ws);
    this.transport = tr;
    this.killfeed = [];
    this.processedEventTicks.clear();

    this.bindClientTransport(tr);

    ws.addEventListener('open', () => {
      tr.sendReliable(
        encodeClientMessage({
          type: MSG.JOIN_ROOM,
          playerName: useSettingsStore.getState().playerName,
        }),
      );
    });

    this.pingInterval = setInterval(() => {
      if (tr.isOpen()) {
        tr.sendUnreliable(
          encodeClientMessage({
            type: MSG.ROOM_CONTROL,
            control: { action: 'ping', clientTs: Date.now() },
          }),
        );
      }
    }, 2000);

    useAppStore.getState().setRoomInfo({ roomState: null, isLocalRoom: false });
    useAppStore.getState().setScreen('lobby');
  }

  private bindClientTransport(tr: ITransport): void {
    tr.onMessage((raw) => {
      const msg = decodeServerMessage(raw);
      const app = useAppStore.getState();

      if (msg.type === MSG.WELCOME) {
        this.localPlayerId = msg.playerId;
        app.setRoomInfo({ roomState: app.roomState, localPlayerId: msg.playerId });
      } else if (msg.type === MSG.ROOM_STATE) {
        const prevMapId = app.roomState?.ruleset.map.selection.mapId;
        const nextRuleset = msg.state.ruleset;
        if (!this.clientWorld || prevMapId !== nextRuleset.map.selection.mapId) {
          this.clientWorld = new ChunkedWorld(
            getMapById(nextRuleset.map.selection.mapId),
            nextRuleset.map,
          );
        }
        app.setRoomInfo({
          roomState: msg.state,
          localPlayerId: this.localPlayerId,
        });
        this.syncSettingsToRenderer();

        if (msg.state.phase === 'lobby' && app.screen === 'playing') {
          this.input.exitLock();
          app.setScreen('lobby');
        } else if (msg.state.phase !== 'lobby' && app.screen === 'lobby') {
          app.setScreen('playing');
          app.setPauseMenuOpen(false);
        }
      } else if (msg.type === MSG.SNAPSHOT_DELTA) {
        this.onSnapshotReceived(msg.snapshot);
      } else if (msg.type === MSG.REPLAY_AVAILABLE) {
        app.showToast(
          i18n(`对局回放已就绪（短码：${msg.replayCode}）`, `Match replay ready: ${msg.replayCode}`),
        );
        app.addReplay({
          id: msg.matchId,
          replayCode: msg.replayCode,
          mapId: msg.mapId,
          createdAt: new Date().toISOString(),
          totalTicks: msg.totalTicks,
          tickRate: app.roomState?.ruleset.global.rules.tickRate ?? 64,
        });
      } else if (msg.type === MSG.ERROR) {
        app.showToast(msg.message);
      }
    });
  }

  private onSnapshotReceived(snap: WorldSnapshotPacket): void {
    this.latestSnapshot = snap;
    this.interpolator.pushSnapshot(snap, performance.now());

    // Apply world mutations onto client visual world
    if (this.clientWorld && snap.mutations.length > 0) {
      for (const mut of snap.mutations) {
        this.clientWorld.applyMutation(mut);
      }
    }

    // Reset destruction cleanly at round start
    if (snap.events.some((e) => e.type === 'round_start') && this.clientWorld) {
      this.clientWorld.resetAllDestruction();
      this.predictor.clear();
    }

    // Spawn visual/audio effects once per tick
    if (!this.processedEventTicks.has(snap.tick)) {
      this.processedEventTicks.add(snap.tick);
      if (this.processedEventTicks.size > 256) {
        const first = this.processedEventTicks.values().next().value;
        if (first !== undefined) this.processedEventTicks.delete(first);
      }
      this.handleSimEvents(snap.events);
    }

    const me = snap.players.find((p) => p.id === this.localPlayerId);
    const ruleset = useAppStore.getState().roomState?.ruleset;
    if (me && !this.localSim && ruleset && this.clientWorld) {
      if (!this.localPredictedPlayer || this.localPredictedPlayer.id !== me.id) {
        this.localPredictedPlayer = this.createPredictedPlayerFromSnap(me, ruleset);
      }
      this.predictor.reconcile(
        this.localPredictedPlayer,
        me,
        1 / ruleset.global.rules.tickRate,
        ruleset,
        this.clientWorld,
        (wId) => weaponRegistry.get(wId)?.maxMoveSpeed ?? ruleset.movement.ground.baseSpeed,
        snap.phase === 'round_freeze',
      );
    }
  }

  private createPredictedPlayerFromSnap(me: SnapshotPlayerState, ruleset: MatchRuleset): PlayerState {
    return {
      id: me.id,
      name: 'Local',
      team: me.team,
      isBot: false,
      connected: true,
      ready: true,
      alive: me.alive,
      pos: { ...me.pos },
      vel: { ...me.vel },
      yaw: me.yaw,
      pitch: me.pitch,
      cameraRollDeg: me.cameraRollDeg,
      stance: me.stance,
      onGround: me.onGround,
      onLadder: false,
      surfaceFriction: 1,
      crouchRatio: me.stance === 'standing' ? 0 : 1,
      crouchStamina: 1,
      stamina: 0,
      jumpHeldPrev: false,
      crouchHeldPrev: false,
      coyoteTimer: 0,
      jumpBufferTimer: 0,
      isSprinting: false,
      sprintStamina: 100,
      isSliding: me.isSliding,
      slideTimer: 0,
      slideBoostCooldown: 0,
      extraJumpsRemaining: ruleset.movement.air.extraAirJumps,
      isWallrunning: me.isWallrunning,
      wallrunTimer: 0,
      wallAttachCooldown: 0,
      wallNormal: { x: 0, y: 0, z: 1 },
      wallSide: 1,
      lastWallNormal: null,
      lurchTimer: 0,
      taggingRemaining: 0,
      taggingDuration: 0.45,
      taggedSpeedCap: 6,
      aimPunchPitchDeg: me.aimPunchPitchDeg,
      aimPunchYawDeg: me.aimPunchYawDeg,
      hp: me.hp,
      maxHp: ruleset.global.vitality.maxHealth,
      armor: me.armor,
      maxArmor: ruleset.global.vitality.maxArmor,
      hasHelmet: me.hasHelmet,
      lastDamagedTimeSec: -999,
      flashBlindRemaining: me.flashBlindRemaining,
      flashBlindTotal: 1,
      money: me.money,
      lossStreak: 0,
      activeSlot: me.activeSlot,
      previousSlot: 2,
      primaryWeapon: createDefaultWeaponRuntime(me.weaponId, me.magAmmo, me.reserveAmmo),
      secondaryWeapon: null,
      meleeWeapon: createDefaultWeaponRuntime('cs2_knife', 0, 0),
      grenades: { ...me.grenades },
      kills: me.kills,
      deaths: me.deaths,
      assists: 0,
      headshots: 0,
      damageDealt: me.damageDealt,
      pingMs: me.pingMs,
      lastProcessedInputSeq: me.lastProcessedInputSeq,
      bodyScale: 1,
      activeSpeedMultiplier: 1,
    };
  }

  private handleSimEvents(events: SimEvent[]): void {
    this.renderer?.triggerShotEffects(events, this.localPlayerId);
    const ruleset = useAppStore.getState().roomState?.ruleset;
    const occlusion = ruleset?.global.rules.soundOcclusionEnabled ?? true;
    const footScale = ruleset?.global.rules.footstepAudioScale ?? 1.0;

    for (const ev of events) {
      if (ev.type === 'shot') {
        const isLocal = ev.playerId === this.localPlayerId;
        this.audio.playShot(ev.weaponId, ev.silenced, ev.origin, isLocal, this.clientWorld, occlusion);
      } else if (ev.type === 'hit') {
        if (ev.attackerId === this.localPlayerId || ev.victimId === this.localPlayerId) {
          this.audio.playHit(ev.zone === 'head');
          if (ev.attackerId === this.localPlayerId) {
            this.hitmarkerAlpha = 1.0;
            this.hitmarkerHeadshot = ev.zone === 'head';
          }
        }
      } else if (ev.type === 'footstep') {
        this.audio.playFootstep(
          ev.pos,
          ev.playerId === this.localPlayerId,
          this.clientWorld,
          occlusion,
          footScale,
        );
      } else if (ev.type === 'reload' && ev.playerId === this.localPlayerId) {
        this.audio.playReload();
      } else if (ev.type === 'grenade_bounce') {
        this.audio.playBounce(ev.pos);
      } else if (ev.type === 'he_detonate') {
        this.audio.playExplosion(ev.pos, 'he', this.clientWorld);
      } else if (ev.type === 'flash_detonate') {
        this.audio.playExplosion(ev.pos, 'flash', this.clientWorld);
      } else if (ev.type === 'smoke_deploy') {
        this.audio.playExplosion(ev.pos, 'smoke', this.clientWorld);
      } else if (ev.type === 'molotov_detonate') {
        this.audio.playExplosion(ev.pos, 'molotov', this.clientWorld);
      } else if (ev.type === 'kill') {
        const roster = useAppStore.getState().roomState?.roster ?? [];
        const killer = roster.find((r) => r.id === ev.attackerId);
        const victim = roster.find((r) => r.id === ev.victimId);
        const w = weaponRegistry.get(ev.weaponId);
        this.killfeed.unshift({
          id: this.nextKillfeedId++,
          killerName: killer?.name ?? `Player ${ev.attackerId}`,
          killerTeam: killer?.team ?? 'T',
          victimName: victim?.name ?? `Player ${ev.victimId}`,
          victimTeam: victim?.team ?? 'CT',
          weaponShort: w?.shortName ?? ev.weaponId,
          headshot: ev.headshot,
          wallbang: ev.wallbang,
          throughSmoke: ev.throughSmoke,
          expiresAtMs: performance.now() + 5500,
        });
        if (this.killfeed.length > 5) this.killfeed.pop();
      }
    }
  }

  sendControl(control: RoomControlMessage): void {
    if (this.localSim) {
      this.applyLocalControl(control);
      return;
    }
    if (this.transport?.isOpen()) {
      this.transport.sendReliable(
        encodeClientMessage({ type: MSG.ROOM_CONTROL, control }),
      );
    }
  }

  openReplay(file: ReplayFile): void {
    this.disconnect();
    const mapDoc = getMapById(file.header.mapId);
    const world = new ChunkedWorld(mapDoc, file.header.ruleset.map);
    this.replayWorld = world;
    this.replayPlayer = new ReplayPlayer(file, world);
    const firstPlayer = file.header.roster[0];
    if (firstPlayer) {
      this.replayCam.followedPlayerId = firstPlayer.id;
    }
    this.replayCam.setMode('1p', this.replayPlayer.getInterpolatedState().players);
    useAppStore.getState().setActiveReplay(file);
    useAppStore.getState().setScreen('replay');
    this.syncSettingsToRenderer();
    this.notifyReplayUi();
  }

  async openRemoteReplayCode(code: string): Promise<boolean> {
    const clean = code.trim().toUpperCase();
    const localMatch = useAppStore.getState().replays.find((r) => r.replayCode === clean);
    if (localMatch?.file) {
      this.openReplay(localMatch.file);
      return true;
    }
    try {
      const res = await fetch(`/api/replays/${clean}`);
      if (!res.ok) return false;
      const buf = new Uint8Array(await res.arrayBuffer());
      const file = await decodeReplayBinary(buf);
      this.openReplay(file);
      return true;
    } catch {
      return false;
    }
  }

  async openReplayBytes(bytes: Uint8Array): Promise<void> {
    const file = await decodeReplayBinary(bytes);
    this.openReplay(file);
  }

  notifyReplayUi(): void {
    for (const cb of this.replaySubscribers) cb();
  }

  handleReplayKeyDown(e: KeyboardEvent): void {
    if (useAppStore.getState().screen !== 'replay' || !this.replayPlayer) return;
    if (e.target instanceof HTMLInputElement) return;
    this.replayKeys.add(e.code);

    if (e.code === 'Space') {
      e.preventDefault();
      this.replayPlayer.togglePlay();
      this.notifyReplayUi();
    } else if (e.code === 'ArrowLeft') {
      this.replayPlayer.stepTick(-1);
      this.notifyReplayUi();
    } else if (e.code === 'ArrowRight') {
      this.replayPlayer.stepTick(1);
      this.notifyReplayUi();
    } else if (e.code.startsWith('Digit')) {
      const num = Number(e.code.slice(5));
      if (num >= 1 && num <= 9) {
        if (e.ctrlKey || e.metaKey) {
          this.replayCam.saveBookmark(num);
          useAppStore
            .getState()
            .showToast(i18n(`已保存机位书签 #${num}`, `Saved camera bookmark #${num}`));
          this.notifyReplayUi();
        } else if (this.replayCam.mode === 'freecam' && this.replayCam.bookmarks.has(num)) {
          this.replayCam.loadBookmark(num);
          this.notifyReplayUi();
        } else {
          const players = this.replayPlayer.getInterpolatedState().players;
          const target = players[num - 1];
          if (target) {
            this.replayCam.followedPlayerId = target.id;
            this.notifyReplayUi();
          }
        }
      }
    }
  }

  handleReplayKeyUp(e: KeyboardEvent): void {
    this.replayKeys.delete(e.code);
  }

  disconnect(): void {
    this.input.exitLock();
    if (this.localServerInterval !== null) {
      clearInterval(this.localServerInterval);
      this.localServerInterval = null;
    }
    if (this.pingInterval !== null) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
    this.transport?.close();
    this.transport = null;
    this.localSim = null;
    this.localServerTransport = null;
    this.replayPlayer = null;
    this.replayWorld = null;
    this.latestSnapshot = null;
    this.localPredictedPlayer = null;
    this.predictor.clear();
    this.interpolator.clear();
  }

  private startRafLoop(): void {
    if (this.rafId !== null) return;
    this.lastFrameMs = performance.now();
    const tick = (nowMs: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastFrameMs) / 1000));
      this.lastFrameMs = nowMs;
      this.onFrame(dt, nowMs);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private onFrame(dt: number, nowMs: number): void {
    const app = useAppStore.getState();

    if (app.screen === 'replay' && this.replayPlayer && this.replayWorld && this.renderer) {
      const events = this.replayPlayer.update(dt);
      if (events.length > 0) {
        this.renderer.triggerShotEffects(events, this.replayCam.mode === '1p' ? this.replayCam.followedPlayerId : null);
        for (const ev of events) {
          if (ev.type === 'shot') {
            this.audio.playShot(ev.weaponId, ev.silenced, ev.origin, false, this.replayWorld, true);
          } else if (ev.type === 'kill') {
            this.audio.playHit(ev.headshot);
          } else if (ev.type === 'he_detonate') {
            this.audio.playExplosion(ev.pos, 'he', this.replayWorld);
          } else if (ev.type === 'flash_detonate') {
            this.audio.playExplosion(ev.pos, 'flash', this.replayWorld);
          } else if (ev.type === 'smoke_deploy') {
            this.audio.playExplosion(ev.pos, 'smoke', this.replayWorld);
          } else if (ev.type === 'molotov_detonate') {
            this.audio.playExplosion(ev.pos, 'molotov', this.replayWorld);
          }
        }
      }

      const fwd = (this.replayKeys.has('KeyW') ? 1 : 0) - (this.replayKeys.has('KeyS') ? 1 : 0);
      const right = (this.replayKeys.has('KeyD') ? 1 : 0) - (this.replayKeys.has('KeyA') ? 1 : 0);
      const up = (this.replayKeys.has('KeyE') ? 1 : 0) - (this.replayKeys.has('KeyQ') ? 1 : 0);
      this.replayCam.updateFreeCam(dt, {
        forward: fwd,
        right,
        up,
        boost: this.replayKeys.has('ShiftLeft'),
        slow: this.replayKeys.has('ControlLeft'),
      });

      // Allow mouse drag / pointer lock look in FreeCam & 3P Orbit
      if (this.input.pointerLocked) {
        const yawDelta = this.input.yaw;
        const pitchDelta = this.input.pitch;
        this.replayCam.applyLookDelta(yawDelta, pitchDelta);
        this.input.yaw = 0;
        this.input.pitch = 0;
      }

      const interp = this.replayPlayer.getInterpolatedState(48);
      const pose = this.replayCam.computeCameraPose(interp.players, this.replayWorld);
      const followed = interp.players.find((p) => p.id === this.replayCam.followedPlayerId);
      this.audio.updateListener(pose.position, pose.yaw);

      const fovBase = useSettingsStore.getState().fovOverride ?? this.replayPlayer.file.header.ruleset.global.visuals.fovDefault;
      const scopeFov =
        this.replayCam.mode === '1p' && followed && followed.scopeLevel > 0
          ? followed.scopeLevel === 2
            ? 20
            : 52
          : fovBase;

      this.renderer.renderFrame({
        dt,
        world: this.replayWorld,
        ruleset: this.replayPlayer.file.header.ruleset,
        players: interp.players.map((p) => ({
          id: p.id,
          name: p.name,
          team: p.team,
          alive: p.alive,
          pos: p.pos,
          vel: p.vel,
          yaw: p.yaw,
          pitch: p.pitch,
          cameraRollDeg: p.cameraRollDeg,
          stance: p.stance,
          weaponId: p.weaponId,
          scopeLevel: p.scopeLevel,
          reloadRemaining: p.reloadRemaining,
        })),
        grenades: interp.frame.grenades,
        smokes: interp.frame.smokes,
        fires: interp.frame.fires,
        cameraPose: {
          position: pose.position,
          yaw: pose.yaw,
          pitch: pose.pitch,
          rollDeg: pose.rollDeg,
          hidePlayerId: pose.hideLocalBodyId,
          fovDeg: scopeFov,
          showViewmodel: this.replayCam.mode === '1p' && !!followed?.alive && followed.scopeLevel === 0,
          viewmodelWeaponId: followed?.weaponId ?? 'cs2_ak47',
          viewmodelSpeed: followed ? lengthXZ(followed.vel) : 0,
          viewmodelReloading: (followed?.reloadRemaining ?? 0) > 0,
          aimPunchPitchDeg: 0,
          aimPunchYawDeg: 0,
        },
        recentReplayEvents: interp.recentEvents,
      });

      if (this.replayPlayer.isPlaying()) {
        this.notifyReplayUi();
      }
      return;
    }

    if (app.screen !== 'playing' || !this.renderer || !this.clientWorld) return;

    const ruleset = app.roomState?.ruleset;
    if (!ruleset) return;

    // Sample and transmit UserCmds at simulation tick rate
    const tickRate = ruleset.global.rules.tickRate;
    const fixedDt = 1 / tickRate;
    const overlayOpen = app.buyMenuOpen || app.pauseMenuOpen || app.settingsOpen;

    this.simAccum += dt;
    while (this.simAccum >= fixedDt) {
      this.simAccum -= fixedDt;
      const curTick = this.latestSnapshot?.tick ?? 0;
      const cmd = this.input.sampleUserCmd(curTick + 1, 0.5, overlayOpen);

      if (this.localSim) {
        this.localSim.enqueueUserCmds(this.localPlayerId, [cmd]);
      } else if (this.transport?.isOpen()) {
        this.predictor.recordInput(cmd);
        if (this.localPredictedPlayer && this.localPredictedPlayer.alive) {
          const meSnap = this.latestSnapshot?.players.find((p) => p.id === this.localPlayerId);
          const wMax =
            (meSnap ? weaponRegistry.get(meSnap.weaponId)?.maxMoveSpeed : undefined) ??
            ruleset.movement.ground.baseSpeed;
          this.predictor.predictLocalStep(
            this.localPredictedPlayer,
            cmd,
            fixedDt,
            ruleset,
            this.clientWorld,
            wMax,
            this.latestSnapshot?.phase === 'round_freeze',
          );
        }
        const batch = this.predictor.getRedundantBatch(3);
        this.transport.sendUnreliable(
          encodeClientMessage({ type: MSG.USER_CMD_BATCH, cmds: batch }),
        );
      }
    }

    // Interpolate remote entities & render
    const interp = this.interpolator.sampleInterpolated(nowMs);
    const snap = interp.latest ?? this.latestSnapshot;
    if (!snap) return;

    const me = snap.players.find((p) => p.id === this.localPlayerId) ?? snap.players[0];
    const roster = app.roomState?.roster ?? [];
    const errOff = !this.localSim ? this.predictor.decayVisualError(dt) : { x: 0, y: 0, z: 0 };

    const localPos =
      !this.localSim && this.localPredictedPlayer && me?.alive
        ? {
            x: this.localPredictedPlayer.pos.x + errOff.x,
            y: this.localPredictedPlayer.pos.y + errOff.y,
            z: this.localPredictedPlayer.pos.z + errOff.z,
          }
        : me?.pos ?? { x: 0, y: 0, z: 0 };
    const localStance =
      !this.localSim && this.localPredictedPlayer && me?.alive
        ? this.localPredictedPlayer.stance
        : me?.stance ?? 'standing';

    const renderPlayers: RenderPlayerInput[] = interp.players.map((p) => ({
      id: p.id,
      name: roster.find((r) => r.id === p.id)?.name ?? `P${p.id}`,
      team: p.team,
      alive: p.alive,
      pos: p.id === this.localPlayerId ? localPos : p.pos,
      vel: p.vel,
      yaw: p.id === this.localPlayerId ? this.input.yaw : p.yaw,
      pitch: p.id === this.localPlayerId ? this.input.pitch : p.pitch,
      cameraRollDeg: p.cameraRollDeg,
      stance: p.id === this.localPlayerId ? localStance : p.stance,
      weaponId: p.weaponId,
      scopeLevel: p.scopeLevel,
      reloadRemaining: p.reloadRemaining,
    }));

    const eyePos = me
      ? {
          x: localPos.x,
          y: localPos.y + getEyeHeight(localStance, 1.0),
          z: localPos.z,
        }
      : { x: 0, y: 1.63, z: 0 };

    const settings = useSettingsStore.getState();
    let fovDeg =
      ruleset.global.visuals.fovPolicy === 'locked_uniform'
        ? ruleset.global.visuals.fovDefault
        : clamp(
            settings.fovOverride ?? ruleset.global.visuals.fovDefault,
            ruleset.global.visuals.fovMin,
            ruleset.global.visuals.fovMax,
          );

    if (me && me.scopeLevel > 0) {
      const def = weaponRegistry.get(me.weaponId);
      const levels = def?.altFire.scopeFovLevels;
      if (levels && levels[me.scopeLevel - 1]) {
        fovDeg = levels[me.scopeLevel - 1];
      }
    }

    const camYaw = me?.alive ? this.input.yaw : me?.yaw ?? this.input.yaw;
    const camPitch = me?.alive ? this.input.pitch : me?.pitch ?? this.input.pitch;
    this.audio.updateListener(eyePos, camYaw);

    this.renderer.renderFrame({
      dt,
      world: this.clientWorld,
      ruleset,
      players: renderPlayers,
      grenades: snap.grenades,
      smokes: snap.smokes,
      fires: snap.fires,
      cameraPose: {
        position: eyePos,
        yaw: camYaw,
        pitch: camPitch,
        rollDeg: me?.cameraRollDeg ?? 0,
        hidePlayerId: me?.id ?? null,
        fovDeg,
        showViewmodel: !!me?.alive && me.scopeLevel === 0,
        viewmodelWeaponId: me?.weaponId ?? 'cs2_ak47',
        viewmodelSpeed: me ? lengthXZ(me.vel) : 0,
        viewmodelReloading: (me?.reloadRemaining ?? 0) > 0,
        aimPunchPitchDeg: me?.aimPunchPitchDeg ?? 0,
        aimPunchYawDeg: me?.aimPunchYawDeg ?? 0,
      },
    });

    // Update HUD State
    this.hitmarkerAlpha = Math.max(0, this.hitmarkerAlpha - dt * 3.5);
    this.killfeed = this.killfeed.filter((k) => k.expiresAtMs > nowMs);

    const wDef = me ? weaponRegistry.get(me.weaponId) : null;
    const maxSpd = wDef?.maxMoveSpeed ?? 5.46;
    const spdMs =
      !this.localSim && this.localPredictedPlayer && me?.alive
        ? lengthXZ(this.localPredictedPlayer.vel)
        : me
          ? lengthXZ(me.vel)
          : 0;
    const hudState: HudState = {
      phase: snap.phase,
      roundNumber: snap.roundNumber,
      phaseRemainingSec: snap.phaseRemainingSec,
      scoreT: snap.scoreT,
      scoreCT: snap.scoreCT,
      hp: me?.hp ?? 0,
      armor: me?.armor ?? 0,
      hasHelmet: me?.hasHelmet ?? false,
      money: me?.money ?? 0,
      alive: me?.alive ?? false,
      team: me?.team ?? 'T',
      weaponId: me?.weaponId ?? 'cs2_ak47',
      weaponName: wDef?.name ?? 'AK-47',
      magAmmo: me?.magAmmo ?? 0,
      reserveAmmo: me?.reserveAmmo ?? 0,
      reloading: (me?.reloadRemaining ?? 0) > 0,
      scopeLevel: me?.scopeLevel ?? 0,
      flashAlpha: me ? clamp(me.flashBlindRemaining / 1.4, 0, 1) : 0,
      speedMs: spdMs,
      speedUnits: spdMs / 0.0254,
      onGround: !this.localSim && this.localPredictedPlayer ? this.localPredictedPlayer.onGround : me?.onGround ?? true,
      accurateMove: spdMs <= maxSpd * 0.34,
      spreadRad: me?.inaccuracyTotal ?? 0,
      aimPunchPitchDeg: me?.aimPunchPitchDeg ?? 0,
      aimPunchYawDeg: me?.aimPunchYawDeg ?? 0,
      grenades: me?.grenades ?? { flashbang: 0, smoke: 0, hegrenade: 0, molotov: 0 },
      activeSlot: me?.activeSlot ?? 0,
      hitmarkerAlpha: ruleset.global.visuals.hitmarkerEnabled ? this.hitmarkerAlpha : 0,
      hitmarkerHeadshot: this.hitmarkerHeadshot,
      scoreboardHeld: this.input.scoreboardHeld,
      pointerLocked: this.input.pointerLocked,
      players: snap.players,
      killfeed: [...this.killfeed],
    };

    for (const sub of this.hudSubscribers) {
      sub(hudState);
    }
  }
}

export const gameClient = new GameClient();
