import type { BoxBlock, MapDocument } from '@duel/core';

function buildShipStairs(
  prefix: string,
  xMin: number,
  xMax: number,
  zStart: number,
  zDir: 1 | -1,
  steps: number,
  stepHeight: number,
  stepDepth: number,
): BoxBlock[] {
  const out: BoxBlock[] = [];
  for (let i = 0; i < steps; i++) {
    const h = (i + 1) * stepHeight;
    const z0 = zStart + zDir * i * stepDepth;
    const z1 = zStart + zDir * (i + 1) * stepDepth;
    out.push({
      id: `${prefix}_${i}`,
      min: { x: xMin, y: Math.max(0, h - stepHeight * 1.35), z: Math.min(z0, z1) },
      max: { x: xMax, y: h, z: Math.max(z0, z1) },
      material: 'metal',
      colorHint: '#43515e',
    });
  }
  return out;
}

function buildHollowContainer(
  prefix: string,
  xMin: number,
  xMax: number,
  zMin: number,
  zMax: number,
  height: number,
  color: string,
): BoxBlock[] {
  const wallT = 0.24;
  return [
    {
      id: `${prefix}_wall_w`,
      min: { x: xMin, y: 0, z: zMin },
      max: { x: xMin + wallT, y: height, z: zMax },
      material: 'steel',
      colorHint: color,
      wallrunAllowed: true,
    },
    {
      id: `${prefix}_wall_e`,
      min: { x: xMax - wallT, y: 0, z: zMin },
      max: { x: xMax, y: height, z: zMax },
      material: 'steel',
      colorHint: color,
      wallrunAllowed: true,
    },
    {
      id: `${prefix}_roof`,
      min: { x: xMin, y: height - 0.22, z: zMin },
      max: { x: xMax, y: height, z: zMax },
      material: 'steel',
      colorHint: color,
    },
  ];
}

