import * as THREE from 'three';
import { deckDrains } from './CargoLayout';
import { weatherSteel } from './CargoPaint';

type Point = [number, number, number];
const steel = 0x465662;
const shadow = 0x263541;
const zinc = 0x98a3a6;
const ivory = 0xd9dcd4;
const amber = 0xe3a03d;
const vermilion = 0xb94c2e;
const glass = 0x244253;
const up = new THREE.Vector3(0, 1, 0);

// Group static fittings by area so the far pier can be culled independently.
// Each batch shares a single mesh, including its differently coloured pieces.
class Fittings {
  private transforms: THREE.Matrix4[] = [];
  private colors: number[] = [];

  box(x: number, y: number, z: number, w: number, h: number, d: number, color: number) {
    this.transforms.push(new THREE.Matrix4().makeScale(w, h, d).setPosition(x, y, z));
    this.colors.push(color);
  }

  beam(start: Point, end: Point, width: number, color: number) {
    const origin = new THREE.Vector3(...start);
    const axis = new THREE.Vector3(...end).sub(origin);
    const center = origin.addScaledVector(axis, 0.5);
    const scale = new THREE.Vector3(width, axis.length(), width);
    const rotation = new THREE.Quaternion().setFromUnitVectors(up, axis.normalize());
    this.transforms.push(new THREE.Matrix4().compose(center, rotation, scale));
    this.colors.push(color);
  }

  cable(a: Point, b: Point, sag: number, width: number) {
    let prev = a;
    for (let i = 1; i <= 8; i++) {
      const t = i / 8;
      const p: Point = [
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t - 4 * sag * t * (1 - t),
        a[2] + (b[2] - a[2]) * t,
      ];
      this.beam(prev, p, width, shadow);
      prev = p;
    }
  }

  build(geometry: THREE.BoxGeometry, material: THREE.Material, castShadow = false) {
    const mesh = new THREE.InstancedMesh(geometry, material, this.transforms.length);
    const tint = new THREE.Color();
    this.transforms.forEach((matrix, i) => {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, tint.setHex(this.colors[i]));
    });
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    return mesh;
  }
}

