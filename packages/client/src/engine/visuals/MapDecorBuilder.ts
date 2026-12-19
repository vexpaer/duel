import * as THREE from 'three';
import { buildShipSigns, weatherSteel } from './CargoPaint';
import { buildCargoHarbor } from './CargoHarbor';
import type { IWorldQuery } from '@duel/core';
import { AssetLibrary, type PropAssetName } from './AssetLibrary';
import { createContactAoMaterial, getConcreteMaterial } from './PbrTextures';

export interface MapDecorHandle {
  group: THREE.Group;
  update: (dt: number) => void;
  dispose: () => void;
}

const OCEAN_VERT = /* glsl */ `
varying vec3 vWorldPos;
varying vec2 vHarbor;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vHarbor = position.xz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const OCEAN_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uHorizon;
varying vec3 vWorldPos;
varying vec2 vHarbor;

float waveHeight(vec2 p) {
  float w = 0.0;
  w += sin(p.x * 0.42 + uTime * 1.45 + p.y * 0.18) * 0.5;
  w += cos(p.y * 0.58 - uTime * 1.18 + p.x * 0.24) * 0.35;
  w += sin((p.x - p.y) * 0.95 + uTime * 2.1) * 0.18;
  w += cos((p.x + p.y) * 1.65 - uTime * 2.55) * 0.08;
  return w;
}

void main() {
  vec2 p = vHarbor;
  float eps = 0.18;
  float h0 = waveHeight(p);
  float hx = waveHeight(p + vec2(eps, 0.0));
  float hz = waveHeight(p + vec2(0.0, eps));
  vec3 n = normalize(vec3((h0 - hx) * 1.35, 1.0, (h0 - hz) * 1.35));

  // Crosswind chop and short ripples dissolve toward the horizon.
  float nearWater = 1. - smoothstep(22., 80., distance(vWorldPos, cameraPosition));
  vec2 swell = p + vec2(h0, hx) * 0.48;
  vec2 chop = sin(swell * vec2(8.7, 6.1) + uTime * 2.9) +
              cos(swell.yx * vec2(13.9, 19.6) - uTime * 3.7);
  n.xz += nearWater * chop * 0.079;
  n = normalize(n);
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  float fresnel = pow(1.0 - max(dot(viewDir, n), 0.0), 3.6);

  vec3 deepWater = vec3(0.035, 0.15, 0.24);
  vec3 shallowTeal = vec3(0.075, 0.28, 0.38);
  vec3 waterCol = mix(deepWater, shallowTeal, clamp(h0 * 0.35 + 0.5, 0.0, 1.0));
  waterCol = mix(waterCol, uHorizon * 0.88, fresnel * 0.68);

  vec3 halfVec = normalize(normalize(uSunDir) + viewDir);
  float spec = pow(max(dot(n, halfVec), 0.0), 170.0);
  waterCol += uSunColor * spec * 1.5;

  float pier = smoothstep(19.2, 24.5, abs(p.x) + h0 + chop.x * 0.25);
  waterCol *= 1. - pier * 0.48 * (1. - smoothstep(74., 78., abs(p.y)));
  float hullEdgeX = max(abs(p.x) - 15.1, 0.0);
  float hullEdgeZ = max(abs(p.y) - 34.5, 0.0);
  float hullDist = length(vec2(hullEdgeX, hullEdgeZ));
  float foam = (1.0 - smoothstep(0.0, 2.4, hullDist)) * (0.55 + 0.45 * sin(p.y * 1.4 - uTime * 3.0));
  waterCol = mix(waterCol, vec3(0.86, 0.93, 0.97), clamp(foam * (0.33 + chop.y * 0.14), 0.0, 0.62));

  float distFade = smoothstep(55.0, 235.0, length(vWorldPos.xz));
  waterCol = mix(waterCol, uHorizon, distFade * 0.88);

  gl_FragColor = vec4(waterCol, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function spawnNormalizedProp(
  group: THREE.Group,
  propName: PropAssetName,
  pos: [number, number, number],
  targetHeight: number,
  rotY = 0,
  withAo = true,
  castShadow = true,
  ownGeos?: THREE.BufferGeometry[],
): THREE.Object3D | null {
  const tpl = AssetLibrary.getPropTemplateSync(propName);
  if (!tpl) return null;
  const clone = tpl.scene.clone(true);
  const s = targetHeight / Math.max(0.01, tpl.size.y);
  clone.scale.setScalar(s);
  clone.rotation.y = rotY;
  const origin = new THREE.Vector3(tpl.centerOffset.x, tpl.minY, tpl.centerOffset.z);
  clone.position.set(...pos).sub(origin.multiplyScalar(s).applyQuaternion(clone.quaternion));
  clone.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      o.castShadow = castShadow;
      o.receiveShadow = true;
    }
  });
  group.add(clone);

  if (withAo) {
    const aoW = Math.max(0.45, tpl.size.x * s * 1.45);
    const aoD = Math.max(0.45, tpl.size.z * s * 1.45);
    const aoGeo = new THREE.PlaneGeometry(aoW, aoD);
    ownGeos?.push(aoGeo);
    const ao = new THREE.Mesh(aoGeo, createContactAoMaterial());
    ao.rotation.x = -Math.PI / 2;
    ao.position.set(pos[0], pos[1] + 0.011, pos[2]);
    group.add(ao);
  }
  return clone;
}

export function buildMapDecor(
  world: IWorldQuery,
  packId: string,
  _lightingPreset: string,
  sunDirection: THREE.Vector3,
  fogColorHex: string,
  sunColorHex: string,
  mirrored = false,
): MapDecorHandle {
  const mapId = world.getMapId();
  const group = new THREE.Group();
  const cleanup: Array<() => void> = [];
  const radarBars: THREE.Object3D[] = [];
  const ownGeos: THREE.BufferGeometry[] = [];
  const ownMaterials: THREE.Material[] = [];
  let oceanUniformTime: { value: number } | null = null;
  const panelNames = new Set([
    'crane_ochre', 'white_bulkhead', 'hull_navy', 'hull_antifoul', 'steel_dark', 'steel_galv',
  ]);
  const useRichGlb = packId !== 'whitebox_pro';

  if (mapId === 'cargo_ship') {
    // 1. High-detail Blender Cargo Ship Environment GLB (hull, flared bow, 4-deck white bridge,
    // 2 overhead steel gantry arches, catwalk/stair rails, 3D yellow ladders, quays & gantry cranes)
    const shipEnvTpl = useRichGlb ? AssetLibrary.getPropTemplateSync('cargo_ship_env') : null;
    if (shipEnvTpl) {
      const envClone = shipEnvTpl.scene.clone(true);
      const concreteMat = getConcreteMaterial(packId);
      const meshBounds = new THREE.Box3();
      envClone.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.updateWorldMatrix(true, false);
          meshBounds.setFromObject(o);
          o.castShadow = !(meshBounds.max.x < -15 || meshBounds.min.x > 15 || meshBounds.max.y < 0.2);
          o.receiveShadow = true;
          if (o.material instanceof THREE.MeshStandardMaterial) {
            if (o.material.name === 'concrete_quay') o.material = concreteMat;
            else if (packId === 'tactical_pbr' && panelNames.has(o.material.name)) {
              // Flat panels in this GLB have smoothed corner normals.
              const panel = o.material.clone();
              panel.flatShading = true;
              panel.metalness = Math.min(0.42, panel.metalness);
              panel.roughness = Math.max(0.6, panel.roughness);
              if (panel.name === 'crane_ochre') panel.color.set(0xe4a039);
              weatherSteel(panel);
              o.material = panel;
              ownMaterials.push(panel);
            }
          }
        }
        if (o.name === 'RadarBar') {
          radarBars.push(o);
        }
      });
      group.add(envClone);
      if (packId === 'tactical_pbr') {
        cleanup.push(buildCargoHarbor(group), buildShipSigns(group, mirrored));
      }
    }

    if (packId !== 'tactical_pbr') {
      // 2. Deck Naval Safety Striping + Cargo Bay Lines (flush above ship_deck)
      const yellowLineMat = new THREE.MeshBasicMaterial({
        color: 0xd99b26,
        transparent: true,
        opacity: 0.72,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      });
      const whiteLineMat = new THREE.MeshBasicMaterial({
        color: 0xe2e8f0,
        transparent: true,
        opacity: 0.35,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      });
      for (const sx of [-10.8, 10.8]) {
        const stripGeo = new THREE.PlaneGeometry(0.16, 48.0);
        ownGeos.push(stripGeo);
        const strip = new THREE.Mesh(stripGeo, yellowLineMat);
        strip.rotation.x = -Math.PI / 2;
        strip.position.set(sx, 0.008, 0);
        group.add(strip);
      }
      for (const zBay of [-18.5, 18.5]) {
        const lineGeo = new THREE.PlaneGeometry(21.4, 0.14);
        ownGeos.push(lineGeo);
        const line = new THREE.Mesh(lineGeo, whiteLineMat);
        line.rotation.x = -Math.PI / 2;
        line.position.set(0, 0.008, zBay);
        group.add(line);
      }
      ownMaterials.push(yellowLineMat, whiteLineMat);
    }

    // 3. CC0 Photo-Scanned Poly Haven Deck Props (out of combat sightlines / along bulwarks & corners)
    if (useRichGlb) {
      // Weathered steel drums tucked along spawn & corner deck bulkheads
      spawnNormalizedProp(group, 'barrel_01', [-12.2, 0.0, 24.4], 0.92, 0.4, true, true, ownGeos);
      spawnNormalizedProp(group, 'barrel_01', [-11.3, 0.0, 24.5], 0.92, 1.8, true, true, ownGeos);
      spawnNormalizedProp(group, 'barrel_01', [12.1, 0.0, -24.4], 0.92, -0.7, true, true, ownGeos);
      spawnNormalizedProp(group, 'barrel_01', [11.2, 0.0, -24.5], 0.92, 2.2, true, true, ownGeos);

      // Military ammo crates resting on catwalk alcoves
      spawnNormalizedProp(group, 'ammo_box', [-12.6, 2.16, 17.8], 0.28, 0.45, true, false, ownGeos);
      spawnNormalizedProp(group, 'ammo_box', [12.6, 2.16, -17.8], 0.28, -0.65, true, false, ownGeos);

      // Floodlights mounted on outside bulwark corners & bridge overlooks
      spawnNormalizedProp(group, 'flood_lights', [-13.85, 1.54, 15.0], 1.35, Math.PI * 0.35, false, false);
      spawnNormalizedProp(group, 'flood_lights', [13.85, 1.54, -15.0], 1.35, -Math.PI * 0.65, false, false);

      // Concrete road barriers lining port & starboard dock quays
      for (const sx of [-24.4, 24.4]) {
        for (const zb of [-22, -8, 8, 22]) {
          spawnNormalizedProp(group, 'concrete_road_barrier', [sx, 1.4, zb], 0.95, Math.PI / 2, false, false);
        }
      }
    }

    // 4. Animated Fresnel Specular Harbor Ocean Shader Plane
    oceanUniformTime = { value: 0 };
    const oceanGeo = new THREE.PlaneGeometry(540, 540, 1, 1);
    oceanGeo.rotateX(-Math.PI / 2);
    ownGeos.push(oceanGeo);
    const oceanMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: oceanUniformTime,
        uSunDir: { value: sunDirection.clone() },
        uSunColor: { value: new THREE.Color(sunColorHex) },
        uHorizon: { value: new THREE.Color(fogColorHex) },
      },
      vertexShader: OCEAN_VERT,
      fragmentShader: OCEAN_FRAG,
    });
    ownMaterials.push(oceanMat);
    const ocean = new THREE.Mesh(oceanGeo, oceanMat);
    ocean.position.y = -2.45;
    group.add(ocean);
  } else {
    // Crisp Overhead Industrial Trusses & Lighting Bays for Aim Redline / Warehouse
    const trussMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.72 });
    const fixtureMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    ownMaterials.push(trussMat, fixtureMat);
    const beamGeo = new THREE.BoxGeometry(28, 0.45, 0.45);
    const lampGeo = new THREE.BoxGeometry(4.5, 0.14, 0.35);
    ownGeos.push(beamGeo, lampGeo);
    for (let z = -22; z <= 22; z += 11) {
      const beam = new THREE.Mesh(beamGeo, trussMat);
      beam.position.set(0, 7.6, z);
      group.add(beam);
      const lamp = new THREE.Mesh(lampGeo, fixtureMat);
      lamp.position.set(-5.5, 7.3, z);
      const lamp2 = lamp.clone();
      lamp2.position.x = 5.5;
      group.add(lamp, lamp2);
    }
  }

  return {
    group,
    update: (dt: number) => {
      if (oceanUniformTime) oceanUniformTime.value += dt;
      for (const r of radarBars) {
        r.rotation.y += dt * 1.35;
      }
    },
    dispose: () => {
      for (const dispose of cleanup) dispose();
      for (const mat of ownMaterials) mat.dispose();
      for (const geo of ownGeos) {
        geo.dispose();
      }
    },
  };
}
