import * as THREE from 'three';
import type { TeamId } from '@duel/core';
import { AssetLibrary } from './AssetLibrary';
import { dressFirstPersonWeapon, dressWorldWeapon } from './WeaponTextures';

export interface WeaponRig {
  root: THREE.Group;
  gunGroup: THREE.Group;
  boltOrSlide?: THREE.Object3D;
  magazine?: THREE.Object3D;
  silencer?: THREE.Object3D;
  pumpForend?: THREE.Object3D;
  muzzleAnchor: THREE.Object3D;
  ejectAnchor: THREE.Object3D;
  leftArmGroup?: THREE.Group;
  rightArmGroup?: THREE.Group;
  grenadePin?: THREE.Object3D;
  flameMesh?: THREE.Object3D;
  isTwoHanded: boolean;
  isShotgun: boolean;
  isMelee: boolean;
  isGrenade: boolean;
  hasSilencer: boolean;
  isGlb: boolean;
  viewOffset: [number, number, number];
  viewRot: [number, number, number];
}

const TWO_HANDED = new Set([
  'cs2_ak47',
  'cs2_m4a4',
  'cs2_m4a1s',
  'cs2_galil',
  'cs2_famas',
  'cs2_aug',
  'cs2_sg553',
  'cs2_awp',
  'cs2_ssg08',
  'cs2_p90',
  'cs2_mp9',
  'cs2_mac10',
  'cs2_nova',
  'cs2_xm1014',
]);

const SHOTGUNS = new Set(['cs2_nova', 'cs2_xm1014']);
const GRENADES = new Set(['cs2_hegrenade', 'cs2_flashbang', 'cs2_smoke', 'cs2_molotov']);
const SILENCED = new Set(['cs2_m4a1s', 'cs2_usps']);

function findNode(root: THREE.Object3D, baseName: string): THREE.Object3D | undefined {
  let found: THREE.Object3D | undefined;
  const prefix = `${baseName}.`;
  root.traverse((o) => {
    if (found) return;
    if (o.name === baseName || o.name.startsWith(prefix)) {
      found = o;
    }
  });
  return found;
}

function getViewFraming(weaponId: string): {
  pos: [number, number, number];
  rot: [number, number, number];
} {
  if (weaponId === 'cs2_knife') {
    return { pos: [0.19, -0.16, -0.32], rot: [1.112, 0.582, 0.999] };
  }
  if (weaponId === 'cs2_awp' || weaponId === 'cs2_ssg08') {
    return { pos: [0.23, -0.20, -0.34], rot: [0.025, 0.11, 0.02] };
  }
  if (GRENADES.has(weaponId)) {
    return { pos: [0.18, -0.17, -0.26], rot: [0.03, 0.08, -0.02] };
  }
  if (SHOTGUNS.has(weaponId)) {
    return { pos: [0.23, -0.195, -0.31], rot: [0.02, 0.085, 0.02] };
  }
  if (weaponId === 'cs2_p90' || weaponId === 'cs2_mp9' || weaponId === 'cs2_mac10') {
    return { pos: [0.215, -0.185, -0.275], rot: [0.02, 0.08, 0.02] };
  }
  if (TWO_HANDED.has(weaponId)) {
    return { pos: [0.225, -0.192, -0.285], rot: [0.025, 0.088, 0.018] };
  }
  // Pistols + Zeus
  return { pos: [0.19, -0.175, -0.27], rot: [0.015, 0.065, 0.015] };
}