export const MAP_CARGO_SHIP: MapDocument = {
  version: 1,
  id: 'cargo_ship',
  name: 'Cargo Ship (运输船)',
  description:
    'Iconic symmetrical 52m x 28m naval container vessel deck with staggered shipping containers, catwalks, crouch-jump boost crates, and walk-through cargo tunnel.',
  tags: ['cs2', 'duel', '5v5', 'cargo_ship', 'symmetrical'],
  bounds: {
    min: { x: -24, y: -4, z: -38 },
    max: { x: 24, y: 18, z: 38 },
  },
  baseGeometry: [
    // Main 52m x 28m steel ship deck
    {
      id: 'deck_main',
      min: { x: -14, y: -0.5, z: -26 },
      max: { x: 14, y: 0, z: 26 },
      material: 'metal',
      colorHint: '#2e3843',
    },
    // West & East naval steel bulwarks (gunwales)
    {
      id: 'bulwark_west',
      min: { x: -14.2, y: 0, z: -26.2 },
      max: { x: -13.5, y: 1.45, z: 26.2 },
      material: 'steel',
      colorHint: '#34414f',
      wallrunAllowed: true,
    },
    {
      id: 'bulwark_east',
      min: { x: 13.5, y: 0, z: -26.2 },
      max: { x: 14.2, y: 1.45, z: 26.2 },
      material: 'steel',
      colorHint: '#34414f',
      wallrunAllowed: true,
    },
    // Stern & Bow spawn bulkheads
    {
      id: 'bulkhead_t_stern',
      min: { x: -14.2, y: 0, z: 25.5 },
      max: { x: 14.2, y: 3.1, z: 26.3 },
      material: 'steel',
      colorHint: '#26313c',
    },
    {
      id: 'bulkhead_ct_bow',
      min: { x: -14.2, y: 0, z: -26.3 },
      max: { x: 14.2, y: 3.1, z: -25.5 },
      material: 'steel',
      colorHint: '#26313c',
    },

    // Elevated Side Sniper Catwalks (West & East)
    {
      id: 'catwalk_west',
      min: { x: -13.5, y: 1.92, z: -19 },
      max: { x: -11.3, y: 2.16, z: 19 },
      material: 'metal',
      colorHint: '#43515e',
    },
    {
      id: 'catwalk_east',
      min: { x: 11.3, y: 1.92, z: -19 },
      max: { x: 13.5, y: 2.16, z: 19 },
      material: 'metal',
      colorHint: '#43515e',
    },
    // Partial catwalk parapet shields for tactical peeks
    {
      id: 'catwalk_rail_wt',
      min: { x: -11.52, y: 2.16, z: 7.5 },
      max: { x: -11.3, y: 3.15, z: 17.5 },
      material: 'steel',
      colorHint: '#394857',
    },
    {
      id: 'catwalk_rail_wct',
      min: { x: -11.52, y: 2.16, z: -17.5 },
      max: { x: -11.3, y: 3.15, z: -7.5 },
      material: 'steel',
      colorHint: '#394857',
    },
    {
      id: 'catwalk_rail_et',
      min: { x: 11.3, y: 2.16, z: 7.5 },
      max: { x: 11.52, y: 3.15, z: 17.5 },
      material: 'steel',
      colorHint: '#394857',
    },
    {
      id: 'catwalk_rail_ect',
      min: { x: 11.3, y: 2.16, z: -17.5 },
      max: { x: 11.52, y: 3.15, z: -7.5 },
      material: 'steel',
      colorHint: '#394857',
    },

    // Stairs leading up to West & East Catwalks (each step 0.27m <= 0.30m max step height)
    ...buildShipStairs('stair_wt', -13.5, -11.3, 22.6, -1, 8, 0.27, 0.45),
    ...buildShipStairs('stair_wct', -13.5, -11.3, -22.6, 1, 8, 0.27, 0.45),
    ...buildShipStairs('stair_et', 11.3, 13.5, 22.6, -1, 8, 0.27, 0.45),
    ...buildShipStairs('stair_ect', 11.3, 13.5, -22.6, 1, 8, 0.27, 0.45),

    // Spawn side steel baffle containers (block direct AWP spawn-to-spawn sightline)
    {
      id: 'spawn_baffle_tw',
      min: { x: -9.8, y: 0, z: 19.8 },
      max: { x: -3.2, y: 2.45, z: 21.2 },
      material: 'steel',
      colorHint: '#1d4e89',
    },
    {
      id: 'spawn_baffle_te',
      min: { x: 3.2, y: 0, z: 19.8 },
      max: { x: 9.8, y: 2.45, z: 21.2 },
      material: 'steel',
      colorHint: '#9e2a2b',
    },
    {
      id: 'spawn_baffle_ctw',
      min: { x: -9.8, y: 0, z: -21.2 },
      max: { x: -3.2, y: 2.45, z: -19.8 },
      material: 'steel',
      colorHint: '#1d4e89',
    },
    {
      id: 'spawn_baffle_cte',
      min: { x: 3.2, y: 0, z: -21.2 },
      max: { x: 9.8, y: 2.45, z: -19.8 },
      material: 'steel',
      colorHint: '#9e2a2b',
    },

    // Iconic Center Crimson Red Containers
    {
      id: 'mid_red_t',
      min: { x: -1.8, y: 0, z: 5.2 },
      max: { x: 1.4, y: 2.75, z: 12.2 },
      material: 'steel',
      colorHint: '#9e2a2b',
      wallrunAllowed: true,
    },
    {
      id: 'mid_red_ct',
      min: { x: -1.4, y: 0, z: -12.2 },
      max: { x: 1.8, y: 2.75, z: -5.2 },
      material: 'steel',
      colorHint: '#9e2a2b',
      wallrunAllowed: true,
    },

    // West Walk-Through Blue Shipping Container Tunnel + Upper Ochre Container
    ...buildHollowContainer('west_tunnel', -8.6, -5.0, -5.6, 5.6, 2.8, '#1d4e89'),
    {
      id: 'west_top_ochre',
      min: { x: -8.6, y: 2.8, z: -3.4 },
      max: { x: -5.0, y: 5.45, z: 3.4 },
      material: 'steel',
      colorHint: '#c4821d',
      wallrunAllowed: true,
    },

    // West Flank Containers (Green T-side & Ochre CT-side)
    {
      id: 'west_green_t',
      min: { x: -9.6, y: 0, z: 9.6 },
      max: { x: -6.2, y: 2.75, z: 16.2 },
      material: 'steel',
      colorHint: '#2b6e44',
      wallrunAllowed: true,
    },
    {
      id: 'west_ochre_ct',
      min: { x: -9.6, y: 0, z: -16.2 },
      max: { x: -6.2, y: 2.75, z: -9.6 },
      material: 'steel',
      colorHint: '#c4821d',
      wallrunAllowed: true,
    },

    // East Mid Green Container + CS2 Crouch-Jump Boost Wooden Crates
    {
      id: 'east_mid_green',
      min: { x: 4.8, y: 0, z: -3.6 },
      max: { x: 8.2, y: 2.75, z: 3.6 },
      material: 'steel',
      colorHint: '#2b6e44',
      wallrunAllowed: true,
    },
    // Boost stack T side (step 0.78m -> crate 1.56m -> crouch-jump onto 2.75m roof)
    {
      id: 'east_boost_low_t',
      min: { x: 5.4, y: 0, z: 4.6 },
      max: { x: 7.4, y: 0.78, z: 5.8 },
      material: 'wood',
      colorHint: '#b38348',
    },
    {
      id: 'east_boost_high_t',
      min: { x: 5.2, y: 0, z: 3.6 },
      max: { x: 7.6, y: 1.58, z: 4.6 },
      material: 'wood',
      colorHint: '#c29252',
    },
    // Symmetrical Boost stack CT side
    {
      id: 'east_boost_low_ct',
      min: { x: 5.4, y: 0, z: -5.8 },
      max: { x: 7.4, y: 0.78, z: -4.6 },
      material: 'wood',
      colorHint: '#b38348',
    },
    {
      id: 'east_boost_high_ct',
      min: { x: 5.2, y: 0, z: -4.6 },
      max: { x: 7.6, y: 1.58, z: -3.6 },
      material: 'wood',
      colorHint: '#c29252',
    },

    // East Flank Containers (Blue T-side & Ochre CT-side)
    {
      id: 'east_blue_t',
      min: { x: 5.8, y: 0, z: 10.0 },
      max: { x: 9.0, y: 2.75, z: 16.4 },
      material: 'steel',
      colorHint: '#1d4e89',
      wallrunAllowed: true,
    },
    {
      id: 'east_ochre_ct',
      min: { x: 5.8, y: 0, z: -16.4 },
      max: { x: 9.0, y: 2.75, z: -10.0 },
      material: 'steel',
      colorHint: '#c4821d',
      wallrunAllowed: true,
    },

    // Penetrable Mid Crossfire & Lane Wooden Crates (wallbang cover)
    {
      id: 'mid_wood_center',
      min: { x: -1.4, y: 0, z: -1.3 },
      max: { x: 1.4, y: 1.38, z: 1.3 },
      material: 'wood',
      colorHint: '#c29252',
    },
    {
      id: 'mid_wood_t_right',
      min: { x: 2.2, y: 0, z: 6.8 },
      max: { x: 3.7, y: 1.15, z: 8.3 },
      material: 'wood',
      colorHint: '#b38348',
    },
    {
      id: 'mid_wood_ct_left',
      min: { x: -3.7, y: 0, z: -8.3 },
      max: { x: -2.2, y: 1.15, z: -6.8 },
      material: 'wood',
      colorHint: '#b38348',
    },
    {
      id: 'spawn_wood_t',
      min: { x: -1.3, y: 0, z: 17.6 },
      max: { x: 1.3, y: 1.2, z: 19.0 },
      material: 'wood',
      colorHint: '#b38348',
    },
    {
      id: 'spawn_wood_ct',
      min: { x: -1.3, y: 0, z: -19.0 },
      max: { x: 1.3, y: 1.2, z: -17.6 },
      material: 'wood',
      colorHint: '#b38348',
    },

    // Steel Ladder Rung Guides on Center Red & East Mid Containers
    {
      id: 'ladder_rail_mid_t',
      min: { x: 1.4, y: 0, z: 8.0 },
      max: { x: 1.54, y: 2.78, z: 8.8 },
      material: 'metal',
      colorHint: '#d89b2b',
    },
    {
      id: 'ladder_rail_mid_ct',
      min: { x: -1.54, y: 0, z: -8.8 },
      max: { x: -1.4, y: 2.78, z: -8.0 },
      material: 'metal',
      colorHint: '#d89b2b',
    },
    {
      id: 'ladder_rail_east_mid',
      min: { x: 8.2, y: 0, z: -0.45 },
      max: { x: 8.34, y: 2.78, z: 0.45 },
      material: 'metal',
      colorHint: '#d89b2b',
    },
  ],
  structuralElements: [
    // Destructible glass observation panels along mid catwalk sniper perches
    {
      id: 1,
      name: 'Catwalk Glass West',
      min: { x: -11.45, y: 2.16, z: -2.6 },
      max: { x: -11.3, y: 3.7, z: 2.6 },
      material: 'glass',
      destructible: true,
      maxHp: 55,
      colorHint: '#95d4e6',
    },
    {
      id: 2,
      name: 'Catwalk Glass East',
      min: { x: 11.3, y: 2.16, z: -2.6 },
      max: { x: 11.45, y: 3.7, z: 2.6 },
      material: 'glass',
      destructible: true,
      maxHp: 55,
      colorHint: '#95d4e6',
    },
    // Destructible timber flank crates
    {
      id: 3,
      name: 'Timber Pallet T-Mid',
      min: { x: -4.2, y: 0, z: 12.6 },
      max: { x: -2.4, y: 1.42, z: 13.6 },
      material: 'wood',
      destructible: true,
      maxHp: 140,
      colorHint: '#c89b62',
    },
    {
      id: 4,
      name: 'Timber Pallet CT-Mid',
      min: { x: 2.4, y: 0, z: -13.6 },
      max: { x: 4.2, y: 1.42, z: -12.6 },
      material: 'wood',
      destructible: true,
      maxHp: 140,
      colorHint: '#c89b62',
    },
  ],
  semanticZones: [
    // 5 T Spawns (Stern +Z, facing North -Z)
    { id: 't_1', kind: 'spawn_t', min: { x: -0.5, y: 0.05, z: 23.0 }, max: { x: 0.5, y: 0.05, z: 23.0 }, yaw: 0 },
    { id: 't_2', kind: 'spawn_t', min: { x: -3.2, y: 0.05, z: 23.6 }, max: { x: -3.2, y: 0.05, z: 23.6 }, yaw: 0 },
    { id: 't_3', kind: 'spawn_t', min: { x: 3.2, y: 0.05, z: 23.6 }, max: { x: 3.2, y: 0.05, z: 23.6 }, yaw: 0 },
    { id: 't_4', kind: 'spawn_t', min: { x: -6.2, y: 0.05, z: 23.2 }, max: { x: -6.2, y: 0.05, z: 23.2 }, yaw: 0 },
    { id: 't_5', kind: 'spawn_t', min: { x: 6.2, y: 0.05, z: 23.2 }, max: { x: 6.2, y: 0.05, z: 23.2 }, yaw: 0 },

    // 5 CT Spawns (Bow -Z, facing South +Z)
    { id: 'ct_1', kind: 'spawn_ct', min: { x: -0.5, y: 0.05, z: -23.0 }, max: { x: 0.5, y: 0.05, z: -23.0 }, yaw: Math.PI },
    { id: 'ct_2', kind: 'spawn_ct', min: { x: -3.2, y: 0.05, z: -23.6 }, max: { x: -3.2, y: 0.05, z: -23.6 }, yaw: Math.PI },
    { id: 'ct_3', kind: 'spawn_ct', min: { x: 3.2, y: 0.05, z: -23.6 }, max: { x: 3.2, y: 0.05, z: -23.6 }, yaw: Math.PI },
    { id: 'ct_4', kind: 'spawn_ct', min: { x: -6.2, y: 0.05, z: -23.2 }, max: { x: -6.2, y: 0.05, z: -23.2 }, yaw: Math.PI },
    { id: 'ct_5', kind: 'spawn_ct', min: { x: 6.2, y: 0.05, z: -23.2 }, max: { x: 6.2, y: 0.05, z: -23.2 }, yaw: Math.PI },

    // FFA / Sandbox Spawns
    { id: 'ffa_1', kind: 'spawn_ffa', min: { x: -12.4, y: 2.2, z: 0 }, max: { x: -12.4, y: 2.2, z: 0 }, yaw: -Math.PI / 2 },
    { id: 'ffa_2', kind: 'spawn_ffa', min: { x: 12.4, y: 2.2, z: 0 }, max: { x: 12.4, y: 2.2, z: 0 }, yaw: Math.PI / 2 },
    { id: 'ffa_3', kind: 'spawn_ffa', min: { x: 0, y: 0.05, z: 23.0 }, max: { x: 0, y: 0.05, z: 23.0 }, yaw: 0 },
    { id: 'ffa_4', kind: 'spawn_ffa', min: { x: 0, y: 0.05, z: -23.0 }, max: { x: 0, y: 0.05, z: -23.0 }, yaw: Math.PI },

    // Team Buy Zones
    { id: 'buy_t', kind: 'buy_zone_t', min: { x: -12.5, y: 0, z: 18 }, max: { x: 12.5, y: 5, z: 25.5 } },
    { id: 'buy_ct', kind: 'buy_zone_ct', min: { x: -12.5, y: 0, z: -25.5 }, max: { x: 12.5, y: 5, z: -18 } },

    // Central Duel Lane
    { id: 'duel_mid', kind: 'duel_lane', laneIndex: 0, min: { x: -13.5, y: 0, z: -25 }, max: { x: 13.5, y: 8, z: 25 } },

    // Climbable Container Ladders
    {
      id: 'ladder_mid_t',
      kind: 'ladder',
      min: { x: 1.38, y: 0, z: 7.9 },
      max: { x: 1.9, y: 2.85, z: 8.9 },
      ladderNormal: { x: 1, y: 0, z: 0 },
    },
    {
      id: 'ladder_mid_ct',
      kind: 'ladder',
      min: { x: -1.9, y: 0, z: -8.9 },
      max: { x: -1.38, y: 2.85, z: -7.9 },
      ladderNormal: { x: -1, y: 0, z: 0 },
    },
    {
      id: 'ladder_east_mid',
      kind: 'ladder',
      min: { x: 8.15, y: 0, z: -0.55 },
      max: { x: 8.75, y: 2.85, z: 0.55 },
      ladderNormal: { x: 1, y: 0, z: 0 },
    },
  ],
  interactives: [],
  visualAnchors: [
    { id: 'cargo_hull_anchor', assetKey: 'cargo_ship_hull', position: { x: 0, y: 0, z: 0 } },
    { id: 'bridge_superstructure', assetKey: 'cargo_bridge', position: { x: 0, y: 0, z: 27 } },
    { id: 'crane_bow_west', assetKey: 'port_gantry_crane', position: { x: -18, y: 0, z: -12 } },
    { id: 'crane_stern_east', assetKey: 'port_gantry_crane', position: { x: 18, y: 0, z: 12 } },
  ],
};
