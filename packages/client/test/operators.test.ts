import { readFileSync } from 'node:fs';
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CS2_PLAYER_DIMENSIONS, getEyeHeight, lookDirFromAngles, type StanceKind } from '@duel/core';
import { MAP_CARGO_SHIP, PRESET_CS2_CARGO_SHIP } from '@duel/presets';
import { ChunkedWorld } from '@duel/world';
import { AssetLibrary, type LoadedBotTemplate } from '../src/engine/visuals/AssetLibrary';
import { CargoLight } from '../src/engine/visuals/CargoLight';
import {
  createCharacterRigV2, updateCharacterRigV2, releaseCharacter, RagdollPool, type CharacterRigV2,
} from '../src/engine/visuals/CharacterModels';

const models: LoadedBotTemplate[] = [];
beforeAll(async () => {
  // Load the real joints, inverse binds and animation tracks. No GPU or
  // image decoding is required to evaluate the deformed geometry.
  vi.stubGlobal('self', globalThis);
  vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1 }));
  vi.stubGlobal('document', {
    createElement: () => ({
      getContext: () => ({ createRadialGradient: () => ({ addColorStop() {} }), fillRect() {} }),
    }),
  });
  for (const name of ['bot_mask', 'bot_wrap_goggles']) {
    const file = new URL('../public/models/bots/' + name + '.glb', import.meta.url);
    const { scene, animations } = await new GLTFLoader().parseAsync(Uint8Array.from(readFileSync(file)).buffer, '');
    const box = new THREE.Box3().setFromObject(scene);
    models.push({ scene, animations, height: box.max.y - box.min.y, footOffset: box.min.y });
  }
  vi.spyOn(AssetLibrary, 'getBotTemplateSync').mockImplementation(i => models[i % 2]);
  vi.spyOn(AssetLibrary, 'getWeaponGlbSync').mockReturnValue(null);
});
afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const pos = { x: 4.51, y: 2.16, z: 10 };
function pose(rig: CharacterRigV2, stance: StanceKind, yaw = 0.87, pitch = 0, dt = 0) {
  updateCharacterRigV2(rig, {
    pos, stance, yaw, pitch, vel: { x: 0, y: 0, z: 0 }, weaponId: 'cs2_ak47',
    reloading: false, dt, xrayEnabled: false, hideSelf: false,
  });
  rig.root.updateMatrixWorld(true);
  const point = (bone: THREE.Bone) => rig.root.worldToLocal(bone.getWorldPosition(new THREE.Vector3()));
  const bones = rig.bones!;
  return {
    head: point(bones.head!), hips: point(bones.hips!), foot: point(bones.leftFoot!),
    rear: point(bones.rightFoot!), wrist: point(bones.leftHand!),
  };
}

