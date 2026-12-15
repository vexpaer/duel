import {
  aabbIntersects,
  clamp,
  COLLISION_MASK,
  lengthVec3,
  METERS_TO_HAMMER,
  normalize,
  type AABB,
  type Capsule,
  type InteractiveElement,
  type IWorldQuery,
  type LayerTag,
  type MapConfig,
  type MapDocument,
  type MaterialType,
  type OverlapElementHit,
  type PenetrationResult,
  type PenetrationSegment,
  type RaycastHit,
  type SemanticZone,
  type SemanticZoneKind,
  type SweepHit,
  type Vec3,
  type WorldDestructionSnapshot,
  type WorldMutation,
} from '@duel/core';
import { getMaterialProps } from './materials';

const CHUNK_SIZE = 8; // 8m spatial partition chunks
const SWEEP_SKIN = 0.00025;

interface WorldCollider {
  id: string;
  elementId?: number;
  min: Vec3;
  max: Vec3;
  material: MaterialType;
  destructible: boolean;
  hp: number;
  maxHp: number;
  destroyed: boolean;
  dematerialized: boolean;
  destroyedCells: Set<number>;
  colorHint?: string;
  wallrunAllowed?: boolean;
  isDynamicBlock?: boolean;
  dynamicBlockId?: number;
}

export class ChunkedWorld implements IWorldQuery {
  private mapDoc: MapDocument;
  private mapConfig?: MapConfig;
  private bounds: AABB;
  private colliders: WorldCollider[] = [];
  private elementMap = new Map<number, WorldCollider>();
  private dynamicBlockMap = new Map<number, WorldCollider>();
  private chunks = new Map<string, WorldCollider[]>();
  private semanticZones: SemanticZone[] = [];
  private interactives: InteractiveElement[] = [];
  private mutationSeq = 0;
  private mutationLog: WorldMutation[] = [];

  constructor(mapDoc: MapDocument, mapConfig?: MapConfig) {
    this.mapDoc = mapDoc;
    this.mapConfig = mapConfig;
    const scale = mapConfig?.layout.mapScale ?? 1.0;
    const mirror = mapConfig?.selection.mirrorFlip === 'on';

    const txVec = (v: Vec3): Vec3 => ({
      x: mirror ? -v.x * scale : v.x * scale,
      y: v.y * scale,
      z: v.z * scale,
    });

    const txBox = (a: Vec3, b: Vec3): { min: Vec3; max: Vec3 } => {
      const p1 = txVec(a);
      const p2 = txVec(b);
      return {
        min: { x: Math.min(p1.x, p2.x), y: Math.min(p1.y, p2.y), z: Math.min(p1.z, p2.z) },
        max: { x: Math.max(p1.x, p2.x), y: Math.max(p1.y, p2.y), z: Math.max(p1.z, p2.z) },
      };
    };

    this.bounds = txBox(mapDoc.bounds.min, mapDoc.bounds.max);

    const isLayerVisible = (tag?: LayerTag): boolean => {
      if (!tag || tag === 'standard') return true;
      const cover = mapConfig?.layout.coverLayer ?? 'standard';
      const parkour = mapConfig?.layout.parkourLayerEnabled ?? false;
      if (tag === 'parkour_ext') return parkour;
      if (tag === 'cover_minimal') return cover !== 'minimal' ? true : true;
      if (tag === 'cover_dense') return cover === 'dense';
      return true;
    };

    // Base static blocks
    for (const blk of mapDoc.baseGeometry) {
      if (mapConfig?.layout.coverLayer === 'minimal' && blk.layerTag === 'cover_dense') continue;
      if (!isLayerVisible(blk.layerTag)) continue;
      const box = txBox(blk.min, blk.max);
      this.colliders.push({
        id: blk.id,
        min: box.min,
        max: box.max,
        material: blk.material,
        destructible: false,
        hp: 999999,
        maxHp: 999999,
        destroyed: false,
        dematerialized: false,
        destroyedCells: new Set(),
        colorHint: blk.colorHint,
        wallrunAllowed: blk.wallrunAllowed,
      });
    }

    // Structural / destructible elements
    const hpScale = mapConfig?.destruction.structureHpScale ?? 1.0;
    const destructionLevel = mapConfig?.destruction.level ?? 'props_only';

    for (const el of mapDoc.structuralElements) {
      if (mapConfig?.layout.coverLayer === 'minimal' && el.layerTag === 'cover_dense') continue;
      if (!isLayerVisible(el.layerTag)) continue;
      const box = txBox(el.min, el.max);
      const allowDestruct =
        el.destructible &&
        destructionLevel !== 'off' &&
        (destructionLevel !== 'props_only' ||
          el.material === 'glass' ||
          el.material === 'wood');

      const scaledHp = Math.max(1, Math.round(el.maxHp * hpScale));
      const collider: WorldCollider = {
        id: el.name ?? `el_${el.id}`,
        elementId: el.id,
        min: box.min,
        max: box.max,
        material: el.material,
        destructible: allowDestruct,
        hp: scaledHp,
        maxHp: scaledHp,
        destroyed: false,
        dematerialized: false,
        destroyedCells: new Set(),
        colorHint: el.colorHint,
        wallrunAllowed: el.wallrunAllowed,
      };
      this.colliders.push(collider);
      this.elementMap.set(el.id, collider);
    }

    // Semantic zones
    for (const z of mapDoc.semanticZones) {
      const box = txBox(z.min, z.max);
      this.semanticZones.push({
        ...z,
        min: box.min,
        max: box.max,
        yaw: mirror && z.yaw !== undefined ? -z.yaw : z.yaw,
        ladderNormal: z.ladderNormal
          ? { x: mirror ? -z.ladderNormal.x : z.ladderNormal.x, y: z.ladderNormal.y, z: z.ladderNormal.z }
          : undefined,
      });
    }

    // Interactives
    for (const inter of mapDoc.interactives) {
      this.interactives.push({
        ...inter,
        position: txVec(inter.position),
        endPosition: inter.endPosition ? txVec(inter.endPosition) : undefined,
      });
    }

    this.rebuildAllChunks();
  }

