import { dot, horizontalBasisFromYaw, lengthSq, subVec3, type Vec3 } from './math';

export type HitboxZone = 'head' | 'chest' | 'stomach' | 'arms' | 'legs';

export type StanceKind = 'standing' | 'crouching' | 'air_crouching';

export interface HitboxCapsule {
  name: string;
  zone: HitboxZone;
  a: Vec3;
  b: Vec3;
  radius: number;
}

export interface HitboxRayHit {
  hit: boolean;
  distance: number;
  point: Vec3;
  normal: Vec3;
  zone: HitboxZone;
  capsuleName: string;
}

export const CS2_PLAYER_DIMENSIONS = {
  halfWidth: 0.4064, // 16u
  width: 0.8128, // 32u
  standHeight: 1.8288, // 72u
  standEyeHeight: 1.6256, // 64u
  crouchHeight: 1.3716, // 54u
  crouchEyeHeight: 1.1684, // 46u
  airCrouchLift: 0.4572, // 18u
} as const;

export function getEyeHeight(stance: StanceKind, bodyScale = 1.0): number {
  const base =
    stance === 'standing'
      ? CS2_PLAYER_DIMENSIONS.standEyeHeight
      : stance === 'crouching'
        ? CS2_PLAYER_DIMENSIONS.crouchEyeHeight
        : CS2_PLAYER_DIMENSIONS.crouchEyeHeight + CS2_PLAYER_DIMENSIONS.airCrouchLift;
  return base * bodyScale;
}

/**
 * Canonical 12-capsule skeleton independent of visual meshes.
 * Every visual pack aligns to these exact anatomical proportions.
 */
export function computePlayerHitboxes(
  footPos: Vec3,
  yaw: number,
  pitch: number,
  stance: StanceKind,
  bodyScale = 1.0,
  hitboxScale = 1.0,
  headHitboxScale = 1.0,
): HitboxCapsule[] {
  const { forward, right } = horizontalBasisFromYaw(yaw);
  const liftY = stance === 'air_crouching' ? CS2_PLAYER_DIMENSIONS.airCrouchLift * bodyScale : 0;
  const crouchCompress = stance === 'standing' ? 1.0 : 0.72;
  const s = bodyScale;
  const hs = hitboxScale;

  const worldPt = (rx: number, upY: number, fwdZ: number): Vec3 => ({
    x: footPos.x + (right.x * rx + forward.x * fwdZ) * s,
    y: footPos.y + liftY + upY * crouchCompress * s,
    z: footPos.z + (right.z * rx + forward.z * fwdZ) * s,
  });

  // Subtle forward head tilt with pitch for realistic peek hitboxes
  const headFwd = Math.sin(pitch) * -0.05;
  const headCenterY = 1.63;

  return [
    // 1. Head
    {
      name: 'head',
      zone: 'head',
      a: worldPt(0, headCenterY - 0.04, headFwd),
      b: worldPt(0, headCenterY + 0.09, headFwd),
      radius: 0.112 * s * hs * headHitboxScale,
    },
    // 2. Upper Chest
    {
      name: 'upper_chest',
      zone: 'chest',
      a: worldPt(0, 1.34, 0),
      b: worldPt(0, 1.48, 0),
      radius: 0.175 * s * hs,
    },
    // 3. Lower Chest
    {
      name: 'lower_chest',
      zone: 'chest',
      a: worldPt(0, 1.18, 0),
      b: worldPt(0, 1.33, 0),
      radius: 0.17 * s * hs,
    },
    // 4. Stomach / Pelvis
    {
      name: 'stomach',
      zone: 'stomach',
      a: worldPt(0, 0.94, 0),
      b: worldPt(0, 1.15, 0),
      radius: 0.175 * s * hs,
    },
    // 5-6. Left Arm
    {
      name: 'left_upper_arm',
      zone: 'arms',
      a: worldPt(-0.23, 1.42, 0.02),
      b: worldPt(-0.27, 1.18, 0.08),
      radius: 0.075 * s * hs,
    },
    {
      name: 'left_forearm',
      zone: 'arms',
      a: worldPt(-0.27, 1.18, 0.08),
      b: worldPt(-0.14, 1.24, 0.25),
      radius: 0.065 * s * hs,
    },
    // 7-8. Right Arm
    {
      name: 'right_upper_arm',
      zone: 'arms',
      a: worldPt(0.23, 1.42, 0.02),
      b: worldPt(0.25, 1.19, 0.08),
      radius: 0.075 * s * hs,
    },
    {
      name: 'right_forearm',
      zone: 'arms',
      a: worldPt(0.25, 1.19, 0.08),
      b: worldPt(0.08, 1.25, 0.26),
      radius: 0.065 * s * hs,
    },
    // 9-10. Left Leg
    {
      name: 'left_thigh',
      zone: 'legs',
      a: worldPt(-0.11, 0.88, 0),
      b: worldPt(-0.12, 0.48, 0.03),
      radius: 0.105 * s * hs,
    },
    {
      name: 'left_calf',
      zone: 'legs',
      a: worldPt(-0.12, 0.48, 0.03),
      b: worldPt(-0.12, 0.08, -0.02),
      radius: 0.085 * s * hs,
    },
    // 11-12. Right Leg
    {
      name: 'right_thigh',
      zone: 'legs',
      a: worldPt(0.11, 0.88, 0),
      b: worldPt(0.12, 0.48, -0.02),
      radius: 0.105 * s * hs,
    },
    {
      name: 'right_calf',
      zone: 'legs',
      a: worldPt(0.12, 0.48, -0.02),
      b: worldPt(0.12, 0.08, 0.02),
      radius: 0.085 * s * hs,
    },
  ];
}

