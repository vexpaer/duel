import * as THREE from 'three';
import { createContactAoMaterial } from './PbrTextures';

let contactMaterial: THREE.MeshBasicMaterial | undefined;
const heel = new THREE.Vector3();
const toe = new THREE.Vector3();
const worldToBody = new THREE.Matrix4();

// A diffuse body shadow and two smaller, independently articulated patches.
// Use one transparent draw per character, including on the software path.
export class BootContact {
  private readonly positions = new THREE.BufferAttribute(new Float32Array(36), 3);
  private readonly tint = new THREE.BufferAttribute(new Float32Array(48).fill(1), 4);
  readonly mesh: THREE.Mesh;
  constructor() {
    const geometry = new THREE.BufferGeometry();
    const uv: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i < 12; i += 4) {
      uv.push(0, 0, 1, 0, 0, 1, 1, 1);
      indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
    }
    geometry.setAttribute('position', this.positions.setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('color', this.tint.setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(indices);
    if (!contactMaterial) {
      contactMaterial = createContactAoMaterial().clone();
      contactMaterial.vertexColors = true;
      contactMaterial.opacity = 0.93;
    }
    this.mesh = new THREE.Mesh(geometry, contactMaterial);
    this.mesh.name = 'BootContact';
    this.mesh.frustumCulled = false;
    this.patch(0, 0, 0, 0, -0.48, 0.51, 0.54);
  }

  private patch(first: number, x: number, z: number, dx: number, dz: number, width: number, alpha: number) {
    const factor = width / Math.max(Math.hypot(dx, dz), 0.001);
    for (let k = 0; k < 4; k++) {
      const side = k & 1 ? factor : -factor;
      const along = k & 2 ? 1 : -1;
      this.positions.setXYZ(first + k, x - dz * side + dx * along, 0.007, z + dx * side + dz * along);
      this.tint.setW(first + k, alpha);
    }
  }

  private foot(first: number, bone: THREE.Bone) {
    heel.setFromMatrixPosition(bone.matrixWorld).applyMatrix4(worldToBody);
    toe.setFromMatrixPosition(bone.children[0]?.matrixWorld ?? bone.matrixWorld).applyMatrix4(worldToBody);
    const lift = Math.min(heel.y - 0.147, toe.y - 0.038);
    const opacity = 1 - THREE.MathUtils.smoothstep(lift, 0.005, 0.18);
    const length = Math.max(0.08, Math.hypot(toe.x - heel.x, toe.z - heel.z));
    this.patch(first, (heel.x + toe.x) / 2, (heel.z + toe.z) / 2,
      (toe.x - heel.x) * 0.26 / length, (toe.z - heel.z) * 0.26 / length, 0.132, opacity);
  }

  update(body: THREE.Group, left: THREE.Bone, right: THREE.Bone) {
    worldToBody.copy(body.matrixWorld).invert();
    this.foot(4, left);
    this.foot(8, right);
    this.positions.needsUpdate = this.tint.needsUpdate = true;
  }
}