describe('operator silhouettes and foot contact', () => {
  it.each([0, 1])('folds the knees without pushing the hips back on model %i', variant => {
    const rig = createCharacterRigV2(variant ? 'CT' : 'T', variant);
    const standing = pose(rig, 'standing', 0.6, 0, 0.125);
    const crouch = pose(rig, 'crouching', 0.6);
    const delta = getEyeHeight('standing') - getEyeHeight('crouching');
    expect(standing.head.y - crouch.head.y).toBeCloseTo(delta, 5);
    expect(rig.xrayGroup.position.y).toBeCloseTo(-delta, 5);
    expect(standing.hips.z).toBeCloseTo(crouch.hips.z, 5);
    expect(standing.foot.y).toBeCloseTo(crouch.foot.y, 4);
    expect(standing.rear.y).toBeCloseTo(crouch.rear.y, 4);
    expect(rig.contact.mesh.visible).toBe(true);
    const mesh = rig.modelRoot!.getObjectByProperty('isSkinnedMesh', true)!;
    const bounds = new THREE.Box3().setFromObject(mesh, true);
    expect(Math.abs(bounds.min.y - pos.y)).toBeLessThan(0.045);
    expect(bounds.max.y - pos.y).toBeLessThan(CS2_PLAYER_DIMENSIONS.crouchHeight + 0.025);
    expect(bounds.max.y - pos.y).toBeGreaterThan(getEyeHeight('crouching'));
    const air = pose(rig, 'air_crouching', 0.6);
    expect(air.head.y + rig.root.position.y - pos.y).toBeCloseTo(standing.head.y, 5);
    expect(rig.contact.mesh.visible).toBe(false);
    releaseCharacter(rig);
  });

  it('keeps the same pose across repeated paused replay renders', () => {
    const rig = createCharacterRigV2('T');
    const first = pose(rig, 'crouching', -1.02, 0.38, 0.2);
    for (let i = 0; i < 60; i++) pose(rig, 'crouching', -1.02, 0.38);
    const last = pose(rig, 'crouching', -1.02, 0.38);
    for (const key of Object.keys(first) as (keyof typeof first)[]) {
      expect(first[key].distanceTo(last[key])).toBeLessThan(1e-5);
    }
    releaseCharacter(rig);
  });

  it.each([0, 1.2, -2.8])('aims independently of the hand bind axes at yaw %f', yaw => {
    const rig = createCharacterRigV2('CT', 1);
    for (const pitch of [-0.6, 0, 0.4]) {
      pose(rig, 'standing', yaw, pitch);
      const dir = new THREE.Vector3(0, 0, -1).transformDirection(rig.weaponMount.matrixWorld);
      expect(dir.distanceTo(lookDirFromAngles(yaw, pitch))).toBeLessThan(1e-5);
    }
    releaseCharacter(rig);
  });

  it('falls along the world impulse and removes the body after six seconds', () => {
    const scene = new THREE.Scene();
    const pool = new RagdollPool();
    for (const yaw of [0, 1.5, -2]) {
      pool.spawnDeathCollapse(scene, 'T', pos, yaw, 'cs2_ak47', { x: -3, y: 0, z: 4 });
    }
    pool.update(scene, 0.3);
    pool.update(scene, 0.2);
    for (const body of scene.children) {
      const direction = new THREE.Vector3(0, 1, 0).applyQuaternion(body.quaternion);
      expect(direction.distanceTo(new THREE.Vector3(-0.6, 0, 0.8))).toBeLessThan(1e-5);
      expect(body.position.y).toBeGreaterThan(pos.y);
      expect(body.getObjectByName('BootContact')?.visible).toBe(false);
    }
    pool.update(scene, 5.6);
    expect(scene.children).toHaveLength(0);
  });

  it('does not mutate the template or discard shared gear on a player swap', () => {
    const source = models[0].scene.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh;
    const before = source.skeleton.boneInverses.map(x => x.clone());
    const a = createCharacterRigV2('T');
    const b = createCharacterRigV2('T');
    const chest = a.root.getObjectByName('torso-t') as THREE.Mesh;
    const sibling = b.root.getObjectByName('torso-t') as THREE.Mesh;
    expect(chest.geometry).toBe(sibling.geometry);
    const shared = vi.spyOn(chest.geometry, 'dispose');
    const contact = vi.spyOn(a.contact.mesh.geometry, 'dispose');
    const skin = a.modelRoot!.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh;
    const dispose = vi.spyOn(skin.skeleton, 'dispose');
    releaseCharacter(a);
    expect(contact).toHaveBeenCalledOnce();
    expect(dispose).toHaveBeenCalledOnce();
    expect(shared).not.toHaveBeenCalled();
    expect(source.skeleton.boneInverses).toEqual(before);
    releaseCharacter(b);
  });
});

it.each([0.8, 1, 1.5])('places the tunnel light below the mirrored roof at scale %f', scale => {
  const config = structuredClone(PRESET_CS2_CARGO_SHIP.map);
  config.layout.mapScale = scale;
  config.selection.mirrorFlip = 'on';
  const boxes = new ChunkedWorld(MAP_CARGO_SHIP, config).getRenderBoxes();
  const light = new CargoLight(boxes);
  const color = new THREE.Color(), direction = new THREE.Vector3();
  const x = 6.8 * scale;
  light.sample({ x, y: 0, z: 0 }, color, direction);
  expect(color.b).toBeCloseTo(1);
  expect(direction.y).toBeCloseTo(1);
  light.sample({ x, y: 2.8 * scale, z: 0 }, color, direction);
  expect(color.b).toBeLessThan(0.5);
});
