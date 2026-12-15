import {
  clamp,
  getEyeHeight,
  horizontalBasisFromYaw,
  lerp,
  lerpAngleRad,
  lerpVec3,
  lookDirFromAngles,
  MAX_PITCH_RAD,
  type IWorldQuery,
  type SimEvent,
  type Vec3,
} from '@duel/core';
import type {
  CameraBookmark,
  ReplayCameraMode,
  ReplayDeltaFrame,
  ReplayFile,
  ReplayKeyframe,
  ReplayPlayerFrame,
  ReplaySpeed,
} from './types';

export interface InterpolatedReplayState {
  tickFloat: number;
  timeSec: number;
  frame: ReplayDeltaFrame;
  players: ReplayPlayerFrame[];
  recentEvents: SimEvent[];
}

export class ReplayPlayer {
  readonly file: ReplayFile;
  private world: IWorldQuery;
  private frameByTick = new Map<number, number>();
  private currentTickFloat = 0;
  private playing = false;
  private speed: ReplaySpeed = 1;
  private lastAppliedWorldTick = -1;

  constructor(file: ReplayFile, world: IWorldQuery) {
    this.file = file;
    this.world = world;
    for (let i = 0; i < file.frames.length; i++) {
      this.frameByTick.set(file.frames[i].tick, i);
    }
    this.seekToTick(file.frames[0]?.tick ?? 0);
  }

  isPlaying(): boolean {
    return this.playing;
  }

  getSpeed(): ReplaySpeed {
    return this.speed;
  }

  getTickRate(): number {
    return this.file.header.tickRate;
  }

  getStartTick(): number {
    return this.file.frames[0]?.tick ?? 0;
  }

  getEndTick(): number {
    return this.file.frames[this.file.frames.length - 1]?.tick ?? 0;
  }

  getCurrentTick(): number {
    return Math.round(this.currentTickFloat);
  }

  getCurrentTickFloat(): number {
    return this.currentTickFloat;
  }

  getCurrentTimeSec(): number {
    return (this.currentTickFloat - this.getStartTick()) / this.file.header.tickRate;
  }

  getTotalDurationSec(): number {
    const span = Math.max(0, this.getEndTick() - this.getStartTick());
    return span / this.file.header.tickRate;
  }

  play(): void {
    if (this.currentTickFloat >= this.getEndTick()) {
      this.seekToTick(this.getStartTick());
    }
    this.playing = true;
  }

  pause(): void {
    this.playing = false;
  }

