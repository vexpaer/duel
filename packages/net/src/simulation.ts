import {
  BUTTON,
  clamp,
  createEmptyUserCmd,
  deepClone,
  hasButton,
  lengthXZ,
  MovementPipeline,
  StateHistoryRingBuffer,
  type FireZoneState,
  type GrenadeKind,
  type GrenadeProjectileState,
  type MapDocument,
  type MatchRuleset,
  type MatchState,
  type PlayerPoseSnapshot,
  type PlayerState,
  type SimEvent,
  type SmokeVolumeState,
  type TeamId,
  type UserCmd,
  type Vec3,
  type WorldMutation,
} from '@duel/core';
import { ChunkedWorld } from '@duel/world';
import {
  createRuntimeForWeapon,
  getActiveWeaponRuntime,
  getEffectiveWeaponDef,
  stepWeaponRuntime,
  weaponRegistry,
} from '@duel/weapons';
import {
  detonateCS2Grenade,
  stepActiveZones,
  stepGrenadePhysics,
  tryThrowHeldGrenade,
} from '@duel/abilities';
import { ReplayRecorder, type ReplayFile } from '@duel/replay';
import { PracticeBotAI } from './bot';
import type {
  BotDifficulty,
  RoomRosterPlayer,
  RoomStatePayload,
  SnapshotPlayerState,
  WorldSnapshotPacket,
} from './protocol';

export interface MatchSimulationOptions {
  matchId: string;
  matchSeed?: number;
  roomCode?: string;
  roomName?: string;
  ruleset: MatchRuleset;
  mapDoc: MapDocument;
  mapResolver?: (mapId: string) => MapDocument;
}

export class MatchSimulation {
  state: MatchState;
  world: ChunkedWorld;
  private mapDoc: MapDocument;
  private mapResolver?: (mapId: string) => MapDocument;
  private roomCode: string;
  private roomName: string;
  private movement = new MovementPipeline();
  private history = new StateHistoryRingBuffer(128);
  private botAI = new PracticeBotAI();
  private botDifficulty: BotDifficulty = 'duel_normal';
  private recorder: ReplayRecorder | null = null;

  private nextPlayerId = 1;
  private nextGrenadeId = 1;
  private nextVolumeId = 1;
  private pendingCmds = new Map<number, UserCmd[]>();
  private latestCmdByPlayer = new Map<number, UserCmd>();
  private prevButtonsByPlayer = new Map<number, number>();
  private footstepTimers = new Map<number, number>();
  private respawnTimers = new Map<number, number>();
  private jumpPadCooldowns = new Map<number, number>();
  private chatLog: Array<{ sender: string; text: string; ts: number }> = [];

  private lastTickEvents: SimEvent[] = [];
  private lastTickMutations: WorldMutation[] = [];

  constructor(opts: MatchSimulationOptions) {
    this.roomCode = opts.roomCode ?? 'LOCAL';
    this.roomName = opts.roomName ?? 'DUEL Arena';
    this.mapDoc = opts.mapDoc;
    this.mapResolver = opts.mapResolver;
    const ruleset = deepClone(opts.ruleset);
    this.world = new ChunkedWorld(opts.mapDoc, ruleset.map);

    this.state = {
      matchId: opts.matchId,
      matchSeed: opts.matchSeed ?? 133742,
      tick: 0,
      elapsedSec: 0,
      phase: 'lobby',
      phaseRemainingSec: 0,
      roundNumber: 1,
      scoreT: 0,
      scoreCT: 0,
      hostPlayerId: 1,
      ruleset,
      players: [],
      grenades: [],
      smokes: [],
      fires: [],
    };
  }

  getBotDifficulty(): BotDifficulty {
    return this.botDifficulty;
  }

  setBotDifficulty(diff: BotDifficulty): void {
    this.botDifficulty = diff;
  }

  addChat(sender: string, text: string): void {
    const clean = text.trim().slice(0, 200);
    if (!clean) return;
    this.chatLog.push({ sender, text: clean, ts: Date.now() });
    if (this.chatLog.length > 50) this.chatLog.shift();
  }

  updateRuleset(nextRuleset: MatchRuleset): void {
    const prevMapId = this.state.ruleset.map.selection.mapId;
    const prevScale = this.state.ruleset.map.layout.mapScale;
    const prevCover = this.state.ruleset.map.layout.coverLayer;
    const prevParkour = this.state.ruleset.map.layout.parkourLayerEnabled;
    const prevMirror = this.state.ruleset.map.selection.mirrorFlip;
    const prevDestr = this.state.ruleset.map.destruction.level;

    this.state.ruleset = deepClone(nextRuleset);

    const mapChanged =
      prevMapId !== nextRuleset.map.selection.mapId ||
      prevScale !== nextRuleset.map.layout.mapScale ||
      prevCover !== nextRuleset.map.layout.coverLayer ||
      prevParkour !== nextRuleset.map.layout.parkourLayerEnabled ||
      prevMirror !== nextRuleset.map.selection.mirrorFlip ||
      prevDestr !== nextRuleset.map.destruction.level;

    if (mapChanged) {
      if (this.mapResolver && prevMapId !== nextRuleset.map.selection.mapId) {
        this.mapDoc = this.mapResolver(nextRuleset.map.selection.mapId);
      }
      this.world = new ChunkedWorld(this.mapDoc, this.state.ruleset.map);
      for (const p of this.state.players) {
        if (p.team !== 'SPECTATOR') {
          this.spawnPlayer(p, 0);
        }
      }
    }

    // Apply live vitality changes to active players
    for (const p of this.state.players) {
      p.maxHp = nextRuleset.global.vitality.maxHealth;
      p.maxArmor = nextRuleset.global.vitality.maxArmor;
      p.hp = Math.min(p.hp, p.maxHp);
    }
  }

