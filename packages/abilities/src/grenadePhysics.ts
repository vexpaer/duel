import {
  addScaledVec3,
  COLLISION_MASK,
  dot,
  getEyeHeight,
  lengthVec3,
  lookDirFromAngles,
  type GrenadeKind,
  type GrenadeProjectileState,
  type IWorldQuery,
  type MatchRuleset,
  type PlayerState,
  type SimEvent,
  type Vec3,
} from '@duel/core';

export type ThrowStrength = 'full' | 'medium' | 'underhand';

export const GRENADE_RADIUS = 0.12;

export function getThrowSpeedMeters(strength: ThrowStrength, powerScale = 1.0): number {
  const base = strength === 'full' ? 19.0 : strength === 'medium' ? 13.3 : 8.6;
  return base * powerScale;
}

export function spawnGrenadeProjectile(
  id: number,
  kind: GrenadeKind,
  player: PlayerState,
  strength: ThrowStrength,
  ruleset: MatchRuleset,
): GrenadeProjectileState {
  const dir = lookDirFromAngles(player.yaw, player.pitch);
  const eyePos: Vec3 = {
    x: player.pos.x + dir.x * 0.35,
    y: player.pos.y + getEyeHeight(player.stance, player.bodyScale) - 0.08 + dir.y * 0.35,
    z: player.pos.z + dir.z * 0.35,
  };
  // Slight upward toss arc matching Source 2 grenade launch pitch
  const launchDir = { x: dir.x, y: dir.y + 0.12, z: dir.z };
  const len = lengthVec3(launchDir) || 1;
  const nd = { x: launchDir.x / len, y: launchDir.y / len, z: launchDir.z / len };

  const throwSpd = getThrowSpeedMeters(strength, ruleset.arsenal.throwables.throwPowerScale);
  // CS2 exact 1.25x player velocity inheritance!
  const vel: Vec3 = {
    x: nd.x * throwSpd + player.vel.x * 1.25,
    y: nd.y * throwSpd + player.vel.y * 1.25,
    z: nd.z * throwSpd + player.vel.z * 1.25,
  };

  const fuseRemaining =
    kind === 'flashbang' || kind === 'hegrenade'
      ? 1.6
      : kind === 'molotov'
        ? 2.0
        : 5.0; // smoke max flight fuse; normally deploys 1s after settling

  return {
    id,
    kind,
    ownerId: player.id,
    team: player.team,
    pos: eyePos,
    vel,
    fuseRemaining,
    settledTimer: 0,
    bounces: 0,
  };
}

export interface GrenadeStepResult {
  detonate: boolean;
  bounced: boolean;
  hitFloorNormalY: number;
}

export function stepGrenadePhysics(
  g: GrenadeProjectileState,
  dt: number,
  tick: number,
  world: IWorldQuery,
  ruleset: MatchRuleset,
  events: SimEvent[],
): GrenadeStepResult {
  // CS2 grenade gravity = 0.4 * sv_gravity
  const grenGravity = ruleset.movement.air.gravity * 0.4;
  g.vel.y -= grenGravity * dt;

  let bounced = false;
  let hitFloorNormalY = 0;
  let timeLeft = dt;
  const restitution = 0.45 * ruleset.arsenal.throwables.bouncinessScale;

  for (let iter = 0; iter < 3; iter++) {
    if (timeLeft <= 1e-6) break;
    const delta = { x: g.vel.x * timeLeft, y: g.vel.y * timeLeft, z: g.vel.z * timeLeft };
    const dist = lengthVec3(delta);
    if (dist <= 1e-6) break;

    const dir = { x: delta.x / dist, y: delta.y / dist, z: delta.z / dist };
    const hit = world.sphereCast(g.pos, dir, GRENADE_RADIUS, dist, COLLISION_MASK.ALL_WORLD);

    if (!hit.hit) {
      g.pos.x += delta.x;
      g.pos.y += delta.y;
      g.pos.z += delta.z;
      break;
    }

    const moveDist = Math.max(0, hit.distance - 0.002);
    g.pos = addScaledVec3(g.pos, dir, moveDist);
    const frac = dist > 0 ? hit.distance / dist : 1;
    timeLeft -= timeLeft * frac;

    bounced = true;
    g.bounces++;
    hitFloorNormalY = Math.max(hitFloorNormalY, hit.normal.y);

    // Molotov explodes on flat/near-flat floor contact
    if (g.kind === 'molotov' && hit.normal.y > 0.7) {
      return { detonate: true, bounced: true, hitFloorNormalY };
    }

    // Reflect velocity with restitution + tangential friction
    const vn = dot(g.vel, hit.normal);
    if (vn < 0) {
      const normalComp = { x: hit.normal.x * vn, y: hit.normal.y * vn, z: hit.normal.z * vn };
      const tangComp = {
        x: g.vel.x - normalComp.x,
        y: g.vel.y - normalComp.y,
        z: g.vel.z - normalComp.z,
      };
      const tangFriction = hit.normal.y > 0.7 ? 0.72 : 0.88;
      g.vel.x = tangComp.x * tangFriction - normalComp.x * restitution;
      g.vel.y = tangComp.y * tangFriction - normalComp.y * restitution;
      g.vel.z = tangComp.z * tangFriction - normalComp.z * restitution;

      if (lengthVec3(g.vel) > 1.8) {
        events.push({
          type: 'grenade_bounce',
          tick,
          kind: g.kind,
          pos: { ...g.pos },
        });
      }
      if (hit.normal.y > 0.7 && Math.abs(g.vel.y) < 0.6) {
        g.vel.y = 0;
      }
    }
  }

  g.fuseRemaining = Math.max(0, g.fuseRemaining - dt);

  if (g.kind === 'smoke') {
    const speed = lengthVec3(g.vel);
    if (speed < 1.35) {
      g.settledTimer += dt;
      if (g.settledTimer >= 0.75) {
        return { detonate: true, bounced, hitFloorNormalY };
      }
    } else {
      g.settledTimer = 0;
    }
    if (g.fuseRemaining <= 0) {
      return { detonate: true, bounced, hitFloorNormalY };
    }
    return { detonate: false, bounced, hitFloorNormalY };
  }

  return {
    detonate: g.fuseRemaining <= 0,
    bounced,
    hitFloorNormalY,
  };
}
