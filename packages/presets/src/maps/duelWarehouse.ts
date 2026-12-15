import type { MapDocument } from '@duel/core';

/**
 * Multi-elevation tactical warehouse map (`duel_warehouse`, 44m x 34m).
 * Supports 1v1 to 5v5, features a central sniper lane, elevated catwalk with CS ladder
 * (supporting ladder strafe boost), stairs, mixed wallbang materials, and L1 destructibles.
 */
export const MAP_DUEL_WAREHOUSE: MapDocument = {
  version: 1,
  id: 'duel_warehouse',
  name: 'duel_warehouse',
  description:
    'Multi-elevation warehouse arena (1v1–5v5) with central catwalk, CS ladder strafe climb, mixed wallbang cover, and destructible skylights.',
  tags: ['1v1', '5v5', 'tactical', 'elevation', 'ladder'],
  bounds: {
    min: { x: -22, y: -1, z: -17 },
    max: { x: 22, y: 10, z: 17 },
  },
  baseGeometry: [
    {
      id: 'wh_floor',
      min: { x: -22, y: -0.5, z: -17 },
      max: { x: 22, y: 0, z: 17 },
      material: 'concrete',
      colorHint: '#2a2f38',
    },
    // Perimeter walls (8m)
    {
      id: 'wh_north',
      min: { x: -22, y: 0, z: -17.5 },
      max: { x: 22, y: 8, z: -17 },
      material: 'concrete',
      colorHint: '#3b424d',
      wallrunAllowed: true,
    },
    {
      id: 'wh_south',
      min: { x: -22, y: 0, z: 17 },
      max: { x: 22, y: 8, z: 17.5 },
      material: 'concrete',
      colorHint: '#3b424d',
      wallrunAllowed: true,
    },
    {
      id: 'wh_west',
      min: { x: -22.5, y: 0, z: -17.5 },
      max: { x: -22, y: 8, z: 17.5 },
      material: 'brick',
      colorHint: '#5c4640',
      wallrunAllowed: true,
    },
    {
      id: 'wh_east',
      min: { x: 22, y: 0, z: -17.5 },
      max: { x: 22.5, y: 8, z: 17.5 },
      material: 'brick',
      colorHint: '#5c4640',
      wallrunAllowed: true,
    },
    // Elevated East Catwalk (y = 2.4m top)
    {
      id: 'catwalk_deck',
      min: { x: 10.5, y: 2.1, z: -9.5 },
      max: { x: 17.5, y: 2.4, z: 9.5 },
      material: 'metal',
      colorHint: '#4e5866',
    },
    // Catwalk stairs (step height 0.3m < 0.457m step-up)
    ...Array.from({ length: 8 }, (_, i) => ({
      id: `catwalk_stair_s_${i}`,
      min: { x: 13.5, y: 0, z: 9.5 + i * 0.55 },
      max: { x: 16.5, y: (8 - i) * 0.3, z: 10.05 + i * 0.55 },
      material: 'metal' as const,
      colorHint: '#566170',
    })),
    ...Array.from({ length: 8 }, (_, i) => ({
      id: `catwalk_stair_n_${i}`,
      min: { x: 13.5, y: 0, z: -10.05 - i * 0.55 },
      max: { x: 16.5, y: (8 - i) * 0.3, z: -9.5 - i * 0.55 },
      material: 'metal' as const,
      colorHint: '#566170',
    })),
    // Central sniper lane steel/concrete containers
    {
      id: 'mid_container_west',
      min: { x: -6.2, y: 0, z: -2.0 },
      max: { x: -2.8, y: 2.5, z: 2.0 },
      material: 'steel',
      colorHint: '#3b6482',
    },
    {
      id: 'mid_crate_east',
      min: { x: 3.0, y: 0, z: -1.2 },
      max: { x: 5.5, y: 1.55, z: 1.2 }, // crouch-jumpable!
      material: 'wood',
      colorHint: '#9d7044',
    },
    // West flank plaster/wood warehouse room
    {
      id: 'west_wall_t',
      min: { x: -16.5, y: 0, z: 3.5 },
      max: { x: -10.5, y: 3.2, z: 3.85 },
      material: 'plaster',
      colorHint: '#8b8378',
    },
    {
      id: 'west_wall_ct',
      min: { x: -16.5, y: 0, z: -3.85 },
      max: { x: -10.5, y: 3.2, z: -3.5 },
      material: 'plaster',
      colorHint: '#8b8378',
    },
    // T & CT spawn dividers
    {
      id: 't_spawn_crate',
      min: { x: -2.2, y: 0, z: 9.2 },
      max: { x: 2.2, y: 1.35, z: 10.6 },
      material: 'wood',
      colorHint: '#9d7044',
    },
    {
      id: 'ct_spawn_crate',
      min: { x: -2.2, y: 0, z: -10.6 },
      max: { x: 2.2, y: 1.35, z: -9.2 },
      material: 'wood',
      colorHint: '#9d7044',
    },
    // Visual ladder rails on catwalk west face (x = 10.35..10.5)
    {
      id: 'ladder_backing',
      min: { x: 10.4, y: 0, z: -0.6 },
      max: { x: 10.55, y: 2.45, z: 0.6 },
      material: 'metal',
      colorHint: '#d97706',
    },
  ],
  structuralElements: [
    {
      id: 201,
      name: 'catwalk_glass_shield_t',
      min: { x: 10.5, y: 2.4, z: 2.5 },
      max: { x: 10.65, y: 3.8, z: 6.0 },
      material: 'glass',
      destructible: true,
      maxHp: 30,
      colorHint: '#88d4f7',
    },
    {
      id: 202,
      name: 'catwalk_glass_shield_ct',
      min: { x: 10.5, y: 2.4, z: -6.0 },
      max: { x: 10.65, y: 3.8, z: -2.5 },
      material: 'glass',
      destructible: true,
      maxHp: 30,
      colorHint: '#88d4f7',
    },
    {
      id: 203,
      name: 'west_barricade_wood',
      min: { x: -14.8, y: 0, z: -0.15 },
      max: { x: -12.0, y: 2.0, z: 0.15 },
      material: 'wood',
      destructible: true,
      maxHp: 140,
      colorHint: '#b37e47',
    },
  ],
  semanticZones: [
    // Ladder climb volume in front of ladder_backing
    {
      id: 'catwalk_ladder',
      kind: 'ladder',
      min: { x: 9.75, y: 0, z: -0.7 },
      max: { x: 10.45, y: 2.6, z: 0.7 },
      ladderNormal: { x: -1, y: 0, z: 0 },
    },
    // T spawns
    {
      id: 'wh_spawn_t_1',
      kind: 'spawn_t',
      min: { x: -1, y: 0, z: 13.5 },
      max: { x: 1, y: 2, z: 15.0 },
      yaw: 0,
      laneIndex: 0,
    },
    {
      id: 'wh_spawn_t_2',
      kind: 'spawn_t',
      min: { x: -8, y: 0, z: 13.5 },
      max: { x: -6, y: 2, z: 15.0 },
      yaw: 0,
      laneIndex: 1,
    },
    {
      id: 'wh_spawn_t_3',
      kind: 'spawn_t',
      min: { x: 6, y: 0, z: 13.5 },
      max: { x: 8, y: 2, z: 15.0 },
      yaw: 0,
      laneIndex: 2,
    },
    {
      id: 'wh_spawn_t_4',
      kind: 'spawn_t',
      min: { x: -14, y: 0, z: 13.5 },
      max: { x: -12, y: 2, z: 15.0 },
      yaw: 0,
    },
    {
      id: 'wh_spawn_t_5',
      kind: 'spawn_t',
      min: { x: 12, y: 0, z: 13.5 },
      max: { x: 14, y: 2, z: 15.0 },
      yaw: 0,
    },
    // CT spawns
    {
      id: 'wh_spawn_ct_1',
      kind: 'spawn_ct',
      min: { x: -1, y: 0, z: -15.0 },
      max: { x: 1, y: 2, z: -13.5 },
      yaw: Math.PI,
      laneIndex: 0,
    },
    {
      id: 'wh_spawn_ct_2',
      kind: 'spawn_ct',
      min: { x: 6, y: 0, z: -15.0 },
      max: { x: 8, y: 2, z: -13.5 },
      yaw: Math.PI,
      laneIndex: 1,
    },
    {
      id: 'wh_spawn_ct_3',
      kind: 'spawn_ct',
      min: { x: -8, y: 0, z: -15.0 },
      max: { x: -6, y: 2, z: -13.5 },
      yaw: Math.PI,
      laneIndex: 2,
    },
    {
      id: 'wh_spawn_ct_4',
      kind: 'spawn_ct',
      min: { x: -14, y: 0, z: -15.0 },
      max: { x: -12, y: 2, z: -13.5 },
      yaw: Math.PI,
    },
    {
      id: 'wh_spawn_ct_5',
      kind: 'spawn_ct',
      min: { x: 12, y: 0, z: -15.0 },
      max: { x: 14, y: 2, z: -13.5 },
      yaw: Math.PI,
    },
    {
      id: 'wh_buy_t',
      kind: 'buy_zone_t',
      min: { x: -20, y: 0, z: 9 },
      max: { x: 20, y: 5, z: 16.5 },
    },
    {
      id: 'wh_buy_ct',
      kind: 'buy_zone_ct',
      min: { x: -20, y: 0, z: -16.5 },
      max: { x: 20, y: 5, z: -9 },
    },
  ],
  interactives: [
    {
      id: 'wh_pad_west',
      kind: 'jump_pad',
      position: { x: -18.5, y: 0.1, z: 0 },
      normal: { x: 0.35, y: 0.93, z: 0 },
      power: 15.0,
    },
  ],
};
