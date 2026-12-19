// Vite development entry only. Render on request so a single shot stays
// reproducible, including when the URL is shared or the tab is resized.
import { DefaultLoadingManager } from 'three';
import { ChunkedWorld } from '@duel/world';
import { MAP_CARGO_SHIP, PRESET_CS2_CARGO_SHIP as ruleset } from '@duel/presets';
import { WEAPON_INSPECT_SECONDS, weaponRegistry } from '@duel/weapons';
import { FpsRenderer, type RenderPlayerInput } from '../src/engine/Renderer';
import { AssetLibrary } from '../src/engine/visuals/AssetLibrary';

const poses: Record<string, number[]> = {
  stern: [0, 1.62, 23, 0, -0.04],
  lane: [3.6, 1.62, 13.8, 0.27, -0.03],
  walk: [-12.4, 3.78, -12, -2.57, -0.10],
  inside: [-6.65, 1.65, 4, 0, -0.03],
  door: [-3.9, 1.62, 8.4, 0.45, 0.07],
  bow: [1, 1.62, -23, 3.14, 0],
  plates: [0, 1.62, 23, 0, -0.53],
  crew: [0, 1.45, 23, 0, -0.19],
  crouch: [0, 1.32, 23, 0, -0.16],
  lit: [-6.65, 1.65, 4, 0, -0.19],
};

const actors: Record<string, [number, number, number][]> = {
  crew: [[-0.79, 20.6, Math.PI], [0.79, 20.6, Math.PI / 2]],
  crouch: [[-0.79, 20.6, -2.2], [0.79, 20.6, 0.85]],
  lit: [[-6.6, 1.25, -Math.PI]],
};
function operators(view: string): RenderPlayerInput[] {
  return (actors[view] ?? []).map(([x, z, yaw], id) => ({
    id, name: id ? 'CT' : 'T', team: id ? 'CT' : 'T', alive: true,
    pos: { x, y: 0, z }, vel: { x: 0, y: 0, z: 0 }, yaw, pitch: 0, cameraRollDeg: 0,
    stance: view === 'crouch' ? 'crouching' : 'standing',
    weaponId: id ? 'cs2_m4a4' : 'cs2_ak47', scopeLevel: 0, reloadRemaining: 0,
  }));
}

const form = document.querySelector('form')!;
const canvas = document.querySelector('canvas')!;
const save = document.querySelector('button')!;
const status = document.querySelector<HTMLOutputElement>('#status')!;
const select = (name: string) => form.elements.namedItem(name) as HTMLSelectElement;
for (const weapon of weaponRegistry.listAll()) {
  select('weapon').add(new Option(weapon.id.replace(/^cs2_/, '').toUpperCase(), weapon.id));
}
select('weapon').value = 'cs2_ak47';
const params = new URLSearchParams(location.search);
for (const el of form.querySelectorAll<HTMLSelectElement | HTMLInputElement>('[name]')) {
  const value = params.get(el.name);
  if (value === null) continue;
  if (el instanceof HTMLInputElement || [...el.options].some(o => o.value === value)) el.value = value;
}
const world = new ChunkedWorld(MAP_CARGO_SHIP, ruleset.map);
let pending = 0;
DefaultLoadingManager.onLoad = requestDraw;
const renderer = new FpsRenderer(canvas);
function draw() {
  const query = new URLSearchParams();
  new FormData(form).forEach((v, k) => query.set(k, String(v)));
  history.replaceState(null, '', '?' + query);
  const view = select('view').value;
  const [x, y, z, yaw, pitch] = poses[view];
  const players = operators(view);
  for (const field of ['weapon', 'team', 'motion', 'phase']) {
    select(field).closest('label')!.hidden = players.length > 0;
  }
  const weaponId = select('weapon').value;
  const team = select('team').value === 'T' ? 'T' : 'CT';
  const motion = select('motion').value;
  const remaining = 1 - Number(query.get('phase')) / 100;
  document.querySelector('#value')!.textContent = query.get('phase') + '%';
  const reloading = motion === 'reload' && remaining > 0;
  renderer.applyVisualPack('tactical_pbr', select('sky').value);
  renderer.renderFrame({
    world, ruleset, dt: 0, players, grenades: [], smokes: [], fires: [],
    cameraPose: {
      position: { x, y, z }, yaw, pitch, rollDeg: 0, hidePlayerId: null,
      fovDeg: 96, showViewmodel: players.length === 0, viewmodelWeaponId: weaponId,
      viewmodelSpeed: 0, viewmodelReloading: reloading, aimPunchPitchDeg: 0, aimPunchYawDeg: 0,
      viewmodelAnim: {
        weaponId, team, speed: 0, onGround: true, velY: 0, stance: 'standing',
        aimDeltaX: 0, aimDeltaY: 0, reloading, reloadRemaining: remaining, reloadTotal: 1,
        deployRemaining: motion === 'draw' ? remaining : 0, deployTotal: 1,
        inspectRemaining: motion === 'inspect' ? remaining * WEAPON_INSPECT_SECONDS : 0,
        silencerDetached: false, meleeSwingCount: 0, lastMeleeHeavy: false, grenadePinPulled: false,
        grenadeThrowAnim: 0, shotCount: 0,
      },
    },
  });
  save.disabled = players.length
    ? players.some(p => !AssetLibrary.getBotTemplateSync(p.id) || !AssetLibrary.getWeaponGlbSync(p.weaponId))
    : !AssetLibrary.getWeaponGlbSync(weaponId);
  status.value = save.disabled ? '正在载入模型…' :
    [canvas.width + ' × ' + canvas.height, '96°', renderer.isSoftwareWebGL() ? '软件渲染' : 'WebGL'].join('　/　');
}

function requestDraw() {
  cancelAnimationFrame(pending);
  pending = requestAnimationFrame(draw);
}
form.addEventListener('input', requestDraw);
save.addEventListener('click', () => {
  draw();
  if (save.disabled) return;
  const link = document.createElement('a');
  link.download = ['petrel', ...new URLSearchParams(location.search).values()].join('-') + '.png';
  link.href = canvas.toDataURL();
  link.click();
});
window.addEventListener('resize', () => { renderer.resize(); requestDraw(); });
AssetLibrary.onAssetsReady(requestDraw);
