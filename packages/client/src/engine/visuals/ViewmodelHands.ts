import * as THREE from 'three';
import type { TeamId } from '@duel/core';
import { getWeaponTextureSets } from './WeaponTextures';

// Centre of the palm contact patch in weapon space (metres). The different
// fore-end profiles of the shipped models only change this attachment point.
const grips: Record<string, [number, number, number]> = {
  cs2_ak47: [0, -0.040, -0.287],
  cs2_m4a4: [0, -0.009, -0.277],
  cs2_m4a1s: [0, -0.011, -0.277],
  cs2_awp: [0, -0.041, -0.352],
  cs2_ssg08: [0, -0.034, -0.322],
  cs2_sg553: [0, -0.020, -0.267],
  cs2_galil: [0, -0.030, -0.277],
  cs2_famas: [0, -0.033, -0.223],
  cs2_mac10: [0, -0.026, -0.145],
  cs2_mp9: [0.007, -0.022, -0.132],
  cs2_nova: [0, -0.036, -0.307],
  cs2_xm1014: [0, -0.024, -0.287],
  cs2_p90: [0.010, -0.049, -0.170],
  cs2_aug: [0, -0.057, -0.240],
  cs2_usps: [0.002, -0.084, 0.034],
  cs2_deagle: [0.002, -0.087, 0.037],
  cs2_glock: [0.002, -0.084, 0.034],
  cs2_fiveseven: [0.002, -0.084, 0.034],
  cs2_p250: [0.002, -0.084, 0.034],
  cs2_tec9: [0.002, -0.084, 0.029],
};

// Each ring gives the centre and two cross-section radii in millimetres.
// Transport the previous normal along each curved digit to avoid twisting.
type Ring = [number, number, number, number, number?];
const sides = 16;

class Garment {
  private vertices: number[] = [];
  private colors: number[] = [];
  private uv: number[] = [];
  private indices: number[] = [];
  private seams: number[] = [];

  sweep(rings: Ring[], tint: number, axis: 'x' | 'z' = 'z', folds = 0) {
    let u = axis === 'z' ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
    const color = new THREE.Color(tint);
    const points = rings.map(([x,y,z]) => new THREE.Vector3(x,y,z));
    let length = 0;
    for (let j = 0; j < rings.length; j++) {
      const [, , , a, b = a] = rings[j];
      const p = points[j];
      if (j) length += p.distanceTo(points[j - 1]);
      const tangent = new THREE.Vector3().subVectors(points[Math.min(j+1, points.length-1)], points[Math.max(j-1, 0)]).normalize();
      u.addScaledVector(tangent, -tangent.dot(u)).normalize();
      const v = new THREE.Vector3().crossVectors(tangent, u);
      const first = this.vertices.length / 3;
      // Duplicate the UV seam so the closing strip does not stretch two
      // full repeats across a single triangle.
      this.seams.push(first);
      for (let k = 0; k <= sides; k++) {
        const t = 2 * Math.PI * k / sides;
        const wrinkle = 1 + folds * Math.sin(3 * t + j * 0.76) * Math.cos(t + j * 0.83);
        const q = p.clone().addScaledVector(u, a * Math.cos(t) * wrinkle).addScaledVector(v, b * Math.sin(t) * wrinkle);
        this.vertices.push(q.x / 1000, q.y / 1000, q.z / 1000);
        this.colors.push(color.r, color.g, color.b);
        this.uv.push(k / sides * 2, length / 95);
        if (j && k < sides) {
          const i = first + k;
          const prev = i - (sides + 1) - (j === 1 ? 1 : 0);
          this.indices.push(prev, prev + 1, i, i, prev + 1, i + 1);
        }
      }
      if (j === 0 || j === rings.length - 1) {
        const centre = this.vertices.length / 3;
        this.vertices.push(p.x / 1000, p.y / 1000, p.z / 1000);
        this.colors.push(color.r, color.g, color.b);
        this.uv.push(1, length / 95);
        for (let i = first; i < first + sides; i++) {
          if (j === 0) this.indices.push(centre, i + 1, i);
          else this.indices.push(centre, i, i + 1);
        }
      }
    }
  }

  geometry() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.vertices, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    const normals = geometry.getAttribute('normal');
    const n = new THREE.Vector3(), other = new THREE.Vector3();
    for (const first of this.seams) {
      n.fromBufferAttribute(normals, first).add(other.fromBufferAttribute(normals, first + sides)).normalize();
      normals.setXYZ(first, n.x, n.y, n.z);
      normals.setXYZ(first + sides, n.x, n.y, n.z);
    }
    return geometry;
  }
}