  private rebuildAllChunks(): void {
    this.chunks.clear();
    for (const col of this.colliders) {
      if (col.destroyed || col.dematerialized) continue;
      this.insertColliderIntoChunks(col);
    }
  }

  private insertColliderIntoChunks(col: WorldCollider): void {
    const cx0 = Math.floor(col.min.x / CHUNK_SIZE);
    const cy0 = Math.floor(col.min.y / CHUNK_SIZE);
    const cz0 = Math.floor(col.min.z / CHUNK_SIZE);
    const cx1 = Math.floor(col.max.x / CHUNK_SIZE);
    const cy1 = Math.floor(col.max.y / CHUNK_SIZE);
    const cz1 = Math.floor(col.max.z / CHUNK_SIZE);

    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        for (let cz = cz0; cz <= cz1; cz++) {
          const key = `${cx},${cy},${cz}`;
          let arr = this.chunks.get(key);
          if (!arr) {
            arr = [];
            this.chunks.set(key, arr);
          }
          arr.push(col);
        }
      }
    }
  }

  private gatherCandidates(queryBox: AABB): WorldCollider[] {
    const cx0 = Math.floor(queryBox.min.x / CHUNK_SIZE);
    const cy0 = Math.floor(queryBox.min.y / CHUNK_SIZE);
    const cz0 = Math.floor(queryBox.min.z / CHUNK_SIZE);
    const cx1 = Math.floor(queryBox.max.x / CHUNK_SIZE);
    const cy1 = Math.floor(queryBox.max.y / CHUNK_SIZE);
    const cz1 = Math.floor(queryBox.max.z / CHUNK_SIZE);

    const seen = new Set<WorldCollider>();
    const out: WorldCollider[] = [];
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        for (let cz = cz0; cz <= cz1; cz++) {
          const arr = this.chunks.get(`${cx},${cy},${cz}`);
          if (!arr) continue;
          for (let i = 0; i < arr.length; i++) {
            const c = arr[i];
            if (!c.destroyed && !c.dematerialized && !seen.has(c)) {
              seen.add(c);
              out.push(c);
            }
          }
        }
      }
    }
    return out;
  }

  getMapId(): string {
    return this.mapDoc.id;
  }

  getBounds(): AABB {
    return this.bounds;
  }

  sweepAABB(box: AABB, delta: Vec3, _mask = COLLISION_MASK.ALL_WORLD): SweepHit {
    const half = {
      x: (box.max.x - box.min.x) * 0.5,
      y: (box.max.y - box.min.y) * 0.5,
      z: (box.max.z - box.min.z) * 0.5,
    };
    const center = {
      x: (box.min.x + box.max.x) * 0.5,
      y: (box.min.y + box.max.y) * 0.5,
      z: (box.min.z + box.max.z) * 0.5,
    };

    const sweepBounds: AABB = {
      min: {
        x: Math.min(box.min.x, box.min.x + delta.x) - 0.05,
        y: Math.min(box.min.y, box.min.y + delta.y) - 0.05,
        z: Math.min(box.min.z, box.min.z + delta.z) - 0.05,
      },
      max: {
        x: Math.max(box.max.x, box.max.x + delta.x) + 0.05,
        y: Math.max(box.max.y, box.max.y + delta.y) + 0.05,
        z: Math.max(box.max.z, box.max.z + delta.z) + 0.05,
      },
    };

    const candidates = this.gatherCandidates(sweepBounds);
    let bestFraction = 1.0;
    let hitAny = false;
    let startedSolid = false;
    let bestNormal: Vec3 = { x: 0, y: 1, z: 0 };
    let bestMaterial: MaterialType = 'concrete';
    let bestElementId: number | undefined;

    const deltaLen = lengthVec3(delta);
    const eps = 1e-5;

    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      const expMin = {
        x: c.min.x - half.x,
        y: c.min.y - half.y,
        z: c.min.z - half.z,
      };
      const expMax = {
        x: c.max.x + half.x,
        y: c.max.y + half.y,
        z: c.max.z + half.z,
      };

      // Strict interior overlap check
      if (
        center.x > expMin.x + eps &&
        center.x < expMax.x - eps &&
        center.y > expMin.y + eps &&
        center.y < expMax.y - eps &&
        center.z > expMin.z + eps &&
        center.z < expMax.z - eps
      ) {
        startedSolid = true;
        return {
          hit: true,
          fraction: 0,
          point: { ...center },
          normal: { x: 0, y: 1, z: 0 },
          startedSolid: true,
          allSolid: true,
          material: c.material,
          elementId: c.elementId,
        };
      }

      const res = intersectRayAABB(center, delta, expMin, expMax);
      if (!res) continue;

      if (res.tEnter >= -1e-6 && res.tEnter < bestFraction) {
        const pullBack = deltaLen > 1e-6 ? SWEEP_SKIN / deltaLen : 0;
        const frac = clamp(res.tEnter - pullBack, 0, 1);
        if (frac < bestFraction) {
          bestFraction = frac;
          hitAny = true;
          bestNormal = res.normal;
          bestMaterial = c.material;
          bestElementId = c.elementId;
        }
      }
    }

    return {
      hit: hitAny,
      fraction: bestFraction,
      point: {
        x: center.x + delta.x * bestFraction,
        y: center.y + delta.y * bestFraction,
        z: center.z + delta.z * bestFraction,
      },
      normal: bestNormal,
      startedSolid,
      allSolid: false,
      material: bestMaterial,
      elementId: bestElementId,
    };
  }

  sweepCapsule(capsule: Capsule, delta: Vec3, mask = COLLISION_MASK.ALL_WORLD): SweepHit {
    const r = capsule.radius;
    const box: AABB = {
      min: {
        x: Math.min(capsule.a.x, capsule.b.x) - r,
        y: Math.min(capsule.a.y, capsule.b.y) - r,
        z: Math.min(capsule.a.z, capsule.b.z) - r,
      },
      max: {
        x: Math.max(capsule.a.x, capsule.b.x) + r,
        y: Math.max(capsule.a.y, capsule.b.y) + r,
        z: Math.max(capsule.a.z, capsule.b.z) + r,
      },
    };
    return this.sweepAABB(box, delta, mask);
  }

  raycast(origin: Vec3, dir: Vec3, maxDist: number, _mask = COLLISION_MASK.ALL_WORLD): RaycastHit {
    const nd = normalize(dir);
    const delta = { x: nd.x * maxDist, y: nd.y * maxDist, z: nd.z * maxDist };
    const bounds: AABB = {
      min: {
        x: Math.min(origin.x, origin.x + delta.x) - 0.05,
        y: Math.min(origin.y, origin.y + delta.y) - 0.05,
        z: Math.min(origin.z, origin.z + delta.z) - 0.05,
      },
      max: {
        x: Math.max(origin.x, origin.x + delta.x) + 0.05,
        y: Math.max(origin.y, origin.y + delta.y) + 0.05,
        z: Math.max(origin.z, origin.z + delta.z) + 0.05,
      },
    };
    const candidates = this.gatherCandidates(bounds);
    let bestT = maxDist;
    let hitAny = false;
    let bestNormal: Vec3 = { x: 0, y: 1, z: 0 };
    let bestMat: MaterialType = 'concrete';
    let bestEl: number | undefined;

    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      const res = intersectRayAABB(origin, nd, c.min, c.max);
      if (res && res.tEnter >= 0 && res.tEnter < bestT) {
        bestT = res.tEnter;
        hitAny = true;
        bestNormal = res.normal;
        bestMat = c.material;
        bestEl = c.elementId;
      }
    }

    return {
      hit: hitAny,
      distance: bestT,
      point: {
        x: origin.x + nd.x * bestT,
        y: origin.y + nd.y * bestT,
        z: origin.z + nd.z * bestT,
      },
      normal: bestNormal,
      material: bestMat,
      elementId: bestEl,
    };
  }

  sphereCast(
    origin: Vec3,
    dir: Vec3,
    radius: number,
    maxDist: number,
    mask = COLLISION_MASK.ALL_WORLD,
  ): RaycastHit {
    const nd = normalize(dir);
    const box: AABB = {
      min: { x: origin.x - radius, y: origin.y - radius, z: origin.z - radius },
      max: { x: origin.x + radius, y: origin.y + radius, z: origin.z + radius },
    };
    const sw = this.sweepAABB(
      box,
      { x: nd.x * maxDist, y: nd.y * maxDist, z: nd.z * maxDist },
      mask,
    );
    return {
      hit: sw.hit,
      distance: sw.fraction * maxDist,
      point: sw.point,
      normal: sw.normal,
      material: sw.material,
      elementId: sw.elementId,
    };
  }

  raycastPenetration(
    origin: Vec3,
    dir: Vec3,
    maxDist: number,
    penetrationPower: number,
    baseDamage: number,
    maxHits = 4,
  ): PenetrationResult {
    const nd = normalize(dir);
    const segments: PenetrationSegment[] = [];
    let curOrigin = { ...origin };
    let distLeft = maxDist;
    let curDmg = baseDamage;
    let powerLeft = penetrationPower;
    let stoppedInWall = false;
    const resistScale = this.mapConfig?.destruction.wallbangResistanceScale ?? 1.0;

    for (let hitIdx = 0; hitIdx < maxHits; hitIdx++) {
      if (distLeft <= 0.01 || curDmg <= 1 || powerLeft <= 0) break;

      const hit = this.findNearestColliderRay(curOrigin, nd, distLeft);
      if (!hit) {
        return {
          segments,
          endPoint: {
            x: curOrigin.x + nd.x * distLeft,
            y: curOrigin.y + nd.y * distLeft,
            z: curOrigin.z + nd.z * distLeft,
          },
          stoppedInWall: false,
          remainingDamage: curDmg,
        };
      }

      const enterDist = hit.tEnter;
      const enterPoint = {
        x: curOrigin.x + nd.x * enterDist,
        y: curOrigin.y + nd.y * enterDist,
        z: curOrigin.z + nd.z * enterDist,
      };
      const thicknessMeters = Math.max(0.01, hit.tExit - hit.tEnter);
      const exitPoint = {
        x: curOrigin.x + nd.x * hit.tExit,
        y: curOrigin.y + nd.y * hit.tExit,
        z: curOrigin.z + nd.z * hit.tExit,
      };

      const matProps = getMaterialProps(hit.collider.material);
      const matMod = clamp(matProps.penetrationMod / resistScale, 0.08, 0.98);
      const thicknessUnits = thicknessMeters * METERS_TO_HAMMER;

      const penCost = (thicknessUnits / 16.0) / matMod;
      const lostDmg =
        curDmg * (1 - matMod) * 0.35 +
        (thicknessUnits * (1 - matMod * 0.5) * 1.15) / Math.max(powerLeft, 0.25);

      powerLeft -= penCost;
      curDmg -= lostDmg;

      segments.push({
        enterPoint,
        exitPoint,
        thicknessMeters,
        material: hit.collider.material,
        elementId: hit.collider.elementId,
        remainingDamage: Math.max(0, curDmg),
      });

      if (powerLeft <= 0 || curDmg <= 1) {
        stoppedInWall = true;
        return {
          segments,
          endPoint: enterPoint,
          stoppedInWall,
          remainingDamage: 0,
        };
      }

      const stepAdvance = hit.tExit + 0.002;
      distLeft -= stepAdvance;
      curOrigin = {
        x: curOrigin.x + nd.x * stepAdvance,
        y: curOrigin.y + nd.y * stepAdvance,
        z: curOrigin.z + nd.z * stepAdvance,
      };
    }

    return {
      segments,
      endPoint: {
        x: curOrigin.x + nd.x * distLeft,
        y: curOrigin.y + nd.y * distLeft,
        z: curOrigin.z + nd.z * distLeft,
      },
      stoppedInWall,
      remainingDamage: Math.max(0, curDmg),
    };
  }

  private findNearestColliderRay(
    origin: Vec3,
    nd: Vec3,
    maxDist: number,
  ): { collider: WorldCollider; tEnter: number; tExit: number; normal: Vec3 } | null {
    const bounds: AABB = {
      min: {
        x: Math.min(origin.x, origin.x + nd.x * maxDist) - 0.05,
        y: Math.min(origin.y, origin.y + nd.y * maxDist) - 0.05,
        z: Math.min(origin.z, origin.z + nd.z * maxDist) - 0.05,
      },
      max: {
        x: Math.max(origin.x, origin.x + nd.x * maxDist) + 0.05,
        y: Math.max(origin.y, origin.y + nd.y * maxDist) + 0.05,
        z: Math.max(origin.z, origin.z + nd.z * maxDist) + 0.05,
      },
    };
    const candidates = this.gatherCandidates(bounds);
    let best: { collider: WorldCollider; tEnter: number; tExit: number; normal: Vec3 } | null = null;
    let bestT = maxDist;

    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      const res = intersectRayAABB(origin, nd, c.min, c.max);
      if (res && res.tEnter >= 0 && res.tEnter < bestT) {
        bestT = res.tEnter;
        best = { collider: c, tEnter: res.tEnter, tExit: res.tExit, normal: res.normal };
      }
    }
    return best;
  }

  overlapSphere(center: Vec3, radius: number, _mask = COLLISION_MASK.ALL_WORLD): OverlapElementHit[] {
    const queryBox: AABB = {
      min: { x: center.x - radius, y: center.y - radius, z: center.z - radius },
      max: { x: center.x + radius, y: center.y + radius, z: center.z + radius },
    };
    const candidates = this.gatherCandidates(queryBox);
    const out: OverlapElementHit[] = [];

    for (let i = 0; i < candidates.length; i++) {
      const c = candidates[i];
      if (c.elementId === undefined) continue;
      const closestX = clamp(center.x, c.min.x, c.max.x);
      const closestY = clamp(center.y, c.min.y, c.max.y);
      const closestZ = clamp(center.z, c.min.z, c.max.z);
      const dist = Math.hypot(center.x - closestX, center.y - closestY, center.z - closestZ);
      if (dist <= radius) {
        out.push({
          elementId: c.elementId,
          material: c.material,
          destructible: c.destructible,
          distance: dist,
          center: {
            x: (c.min.x + c.max.x) * 0.5,
            y: (c.min.y + c.max.y) * 0.5,
            z: (c.min.z + c.max.z) * 0.5,
          },
        });
      }
    }
    return out;
  }

  getSemanticZones(kind?: SemanticZoneKind): SemanticZone[] {
    if (!kind) return this.semanticZones;
    return this.semanticZones.filter((z) => z.kind === kind);
  }

  isInsideZone(point: Vec3, kind: SemanticZoneKind): SemanticZone | null {
    for (let i = 0; i < this.semanticZones.length; i++) {
      const z = this.semanticZones[i];
      if (z.kind !== kind) continue;
      if (
        point.x >= z.min.x &&
        point.x <= z.max.x &&
        point.y >= z.min.y &&
        point.y <= z.max.y &&
        point.z >= z.min.z &&
        point.z <= z.max.z
      ) {
        return z;
      }
    }
    return null;
  }

  getInteractives(): InteractiveElement[] {
    return this.interactives;
  }

  getRenderBoxes() {
    return this.colliders.map((c) => ({
      id: c.id,
      elementId: c.elementId,
      min: c.min,
      max: c.max,
      material: c.material,
      destructible: c.destructible,
      destroyed: c.destroyed,
      dematerialized: c.dematerialized,
      colorHint: c.colorHint,
      wallrunAllowed: c.wallrunAllowed,
    }));
  }

  getMutationSeq(): number {
    return this.mutationSeq;
  }

  getMutationLog(): WorldMutation[] {
    return this.mutationLog;
  }

  applyDamageToElement(
    elementId: number,
    damage: number,
    impulseDir: Vec3,
    tick: number,
  ): WorldMutation | null {
    const col = this.elementMap.get(elementId);
    if (!col || !col.destructible || col.destroyed) return null;
    col.hp -= damage;
    if (col.hp > 0) return null;

    col.hp = 0;
    const mutation: WorldMutation = {
      seq: this.mutationSeq + 1,
      tick,
      kind: 'DESTROY_CELL',
      elementId,
      cellIndices: [0],
      impulseDir,
    };
    this.applyMutation(mutation);
    return mutation;
  }

  applyMutation(mutation: WorldMutation): void {
    this.mutationSeq = Math.max(this.mutationSeq + 1, mutation.seq);
    this.mutationLog.push(mutation);

    if (mutation.kind === 'DESTROY_CELL') {
      const col = this.elementMap.get(mutation.elementId);
      if (col) {
        col.destroyed = true;
        for (const ci of mutation.cellIndices) col.destroyedCells.add(ci);
        this.rebuildAllChunks();
      }
    } else if (mutation.kind === 'DEMATERIALIZE') {
      const col = this.elementMap.get(mutation.elementId);
      if (col) {
        col.dematerialized = mutation.active;
        this.rebuildAllChunks();
      }
    } else if (mutation.kind === 'SPAWN_DYNAMIC_BLOCK') {
      const col: WorldCollider = {
        id: `dyn_${mutation.blockId}`,
        min: mutation.aabb.min,
        max: mutation.aabb.max,
        material: mutation.material,
        destructible: true,
        hp: mutation.hp,
        maxHp: mutation.hp,
        destroyed: false,
        dematerialized: false,
        destroyedCells: new Set(),
        isDynamicBlock: true,
        dynamicBlockId: mutation.blockId,
      };
      this.colliders.push(col);
      this.dynamicBlockMap.set(mutation.blockId, col);
      this.rebuildAllChunks();
    } else if (mutation.kind === 'REMOVE_DYNAMIC_BLOCK') {
      const col = this.dynamicBlockMap.get(mutation.blockId);
      if (col) {
        col.destroyed = true;
        this.dynamicBlockMap.delete(mutation.blockId);
        this.rebuildAllChunks();
      }
    }
  }

  resetAllDestruction(): void {
    this.mutationSeq = 0;
    this.mutationLog.length = 0;
    // Remove spawned dynamic blocks
    this.colliders = this.colliders.filter((c) => !c.isDynamicBlock);
    this.dynamicBlockMap.clear();
    for (const c of this.colliders) {
      c.hp = c.maxHp;
      c.destroyed = false;
      c.dematerialized = false;
      c.destroyedCells.clear();
    }
    this.rebuildAllChunks();
  }

  captureDestructionSnapshot(): WorldDestructionSnapshot {
    const elementStates: WorldDestructionSnapshot['elementStates'] = [];
    for (const [elementId, c] of this.elementMap) {
      if (c.destroyed || c.dematerialized || c.hp !== c.maxHp || c.destroyedCells.size > 0) {
        elementStates.push({
          elementId,
          hp: c.hp,
          destroyed: c.destroyed,
          dematerialized: c.dematerialized,
          destroyedCells: Array.from(c.destroyedCells),
        });
      }
    }
    const dynamicBlocks: WorldDestructionSnapshot['dynamicBlocks'] = [];
    for (const [blockId, c] of this.dynamicBlockMap) {
      if (!c.destroyed) {
        dynamicBlocks.push({
          blockId,
          aabb: { min: { ...c.min }, max: { ...c.max } },
          material: c.material,
          hp: c.hp,
        });
      }
    }
    return {
      mutationSeq: this.mutationSeq,
      elementStates,
      dynamicBlocks,
    };
  }

  restoreDestructionSnapshot(snapshot: WorldDestructionSnapshot): void {
    // Reset baseline first
    this.colliders = this.colliders.filter((c) => !c.isDynamicBlock);
    this.dynamicBlockMap.clear();
    for (const c of this.colliders) {
      c.hp = c.maxHp;
      c.destroyed = false;
      c.dematerialized = false;
      c.destroyedCells.clear();
    }
    for (const es of snapshot.elementStates) {
      const col = this.elementMap.get(es.elementId);
      if (col) {
        col.hp = es.hp;
        col.destroyed = es.destroyed;
        col.dematerialized = es.dematerialized;
        col.destroyedCells = new Set(es.destroyedCells);
      }
    }
    for (const db of snapshot.dynamicBlocks) {
      const col: WorldCollider = {
        id: `dyn_${db.blockId}`,
        min: db.aabb.min,
        max: db.aabb.max,
        material: db.material,
        destructible: true,
        hp: db.hp,
        maxHp: db.hp,
        destroyed: false,
        dematerialized: false,
        destroyedCells: new Set(),
        isDynamicBlock: true,
        dynamicBlockId: db.blockId,
      };
      this.colliders.push(col);
      this.dynamicBlockMap.set(db.blockId, col);
    }
    this.mutationSeq = snapshot.mutationSeq;
    this.rebuildAllChunks();
  }
}

