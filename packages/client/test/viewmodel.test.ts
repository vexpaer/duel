import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { WEAPON_INSPECT_SECONDS } from '@duel/weapons';
import { MAP_CARGO_SHIP, PRESET_CS2_CARGO_SHIP } from '@duel/presets';
import { ChunkedWorld } from '@duel/world';
import type { ViewmodelAnimInput } from '../src/engine/Renderer';
import { AssetLibrary } from '../src/engine/visuals/AssetLibrary';
import { buildWeaponRig } from '../src/engine/visuals/WeaponModels';
import { ViewmodelAnimator } from '../src/engine/visuals/ViewmodelAnimator';
import { ViewmodelLight } from '../src/engine/visuals/ViewmodelLight';

const models = new Map<string, THREE.Group>();
beforeAll(async () => {
  const bytes = readFileSync(new URL('../public/models/weapons/cs2_weapons_pack.glb', import.meta.url));
  const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  for (const child of scene.children) {
    if (!child.name.startsWith('WEAPON_')) continue;
    models.set(child.name.slice(7), new THREE.Group().add(...child.children.slice()));
  }
  vi.spyOn(AssetLibrary, 'getWeaponGlbSync').mockImplementation(id => models.get(id) ?? null);
  // Run the real material dressing code. Only stub the canvas pixel sink.
  vi.stubGlobal('document', {
    createElement: () => ({
      getContext: () => ({
        createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        putImageData: () => {},
      }),
    }),
  });
});

afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function animation(weaponId: string) {
  const rig = buildWeaponRig(weaponId, true);
  const animator = new ViewmodelAnimator();
  const pivot = new THREE.Group().add(rig.root);
  const base: ViewmodelAnimInput = {
    weaponId, team: 'CT', stance: 'standing', speed: 0, onGround: true, velY: 0,
    aimDeltaX: 0, aimDeltaY: 0, reloading: false, reloadRemaining: 0, reloadTotal: 2,
    deployRemaining: 0, deployTotal: 1, inspectRemaining: 0, silencerDetached: false,
    meleeSwingCount: 0, lastMeleeHeavy: false, grenadePinPulled: false,
    grenadeThrowAnim: 0, shotCount: 0,
  };
  function frame(values: Partial<ViewmodelAnimInput> = {}, dt = 1 / 60) {
    animator.update(pivot, rig, { ...base, ...values }, dt);
    return [...pivot.position.toArray(), ...pivot.quaternion.toArray()];
  }
  return { rig, frame, pivot };
}

describe('weapon pack bindings', () => {
  it('binds the shipped Blender duplicates and removes every world-space hand', () => {
    expect(models.size).toBe(27);
    for (const [id, template] of models) {
      const fp = buildWeaponRig(id, true);
      const world = buildWeaponRig(id, false);
      expect(fp.isGlb, id).toBe(true);
      for (const [name, node] of Object.entries({
        Mag: fp.magazine, Muzzle: fp.muzzleAnchor, Eject: fp.ejectAnchor,
        Bolt: fp.boltOrSlide, bolt_knob: fp.boltOrSlide, Pump: fp.pumpForend,
        Silencer: fp.silencer, Pin: fp.grenadePin,
      })) {
        const part = template.children.find(c => c.name.startsWith(name));
        if (part) expect(node?.name, id).toBe(part.name);
      }
      if (fp.isTwoHanded) expect(fp.leftArmGroup?.getObjectByName('SupportGlove'), id).toBeDefined();
      world.root.traverse(obj => expect(obj.name, id).not.toMatch(/^(Hand|Arm)[LR]|Glove|Sleeve/));
      fp.root.traverse(obj => {
        if (!(obj instanceof THREE.Mesh) || !/Glove|Sleeve|ViewmodelTrim/.test(obj.name)) return;
        for (const attr of Object.values(obj.geometry.attributes) as THREE.BufferAttribute[]) {
          expect(attr.array.every(Number.isFinite), id).toBe(true);
        }
      });
    }
  });

  it('keeps shared resources alive while releasing only per-rig materials', () => {
    const fp = buildWeaponRig('cs2_ak47', true, 'T', new THREE.Texture());
    const sleeve = fp.root.getObjectByName('SupportSleeve') as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
    const shared = vi.fn();
    sleeve.material.addEventListener('dispose', shared);
    const owned = vi.fn();
    const scale = new Map<THREE.MeshStandardMaterial, number>();
    fp.root.traverse(o => {
      if (o instanceof THREE.Mesh && o.material.envMap) {
        scale.set(o.material, o.material.envMapIntensity);
        o.material.addEventListener('dispose', owned);
      }
    });
    expect(scale.size).toBeGreaterThan(0);
    const rotation = new THREE.Euler(0.1, 1.1, 0);
    fp.surface!.updateEnvironment(rotation, 0.5);
    fp.surface!.updateEnvironment(rotation, 0.5);
    for (const [m, intensity] of scale) {
      expect(m.envMapIntensity).toBeCloseTo(0.5 * intensity);
      expect(m.envMapRotation.equals(rotation)).toBe(true);
    }
    fp.surface!.dispose();
    expect(owned).toHaveBeenCalledTimes(scale.size);
    expect(shared).not.toHaveBeenCalled();
  });
});

