import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { clamp, lengthXZ, type StanceKind, type TeamId, type Vec3 } from '@duel/core';
import { AssetLibrary } from './AssetLibrary';
import { createContactAoMaterial } from './PbrTextures';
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
  clothUniforms?: { uFeetY: { value: number }; uCT: { value: number } };
  hipsRestY?: number;
  ikInitialized?: boolean;
  rightShoulderRestQ?: THREE.Quaternion;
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
): { uFeetY: { value: number }; uCT: { value: number } } {
  const uniforms = {
    uFeetY: { value: 0 },
    uCT: { value: ct },
  };
  if (material.userData.clothApplied) {
    return uniforms;
  }
  material.userData.clothApplied = true;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uCT = uniforms.uCT;
    shader.uniforms.uDust = { value: dust };
    shader.uniforms.uFeetY = uniforms.uFeetY;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uFeetY;\nvarying vec3 vClothP;\nvarying float vClothH;')
      .replace(
        '#include <skinning_vertex>',
        '#include <skinning_vertex>\nvClothP = transformed;\nvClothH = (modelMatrix * vec4(transformed, 1.0)).y - uFeetY;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uCT;
        uniform float uDust;
        varying vec3 vClothP;
        varying float vClothH;`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          vec3 cb = diffuseColor.rgb;
          float clum = dot(cb, vec3(0.2126, 0.7152, 0.0722));
          float skin = smoothstep(0.62, 0.50, cb.g / max(cb.r, 1e-4)) * smoothstep(0.02, 0.05, cb.r);
          vec3 ctc = clum * mix(vec3(0.95, 1.15, 1.62), vec3(0.92, 1.00, 1.14), smoothstep(0.015, 0.14, clum));
          ctc = max(ctc, vec3(0.008, 0.011, 0.018));
          diffuseColor.rgb = mix(cb, ctc, uCT * (1.0 - skin));
          float d = (1.0 - smoothstep(0.0, 1.0, vClothH / 0.85)) * uDust;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.26, 0.24, 0.21), clamp(d * 0.4, 0.0, 0.32));
        }`,
      );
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
const _eHandEuler = new THREE.Euler(0, 0, 0, 'YXZ');

function solve2BoneArm(
  _root: THREE.Object3D,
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

  fore.updateWorldMatrix(false, true);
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
  const aoDisc = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.92), createContactAoMaterial());
  aoDisc.rotation.x = -Math.PI / 2;
  aoDisc.position.y = 0.014;
  root.add(aoDisc);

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

    const ctVal = isCT ? 1.0 : 0.0;
    let clothUniforms: { uFeetY: { value: number }; uCT: { value: number } } | undefined;
    model.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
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

    // Mount weapon directly in root/body-chest shoulder anchor OR compensated hand socket
    // Compensating Mixamo cm-scale bone cleanly into meter units:
    root.updateMatrixWorld(true);
    if (bones.rightHand) {
      const ws = new THREE.Vector3();
      bones.rightHand.getWorldScale(ws);
      const invHandScale = 1.0 / Math.max(0.0005, ws.x);
      const handMeterFrame = new THREE.Group();
      handMeterFrame.scale.setScalar(invHandScale);
      // Orient weapon along -Z ahead of right wrist in Mixamo hand coordinate space
      weaponMount.position.set(-0.02, 0.08, 0.04);
      weaponMount.rotation.set(Math.PI / 2, 0, 0);
      handMeterFrame.add(weaponMount);
      bones.rightHand.add(handMeterFrame);
    } else {
      weaponMount.position.set(0.20, 1.38, -0.34);
      root.add(weaponMount);
    }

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
      modelRoot: model,
      mixer,
      actions,
      bones,
      clothUniforms,
      hipsRestY: bones.hips ? bones.hips.position.y : 100,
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
  };
}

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
  },
): void {
  const { pos, vel, yaw, pitch, stance, weaponId, reloading, dt, xrayEnabled, hideSelf } = opts;

  const isCrouching = stance === 'crouching' || stance === 'air_crouching';
  const airLift = stance === 'air_crouching' ? 0.457 : 0;

  rig.root.position.set(pos.x, pos.y + airLift, pos.z);
  rig.root.rotation.y = yaw;
  rig.xrayGroup.visible = xrayEnabled && !hideSelf;
  if (rig.clothUniforms) {
    rig.clothUniforms.uFeetY.value = pos.y + airLift;
  }

  if (rig.isGlb && rig.mixer && rig.bones && !hideSelf) {
    const spd = lengthXZ(vel);
    const { idle, walk, run } = rig.actions ?? {};

    // Smooth velocity-driven Mixamo locomotion clip blending
    let wIdle = 1;
    let wWalk = 0;
    let wRun = 0;
    if (spd > 3.2 && run) {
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

    // Layer CS2 crouch fold & spine/head aim pitch cleanly over animation clip
    const b = rig.bones;
    if (b.hips && rig.hipsRestY !== undefined) {
      b.hips.position.y = rig.hipsRestY - (isCrouching ? 36 : 0);
    }
    if (isCrouching) {
      if (b.leftUpLeg) b.leftUpLeg.rotation.x += 1.05;
      if (b.leftLeg) b.leftLeg.rotation.x -= 1.80;
      if (b.leftFoot) b.leftFoot.rotation.x += 0.72;
      if (b.rightUpLeg) b.rightUpLeg.rotation.x += 0.92;
      if (b.rightLeg) b.rightLeg.rotation.x -= 1.68;
      if (b.rightFoot) b.rightFoot.rotation.x += 0.72;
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
      const cy = Math.cos(yaw);
      const sy = Math.sin(yaw);
      const setLocalToWorld = (out: THREE.Vector3, lx: number, ly: number, lz: number) =>
        out.set(
          pos.x + lx * cy + lz * sy,
          pos.y + airLift + ly - (isCrouching ? 0.36 : 0),
          pos.z - lx * sy + lz * cy,
        );

      const aimDropY = 1.38 + Math.sin(pitch) * 0.24 - (reloading ? 0.14 : 0);
      setLocalToWorld(_vRightTgt, 0.18, aimDropY, -0.34);
      _vRightPole.set(0.72 * cy - 0.1 * sy, -0.85, -0.72 * sy - 0.1 * cy).normalize();
      solve2BoneArm(rig.root, b.rightArm, b.rightForeArm, b.rightHand, _vRightTgt, _vRightPole);

      setLocalToWorld(_vLeftTgt, reloading ? 0.08 : -0.02, aimDropY - (reloading ? 0.08 : 0.02), reloading ? -0.38 : -0.56);
      _vLeftPole.set(-0.62 * cy - 0.1 * sy, -0.88, 0.62 * sy - 0.1 * cy).normalize();
      solve2BoneArm(rig.root, b.leftArm, b.leftForeArm, b.leftHand, _vLeftTgt, _vLeftPole);

      // Lock rightHand world orientation cleanly so held gun aims parallel to forward (-Z) + aim pitch
      b.rightHand.parent?.updateWorldMatrix(true, false);
      if (b.rightHand.parent) {
        b.rightHand.parent.getWorldQuaternion(_qHandParent);
        _eHandEuler.set(pitch - Math.PI / 2, yaw, 0, 'YXZ');
        _qHandTarget.setFromEuler(_eHandEuler);
        b.rightHand.quaternion.copy(_qHandParent.invert().multiply(_qHandTarget));
      }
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

interface ActiveRagdoll {
  rig: CharacterRigV2;
  life: number;
  fallDirX: number;
  fallDirZ: number;
  fallAngle: number;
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
      scene.remove(oldest.rig.root);
    }
    const rig = createCharacterRigV2(team, Math.floor((pos.x * 7 + pos.z * 13) & 3));
    rig.root.position.set(pos.x, pos.y, pos.z);
    rig.root.rotation.y = yaw;
    const wr = buildWeaponRig(weaponId, false, team);
    rig.weaponMount.add(wr.root);
    scene.add(rig.root);

    const dx = impulseDir?.x ?? Math.sin(yaw);
    const dz = impulseDir?.z ?? Math.cos(yaw);
    this.ragdolls.push({
      rig,
      life: 6.0,
      fallDirX: dx,
      fallDirZ: dz,
      fallAngle: 0,
    });
  }

  update(scene: THREE.Scene, dt: number): void {
    for (let i = this.ragdolls.length - 1; i >= 0; i--) {
      const r = this.ragdolls[i];
      r.life -= dt;
      if (r.life <= 0) {
        scene.remove(r.rig.root);
        this.ragdolls.splice(i, 1);
        continue;
      }

      if (r.fallAngle < Math.PI * 0.48) {
        r.fallAngle = Math.min(Math.PI * 0.48, r.fallAngle + dt * 4.8);
        const drop = (r.fallAngle / (Math.PI * 0.48)) * 0.72;
        r.rig.root.rotation.x = r.fallAngle * (r.fallDirZ >= 0 ? 1 : -1);
        r.rig.root.rotation.z = r.fallAngle * 0.28 * (r.fallDirX >= 0 ? -1 : 1);
        r.rig.pelvis.position.y = Math.max(0.18, 0.9 - drop);
      }
    }
  }

  clear(scene: THREE.Scene): void {
    for (const r of this.ragdolls) {
      scene.remove(r.rig.root);
    }
    this.ragdolls = [];
  }
}