function dock(b: Fittings, sign: number) {
  // The imported quays run from x=24 to 56. Replace the bare concrete edge
  // with a continuous rubbing strip, piles, rubber fenders and painted curbs.
  b.box(sign * 24, 1.27, 0, 0.32, 0.28, 150, steel);
  for (let z = -72; z <= 72; z += 6) {
    b.box(sign * 23.79, -0.52, z, 0.43, 3.53, 0.92, 0x222932);
    b.box(sign * 23.56, -0.42, z, 0.16, 1.92, 0.61, 0x141a20);
    b.box(sign * 24.12, 1.53, z, 0.55, 0.27, 2.92, amber);
    b.box(sign * 24.12, 1.53, z + 3, 0.55, 0.27, 2.92, shadow);
    b.box(sign * 24.95, 1.76, z, 0.45, 0.72, 0.64, steel);
    b.box(sign * 24.95, 2.07, z, 0.64, 0.16, 0.87, shadow);
  }

  // Secondary structure for the two existing ship-to-shore cranes.
  const cx = sign * 27.5;
  const cz = sign * 13;
  for (const edge of [-1, 1]) {
    const z = cz + edge * 5.5;
    for (const x of [cx - 3, cx + 5]) {
      b.box(x, 2.1, z, 2, 1.4, 3, steel);
      b.box(x, 3.1, z, 1.31, 0.65, 1.41, shadow);
      b.beam([x, 7, z], [cx + 1, 15, z], 0.32, amber);
      b.beam([x, 19.5, z], [x, 25.8, cz], 0.42, amber);
    }
    b.box(cx + 1, 15, z, 9, 0.57, 0.95, amber);
    b.box(cx + 1, 15.38, z, 9.4, 0.13, 1.6, steel);
    b.beam([cx - 3, 26, cz + edge * 1.9], [cx + 1, 34, cz + edge * 1.9], 0.54, amber);
    b.beam([cx + 5, 26, cz + edge * 1.9], [cx + 1, 34, cz + edge * 1.9], 0.54, amber);
    for (const end of [7.5, 14.5, 44]) {
      b.beam([sign * end, 26, cz + edge * 1.9], [cx + 1, 34, cz + edge * 1.9], 0.11, steel);
    }
    b.box(sign * 26, 24.45, cz + edge * 2, 38, 0.24, 0.24, steel);
    b.box(cx, 23.4, cz + edge * 1.55, 3.8, 1.18, 0.18, glass);
    for (const x of [15.4, 16.6]) {
      b.beam([sign * x, 24.2, cz + edge * 1.2], [sign * x, 12.8, cz + edge * 2.6], 0.064, shadow);
    }
  }
  b.box(cx + 1, 34, cz, 1, 0.6, 4.6, amber);
  b.box(sign * 16, 24.12, cz, 2.9, 0.73, 4.8, vermilion);
  b.box(sign * 16, 12.6, cz, 1.7, 0.49, 6.2, amber);
  b.box(sign * 16, 12.95, cz, 1.35, 0.23, 4.8, shadow);

  const palette = [0x576b78, 0x984739, 0xb4864b, 0x617e80, 0x969b98, 0x315477];
  for (let bay = 0; bay < 13; bay++) {
    const z = (bay - 6) * 11;
    const levels = 1 + ((bay * 7 + sign + 3) % 4);
    for (let j = 0; j < levels; j++) {
      const y = 2.75 + j * 2.7;
      const color = palette[(bay * 5 + j * 3 + 4 + sign) % palette.length];
      // The GLB already contains a few plain, stacked boxes at these centres.
      b.box(sign * 36, y, z, 4.06, 2.64, 10.92, color);
      b.box(sign * 33.95, y - 1.27, z, 0.12, 0.13, 10.95, shadow);
      for (const end of [-5.38, 5.38]) b.box(sign * 33.94, y, z + end, 0.12, 2.62, 0.12, steel);
      for (let k = -5; k <= 5; k++) b.box(sign * 33.94, y, z + k * 0.94, 0.12, 2.44, 0.16, color);
    }
  }
  // Warehouse clerestories and loading doors behind the stacks.
  for (let k = -2; k <= 2; k++) {
    const z = k * 29;
    const height = k === sign ? 15 : 10.5 + Math.abs(k);
    b.box(sign * 49, height / 2 + 1.4, z, 13, height, 28.7, k % 2 ? zinc : 0xb6b4ac);
    b.box(sign * 49, height + 1.4, z, 14, 0.43, 29, steel);
    b.box(sign * 42.4, height - 0.8, z, 0.28, 1.62, 28, glass);
    for (let i = -12; i <= 12; i += 4) {
      b.box(sign * 42.14, height - 0.7, z + i, 0.48, 4, 0.21, zinc);
      b.box(sign * 42.34, 4.14, z + i, 0.44, 5.42, 3.51, steel);
    }
    const x = sign * 29;
    b.box(x, 8.4, z, 0.16, 14, 0.16, steel);
    b.box(x, 15.4, z, 0.28, 0.24, 3.7, shadow);
    for (const dz of [-1.52, -0.52, 0.52, 1.52]) b.box(x, 15.75, z + dz, 0.46, 0.66, 0.87, ivory);
  }
}

function bridge(b: Fittings) {
  // Bridge wings, shade visors, balcony stanchions and service pipes.
  b.box(0, 12.23, 26.94, 23.4, 0.17, 0.83, steel);
  b.box(0, 10.32, 27.13, 32.32, 0.34, 0.24, 0x27566a);
  for (const [y, z, width] of [[3.6, 26.56, 27], [6.8, 27.58, 25], [13, 27.12, 32]]) {
    b.box(0, y, z, width, 0.16, 0.44, steel);
    for (const dy of [0.48, 0.96]) b.box(0, y + dy, z, width, 0.044, 0.044, ivory);
    for (let x = -width / 2; x <= width / 2; x += 1.5) b.box(x, y + 0.5, z, 0.052, 1, 0.052, ivory);
  }
  for (const sign of [-1, 1]) {
    b.box(sign * 13.14, 11.33, 27.11, 3.46, 1.4, 0.25, glass);
    for (const x of [12, 13.4, 14.8]) b.box(sign * x, 11.33, 26.96, 0.12, 1.57, 0.12, ivory);
    for (const x of [3, 7, 11]) b.box(sign * x, 5.23, 27.46, 0.11, 3.21, 0.12, zinc);
    b.box(sign * 10.8, 14.9, 30, 0.15, 3.8, 0.15, ivory);
    b.box(sign * 10.8, 16.82, 30, 0.29, 0.31, 0.29, vermilion);
    b.cable([0, 18.6, 30.8], [sign * 10.8, 16.64, 30], 1.3, 0.036);
    b.cable([sign * 10.8, 16.6, 30], [sign * 15.3, 13, 30], 0.29, 0.03);
    b.box(sign * 5.8, 13.72, 30, 1.8, 1.44, 1.75, ivory);
    b.box(sign * 5.8, 14.41, 30, 1.92, 0.14, 1.88, zinc);
    for (let i = 0; i < 6; i++) b.box(sign * 5.8, 13.28 + i * 0.16, 29.1, 1.42, 0.06, 0.1, shadow);
  }
  // Foremast, stays and navigation platform on the open bow.
  b.box(0, 6, -34.4, 0.34, 10, 0.34, ivory);
  b.box(0, 11.9, -34.4, 0.12, 2.6, 0.12, steel);
  b.box(0, 13.23, -34.4, 0.22, 0.28, 0.22, vermilion);
  b.box(0, 8.2, -34.4, 4.8, 0.18, 0.38, ivory);
  b.box(0, 6.3, -34.4, 2, 0.23, 2.1, steel);
  for (const sign of [-1, 1]) {
    b.beam([0, 6.4, -34.4], [sign * 2, 8.2, -34.4], 0.09, ivory);
    b.beam([0, 10.8, -34.4], [sign * 11, 0.65, -30], 0.056, shadow);
    b.cable([sign * 2.3, 8.2, -34.4], [sign * 12.8, 9.48, -10.5], 2, 0.062);
  }
}

