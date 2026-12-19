import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { MAP_CARGO_SHIP, PRESET_CS2_CARGO_SHIP } from '@duel/presets';
import { ChunkedWorld } from '@duel/world';
import { cargoLayout } from '../src/engine/visuals/CargoLayout';
import { classifyContainerVariant } from '../src/engine/visuals/PbrTextures';
import { buildCargoHarbor } from '../src/engine/visuals/CargoHarbor';

describe('Cargo Ship rendering', () => {
  it.each([0.8, 1, 1.5])('keeps the tunnel and ladder aligned at %sx', mapScale => {
    for (const mirrorFlip of ['off', 'on'] as const) {
      const config = structuredClone(PRESET_CS2_CARGO_SHIP.map);
      config.selection.mirrorFlip = mirrorFlip;
      config.layout.mapScale = mapScale;
      const boxes = new ChunkedWorld(MAP_CARGO_SHIP, config).getRenderBoxes();
      const roof = boxes.find(b => b.id === 'west_tunnel_roof')!;
      const ladder = boxes.find(b => b.id === 'ladder_rail_mid_t')!;
      const layout = cargoLayout(boxes);
      expect(layout.mirrored).toBe(mirrorFlip === 'on');
      expect(layout.tunnelX).toBeCloseTo((roof.min.x + roof.max.x) / 2);
      expect(3.6 * layout.scale).toBeCloseTo(roof.max.x - roof.min.x);
      expect(2.8 * layout.scale).toBeCloseTo(roof.max.y);
      expect(1.48 * layout.xScale).toBeGreaterThan(ladder.min.x);
      expect(1.48 * layout.xScale).toBeLessThan(ladder.max.x);
    }
  });

  it.each([
    ['west_top_ochre', 'container_ochre'],
    ['east_blue_t', 'container_blue'],
    ['mid_red_ct', 'container_red'],
    ['east_mid_green', 'container_green'],
  ])('selects the right paint for %s', (id, variant) => {
    const block = MAP_CARGO_SHIP.baseGeometry.find(b => b.id === id)!;
    expect(classifyContainerVariant(block.colorHint).variant).toBe(variant);
  });

  it('batches the harbour fittings and releases GPU resources on teardown', () => {
    const group = new THREE.Group();
    const release = buildCargoHarbor(group);
    const batches = group.children as THREE.InstancedMesh[];
    expect(batches.length).toBeGreaterThan(0);
    expect(batches.length).toBeLessThanOrEqual(5);
    const onDispose = vi.fn();
    for (const batch of batches) {
      expect(batch.isInstancedMesh).toBe(true);
      expect(batch.geometry).toBe(batches[0].geometry);
      batch.computeBoundingSphere();
      expect(Number.isFinite(batch.boundingSphere?.radius)).toBe(true);
      batch.addEventListener('dispose', onDispose);
    }
    const geometry = vi.spyOn(batches[0].geometry, 'dispose');
    release();
    expect(onDispose).toHaveBeenCalledTimes(batches.length);
    expect(geometry).toHaveBeenCalledOnce();
  });
});
