import * as THREE from 'three';
import { applyPaint, deckPaint, freightPaint, weatherSteel } from './CargoPaint';
import type { MaterialType } from '@duel/core';
import skyHarborDayDataUrl from '../../assets/textures/sky_harbor_day.webp?inline';
import containerRedDataUrl from '../../assets/textures/container_red.webp?inline';
import containerBlueDataUrl from '../../assets/textures/container_blue.webp?inline';
import containerGreenDataUrl from '../../assets/textures/container_green.webp?inline';
import containerOchreDataUrl from '../../assets/textures/container_ochre.webp?inline';
import containerNormDataUrl from '../../assets/textures/container_red_normal.webp?inline';
import containerRoughDataUrl from '../../assets/textures/container_red_rough.webp?inline';
import containerDoorsDataUrl from '../../assets/textures/container_doors.webp?inline';
import containerDoorsNormDataUrl from '../../assets/textures/container_doors_normal.webp?inline';
import containerDoorsRoughDataUrl from '../../assets/textures/container_doors_rough.webp?inline';
import shipDeckDataUrl from '../../assets/textures/ship_deck.webp?inline';
import shipDeckNormDataUrl from '../../assets/textures/ship_deck_normal.webp?inline';
import shipDeckRoughDataUrl from '../../assets/textures/ship_deck_rough.webp?inline';
import woodCrateDataUrl from '../../assets/textures/wood_crate.webp?inline';
import woodCrateNormDataUrl from '../../assets/textures/wood_crate_normal.webp?inline';
import woodCrateRoughDataUrl from '../../assets/textures/wood_crate_rough.webp?inline';
import concreteWallDataUrl from '../../assets/textures/concrete_wall.webp?inline';
import concreteWallNormDataUrl from '../../assets/textures/concrete_wall_normal.webp?inline';
import concreteWallRoughDataUrl from '../../assets/textures/concrete_wall_rough.webp?inline';

let texAnisotropy = 8;

export function setTextureAnisotropy(aniso: number): void {
  texAnisotropy = Math.max(1, aniso);
}

const INLINED_TEXTURES: Record<string, string> = {
  '/textures/sky_harbor_day.webp': skyHarborDayDataUrl,
  '/textures/container_red.webp': containerRedDataUrl,
  '/textures/container_blue.webp': containerBlueDataUrl,
  '/textures/container_green.webp': containerGreenDataUrl,
  '/textures/container_ochre.webp': containerOchreDataUrl,
  '/textures/container_doors.webp': containerDoorsDataUrl,
  '/textures/container_doors_normal.webp': containerDoorsNormDataUrl,
  '/textures/container_doors_rough.webp': containerDoorsRoughDataUrl,
  '/textures/ship_deck.webp': shipDeckDataUrl,
  '/textures/ship_deck_normal.webp': shipDeckNormDataUrl,
  '/textures/ship_deck_rough.webp': shipDeckRoughDataUrl,
  '/textures/wood_crate.webp': woodCrateDataUrl,
  '/textures/wood_crate_normal.webp': woodCrateNormDataUrl,
  '/textures/wood_crate_rough.webp': woodCrateRoughDataUrl,
  '/textures/concrete_wall.webp': concreteWallDataUrl,
  '/textures/concrete_wall_normal.webp': concreteWallNormDataUrl,
  '/textures/concrete_wall_rough.webp': concreteWallRoughDataUrl,
};

export interface SkyEnvResult {
  skyMesh: THREE.Mesh;
  envMap: THREE.Texture | null;
  skyColorHex: string;
  fogColorHex: string;
  fogDensity: number;
  sunDirection: THREE.Vector3;
  sunColorHex: string;
  sunIntensity: number;
  ambientIntensity: number;
  hemiSkyHex: string;
  hemiGroundHex: string;
  hemiIntensity: number;
  dispose: () => void;
}

interface SkyTheme {
  zenith: string;
  mid: string;
  horizon: string;
  sunColor: string;
  fogColor: string;
  fogDensity: number;
  sunDir: [number, number, number];
  sunIntensity: number;
  ambientIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  cloudTint: string;
  cloudDark: string;
}

