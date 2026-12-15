import type { AABB, Capsule, Vec3 } from './math';

export type MaterialType =
  | 'concrete'
  | 'brick'
  | 'wood'
  | 'plaster'
  | 'glass'
  | 'metal'
  | 'steel'
  | 'ground';

export type LayerTag = 'standard' | 'cover_minimal' | 'cover_dense' | 'parkour_ext';

export const COLLISION_MASK = {
  SOLID: 1 << 0,
  WALLBANG: 1 << 1,
  DESTRUCTIBLE: 1 << 2,
  PLAYER_CLIP: 1 << 3,
  GRENADE_CLIP: 1 << 4,
  ALL_WORLD: (1 << 0) | (1 << 1) | (1 << 2) | (1 << 3),
} as const;

export interface BoxBlock {
  id: string;
  min: Vec3;
  max: Vec3;
  material: MaterialType;
  colorHint?: string;
  layerTag?: LayerTag;
  wallrunAllowed?: boolean;
}

export interface StructuralElement {
  id: number;
  name?: string;
  min: Vec3;
  max: Vec3;
  material: MaterialType;
  destructible: boolean;
  maxHp: number;
  layerTag?: LayerTag;
  colorHint?: string;
  wallrunAllowed?: boolean;
  /** Optional L2 grid subdivision for future wall breaching */
  gridSubdivision?: { nx: number; ny: number; nz: number };
}

export type SemanticZoneKind =
  | 'spawn_t'
  | 'spawn_ct'
  | 'spawn_ffa'
  | 'duel_lane'
  | 'buy_zone_t'
  | 'buy_zone_ct'
  | 'ladder'
  | 'wallrun_surface'
  | 'out_of_bounds';

export interface SemanticZone {
  id: string;
  kind: SemanticZoneKind;
  min: Vec3;
  max: Vec3;
  yaw?: number;
  laneIndex?: number;
  ladderNormal?: Vec3;
}

export interface InteractiveElement {
  id: string;
  kind: 'jump_pad' | 'zipline';
  position: Vec3;
  endPosition?: Vec3;
  normal?: Vec3;
  power?: number;
}

export interface VisualAnchor {
  id: string;
  assetKey: string;
  position: Vec3;
  rotationEuler?: Vec3;
  scale?: Vec3;
}

export interface MapDocument {
  version: number;
  id: string;
  name: string;
  description: string;
  tags: string[];
  bounds: AABB;
  baseGeometry: BoxBlock[];
  structuralElements: StructuralElement[];
  semanticZones: SemanticZone[];
  interactives: InteractiveElement[];
  visualAnchors?: VisualAnchor[];
}

export interface SweepHit {
  hit: boolean;
  fraction: number;
  point: Vec3;
  normal: Vec3;
  startedSolid: boolean;
  allSolid: boolean;
  material: MaterialType;
  elementId?: number;
}

export interface RaycastHit {
  hit: boolean;
  distance: number;
  point: Vec3;
  normal: Vec3;
  material: MaterialType;
  elementId?: number;
  cellIndex?: number;
}

export interface PenetrationSegment {
  enterPoint: Vec3;
  exitPoint: Vec3;
  thicknessMeters: number;
  material: MaterialType;
  elementId?: number;
  remainingDamage: number;
}

export interface PenetrationResult {
  segments: PenetrationSegment[];
  endPoint: Vec3;
  stoppedInWall: boolean;
  remainingDamage: number;
}

export interface OverlapElementHit {
  elementId: number;
  material: MaterialType;
  destructible: boolean;
  distance: number;
  center: Vec3;
}

export type WorldMutation =
  | {
      seq: number;
      tick: number;
      kind: 'DESTROY_CELL';
      elementId: number;
      cellIndices: number[];
      impulseDir: Vec3;
    }
  | {
      seq: number;
      tick: number;
      kind: 'DEMATERIALIZE';
      elementId: number;
      active: boolean;
    }
  | {
      seq: number;
      tick: number;
      kind: 'SPAWN_DYNAMIC_BLOCK';
      blockId: number;
      aabb: AABB;
      material: MaterialType;
      hp: number;
    }
  | {
      seq: number;
      tick: number;
      kind: 'REMOVE_DYNAMIC_BLOCK';
      blockId: number;
    }
  | {
      seq: number;
      tick: number;
      kind: 'COLLAPSE_CLUSTER';
      clusterId: number;
      offset: Vec3;
    };

export interface WorldDestructionSnapshot {
  mutationSeq: number;
  elementStates: Array<{
    elementId: number;
    hp: number;
    destroyed: boolean;
    dematerialized: boolean;
    destroyedCells: number[];
  }>;
  dynamicBlocks: Array<{
    blockId: number;
    aabb: AABB;
    material: MaterialType;
    hp: number;
  }>;
}

export interface IWorldQuery {
  getMapId(): string;
  getBounds(): AABB;
  sweepAABB(box: AABB, delta: Vec3, mask?: number): SweepHit;
  sweepCapsule(capsule: Capsule, delta: Vec3, mask?: number): SweepHit;
  raycast(origin: Vec3, dir: Vec3, maxDist: number, mask?: number): RaycastHit;
  sphereCast(origin: Vec3, dir: Vec3, radius: number, maxDist: number, mask?: number): RaycastHit;
  raycastPenetration(
    origin: Vec3,
    dir: Vec3,
    maxDist: number,
    penetrationPower: number,
    baseDamage: number,
    maxHits?: number,
  ): PenetrationResult;
  overlapSphere(center: Vec3, radius: number, mask?: number): OverlapElementHit[];
  getSemanticZones(kind?: SemanticZoneKind): SemanticZone[];
  isInsideZone(point: Vec3, kind: SemanticZoneKind): SemanticZone | null;
  getInteractives(): InteractiveElement[];
  getRenderBoxes(): Array<{
    id: string;
    elementId?: number;
    min: Vec3;
    max: Vec3;
    material: MaterialType;
    destructible: boolean;
    destroyed: boolean;
    dematerialized: boolean;
    colorHint?: string;
    wallrunAllowed?: boolean;
  }>;
  getMutationSeq(): number;
  captureDestructionSnapshot(): WorldDestructionSnapshot;
  restoreDestructionSnapshot(snapshot: WorldDestructionSnapshot): void;
  applyMutation(mutation: WorldMutation): void;
}
