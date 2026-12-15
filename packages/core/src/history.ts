import { lerp, lerpAngleRad, lerpVec3, type Vec3 } from './math';
import type { StanceKind } from './hitbox';

export interface PlayerPoseSnapshot {
  playerId: number;
  alive: boolean;
  pos: Vec3;
  yaw: number;
  pitch: number;
  stance: StanceKind;
  hp: number;
  armor: number;
}

export interface TickPoseFrame {
  tick: number;
  players: Map<number, PlayerPoseSnapshot>;
}

/**
 * Fixed-capacity ring buffer storing recent tick snapshots (up to 128 ticks = 1-2s).
 * Shared by Server Lag Compensation, Client Reconciliation, and Recall-style abilities.
 */
export class StateHistoryRingBuffer {
  private readonly capacity: number;
  private frames: TickPoseFrame[] = [];

  constructor(capacity = 128) {
    this.capacity = capacity;
  }

  clear(): void {
    this.frames.length = 0;
  }

  pushFrame(tick: number, players: PlayerPoseSnapshot[]): void {
    const map = new Map<number, PlayerPoseSnapshot>();
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      map.set(p.playerId, {
        ...p,
        pos: { x: p.pos.x, y: p.pos.y, z: p.pos.z },
      });
    }
    if (this.frames.length > 0 && this.frames[this.frames.length - 1].tick === tick) {
      this.frames[this.frames.length - 1] = { tick, players: map };
      return;
    }
    this.frames.push({ tick, players: map });
    if (this.frames.length > this.capacity) {
      this.frames.shift();
    }
  }

  getLatestTick(): number {
    if (this.frames.length === 0) return 0;
    return this.frames[this.frames.length - 1].tick;
  }

  getPoseAtTick(targetTickFraction: number, playerId: number): PlayerPoseSnapshot | null {
    if (this.frames.length === 0) return null;
    if (this.frames.length === 1 || targetTickFraction <= this.frames[0].tick) {
      return this.frames[0].players.get(playerId) ?? null;
    }
    const last = this.frames[this.frames.length - 1];
    if (targetTickFraction >= last.tick) {
      return last.players.get(playerId) ?? null;
    }

    const loTick = Math.floor(targetTickFraction);
    const t = targetTickFraction - loTick;

    let f0: TickPoseFrame | null = null;
    let f1: TickPoseFrame | null = null;
    for (let i = this.frames.length - 1; i >= 0; i--) {
      const f = this.frames[i];
      if (f.tick <= loTick) {
        f0 = f;
        f1 = i + 1 < this.frames.length ? this.frames[i + 1] : f;
        break;
      }
    }
    if (!f0 || !f1) return last.players.get(playerId) ?? null;

    const p0 = f0.players.get(playerId);
    const p1 = f1.players.get(playerId);
    if (!p0) return p1 ?? null;
    if (!p1 || f0.tick === f1.tick) return p0;

    return {
      playerId,
      alive: p0.alive && p1.alive,
      pos: lerpVec3(p0.pos, p1.pos, t),
      yaw: lerpAngleRad(p0.yaw, p1.yaw, t),
      pitch: lerp(p0.pitch, p1.pitch, t),
      stance: t < 0.5 ? p0.stance : p1.stance,
      hp: lerp(p0.hp, p1.hp, t),
      armor: lerp(p0.armor, p1.armor, t),
    };
  }
}