const SKY_THEMES: Record<string, SkyTheme> = {
  daylight_comp: {
    zenith: '#1d5ea3',
    mid: '#5a9dd4',
    horizon: '#d8e9f5',
    sunColor: '#fff5e0',
    fogColor: '#c3d9ea',
    fogDensity: 0.0076,
    sunDir: [0.62, 0.69, 0.32],
    sunIntensity: 3.55,
    ambientIntensity: 0.52,
    hemiSky: '#a8d5ff',
    hemiGround: '#728090',
    hemiIntensity: 0.78,
    cloudTint: '#ffffff',
    cloudDark: '#b6cce0',
  },
  dusk: {
    zenith: '#1c2444',
    mid: '#7c4d66',
    horizon: '#ec9c6b',
    sunColor: '#ffb570',
    fogColor: '#a6756d',
    fogDensity: 0.0046,
    sunDir: [-0.55, 0.28, 0.58],
    sunIntensity: 1.9,
    ambientIntensity: 0.36,
    hemiSky: '#f5b895',
    hemiGround: '#2f2936',
    hemiIntensity: 0.5,
    cloudTint: '#ffd8ba',
    cloudDark: '#6b4d63',
  },
  overcast: {
    zenith: '#4c5b6e',
    mid: '#768699',
    horizon: '#aebbc9',
    sunColor: '#e9eff5',
    fogColor: '#98a6b5',
    fogDensity: 0.0055,
    sunDir: [0.32, 0.72, 0.42],
    sunIntensity: 1.55,
    ambientIntensity: 0.56,
    hemiSky: '#cbd5e1',
    hemiGround: '#334155',
    hemiIntensity: 0.65,
    cloudTint: '#e2e8f0',
    cloudDark: '#7b8b9e',
  },
  night_contrast: {
    zenith: '#070f1e',
    mid: '#11213a',
    horizon: '#203857',
    sunColor: '#c7dcff',
    fogColor: '#122136',
    fogDensity: 0.006,
    sunDir: [0.4, 0.55, -0.52],
    sunIntensity: 1.35,
    ambientIntensity: 0.35,
    hemiSky: '#4e73a8',
    hemiGround: '#111827',
    hemiIntensity: 0.45,
    cloudTint: '#647ea6',
    cloudDark: '#1b2c47',
  },
};

function detRand(x: number, y: number, seed = 1337): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function hash2D(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2D(ix, iy);
  const b = hash2D(ix + 1, iy);
  const c = hash2D(ix, iy + 1);
  const d = hash2D(ix + 1, iy + 1);
  return (a + (b - a) * ux) * (1 - uy) + (c + (d - c) * ux) * uy;
}

function fbmSky(x: number, y: number): number {
  return (
    valueNoise(x, y) * 0.55 +
    valueNoise(x * 2.1 + 7.1, y * 2.1 + 3.7) * 0.3 +
    valueNoise(x * 4.3 - 2.3, y * 4.3 + 5.9) * 0.15
  );
}

