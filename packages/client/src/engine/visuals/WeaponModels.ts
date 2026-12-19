import * as THREE from 'three';
import type { TeamId } from '@duel/core';
import { supportArm, triggerArm } from './ViewmodelHands';
import { viewmodelTrim } from './ViewmodelTrim';
import { AssetLibrary } from './AssetLibrary';
import { dressFirstPersonWeapon, dressWorldWeapon } from './WeaponTextures';

export interface WeaponRig {
  surface?: ReturnType<typeof dressFirstPersonWeapon>;
  root: THREE.Group;
  gunGroup: THREE.Group;
  boltOrSlide?: THREE.Object3D;
  magazine?: THREE.Object3D;
  magazineGrip?: THREE.Vector3;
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
  // GLTFLoader sanitises Blender duplicates (HandL.011 -> HandL011).
  const suffix = /^\.?\d{3,}$/;
  root.traverse((o) => {
    if (found) return;
    if (o.name === baseName || (o.name.startsWith(baseName) && suffix.test(o.name.slice(baseName.length)))) {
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
    return { pos: [0.166, -0.122, -0.352], rot: [1.112, 0.582, 0.999] };
  }
  if (weaponId === 'cs2_awp' || weaponId === 'cs2_ssg08') {
    return { pos: [0.215, -0.183, -0.36], rot: [0.025, 0.11, 0.02] };
  }
  if (GRENADES.has(weaponId)) {
    return { pos: [0.176, -0.139, -0.306], rot: [0.03, 0.08, -0.02] };
  }
  if (SHOTGUNS.has(weaponId)) {
    return { pos: [0.207, -0.155, -0.325], rot: [0.02, 0.085, 0.02] };
  }
  if (weaponId === 'cs2_p90' || weaponId === 'cs2_mp9' || weaponId === 'cs2_mac10') {
    return { pos: [0.186, -0.145, -0.317], rot: [0.02, 0.08, 0.02] };
  }
  if (TWO_HANDED.has(weaponId)) {
    return { pos: [0.199, -0.158, -0.315], rot: [0.025, 0.088, 0.018] };
  }
  // Pistols + Zeus
  return { pos: [0.157, -0.106, -0.357], rot: [0.015, 0.065, 0.015] };
}

let flameTemplate: THREE.Group | undefined;

function addMolotovFlame(anchor: THREE.Object3D): THREE.Object3D {
  if (flameTemplate) {
    const flame = flameTemplate.clone();
    anchor.add(flame);
    return flame;
  }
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
  flameTemplate = flame.clone();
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

  const fittedArm = isFirstPerson ? supportArm(weaponId, team) : undefined;
  const fittedTrigger = isFirstPerson ? triggerArm(weaponId, team) : undefined;
  if (fittedTrigger) {
    findNode(clone, 'ArmR')?.removeFromParent();
    findNode(clone, 'HandR')?.removeFromParent();
  }
  if (fittedArm) {
    findNode(clone, 'ArmL')?.removeFromParent();
    findNode(clone, 'HandL')?.removeFromParent();
  }
  let surface: WeaponRig['surface'];
  if (!isFirstPerson) {
    for (const handNode of ['HandR', 'ArmR', 'HandL', 'ArmL']) {
      findNode(clone, handNode)?.removeFromParent();
    }
    dressWorldWeapon(clone);
  } else {
    surface = dressFirstPersonWeapon(clone, team, envMap);
    const trim = viewmodelTrim(weaponId);
    if (trim) clone.add(trim);
    gunGroup.rotation.set(framing.rot[0], framing.rot[1], framing.rot[2]);
  }

  const magazine = findNode(clone, 'Mag');
  // Measure the mesh in weapon space before applying the view rotation.
  // Several GLB parts have an origin at the receiver, outside the part.
  const magazineGrip = isFirstPerson && magazine
    ? new THREE.Box3().setFromObject(magazine, true).getCenter(new THREE.Vector3())
    : undefined;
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
  const silencer = findNode(clone, 'Silencer');
  const pumpForend = findNode(clone, 'Pump');
  const grenadePin = findNode(clone, 'Pin');

  let leftArmGroup: THREE.Group | undefined;
  let rightArmGroup: THREE.Group | undefined;
  if (isFirstPerson) {
    const hl = findNode(clone, 'HandL');
    const al = findNode(clone, 'ArmL');
    if (fittedArm) {
      leftArmGroup = fittedArm;
      clone.add(fittedArm);
    } else if (hl || al) {
      leftArmGroup = new THREE.Group();
      clone.add(leftArmGroup);
      if (hl) leftArmGroup.attach(hl);
      if (al) leftArmGroup.attach(al);
    }
    const hr = findNode(clone, 'HandR');
    const ar = findNode(clone, 'ArmR');
    if (fittedTrigger) {
      rightArmGroup = fittedTrigger;
      clone.add(fittedTrigger);
    } else if (hr || ar) {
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
    surface,
    boltOrSlide,
    magazine,
    magazineGrip,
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