function intersectRayAABB(
  origin: Vec3,
  dir: Vec3,
  min: Vec3,
  max: Vec3,
): { tEnter: number; tExit: number; normal: Vec3 } | null {
  let tmin = -Infinity;
  let tmax = Infinity;
  let hitAxis = 0;
  let hitSign = 1;

  // X axis
  if (Math.abs(dir.x) < 1e-10) {
    if (origin.x < min.x || origin.x > max.x) return null;
  } else {
    const inv = 1 / dir.x;
    let t1 = (min.x - origin.x) * inv;
    let t2 = (max.x - origin.x) * inv;
    let sign = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      sign = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      hitAxis = 0;
      hitSign = sign;
    }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }

  // Y axis
  if (Math.abs(dir.y) < 1e-10) {
    if (origin.y < min.y || origin.y > max.y) return null;
  } else {
    const inv = 1 / dir.y;
    let t1 = (min.y - origin.y) * inv;
    let t2 = (max.y - origin.y) * inv;
    let sign = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      sign = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      hitAxis = 1;
      hitSign = sign;
    }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }

  // Z axis
  if (Math.abs(dir.z) < 1e-10) {
    if (origin.z < min.z || origin.z > max.z) return null;
  } else {
    const inv = 1 / dir.z;
    let t1 = (min.z - origin.z) * inv;
    let t2 = (max.z - origin.z) * inv;
    let sign = -1;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
      sign = 1;
    }
    if (t1 > tmin) {
      tmin = t1;
      hitAxis = 2;
      hitSign = sign;
    }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }

  if (tmax < 0) return null;
  // Return entry if in front (or slightly behind within precision)
  const normal: Vec3 =
    hitAxis === 0
      ? { x: hitSign, y: 0, z: 0 }
      : hitAxis === 1
        ? { x: 0, y: hitSign, z: 0 }
        : { x: 0, y: 0, z: hitSign };

  return { tEnter: Math.max(0, tmin), tExit: tmax, normal };
}

export { aabbIntersects };