function createPrebakedSkyTexture(theme: SkyTheme, sunDir: THREE.Vector3): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const zenith = new THREE.Color(theme.zenith);
  const mid = new THREE.Color(theme.mid);
  const horizon = new THREE.Color(theme.horizon);
  const sunCol = new THREE.Color(theme.sunColor);
  const cTint = new THREE.Color(theme.cloudTint);
  const cDark = new THREE.Color(theme.cloudDark);

  // Fill sky gradient background cleanly via vertical linear gradient
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, `#${zenith.getHexString()}`);
  grad.addColorStop(0.32, `#${mid.getHexString()}`);
  grad.addColorStop(0.5, `#${horizon.getHexString()}`);
  grad.addColorStop(0.56, `#${horizon.clone().multiplyScalar(0.88).getHexString()}`);
  grad.addColorStop(1.0, `#${horizon.clone().multiplyScalar(0.54).getHexString()}`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Layer crisp soft clouds on upper hemisphere (rows 0..h*0.48)
  const img = ctx.getImageData(0, 0, w, h);
  const px = img.data;
  const cloudBands = Math.floor(h * 0.49);

  for (let y = 0; y < cloudBands; y++) {
    const v = 1 - y / h; // 1 = zenith, 0.5 = horizon
    const elev = (v - 0.5) * Math.PI;
    const dy = Math.sin(elev);
    const cosE = Math.cos(elev);
    const horFade = Math.min(1, Math.max(0, (dy - 0.02) / 0.2));
    if (horFade <= 0.001) continue;

    for (let x = 0; x < w; x++) {
      const u = x / w;
      const az = (u - 0.5) * Math.PI * 2;
      const dx = Math.cos(az) * cosE;
      const dz = Math.sin(az) * cosE;
      const sunDot = Math.max(0, dx * sunDir.x + dy * sunDir.y + dz * sunDir.z);

      const n = fbmSky(u * 14.0, v * 12.0);
      const density = Math.min(1, Math.max(0, (n - 0.5) / 0.28));
      const idx = (y * w + x) * 4;

      if (density > 0.01) {
        const rim = Math.min(1, n * 0.65 + sunDot * 0.5);
        const cr = (cDark.r + (cTint.r - cDark.r) * rim) * 255;
        const cg = (cDark.g + (cTint.g - cDark.g) * rim) * 255;
        const cb = (cDark.b + (cTint.b - cDark.b) * rim) * 255;
        const alpha = density * horFade * 0.72;
        px[idx] = Math.round(px[idx] * (1 - alpha) + cr * alpha);
        px[idx + 1] = Math.round(px[idx + 1] * (1 - alpha) + cg * alpha);
        px[idx + 2] = Math.round(px[idx + 2] * (1 - alpha) + cb * alpha);
      }

      // Crisp warm solar Mie halo
      if (sunDot > 0.65) {
        const halo = Math.pow(sunDot, 12) * 0.35 + Math.pow(sunDot, 120) * 1.1;
        px[idx] = Math.min(255, Math.round(px[idx] + sunCol.r * halo * 255));
        px[idx + 1] = Math.min(255, Math.round(px[idx + 1] + sunCol.g * halo * 255));
        px[idx + 2] = Math.min(255, Math.round(px[idx + 2] + sunCol.b * halo * 255));
      }
    }
  }
  ctx.putImageData(img, 0, 0);

  // Paint crisp bright sun disc overlay aligned on equirectangular coords
  const sunU = Math.atan2(sunDir.z, sunDir.x) / (Math.PI * 2) + 0.5;
  const sunV = 0.5 + Math.asin(Math.max(-1, Math.min(1, sunDir.y))) / Math.PI;
  const sx = sunU * w;
  const sy = (1 - sunV) * h;
  const sunGrad = ctx.createRadialGradient(sx, sy, 4, sx, sy, 38);
  sunGrad.addColorStop(0, 'rgba(255, 252, 235, 1.0)');
  sunGrad.addColorStop(0.28, 'rgba(255, 240, 200, 0.65)');
  sunGrad.addColorStop(1, 'rgba(255, 240, 200, 0)');
  ctx.fillStyle = sunGrad;
  ctx.beginPath();
  ctx.arc(sx, sy, 38, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function buildProceduralSkyAndEnv(
  renderer: THREE.WebGLRenderer,
  lightingPreset: string,
  packId: string,
  onEnvironment?: (env: THREE.Texture) => void,
): SkyEnvResult {
  const baseKey =
    packId === 'scifi_clean'
      ? 'night_contrast'
      : lightingPreset in SKY_THEMES
        ? lightingPreset
        : 'daylight_comp';
  const theme = SKY_THEMES[baseKey] ?? SKY_THEMES.daylight_comp;
  const sunDirection = new THREE.Vector3(...theme.sunDir).normalize();

  const skyTex = createPrebakedSkyTexture(theme, sunDirection);
  const skyGeo = new THREE.SphereGeometry(240, 28, 16);
  const skyMat = new THREE.MeshBasicMaterial({
    map: skyTex,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.frustumCulled = false;

  let envMap: THREE.Texture | null = null;
  let envRT: THREE.WebGLRenderTarget | null = null;
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    envRT = pmrem.fromEquirectangular(skyTex);
    envMap = envRT.texture;
    pmrem.dispose();
  } catch {
    envMap = null;
  }

  const sunBoost = packId === 'whitebox_pro' ? 0.85 : 1.0;

  let disposed = false;
  const result: SkyEnvResult = {
    skyMesh,
    envMap,
    skyColorHex: theme.mid,
    fogColorHex: theme.fogColor,
    fogDensity: theme.fogDensity,
    sunDirection,
    sunColorHex: theme.sunColor,
    sunIntensity: theme.sunIntensity * sunBoost,
    ambientIntensity: theme.ambientIntensity,
    hemiSkyHex: theme.hemiSky,
    hemiGroundHex: theme.hemiGround,
    hemiIntensity: theme.hemiIntensity,
    dispose: () => {
      disposed = true;
      if (skyMat.map !== skyTex) skyMat.map?.dispose();
      skyGeo.dispose();
      skyMat.dispose();
      skyTex.dispose();
      if (envRT) envRT.dispose();
    },
  };

  if (packId === 'tactical_pbr' && baseKey === 'daylight_comp') {
    loadQueuedWebp('/textures/sky_harbor_day.webp', (realSky) => {
      if (disposed) {
        realSky.dispose();
        return;
      }
      realSky.colorSpace = THREE.SRGBColorSpace;
      realSky.mapping = THREE.EquirectangularReflectionMapping;
      realSky.minFilter = THREE.LinearMipmapLinearFilter;
      realSky.magFilter = THREE.LinearFilter;
      skyMat.map = realSky;
      skyMat.needsUpdate = true;
      try {
        const pmrem = new THREE.PMREMGenerator(renderer);
        pmrem.compileEquirectangularShader();
        const realRT = pmrem.fromEquirectangular(realSky);
        if (envRT) envRT.dispose();
        envRT = realRT;
        result.envMap = realRT.texture;
        pmrem.dispose();
        onEnvironment?.(realRT.texture);
      } catch {
        // ignore if context disposed
      }
    });
  }

  return result;
}

// =========================================================================
// Procedural 256x256 Shared-Normal Multi-Map PBR Surface Library
// =========================================================================

const materialCache = new Map<string, THREE.Material>();
const sharedSurfaceMapsCache = new Map<
  string,
  { normalMap: THREE.DataTexture; roughnessMap: THREE.DataTexture; height: Float32Array; rough: Float32Array }
>();

function buildNormalTextureFromHeight(
  height: Float32Array,
  size: number,
  strength: number,
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const sample = (x: number, y: number) => {
    const wx = ((x % size) + size) % size;
    const wy = ((y % size) + size) % size;
    return height[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dX = tr + 2 * r + br - (tl + 2 * l + bl);
      const dY = bl + 2 * b + br - (tl + 2 * t + tr);
      let nx = -dX * strength;
      let ny = -dY * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.min(4, texAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function buildRoughnessTexture(rough: Float32Array, size: number): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const v = Math.max(0, Math.min(255, Math.round(rough[i] * 255)));
    const idx = i * 4;
    data[idx] = v;
    data[idx + 1] = v;
    data[idx + 2] = v;
    data[idx + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = Math.min(4, texAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

const DEFAULT_MAT_COLORS: Record<
  MaterialType,
  { hex: string; whitebox: string; rough: number; metal: number; normalStrength: number }
> = {
  concrete: { hex: '#7a818c', whitebox: '#464f5e', rough: 0.86, metal: 0.04, normalStrength: 2.0 },
  brick: { hex: '#8b4d3f', whitebox: '#734d46', rough: 0.88, metal: 0.02, normalStrength: 2.8 },
  wood: { hex: '#ba8950', whitebox: '#9a6e42', rough: 0.78, metal: 0.04, normalStrength: 2.5 },
  plaster: { hex: '#bfb4a2', whitebox: '#8a8275', rough: 0.9, metal: 0.0, normalStrength: 1.4 },
  glass: { hex: '#9edaf0', whitebox: '#67c8f0', rough: 0.08, metal: 0.12, normalStrength: 0.5 },
  metal: { hex: '#384552', whitebox: '#536073', rough: 0.46, metal: 0.72, normalStrength: 3.1 },
  steel: { hex: '#284b63', whitebox: '#36556e', rough: 0.44, metal: 0.54, normalStrength: 4.0 },
  ground: { hex: '#3d444d', whitebox: '#2c313b', rough: 0.92, metal: 0.02, normalStrength: 1.8 },
};

function getSharedSurfaceMaps(material: MaterialType, packId: string, size: number) {
  const key = `${packId}_${material}_${size}`;
  const cached = sharedSurfaceMapsCache.get(key);
  if (cached) return cached;

  const def = DEFAULT_MAT_COLORS[material] ?? DEFAULT_MAT_COLORS.concrete;
  const isWhitebox = packId === 'whitebox_pro' || packId === 'scifi_clean';
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);

  if (isWhitebox) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const idx = y * size + x;
        const isBorder = x < 3 || y < 3 || x >= size - 3 || y >= size - 3;
        const isSub = x % 64 < 2 || y % 64 < 2;
        height[idx] = isBorder ? 0.25 : isSub ? 0.42 : 0.52;
        rough[idx] = def.rough;
      }
    }
  } else if (material === 'steel') {
    for (let y = 0; y < size; y++) {
      const yn = y / size;
      const inFrameY = yn < 0.06 || yn > 0.94;
      for (let x = 0; x < size; x++) {
        const xn = x / size;
        const idx = y * size + x;
        const wave = Math.sin(xn * Math.PI * 16);
        const trap = Math.max(-1, Math.min(1, wave * 1.45));
        const inFrameX = xn < 0.04 || xn > 0.96;
        height[idx] = inFrameY || inFrameX ? 0.85 : 0.5 + trap * 0.4;
        const grime = detRand(x >> 2, y >> 2, 97) * 0.09;
        const ridgeWear = trap > 0.88 && detRand(x >> 1, y >> 2, 33) > 0.72 ? 0.22 : 0;
        rough[idx] = Math.max(0.22, Math.min(0.88, def.rough - ridgeWear * 0.28 + grime));
      }
    }
  } else if (material === 'metal') {
    for (let y = 0; y < size; y++) {
      const seamY = y < 3 || Math.abs(y - size * 0.5) < 2;
      for (let x = 0; x < size; x++) {
        const idx = y * size + x;
        const seamX = x < 3;
        const lx = (x % 16) / 16 - 0.5;
        const ly = (y % 16) / 16 - 0.5;
        const alt = ((x >> 4) + (y >> 4)) & 1;
        const u = alt ? lx + ly : lx - ly;
        const v = alt ? lx - ly : lx + ly;
        const lug = Math.abs(u) < 0.24 && Math.abs(v) < 0.09 ? 1.0 : 0.0;
        height[idx] = seamX || seamY ? 0.18 : 0.45 + lug * 0.42;
        rough[idx] = lug > 0 ? 0.3 : seamX || seamY ? 0.72 : 0.52;
      }
    }
  } else if (material === 'wood') {
    for (let y = 0; y < size; y++) {
      const yn = y / size;
      const inTrim = yn < 0.1 || yn > 0.9;
      for (let x = 0; x < size; x++) {
        const xn = x / size;
        const idx = y * size + x;
        const inFrame = inTrim || xn < 0.1 || xn > 0.9;
        const onDiag = Math.abs(xn - yn) < 0.065;
        const seam = Math.abs(yn * 5 - Math.round(yn * 5)) < 0.025;
        const grain = Math.sin(y * 0.45 + Math.sin(x * 0.04) * 2.5) * 0.08;
        const braceLift = inFrame ? 0.28 : onDiag ? 0.18 : 0.0;
        height[idx] = seam && !inFrame ? 0.15 : 0.5 + braceLift + grain * 0.6;
        rough[idx] = Math.max(0.58, Math.min(0.95, 0.78 - grain * 0.4));
      }
    }
  } else if (material === 'brick') {
    for (let y = 0; y < size; y++) {
      const course = Math.floor(y / 32);
      const localY = y % 32;
      const offset = (course % 2) * 32;
      for (let x = 0; x < size; x++) {
        const idx = y * size + x;
        const bx = (x + offset) % 64;
        const mortar = localY < 3 || bx < 3;
        height[idx] = mortar ? 0.2 : 0.68;
        rough[idx] = mortar ? 0.94 : 0.84;
      }
    }
  } else {
    for (let y = 0; y < size; y++) {
      const seamY = material === 'concrete' && (y < 2 || Math.abs(y - size * 0.5) < 2);
      for (let x = 0; x < size; x++) {
        const idx = y * size + x;
        const seamX = material === 'concrete' && (x < 2 || Math.abs(x - size * 0.5) < 2);
        const coarse = (detRand(x >> 3, y >> 3, 61) - 0.5) * 0.14;
        height[idx] = seamX || seamY ? 0.25 : 0.52 + coarse * 0.6;
        rough[idx] = Math.max(0.6, Math.min(0.96, def.rough + coarse));
      }
    }
  }

  const normalMap = buildNormalTextureFromHeight(
    height,
    size,
    isWhitebox ? 0.9 : def.normalStrength,
  );
  const roughnessMap = buildRoughnessTexture(rough, size);
  const entry = { normalMap, roughnessMap, height, rough };
  sharedSurfaceMapsCache.set(key, entry);
  return entry;
}

function createPbrSet(
  material: MaterialType,
  packId: string,
  colorHint?: string,
): THREE.Material {
  const def = DEFAULT_MAT_COLORS[material] ?? DEFAULT_MAT_COLORS.concrete;
  const isWhitebox = packId === 'whitebox_pro' || packId === 'scifi_clean';
  const baseHex = colorHint ?? (isWhitebox ? def.whitebox : def.hex);

  if (material === 'glass') {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = baseHex;
      ctx.fillRect(0, 0, size, size);
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 3;
      ctx.strokeRect(2, 2, size - 4, size - 4);
      const grad = ctx.createLinearGradient(0, 0, size, size);
      grad.addColorStop(0, 'rgba(255,255,255,0.22)');
      grad.addColorStop(0.5, 'rgba(255,255,255,0.04)');
      grad.addColorStop(1, 'rgba(255,255,255,0.18)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
    }
    const map = new THREE.CanvasTexture(canvas);
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshPhysicalMaterial({
      map,
      color: new THREE.Color('#cbeeff'),
      roughness: 0.08,
      metalness: 0.14,
      reflectivity: 0.9,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      envMapIntensity: 1.6,
    });
  }

  const size = 256;
  const surface = getSharedSurfaceMaps(material, packId, size);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const px = img.data;

  // Canvas bytes are sRGB. Three.Color stores linear values internally.
  const baseColor = new THREE.Color(baseHex).convertLinearToSRGB();
  const br = baseColor.r * 255;
  const bg = baseColor.g * 255;
  const bb = baseColor.b * 255;

  if (isWhitebox) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const idx = y * size + x;
        const isBorder = x < 3 || y < 3 || x >= size - 3 || y >= size - 3;
        const isSub = x % 64 < 2 || y % 64 < 2;
        const shade = isBorder ? 1.24 : isSub ? 1.09 : 1.0;
        px[idx * 4] = Math.max(0, Math.min(255, br * shade));
        px[idx * 4 + 1] = Math.max(0, Math.min(255, bg * shade));
        px[idx * 4 + 2] = Math.max(0, Math.min(255, bb * shade));
        px[idx * 4 + 3] = 255;
      }
    }
  } else if (material === 'steel') {
    for (let y = 0; y < size; y++) {
      const yn = y / size;
      const inFrameY = yn < 0.06 || yn > 0.94;
      const boltRow = Math.abs(yn - 0.06) < 0.012 || Math.abs(yn - 0.94) < 0.012;
      for (let x = 0; x < size; x++) {
        const xn = x / size;
        const idx = y * size + x;
        const wave = Math.sin(xn * Math.PI * 16);
        const trap = Math.max(-1, Math.min(1, wave * 1.45));
        const creviceAo = inFrameY ? 0.88 : 0.8 + (trap * 0.5 + 0.5) * 0.25;
        const edgeChip = boltRow && x % 16 < 3 ? 0.72 : 1.0;
        const grime = detRand(x >> 2, y >> 2, 97) * 0.08;
        const mult = creviceAo * edgeChip - grime * 0.4;
        const ridgeWear = trap > 0.88 && detRand(x >> 1, y >> 2, 33) > 0.72 ? 0.22 : 0;

        px[idx * 4] = Math.max(0, Math.min(255, br * mult + ridgeWear * 85));
        px[idx * 4 + 1] = Math.max(0, Math.min(255, bg * mult + ridgeWear * 90));
        px[idx * 4 + 2] = Math.max(0, Math.min(255, bb * mult + ridgeWear * 95));
        px[idx * 4 + 3] = 255;
      }
    }
  } else if (material === 'metal') {
    for (let y = 0; y < size; y++) {
      const seamY = y < 3 || Math.abs(y - size * 0.5) < 2;
      for (let x = 0; x < size; x++) {
        const idx = y * size + x;
        const seamX = x < 3;
        const lug = surface.height[idx] > 0.7 ? 1.0 : 0.0;
        const pat = (detRand(x >> 2, y >> 2, 41) - 0.5) * 0.14;
        const mult = (seamX || seamY ? 0.72 : 0.96 + lug * 0.15) + pat;
        px[idx * 4] = Math.max(0, Math.min(255, br * mult));
        px[idx * 4 + 1] = Math.max(0, Math.min(255, bg * mult));
        px[idx * 4 + 2] = Math.max(0, Math.min(255, bb * mult));
        px[idx * 4 + 3] = 255;
      }
    }
  } else if (material === 'wood') {
    for (let y = 0; y < size; y++) {
      const yn = y / size;
      const inTrim = yn < 0.1 || yn > 0.9;
      for (let x = 0; x < size; x++) {
        const xn = x / size;
        const idx = y * size + x;
        const inFrame = inTrim || xn < 0.1 || xn > 0.9;
        const onDiag = Math.abs(xn - yn) < 0.065;
        const seam = Math.abs(yn * 5 - Math.round(yn * 5)) < 0.025;
        const grain = Math.sin(y * 0.45 + Math.sin(x * 0.04) * 2.5) * 0.08;
        const mult = seam && !inFrame && !onDiag ? 0.48 : (inFrame || onDiag ? 1.07 : 0.96) + grain;
        px[idx * 4] = Math.max(0, Math.min(255, br * mult));
        px[idx * 4 + 1] = Math.max(0, Math.min(255, bg * mult));
        px[idx * 4 + 2] = Math.max(0, Math.min(255, bb * mult));
        px[idx * 4 + 3] = 255;
      }
    }
  } else if (material === 'brick') {
    for (let y = 0; y < size; y++) {
      const course = Math.floor(y / 32);
      const offset = (course % 2) * 32;
      for (let x = 0; x < size; x++) {
        const idx = y * size + x;
        const bCol = Math.floor((x + offset) / 64);
        const mortar = surface.height[idx] < 0.35;
        const tint = 0.85 + detRand(bCol, course, 29) * 0.28;
        px[idx * 4] = mortar ? 165 : Math.min(255, Math.round(br * tint));
        px[idx * 4 + 1] = mortar ? 158 : Math.min(255, Math.round(bg * tint));
        px[idx * 4 + 2] = mortar ? 148 : Math.min(255, Math.round(bb * tint));
        px[idx * 4 + 3] = 255;
      }
    }
  } else {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const idx = y * size + x;
        const mult = 0.86 + surface.height[idx] * 0.26;
        px[idx * 4] = Math.max(0, Math.min(255, br * mult));
        px[idx * 4 + 1] = Math.max(0, Math.min(255, bg * mult));
        px[idx * 4 + 2] = Math.max(0, Math.min(255, bb * mult));
        px[idx * 4 + 3] = 255;
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = Math.min(4, texAnisotropy);
  map.colorSpace = THREE.SRGBColorSpace;

  return new THREE.MeshStandardMaterial({
    map,
    normalMap: surface.normalMap,
    normalScale: new THREE.Vector2(0.68, 0.68),
    roughnessMap: surface.roughnessMap,
    roughness: isWhitebox ? def.rough : 1.0,
    metalness: isWhitebox ? def.metal * 0.6 : Math.min(0.32, def.metal),
    envMapIntensity: material === 'steel' || material === 'metal' ? 1.15 : 0.75,
  });
}

export function getWorldPbrMaterial(
  material: MaterialType,
  packId: string,
  colorHint?: string,
): THREE.Material {
  const key = `${packId}_${material}_${colorHint ?? 'default'}`;
  const hit = materialCache.get(key);
  if (hit) return hit;
  const mat = createPbrSet(material, packId, colorHint);
  materialCache.set(key, mat);
  return mat;
}

export function applyBoxWorldUVs(
  geo: THREE.BoxGeometry,
  sx: number,
  sy: number,
  sz: number,
): void {
  const uv = geo.attributes.uv;
  if (!uv) return;
  const faceScales: Array<[number, number]> = [
    [sz, sy],
    [sz, sy],
    [sx, sz],
    [sx, sz],
    [sx, sy],
    [sx, sy],
  ];
  for (let face = 0; face < 6; face++) {
    const [su, sv] = faceScales[face];
    const base = face * 4;
    for (let v = 0; v < 4; v++) {
      uv.setXY(base + v, uv.getX(base + v) * su, uv.getY(base + v) * sv);
    }
  }
  uv.needsUpdate = true;
}

// =========================================================================
// Photorealistic Baked WebP PBR Material Sets (Containers, Deck, Crates, AO)
// =========================================================================

const webpLoader = new THREE.TextureLoader();
let activeTexLoads = 0;
const texLoadQueue: Array<() => void> = [];

function loadQueuedWebp(
  url: string,
  onLoad: (tex: THREE.Texture) => void,
  onError?: () => void,
): void {
  const resolved = INLINED_TEXTURES[url] ?? url;
  if (resolved.startsWith('data:')) {
    webpLoader.load(resolved, onLoad, undefined, onError);
    return;
  }
  const start = () => {
    activeTexLoads++;
    const release = () => {
      activeTexLoads--;
      const next = texLoadQueue.shift();
      if (next) next();
    };
    webpLoader.load(
      resolved,
      (tex) => {
        release();
        onLoad(tex);
      },
      undefined,
      () => {
        release();
        onError?.();
      },
    );
  };
  if (activeTexLoads < 4) {
    start();
  } else {
    texLoadQueue.push(start);
  }
}

// Only immutable, cached PBR surfaces share textures. Sky maps have
// independent lifetimes, so their loaders bypass this cache.
const surfaceTextures = new Map<string, Promise<THREE.Texture | null>>();

function loadSurface(url: string, apply: (texture: THREE.Texture) => void) {
  let pending = surfaceTextures.get(url);
  if (!pending) {
    pending = new Promise(resolve => loadQueuedWebp(url, resolve, () => {
      surfaceTextures.delete(url);
      resolve(null);
    }));
    surfaceTextures.set(url, pending);
  }
  void pending.then(texture => { if (texture) apply(texture); });
}

function bindWebpPbrMaps(
  mat: THREE.MeshStandardMaterial,
  baseUrl: string,
  repeat: number | null,
  fallbackColor: string,
  overrideUrls?: { normalUrl?: string; roughUrl?: string },
): THREE.MeshStandardMaterial {
  const wrap = repeat !== null ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  const setupTex = (t: THREE.Texture, srgb: boolean) => {
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    // GLTFLoader uses top-left UVs. BoxGeometry uses the WebGL convention.
    t.flipY = repeat !== null || !baseUrl.includes('/container_');
    t.wrapS = wrap;
    t.wrapT = wrap;
    if (repeat !== null) t.repeat.set(repeat, repeat);
    t.anisotropy = texAnisotropy;
    t.needsUpdate = true;
  };
  mat.color.set(fallbackColor);
  loadSurface(`${baseUrl}.webp`, (t) => {
    setupTex(t, true);
    mat.map = t;
    mat.color.set('#ffffff');
    mat.needsUpdate = true;
  });
  loadSurface(overrideUrls?.normalUrl ?? `${baseUrl}_normal.webp`, (t) => {
    setupTex(t, false);
    mat.normalMap = t;
    if (baseUrl.includes('/container_')) mat.normalScale.set(0.6, -0.6);
    else mat.normalScale.set(1.15, 1.15);
    mat.needsUpdate = true;
  });
  loadSurface(overrideUrls?.roughUrl ?? `${baseUrl}_rough.webp`, (t) => {
    setupTex(t, false);
    mat.roughnessMap = t;
    mat.roughness = 1.0;
    mat.needsUpdate = true;
  });
  return mat;
}

export interface ContainerMaterialSet {
  side: THREE.MeshStandardMaterial;
  roof: THREE.MeshStandardMaterial;
  frame: THREE.MeshStandardMaterial;
  doors: THREE.MeshStandardMaterial;
  hardware: THREE.MeshStandardMaterial;
}

const containerSetCache = new Map<string, ContainerMaterialSet>();

export function classifyContainerVariant(colorHint?: string): { variant: string; fallback: string; frame: string } {
  const c = new THREE.Color(colorHint ?? '#9e2a2b');
  if (c.b > c.r * 1.25 && c.b > c.g * 1.1) {
    return { variant: 'container_blue', fallback: '#1d4e89', frame: '#163b68' };
  }
  if (c.g > c.r * 1.15 && c.g > c.b * 1.1) {
    return { variant: 'container_green', fallback: '#2b6e44', frame: '#1f5232' };
  }
  if (c.r > c.g && c.g > c.r * 0.22 && c.b < c.g * 0.4) {
    return { variant: 'container_ochre', fallback: '#c4821d', frame: '#946114' };
  }
  return { variant: 'container_red', fallback: '#9e2a2b', frame: '#751f20' };
}

export function getContainerMaterialSet(colorHint?: string, packId = 'tactical_pbr'): ContainerMaterialSet {
  if (packId === 'whitebox_pro' || packId === 'scifi_clean') {
    const wb = getWorldPbrMaterial('steel', packId, colorHint) as THREE.MeshStandardMaterial;
    const hw = getWorldPbrMaterial('metal', packId, '#cbd5e1') as THREE.MeshStandardMaterial;
    return { side: wb, roof: wb, frame: wb, doors: wb, hardware: hw };
  }
  const { variant, fallback, frame } = classifyContainerVariant(colorHint);
  const hit = containerSetCache.get(variant);
  if (hit) return hit;

  const side = bindWebpPbrMaps(
    new THREE.MeshStandardMaterial({ roughness: 0.68, metalness: 0.18, envMapIntensity: 1.05 }),
    `/textures/${variant}`,
    null,
    fallback,
    { normalUrl: containerNormDataUrl, roughUrl: containerRoughDataUrl },
  );
  const roof = new THREE.MeshStandardMaterial({
    color: fallback,
    roughness: 0.62,
    metalness: 0.24,
    envMapIntensity: 0.95,
  });
  const frameMat = new THREE.MeshStandardMaterial({
    color: frame,
    roughness: 0.56,
    metalness: 0.34,
    envMapIntensity: 1.05,
  });
  const doors = bindWebpPbrMaps(
    new THREE.MeshStandardMaterial({ roughness: 0.60, metalness: 0.26, envMapIntensity: 1.05 }),
    '/textures/container_doors',
    null,
    '#adb5bd',
  );
  const hardware = new THREE.MeshStandardMaterial({
    color: '#9ca3af',
    roughness: 0.48,
    metalness: 0.62,
    envMapIntensity: 1.35,
  });

  applyPaint(side, freightPaint(variant, false), false);
  applyPaint(doors, freightPaint(variant, true), false);
  frameMat.flatShading = true;
  weatherSteel(frameMat);
  weatherSteel(roof);
  weatherSteel(hardware);
  const set = { side, roof, frame: frameMat, doors, hardware };
  containerSetCache.set(variant, set);
  return set;
}

const deckMaterials = new Map<boolean, THREE.MeshStandardMaterial>();
export function getDeckMaterial(packId = 'tactical_pbr', mirrored = false): THREE.Material {
  if (packId !== 'tactical_pbr') return getWorldPbrMaterial('metal', packId, '#333f4d');
  const cached = deckMaterials.get(mirrored);
  if (cached) return cached;
  const cachedDeckMat = bindWebpPbrMaps(
    new THREE.MeshStandardMaterial({ roughness: 0.74, metalness: 0.15, envMapIntensity: 0.95 }),
    '/textures/ship_deck',
    1 / 4.0,
    '#39434e',
  );
  applyPaint(cachedDeckMat, deckPaint(mirrored), true);
  deckMaterials.set(mirrored, cachedDeckMat);
  return cachedDeckMat;
}

let cachedCrateMat: THREE.MeshStandardMaterial | null = null;
export function getCrateFaceMaterial(packId = 'tactical_pbr'): THREE.Material {
  if (packId !== 'tactical_pbr') return getWorldPbrMaterial('wood', packId, '#b38348');
  if (cachedCrateMat) return cachedCrateMat;
  cachedCrateMat = bindWebpPbrMaps(
    new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.08, envMapIntensity: 0.75 }),
    '/textures/wood_crate',
    null,
    '#b38348',
  );
  return cachedCrateMat;
}

let cachedConcreteMat: THREE.MeshStandardMaterial | null = null;
export function getConcreteMaterial(packId = 'tactical_pbr'): THREE.Material {
  if (packId !== 'tactical_pbr') return getWorldPbrMaterial('concrete', packId, '#9aa0a6');
  if (cachedConcreteMat) return cachedConcreteMat;
  cachedConcreteMat = bindWebpPbrMaps(
    new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0.04, envMapIntensity: 0.7 }),
    '/textures/concrete_wall',
    1.0,
    '#9aa0a6',
  );
  return cachedConcreteMat;
}

let cachedContactAoMat: THREE.MeshBasicMaterial | null = null;
export function createContactAoMaterial(): THREE.MeshBasicMaterial {
  if (cachedContactAoMat) return cachedContactAoMat;
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(size * 0.5, size * 0.5, size * 0.14, size * 0.5, size * 0.5, size * 0.5);
  grad.addColorStop(0.0, 'rgba(5, 8, 14, 0.78)');
  grad.addColorStop(0.55, 'rgba(6, 10, 18, 0.46)');
  grad.addColorStop(1.0, 'rgba(6, 10, 18, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedContactAoMat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  return cachedContactAoMat;
}