/**
 * Exact analytical ray vs capsule intersection (Inigo Quilez capsule intersector).
 */
export function raycastCapsule(
  ro: Vec3,
  rd: Vec3,
  pa: Vec3,
  pb: Vec3,
  r: number,
  maxDist: number,
): { distance: number; normal: Vec3 } | null {
  const ba = subVec3(pb, pa);
  const oa = subVec3(ro, pa);
  const baba = dot(ba, ba);
  const bard = dot(ba, rd);
  const baoa = dot(ba, oa);
  const rdoa = dot(rd, oa);
  const oaoa = dot(oa, oa);

  const a = baba - bard * bard;
  const b = baba * rdoa - baoa * bard;
  const c = baba * oaoa - baoa * baoa - r * r * baba;

  let h = b * b - a * c;
  if (h >= 0.0 && Math.abs(a) > 1e-10) {
    const t = (-b - Math.sqrt(h)) / a;
    const y = baoa + t * bard;
    if (y > 0.0 && y < baba) {
      if (t >= 0 && t <= maxDist) {
        const p = { x: ro.x + rd.x * t, y: ro.y + rd.y * t, z: ro.z + rd.z * t };
        const proj = y / baba;
        const axisPt = { x: pa.x + ba.x * proj, y: pa.y + ba.y * proj, z: pa.z + ba.z * proj };
        const n = subVec3(p, axisPt);
        const len = Math.sqrt(lengthSq(n)) || 1;
        return { distance: t, normal: { x: n.x / len, y: n.y / len, z: n.z / len } };
      }
      return null;
    }
  }

  // Test endpoint spheres
  let bestT = Infinity;
  let bestNormal: Vec3 = { x: 0, y: 1, z: 0 };

  const ocA = subVec3(ro, pa);
  const bA = dot(ocA, rd);
  const cA = dot(ocA, ocA) - r * r;
  const discA = bA * bA - cA;
  if (discA >= 0) {
    const tA = -bA - Math.sqrt(discA);
    if (tA >= 0 && tA <= maxDist && tA < bestT) {
      bestT = tA;
      const hitPt = { x: ro.x + rd.x * tA, y: ro.y + rd.y * tA, z: ro.z + rd.z * tA };
      const n = subVec3(hitPt, pa);
      const len = Math.sqrt(lengthSq(n)) || 1;
      bestNormal = { x: n.x / len, y: n.y / len, z: n.z / len };
    }
  }

  const ocB = subVec3(ro, pb);
  const bB = dot(ocB, rd);
  const cB = dot(ocB, ocB) - r * r;
  const discB = bB * bB - cB;
  if (discB >= 0) {
    const tB = -bB - Math.sqrt(discB);
    if (tB >= 0 && tB <= maxDist && tB < bestT) {
      bestT = tB;
      const hitPt = { x: ro.x + rd.x * tB, y: ro.y + rd.y * tB, z: ro.z + rd.z * tB };
      const n = subVec3(hitPt, pb);
      const len = Math.sqrt(lengthSq(n)) || 1;
      bestNormal = { x: n.x / len, y: n.y / len, z: n.z / len };
    }
  }

  if (bestT <= maxDist) {
    return { distance: bestT, normal: bestNormal };
  }
  return null;
}

export function raycastPlayerHitboxes(
  origin: Vec3,
  dir: Vec3,
  maxDist: number,
  capsules: HitboxCapsule[],
): HitboxRayHit {
  let bestDist = maxDist;
  let bestHit: HitboxRayHit = {
    hit: false,
    distance: maxDist,
    point: { x: origin.x + dir.x * maxDist, y: origin.y + dir.y * maxDist, z: origin.z + dir.z * maxDist },
    normal: { x: 0, y: 1, z: 0 },
    zone: 'chest',
    capsuleName: '',
  };

  for (let i = 0; i < capsules.length; i++) {
    const cap = capsules[i];
    const res = raycastCapsule(origin, dir, cap.a, cap.b, cap.radius, bestDist);
    if (res && res.distance < bestDist) {
      bestDist = res.distance;
      bestHit = {
        hit: true,
        distance: res.distance,
        point: {
          x: origin.x + dir.x * res.distance,
          y: origin.y + dir.y * res.distance,
          z: origin.z + dir.z * res.distance,
        },
        normal: res.normal,
        zone: cap.zone,
        capsuleName: cap.name,
      };
    }
  }

  return bestHit;
}
