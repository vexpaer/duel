import * as THREE from 'three';
import type { TeamId } from '@duel/core';

/**
 * Procedural PBR texture synthesis & shader dressing for CS2 Blender weapon GLBs
 * (adapted from MIT StarKnightt/counter-strike-in-browser WeaponTextures.js + ViewModel.js).
 *
 * CRITICAL INVARIANT: Blender exports an edge-wear mask in COLOR_0.r.
 * GLTFLoader enables `material.vertexColors = true` whenever COLOR_0 is present!
 * Every weapon material dressed here MUST set `m.vertexColors = false` so weapons
 * do not render bright red/green!
 */

export interface WeaponTextureSet {
  map?: THREE.Texture;
  normalMap?: THREE.Texture;
  roughnessMap?: THREE.Texture;
  emissiveMap?: THREE.Texture;
  normalScale?: number;
}

export interface WeaponTextureBundle {
  fabric: WeaponTextureSet;
  leather: WeaponTextureSet;
  ripstop: WeaponTextureSet;
  wood: WeaponTextureSet;
  bakelite: WeaponTextureSet;
  steel: WeaponTextureSet;
  speckle: WeaponTextureSet;
  polymer: WeaponTextureSet;
  lens: WeaponTextureSet;
}

function hash2(ix: number, iy: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function vnoise(x: number, y: number, period: number, seed: number, periodY = period): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const x0 = ((ix % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y0 = ((iy % periodY) + periodY) % periodY;
  const y1 = (y0 + 1) % periodY;
  const a = hash2(x0, y0, seed);
  const b = hash2(x1, y0, seed);
  const c = hash2(x0, y1, seed);
  const d = hash2(x1, y1, seed);
  const top = a + (b - a) * sx;
  const bot = c + (d - c) * sx;
  return top + (bot - top) * sy;
}

function fbm(u: number, v: number, baseCells: number, oct: number, seed: number, gain = 0.5): number {
  let amp = 1;
  let sum = 0;
  let norm = 0;
  let cells = baseCells;
  for (let i = 0; i < oct; i++) {
    sum += amp * vnoise(u * cells, v * cells, cells, seed + i * 17);
    norm += amp;
    amp *= gain;
    cells *= 2;
  }
  return sum / norm;
}

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const sstep = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const lineDist = (x: number, sp: number): number => {
  const f = x / sp - Math.floor(x / sp);
  return Math.abs(f - 0.5) * sp;
};

const SRGB_LUT = new Float32Array(4097);
for (let i = 0; i <= 4096; i++) {
  const c = i / 4096;
  SRGB_LUT[i] = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
}
const lin2srgb = (c: number): number => SRGB_LUT[c >= 1 ? 4096 : c <= 0 ? 0 : (c * 4096) | 0];

function field(size: number, fn: (u: number, v: number) => number): Float32Array {
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      h[y * size + x] = fn(x / size, y / size);
    }
  }
  return h;
}

function lowField(size: number, low: number, fn: (u: number, v: number) => number): Float32Array {
  const g = new Float32Array(low * low);
  for (let y = 0; y < low; y++) {
    for (let x = 0; x < low; x++) {
      g[y * low + x] = fn(x / low, y / low);
    }
  }
  const out = new Float32Array(size * size);
  const s = low / size;
  const i0 = new Int32Array(size);
  const i1 = new Int32Array(size);
  const tt = new Float32Array(size);
  for (let x = 0; x < size; x++) {
    const f = x * s;
    const k = Math.floor(f);
    const t = f - k;
    i0[x] = k;
    i1[x] = (k + 1) % low;
    tt[x] = t * t * (3 - 2 * t);
  }
  for (let y = 0; y < size; y++) {
    const r0 = i0[y] * low;
    const r1 = i1[y] * low;
    const ty = tt[y];
    const r = y * size;
    for (let x = 0; x < size; x++) {
      const x0 = i0[x];
      const x1 = i1[x];
      const tx = tt[x];
      const a = g[r0 + x0] + (g[r0 + x1] - g[r0 + x0]) * tx;
      const b = g[r1 + x0] + (g[r1 + x1] - g[r1 + x0]) * tx;
      out[r + x] = a + (b - a) * ty;
    }
  }
  return out;
}