  togglePlay(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  setSpeed(speed: ReplaySpeed): void {
    this.speed = speed;
  }

  stepTick(deltaTicks: number): void {
    this.playing = false;
    this.seekToTick(Math.round(this.currentTickFloat) + deltaTicks);
  }

  jumpSeconds(deltaSec: number): void {
    this.seekToTick(this.currentTickFloat + deltaSec * this.file.header.tickRate);
  }

  jumpToBookmark(index: number): void {
    const bm = this.file.bookmarks[index];
    if (!bm) return;
    this.seekToTick(bm.tick);
  }

  /**
   * Instant O(log K) + <= 320 tick bidirectional seek with exact world destruction rollback!
   */
  seekToTick(targetTickFloat: number): void {
    if (this.file.frames.length === 0) return;
    const minT = this.getStartTick();
    const maxT = this.getEndTick();
    const clamped = clamp(targetTickFloat, minT, maxT);
    const targetTick = Math.floor(clamped);
    this.currentTickFloat = clamped;

    // Fast path: advancing forward 1..few ticks without passing backward
    if (
      targetTick >= this.lastAppliedWorldTick &&
      targetTick - this.lastAppliedWorldTick <= 32 &&
      this.lastAppliedWorldTick >= 0
    ) {
      for (let t = this.lastAppliedWorldTick + 1; t <= targetTick; t++) {
        const idx = this.frameByTick.get(t);
        if (idx !== undefined) {
          for (const mut of this.file.frames[idx].mutations) {
            this.world.applyMutation(mut);
          }
        }
      }
      this.lastAppliedWorldTick = targetTick;
      return;
    }

    // Bidirectional / long jump: find nearest keyframe K <= targetTick via binary search
    const kfs = this.file.keyframes;
    let kf: ReplayKeyframe | null = kfs[0] ?? null;
    if (kfs.length > 0) {
      let lo = 0;
      let hi = kfs.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (kfs[mid].tick <= targetTick) {
          kf = kfs[mid];
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
    }

    if (kf) {
      // Rollback or restore exact world destruction state from keyframe snapshot!
      this.world.restoreDestructionSnapshot(kf.worldSnapshot);
      const startIdx = this.frameByTick.get(kf.tick) ?? 0;
      const endIdx = this.frameByTick.get(targetTick) ?? startIdx;
      for (let i = startIdx + 1; i <= endIdx; i++) {
        const frame = this.file.frames[i];
        if (!frame) break;
        for (const mut of frame.mutations) {
          this.world.applyMutation(mut);
        }
      }
    }
    this.lastAppliedWorldTick = targetTick;
  }

  update(realDt: number): SimEvent[] {
    if (!this.playing || this.file.frames.length === 0) return [];
    const prevTick = Math.floor(this.currentTickFloat);
    const nextTickFloat = this.currentTickFloat + realDt * this.file.header.tickRate * this.speed;
    if (nextTickFloat >= this.getEndTick()) {
      this.seekToTick(this.getEndTick());
      this.playing = false;
    } else {
      this.seekToTick(nextTickFloat);
    }

    const newTick = Math.floor(this.currentTickFloat);
    const emitted: SimEvent[] = [];
    for (let t = prevTick + 1; t <= newTick; t++) {
      const idx = this.frameByTick.get(t);
      if (idx !== undefined) {
        emitted.push(...this.file.frames[idx].events);
      }
    }
    return emitted;
  }

  getInterpolatedState(tracerHistoryTicks = 64): InterpolatedReplayState {
    const frames = this.file.frames;
    const emptyFrame: ReplayDeltaFrame = {
      tick: 0,
      phase: 'lobby',
      roundNumber: 1,
      phaseRemainingSec: 0,
      scoreT: 0,
      scoreCT: 0,
      players: [],
      grenades: [],
      smokes: [],
      fires: [],
      events: [],
      mutations: [],
    };
    if (frames.length === 0) {
      return { tickFloat: 0, timeSec: 0, frame: emptyFrame, players: [], recentEvents: [] };
    }

    const loTick = Math.floor(this.currentTickFloat);
    const idx0 = this.frameByTick.get(loTick) ?? 0;
    const idx1 = Math.min(frames.length - 1, idx0 + 1);
    const f0 = frames[idx0];
    const f1 = frames[idx1];
    const alpha = f0.tick === f1.tick ? 0 : clamp(this.currentTickFloat - f0.tick, 0, 1);

    const players: ReplayPlayerFrame[] = f0.players.map((p0) => {
      const p1 = f1.players.find((x) => x.id === p0.id) ?? p0;
      return {
        ...p0,
        pos: lerpVec3(p0.pos, p1.pos, alpha),
        vel: lerpVec3(p0.vel, p1.vel, alpha),
        yaw: lerpAngleRad(p0.yaw, p1.yaw, alpha),
        pitch: lerp(p0.pitch, p1.pitch, alpha),
        cameraRollDeg: lerp(p0.cameraRollDeg, p1.cameraRollDeg, alpha),
      };
    });

    // Collect recent events (tracers / hits) for visual overlay
    const recentEvents: SimEvent[] = [];
    const minHistIdx = Math.max(0, idx0 - tracerHistoryTicks);
    for (let i = minHistIdx; i <= idx0; i++) {
      recentEvents.push(...frames[i].events);
    }

    return {
      tickFloat: this.currentTickFloat,
      timeSec: this.getCurrentTimeSec(),
      frame: f0,
      players,
      recentEvents,
    };
  }
}

export class ReplayCameraController {
  mode: ReplayCameraMode = '1p';
  followedPlayerId = 1;
  orbitYaw = 0;
  orbitPitch = 0.3;
  orbitDistance = 4.2;

  freePos: Vec3 = { x: 0, y: 5, z: 12 };
  freeVel: Vec3 = { x: 0, y: 0, z: 0 };
  freeYaw = 0;
  freePitch = -0.2;
  freeSpeed = 12.0;

  bookmarks = new Map<number, CameraBookmark>();

  setMode(mode: ReplayCameraMode, players?: ReplayPlayerFrame[]): void {
    this.mode = mode;
    if (mode === 'freecam' && players) {
      const p = players.find((x) => x.id === this.followedPlayerId) ?? players[0];
      if (p) {
        this.freePos = { x: p.pos.x, y: p.pos.y + 2.0, z: p.pos.z };
        this.freeYaw = p.yaw;
        this.freePitch = p.pitch;
      }
    }
  }

  saveBookmark(slot: number, fov = 100): void {
    this.bookmarks.set(slot, {
      slot,
      position: { ...this.freePos },
      yaw: this.freeYaw,
      pitch: this.freePitch,
      fov,
    });
  }

  loadBookmark(slot: number): boolean {
    const bm = this.bookmarks.get(slot);
    if (!bm) return false;
    this.mode = 'freecam';
    this.freePos = { ...bm.position };
    this.freeYaw = bm.yaw;
    this.freePitch = bm.pitch;
    this.freeVel = { x: 0, y: 0, z: 0 };
    return true;
  }

  updateFreeCam(
    dt: number,
    input: { forward: number; right: number; up: number; boost: boolean; slow: boolean },
  ): void {
    if (this.mode !== 'freecam') return;
    const { forward, right } = horizontalBasisFromYaw(this.freeYaw);
    const spd = this.freeSpeed * (input.boost ? 2.4 : input.slow ? 0.35 : 1.0);
    const targetVel: Vec3 = {
      x: (forward.x * input.forward + right.x * input.right) * spd,
      y: input.up * spd,
      z: (forward.z * input.forward + right.z * input.right) * spd,
    };
    const damp = clamp(dt * 12, 0, 1);
    this.freeVel.x = lerp(this.freeVel.x, targetVel.x, damp);
    this.freeVel.y = lerp(this.freeVel.y, targetVel.y, damp);
    this.freeVel.z = lerp(this.freeVel.z, targetVel.z, damp);
    this.freePos.x += this.freeVel.x * dt;
    this.freePos.y += this.freeVel.y * dt;
    this.freePos.z += this.freeVel.z * dt;
  }

  applyLookDelta(deltaYawRad: number, deltaPitchRad: number): void {
    if (this.mode === 'freecam') {
      this.freeYaw += deltaYawRad;
      this.freePitch = clamp(this.freePitch + deltaPitchRad, -MAX_PITCH_RAD, MAX_PITCH_RAD);
    } else if (this.mode === '3p') {
      this.orbitYaw += deltaYawRad;
      this.orbitPitch = clamp(this.orbitPitch - deltaPitchRad, -1.2, 1.35);
    }
  }

  computeCameraPose(
    players: ReplayPlayerFrame[],
    world: IWorldQuery,
  ): { position: Vec3; yaw: number; pitch: number; rollDeg: number; hideLocalBodyId: number | null } {
    if (this.mode === 'freecam') {
      return {
        position: { ...this.freePos },
        yaw: this.freeYaw,
        pitch: this.freePitch,
        rollDeg: 0,
        hideLocalBodyId: null,
      };
    }

    if (this.mode === 'overhead') {
      const b = world.getBounds();
      const cx = (b.min.x + b.max.x) * 0.5;
      const cz = (b.min.z + b.max.z) * 0.5;
      const span = Math.max(b.max.x - b.min.x, b.max.z - b.min.z);
      return {
        position: { x: cx, y: Math.max(24, span * 0.72), z: cz + span * 0.25 },
        yaw: 0,
        pitch: -1.22,
        rollDeg: 0,
        hideLocalBodyId: null,
      };
    }

    const target = players.find((p) => p.id === this.followedPlayerId) ?? players[0];
    if (!target) {
      return {
        position: { ...this.freePos },
        yaw: this.freeYaw,
        pitch: this.freePitch,
        rollDeg: 0,
        hideLocalBodyId: null,
      };
    }

    const eyeY = getEyeHeight(target.stance, 1.0);
    if (this.mode === '1p') {
      return {
        position: { x: target.pos.x, y: target.pos.y + eyeY, z: target.pos.z },
        yaw: target.yaw,
        pitch: target.pitch,
        rollDeg: target.cameraRollDeg,
        hideLocalBodyId: target.id,
      };
    }

    // 3P Orbit with wall collision pull-in
    const pivot = { x: target.pos.x, y: target.pos.y + 1.45, z: target.pos.z };
    const camDir = lookDirFromAngles(this.orbitYaw, -this.orbitPitch);
    const backDir = { x: -camDir.x, y: -camDir.y, z: -camDir.z };
    const wallHit = world.raycast(pivot, backDir, this.orbitDistance);
    const dist = wallHit.hit ? Math.max(0.8, wallHit.distance - 0.3) : this.orbitDistance;
    return {
      position: {
        x: pivot.x + backDir.x * dist,
        y: pivot.y + backDir.y * dist,
        z: pivot.z + backDir.z * dist,
      },
      yaw: this.orbitYaw,
      pitch: -this.orbitPitch,
      rollDeg: 0,
      hideLocalBodyId: null,
    };
  }
}
