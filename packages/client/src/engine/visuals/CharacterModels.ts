import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { clamp, CS2_PLAYER_DIMENSIONS, lengthXZ, type StanceKind, type TeamId, type Vec3 } from '@duel/core';
import { AssetLibrary } from './AssetLibrary';
import { attachOperatorKit } from './OperatorKit';
import type { CargoLight } from './CargoLight';
import { BootContact } from './BootContact';
import { buildWeaponRig } from './WeaponModels';

export interface CharacterRigV2 {
  root: THREE.Group;
  pelvis: THREE.Group;
  torso: THREE.Group;
  headGroup: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  weaponMount: THREE.Group;
  worldMuzzleFlash: THREE.Mesh;
  xrayGroup: THREE.Group;
  currentWeaponId: string;
  muzzleFlashTimer: number;
  team: TeamId;
  variantSeed: number;
  isGlb: boolean;
  // Rigged GLB animation state
  modelRoot?: THREE.Object3D;
  mixer?: THREE.AnimationMixer;
  actions?: {
    idle?: THREE.AnimationAction;
    walk?: THREE.AnimationAction;
    run?: THREE.AnimationAction;
  };
  bones?: {
    hips?: THREE.Bone;
    spine?: THREE.Bone;
    spine1?: THREE.Bone;
    spine2?: THREE.Bone;
    head?: THREE.Bone;
    leftArm?: THREE.Bone;
    leftForeArm?: THREE.Bone;
    leftHand?: THREE.Bone;
    rightArm?: THREE.Bone;
    rightForeArm?: THREE.Bone;
    rightHand?: THREE.Bone;
    leftUpLeg?: THREE.Bone;
    leftLeg?: THREE.Bone;
    leftFoot?: THREE.Bone;
    rightUpLeg?: THREE.Bone;
    rightLeg?: THREE.Bone;
    rightFoot?: THREE.Bone;
  };
  clothUniforms?: ReturnType<typeof applyClothShader>;
  contact: BootContact;
  baseY?: number;
  overlays?: { bone: THREE.Bone; clip: THREE.Quaternion; position: THREE.Vector3 }[];
  curls?: { bone: THREE.Bone; angle: number }[];
}

/**
 * CS2 Operator uniform shader (MIT StarKnightt/Cloth.js):
 * Preserves baked cloth weave/normal/AO and natural human skin tones (via G/R ratio)
 * while converting non-skin gear to dark CT SWAT navy-slate when uCT = 1.0.
 */