function sepField(
  size: number,
  cols: (u: number) => [number, number],
  rows: (v: number) => [number, number],
  fn: (cA: number, cB: number, rA: number, rB: number) => number,
): Float32Array {
  const cA = new Float32Array(size);
  const cB = new Float32Array(size);
  const rA = new Float32Array(size);
  const rB = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    const [a, b] = cols(i / size);
    cA[i] = a;
    cB[i] = b;
    const [c, d] = rows(i / size);
    rA[i] = c;
    rB[i] = d;
  }
  const out = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const ra = rA[y];
    const rb = rB[y];
    const r = y * size;
    for (let x = 0; x < size; x++) {
      out[r + x] = fn(cA[x], cB[x], ra, rb);
    }
  }
  return out;
}

function mixFields(size: number, terms: Array<[number, Float32Array]>, bias = 0): Float32Array {
  const out = new Float32Array(size * size);
  out.fill(bias);
  for (const [k, src] of terms) {
    for (let i = 0; i < out.length; i++) out[i] += k * src[i];
  }
  return out;
}

let weaponTexAniso = 8;

export function setWeaponTextureAnisotropy(aniso: number): void {
  weaponTexAniso = Math.max(1, aniso);
}

function compose(
  size: number,
  fill: (i: number, out: [number, number, number]) => void,
  opts: { srgb?: boolean; repeat?: number; aniso?: number } = {},
): THREE.CanvasTexture {
  const { srgb = false, repeat = 1, aniso = weaponTexAniso } = opts;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const out: [number, number, number] = [0, 0, 0];
  for (let i = 0, n = size * size; i < n; i++) {
    fill(i, out);
    d[i * 4] = Math.round(255 * clamp01(out[0]));
    d[i * 4 + 1] = Math.round(255 * clamp01(out[1]));
    d[i * 4 + 2] = Math.round(255 * clamp01(out[2]));
    d[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = Math.min(aniso, weaponTexAniso);
  return t;
}

function normalFromHeight(h: Float32Array, size: number, strength: number, repeat = 1): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    const r = y * size;
    const ru = (y === 0 ? size - 1 : y - 1) * size;
    const rd = (y === size - 1 ? 0 : y + 1) * size;
    for (let x = 0; x < size; x++) {
      const xl = x === 0 ? size - 1 : x - 1;
      const xr = x === size - 1 ? 0 : x + 1;
      const dx = (h[r + xl] - h[r + xr]) * strength;
      const dy = (h[rd + x] - h[ru + x]) * strength;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const p = (r + x) * 4;
      d[p] = (dx * inv * 0.5 + 0.5) * 255;
      d[p + 1] = (dy * inv * 0.5 + 0.5) * 255;
      d[p + 2] = (inv * 0.5 + 0.5) * 255;
      d[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = weaponTexAniso;
  return t;
}

function makeGloveFabric(size = 128): WeaponTextureSet {
  const C = 32;
  const knit = sepField(
    size,
    (u) => {
      const ph = u * Math.PI * 2 * C;
      return [0.5 + 0.5 * Math.sin(ph), ((u * C) | 0) & 1];
    },
    (v) => [0.5 + 0.5 * Math.cos(v * Math.PI * 2 * C), 0.5 - 0.5 * Math.cos(v * Math.PI * 2 * C)],
    (wale, odd, even, shifted) => wale * (0.55 + 0.45 * (odd ? shifted : even)),
  );
  const fuzz = lowField(
    size,
    128,
    (u, v) => 0.22 * (vnoise(u * 44, v * 44, 44, 19) - 0.5) + 0.26 * (vnoise(u * 112, v * 28, 112, 15, 28) - 0.5),
  );
  const wear = lowField(size, 64, (u, v) => sstep(0.46, 0.80, fbm(u, v, 3, 3, 17, 0.55)));
  const h = mixFields(size, [[0.55, knit], [1.0, fuzz], [-0.06, wear]]);
  const map = compose(
    size,
    (i, o) => {
      const k = knit[i] - 0.5;
      const f = fuzz[i];
      const w = wear[i];
      const l = (1 + 0.16 * k + f) * (1 + 0.28 * w);
      o[0] = lin2srgb((0.0232 + 0.0035 * w) * l * (1 + 0.12 * f));
      o[1] = lin2srgb((0.0252 + 0.0030 * w) * l);
      o[2] = lin2srgb((0.0273 + 0.0015 * w) * l * (1 - 0.10 * f));
    },
    { srgb: true },
  );
  const roughnessMap = compose(size, (i, o) => {
    o[0] = 0;
    o[1] = 0.80 + 0.07 * (knit[i] - 0.5) + 0.15 * fuzz[i] - 0.06 * wear[i];
    o[2] = 0;
  });
  return { map, normalMap: normalFromHeight(h, size, 3.6), roughnessMap, normalScale: 0.35 };
}

function makeGloveLeather(size = 128): WeaponTextureSet {
  const cells = lowField(size, 128, (u, v) => 0.6 * vnoise(u * 40, v * 40, 40, 21) + 0.4 * vnoise(u * 80, v * 80, 80, 23));
  const pebble = cells.map((c) => sstep(0.32, 0.68, c));
  const micro = lowField(size, 128, (u, v) => vnoise(u * 112, v * 112, 112, 25));
  const dark = lowField(size, 64, (u, v) => sstep(0.50, 0.80, fbm(u, v, 3, 3, 27, 0.55)));
  const h = mixFields(size, [[0.7, pebble], [0.2, micro], [-0.1, dark]]);
  const map = compose(
    size,
    (i, o) => {
      const p = pebble[i] - 0.5;
      const m = micro[i] - 0.5;
      const d = dark[i];
      const l = (1 + 0.12 * p + 0.08 * m) * (1 - 0.28 * d);
      o[0] = lin2srgb(0.0481 * l);
      o[1] = lin2srgb(0.0369 * l);
      o[2] = lin2srgb(0.0343 * l);
    },
    { srgb: true },
  );
  const roughnessMap = compose(size, (i, o) => {
    o[0] = 0;
    o[1] = 0.55 + 0.06 * (pebble[i] - 0.5) + 0.03 * (micro[i] - 0.5) - 0.08 * dark[i];
    o[2] = 0;
  });
  return { map, normalMap: normalFromHeight(h, size, 3.0), roughnessMap, normalScale: 0.5 };
}

function makeRipstop(size = 128): WeaponTextureSet {
  const gl = (t: number) => {
    const d = lineDist(t, 1 / 12);
    return Math.exp(-(d * d) / (0.0035 * 0.0035));
  };
  const weave = sepField(
    size,
    (u) => [gl(u), Math.sin(u * Math.PI * 2 * 96)],
    (v) => [gl(v), Math.sin(v * Math.PI * 2 * 96)],
    (gu, su, gv, sv) => 0.12 * Math.max(gu, gv) + 0.08 * su * sv,
  );
  const fibre = lowField(size, 128, (u, v) => vnoise(u * 128, v * 128, 128, 51));
  const mottle = lowField(size, 64, (u, v) => fbm(u, v, 4, 3, 53));
  const h = mixFields(size, [[1.0, weave], [0.14, fibre], [0.10, mottle]]);
  const map = compose(
    size,
    (i, o) => {
      const l = 1 + 0.20 * (mottle[i] - 0.5) + 0.12 * (fibre[i] - 0.5) + 0.6 * weave[i];
      o[0] = lin2srgb(0.0712 * l);
      o[1] = lin2srgb(0.0775 * l);
      o[2] = lin2srgb(0.0653 * l);
    },
    { srgb: true },
  );
  const roughnessMap = compose(size, (i, o) => {
    o[0] = 0;
    o[1] = 0.90 + 0.25 * weave[i] + 0.02 * (fibre[i] - 0.5);
    o[2] = 0;
  });
  return { map, normalMap: normalFromHeight(h, size, 2.5), roughnessMap, normalScale: 0.5 };
}

function makeWood(size = 256): WeaponTextureSet {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const streaks: Array<{ y: number; w: number; a: number; f: number; ph: number }> = [];
  for (let i = 0; i < 60; i++) {
    streaks.push({ y: rnd(), w: (0.5 + rnd() * 1.4) / size, a: 0.18 + rnd() * 0.45, f: 1 + Math.floor(rnd() * 3), ph: rnd() * 6.28 });
  }
  const grain = field(size, (u, v) => {
    let g = 0;
    for (const s of streaks) {
      const yy = s.y + Math.sin(u * Math.PI * 2 * s.f + s.ph) * 0.006;
      let dy = v - yy;
      dy -= Math.round(dy);
      if (Math.abs(dy) > s.w * 4) continue;
      g += s.a * Math.exp(-(dy * dy) / (s.w * s.w * 2.5));
    }
    return Math.min(1, g);
  });
  const band = field(size, (u, v) => 0.5 + 0.5 * Math.sin(v * Math.PI * 2 * 5 + Math.sin(u * Math.PI * 2) * 1.2));
  const fine = field(size, (u, v) => fbm(u, v * 8, 4, 3, 61));
  const map = compose(
    size,
    (i, o) => {
      const t = clamp01(0.58 + band[i] * 0.20 - grain[i] * 0.48 + (fine[i] - 0.5) * 0.20);
      const r = 0.16 + 0.37 * t;
      const g = 0.09 + 0.225 * t;
      const b = 0.05 + 0.125 * t;
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      o[0] = r * 0.92 + l * 0.08;
      o[1] = g * 0.92 + l * 0.08;
      o[2] = b * 0.92 + l * 0.08;
    },
    { srgb: true, repeat: 1.5 },
  );
  const h = mixFields(size, [[-0.6, grain], [0.1, band], [0.3, fine]], -0.15);
  const roughnessMap = compose(
    size,
    (i, o) => {
      o[0] = 0;
      o[1] = 0.44 + 0.14 * grain[i] + 0.06 * (fine[i] - 0.5);
      o[2] = 0;
    },
    { repeat: 1.5 },
  );
  return { map, normalMap: normalFromHeight(h, size, 2.2, 1.5), roughnessMap, normalScale: 0.6 };
}

function makeBakelite(size = 128): WeaponTextureSet {
  const map = compose(
    size,
    (i, o) => {
      const u = (i % size) / size;
      const v = Math.floor(i / size) / size;
      const n = fbm(u, v * 3, 3, 4, 71);
      const s = Math.pow(0.5 + 0.5 * Math.sin(n * 18 + v * 6), 3);
      const t = 0.35 + 0.35 * n + 0.3 * s;
      o[0] = 0.26 + 0.16 * t;
      o[1] = 0.14 + 0.10 * t;
      o[2] = 0.105 + 0.075 * t;
    },
    { srgb: true, repeat: 2 },
  );
  return { map };
}

function scratchField(size: number, n: number, seed: number): Float32Array {
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const lines: Array<{ x: number; y: number; ca: number; sa: number; l: number; w: number; k: number }> = [];
  for (let i = 0; i < n; i++) {
    const a = (rnd() < 0.85 ? 0 : Math.PI * 0.5) + (rnd() - 0.5) * 0.36;
    lines.push({ x: rnd(), y: rnd(), ca: Math.cos(a), sa: Math.sin(a), l: 0.05 + rnd() * 0.25, w: (0.4 + rnd() * 0.5) / size, k: 0.4 + rnd() * 0.6 });
  }
  return field(size, (u, v) => {
    let s = 0;
    for (const L of lines) {
      let dx = u - L.x;
      let dy = v - L.y;
      dx -= Math.round(dx);
      dy -= Math.round(dy);
      if (Math.abs(dx) > L.l * 0.5 && Math.abs(dy) > L.l * 0.5) continue;
      const along = dx * L.ca + dy * L.sa;
      if (Math.abs(along) > L.l * 0.5) continue;
      const perp = -dx * L.sa + dy * L.ca;
      if (Math.abs(perp) > L.w * 3) continue;
      s = Math.max(s, L.k * Math.exp(-(perp * perp) / (L.w * L.w * 2)) * (0.6 + 0.4 * Math.cos((along / L.l) * Math.PI)));
    }
    return clamp01(s);
  });
}

function makeSteel(size = 256): WeaponTextureSet {
  const scratch = scratchField(size, 155, 99);
  const tone = field(size, (u, v) => fbm(u, v, 3, 3, 71, 0.5));
  const grain = field(size, (u, v) => fbm(u, v, 128, 1, 91));
  const wearNoise = field(size, (u, v) => clamp01((fbm(u, v, 10, 3, 81, 0.6) - 0.25) * 1.8));
  const map = compose(
    size,
    (i, o) => {
      const l = 0.86 + 0.15 * tone[i] + 0.18 * scratch[i] + 0.07 * (grain[i] - 0.5);
      o[0] = o[1] = o[2] = l;
    },
    { srgb: true },
  );
  const roughnessMap = compose(size, (i, o) => {
    o[0] = wearNoise[i];
    o[1] = 0.96 + 0.08 * (tone[i] - 0.5) + 0.04 * (grain[i] - 0.5) - 0.28 * scratch[i];
    o[2] = 1;
  });
  const h = mixFields(size, [[-0.30, scratch], [0.04, grain]], -0.02);
  return { map, roughnessMap, normalMap: normalFromHeight(h, size, 1.6), normalScale: 0.35 };
}

function makeSpeckle(size = 128): WeaponTextureSet {
  const h = field(size, (u, v) => fbm(u, v, 64, 2, 101, 0.6) * 0.45 + fbm(u, v, 128, 1, 103) * 0.55);
  const map = compose(size, (i, o) => {
    const u = (i % size) / size;
    const v = Math.floor(i / size) / size;
    const n = 0.88 + 0.24 * fbm(u, v, 6, 3, 111);
    o[0] = o[1] = o[2] = n;
  });
  return { normalMap: normalFromHeight(h, size, 2.2), map, normalScale: 0.4 };
}

function makePolymer(size = 128): WeaponTextureSet {
  const cells = field(size, (u, v) => fbm(u, v, 96, 1, 121));
  const speck = cells.map((c) => sstep(0.46, 0.54, c));
  const fine = field(size, (u, v) => fbm(u, v, 192, 1, 123));
  const mottle = field(size, (u, v) => fbm(u, v, 5, 3, 125));
  const wearNoise = field(size, (u, v) => clamp01((fbm(u, v, 9, 3, 127, 0.6) - 0.25) * 1.8));
  const map = compose(
    size,
    (i, o) => {
      const l = 0.94 + 0.12 * speck[i] + 0.06 * (mottle[i] - 0.5) + 0.02 * (fine[i] - 0.5);
      o[0] = o[1] = o[2] = l;
    },
    { srgb: true },
  );
  const roughnessMap = compose(size, (i, o) => {
    o[0] = wearNoise[i];
    o[1] = 1.0 - 0.07 * speck[i] - 0.03 * fine[i];
    o[2] = 0;
  });
  const h = mixFields(size, [[0.7, cells], [0.3, fine]]);
  return { map, roughnessMap, normalMap: normalFromHeight(h, size, 2.6), normalScale: 0.3 };
}

function makeLens(size = 128): WeaponTextureSet {
  const map = compose(
    size,
    (i, o) => {
      const u = (i % size) / size - 0.5;
      const v = Math.floor(i / size) / size - 0.5;
      const r = Math.hypot(u, v) * 2;
      const t = sstep(0.0, 1.0, r);
      const rim = sstep(0.86, 0.94, r) * (1 - sstep(0.97, 1.0, r));
      o[0] = 0.02 + 0.10 * t + 0.45 * rim;
      o[1] = 0.05 + 0.15 * t + 0.45 * rim;
      o[2] = 0.09 + 0.20 * t + 0.42 * rim;
    },
    { srgb: true, aniso: 4 },
  );
  const emissiveMap = compose(
    size,
    (i, o) => {
      const u = (i % size) / size;
      const v = Math.floor(i / size) / size;
      const g = (cx: number, cy: number, ax: number, ay: number, ang: number) => {
        const c = Math.cos(ang);
        const s = Math.sin(ang);
        const dx = u - cx;
        const dy = v - cy;
        const x = (dx * c + dy * s) / ax;
        const y = (-dx * s + dy * c) / ay;
        return Math.exp(-(x * x + y * y) * 2.2);
      };
      const hi = g(0.36, 0.66, 0.17, 0.085, -0.6) + 0.45 * g(0.63, 0.36, 0.06, 0.035, -0.6);
      const ringVal = 0.12 * Math.exp(-Math.pow(Math.hypot(u - 0.5, v - 0.5) * 2 - 0.62, 2) / 0.004);
      const e = clamp01(hi + ringVal);
      o[0] = e * 0.95;
      o[1] = e;
      o[2] = e;
    },
    { srgb: true, aniso: 4 },
  );
  map.wrapS = map.wrapT = emissiveMap.wrapS = emissiveMap.wrapT = THREE.ClampToEdgeWrapping;
  return { map, emissiveMap };
}

let cachedBundle: WeaponTextureBundle | null = null;
export function getWeaponTextureSets(): WeaponTextureBundle {
  if (cachedBundle) return cachedBundle;
  cachedBundle = {
    fabric: makeGloveFabric(),
    leather: makeGloveLeather(),
    ripstop: makeRipstop(),
    wood: makeWood(),
    bakelite: makeBakelite(),
    steel: makeSteel(),
    speckle: makeSpeckle(),
    polymer: makePolymer(),
    lens: makeLens(),
  };
  return cachedBundle;
}

function addEdgeWear(
  m: THREE.MeshStandardMaterial,
  wearColor: [number, number, number],
  amount: number,
  wearRough = 0.28,
): void {
  if (m.userData.__wearPatched) return;
  m.userData.__wearPatched = true;
  m.customProgramCacheKey = () => 'duel_weapon_wear';
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uWearColor = { value: new THREE.Color(...wearColor) };
    shader.uniforms.uWearAmt = { value: amount };
    shader.uniforms.uWearRough = { value: wearRough };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 color;\nvarying float vWear;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWear = color.r;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying float vWear;\nuniform vec3 uWearColor;\nuniform float uWearAmt;\nuniform float uWearRough;',
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        #ifdef USE_ROUGHNESSMAP
          float wearN = texture2D( roughnessMap, vRoughnessMapUv ).r;
        #else
          float wearN = 0.5;
        #endif
        float wear = smoothstep( 0.50, 0.95, vWear * uWearAmt * ( 0.25 + 1.5 * wearN ) );
        diffuseColor.rgb = mix( diffuseColor.rgb, uWearColor, wear );
        roughnessFactor = mix( roughnessFactor, uWearRough, wear );`,
      );
  };
}

function applyTexSet(
  m: THREE.MeshStandardMaterial,
  set: WeaponTextureSet,
  opts: {
    color?: [number, number, number];
    roughness?: number;
    metalness?: number;
    normalScale?: number;
    envMap?: THREE.Texture | null;
    envIntensity?: number;
  } = {},
): void {
  if (set.map) m.map = set.map;
  if (set.normalMap) {
    m.normalMap = set.normalMap;
    const ns = opts.normalScale ?? set.normalScale ?? 1.0;
    m.normalScale.set(ns, ns);
  }
  if (set.roughnessMap) m.roughnessMap = set.roughnessMap;
  if (opts.color) m.color.setRGB(...opts.color);
  if (opts.roughness !== undefined) m.roughness = opts.roughness;
  if (opts.metalness !== undefined) m.metalness = opts.metalness;
  if (opts.envMap !== undefined) m.envMap = opts.envMap;
  if (opts.envIntensity !== undefined) m.envMapIntensity = opts.envIntensity;
  m.needsUpdate = true;
}

export function dressFirstPersonWeapon(
  root: THREE.Object3D,
  team: TeamId,
  envMap: THREE.Texture | null = null,
) {
  const tex = getWeaponTextureSets();
  const isCT = team === 'CT' || team === 'SPECTATOR';
  const sleeveTint: [number, number, number] = isCT ? [0.46, 0.56, 0.76] : [0.54, 0.50, 0.42];
  const steelWear: [number, number, number] = [0.16, 0.17, 0.19];
  const lightWear: [number, number, number] = [0.22, 0.23, 0.24];
  const blackWear: [number, number, number] = [0.11, 0.115, 0.125];
  const polyWear: [number, number, number] = [0.025, 0.032, 0.022];
  const dressed = new Map<THREE.Material, THREE.MeshStandardMaterial>();

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.castShadow = true;
    obj.receiveShadow = true;
    const src = obj.material;
    if (Array.isArray(src) || !(src instanceof THREE.MeshStandardMaterial)) return;
    let m = dressed.get(src) as THREE.MeshStandardMaterial | undefined;
    if (!m) {
      m = src.clone();
      m.vertexColors = false; // Crucial: strip COLOR_0 wear mask from vertex color tint!
      const n = m.name || '';
      if (/^glove_palm/.test(n)) {
        applyTexSet(m, tex.leather, { color: [1, 1, 1], roughness: 1 });
      } else if (/^glove/.test(n)) {
        applyTexSet(m, tex.fabric, { color: [1, 1, 1], roughness: 1 });
      } else if (/^sleeve/.test(n)) {
        applyTexSet(m, tex.ripstop, { color: sleeveTint, roughness: 1 });
      } else if (/^gun_wood/.test(n)) {
        applyTexSet(m, tex.wood, { color: [1.32, 1.15, 1.04], roughness: 0.79, metalness: 0 });
      } else if (/^gun_bakelite/.test(n)) {
        applyTexSet(m, tex.bakelite, { color: [1, 1, 1], roughness: 0.34, metalness: 0 });
      } else if (/^gun_chrome/.test(n)) {
        applyTexSet(m, tex.steel, {
          color: [0.52, 0.55, 0.60],
          roughness: 0.26,
          metalness: 0.92,
          normalScale: 0.22,
          envMap,
          envIntensity: 1.05,
        });
      } else if (/^gun_steel_light/.test(n)) {
        applyTexSet(m, tex.steel, {
          color: [0.14, 0.145, 0.155],
          roughness: 0.42,
          metalness: 0.84,
          envMap,
          envIntensity: 0.75,
        });
        addEdgeWear(m, lightWear, 0.85, 0.32);
      } else if (/^gun_steel/.test(n)) {
        applyTexSet(m, tex.steel, {
          color: [0.067, 0.071, 0.080],
          roughness: 0.60,
          metalness: 0.72,
          envMap,
          envIntensity: 0.55,
        });
        addEdgeWear(m, steelWear, 0.85, 0.36);
      } else if (/^gun_black/.test(n)) {
        applyTexSet(m, tex.steel, {
          color: [0.033, 0.035, 0.039],
          roughness: 0.68,
          metalness: 0.34,
          envMap,
          envIntensity: 0.40,
        });
        addEdgeWear(m, blackWear, 0.65, 0.40);
      } else if (/^awp_green/.test(n)) {
        applyTexSet(m, tex.polymer, {
          color: [0.10, 0.135, 0.072],
          roughness: 0.68,
          metalness: 0.04,
          normalScale: 0.3,
        });
        addEdgeWear(m, polyWear, 1.0, 0.45);
      } else if (/^gun_tan/.test(n)) {
        applyTexSet(m, tex.polymer, {
          color: [0.32, 0.27, 0.19],
          roughness: 0.64,
          metalness: 0.04,
        });
      } else if (/^gun_rubber|^knife_handle/.test(n)) {
        applyTexSet(m, tex.speckle, { color: [0.025, 0.025, 0.028], roughness: 0.88, metalness: 0.02 });
      } else if (/^scope_glass/.test(n)) {
        m.map = tex.lens.map ?? null;
        m.emissiveMap = tex.lens.emissiveMap ?? null;
        m.emissive.setRGB(1, 1, 1);
        m.emissiveIntensity = 0.9;
        m.color.setRGB(0.28, 0.42, 0.55);
        m.roughness = 0.08;
        m.metalness = 0.92;
        if (envMap) m.envMap = envMap;
        m.needsUpdate = true;
      } else if (/^knife_edge/.test(n)) {
        applyTexSet(m, tex.steel, {
          color: [0.68, 0.70, 0.72],
          roughness: 0.12,
          metalness: 0.98,
          normalScale: 0.12,
          envMap,
          envIntensity: 2.0,
        });
      } else if (/^knife_blade/.test(n)) {
        applyTexSet(m, tex.steel, {
          color: [0.36, 0.38, 0.40],
          roughness: 0.26,
          metalness: 0.95,
          normalScale: 0.25,
          envMap,
          envIntensity: 1.7,
        });
      } else if (/^tritium/.test(n)) {
        m.color.setRGB(0.2, 1.0, 0.4);
        m.emissive.setRGB(0.2, 1.0, 0.4);
        m.emissiveIntensity = 1.6;
        m.roughness = 0.25;
        m.needsUpdate = true;
      } else if (/^amber_glass/.test(n)) {
        m.color.setRGB(0.45, 0.18, 0.04);
        m.roughness = 0.12;
        m.metalness = 0.1;
        m.transparent = true;
        m.opacity = 0.78;
        if (envMap) m.envMap = envMap;
        m.needsUpdate = true;
      } else {
        m.needsUpdate = true;
      }
      dressed.set(src, m);
    }
    obj.material = m;
  });

  // Explicit PMREM maps bypass scene.environmentRotation and intensity.
  // Retain each finish's original reflectance when moving into cover.
  const reflections = [...dressed.values()].filter(m => m.envMap).map(m => ({
    material: m, intensity: m.envMapIntensity,
  }));
  return {
    updateEnvironment(rotation: THREE.Euler, scale: number) {
      for (const { material, intensity } of reflections) {
        material.envMapRotation.copy(rotation);
        material.envMapIntensity = intensity * scale;
      }
    },
    dispose() {
      for (const material of dressed.values()) material.dispose();
    },
  };
}

const worldMaterials = new WeakMap<THREE.Material, THREE.MeshStandardMaterial>();

export function dressWorldWeapon(root: THREE.Object3D): void {
  const tex = getWeaponTextureSets();
  const dressed = worldMaterials;

  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.castShadow = false;
    obj.receiveShadow = false;
    const src = obj.material;
    if (Array.isArray(src) || !(src instanceof THREE.MeshStandardMaterial)) return;
    let m = dressed.get(src) as THREE.MeshStandardMaterial | undefined;
    if (!m) {
      m = src.clone();
      m.vertexColors = false;
      const n = m.name || '';
      if (/^gun_wood/.test(n)) {
        applyTexSet(m, tex.wood, { color: [1, 1, 1], roughness: 0.62, metalness: 0 });
      } else if (/^gun_bakelite/.test(n)) {
        applyTexSet(m, tex.bakelite, { color: [1, 1, 1], roughness: 0.38, metalness: 0 });
      } else if (/^gun_chrome/.test(n)) {
        applyTexSet(m, tex.steel, { color: [0.58, 0.60, 0.64], roughness: 0.25, metalness: 0.94 });
      } else if (/^gun_steel_light/.test(n)) {
        applyTexSet(m, tex.steel, { color: [0.16, 0.16, 0.18], roughness: 0.58, metalness: 0.85 });
      } else if (/^gun_steel/.test(n)) {
        applyTexSet(m, tex.steel, { color: [0.075, 0.08, 0.10], roughness: 0.50, metalness: 0.86 });
      } else if (/^gun_black|^gun_rubber/.test(n)) {
        applyTexSet(m, tex.speckle, { color: [0.035, 0.035, 0.038], roughness: 0.65, metalness: 0.4 });
      } else if (/^awp_green/.test(n)) {
        applyTexSet(m, tex.polymer, { color: [0.10, 0.135, 0.072], roughness: 0.65, metalness: 0.04 });
      } else {
        m.envMapIntensity = 0.7;
        m.needsUpdate = true;
      }
      dressed.set(src, m);
    }
    obj.material = m;
  });
}