function sewSupportGlove() {
  const hand = new Garment();
  const sleeve = new Garment();
  const rubber = 0x686d6b;
  // Palm, thenar pad and thumb following the left side of the fore-end.
  hand.sweep([
    [-109,-41,41,33,29], [-85,-33,30,33,29], [-65,-25,19,38,26],
    [-43,-18,8,46,23], [-20,-15,0,47,19], [3,-16,-1,43,15], [18,-13,1,34,11],
  ], 0xd9d3c0);
  hand.sweep([
    [-76,-24,27,16,18], [-58,-11,22,23,21], [-45,4,12,22,18],
    [-39,15,-3,18,15], [-34,22,-16,15,14], [-32,25,-23,14,13],
    [-31,29,-37,14,13], [-29,30,-48,13,12], [-28,30,-54,10,10], [-27,30,-59,2,2],
  ], 0xd2cebb,'x');
  hand.sweep([[-40,20,-6,8,2],[-38,32,-17,11,4],[-36,41,-32,9,3],[-30,41,-47,7,2],[-30,39,-51,3,1]], rubber,'x');
  // Four wrapped fingers, shorter little finger and separate joint guards.
  for (let i = 0; i < 4; i++) {
    const z = -34 + i * 22;
    const y = [32,37,32,21][i];
    const r = [11.5,12,11.5,10][i];
    hand.sweep([
      [-10,-17,z, r,12], [11,-14,z,r,13], [26,-8,z,r,12], [33,3,z,r],
      [35,y * 0.6,z,r], [33,y,z,r], [26,y+7,z,r*0.87], [17,y+7,z,3],
    ], 0xb0ad9f);
    hand.sweep([[16,-24,z,6,2], [30,-17,z,9,4], [41,-4,z,9,4], [44,6,z,6,2]],rubber);
  }
  // Forearm, ribbed cuff and wrist closure. The sleeve extends beyond the
  // camera crop during both reload and inspection.
  sleeve.sweep([
    [-94,-36,36,33,31], [-108,-42,43,41,35], [-121,-47,51,42,38],
    [-129,-51,56,39,36], [-145,-57,63,47,41], [-153,-63,69,44,41],
    [-171,-72,75,53,47], [-190,-83,84,49,46], [-207,-94,93,56,51],
    [-226,-106,106,54,52], [-261,-146,138,60,53], [-344,-267,198,58,55],
  ],0xffffff,'z',0.11);
  hand.sweep([
    [-108,-41,43,33,29],[-106,-41,42,39,34],[-102,-40,40,40,35],
    [-79,-30,27,39,34],[-73,-28,24,38,33],[-71,-28,23,33,29],
  ],0x858883);
  for (const offset of [0, 21]) {
    const band: Ring[] = [];
    for (const [d,r] of [[-2,38],[0,41],[2,41],[3,38]]) {
      const s = d + offset;
      band.push([-101+s,-39+s*0.38,40-s*0.53,r,r-5]);
    }
    hand.sweep(band, rubber);
  }
  hand.sweep([[-116,-10,50,11,2],[-110,-7,46,16,4],[-90,0,34,16,4],[-84,0,32,13,2]],0xc0b99f);
  // Contrasting bar tacks on the wrist closure.
  for (const i of [0, 1, 2]) {
    const x = -101 + i * 6;
    hand.sweep([[x, -5 + i * 2, 47, 1.5], [x, -3 + i * 2, 39, 1.6],
      [x, -5 + i * 2, 31, 1.4]], 0xffcf81, 'x');
  }
  return { hand: hand.geometry(), sleeve: sleeve.geometry() };
}

// Offset of the grip centre at the middle finger and its rearward rake.
// The Nova has a flat stock, so it retains its authored wrist pose.
const handles: Record<string, [number, number]> = {
  cs2_ak47: [55, 0.45], cs2_m4a4: [58, 0.40], cs2_m4a1s: [58, 0.40],
  cs2_awp: [49, 0.34], cs2_ssg08: [52, 0.37], cs2_sg553: [44, 0.3],
  cs2_galil: [54, 0.32], cs2_aug: [-16, 0.28], cs2_famas: [-27, 0.26],
  cs2_mac10: [-14, 0.10], cs2_mp9: [25, 0.22], cs2_p90: [14, 0.26],
  cs2_xm1014: [60, 0.32], cs2_usps: [37, 0.27], cs2_deagle: [39, 0.29],
  cs2_fiveseven: [37, 0.27], cs2_glock: [37, 0.27], cs2_p250: [37, 0.27],
  cs2_tec9: [34, 0.28],
};

