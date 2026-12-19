import * as THREE from 'three';
import type { IWorldQuery, Vec3 } from '@duel/core';
import { cargoLayout } from './CargoLayout';

// Lightweight approximation of reflected light on nearby actors. Static
// steel sides and the tunnel lamps are evaluated once per visible actor,
// without adding a light or shadow pass for every container in the room.
export class CargoLight {
  private readonly sides: { min: Vec3; max: Vec3; tint: THREE.Color }[] = [];
  private readonly tunnel?: ReturnType<typeof cargoLayout>;

  constructor(boxes: ReturnType<IWorldQuery['getRenderBoxes']>) {
    const layout = cargoLayout(boxes);
    for (const b of boxes) {
      if (b.id === 'west_tunnel_roof') this.tunnel = layout;
      if (b.material !== 'steel' || b.elementId != null || !b.colorHint ||
          b.max.y - b.min.y < 2.2 * layout.scale ||
          /^(bulkhead|bulwark|west_tunnel)_/.test(b.id)) continue;
      this.sides.push({ min: b.min, max: b.max, tint: new THREE.Color(b.colorHint) });
    }
  }

  sample(p: Vec3, color: THREE.Color, direction: THREE.Vector3) {
    color.setRGB(0, 0, 0);
    direction.set(0, 0, 0);
    const y = p.y + 1.15;
    for (const side of this.sides) {
      const { min, max, tint } = side;
      const dx = THREE.MathUtils.clamp(p.x, min.x, max.x) - p.x;
      const dz = THREE.MathUtils.clamp(p.z, min.z, max.z) - p.z;
      const dy = THREE.MathUtils.clamp(y, min.y, max.y) - y;
      const d = dx * dx + dz * dz + dy * dy;
      if (d >= 6.25) continue;
      const w = (1 - d / 6.25) ** 2;
      color.r += w * (0.06 + tint.r);
      color.g += w * (0.06 + tint.g);
      color.b += w * (0.06 + tint.b);
      direction.x += w * dx;
      direction.z += w * dz;
    }
    if (this.tunnel) {
      const { tunnelX, scale } = this.tunnel;
      const x = (p.x - tunnelX) / scale;
      const z = p.z / scale;
      if (Math.abs(x) < 1.68 && Math.abs(z) < 5.6 && y < scale * 2.58) {
        const lamp = Math.round(THREE.MathUtils.clamp(z / 2.8, -1, 1)) * 2.8;
        const fade = (1 - THREE.MathUtils.smoothstep(Math.abs(z), 4.5, 5.6)) *
          (1 - THREE.MathUtils.smoothstep(Math.abs(x), 1.35, 1.68));
        const w = fade * (0.53 + 0.47 / (1 + x * x + (lamp - z) ** 2));
        color.setRGB(0.72 * w, 0.85 * w, w);
        direction.set(-x, 1.4, lamp - z);
      }
    }
    direction.normalize();
  }
}
