import { describe, expect, it } from 'vitest';
import type { MapDocument } from '@duel/core';
import { MAP_CARGO_SHIP } from '../../presets/src/maps/cargoShip';
import { ChunkedWorld } from '../src/index';

function buildTestMap(): MapDocument {
  const map: MapDocument = {
    version: 1,
    id: 'world_test',
    name: 'World Test',
    description: '',
    tags: [],
    bounds: { min: { x: -30, y: -5, z: -30 }, max: { x: 30, y: 20, z: 30 } },
    baseGeometry: [],
    structuralElements: [],
    semanticZones: [],
    interactives: [],
  };
  map.baseGeometry = [
    // Floor y in [-1, 0]
    {
      id: 'floor',
      min: { x: -20, y: -1, z: -20 },
      max: { x: 20, y: 0, z: 20 },
      material: 'concrete',
    },
    // Low stair step (0.35m < 18u 0.4572m)
    {
      id: 'stair_1',
      min: { x: -2, y: 0, z: -4 },
      max: { x: 2, y: 0.35, z: -2 },
      material: 'concrete',
    },
    // Thin wood wall (0.15m) at x = 0, z = -6
    {
      id: 'wood_wall',
      min: { x: -2, y: 0, z: -6.15 },
      max: { x: 2, y: 3, z: -6.0 },
      material: 'wood',
    },
    // Concrete wall (0.45m) at x = 6, z = -6
    {
      id: 'concrete_wall',
      min: { x: 4, y: 0, z: -6.45 },
      max: { x: 8, y: 3, z: -6.0 },
      material: 'concrete',
    },
    // Thick steel barrier (0.8m) at x = -6, z = -6
    {
      id: 'steel_wall',
      min: { x: -8, y: 0, z: -6.8 },
      max: { x: -4, y: 3, z: -6.0 },
      material: 'steel',
    },
  ];

  // Destructible L1 glass barrier at x = 0, z = -10
  map.structuralElements = [
    {
      id: 101,
      name: 'destructible_glass',
      min: { x: -1.5, y: 0, z: -10.1 },
      max: { x: 1.5, y: 2.5, z: -9.9 },
      material: 'glass',
      destructible: true,
      maxHp: 50,
    },
  ];
  return map;
}

describe('@duel/world ChunkedWorld', () => {
  it('resolves swept AABB floor landing and wall blocking', () => {
    const world = new ChunkedWorld(buildTestMap());

    // Falling player AABB (height 1.8m -> half-height 0.9m) lands squarely at floor y = 0 -> center y ~ 0.9m
    const fallHit = world.sweepAABB(
      { min: { x: -0.4, y: 0.2, z: 0 }, max: { x: 0.4, y: 2.0, z: 0.8 } },
      { x: 0, y: -0.5, z: 0 },
    );
    expect(fallHit.hit).toBe(true);
    expect(fallHit.normal.y).toBeCloseTo(1, 3);
    expect(fallHit.point.y).toBeCloseTo(0.9, 2);

    // Moving into concrete wall gets stopped before z = -6.0
    const wallHit = world.sweepAABB(
      { min: { x: 5.5, y: 0.1, z: -5.5 }, max: { x: 6.3, y: 1.9, z: -4.7 } },
      { x: 0, y: 0, z: -2.0 },
    );
    expect(wallHit.hit).toBe(true);
    expect(wallHit.normal.z).toBeCloseTo(1, 3);
    expect(wallHit.fraction).toBeLessThan(1);
  });

  it('calculates CS2 wallbang penetration (wood > concrete >> steel stop)', () => {
    const world = new ChunkedWorld(buildTestMap());

    const woodPen = world.raycastPenetration(
      { x: 0, y: 1.4, z: -5 },
      { x: 0, y: 0, z: -1 },
      3,
      2.0,
      36,
    );
    expect(woodPen.stoppedInWall).toBe(false);
    expect(woodPen.segments).toHaveLength(1);
    expect(woodPen.remainingDamage).toBeGreaterThan(22);

    const concretePen = world.raycastPenetration(
      { x: 6, y: 1.4, z: -5 },
      { x: 0, y: 0, z: -1 },
      3,
      2.0,
      36,
    );
    expect(concretePen.remainingDamage).toBeLessThan(woodPen.remainingDamage);

    const steelPen = world.raycastPenetration(
      { x: -6, y: 1.4, z: -5 },
      { x: 0, y: 0, z: -1 },
      3,
      2.0,
      36,
    );
    expect(steelPen.stoppedInWall).toBe(true);
    expect(steelPen.remainingDamage).toBe(0);
  });

  it('handles L1 destruction mutations and deterministic snapshot rollback', () => {
    const world = new ChunkedWorld(buildTestMap());

    const beforeHit = world.raycast({ x: 0, y: 1.2, z: -8 }, { x: 0, y: 0, z: -1 }, 10);
    expect(beforeHit.hit).toBe(true);
    expect(beforeHit.elementId).toBe(101);

    const snapshotBefore = world.captureDestructionSnapshot();
    const mut = world.applyDamageToElement(101, 60, { x: 0, y: 0, z: -1 }, 15);
    expect(mut).not.toBeNull();
    expect(mut?.kind).toBe('DESTROY_CELL');

    const afterBreak = world.raycast({ x: 0, y: 1.2, z: -8 }, { x: 0, y: 0, z: -1 }, 10);
    expect(afterBreak.hit).toBe(false);

    world.restoreDestructionSnapshot(snapshotBefore);
    const restored = world.raycast({ x: 0, y: 1.2, z: -8 }, { x: 0, y: 0, z: -1 }, 10);
    expect(restored.hit).toBe(true);
    expect(restored.elementId).toBe(101);
  });

  it('validates Cargo Ship (运输船) deck, spawns, buy zones, ladders, and destructibles', () => {
    const world = new ChunkedWorld(MAP_CARGO_SHIP);
    expect(world.getSemanticZones('spawn_t').length).toBeGreaterThanOrEqual(5);
    expect(world.getSemanticZones('spawn_ct').length).toBeGreaterThanOrEqual(5);
    expect(world.getSemanticZones('buy_zone_t').length).toBeGreaterThanOrEqual(1);
    expect(world.getSemanticZones('buy_zone_ct').length).toBeGreaterThanOrEqual(1);
    expect(world.getSemanticZones('ladder').length).toBeGreaterThanOrEqual(3);

    // Main ship deck floor raycast hits steel/metal deck at y = 0 (open T spawn deck)
    const deckHit = world.raycast({ x: 0, y: 5, z: 22 }, { x: 0, y: -1, z: 0 }, 10);
    expect(deckHit.hit).toBe(true);
    expect(deckHit.point.y).toBeCloseTo(0, 2);

    // Catwalk glass panel breaks cleanly
    const glassMut = world.applyDamageToElement(1, 80, { x: 1, y: 0, z: 0 }, 5);
    expect(glassMut?.kind).toBe('DESTROY_CELL');
  });
});
