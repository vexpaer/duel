import {
  anglesFromLookDir,
  BUTTON,
  clamp,
  createEmptyUserCmd,
  getEyeHeight,
  horizontalBasisFromYaw,
  lengthXZ,
  lerpAngleRad,
  lookDirFromAngles,
  normalize,
  subVec3,
  Xoshiro128,
  type IWorldQuery,
  type PlayerState,
  type UserCmd,
} from '@duel/core';
import type { BotDifficulty } from './protocol';

interface BotMemory {
  cmdSeq: number;
  strafeSign: number;
  strafeTimer: number;
  burstTicksLeft: number;
  burstPauseTicks: number;
  reactionDelayTicks: number;
}

export class PracticeBotAI {
  private memories = new Map<number, BotMemory>();

  generateCmd(
    bot: PlayerState,
    allPlayers: PlayerState[],
    world: IWorldQuery,
    tick: number,
    dt: number,
    difficulty: BotDifficulty,
    freezeMovement: boolean,
    matchSeed: number,
  ): UserCmd {
    let mem = this.memories.get(bot.id);
    if (!mem) {
      mem = {
        cmdSeq: 0,
        strafeSign: 1,
        strafeTimer: 0.6,
        burstTicksLeft: 0,
        burstPauseTicks: 0,
        reactionDelayTicks: 0,
      };
      this.memories.set(bot.id, mem);
    }
    mem.cmdSeq++;

    const cmd = createEmptyUserCmd(mem.cmdSeq, tick);
    cmd.subtick = 0.5;
    cmd.yaw = bot.yaw;
    cmd.pitch = bot.pitch;

    if (!bot.alive || freezeMovement) {
      return cmd;
    }

    if (difficulty === 'static') {
      return cmd;
    }

    const rng = Xoshiro128.fromParts(matchSeed, tick, bot.id, 777);

    if (difficulty === 'strafe') {
      mem.strafeTimer -= dt;
      if (mem.strafeTimer <= 0) {
        mem.strafeSign *= -1;
        mem.strafeTimer = 0.55 + rng.nextFloat() * 0.35;
      }
      cmd.sideMove = mem.strafeSign;
      return cmd;
    }

    // Duel AI (easy / normal / hard)
    const target = this.findNearestEnemy(bot, allPlayers);
    if (!target) return cmd;

    const botEye = {
      x: bot.pos.x,
      y: bot.pos.y + getEyeHeight(bot.stance, bot.bodyScale),
      z: bot.pos.z,
    };
    const targetAim = {
      x: target.pos.x,
      y: target.pos.y + (difficulty === 'duel_hard' ? 1.56 : 1.32),
      z: target.pos.z,
    };

    const toTarget = subVec3(targetAim, botEye);
    const dist = Math.hypot(toTarget.x, toTarget.y, toTarget.z);
    const dirToTarget = normalize(toTarget);
    const desiredAngles = anglesFromLookDir(dirToTarget);

    // Check Line of Sight
    const los = world.raycast(botEye, dirToTarget, dist);
    const hasLOS = !los.hit || los.distance >= dist - 0.5;

    // Aim interpolation speed & spread by difficulty
    const turnAlpha =
      difficulty === 'duel_hard' ? clamp(dt * 14, 0, 1) : difficulty === 'duel_normal' ? clamp(dt * 9, 0, 1) : clamp(dt * 5.5, 0, 1);

    const aimJitterDeg =
      difficulty === 'duel_hard' ? 0.8 : difficulty === 'duel_normal' ? 2.2 : 4.8;
    const jitterYaw = ((rng.nextFloat() - 0.5) * 2 * aimJitterDeg * Math.PI) / 180;
    const jitterPitch = ((rng.nextFloat() - 0.5) * 2 * aimJitterDeg * Math.PI) / 180;

    cmd.yaw = lerpAngleRad(bot.yaw, desiredAngles.yaw + jitterYaw * 0.25, turnAlpha);
    cmd.pitch =
      bot.pitch + (desiredAngles.pitch + jitterPitch * 0.25 - bot.pitch) * turnAlpha;

    // Reload if empty
    const activeW =
      bot.activeSlot === 0
        ? bot.primaryWeapon
        : bot.activeSlot === 1
          ? bot.secondaryWeapon
          : null;
    if (activeW && activeW.magAmmo === 0 && activeW.reloadRemaining === 0) {
      cmd.buttons |= BUTTON.RELOAD;
    }

    if (!hasLOS) {
      mem.reactionDelayTicks = difficulty === 'duel_hard' ? 8 : difficulty === 'duel_normal' ? 14 : 22;
      mem.burstTicksLeft = 0;
      // Navigate toward enemy with basic obstacle avoidance
      const { forward, right } = horizontalBasisFromYaw(cmd.yaw);
      const fwdRay = world.raycast(
        { x: bot.pos.x, y: bot.pos.y + 0.9, z: bot.pos.z },
        forward,
        1.4,
      );
      if (!fwdRay.hit) {
        cmd.forwardMove = 1;
      } else {
        // Pick left or right clearance
        const rightRay = world.raycast(
          { x: bot.pos.x, y: bot.pos.y + 0.9, z: bot.pos.z },
          right,
          2.5,
        );
        cmd.sideMove = rightRay.hit && rightRay.distance < 1.8 ? -1 : 1;
      }
      mem.strafeTimer -= dt;
      if (mem.strafeTimer <= 0) {
        mem.strafeSign *= -1;
        mem.strafeTimer = 0.65;
      }
      if (!fwdRay.hit && dist < 14) cmd.sideMove = mem.strafeSign;
      return cmd;
    }

    // Has LOS! Execute CS2 counter-strafe rhythm: strafe -> counter-stop -> burst fire -> strafe
    if (mem.reactionDelayTicks > 0) {
      mem.reactionDelayTicks--;
      cmd.sideMove = mem.strafeSign;
      return cmd;
    }

    if (mem.burstPauseTicks > 0) {
      mem.burstPauseTicks--;
      mem.strafeTimer -= dt;
      if (mem.strafeTimer <= 0) {
        mem.strafeSign *= -1;
        mem.strafeTimer = 0.45 + rng.nextFloat() * 0.3;
      }
      cmd.sideMove = mem.strafeSign;
      return cmd;
    }

    // Slow down below 34% speed before shooting (authentic CS2 counter-strafe!)
    const speed = lengthXZ(bot.vel);
    if (speed > 1.75) {
      // Hold no movement (or slight counter) to brake cleanly
      cmd.forwardMove = 0;
      cmd.sideMove = 0;
      return cmd;
    }

    // Check angular error before firing
    const curLook = lookDirFromAngles(cmd.yaw, cmd.pitch);
    const dotAim =
      curLook.x * dirToTarget.x + curLook.y * dirToTarget.y + curLook.z * dirToTarget.z;
    const errAngleRad = Math.acos(clamp(dotAim, -1, 1));
    const maxShootErrRad =
      difficulty === 'duel_hard' ? 0.08 : difficulty === 'duel_normal' ? 0.14 : 0.22;

    if (errAngleRad <= maxShootErrRad) {
      if (mem.burstTicksLeft <= 0) {
        mem.burstTicksLeft = difficulty === 'duel_hard' ? 14 : difficulty === 'duel_normal' ? 10 : 6;
      }
      cmd.buttons |= BUTTON.FIRE;
      mem.burstTicksLeft--;
      if (mem.burstTicksLeft <= 0) {
        mem.burstPauseTicks =
          difficulty === 'duel_hard' ? 16 : difficulty === 'duel_normal' ? 24 : 36;
      }
    }

    return cmd;
  }

  private findNearestEnemy(bot: PlayerState, players: PlayerState[]): PlayerState | null {
    let best: PlayerState | null = null;
    let bestDist = Infinity;
    for (const p of players) {
      if (p.id === bot.id || !p.alive) continue;
      if (bot.team !== 'FFA' && p.team === bot.team) continue;
      const d = Math.hypot(p.pos.x - bot.pos.x, p.pos.y - bot.pos.y, p.pos.z - bot.pos.z);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return best;
  }

  reset(): void {
    this.memories.clear();
  }
}