function addMolotovFlame(anchor: THREE.Object3D): THREE.Object3D {
  const flame = new THREE.Group();
  const outer = new THREE.Mesh(
    new THREE.ConeGeometry(0.022, 0.068, 10),
    new THREE.MeshBasicMaterial({
      color: 0xff6a00,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  outer.position.y = 0.028;
  const core = new THREE.Mesh(
    new THREE.ConeGeometry(0.011, 0.042, 8),
    new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  core.position.y = 0.022;
  flame.add(outer, core);
  anchor.add(flame);
  return flame;
}

export function buildWeaponRig(
  weaponId: string,
  isFirstPerson = false,
  team: TeamId = 'CT',
  envMap: THREE.Texture | null = null,
): WeaponRig {
  const isTwoHanded = TWO_HANDED.has(weaponId);
  const isShotgun = SHOTGUNS.has(weaponId);
  const isMelee = weaponId === 'cs2_knife';
  const isGrenade = GRENADES.has(weaponId);
  const hasSilencer = SILENCED.has(weaponId);
  const framing = getViewFraming(weaponId);

  const root = new THREE.Group();
  const gunGroup = new THREE.Group();
  root.add(gunGroup);

  const template = AssetLibrary.getWeaponGlbSync(weaponId);
  if (!template) {
    // Minimal non-obstructive anchors while GLB streams (~30ms initial boot)
    const muzzleAnchor = new THREE.Object3D();
    muzzleAnchor.position.set(0, 0.02, -0.45);
    const ejectAnchor = new THREE.Object3D();
    ejectAnchor.position.set(0.025, 0.02, -0.05);
    gunGroup.add(muzzleAnchor, ejectAnchor);
    return {
      root,
      gunGroup,
      muzzleAnchor,
      ejectAnchor,
      isTwoHanded,
      isShotgun,
      isMelee,
      isGrenade,
      hasSilencer,
      isGlb: false,
      viewOffset: framing.pos,
      viewRot: framing.rot,
    };
  }

  const clone = template.clone(true);

  if (!isFirstPerson) {
    for (const handNode of ['HandR', 'ArmR', 'HandL', 'ArmL']) {
      findNode(clone, handNode)?.removeFromParent();
    }
    dressWorldWeapon(clone);
  } else {
    dressFirstPersonWeapon(clone, team, envMap);
    gunGroup.rotation.set(framing.rot[0], framing.rot[1], framing.rot[2]);
  }

  gunGroup.add(clone);

  let muzzleAnchor = findNode(clone, 'Muzzle');
  if (!muzzleAnchor) {
    muzzleAnchor = new THREE.Object3D();
    muzzleAnchor.position.set(0, 0.02, -0.5);
    gunGroup.add(muzzleAnchor);
  }
  let ejectAnchor = findNode(clone, 'Eject');
  if (!ejectAnchor) {
    ejectAnchor = new THREE.Object3D();
    ejectAnchor.position.set(0.03, 0.02, -0.05);
    gunGroup.add(ejectAnchor);
  }

  const boltOrSlide = findNode(clone, 'Bolt') ?? findNode(clone, 'bolt_knob');
  const magazine = findNode(clone, 'Mag');
  const silencer = findNode(clone, 'Silencer');
  const pumpForend = findNode(clone, 'Pump');
  const grenadePin = findNode(clone, 'Pin');

  let leftArmGroup: THREE.Group | undefined;
  let rightArmGroup: THREE.Group | undefined;
  if (isFirstPerson) {
    const hl = findNode(clone, 'HandL');
    const al = findNode(clone, 'ArmL');
    if (al) al.scale.set(1.22, 1.22, 1.0);
    if (hl || al) {
      leftArmGroup = new THREE.Group();
      clone.add(leftArmGroup);
      if (hl) leftArmGroup.attach(hl);
      if (al) leftArmGroup.attach(al);
    }
    const hr = findNode(clone, 'HandR');
    const ar = findNode(clone, 'ArmR');
    if (ar) ar.scale.set(1.18, 1.18, 1.0);
    if (hr || ar) {
      rightArmGroup = new THREE.Group();
      clone.add(rightArmGroup);
      if (hr) rightArmGroup.attach(hr);
      if (ar) rightArmGroup.attach(ar);
    }
  }

  let flameMesh: THREE.Object3D | undefined;
  if (weaponId === 'cs2_molotov') {
    flameMesh = addMolotovFlame(muzzleAnchor);
  }

  return {
    root,
    gunGroup,
    boltOrSlide,
    magazine,
    silencer,
    pumpForend,
    muzzleAnchor,
    ejectAnchor,
    leftArmGroup,
    rightArmGroup,
    grenadePin,
    flameMesh,
    isTwoHanded,
    isShotgun,
    isMelee,
    isGrenade,
    hasSilencer,
    isGlb: true,
    viewOffset: framing.pos,
    viewRot: framing.rot,
  };
}