describe('first-person animation', () => {
  it('starts inspection at rest and returns without drifting', () => {
    const { frame } = animation('cs2_ak47');
    const rest = frame();
    const start = frame({ inspectRemaining: WEAPON_INSPECT_SECONDS });
    start.forEach((value, i) => expect(value).toBeCloseTo(rest[i], 10));
    expect(frame({ inspectRemaining: WEAPON_INSPECT_SECONDS / 2 })).not.toEqual(rest);
    expect(frame()).toEqual(rest);
  });

  it.each(['cs2_ak47', 'cs2_p90', 'cs2_glock', 'cs2_m4a4'])('keeps %s hand and magazine together across insertion', id => {
    const { rig, frame } = animation(id);
    const rest = frame();
    const hand = rig.leftArmGroup!.position;
    const mag = rig.magazine!.position;
    const initialHand = hand.clone();
    const initialMag = mag.clone();
    const reload = (p: number) => frame({ reloading: true, reloadRemaining: 2 * (1 - p) });
    reload(0.21);
    const delta = hand.clone().sub(mag);
    let last = mag.clone();
    for (let i = 22; i <= 65; i++) {
      reload(i / 100);
      expect(hand.clone().sub(mag).distanceTo(delta)).toBeLessThan(1e-6);
      expect(mag.distanceTo(last)).toBeLessThan(0.03);
      last = mag.clone();
      if (i === 40) expect(mag.distanceTo(initialMag)).toBeGreaterThan(0.18);
    }
    expect(frame()).toEqual(rest);
    expect(hand.equals(initialHand)).toBe(true);
    expect(mag.equals(initialMag)).toBe(true);
    // Jump straight to the same point as a replay seek.
    const direct = reload(0.4);
    reload(0.75);
    expect(reload(0.4)).toEqual(direct);
  });

  it('cycles the pump and support hand together after a shot', () => {
    const { rig, frame } = animation('cs2_nova');
    frame();
    const pump = rig.pumpForend!.position, hand = rig.leftArmGroup!.position;
    const z = pump.z, offset = hand.z - pump.z;
    for (let i = 0; i < 17; i++) frame({ shotCount: 1 });
    expect(pump.z - z).toBeGreaterThan(0.05);
    expect(hand.z - pump.z).toBeCloseTo(offset);
    for (let i = 0; i < 17; i++) frame({ shotCount: 1 });
    expect(pump.z).toBe(z);
  });

  it('synchronizes the shell cycle with game time', () => {
    const { frame } = animation('cs2_nova');
    const rest = frame();
    const mid = frame({ reloading: true, reloadRemaining: 1 });
    expect(mid).not.toEqual(rest);
    expect(frame({ reloading: true, reloadRemaining: 2 })).toEqual(rest);
    expect(frame({ reloading: true, reloadRemaining: 1 })).toEqual(mid);
  });

  it('ignores historical shots on first bind and counter reset', () => {
    const { frame, rig, pivot } = animation('cs2_m4a4');
    const rest = frame({ shotCount: 18 });
    expect(pivot.position.toArray()).toEqual(rig.viewOffset);
    expect(frame()).toEqual(rest);
    expect(frame({ shotCount: 1 })).not.toEqual(rest);
  });

  it('matches sway at 30 and 120 Hz with equal angular velocity', () => {
    function pan(fps: number) {
      const { frame, pivot } = animation('cs2_m4a4');
      for (let i = 0; i < fps; i++) frame({ aimDeltaX: 1 / fps, aimDeltaY: 0.5 / fps }, 1 / fps);
      return pivot;
    }
    const a = pan(30), b = pan(120);
    expect(a.position.distanceTo(b.position)).toBeLessThan(1e-6);
    expect(a.quaternion.angleTo(b.quaternion)).toBeLessThan(1e-6);
  });

  it('samples falling velocity before physics cancels it', () => {
    function land(velY: number) {
      const { frame, pivot } = animation('cs2_ak47');
      frame({ onGround: false, velY });
      frame();
      return pivot.position.y;
    }
    expect(land(-8)).toBeLessThan(land(-2));
  });
});

it('attenuates sun under the Cargo Ship roof and resets on camera cuts', () => {
  const world = new ChunkedWorld(MAP_CARGO_SHIP, PRESET_CS2_CARGO_SHIP.map);
  const sun = new THREE.Vector3(0.62, 0.69, 0.32).normalize();
  const light = new ViewmodelLight();
  const eye = new THREE.Vector3(0, 1.62, 23);
  const sample = () => light.sample(world, eye, new THREE.Quaternion(), sun, 1 / 60);
  expect(sample()).toBe(1);
  eye.set(-6.65, 1.65, 4);
  expect(sample()).toBe(0);
  eye.set(0, 1.62, 23);
  expect(sample()).toBe(1);
  const ray = vi.spyOn(world, 'raycast');
  ray.mockReturnValue({ ...world.raycast(eye, sun, 24), hit: true, material: 'metal' });
  ray.mockClear();
  sample();
  const fade = sample();
  expect(fade).toBeGreaterThan(0);
  expect(fade).toBeLessThan(1);
  expect(ray).toHaveBeenCalledTimes(1);
});