function applyClothShader(
  material: THREE.MeshStandardMaterial,
  ct: number,
  dust = 0.24,
) {
  const uniforms = {
    uFeetY: { value: 0 },
    uCT: { value: ct },
    uBounce: { value: new THREE.Color(0) },
    uIncident: { value: new THREE.Vector3() },
  };
  if (material.userData.clothApplied) {
    return uniforms;
  }
  material.userData.clothApplied = true;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uCT = uniforms.uCT;
    shader.uniforms.uBounce = uniforms.uBounce;
    shader.uniforms.uIncident = uniforms.uIncident;
    shader.uniforms.uDust = { value: dust };
    shader.uniforms.uFeetY = uniforms.uFeetY;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uFeetY;\nvarying float vClothH;')
      .replace(
        '#include <skinning_vertex>',
        '#include <skinning_vertex>\nvClothH = (modelMatrix * vec4(transformed, 1.0)).y - uFeetY;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uCT;
        uniform float uDust;
        uniform vec3 uBounce;
        uniform vec3 uIncident;
        varying float vClothH;`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          vec3 cb = diffuseColor.rgb;
          float clum = dot(cb, vec3(0.2126, 0.7152, 0.0722));
          float skin = (1.0 - smoothstep(0.50, 0.62, cb.g / max(cb.r, 1e-4)))
            * smoothstep(0.02, 0.05, cb.r);
          vec3 navy = clum * mix(vec3(0.7, 0.96, 1.52), vec3(0.35, 0.48, 0.66),
            smoothstep(0.025, 0.32, clum));
          vec3 canvas = mix(cb, clum * vec3(1.13, 0.91, 0.67), 0.72);
          vec3 weave = mix(canvas, navy, uCT);
          #ifdef USE_MAP
            // Fade out the thread pattern before it aliases at long range.
            vec2 texel = vMapUv * 920.;
            float blend = 1. - smoothstep(.17, .52, length(fwidth(texel)));
            weave *= 1. + blend * .088 * sin(texel.x * 6.283) * sin(texel.y * 6.283);
          #endif
          diffuseColor.rgb = mix(max(weave, vec3(0.009,0.010,0.012)), cb, skin);
          float d = (1.0 - smoothstep(0.0, 0.53, vClothH)) * uDust;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.14, 0.12), d * 0.32);
        }`,
      )
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        vec3 incident = mat3(viewMatrix) * uIncident;
        reflectedLight.indirectDiffuse += diffuseColor.rgb * uBounce *
          (0.20 + 0.58 * max(dot(normal, incident), 0.));`);
  };
  material.needsUpdate = true;
  return uniforms;
}

function findBoneBySuffix(root: THREE.Object3D, suffix: string): THREE.Bone | undefined {
  const target = suffix.toLowerCase();
  let found: THREE.Bone | undefined;
  root.traverse((obj) => {
    if (found) return;
    if (obj instanceof THREE.Bone) {
      const norm = obj.name.replace(/mixamorig[:_.\-\s]*/gi, '').toLowerCase();
      if (norm === target) found = obj;
    }
  });
  return found;
}

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vD = new THREE.Vector3();
const _dir1 = new THREE.Vector3();
const _dir2 = new THREE.Vector3();
const _dir3 = new THREE.Vector3();
const _qParent = new THREE.Quaternion();
const _qWorld = new THREE.Quaternion();
const _qDelta = new THREE.Quaternion();

const _vRightTgt = new THREE.Vector3();
const _vLeftTgt = new THREE.Vector3();
const _vRightPole = new THREE.Vector3();
const _vLeftPole = new THREE.Vector3();
const _qHandParent = new THREE.Quaternion();
const _qHandTarget = new THREE.Quaternion();
const _shoulder = new THREE.Vector3();
const _footQ = new THREE.Quaternion();
const _footTarget = new THREE.Vector3();
const _kneePole = new THREE.Vector3();
const _gripRotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
const _supportRotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.78, -1.53, 'YXZ'));

function orientBone(bone: THREE.Bone, rotation: THREE.Quaternion) {
  if (!bone.parent) return;
  bone.parent.getWorldQuaternion(_qHandParent);
  bone.quaternion.copy(_qHandParent.invert().multiply(rotation));
}

function foldLeg(root: THREE.Group, thigh: THREE.Bone, shin: THREE.Bone, ankle: THREE.Bone,
                 side: number, drop: number) {
  ankle.getWorldQuaternion(_footQ);
  ankle.getWorldPosition(_footTarget);
  // Preserve the animated step, spreading the feet as the knees flex.
  _footTarget.y += drop;
  _footTarget.addScaledVector(_kneePole.set(side, 0, 0).applyQuaternion(root.quaternion), 0.084);
  _kneePole.set(side * 0.48, 0, -1).applyQuaternion(root.quaternion);
  solveLimb(thigh, shin, ankle, _footTarget, _kneePole);
  orientBone(ankle, _footQ);
}

function solveLimb(
  upper: THREE.Bone,
  fore: THREE.Bone,
  hand: THREE.Bone,
  targetWorld: THREE.Vector3,
  poleWorld: THREE.Vector3,
): void {
  upper.parent?.updateWorldMatrix(true, false);
  upper.updateWorldMatrix(false, true);
  upper.getWorldPosition(_vA);
  fore.getWorldPosition(_vB);
  hand.getWorldPosition(_vC);

  const l1 = Math.max(0.05, _vA.distanceTo(_vB));
  const l2 = Math.max(0.05, _vB.distanceTo(_vC));
  const toTarget = _vD.copy(targetWorld).sub(_vA);
  const rawDist = toTarget.length();
  const maxReach = (l1 + l2) * 0.985;
  const dist = clamp(rawDist, Math.abs(l1 - l2) + 0.02, maxReach);
  if (rawDist > 1e-4) toTarget.divideScalar(rawDist);
  else toTarget.set(0, 0, -1);

  const cosAlpha = clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1);
  const sinAlpha = Math.sqrt(Math.max(0, 1 - cosAlpha * cosAlpha));

  const bendAxis = _dir2
    .copy(poleWorld)
    .sub(_dir1.copy(toTarget).multiplyScalar(poleWorld.dot(toTarget)));
  if (bendAxis.lengthSq() < 1e-5) bendAxis.set(0, -1, 0);
  bendAxis.normalize();

  const desiredElbow = _dir3
    .copy(_vA)
    .addScaledVector(toTarget, cosAlpha * l1)
    .addScaledVector(bendAxis, sinAlpha * l1);

  const curU = _dir1.copy(_vB).sub(_vA).normalize();
  const newU = _dir2.copy(desiredElbow).sub(_vA).normalize();
  upper.getWorldQuaternion(_qWorld);
  _qDelta.setFromUnitVectors(curU, newU).multiply(_qWorld);
  if (upper.parent) {
    upper.parent.getWorldQuaternion(_qParent);
    upper.quaternion.copy(_qParent.invert().multiply(_qDelta));
  }

  upper.updateWorldMatrix(false, true);
  fore.getWorldPosition(_vB);
  hand.getWorldPosition(_vC);
  const curL = _dir1.copy(_vC).sub(_vB).normalize();
  const newL = _dir2.copy(_vA).addScaledVector(toTarget, dist).sub(_vB).normalize();
  fore.getWorldQuaternion(_qWorld);
  _qDelta.setFromUnitVectors(curL, newL).multiply(_qWorld);
  if (fore.parent) {
    fore.parent.getWorldQuaternion(_qParent);
    fore.quaternion.copy(_qParent.invert().multiply(_qDelta));
  }
}

// The two operator meshes have the same bind pose. In that pose their
// sleeve centres are ~10 cm above the arm joints and both palms are 5 cm
// forward of their wrists. Adjust local inverse binds on the clone, never
// the shared GLB. The shoulder lift keeps the seam at its original height.
function fitOperatorArms(mesh: THREE.SkinnedMesh) {
  const skeleton = mesh.skeleton;
  skeleton.boneInverses = skeleton.boneInverses.map((matrix, i) => {
    const bone = skeleton.bones[i];
    const part = /(Left|Right)(Arm|ForeArm|Hand.*)$/.exec(bone.name);
    if (!part) return matrix;
    const side = part[1] === 'Left' ? -1 : 1;
    const hand = part[2].startsWith('Hand');
    const metres = bone.getWorldScale(_shoulder).x;
    const height = hand ? 0.093 : 0.105;
    const forward = hand ? 0.050 : part[2] === 'ForeArm' ? 0.038 : 0.012;
    return new THREE.Matrix4().makeTranslation(-height / metres, 0, -side * forward / metres)
      .multiply(matrix);
  });
}

function liftShoulder(upper: THREE.Bone) {
  upper.getWorldPosition(_shoulder);
  _shoulder.y += 0.104;
  if (upper.parent) upper.position.copy(upper.parent.worldToLocal(_shoulder));
}

export function createCharacterRigV2(team: TeamId, variantSeed = 0, castShadow = true): CharacterRigV2 {
  const isCT = team === 'CT' || team === 'SPECTATOR';
  const accentHex = isCT ? 0x3b82f6 : 0xf59e0b;

  const root = new THREE.Group();
  const pelvis = new THREE.Group();
  pelvis.position.y = 0.9;
  const torso = new THREE.Group();
  const headGroup = new THREE.Group();
  const leftArm = new THREE.Group();
  const rightArm = new THREE.Group();
  const leftLeg = new THREE.Group();
  const rightLeg = new THREE.Group();
  const weaponMount = new THREE.Group();

  // Contact AO shadow beneath boots
  const contact = new BootContact();
  root.add(contact.mesh);

  // X-Ray wireframe silhouette for Replay Theater
  const xrayGroup = new THREE.Group();
  const xrayMat = new THREE.MeshBasicMaterial({
    color: accentHex,
    wireframe: true,
    transparent: true,
    opacity: 0.52,
    depthTest: false,
  });
  const xChest = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.68, 0.30), xrayMat);
  xChest.position.y = 1.24;
  const xHead = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), xrayMat);
  xHead.position.y = 1.68;
  xrayGroup.add(xChest, xHead);
  xrayGroup.visible = false;
  root.add(xrayGroup);

  const worldMuzzleFlash = new THREE.Mesh(
    new THREE.SphereGeometry(0.12, 6, 6),
    new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.92 }),
  );
  worldMuzzleFlash.visible = false;

  const tpl = AssetLibrary.getBotTemplateSync(variantSeed);
  if (tpl) {
    const model = SkeletonUtils.clone(tpl.scene);
    const normScale = 1.82 / Math.max(0.5, tpl.height);
    model.scale.setScalar(normScale);
    model.position.y = -tpl.footOffset * normScale;
    root.add(model);
    root.updateMatrixWorld(true);

    const ctVal = isCT ? 1.0 : 0.0;
    let clothUniforms: ReturnType<typeof applyClothShader> | undefined;
    model.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (obj instanceof THREE.SkinnedMesh) fitOperatorArms(obj);
        obj.castShadow = castShadow;
        obj.receiveShadow = true;
        obj.frustumCulled = false;
        const src = obj.material;
        if (src instanceof THREE.MeshStandardMaterial) {
          const clonedMat = src.clone();
          clonedMat.vertexColors = false;
          clothUniforms = applyClothShader(clonedMat, ctVal, 0.24);
          obj.material = clonedMat;
        }
      }
    });

    const bones = {
      hips: findBoneBySuffix(model, 'Hips'),
      spine: findBoneBySuffix(model, 'Spine'),
      spine1: findBoneBySuffix(model, 'Spine1'),
      spine2: findBoneBySuffix(model, 'Spine2'),
      head: findBoneBySuffix(model, 'Head'),
      leftArm: findBoneBySuffix(model, 'LeftArm'),
      leftForeArm: findBoneBySuffix(model, 'LeftForeArm'),
      leftHand: findBoneBySuffix(model, 'LeftHand'),
      rightArm: findBoneBySuffix(model, 'RightArm'),
      rightForeArm: findBoneBySuffix(model, 'RightForeArm'),
      rightHand: findBoneBySuffix(model, 'RightHand'),
      leftUpLeg: findBoneBySuffix(model, 'LeftUpLeg'),
      leftLeg: findBoneBySuffix(model, 'LeftLeg'),
      leftFoot: findBoneBySuffix(model, 'LeftFoot'),
      rightUpLeg: findBoneBySuffix(model, 'RightUpLeg'),
      rightLeg: findBoneBySuffix(model, 'RightLeg'),
      rightFoot: findBoneBySuffix(model, 'RightFoot'),
    };

    if (bones.head) attachOperatorKit(bones.head, 'head', isCT, castShadow);
    if (bones.spine2) attachOperatorKit(bones.spine2, 'torso', isCT, castShadow);
    const mixer = new THREE.AnimationMixer(model);
    const clipByName = (re: RegExp) => tpl.animations.find((c) => re.test(c.name));
    const idleClip = clipByName(/idle/i) ?? tpl.animations[0];
    const walkClip = clipByName(/walk/i) ?? idleClip;
    const runClip = clipByName(/run/i) ?? walkClip;

    const actions: NonNullable<CharacterRigV2['actions']> = {};
    if (idleClip) {
      actions.idle = mixer.clipAction(idleClip);
      actions.idle.play();
      actions.idle.weight = 1;
    }
    if (walkClip && walkClip !== idleClip) {
      actions.walk = mixer.clipAction(walkClip);
      actions.walk.play();
      actions.walk.weight = 0;
    }
    if (runClip && runClip !== idleClip && runClip !== walkClip) {
      actions.run = mixer.clipAction(runClip);
      actions.run.play();
      actions.run.weight = 0;
    }

    // The weapon is the aim reference. Wrists track it in metres, independent
    // of the centimetre-scale bones and the orientation of the imported hips.
    weaponMount.position.set(0.13, 1.40, -0.25);
    root.add(weaponMount);
    const curls: NonNullable<CharacterRigV2['curls']> = [];
    model.traverse(o => {
      if (!(o instanceof THREE.Bone)) return;
      const digit = /(Left|Right)Hand(Index|Middle|Ring|Pinky)([123])$/i.exec(o.name);
      if (!digit) return;
      const index = digit[1] === 'Right' && digit[2] === 'Index';
      curls.push({ bone: o, angle: index ? 0.28 : digit[3] === '2' ? 1.22 : 0.64 });
    });
    const overlays = [...Object.values(bones), ...curls.map(c => c.bone)]
      .filter((b): b is THREE.Bone => !!b)
      .map(bone => ({ bone, clip: bone.quaternion.clone(), position: bone.position.clone() }));

    worldMuzzleFlash.position.set(0, 0.04, -0.78);
    weaponMount.add(worldMuzzleFlash);

    return {
      root,
      pelvis,
      torso,
      headGroup,
      leftArm,
      rightArm,
      leftLeg,
      rightLeg,
      weaponMount,
      worldMuzzleFlash,
      xrayGroup,
      currentWeaponId: '',
      muzzleFlashTimer: 0,
      team,
      variantSeed,
      isGlb: true,
      contact,
      modelRoot: model,
      mixer,
      actions,
      bones,
      clothUniforms,
      baseY: model.position.y,
      overlays, curls,
    };
  }

  // Fallback temporary rig while GLB streams (~30ms initial boot)
  const fallbackMat = new THREE.MeshStandardMaterial({
    color: isCT ? 0x1e2c40 : 0x5c4b37,
    roughness: 0.78,
  });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.9, 4, 8), fallbackMat);
  body.position.y = 0.9;
  body.castShadow = true;
  root.add(pelvis, body);
  pelvis.add(torso, leftLeg, rightLeg);
  torso.add(headGroup, leftArm, rightArm, weaponMount);
  weaponMount.position.set(0.2, 0.45, -0.25);
  weaponMount.add(worldMuzzleFlash);

  return {
    root,
    pelvis,
    torso,
    headGroup,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    weaponMount,
    worldMuzzleFlash,
    xrayGroup,
    currentWeaponId: '',
    muzzleFlashTimer: 0,
    team,
    variantSeed,
    isGlb: false,
    contact,
  };
}

const supportReach: Record<string, number> = {
  cs2_ak47: -0.205, cs2_m4a4: -0.20, cs2_m4a1s: -0.20, cs2_awp: -0.246,
  cs2_galil: -0.20, cs2_aug: -0.15, cs2_famas: -0.14, cs2_sg553: -0.19,
  cs2_nova: -0.22, cs2_xm1014: -0.21, cs2_ssg08: -0.23,
  cs2_p90: -0.11, cs2_mp9: -0.07, cs2_mac10: -0.065,
};

export function updateCharacterRigV2(
  rig: CharacterRigV2,
  opts: {
    pos: Vec3;
    vel: Vec3;
    yaw: number;
    pitch: number;
    stance: StanceKind;
    weaponId: string;
    reloading: boolean;
    silencerDetached?: boolean;
    dt: number;
    xrayEnabled: boolean;
    hideSelf: boolean;
    grounded?: boolean;
    reloadProgress?: number;
    lighting?: CargoLight;
  },
): void {
  const { pos, vel, yaw, pitch, stance, weaponId, reloading, dt, xrayEnabled, hideSelf } = opts;

  const isCrouching = stance === 'crouching' || stance === 'air_crouching';
  const airLift = stance === 'air_crouching' ? CS2_PLAYER_DIMENSIONS.airCrouchLift : 0;
  const drop = isCrouching ? CS2_PLAYER_DIMENSIONS.standEyeHeight - CS2_PLAYER_DIMENSIONS.crouchEyeHeight : 0;
  rig.contact.mesh.visible = !airLift && (opts.grounded ?? Math.abs(vel.y) < 0.1);

  rig.root.position.set(pos.x, pos.y + airLift, pos.z);
  rig.root.rotation.y = yaw;
  rig.xrayGroup.visible = xrayEnabled && !hideSelf;
  rig.xrayGroup.position.y = -drop;
  if (rig.clothUniforms) {
    const { uFeetY, uBounce, uIncident } = rig.clothUniforms;
    uFeetY.value = pos.y + airLift;
    if (opts.lighting) opts.lighting.sample(pos, uBounce.value, uIncident.value);
    else uBounce.value.setRGB(0, 0, 0);
  }

  if (rig.isGlb && rig.mixer && rig.bones && !hideSelf) {
    // Three skips unchanged animation tracks. Restore their clean pose first
    // so paused replay frames never accumulate the additive pose.
    for (const layer of rig.overlays ?? []) {
      layer.bone.quaternion.copy(layer.clip);
      layer.bone.position.copy(layer.position);
    }
    const spd = lengthXZ(vel);
    const { idle, walk, run } = rig.actions ?? {};

    // Smooth velocity-driven Mixamo locomotion clip blending
    let wIdle = 1;
    let wWalk = 0;
    let wRun = 0;
    if (spd > 2.6 && run && !isCrouching) {
      wRun = clamp((spd - 2.6) / 1.8, 0, 1);
      wWalk = 1 - wRun;
      wIdle = 0;
      run.timeScale = clamp(spd / 4.3, 0.65, 1.5);
    } else if (spd > 0.25 && walk) {
      wWalk = clamp((spd - 0.25) / 1.5, 0, 1);
      wIdle = 1 - wWalk;
      walk.timeScale = clamp(spd / 1.55, 0.55, 1.6);
    }

    if (idle) idle.weight = wIdle;
    if (walk) walk.weight = wWalk;
    if (run) run.weight = wRun;

    rig.mixer.update(dt);

    for (const layer of rig.overlays ?? []) {
      layer.clip.copy(layer.bone.quaternion);
      layer.position.copy(layer.bone.position);
    }
    const b = rig.bones;
    // The GLB's hip Y axis points towards the stern in its rest transform.
    // Apply the height delta at the metre-scale root instead.
    if (rig.modelRoot) rig.modelRoot.position.y = (rig.baseY ?? 0) - drop;
    if (isCrouching) {
      if (b.leftUpLeg && b.leftLeg && b.leftFoot)
        foldLeg(rig.root, b.leftUpLeg, b.leftLeg, b.leftFoot, -1, drop);
      if (b.rightUpLeg && b.rightLeg && b.rightFoot)
        foldLeg(rig.root, b.rightUpLeg, b.rightLeg, b.rightFoot, 1, drop);
    }

    if (b.spine1) b.spine1.rotation.x += -pitch * 0.28;
    if (b.spine2) b.spine2.rotation.x += -pitch * 0.34;
    if (b.head) b.head.rotation.x += -pitch * 0.38;

    // Two-hand tactical weapon hold IK so weapon aims forward downrange in all animations
    if (
      b.rightArm &&
      b.rightForeArm &&
      b.rightHand &&
      b.leftArm &&
      b.leftForeArm &&
      b.leftHand
    ) {
      liftShoulder(b.rightArm);
      liftShoulder(b.leftArm);
      const reload = reloading ? Math.sin(Math.PI * (opts.reloadProgress ?? 0.5)) ** 2 : 0;
      const mount = rig.weaponMount;
      mount.position.set(0.111, 1.467 - drop, 0.0);
      mount.rotation.set(pitch - 0.26 * reload, 0, 0.4 * reload);
      mount.translateZ(-0.308);
      mount.getWorldQuaternion(_qHandTarget);

      _vRightTgt.set(0.036, -0.067, 0.117);
      mount.localToWorld(_vRightTgt);
      _vRightPole.set(0.64, -1, 0.12).applyQuaternion(rig.root.quaternion);
      solveLimb(b.rightArm, b.rightForeArm, b.rightHand, _vRightTgt, _vRightPole);
      orientBone(b.rightHand, _qWorld.copy(_qHandTarget).multiply(_gripRotation));

      const reach = supportReach[weaponId] ?? 0.016;
      _vLeftTgt.set(-0.064, -0.058 - reload * 0.12, reach + (-0.064 - reach) * reload);
      mount.localToWorld(_vLeftTgt);
      _vLeftPole.set(-0.43, -1, 0).applyQuaternion(rig.root.quaternion);
      solveLimb(b.leftArm, b.leftForeArm, b.leftHand, _vLeftTgt, _vLeftPole);
      orientBone(b.leftHand, _qWorld.copy(_qHandTarget).multiply(_supportRotation));
      for (const { bone, angle } of rig.curls ?? []) {
        bone.quaternion.setFromAxisAngle(_dir1.set(0, 0, 1), angle);
      }
    }
    if (b.leftFoot && b.rightFoot && rig.contact.mesh.visible) {
      b.leftFoot.updateWorldMatrix(true, true);
      b.rightFoot.updateWorldMatrix(true, true);
      rig.contact.update(rig.root, b.leftFoot, b.rightFoot);
    }
  } else if (!rig.isGlb) {
    rig.pelvis.position.y = isCrouching ? 0.62 : 0.9;
  }

  // Hot-swap 3P world weapon GLB whenever weaponId or silencer changes or GLB finishes loading
  const weaponKey = `${weaponId}_${opts.silencerDetached ? 'nosil' : 'sil'}`;
  const existingChild = rig.weaponMount.children.find((c) => c !== rig.worldMuzzleFlash);
  const needsUpgrade =
    rig.currentWeaponId !== weaponKey ||
    (AssetLibrary.getWeaponGlbSync(weaponId) !== null && !existingChild?.userData.isGlbWorldGun);

  if (needsUpgrade) {
    for (let i = rig.weaponMount.children.length - 1; i >= 0; i--) {
      const ch = rig.weaponMount.children[i];
      if (ch !== rig.worldMuzzleFlash) rig.weaponMount.remove(ch);
    }
    const wr = buildWeaponRig(weaponId, false, rig.team);
    if (wr.silencer && opts.silencerDetached) {
      wr.silencer.visible = false;
    }
    wr.root.userData.isGlbWorldGun = wr.isGlb;
    wr.root.updateMatrixWorld(true);
    wr.muzzleAnchor.getWorldPosition(rig.worldMuzzleFlash.position);
    rig.weaponMount.add(wr.root);
    rig.currentWeaponId = weaponKey;
  }

  if (rig.muzzleFlashTimer > 0) {
    rig.muzzleFlashTimer = Math.max(0, rig.muzzleFlashTimer - dt);
    rig.worldMuzzleFlash.visible = rig.muzzleFlashTimer > 0;
  } else {
    rig.worldMuzzleFlash.visible = false;
  }
}

// SkeletonUtils shares source geometry and maps. Only release the unique
// pose, cloth material and debug/flash resources belonging to this instance.
export function releaseCharacter(rig: CharacterRigV2) {
  rig.root.removeFromParent();
  rig.mixer?.stopAllAction();
  if (rig.modelRoot) rig.mixer?.uncacheRoot(rig.modelRoot);
  rig.root.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    if (o instanceof THREE.SkinnedMesh) o.skeleton.dispose();
    if (o.material.userData?.clothApplied) o.material.dispose();
    if (o.parent === rig.xrayGroup || o === rig.worldMuzzleFlash ||
        (!rig.isGlb && o.parent === rig.root && o !== rig.contact.mesh)) {
      o.geometry.dispose();
      if (o.parent !== rig.xrayGroup || o === rig.xrayGroup.children[0]) o.material.dispose();
    }
  });
  rig.contact.mesh.geometry.dispose();
}

interface ActiveRagdoll {
  rig: CharacterRigV2;
  life: number;
  axis: THREE.Vector3;
  facing: THREE.Quaternion;
  groundY: number;
}

export class RagdollPool {
  private ragdolls: ActiveRagdoll[] = [];

  spawnDeathCollapse(
    scene: THREE.Scene,
    team: TeamId,
    pos: Vec3,
    yaw: number,
    weaponId: string,
    impulseDir?: Vec3,
  ): void {
    if (this.ragdolls.length >= 10) {
      const oldest = this.ragdolls.shift()!;
      releaseCharacter(oldest.rig);
    }
    const rig = createCharacterRigV2(team, Math.floor((pos.x * 7 + pos.z * 13) & 3));
    updateCharacterRigV2(rig, {
      pos, yaw, pitch: 0, vel: { x: 0, y: 0, z: 0 }, stance: 'standing', weaponId,
      reloading: false, dt: 0, grounded: false, xrayEnabled: false, hideSelf: false,
    });
    scene.add(rig.root);

    // Rotate the upright pose in world space. Composing local Euler
    // rotations made the same impulse send different headings sideways.
    const axis = new THREE.Vector3(impulseDir?.z ?? 0, 0, -(impulseDir?.x ?? 0));
    if (axis.lengthSq() < 1e-6) axis.set(Math.cos(yaw), 0, -Math.sin(yaw));
    this.ragdolls.push({
      rig, life: 6, axis: axis.normalize(), facing: rig.root.quaternion.clone(), groundY: pos.y,
    });
  }

  update(scene: THREE.Scene, dt: number): void {
    for (let i = this.ragdolls.length - 1; i >= 0; i--) {
      const r = this.ragdolls[i];
      r.life -= dt;
      if (r.life <= 0) {
        releaseCharacter(r.rig);
        this.ragdolls.splice(i, 1);
        continue;
      }

      const duration = 0.48;
      const age = 6 - r.life;
      if (age - dt >= duration) continue;
      const t = clamp(age / duration, 0, 1);
      const angle = Math.PI * 0.5 * t * (0.35 + 0.65 * t);
      const body = r.rig.root;
      body.quaternion.setFromAxisAngle(r.axis, angle).multiply(r.facing);
      // Leave space for the vest and shoulders at full tilt.
      body.position.y = r.groundY + 0.215 * Math.sin(angle);
    }
  }

  clear(scene: THREE.Scene): void {
    for (const r of this.ragdolls) {
      releaseCharacter(r.rig);
    }
    this.ragdolls = [];
  }
}