  addPlayer(name: string, preferredTeam?: TeamId, isBot = false): PlayerState {
    const id = this.nextPlayerId++;
    const team = this.assignTeam(preferredTeam);
    const ruleset = this.state.ruleset;

    const primaryId = ruleset.arsenal.weapons.defaultPrimaryId;
    const secondaryId = ruleset.arsenal.weapons.defaultSecondaryId;

    const isFree = ruleset.global.rules.economyMode === 'free_loadout';
    const startSecId = isFree ? secondaryId : team === 'CT' ? 'cs2_usps' : 'cs2_glock';

    const player: PlayerState = {
      id,
      name: name.slice(0, 24) || `Player ${id}`,
      team,
      isBot,
      connected: true,
      ready: isBot,
      alive: false,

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

      hp: ruleset.global.vitality.maxHealth,
      maxHp: ruleset.global.vitality.maxHealth,
      armor: ruleset.global.vitality.maxArmor,
      maxArmor: ruleset.global.vitality.maxArmor,
      hasHelmet: ruleset.global.vitality.helmetEnabled,
      lastDamagedTimeSec: -999,
      flashBlindRemaining: 0,
      flashBlindTotal: 1,
      money: isFree ? 16000 : 800,
      lossStreak: 0,

      activeSlot: isFree ? 0 : 1,
      previousSlot: 2,
      primaryWeapon: isFree ? createRuntimeForWeapon(primaryId, ruleset) : null,
      secondaryWeapon: createRuntimeForWeapon(startSecId, ruleset),
      meleeWeapon: createRuntimeForWeapon('cs2_knife', ruleset),
      grenades: isFree
        ? { flashbang: 1, smoke: 1, hegrenade: 1, molotov: 1 }
        : { flashbang: 0, smoke: 0, hegrenade: 0, molotov: 0 },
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

    this.state.players.push(player);
    if (!this.state.players.some((p) => p.id === this.state.hostPlayerId && !p.isBot)) {
      const firstHuman = this.state.players.find((p) => !p.isBot);
      if (firstHuman) this.state.hostPlayerId = firstHuman.id;
    }

    if (this.state.phase !== 'lobby' && team !== 'SPECTATOR') {
      this.spawnPlayer(player, this.state.players.filter((p) => p.team === team).length - 1);
    }

    return player;
  }

  removePlayer(playerId: number): void {
    const idx = this.state.players.findIndex((p) => p.id === playerId);
    if (idx >= 0) this.state.players.splice(idx, 1);
    this.pendingCmds.delete(playerId);
    this.latestCmdByPlayer.delete(playerId);
    this.prevButtonsByPlayer.delete(playerId);
    this.footstepTimers.delete(playerId);
    this.respawnTimers.delete(playerId);

    if (this.state.hostPlayerId === playerId) {
      const nextHost = this.state.players.find((p) => !p.isBot) ?? this.state.players[0];
      this.state.hostPlayerId = nextHost ? nextHost.id : 1;
    }
  }

  switchTeam(playerId: number, team: TeamId): void {
    const p = this.state.players.find((x) => x.id === playerId);
    if (!p) return;
    p.team = team;
    if (team === 'SPECTATOR') {
      p.alive = false;
    } else if (this.state.phase !== 'lobby') {
      this.spawnPlayer(p, 0);
    }
  }

  setReady(playerId: number, ready: boolean): void {
    const p = this.state.players.find((x) => x.id === playerId);
    if (p) p.ready = ready;
  }

  enqueueUserCmds(playerId: number, cmds: UserCmd[]): void {
    const p = this.state.players.find((x) => x.id === playerId);
    if (!p) return;
    let queue = this.pendingCmds.get(playerId);
    if (!queue) {
      queue = [];
      this.pendingCmds.set(playerId, queue);
    }
    for (const cmd of cmds) {
      if (cmd.seq <= p.lastProcessedInputSeq) continue;
      if (queue.some((q) => q.seq === cmd.seq)) continue;
      queue.push(cmd);
    }
    queue.sort((a, b) => a.seq - b.seq);
    if (queue.length > 32) {
      queue.splice(0, queue.length - 32);
    }
  }

  buyItem(playerId: number, itemId: string): boolean {
    const p = this.state.players.find((x) => x.id === playerId);
    if (!p || !p.alive) return false;
    const ruleset = this.state.ruleset;
    const isRoundEcon = ruleset.global.rules.economyMode === 'round_economy';

    if (
      ruleset.global.rules.allowMidMatchSwap === 'never' ||
      (ruleset.global.rules.allowMidMatchSwap === 'spawn_zone' &&
        this.state.phase === 'round_active' &&
        isRoundEcon &&
        !this.isPlayerInBuyZone(p))
    ) {
      return false;
    }

    if (itemId === 'kevlar') {
      const cost = isRoundEcon ? 650 : 0;
      if (p.money < cost || p.armor >= p.maxArmor) return false;
      p.money -= cost;
      p.armor = p.maxArmor;
      return true;
    }

    if (itemId === 'kevlar_helmet') {
      const cost = isRoundEcon ? (p.armor >= p.maxArmor && !p.hasHelmet ? 350 : 1000) : 0;
      if (p.money < cost) return false;
      p.money -= cost;
      p.armor = p.maxArmor;
      p.hasHelmet = true;
      return true;
    }

    const grenMap: Record<string, { kind: GrenadeKind; defaultPrice: number; slot: number }> = {
      cs2_flashbang: { kind: 'flashbang', defaultPrice: 200, slot: 4 },
      cs2_smoke: { kind: 'smoke', defaultPrice: 300, slot: 5 },
      cs2_hegrenade: { kind: 'hegrenade', defaultPrice: 300, slot: 3 },
      cs2_molotov: { kind: 'molotov', defaultPrice: 400, slot: 6 },
    };
    const gren = grenMap[itemId];
    if (gren) {
      const itemCfg =
        ruleset.arsenal.throwables.items[
          gren.kind === 'hegrenade' ? 'frag' : gren.kind
        ];
      if (!itemCfg.enabled || p.grenades[gren.kind] >= itemCfg.maxCarry) return false;
      const totalGren =
        p.grenades.flashbang + p.grenades.smoke + p.grenades.hegrenade + p.grenades.molotov;
      if (totalGren >= ruleset.arsenal.throwables.maxSlots) return false;
      const cost = isRoundEcon ? itemCfg.price : 0;
      if (p.money < cost) return false;
      p.money -= cost;
      p.grenades[gren.kind]++;
      return true;
    }

    const wDef = weaponRegistry.get(itemId);
    if (!wDef) return false;
    if (!ruleset.arsenal.weapons.enabledWeaponIds.includes(wDef.id)) return false;

    const effDef = getEffectiveWeaponDef(wDef.id, ruleset);
    const cost = isRoundEcon ? effDef.price : 0;
    if (p.money < cost) return false;
    p.money -= cost;

    const rt = createRuntimeForWeapon(effDef.id, ruleset);
    if (effDef.slotCategory === 'primary') {
      p.primaryWeapon = rt;
      p.activeSlot = 0;
    } else if (effDef.slotCategory === 'secondary') {
      p.secondaryWeapon = rt;
      p.activeSlot = 1;
    }
    return true;
  }

  selectLoadout(playerId: number, primaryId: string, secondaryId: string): void {
    const p = this.state.players.find((x) => x.id === playerId);
    if (!p) return;
    if (this.state.ruleset.global.rules.economyMode !== 'free_loadout') return;
    if (weaponRegistry.get(primaryId)) {
      p.primaryWeapon = createRuntimeForWeapon(primaryId, this.state.ruleset);
      p.activeSlot = 0;
    }
    if (weaponRegistry.get(secondaryId)) {
      p.secondaryWeapon = createRuntimeForWeapon(secondaryId, this.state.ruleset);
    }
  }

  startMatch(): void {
    this.state.tick = 0;
    this.state.elapsedSec = 0;
    this.state.roundNumber = 1;
    this.state.scoreT = 0;
    this.state.scoreCT = 0;
    this.world.resetAllDestruction();
    this.state.grenades = [];
    this.state.smokes = [];
    this.state.fires = [];
    this.history.clear();
    this.botAI.reset();

    const ruleset = this.state.ruleset;
    const isFree = ruleset.global.rules.economyMode === 'free_loadout';

    for (const p of this.state.players) {
      p.kills = 0;
      p.deaths = 0;
      p.assists = 0;
      p.headshots = 0;
      p.damageDealt = 0;
      p.lossStreak = 0;
      p.money = isFree ? 16000 : 800;
      if (!isFree) {
        p.primaryWeapon = null;
        p.secondaryWeapon = createRuntimeForWeapon(
          p.team === 'CT' ? 'cs2_usps' : 'cs2_glock',
          ruleset,
        );
        p.activeSlot = 1;
        p.grenades = { flashbang: 0, smoke: 0, hegrenade: 0, molotov: 0 };
        p.armor = 0;
        p.hasHelmet = false;
      }
    }

    if (ruleset.global.rules.replayRecordingEnabled) {
      this.recorder = new ReplayRecorder(this.state);
    } else {
      this.recorder = null;
    }

    const mode = ruleset.global.match.mode;
    if (mode === 'sandbox' || mode === 'tdm' || mode === 'ffa') {
      this.state.phase = mode === 'sandbox' ? 'warmup' : 'round_active';
      this.state.phaseRemainingSec = ruleset.global.match.roundTimeSec;
      this.spawnAllPlayers();
    } else if (ruleset.global.match.warmupEnabled) {
      this.state.phase = 'warmup';
      this.state.phaseRemainingSec = ruleset.global.match.warmupTimeSec;
      this.spawnAllPlayers();
    } else {
      this.beginRound();
    }
  }

  returnToLobby(): void {
    this.state.phase = 'lobby';
    this.state.grenades = [];
    this.state.smokes = [];
    this.state.fires = [];
  }

  finalizeReplay(replayCode = ''): ReplayFile | null {
    if (!this.recorder) return null;
    if (replayCode) this.recorder.setReplayCode(replayCode);
    return this.recorder.finalize();
  }

  stepTick(): { events: SimEvent[]; mutations: WorldMutation[] } {
    const tickRate = this.state.ruleset.global.rules.tickRate;
    const dt = 1 / tickRate;
    this.state.tick++;
    this.state.elapsedSec += dt;

    const events: SimEvent[] = [];
    const mutations: WorldMutation[] = [];

    if (this.state.phase === 'lobby' || this.state.phase === 'post_match') {
      this.lastTickEvents = events;
      this.lastTickMutations = mutations;
      return { events, mutations };
    }

    const ruleset = this.state.ruleset;
    const freezeMovement = this.state.phase === 'round_freeze';

    // 1. Update Phase Timer & Transitions
    this.updatePhaseTimers(dt, events);

    // 2. Gather & execute commands for each player
    for (let i = 0; i < this.state.players.length; i++) {
      const p = this.state.players[i];
      if (p.team === 'SPECTATOR') continue;

      // Auto-respawn in warmup / sandbox / tdm / ffa
      if (!p.alive) {
        if (
          this.state.phase === 'warmup' ||
          ruleset.global.match.mode === 'sandbox' ||
          ruleset.global.match.mode === 'tdm' ||
          ruleset.global.match.mode === 'ffa'
        ) {
          const left = (this.respawnTimers.get(p.id) ?? ruleset.global.match.respawnDelaySec) - dt;
          if (left <= 0) {
            this.respawnTimers.delete(p.id);
            this.spawnPlayer(p, i);
          } else {
            this.respawnTimers.set(p.id, left);
          }
        }
        p.grenadePinPulled = false;
        p.grenadePullTime = 0;
        p.grenadeThrowAnim = 0;
        continue;
      }

      // Passive auto-regen (TF2 / Finals / OW presets)
      if (ruleset.global.vitality.autoRegenEnabled && p.hp < p.maxHp) {
        const sinceDmg = this.state.elapsedSec - p.lastDamagedTimeSec;
        if (sinceDmg >= ruleset.global.vitality.autoRegenDelaySec) {
          p.hp = Math.min(p.maxHp, p.hp + ruleset.global.vitality.autoRegenRatePerSec * dt);
        }
      }

      // Jump pad & throw animation timers
      const padCd = this.jumpPadCooldowns.get(p.id) ?? 0;
      if (padCd > 0) this.jumpPadCooldowns.set(p.id, Math.max(0, padCd - dt));
      if (p.grenadeThrowAnim > 0) {
        p.grenadeThrowAnim = Math.max(0, p.grenadeThrowAnim - dt);
      }

      let cmd: UserCmd;
      if (p.isBot) {
        cmd = this.botAI.generateCmd(
          p,
          this.state.players,
          this.world,
          this.state.tick,
          dt,
          this.botDifficulty,
          freezeMovement,
          this.state.matchSeed,
        );
      } else {
        const q = this.pendingCmds.get(p.id);
        if (q && q.length > 0) {
          cmd = q.shift()!;
          this.latestCmdByPlayer.set(p.id, cmd);
        } else {
          const prev = this.latestCmdByPlayer.get(p.id) ?? createEmptyUserCmd(0, this.state.tick);
          // Carry forward view angles and held state cleanly without re-triggering edge clicks
          cmd = {
            ...prev,
            tick: this.state.tick,
            hasNewDirectionalPress: false,
            weaponSlot: 255,
          };
        }
      }
      p.lastProcessedInputSeq = cmd.seq;

      const activeRt = getActiveWeaponRuntime(p);
      const weaponDef = activeRt ? getEffectiveWeaponDef(activeRt.weaponId, ruleset) : null;
      const weaponMaxSpeed = weaponDef
        ? activeRt && activeRt.scopeLevel > 0 && weaponDef.altFire.scopedMoveSpeed
          ? weaponDef.altFire.scopedMoveSpeed
          : weaponDef.maxMoveSpeed
        : ruleset.movement.ground.baseSpeed;

      // Step Movement
      const moveRes = this.movement.step({
        player: p,
        cmd,
        dt,
        config: ruleset.movement,
        world: this.world,
        weaponMaxSpeed,
        isScoped: (activeRt?.scopeLevel ?? 0) > 0,
        isADS: false,
        freezeMovement,
      });

      // Interactive Jump Pads
      if (ruleset.map.interactives.mapJumpPadsEnabled && (this.jumpPadCooldowns.get(p.id) ?? 0) <= 0) {
        for (const inter of this.world.getInteractives()) {
          if (inter.kind !== 'jump_pad') continue;
          const dist = Math.hypot(
            p.pos.x - inter.position.x,
            p.pos.y - inter.position.y,
            p.pos.z - inter.position.z,
          );
          if (dist <= 1.35) {
            const n = inter.normal ?? { x: 0, y: 1, z: 0 };
            const pwr = (inter.power ?? 14.5) * ruleset.map.interactives.powerScale;
            p.vel.x = p.vel.x * 0.85 + n.x * pwr;
            p.vel.y = n.y * pwr;
            p.vel.z = p.vel.z * 0.85 + n.z * pwr;
            p.onGround = false;
            this.jumpPadCooldowns.set(p.id, 0.35);
            break;
          }
        }
      }

      // Fall damage
      if (
        moveRes.landed &&
        ruleset.global.vitality.fallDamageEnabled &&
        moveRes.landingImpactSpeed > 11.5
      ) {
        const safeFallSpeed = Math.sqrt(
          2 * ruleset.movement.air.gravity * ruleset.global.vitality.fallSafeHeight,
        );
        if (moveRes.landingImpactSpeed > safeFallSpeed) {
          const rawFall =
            (moveRes.landingImpactSpeed - safeFallSpeed) *
            12 *
            ruleset.global.vitality.fallDamageScale;
          const fallDmg = Math.floor(rawFall);
          if (fallDmg > 0) {
            p.hp = Math.max(0, p.hp - fallDmg);
            if (p.hp <= 0) {
              p.alive = false;
              p.deaths++;
              events.push({
                type: 'kill',
                tick: this.state.tick,
                attackerId: p.id,
                victimId: p.id,
                weaponId: 'fall',
                headshot: false,
                wallbang: false,
                throughSmoke: false,
              });
            }
          }
        }
      }

      // Footsteps audio event
      if (p.onGround && !freezeMovement && lengthXZ(p.vel) > 2.2) {
        const silentWalk =
          ruleset.movement.ground.walkSilentFootsteps &&
          (hasButton(cmd, BUTTON.WALK) || p.stance !== 'standing');
        if (!silentWalk) {
          const ft = (this.footstepTimers.get(p.id) ?? 0) + dt;
          if (ft >= 0.34) {
            this.footstepTimers.set(p.id, 0);
            events.push({
              type: 'footstep',
              tick: this.state.tick,
              playerId: p.id,
              pos: { ...p.pos },
              material: 'concrete',
              volume: ruleset.global.rules.footstepAudioScale,
            });
          } else {
            this.footstepTimers.set(p.id, ft);
          }
        }
      }

      // Weapon & Grenade Execution (disabled during freeze & post-round except movement)
      const prevBtn = this.prevButtonsByPlayer.get(p.id) ?? 0;
      if (this.state.phase !== 'round_freeze' && p.alive) {
        if (p.activeSlot >= 3) {
          // Handle slot switching back from grenade or throwing grenade
          if (cmd.weaponSlot !== 255 && cmd.weaponSlot !== p.activeSlot) {
            p.grenadePinPulled = false;
            p.grenadePullTime = 0;
            const wOut = stepWeaponRuntime({
              player: p,
              allPlayers: this.state.players,
              cmd,
              prevButtons: prevBtn,
              dt,
              tick: this.state.tick,
              matchSeed: this.state.matchSeed,
              ruleset,
              world: this.world,
              smokes: this.state.smokes,
              getPoseForLagComp: (targetId, pingMs, subtick) =>
                this.getLagCompPose(targetId, pingMs, subtick),
              onDamageElement: (elId, dmg, dir) => {
                const m = this.world.applyDamageToElement(elId, dmg, dir, this.state.tick);
                if (m) mutations.push(m);
                return m;
              },
            });
            events.push(...wOut.events);
          } else {
            const thrown = tryThrowHeldGrenade(
              p,
              cmd,
              prevBtn,
              this.nextGrenadeId++,
              ruleset,
              this.state.tick,
              events,
            );
            if (thrown) {
              this.state.grenades.push(thrown);
            }
          }
        } else {
          const wOut = stepWeaponRuntime({
            player: p,
            allPlayers: this.state.players,
            cmd,
            prevButtons: prevBtn,
            dt,
            tick: this.state.tick,
            matchSeed: this.state.matchSeed,
            ruleset,
            world: this.world,
            smokes: this.state.smokes,
            getPoseForLagComp: (targetId, pingMs, subtick) =>
              this.getLagCompPose(targetId, pingMs, subtick),
            onDamageElement: (elId, dmg, dir) => {
              const m = this.world.applyDamageToElement(elId, dmg, dir, this.state.tick);
              if (m) mutations.push(m);
              return m;
            },
          });
          events.push(...wOut.events);
        }
      } else {
        p.grenadePinPulled = false;
        p.grenadePullTime = 0;
      }
      this.prevButtonsByPlayer.set(p.id, cmd.buttons);
    }

    // 3. Step Grenades & Active Smoke/Fire Zones
    for (let i = this.state.grenades.length - 1; i >= 0; i--) {
      const g = this.state.grenades[i];
      const stepRes = stepGrenadePhysics(g, dt, this.state.tick, this.world, ruleset, events);
      if (stepRes.detonate) {
        this.state.grenades.splice(i, 1);
        detonateCS2Grenade({
          grenade: g,
          tick: this.state.tick,
          players: this.state.players,
          smokes: this.state.smokes,
          fires: this.state.fires,
          world: this.world,
          ruleset,
          nextVolumeId: () => this.nextVolumeId++,
          onDamageElement: (elId, dmg, dir) => {
            const m = this.world.applyDamageToElement(elId, dmg, dir, this.state.tick);
            if (m) mutations.push(m);
            return m;
          },
          events,
        });
      }
    }

    stepActiveZones({
      dt,
      tick: this.state.tick,
      players: this.state.players,
      smokes: this.state.smokes,
      fires: this.state.fires,
      ruleset,
      events,
    });

    // 4. Push current player poses into History Ring Buffer for Lag Compensation
    this.history.pushFrame(
      this.state.tick,
      this.state.players.map((p) => ({
        playerId: p.id,
        alive: p.alive,
        pos: { ...p.pos },
        yaw: p.yaw,
        pitch: p.pitch,
        stance: p.stance,
        hp: p.hp,
        armor: p.armor,
      })),
    );

    // 5. Evaluate Round / Match Win Conditions
    this.evaluateMatchRules(events);

    // 6. Record Replay Tick
    if (this.recorder) {
      this.recorder.recordTick(this.state, events, mutations, this.world);
    }

    this.lastTickEvents = events;
    this.lastTickMutations = mutations;
    return { events, mutations };
  }

  private getLagCompPose(
    targetId: number,
    shooterPingMs: number,
    subtick: number,
  ): PlayerPoseSnapshot | null {
    const ruleset = this.state.ruleset;
    const maxRewindMs = ruleset.global.rules.lagCompMaxMs;
    const tickRate = ruleset.global.rules.tickRate;
    const clampedMs = clamp(shooterPingMs, 0, maxRewindMs);
    const rewindTicks = (clampedMs * 0.001) * tickRate + (1 - subtick) * 0.5;
    const targetTick = Math.max(0, this.state.tick - rewindTicks);
    return this.history.getPoseAtTick(targetTick, targetId);
  }

  private updatePhaseTimers(dt: number, events: SimEvent[]): void {
    const ruleset = this.state.ruleset;
    if (this.state.phaseRemainingSec > 0) {
      this.state.phaseRemainingSec = Math.max(0, this.state.phaseRemainingSec - dt);
    }

    if (this.state.phase === 'warmup' && ruleset.global.match.mode !== 'sandbox') {
      if (this.state.phaseRemainingSec === 0) {
        this.beginRound(events);
      }
    } else if (this.state.phase === 'round_freeze') {
      if (this.state.phaseRemainingSec === 0) {
        this.state.phase = 'round_active';
        this.state.phaseRemainingSec = ruleset.global.match.roundTimeSec;
      }
    } else if (this.state.phase === 'round_active') {
      if (
        this.state.phaseRemainingSec === 0 &&
        (ruleset.global.match.mode === 'duel_1v1' ||
          ruleset.global.match.mode === 'arena_1v1_ladder' ||
          ruleset.global.match.mode === 'round_elimination')
      ) {
        // Time expired: CT wins in tactical or DRAW if both alive in 1v1
        const tAlive = this.state.players.some((p) => p.team === 'T' && p.alive);
        const ctAlive = this.state.players.some((p) => p.team === 'CT' && p.alive);
        const winner: TeamId | 'DRAW' =
          tAlive && !ctAlive ? 'T' : !tAlive && ctAlive ? 'CT' : 'CT';
        this.finishRound(winner, 'time', events);
      } else if (
        this.state.phaseRemainingSec === 0 &&
        (ruleset.global.match.mode === 'tdm' || ruleset.global.match.mode === 'ffa')
      ) {
        this.state.phase = 'post_match';
      }
    } else if (this.state.phase === 'round_post') {
      if (this.state.phaseRemainingSec === 0) {
        if (this.isMatchWon()) {
          this.state.phase = 'post_match';
        } else {
          this.state.roundNumber++;
          // Halftime check
          const winScore = ruleset.global.match.winScore;
          if (
            ruleset.global.match.halftimeSwap &&
            this.state.roundNumber === winScore &&
            this.state.scoreT + this.state.scoreCT === winScore - 1
          ) {
            const tmp = this.state.scoreT;
            this.state.scoreT = this.state.scoreCT;
            this.state.scoreCT = tmp;
            for (const p of this.state.players) {
              if (p.team === 'T') p.team = 'CT';
              else if (p.team === 'CT') p.team = 'T';
              if (ruleset.global.rules.economyMode === 'round_economy') {
                p.money = 800;
                p.lossStreak = 0;
                p.primaryWeapon = null;
                p.secondaryWeapon = createRuntimeForWeapon(
                  p.team === 'CT' ? 'cs2_usps' : 'cs2_glock',
                  ruleset,
                );
                p.activeSlot = 1;
                p.armor = 0;
                p.hasHelmet = false;
              }
            }
          }
          this.beginRound(events);
        }
      }
    }
  }

  private evaluateMatchRules(events: SimEvent[]): void {
    const mode = this.state.ruleset.global.match.mode;
    const winScore = this.state.ruleset.global.match.winScore;

    if (mode === 'tdm') {
      const tKills = this.state.players
        .filter((p) => p.team === 'T')
        .reduce((a, b) => a + b.kills, 0);
      const ctKills = this.state.players
        .filter((p) => p.team === 'CT')
        .reduce((a, b) => a + b.kills, 0);
      this.state.scoreT = tKills;
      this.state.scoreCT = ctKills;
      if (tKills >= winScore || ctKills >= winScore) {
        this.state.phase = 'post_match';
      }
      return;
    }

    if (mode === 'ffa') {
      if (this.state.players.some((p) => p.kills >= winScore)) {
        this.state.phase = 'post_match';
      }
      return;
    }

    if (this.state.phase !== 'round_active') return;
    if (mode !== 'duel_1v1' && mode !== 'arena_1v1_ladder' && mode !== 'round_elimination') return;

    const tPlayers = this.state.players.filter((p) => p.team === 'T');
    const ctPlayers = this.state.players.filter((p) => p.team === 'CT');
    if (tPlayers.length === 0 || ctPlayers.length === 0) return;

    const tAlive = tPlayers.some((p) => p.alive);
    const ctAlive = ctPlayers.some((p) => p.alive);

    if (!tAlive && !ctAlive) {
      this.finishRound('DRAW', 'elimination', events);
    } else if (!tAlive) {
      this.finishRound('CT', 'elimination', events);
    } else if (!ctAlive) {
      this.finishRound('T', 'elimination', events);
    }
  }

  private finishRound(
    winner: TeamId | 'DRAW',
    reason: 'elimination' | 'time',
    events: SimEvent[],
  ): void {
    if (winner === 'T') this.state.scoreT++;
    else if (winner === 'CT') this.state.scoreCT++;

    this.state.phase = 'round_post';
    this.state.phaseRemainingSec = this.state.ruleset.global.match.postRoundTimeSec;

    // CS2 Economy round payouts
    if (this.state.ruleset.global.rules.economyMode === 'round_economy') {
      for (const p of this.state.players) {
        if (p.team === 'SPECTATOR') continue;
        if (p.team === winner) {
          p.lossStreak = Math.max(0, p.lossStreak - 1);
          p.money = Math.min(16000, p.money + 3250);
        } else {
          p.lossStreak = Math.min(4, p.lossStreak + 1);
          const lossReward = 1400 + p.lossStreak * 500;
          p.money = Math.min(16000, p.money + lossReward);
        }
      }
    }

    events.push({
      type: 'round_end',
      tick: this.state.tick,
      roundNumber: this.state.roundNumber,
      winnerTeam: winner,
      reason,
    });
  }

  private isMatchWon(): boolean {
    const win = this.state.ruleset.global.match.winScore;
    const ot = this.state.ruleset.global.match.overtimeMode;
    const t = this.state.scoreT;
    const c = this.state.scoreCT;
    if (t < win && c < win) return false;
    if (ot === 'win_by_two' && Math.abs(t - c) < 2) return false;
    return true;
  }

  private beginRound(events?: SimEvent[]): void {
    const ruleset = this.state.ruleset;
    if (ruleset.map.destruction.resetEachRound) {
      this.world.resetAllDestruction();
    }
    this.state.grenades = [];
    this.state.smokes = [];
    this.state.fires = [];
    this.botAI.reset();

    this.spawnAllPlayers();

    if (ruleset.global.match.freezeTimeSec > 0) {
      this.state.phase = 'round_freeze';
      this.state.phaseRemainingSec = ruleset.global.match.freezeTimeSec;
    } else {
      this.state.phase = 'round_active';
      this.state.phaseRemainingSec = ruleset.global.match.roundTimeSec;
    }

    if (events) {
      events.push({
        type: 'round_start',
        tick: this.state.tick,
        roundNumber: this.state.roundNumber,
      });
    }
  }

  private spawnAllPlayers(): void {
    let tIdx = 0;
    let ctIdx = 0;
    for (const p of this.state.players) {
      if (p.team === 'SPECTATOR') {
        p.alive = false;
        continue;
      }
      const laneIdx = p.team === 'T' ? tIdx++ : ctIdx++;
      this.spawnPlayer(p, laneIdx);
    }
  }

  private spawnPlayer(p: PlayerState, slotIdx: number): void {
    const ruleset = this.state.ruleset;
    const spawnKind =
      p.team === 'T' ? 'spawn_t' : p.team === 'CT' ? 'spawn_ct' : 'spawn_ffa';
    let zones = this.world.getSemanticZones(spawnKind);
    if (zones.length === 0) {
      zones = this.world.getSemanticZones(p.team === 'CT' ? 'spawn_ct' : 'spawn_t');
    }

    const chosen =
      zones.length > 0
        ? zones[(slotIdx + (ruleset.map.layout.spawnPolicy === 'duel_lanes' ? this.state.roundNumber - 1 : 0)) % zones.length]
        : null;

    if (chosen) {
      p.pos = {
        x: (chosen.min.x + chosen.max.x) * 0.5,
        y: chosen.min.y + 0.02,
        z: (chosen.min.z + chosen.max.z) * 0.5,
      };
      p.yaw = chosen.yaw ?? (p.team === 'CT' ? Math.PI : 0);
    } else {
      p.pos = { x: 0, y: 0.02, z: p.team === 'CT' ? -8 : 8 };
      p.yaw = p.team === 'CT' ? Math.PI : 0;
    }

    p.pitch = 0;
    p.vel = { x: 0, y: 0, z: 0 };
    p.cameraRollDeg = 0;
    p.stance = 'standing';
    p.onGround = true;
    p.alive = true;
    p.hp = ruleset.global.vitality.maxHealth;
    p.maxHp = ruleset.global.vitality.maxHealth;

    const isFree = ruleset.global.rules.economyMode === 'free_loadout';
    if (isFree) {
      p.armor = ruleset.global.vitality.maxArmor;
      p.hasHelmet = ruleset.global.vitality.helmetEnabled;
      if (!p.primaryWeapon) {
        p.primaryWeapon = createRuntimeForWeapon(
          ruleset.arsenal.weapons.defaultPrimaryId,
          ruleset,
        );
      } else {
        p.primaryWeapon = createRuntimeForWeapon(p.primaryWeapon.weaponId, ruleset);
      }
      if (!p.secondaryWeapon) {
        p.secondaryWeapon = createRuntimeForWeapon(
          ruleset.arsenal.weapons.defaultSecondaryId,
          ruleset,
        );
      } else {
        p.secondaryWeapon = createRuntimeForWeapon(p.secondaryWeapon.weaponId, ruleset);
      }
      p.activeSlot = p.primaryWeapon ? 0 : 1;
      p.grenades = {
        flashbang: ruleset.arsenal.throwables.items.flashbang.enabled ? 1 : 0,
        smoke: ruleset.arsenal.throwables.items.smoke.enabled ? 1 : 0,
        hegrenade: ruleset.arsenal.throwables.items.frag.enabled ? 1 : 0,
        molotov: ruleset.arsenal.throwables.items.molotov.enabled ? 1 : 0,
      };
    } else {
      // Refill mag/reserve on surviving weapons between rounds
      if (p.primaryWeapon) {
        const d = getEffectiveWeaponDef(p.primaryWeapon.weaponId, ruleset);
        p.primaryWeapon.magAmmo = d.reload.magazineSize;
        p.primaryWeapon.reserveAmmo = d.reload.reserveMax;
        p.primaryWeapon.reloadRemaining = 0;
        p.primaryWeapon.scopeLevel = 0;
      }
      if (p.secondaryWeapon) {
        const d = getEffectiveWeaponDef(p.secondaryWeapon.weaponId, ruleset);
        p.secondaryWeapon.magAmmo = d.reload.magazineSize;
        p.secondaryWeapon.reserveAmmo = d.reload.reserveMax;
        p.secondaryWeapon.reloadRemaining = 0;
      }
    }

    p.flashBlindRemaining = 0;
    p.taggingRemaining = 0;
    p.aimPunchPitchDeg = 0;
    p.aimPunchYawDeg = 0;
    p.isSliding = false;
    p.grenadePinPulled = false;
    p.grenadePullTime = 0;
    p.grenadeThrowAnim = 0;
    p.isWallrunning = false;
  }

  private isPlayerInBuyZone(p: PlayerState): boolean {
    const kind = p.team === 'CT' ? 'buy_zone_ct' : 'buy_zone_t';
    return this.world.isInsideZone(p.pos, kind) !== null;
  }

  private assignTeam(preferred?: TeamId): TeamId {
    if (this.state.ruleset.global.match.teamFormat === 'ffa') return 'FFA';
    if (preferred === 'SPECTATOR') return 'SPECTATOR';
    const tCount = this.state.players.filter((p) => p.team === 'T').length;
    const ctCount = this.state.players.filter((p) => p.team === 'CT').length;
    if (preferred === 'T' || preferred === 'CT') return preferred;
    return tCount <= ctCount ? 'T' : 'CT';
  }

  buildRoomStatePayload(): RoomStatePayload {
    const roster: RoomRosterPlayer[] = this.state.players.map((p) => ({
      id: p.id,
      name: p.name,
      team: p.team,
      isBot: p.isBot,
      ready: p.ready,
      pingMs: p.pingMs,
      kills: p.kills,
      deaths: p.deaths,
      damageDealt: p.damageDealt,
      money: p.money,
    }));

    return {
      roomCode: this.roomCode,
      roomName: this.roomName,
      hostPlayerId: this.state.hostPlayerId,
      phase: this.state.phase,
      roundNumber: this.state.roundNumber,
      scoreT: this.state.scoreT,
      scoreCT: this.state.scoreCT,
      phaseRemainingSec: this.state.phaseRemainingSec,
      ruleset: this.state.ruleset,
      roster,
      botDifficulty: this.botDifficulty,
      chat: this.chatLog.slice(-20),
    };
  }

  buildSnapshotPacket(): WorldSnapshotPacket {
    const ruleset = this.state.ruleset;
    const players: SnapshotPlayerState[] = this.state.players
      .filter((p) => p.team !== 'SPECTATOR')
      .map((p) => {
        const activeRt = getActiveWeaponRuntime(p);
        const wDef = activeRt ? getEffectiveWeaponDef(activeRt.weaponId, ruleset) : null;
        const grenId =
          p.activeSlot === 3
            ? 'cs2_hegrenade'
            : p.activeSlot === 4
              ? 'cs2_flashbang'
              : p.activeSlot === 5
                ? 'cs2_smoke'
                : p.activeSlot === 6
                  ? 'cs2_molotov'
                  : p.meleeWeapon.weaponId;
        const spreadRad =
          activeRt && wDef ? wDef.spread.computeTotalSpreadRad(p, activeRt, wDef, ruleset) : 0;

        return {
          id: p.id,
          team: p.team,
          alive: p.alive,
          stance: p.stance,
          hasHelmet: p.hasHelmet,
          onGround: p.onGround,
          isSliding: p.isSliding,
          isWallrunning: p.isWallrunning,
          activeSlot: p.activeSlot,
          weaponId: activeRt ? activeRt.weaponId : grenId,
          pos: { ...p.pos },
          vel: { ...p.vel },
          yaw: p.yaw,
          pitch: p.pitch,
          cameraRollDeg: p.cameraRollDeg,
          hp: p.hp,
          armor: p.armor,
          magAmmo: activeRt ? activeRt.magAmmo : 0,
          reserveAmmo: activeRt ? activeRt.reserveAmmo : 0,
          scopeLevel: activeRt ? activeRt.scopeLevel : 0,
          reloadRemaining: activeRt ? activeRt.reloadRemaining : 0,
          flashBlindRemaining: p.flashBlindRemaining,
          kills: p.kills,
          deaths: p.deaths,
          damageDealt: p.damageDealt,
          money: p.money,
          pingMs: p.pingMs,
          lastProcessedInputSeq: p.lastProcessedInputSeq,
          grenades: { ...p.grenades },
          aimPunchPitchDeg: p.aimPunchPitchDeg,
          aimPunchYawDeg: p.aimPunchYawDeg,
          inaccuracyTotal: spreadRad,
          deployRemaining: activeRt ? activeRt.deployRemaining : 0,
          deployTotal: activeRt ? activeRt.deployTotal : 0,
          reloadTotal: activeRt ? activeRt.reloadTotal : 0,
          inspectRemaining: activeRt ? activeRt.inspectRemaining : 0,
          silencerDetached: activeRt ? activeRt.silencerDetached : false,
          meleeSwingCount: activeRt ? activeRt.meleeSwingCount : 0,
          lastMeleeHeavy: activeRt ? activeRt.lastMeleeHeavy : false,
          grenadePinPulled: p.grenadePinPulled,
          grenadeThrowAnim: p.grenadeThrowAnim,
        };
      });

    return {
      tick: this.state.tick,
      phase: this.state.phase,
      roundNumber: this.state.roundNumber,
      phaseRemainingSec: this.state.phaseRemainingSec,
      scoreT: this.state.scoreT,
      scoreCT: this.state.scoreCT,
      players,
      grenades: this.state.grenades.map((g) => ({ ...g, pos: { ...g.pos }, vel: { ...g.vel } })),
      smokes: this.state.smokes.map((s) => ({
        ...s,
        center: { ...s.center },
        carvedHoles: [...s.carvedHoles],
      })),
      fires: this.state.fires.map((f) => ({ ...f, center: { ...f.center } })),
      events: this.lastTickEvents,
      mutations: this.lastTickMutations,
    };
  }
}
