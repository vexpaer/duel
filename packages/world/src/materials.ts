import type { MaterialType } from '@duel/core';

export interface MaterialProperties {
  id: MaterialType;
  penetrationMod: number;
  defaultHp: number;
  bulletDestructible: boolean;
  footstepTag: string;
}

export const MATERIALS: Record<MaterialType, MaterialProperties> = {
  glass: {
    id: 'glass',
    penetrationMod: 0.95,
    defaultHp: 25,
    bulletDestructible: true,
    footstepTag: 'glass',
  },
  wood: {
    id: 'wood',
    penetrationMod: 0.9,
    defaultHp: 140,
    bulletDestructible: true,
    footstepTag: 'wood',
  },
  plaster: {
    id: 'plaster',
    penetrationMod: 0.8,
    defaultHp: 180,
    bulletDestructible: false,
    footstepTag: 'concrete',
  },
  brick: {
    id: 'brick',
    penetrationMod: 0.5,
    defaultHp: 350,
    bulletDestructible: false,
    footstepTag: 'concrete',
  },
  concrete: {
    id: 'concrete',
    penetrationMod: 0.4,
    defaultHp: 600,
    bulletDestructible: false,
    footstepTag: 'concrete',
  },
  ground: {
    id: 'ground',
    penetrationMod: 0.35,
    defaultHp: 1000,
    bulletDestructible: false,
    footstepTag: 'concrete',
  },
  metal: {
    id: 'metal',
    penetrationMod: 0.3,
    defaultHp: 450,
    bulletDestructible: false,
    footstepTag: 'metal',
  },
  steel: {
    id: 'steel',
    penetrationMod: 0.2,
    defaultHp: 1200,
    bulletDestructible: false,
    footstepTag: 'metal',
  },
};

export function getMaterialProps(mat: MaterialType): MaterialProperties {
  return MATERIALS[mat] ?? MATERIALS.concrete;
}