// Flush tie-down wells and scuppers, in the same batch as the cranes.
// None of these fittings changes player or projectile collision.
function deckHardware(b: Fittings) {
  for (const s of [-1, 1]) {
    for (const x of [1.78, -1.78, 6.2, -6.2]) {
      for (const z of [18.6, 22.24]) {
        b.box(x, 0.003, s * z, 0.24, 0.006, 0.16, shadow);
        for (const k of [-1, 1]) {
          b.box(x, 0.006, s * z + k * 0.078, 0.25, 0.009, 0.022, zinc);
          b.box(x + k * 0.114, 0.006, s * z, 0.022, 0.01, 0.146, steel);
        }
        b.box(x, 0.009, s * z, 0.043, 0.012, 0.15, zinc);
      }
    }
    for (const [x, z] of deckDrains) {
      b.box(x, 0.003, z * s, 0.86, 0.006, 0.24, 0x10151b);
      for (const k of [-1, 1]) {
        b.box(x, 0.006, z * s + k * 0.116, 0.88, 0.009, 0.024, zinc);
        b.box(x + k * 0.43, 0.006, z * s, 0.02, 0.009, 0.23, zinc);
      }
      for (let i = -7; i <= 7; i++) b.box(x + i * 0.055, 0.006, z * s, 0.024, 0.009, 0.21, 0x808785);
    }
  }
}

