export const HAMMER_TO_METERS = 0.0254;
export const METERS_TO_HAMMER = 1 / 0.0254;
export const DEG_TO_RAD = Math.PI / 180;
export const RAD_TO_DEG = 180 / Math.PI;
export const MAX_PITCH_RAD = 89 * DEG_TO_RAD;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface AABB {
  min: Vec3;
  max: Vec3;
}

export interface Capsule {
  a: Vec3;
  b: Vec3;
  radius: number;
}

export interface Ray {
  origin: Vec3;
  dir: Vec3;
}

export function vec3(x = 0, y = 0, z = 0): Vec3 {
  return { x, y, z };
}

export function cloneVec3(v: Vec3): Vec3 {
  return { x: v.x, y: v.y, z: v.z };
}

export function addVec3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function subVec3(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function scaleVec3(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

export function addScaledVec3(a: Vec3, b: Vec3, s: number): Vec3 {
  return { x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s };
}

export function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function dotXZ(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.z * b.z;
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function lengthSq(v: Vec3): number {
  return v.x * v.x + v.y * v.y + v.z * v.z;
}

export function lengthVec3(v: Vec3): number {
  return Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
}

export function lengthXZ(v: Vec3): number {
  return Math.hypot(v.x, v.z);
}

export function distanceVec3(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

export function normalize(v: Vec3): Vec3 {
  const len = lengthVec3(v);
  if (len <= 1e-8) return { x: 0, y: 0, z: 0 };
  const inv = 1 / len;
  return { x: v.x * inv, y: v.y * inv, z: v.z * inv };
}

export function normalizeXZ(v: Vec3): Vec3 {
  const len = lengthXZ(v);
  if (len <= 1e-8) return { x: 0, y: 0, z: 0 };
  const inv = 1 / len;
  return { x: v.x * inv, y: 0, z: v.z * inv };
}

export function clamp(val: number, min: number, max: number): number {
  return val < min ? min : val > max ? max : val;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
  };
}

export function moveTowards(current: number, target: number, maxDelta: number): number {
  const diff = target - current;
  if (Math.abs(diff) <= maxDelta) return target;
  return current + Math.sign(diff) * maxDelta;
}

export function moveTowardsXZ(vel: Vec3, targetX: number, targetZ: number, maxDelta: number): void {
  const dx = targetX - vel.x;
  const dz = targetZ - vel.z;
  const dist = Math.hypot(dx, dz);
  if (dist <= maxDelta || dist <= 1e-8) {
    vel.x = targetX;
    vel.z = targetZ;
  } else {
    const scale = maxDelta / dist;
    vel.x += dx * scale;
    vel.z += dz * scale;
  }
}

export function clampHorizontalSpeed(vel: Vec3, maxSpeed: number): void {
  const speed = lengthXZ(vel);
  if (speed > maxSpeed && speed > 1e-8) {
    const s = maxSpeed / speed;
    vel.x *= s;
    vel.z *= s;
  }
}

/**
 * Normalize angle to [-PI, PI]
 */
export function wrapAngleRad(rad: number): number {
  let a = (rad + Math.PI) % (2 * Math.PI);
  if (a < 0) a += 2 * Math.PI;
  return a - Math.PI;
}

/**
 * Shortest-path angular interpolation in radians
 */
export function lerpAngleRad(a: number, b: number, t: number): number {
  const diff = wrapAngleRad(b - a);
  return wrapAngleRad(a + diff * t);
}

/**
 * Canonical Right-Handed Y-Up basis from yaw:
 * At yaw = 0: forward = (0, 0, -1), right = (1, 0, 0).
 * Increasing yaw turns LEFT (counter-clockwise around +Y).
 */
export function horizontalBasisFromYaw(yaw: number): { forward: Vec3; right: Vec3 } {
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  return {
    forward: { x: -s, y: 0, z: -c },
    right: { x: c, y: 0, z: -s },
  };
}

/**
 * Canonical 3D look direction from yaw and pitch (order YXZ).
 * Positive pitch looks UP (+Y).
 */
export function lookDirFromAngles(yaw: number, pitch: number): Vec3 {
  const cp = Math.cos(pitch);
  return {
    x: -Math.sin(yaw) * cp,
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * cp,
  };
}

/**
 * Inverse of lookDirFromAngles
 */
export function anglesFromLookDir(dir: Vec3): { yaw: number; pitch: number } {
  const n = normalize(dir);
  const pitch = clamp(Math.asin(clamp(n.y, -1, 1)), -MAX_PITCH_RAD, MAX_PITCH_RAD);
  const yaw = Math.atan2(-n.x, -n.z);
  return { yaw, pitch };
}

export function computeHorizontalWishDir(yaw: number, forwardMove: number, sideMove: number): Vec3 {
  if (forwardMove === 0 && sideMove === 0) return { x: 0, y: 0, z: 0 };
  const { forward, right } = horizontalBasisFromYaw(yaw);
  const wx = forward.x * forwardMove + right.x * sideMove;
  const wz = forward.z * forwardMove + right.z * sideMove;
  const len = Math.hypot(wx, wz);
  if (len <= 1e-8) return { x: 0, y: 0, z: 0 };
  return { x: wx / len, y: 0, z: wz / len };
}

export function aabbFromCenterFoot(footPos: Vec3, halfWidth: number, height: number): AABB {
  return {
    min: { x: footPos.x - halfWidth, y: footPos.y, z: footPos.z - halfWidth },
    max: { x: footPos.x + halfWidth, y: footPos.y + height, z: footPos.z + halfWidth },
  };
}

export function aabbIntersects(a: AABB, b: AABB): boolean {
  return (
    a.min.x < b.max.x &&
    a.max.x > b.min.x &&
    a.min.y < b.max.y &&
    a.max.y > b.min.y &&
    a.min.z < b.max.z &&
    a.max.z > b.min.z
  );
}

export function pointInAABB(p: Vec3, box: AABB): boolean {
  return (
    p.x >= box.min.x &&
    p.x <= box.max.x &&
    p.y >= box.min.y &&
    p.y <= box.max.y &&
    p.z >= box.min.z &&
    p.z <= box.max.z
  );
}