function sewTriggerGlove() {
  const hand = new Garment();
  const sleeve = new Garment();
  const fabric = 0xd6d1c2;
  // Cross the backstrap from the wrist, then wrap around the grip.
  hand.sweep([
    [66,-33,94,31,29], [50,-25,73,36,33], [33,-17,47,39,34],
    [26,-13,26,37,29], [26,-13,8,34,20], [26,-14,-10,31,16],
  ], fabric, 'x');
  hand.sweep([
    [37,0,52,18,19], [14,7,37,21,18], [-7,12,32,19,17],
    [-21,16,21,16,14], [-25,19,4,14,13], [-24,20,-12,12,12],
    [-22,19,-19,9,9], [-20,19,-23,1,1],
  ], 0xc2beae, 'x');
  for (let i = 0; i < 3; i++) {
    const y = 3 - i * 21;
    const r = [11.5, 11, 9.7][i];
    hand.sweep([
      [31,y,7,r], [29,y,-13,r+1], [22,y,-25,r+1], [9,y,-32,r],
      [-6,y,-33,r], [-18,y,-26,r], [-23,y,-14,r-1], [-22,y,-7,r-3], [-21,y,-4,1],
    ], 0xb9b5a6, 'x');
  }
  hand.sweep([
    [36,8,13,14], [35,18,-11,13], [30,22,-34,11.5],
    [21,22,-47,11], [7,21,-50,10], [-6,18,-46,9], [-10,16,-41,2],
  ], 0xc9c4b4, 'x');
  hand.sweep([[49,-23,69,32], [52,-24,71,37], [64,-33,95,38], [68,-36,100,32]],0x787d79,'x');
  sleeve.sweep([
    [61,-31,88,32], [70,-37,103,39], [83,-43,114,42],
    [91,-51,135,39], [100,-57,151,49], [117,-64,173,45],
    [144,-86,209,56], [211,-160,297,63], [311,-270,416,62],
  ], 0xffffff, 'x', 0.09);
  return { hand: hand.geometry(), sleeve: sleeve.geometry() };
}

const geometries = { support: sewSupportGlove, trigger: sewTriggerGlove };
type Side = keyof typeof geometries;
const parts: Partial<Record<Side, ReturnType<typeof sewSupportGlove>>> = {};
const templates = new Map<string, THREE.Group>();

function armTemplate(side: Side, team: TeamId): THREE.Group {
  const blue = team !== 'T';
  const key = side + (blue ? 'CT' : 'T');
  let template = templates.get(key);
  if (!template) {
    const geometry = parts[side] ??= geometries[side]();
    const textures = getWeaponTextureSets();
    template = new THREE.Group();
    for (const piece of ['hand', 'sleeve'] as const) {
      const glove = piece === 'hand';
      const maps = glove ? textures.fabric : textures.ripstop;
      const material = new THREE.MeshStandardMaterial({
        map: maps.map, normalMap: maps.normalMap, roughnessMap: maps.roughnessMap,
        normalScale: new THREE.Vector2(0.38, 0.38), vertexColors: true,
        color: glove ? 0xffffff : blue ? 0x809ecb : 0xc6b896,
        roughness: glove ? 0.89 : 1, metalness: 0,
      });
      const mesh = new THREE.Mesh(geometry[piece], material);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.name = (side === 'support' ? 'Support' : 'Trigger') + (glove ? 'Glove' : 'Sleeve');
      template.add(mesh);
    }
    templates.set(key, template);
  }
  return template;
}

export function supportArm(weaponId: string, team: TeamId): THREE.Group | undefined {
  const grip = grips[weaponId];
  if (!grip) return;
  const arm = armTemplate('support', team).clone();
  if (grip[2] > 0) {
    arm.scale.set(1.09, 1.1, 1.12);
    arm.rotation.x = 0.10;
  }
  arm.position.set(...grip);
  return arm;
}

export function triggerArm(weaponId: string, team: TeamId): THREE.Group | undefined {
  const handle = handles[weaponId];
  if (!handle) return;
  const arm = armTemplate('trigger', team).clone();
  arm.position.set(0, handle[0] < 43 ? -0.059 : -0.067, handle[0] / 1000);
  arm.rotation.x = -handle[1];
  return arm;
}
