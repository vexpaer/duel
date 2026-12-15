import type { MapDocument } from '@duel/core';

/**
 * Symmetrical CS2 1v1 aim arena (`aim_redline_duel`, 38m x 24m).
 * Includes penetrable wooden cover, crouch-jumpable elevation crates (1.55m),
 * L1 destructible glass & wooden shutters, and optional parkour wallrun layer.
 */
export const MAP_AIM_REDLINE_DUEL: MapDocument = {
  version: 1,
  id: 'aim_redline_duel',
  name: 'aim_redline_duel',
  description:
    'Classic symmetrical 1v1 CS2 aim duel arena with wallbang wood crates, 1.55m crouch-jump platforms, and destructible flank glass.',
  tags: ['1v1', 'cs2', 'symmetrical', 'aim'],
  bounds: {
    min: { x: -19, y: -1, z: -12 },
    max: { x: 19, y: 8, z: 12 },
  },
  baseGeometry: [
    // Main floor
    {
      id: 'floor',
      min: { x: -19, y: -0.5, z: -12 },
      max: { x: 19, y: 0, z: 12 },
      material: 'concrete',
      colorHint: '#2e333c',
    },
    // Center redline accent strip (raised 2cm visual threshold)
    {
      id: 'center_redline',
      min: { x: -18, y: 0, z: -0.18 },
      max: { x: 18, y: 0.02, z: 0.18 },
      material: 'concrete',
      colorHint: '#d93838',
    },
    // Perimeter walls (6m high, concrete)
    {
      id: 'wall_north',
      min: { x: -19, y: 0, z: -12.5 },
      max: { x: 19, y: 6.5, z: -12 },
      material: 'concrete',
      colorHint: '#3b424d',
      wallrunAllowed: true,
    },
    {
      id: 'wall_south',
      min: { x: -19, y: 0, z: 12 },
      max: { x: 19, y: 6.5, z: 12.5 },
      material: 'concrete',
      colorHint: '#3b424d',
      wallrunAllowed: true,
    },
    {
      id: 'wall_west',
      min: { x: -19.5, y: 0, z: -12.5 },
      max: { x: -19, y: 6.5, z: 12.5 },
      material: 'concrete',
      colorHint: '#434b57',
      wallrunAllowed: true,
    },
    {
      id: 'wall_east',
      min: { x: 19, y: 0, z: -12.5 },
      max: { x: 19.5, y: 6.5, z: 12.5 },
      material: 'concrete',
      colorHint: '#434b57',
      wallrunAllowed: true,
    },
    // Center solid pillar (forces left/right peeking)
    {
      id: 'center_pillar',
      min: { x: -1.6, y: 0, z: -0.9 },
      max: { x: 1.6, y: 2.8, z: 0.9 },
      material: 'concrete',
      colorHint: '#535d6b',
    },
    // Symmetrical center-flank penetrable wooden walls (0.36m thick - wallbangable!)
    {
      id: 'mid_wood_west',
      min: { x: -8.5, y: 0, z: -0.18 },
      max: { x: -4.2, y: 2.2, z: 0.18 },
      material: 'wood',
      colorHint: '#8f653e',
    },
    {
      id: 'mid_wood_east',
      min: { x: 4.2, y: 0, z: -0.18 },
      max: { x: 8.5, y: 2.2, z: 0.18 },
      material: 'wood',
      colorHint: '#8f653e',
    },
    // T-side cover (Z > 0)
    {
      id: 't_headglitch_center',
      min: { x: -1.2, y: 0, z: 5.2 },
      max: { x: 1.2, y: 1.18, z: 6.2 },
      material: 'brick',
      colorHint: '#754e45',
    },
    {
      id: 't_wood_crate_west',
      min: { x: -7.5, y: 0, z: 4.5 },
      max: { x: -5.8, y: 1.55, z: 6.2 }, // 1.55m -> requires CS2 crouch-jump!
      material: 'wood',
      colorHint: '#9d7044',
    },
    {
      id: 't_wood_crate_east',
      min: { x: 5.8, y: 0, z: 4.5 },
      max: { x: 7.5, y: 1.55, z: 6.2 },
      material: 'wood',
      colorHint: '#9d7044',
    },
    // Small step box next to flank for easy climb option
    {
      id: 't_step_crate_east',
      min: { x: 12.0, y: 0, z: 5.0 },
      max: { x: 13.5, y: 0.85, z: 6.5 },
      material: 'wood',
      colorHint: '#a87b4d',
    },
    {
      id: 't_tall_crate_east',
      min: { x: 13.5, y: 0, z: 4.6 },
      max: { x: 15.6, y: 1.8, z: 6.7 },
      material: 'concrete',
      colorHint: '#606b7a',
    },
    // CT-side mirrored cover (Z < 0)
    {
      id: 'ct_headglitch_center',
      min: { x: -1.2, y: 0, z: -6.2 },
      max: { x: 1.2, y: 1.18, z: -5.2 },
      material: 'brick',
      colorHint: '#4b5e73',
    },
    {
      id: 'ct_wood_crate_west',
      min: { x: -7.5, y: 0, z: -6.2 },
      max: { x: -5.8, y: 1.55, z: -4.5 },
      material: 'wood',
      colorHint: '#9d7044',
    },
    {
      id: 'ct_wood_crate_east',
      min: { x: 5.8, y: 0, z: -6.2 },
      max: { x: 7.5, y: 1.55, z: -4.5 },
      material: 'wood',
      colorHint: '#9d7044',
    },
    {
      id: 'ct_step_crate_west',
      min: { x: -13.5, y: 0, z: -6.5 },
      max: { x: -12.0, y: 0.85, z: -5.0 },
      material: 'wood',
      colorHint: '#a87b4d',
    },
    {
      id: 'ct_tall_crate_west',
      min: { x: -15.6, y: 0, z: -6.7 },
      max: { x: -13.5, y: 1.8, z: -4.6 },
      material: 'concrete',
      colorHint: '#606b7a',
    },
    // Dense cover layer extras
    {
      id: 'dense_pillar_west',
      min: { x: -11.5, y: 0, z: -1.0 },
      max: { x: -10.3, y: 2.3, z: 1.0 },
      material: 'concrete',
      layerTag: 'cover_dense',
    },
    {
      id: 'dense_pillar_east',
      min: { x: 10.3, y: 0, z: -1.0 },
      max: { x: 11.5, y: 2.3, z: 1.0 },
      material: 'concrete',
      layerTag: 'cover_dense',
    },
    // Parkour extension layer (for Titanfall 2 / The Finals presets)
    {
      id: 'parkour_wallrun_left',
      min: { x: -16.8, y: 1.5, z: -8.0 },
      max: { x: -16.4, y: 5.2, z: 8.0 },
      material: 'metal',
      colorHint: '#3b82f6',
      layerTag: 'parkour_ext',
      wallrunAllowed: true,
    },
    {
      id: 'parkour_wallrun_right',
      min: { x: 16.4, y: 1.5, z: -8.0 },
      max: { x: 16.8, y: 5.2, z: 8.0 },
      material: 'metal',
      colorHint: '#3b82f6',
      layerTag: 'parkour_ext',
      wallrunAllowed: true,
    },
  ],
  structuralElements: [
    // L1 Destructible glass panels on left/right mid flanks
    {
      id: 101,
      name: 'mid_glass_west',
      min: { x: -12.0, y: 0.9, z: -0.06 },
      max: { x: -9.5, y: 2.4, z: 0.06 },
      material: 'glass',
      destructible: true,
      maxHp: 25,
      colorHint: '#88d4f7',
    },
    {
      id: 102,
      name: 'mid_glass_east',
      min: { x: 9.5, y: 0.9, z: -0.06 },
      max: { x: 12.0, y: 2.4, z: 0.06 },
      material: 'glass',
      destructible: true,
      maxHp: 25,
      colorHint: '#88d4f7',
    },
    // Destructible wooden flank shutters
    {
      id: 103,
      name: 'flank_shutter_west',
      min: { x: -15.5, y: 0, z: -0.12 },
      max: { x: -13.2, y: 2.0, z: 0.12 },
      material: 'wood',
      destructible: true,
      maxHp: 130,
      colorHint: '#b37e47',
    },
    {
      id: 104,
      name: 'flank_shutter_east',
      min: { x: 13.2, y: 0, z: -0.12 },
      max: { x: 15.5, y: 2.0, z: 0.12 },
      material: 'wood',
      destructible: true,
      maxHp: 130,
      colorHint: '#b37e47',
    },
  ],
  semanticZones: [
    // T spawns (facing -Z, yaw = 0)
    {
      id: 'spawn_t_1',
      kind: 'spawn_t',
      min: { x: -1, y: 0, z: 9.5 },
      max: { x: 1, y: 2, z: 10.5 },
      yaw: 0,
      laneIndex: 0,
    },
    {
      id: 'spawn_t_2',
      kind: 'spawn_t',
      min: { x: -9, y: 0, z: 9.5 },
      max: { x: -7, y: 2, z: 10.5 },
      yaw: 0,
      laneIndex: 1,
    },
    {
      id: 'spawn_t_3',
      kind: 'spawn_t',
      min: { x: 7, y: 0, z: 9.5 },
      max: { x: 9, y: 2, z: 10.5 },
      yaw: 0,
      laneIndex: 2,
    },
    // CT spawns (facing +Z, yaw = Math.PI)
    {
      id: 'spawn_ct_1',
      kind: 'spawn_ct',
      min: { x: -1, y: 0, z: -10.5 },
      max: { x: 1, y: 2, z: -9.5 },
      yaw: Math.PI,
      laneIndex: 0,
    },
    {
      id: 'spawn_ct_2',
      kind: 'spawn_ct',
      min: { x: 7, y: 0, z: -10.5 },
      max: { x: 9, y: 2, z: -9.5 },
      yaw: Math.PI,
      laneIndex: 1,
    },
    {
      id: 'spawn_ct_3',
      kind: 'spawn_ct',
      min: { x: -9, y: 0, z: -10.5 },
      max: { x: -7, y: 2, z: -9.5 },
      yaw: Math.PI,
      laneIndex: 2,
    },
    // Buy zones covering entire T / CT spawn halves
    {
      id: 'buy_t',
      kind: 'buy_zone_t',
      min: { x: -18, y: 0, z: 4 },
      max: { x: 18, y: 4, z: 12 },
    },
    {
      id: 'buy_ct',
      kind: 'buy_zone_ct',
      min: { x: -18, y: 0, z: -12 },
      max: { x: 18, y: 4, z: -4 },
    },
  ],
  interactives: [
    {
      id: 'pad_t_west',
      kind: 'jump_pad',
      position: { x: -15.5, y: 0.1, z: 8.5 },
      normal: { x: 0.25, y: 0.96, z: -0.1 },
      power: 14.5,
    },
    {
      id: 'pad_ct_east',
      kind: 'jump_pad',
      position: { x: 15.5, y: 0.1, z: -8.5 },
      normal: { x: -0.25, y: 0.96, z: 0.1 },
      power: 14.5,
    },
  ],
};
