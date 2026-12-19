import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

// Rigid accessories follow the animated torso and head. Bake parts into
// one draw per joint, with shared geometry across players and rounds.
const library = new Map<string, THREE.BufferGeometry>();
const canvas = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });
const rubber = 0x28292a;
const buckle = 0x494943;

class Pieces {
  private parts: THREE.BufferGeometry[] = [];

  add(shape: THREE.BufferGeometry, color: number, x: number, y: number, z: number) {
    const g = shape.index ? shape.toNonIndexed() : shape;
    const c = new THREE.Color(color);
    const colors = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.parts.push(g.translate(x, y, z));
  }

  panel(color: number, x: number, y: number, z: number, w: number, h: number, d: number, pitch = 0, roll = 0) {
    const shape = Math.min(w, h, d) > 13
      ? new RoundedBoxGeometry(w, h, d, 1, 7)
      : new THREE.BoxGeometry(w, h, d);
    this.add(shape.rotateX(pitch).rotateZ(roll), color, x, y, z);
  }

  build() {
    return mergeGeometries(this.parts).scale(0.001, 0.001, 0.001);
  }
}

function vest(ct: boolean) {
  const kit = new Pieces();
  const body = ct ? 0x263341 : 0x494336;
  const webbing = ct ? 0x414d59 : 0x6b5f47;
  const trim = ct ? 0x59646a : 0x8d805d;
  // Cummerbund, front panel and shoulder harness. +Z faces away from the spine.
  kit.panel(body, 0, 67, 27, 326, 182, 213, -0.18);
  kit.panel(body, 0, 113, 132, 255, 236, 49, -0.42);
  kit.panel(body, 0, 111, -115, 264, 232, 53, -0.21);
  for (const side of [-1, 1]) {
    kit.panel(webbing, side * 111, 221, 81, 49, 158, 29, -0.52, -side * 0.08);
    kit.panel(webbing, side * 116, 266, -28, 56, 31, 165, 0.1);
    kit.panel(webbing, side * 110, 197, -107, 48, 158, 30, 0.03);
    kit.panel(rubber, side * 106, 199, 108, 53, 37, 22, -0.52);
    kit.panel(buckle, side * 106, 201, 119, 40, 19, 12, -0.52);
    for (const y of [23, 56, 89]) kit.panel(webbing, side * 162, y, 17, 10, 17, 174, -0.11);
  }
  for (const i of [-1, 0, 1]) {
    const x = i * 86;
    kit.panel(webbing, x, 54, 198, 79, 122, 57, -0.28);
    kit.panel(trim, x, 87, 223, 81, 40, 13, -0.28);
    kit.panel(body, x, 39, 232, 16, 73, 12, -0.28);
    kit.panel(buckle, x, 39, 239, 23, 25, 11, -0.28);
  }
  // Back panel, carry handle, radio and narrow fabric identification tabs.
  kit.panel(rubber, 0, 198, -149, 97, 19, 26);
  kit.panel(body, 0, 42, -182, 220, 192, 62, -0.14);
  for (const y of [-8, 23, 54, 85]) kit.panel(webbing, 0, y, -218 + 0.14 * y, 196, 15, 9, -0.14);
  for (const x of [-76, 76]) kit.panel(body, x, 42, -219, 19, 145, 11, -0.14);
  kit.panel(rubber, -132, 151, -141, 52, 119, 46);
  kit.panel(webbing, -132, 133, -142, 62, 81, 51);
  kit.panel(rubber, -142, 253, -144, 6, 114, 6, 0.12);
  for (const side of [-1, 1]) kit.panel(ct ? 0x92b6c7 : 0xc0934d, side * 44, 138, -175, 54, 14, 6);
  return kit.build();
}

function headset(ct: boolean) {
  const kit = new Pieces();
  const shell = ct ? 0x334452 : 0x433e33;
  if (ct) {
    const cap = new THREE.SphereGeometry(1, 20, 10, 0, 2 * Math.PI, 0, Math.PI * 0.485);
    kit.add(cap.scale(104, 92, 124), shell, 0, 180, -36);
    kit.add(new THREE.CylinderGeometry(1, 1, 19, 20).scale(105, 1, 125), rubber, 0, 182, -36);
    kit.panel(rubber, 0, 199, 87, 52, 38, 12, -0.17);
    kit.panel(buckle, 0, 199, 95, 24, 26, 10, -0.17);
  } else {
    kit.add(new THREE.TorusGeometry(92, 6, 5, 16, Math.PI).scale(0.92, 1.2, 1), rubber, 0, 147, -38);
  }
  for (const side of [-1, 1]) {
    kit.add(new THREE.SphereGeometry(1, 12, 8).scale(26, 51, 39), rubber, side * 74, 137, -42);
    kit.panel(shell, side * 92, 138, -42, 23, 68, 52);
    kit.panel(buckle, side * 95, 174, -41, 12, 56, 16, 0.1);
  }
  kit.panel(rubber, 83, 108, 15, 7, 6, 112, 0.29);
  kit.panel(rubber, 74, 92, 66, 28, 16, 16);
  return kit.build();
}

export function attachOperatorKit(bone: THREE.Bone, part: 'head' | 'torso', ct: boolean, cast: boolean) {
  const key = part + (ct ? '-ct' : '-t');
  let geo = library.get(key);
  if (!geo) {
    geo = part === 'head' ? headset(ct) : vest(ct);
    library.set(key, geo);
  }
  const accessory = new THREE.Mesh(geo, canvas);
  accessory.name = key;
  accessory.scale.setScalar(1 / bone.getWorldScale(new THREE.Vector3()).x);
  accessory.castShadow = cast;
  accessory.receiveShadow = true;
  bone.add(accessory);
}