function onDeck(b: Fittings, lamps: Fittings) {
  for (const side of [-1, 1]) {
    // Painted tread nosings and outboard toe plates, clear of peeking gaps.
    b.box(side * 13.43, 2.235, 0, 0.09, 0.15, 38, amber);
    b.box(side * 11.31, 2.05, 0, 0.06, 0.14, 38, zinc);
    b.box(side * 13.68, 3.17, 0, 0.056, 0.056, 38, amber);
    b.box(side * 13.68, 2.69, 0, 0.048, 0.048, 38, steel);
    for (let z = -19; z <= 19; z += 2) {
      b.box(side * 13.68, 2.36, z, 0.068, 1.68, 0.068, zinc);
      b.box(side * 13.68, 2.18, z, 0.49, 0.08, 0.13, steel);
    }
    for (const end of [-1, 1]) {
      for (let i = 0; i < 8; i++) {
        b.box(side * 12.4, (i + 1) * 0.27, end * (22.56 - i * 0.45), 2.15, 0.026, 0.088, amber);
      }
      b.box(side * 11.41, 3.143, end * 12.5, 0.25, 0.04, 10, amber);
      for (const z of [7.6, 10, 12.5, 15, 17.4]) {
        b.box(side * 11.41, 2.65, end * z, 0.26, 0.97, 0.074, zinc);
      }
      // Under the gallery, cantilever the walkway from the outer wall.
      for (const z of [3, 8, 13, 18]) {
        b.box(side * 12.43, 1.89, end * z, 2.14, 0.07, 0.14, steel);
        b.beam([side * 13.48, 1.08, end * z], [side * 12.86, 1.9, end * z], 0.09, zinc);
      }
    }
    // Shipboard gantry trolley parked high above the outer lanes.
    const za = 10.5 * side;
    const x = -side * 8.9;
    b.box(0, 8.36, za, 27.4, 0.19, 1.16, amber);
    b.box(x, 8.09, za, 2.35, 0.48, 1.66, vermilion);
    b.box(x, 7.83, za, 1.44, 0.23, 1.32, steel);
    for (const dx of [-0.4, 0.4]) b.beam([x + dx, 7.8, za], [x + dx * 0.45, 6.7, za], 0.046, shadow);
    b.box(x, 6.59, za, 0.62, 0.41, 0.52, amber);
    b.box(x, 6.21, za, 0.12, 0.42, 0.18, steel);
    b.box(x + 0.1, 6.06, za, 0.32, 0.13, 0.18, steel);
    b.cable([x, 8.15, za], [side * 13.42, 8.34, za], 1.2, 0.079);
    b.cable([x, 8.15, za], [-side * 13.42, 8.34, za], 0.7, 0.066);
    for (let k = -12; k <= 12; k += 3) {
      if (k !== 0) b.box(k, 9.94, za + 0.54, 0.07, 0.94, 0.17, steel);
    }
    b.box(0, 10.36, za + 0.54, 27.3, 0.08, 0.14, amber);
    // Reflector panels at the girder ends, paired with the stair nosings.
    for (const dx of [-11, 11]) {
      for (let i = 0; i < 8; i++) {
        b.box(dx - 0.98 + i * 0.28, 8.394, za, 0.278, 0.245, 1.18, i % 2 ? shadow : amber);
      }
    }

    // Pressure doors and utility runs against the two spawn bulkheads.
    const z = side * 25.46;
    b.box(0, 3.09, z, 28, 0.12, 0.19, zinc);
    b.box(0, 2.78, z, 27.4, 0.072, 0.12, vermilion);
    b.box(0, 0.11, z, 27, 0.21, 0.13, steel);
    for (let x = -12; x <= 12; x += 3) b.box(x, 1.52, z, 0.13, 3, 0.14, zinc);
    for (const x of [-7.5, 7.5]) {
      b.box(x, 1.22, z, 1.55, 2.44, 0.16, steel);
      b.box(x, 1.22, z - side * 0.05, 1.32, 2.26, 0.15, ivory);
      b.box(x, 1.72, z - side * 0.14, 0.66, 0.46, 0.05, glass);
      for (const y of [0.45, 1.16, 1.88]) b.box(x - 0.63, y, z - side * 0.16, 0.16, 0.11, 0.09, steel);
      b.box(x + 0.38, 1.1, z - side * 0.16, 0.32, 0.065, 0.1, vermilion);
      b.box(x, 2.59, z, 1, 0.16, 0.28, shadow);
      lamps.box(x, 2.56, z - side * 0.14, 0.75, 0.085, 0.06, ivory);
    }

    // Tunnel doors have no planar UVs in the base GLB. Add hardware over
    // painted steel and keep all the service pipes flush to the lining.
    for (const y of [0.24, 2.32]) b.box(-6.8 + side * 1.49, y, 0, 0.045, 0.054, 10.88, steel);
    for (const end of [-1, 1]) {
      const x = -6.8 + side * 1.873;
      for (const dz of [4.02, 5.4]) b.box(x, 1.36, end * dz, 0.05, 2.46, 0.075, steel);
      for (const y of [0.24, 1.3, 2.48]) b.box(x, y, end * 4.72, 0.06, 0.08, 1.64, zinc);
      b.box(x + side * 0.026, 0.85, end * 4.9, 0.04, 0.08, 0.47, shadow);
    }
  }
  for (let i = -3; i <= 3; i++) {
    b.box(-6.8, 2.535, i * 1.4, 3.14, 0.06, 0.095, zinc);
    if (i % 2 === 0) {
      b.box(-6.8, 2.467, i * 1.4, 1.14, 0.092, 0.29, shadow);
      lamps.box(-6.8, 2.41, i * 1.4, 1, 0.032, 0.16, ivory);
    }
  }
}

export function buildCargoHarbor(parent: THREE.Group) {
  const geometry = new THREE.BoxGeometry();
  const metal = new THREE.MeshStandardMaterial({ metalness: 0.23, roughness: 0.65 });
  weatherSteel(metal);
  const lights = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.35, 1.96) });
  const deck = new Fittings();
  const lamps = new Fittings();
  const stern = new Fittings();
  bridge(stern);
  onDeck(deck, lamps);
  deckHardware(deck);
  const batches = [
    deck.build(geometry, metal, true),
    lamps.build(geometry, lights),
    stern.build(geometry, metal),
  ];
  for (const side of [-1, 1]) {
    const pier = new Fittings();
    dock(pier, side);
    batches.push(pier.build(geometry, metal));
  }
  parent.add(...batches);
  return () => {
    for (const batch of batches) batch.dispose();
    geometry.dispose();
    metal.dispose();
    lights.dispose();
  };
}
