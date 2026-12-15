import {
  clamp,
  lerp,
  lerpAngleRad,
  lerpVec3,
  MovementPipeline,
  type IWorldQuery,
  type MatchRuleset,
  type PlayerState,
  type UserCmd,
  type Vec3,
} from '@duel/core';
import type { SnapshotPlayerState, WorldSnapshotPacket } from './protocol';

export class ClientPredictor {
  private pendingCmds: UserCmd[] = [];
  private pipeline = new MovementPipeline();
  private visualErrorOffset: Vec3 = { x: 0, y: 0, z: 0 };

  recordInput(cmd: UserCmd): void {
    this.pendingCmds.push({ ...cmd });
    if (this.pendingCmds.length > 128) {
      this.pendingCmds.shift();
    }
  }

  getRedundantBatch(maxCount = 3): UserCmd[] {
    if (this.pendingCmds.length === 0) return [];
    return this.pendingCmds.slice(-maxCount);
  }

  predictLocalStep(
    localPlayer: PlayerState,
    cmd: UserCmd,
    dt: number,
    ruleset: MatchRuleset,
    world: IWorldQuery,
    weaponMaxSpeed: number,
    freezeMovement: boolean,
  ): void {
    this.pipeline.step({
      player: localPlayer,
      cmd,
      dt,
      config: ruleset.movement,
      world,
      weaponMaxSpeed,
      isScoped: (localPlayer.activeSlot === 0 && (localPlayer.primaryWeapon?.scopeLevel ?? 0) > 0),
      isADS: false,
      freezeMovement,
    });
  }

  reconcile(
    localPlayer: PlayerState,
    authSnap: SnapshotPlayerState,
    dt: number,
    ruleset: MatchRuleset,
    world: IWorldQuery,
    getWeaponMaxSpeed: (weaponId: string) => number,
    freezeMovement: boolean,
  ): void {
    const prePos = { ...localPlayer.pos };

    // Copy authoritative server state onto local player
    localPlayer.pos = { ...authSnap.pos };
    localPlayer.vel = { ...authSnap.vel };
    localPlayer.stance = authSnap.stance;
    localPlayer.onGround = authSnap.onGround;
    localPlayer.isSliding = authSnap.isSliding;
    localPlayer.isWallrunning = authSnap.isWallrunning;
    localPlayer.alive = authSnap.alive;
    localPlayer.hp = authSnap.hp;
    localPlayer.armor = authSnap.armor;
    localPlayer.hasHelmet = authSnap.hasHelmet;
    localPlayer.money = authSnap.money;
    localPlayer.grenades = { ...authSnap.grenades };
    localPlayer.flashBlindRemaining = authSnap.flashBlindRemaining;
    localPlayer.kills = authSnap.kills;
    localPlayer.deaths = authSnap.deaths;
    localPlayer.damageDealt = authSnap.damageDealt;
    localPlayer.pingMs = authSnap.pingMs;

    // Discard acknowledged commands
    this.pendingCmds = this.pendingCmds.filter((c) => c.seq > authSnap.lastProcessedInputSeq);

    // Replay unacknowledged commands deterministically
    if (localPlayer.alive) {
      const weaponMaxSpeed = getWeaponMaxSpeed(authSnap.weaponId);
      for (let i = 0; i < this.pendingCmds.length; i++) {
        const cmd = this.pendingCmds[i];
        this.pipeline.step({
          player: localPlayer,
          cmd,
          dt,
          config: ruleset.movement,
          world,
          weaponMaxSpeed,
          isScoped: authSnap.scopeLevel > 0,
          isADS: false,
          freezeMovement,
        });
      }
    }

    const errX = prePos.x - localPlayer.pos.x;
    const errY = prePos.y - localPlayer.pos.y;
    const errZ = prePos.z - localPlayer.pos.z;
    const errDist = Math.hypot(errX, errY, errZ);

    // Smooth small corrections (< 1.5m), snap immediately on teleports / round spawns
    if (errDist > 0.002 && errDist < 1.5) {
      this.visualErrorOffset.x += errX;
      this.visualErrorOffset.y += errY;
      this.visualErrorOffset.z += errZ;
    } else if (errDist >= 1.5) {
      this.visualErrorOffset = { x: 0, y: 0, z: 0 };
    }
  }

  decayVisualError(realDt: number): Vec3 {
    const decay = Math.exp(-realDt * 24);
    this.visualErrorOffset.x *= decay;
    this.visualErrorOffset.y *= decay;
    this.visualErrorOffset.z *= decay;
    if (Math.abs(this.visualErrorOffset.x) < 1e-4) this.visualErrorOffset.x = 0;
    if (Math.abs(this.visualErrorOffset.y) < 1e-4) this.visualErrorOffset.y = 0;
    if (Math.abs(this.visualErrorOffset.z) < 1e-4) this.visualErrorOffset.z = 0;
    return this.visualErrorOffset;
  }

  clear(): void {
    this.pendingCmds.length = 0;
    this.visualErrorOffset = { x: 0, y: 0, z: 0 };
  }
}

export class EntityInterpolator {
  private buffer: Array<{ recvTimeMs: number; packet: WorldSnapshotPacket }> = [];
  private interpDelayMs: number;

  constructor(interpDelayMs = 38) {
    this.interpDelayMs = interpDelayMs;
  }

  pushSnapshot(packet: WorldSnapshotPacket, nowMs = performance.now()): void {
    this.buffer.push({ recvTimeMs: nowMs, packet });
    if (this.buffer.length > 32) {
      this.buffer.shift();
    }
  }

  sampleInterpolated(
    nowMs = performance.now(),
  ): { latest: WorldSnapshotPacket | null; players: SnapshotPlayerState[] } {
    if (this.buffer.length === 0) return { latest: null, players: [] };
    if (this.buffer.length === 1) {
      return { latest: this.buffer[0].packet, players: this.buffer[0].packet.players };
    }

    const renderTime = nowMs - this.interpDelayMs;
    const latest = this.buffer[this.buffer.length - 1].packet;

    let i0 = 0;
    for (let i = this.buffer.length - 2; i >= 0; i--) {
      if (this.buffer[i].recvTimeMs <= renderTime) {
        i0 = i;
        break;
      }
    }
    const s0 = this.buffer[i0];
    const s1 = this.buffer[Math.min(this.buffer.length - 1, i0 + 1)];
    const span = Math.max(1, s1.recvTimeMs - s0.recvTimeMs);
    const alpha = clamp((renderTime - s0.recvTimeMs) / span, 0, 1);

    const players: SnapshotPlayerState[] = s1.packet.players.map((p1) => {
      const p0 = s0.packet.players.find((x) => x.id === p1.id);
      if (!p0) return p1;
      // Do not interpolate across death/teleport spawns (> 3m jump in 1 tick)
      if (
        Math.hypot(p1.pos.x - p0.pos.x, p1.pos.y - p0.pos.y, p1.pos.z - p0.pos.z) > 3.0 ||
        p0.alive !== p1.alive
      ) {
        return p1;
      }
      return {
        ...p1,
        pos: lerpVec3(p0.pos, p1.pos, alpha),
        yaw: lerpAngleRad(p0.yaw, p1.yaw, alpha),
        pitch: lerp(p0.pitch, p1.pitch, alpha),
        cameraRollDeg: lerp(p0.cameraRollDeg, p1.cameraRollDeg, alpha),
      };
    });

    return { latest, players };
  }

  clear(): void {
    this.buffer.length = 0;
  }
}
