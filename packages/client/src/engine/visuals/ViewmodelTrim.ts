import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

// Small silhouette fixes for the close camera only. All accents for a
// given model share one draw call. Coordinates are in model millimetres.
const trim = new Map<string, THREE.Mesh>();
const finish = new THREE.MeshStandardMaterial({
  color: 0xffffff, metalness: 0.66, roughness: 0.48, vertexColors: true,
});

function buildTrim(id: string): THREE.Mesh | undefined {
  const parts: THREE.BufferGeometry[] = [];
  const dark = 0x303338;
  const steel = 0x535962;
  function add(shape: THREE.BufferGeometry, color: number, x: number, y: number, z: number) {
    const geo = shape.index ? shape.toNonIndexed() : shape;
    const tint = new THREE.Color(color);
    const count = geo.attributes.position.count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) tint.toArray(colors, i * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(geo.translate(x, y, z));
  }
  function plate(x: number, y: number, z: number, w: number, h: number, d: number, c = dark) {
    add(new RoundedBoxGeometry(w, h, d, 1, 1.25), c, x, y, z);
  }
  if (id === 'cs2_ak47') {
    plate(0, 17, 81, 35, 18, 15);
    plate(0, 24, 79, 16, 9, 14, steel);
    // Rolled bands follow the curved top instead of a flat painted stripe.
    for (const z of [-105, -42, 25]) {
      const band = new THREE.CylinderGeometry(19.5, 19.5, 4, 28, 1, false, -1.55, 3.10);
      band.rotateX(-Math.PI / 2);
      add(band, steel, 0, 17, z);
    }
    plate(-19, -8, -88, 4, 18, 68, 0x393e45);
    plate(-21, -7, -88, 2, 10, 55, dark);
    for (const z of [-114, -62]) {
      add(new THREE.CylinderGeometry(2.6, 2.6, 2, 10).rotateZ(Math.PI / 2), steel, -22, -7, z);
    }
    for (const z of [-219, -246, -273, -300]) {
      plate(0, 11, z, 30, 11, 9);
    }
  } else if (id === 'cs2_ssg08') {
    for (const z of [0, -100]) {
      plate(0, 55, z, 23, 22, 15);
      plate(0, 47, z, 32, 7, 22, steel);
    }
    for (const z of [60, -135]) {
      add(new THREE.CylinderGeometry(13.5, 13.5, 41, 20).rotateX(Math.PI / 2), dark, 0, 78, z);
    }
  } else if (id === 'cs2_aug') {
    for (const z of [8, -114]) plate(0, 51, z, 19, 34, 21);
  } else {
    return;
  }
  const geometry = mergeGeometries(parts).scale(0.001, 0.001, 0.001);
  const mesh = new THREE.Mesh(geometry, finish);
  mesh.name = 'ViewmodelTrim';
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

export function viewmodelTrim(id: string): THREE.Mesh | undefined {
  const mesh = trim.get(id) ?? buildTrim(id);
  if (!mesh) return;
  trim.set(id, mesh);
  return mesh.clone();
}
