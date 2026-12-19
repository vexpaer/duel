import * as THREE from 'three';
import type { IWorldQuery } from '@duel/core';

// The 1P scene uses its own projection and cannot receive the world's
// shadow atlas. Sample at chest height, slightly forward of the camera.
export class ViewmodelLight {
  private lastEye = new THREE.Vector3(Infinity, Infinity, Infinity);
  private origin = new THREE.Vector3();
  private untilSample = 0;
  private target = 1;
  private sunlight = 1;
  private lastWorld?: IWorldQuery;

  sample(world: IWorldQuery, eye: THREE.Vector3, orientation: THREE.Quaternion,
         sun: THREE.Vector3, dt: number): number {
    const cut = world !== this.lastWorld || this.lastEye.distanceToSquared(eye) > 4;
    this.untilSample -= dt;
    if (cut || this.untilSample <= 0) {
      this.origin.set(0.09, -0.15, -0.19).applyQuaternion(orientation).add(eye);
      const hit = world.raycast(this.origin, sun, 24);
      this.target = !hit.hit ? 1 : hit.material === 'glass' ? 0.62 : 0;
      this.lastEye.copy(eye);
      this.lastWorld = world;
      this.untilSample = 1 / 30;
    }
    this.sunlight = cut ? this.target : THREE.MathUtils.damp(this.sunlight, this.target, 15, dt);
    return this.sunlight;
  }
}
