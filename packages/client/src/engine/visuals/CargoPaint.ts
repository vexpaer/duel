import * as THREE from 'three';
import { deckDrains } from './CargoLayout';
import { MAP_CARGO_SHIP } from '@duel/presets';

type Brush = CanvasRenderingContext2D;

function surface(width: number, height: number): Brush {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext('2d')!;
}

// Seeded surface wear stays fixed across map rebuilds, viewpoints and replays.
function noise(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

const enamel = '#e9e4cf';
const caution = '#f7b634';

function abrade(ctx: Brush, count: number, seed: number) {
  const next = noise(seed);
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < count; i++) {
    const x = next() * ctx.canvas.width;
    const y = next() * ctx.canvas.height;
    ctx.globalAlpha = next() * 0.9;
    ctx.fillRect(x, y, next() ** 4 * 15 + 1, next() * 2 + 1);
  }
  ctx.restore();
}

const carriers: Record<string, [string, string]> = {
  container_red: ['KESTREL', 'KSLU  415782  6'],
  container_blue: ['NORTHLINE', 'NTLU  240816  3'],
  container_green: ['TIDAL', 'TDLU  830174  2'],
  container_ochre: ['ALTO', 'ALTU  740225  9'],
};

// Print onto the UV sheet so the ink follows each rib, including its normal
// and shadow. There are no floating decal polygons, even when seen end-on.
export function freightPaint(variant: string, doors: boolean): THREE.CanvasTexture {
  const ctx = surface(doors ? 512 : 1024, 512);
  const [name, code] = carriers[variant];
  const ink = variant === 'container_ochre' ? '#252d38' : enamel;
  ctx.fillStyle = ink;
  if (!doors) {
    ctx.save();
    ctx.translate(111, 174);
    ctx.transform(1, 0, -0.32, 1, 0, 0);
    for (let i = 0; i < 3; i++) ctx.fillRect(0, i * 29, 104 - i * 22, 21);
    ctx.restore();
    ctx.font = '900 107px sans-serif';
    ctx.fillText(name, 228, 252, 625);
    ctx.font = 'bold 22px monospace';
    ctx.fillText('M A R I N E   /   I N T E R M O D A L', 238, 296);
    ctx.font = 'bold 21px monospace';
    ctx.fillText(code, 36, 49);
    ctx.fillText('45G1', 36, 77);
    for (const x of [4, 938]) {
      for (let j = 0; j < 4; j++) {
        ctx.fillStyle = j % 2 ? '#202327' : caution;
        ctx.fillRect(x + j * 20, 3, 20, 20);
      }
    }
  } else {
    ctx.fillStyle = '#202a30';
    ctx.fillRect(278, 34, 210, 61);
    ctx.fillStyle = enamel;
    ctx.font = 'bold 21px monospace';
    ctx.fillText(code, 285, 58, 195);
    ctx.font = 'bold 16px monospace';
    ctx.fillText('45G1', 285, 81);
    ctx.fillStyle = caution;
    ctx.fillRect(34, 115, 151, 47);
    ctx.fillStyle = '#1a1b1d';
    ctx.font = '900 19px sans-serif';
    ctx.fillText('CAUTION', 42, 135);
    ctx.font = 'bold 14px monospace';
    ctx.fillText('HIGH CONTAINER', 42, 154);
  }
  abrade(ctx, doors ? 2300 : 12000, 902);
  const tex = new THREE.CanvasTexture(ctx.canvas);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function hatch(ctx: Brush, x: number, z: number, width: number) {
  ctx.save();
  ctx.translate(x, z);
  ctx.fillStyle = '#20252b';
  ctx.fillRect(0, 0, width, 0.32);
  ctx.beginPath();
  ctx.rect(0, 0, width, 0.32);
  ctx.clip();
  ctx.transform(1, 0, -0.8, 1, 0, 0);
  ctx.fillStyle = caution;
  for (let u = 0; u < width + 0.4; u += 0.48) ctx.fillRect(u, 0, 0.24, 0.32);
  ctx.restore();
}

// One map in deck metres. The steel below retains its own 4 m repeat and PBR maps.
export function deckPaint(mirrored: boolean): THREE.CanvasTexture {
  const scale = 60;
  const ctx = surface(28 * scale, 52 * scale);
  ctx.scale(scale, scale);
  ctx.translate(14, 26);
  if (mirrored) ctx.scale(-1, 1);
  const rng = noise(59);
  for (const sign of [1, -1]) {
    ctx.save();
    ctx.scale(sign, sign);
    ctx.fillStyle = caution;
    ctx.fillRect(10.64, -24.8, 0.13, 49.6);
    ctx.fillRect(10.89, -24.8, 0.045, 49.6);
    for (let i = -24; i <= 24; i++) {
      ctx.fillRect(10.4, i, 0.26, 0.05);
    }
    // Approach markings leave the centre of the sightline quiet.
    ctx.fillStyle = enamel;
    ctx.fillRect(-10.55, 19.42, 21.1, 0.09);
    ctx.fillRect(-2.93, 16.8, 5.86, 0.09);
    for (const x of [-2.93, 2.84]) ctx.fillRect(x, 16.8, 0.09, 2.62);
    for (let z = -16; z < 16; z += 1.6) ctx.fillRect(4.5, z, 0.085, 0.85);
    ctx.fillRect(4.5, 16.7, 5.5, 0.085);
    ctx.fillRect(-4.5, 16.7, -5.5, 0.085);
    for (const x of [-3.04, 3.04]) {
      ctx.save();
      ctx.translate(x, 15.1);
      ctx.rotate(Math.sign(x) * 0.28);
      ctx.fillStyle = enamel;
      ctx.beginPath();
      ctx.moveTo(0, -0.8);
      for (const [u, v] of [[0.52, -0.05], [0.15, -0.22], [0.15, 0.76], [-0.15, 0.76], [-0.15, -0.22], [-0.52, -0.05]]) ctx.lineTo(u, v);
      ctx.fill();
      ctx.restore();
    }
    hatch(ctx, -1.96, 12.32, 3.55);
    hatch(ctx, -1.58, 4.76, 3.55);
    ctx.fillStyle = caution;
    if (mirrored) ctx.scale(-1, 1);
    ctx.font = '900 1.1px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(sign === 1 ? '01' : '02', 0, 21.15);
    ctx.fillStyle = enamel;
    ctx.font = 'bold 0.39px monospace';
    ctx.fillText('KEEP CLEAR', 0, 21.68);
    ctx.restore();
  }
  for (const z of [-6.02, 5.7]) hatch(ctx, -8.37, z, 3.14);
  ctx.fillStyle = '#f3ba52';
  for (const x of [-8.16, -5.5]) ctx.fillRect(x, -5.6, 0.065, 11.2);

  // Oxide and washed-out salt around the drainage slots. The blur radius
  // is expressed in deck metres, independent of the atlas resolution.
  for (const side of [-1, 1]) {
    for (const [x, z] of deckDrains) {
      ctx.save();
      ctx.translate(x, side * z);
      ctx.scale(1.1, 0.51);
      const stain = ctx.createRadialGradient(0, 0, 0.15, 0, 0, 0.77);
      stain.addColorStop(0, 'rgba(41,23,12,0.74)');
      stain.addColorStop(0.52, 'rgba(111,57,22,0.33)');
      stain.addColorStop(1, 'rgba(73,40,19,0)');
      ctx.fillStyle = stain;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
    }
  }
  // Forklift tyres and scuffs are part of the same lit layer as the paint.
  ctx.strokeStyle = '#13191e';
  for (let i = 0; i < 26; i++) {
    const x = (rng() < 0.5 ? -1 : 1) * (2.5 + rng() * 1.25);
    const z = rng() * 42 - 22;
    const length = 1 + rng() * 6;
    const bend = rng() * 2 - 1;
    ctx.globalAlpha = 0.09 + rng() * 0.16;
    for (const dx of [-0.57, 0.57]) {
      ctx.lineWidth = 0.12;
      ctx.beginPath();
      ctx.moveTo(x + dx, z);
      ctx.quadraticCurveTo(x + dx, z + length * 0.6, x + dx + bend, z + length);
      ctx.stroke();
    }
  }
  ctx.resetTransform();
  ctx.globalAlpha = 1;
  abrade(ctx, 87000, 118);

  // Scraped arcs and narrow drag marks cross plate seams and painted lines.
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(14, 26);
  if (mirrored) ctx.scale(-1, 1);
  for (let i = 0; i < 510; i++) {
    ctx.save();
    ctx.translate(rng() * 22 - 11, rng() * 48 - 24);
    ctx.rotate((rng() - 0.5) * 2.8);
    ctx.strokeStyle = rng() < 0.64 ? '#242122' : '#c6c7bf';
    const span = 0.14 + rng() ** 2 * 1.38;
    for (let j = 0; j < 4; j++) {
      ctx.beginPath();
      ctx.moveTo(j * 0.028, 0);
      ctx.lineWidth = 0.01 + rng() * 0.022;
      ctx.globalAlpha = rng() * 0.33;
      ctx.lineTo(j * 0.028 + rng() * 0.014, span * (0.36 + 0.64 * rng()));
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();

  // Distance to permanent cover, including the walkway overhang. Movable
  // elements get independent contact shadows that follow their visibility.
  ctx.scale(scale, scale);
  ctx.translate(14, 26);
  if (mirrored) ctx.scale(-1, 1);
  ctx.fillStyle = '#0b1018';
  for (const b of MAP_CARGO_SHIP.baseGeometry) {
    const catwalk = b.id === 'catwalk_east' || b.id === 'catwalk_west';
    if (b.id === 'deck_main' || b.id.startsWith('stair_') ||
        b.id.startsWith('ladder_') || (!catwalk && b.min.y > 0.05)) continue;
    for (let k = 1; k <= 14; k++) {
      const pad = (k / 14) ** 2 * (catwalk ? 1.1 : 0.74);
      ctx.globalAlpha = catwalk ? 0.044 : 0.102;
      ctx.fillRect(b.min.x - pad, b.min.z - pad, b.max.x - b.min.x + pad * 2, b.max.z - b.min.z + pad * 2);
    }
  }
  ctx.globalAlpha = 1;
  const shade = ctx.createLinearGradient(0, -5.6, 0, 5.6);
  shade.addColorStop(0, 'rgba(8,16,28,0)');
  shade.addColorStop(0.35, 'rgba(8,16,28,0.52)');
  shade.addColorStop(0.65, 'rgba(8,16,28,0.52)');
  shade.addColorStop(1, 'rgba(8,16,28,0)');
  ctx.fillStyle = shade;
  ctx.fillRect(-8.4, -5.6, 3.2, 11.2);
  const tex = new THREE.CanvasTexture(ctx.canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.userData.mirrored = mirrored;
  return tex;
}

export function applyPaint(mat: THREE.MeshStandardMaterial, layer: THREE.Texture, deck: boolean) {
  // The paint is lit and shadowed with the steel beneath it.
  mat.customProgramCacheKey = () => deck ? 'ship-deck' : 'freight';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.paint = { value: layer };
    if (deck) {
      shader.uniforms.deckNoise = { value: weatherMap() };
      shader.uniforms.deckSign = { value: layer.userData.mirrored ? -1 : 1 };
    }
    shader.vertexShader = 'varying vec3 panelPos;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\npanelPos = position;',
    );
    shader.fragmentShader = 'varying vec3 panelPos;\nuniform sampler2D paint;\n' + shader.fragmentShader.replace(
      '#include <map_fragment>',
      `#include <map_fragment>
      #ifdef USE_MAP
        vec4 ink = texture2D(paint, ${deck ? 'vMapUv / vec2(7., 13.)' : 'vMapUv'});
        ${deck ? `
        // Retain the metre-wide panel joints in the source tile. Layer
        // corrosion independently to avoid repeating the same weathering.
        vec2 metres = vMapUv * 4.;
        vec2 ship = (metres - vec2(14.,26.)) * vec2(deckSign, -1.);
        vec3 macro = texture2D(deckNoise, ship * 0.083).rgb;
        vec3 detail = texture2D(deckNoise, metres * mat2(.624,.393,-.393,.624)).rgb;
        vec2 cell = fract(vec2(metres.x - 0.5 * mod(floor(metres.y),2.), metres.y));
        vec2 edge = min(cell, 1. - cell);
        float seam = 1. - smoothstep(.002, .048, min(edge.x, edge.y));
        float age = macro.r * 0.54 + detail.r * 0.32 + detail.b * 0.14;
        float oxide = smoothstep(0.61,0.79,age + 0.11 * seam);
        float damp = 1. - smoothstep(0.21,0.40,macro.r + 0.05 * (detail.r - 0.5));
        float grit = detail.b - 0.5;
        diffuseColor.rgb *= vec3(1.32,1.30,1.22) * (0.62 + 0.67 * age + 0.27 * grit);
        diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.146,.060,.028),oxide * .76);
        diffuseColor.rgb *= (1. - .26 * seam - .24 * damp);
        ink.a *= clamp(0.38 + sampledDiffuseColor.g * 5.6 + grit * .46 - oxide * .38, 0.12, 0.95);
        float tunnel = (1. - smoothstep(1.47,1.66,abs(ship.x + 6.8))) *
                       (1. - smoothstep(4.9,5.62,abs(ship.y)));
        float lamp = length(vec2((ship.x + 6.8) * .65, ship.y - clamp(round(ship.y/2.8),-1.,1.)*2.8));
        totalEmissiveRadiance += vec3(.033,.041,.052) * tunnel * (1. - smoothstep(0.,1.55,lamp));`
        : `ink.a *= 0.72;
        // The closed asset is a unit cube. Only the tunnel has inner
        // corrugations, between 1.56 and 1.61 m from its local centre.
        if (abs(panelPos.x) > 1.5 && abs(panelPos.x) < 1.7) {
          ink.a = 0.;
          float endLight = smoothstep(2.2, 5.6, abs(panelPos.z));
          float lampDist = length(vec2(panelPos.y - 2.35, panelPos.z - clamp(round(panelPos.z / 2.8), -1., 1.) * 2.8));
          float glow = 1. - smoothstep(0., 1.65, lampDist);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.3,0.6,0.1))), 0.53);
          diffuseColor.rgb *= 0.4 + endLight * 0.5 + glow * 0.74;
          totalEmissiveRadiance += vec3(0.07, 0.08, 0.087) * glow * glow;
        }
        diffuseColor.rgb *= 0.6 + 0.4 * smoothstep(0., 0.21, 1. - vMapUv.y);`}
        diffuseColor.rgb = mix(diffuseColor.rgb, ink.rgb, ink.a);
      #endif`,
    );
    if (deck) {
      shader.fragmentShader = 'uniform sampler2D deckNoise;\nuniform float deckSign;\n' +
        shader.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        #ifdef USE_MAP
          roughnessFactor = clamp(roughnessFactor + .10 * grit + oxide * .18 - damp * .19, .48, 1.);
        #endif`);
    }
  };
}

// Shared tile for the unwrapped GLB beams and the instanced harbour. The
// long vertical channels simulate runoff, the finer octaves break up gloss.
let weatherTile: THREE.DataTexture | undefined;

function weatherMap() {
  if (weatherTile) return weatherTile;
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  const next = noise(444);
  const field = Float32Array.from({ length: size * size }, () => next());
  function sample(x: number, y: number, w: number, h: number) {
    const u = x * w / size, v = y * h / size;
    const i = Math.floor(u), j = Math.floor(v);
    const at = (dx: number, dy: number) => field[((j + dy) % h) * size + (i + dx) % w];
    const a = THREE.MathUtils.lerp(at(0, 0), at(1, 0), u - i);
    const b = THREE.MathUtils.lerp(at(0, 1), at(1, 1), u - i);
    return THREE.MathUtils.lerp(a, b, v - j);
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      data[i] = sample(x, y, 6, 6) * 100 + sample(x, y, 32, 32) * 77 + next() * 78;
      data[i + 1] = sample(x, y, 92, 5) * 125 + sample(x, y, 180, 18) * 80 + next() * 50;
      data[i + 2] = next() * 255;
      data[i + 3] = 255;
    }
  }
  weatherTile = new THREE.DataTexture(data, size, size);
  weatherTile.wrapS = weatherTile.wrapT = THREE.RepeatWrapping;
  weatherTile.generateMipmaps = true;
  weatherTile.minFilter = THREE.LinearMipmapLinearFilter;
  weatherTile.magFilter = THREE.LinearFilter;
  weatherTile.needsUpdate = true;
  return weatherTile;
}

export function weatherSteel(mat: THREE.MeshStandardMaterial) {
  mat.customProgramCacheKey = () => 'ship-steel';
  mat.onBeforeCompile = shader => {
    shader.uniforms.salt = { value: weatherMap() };
    shader.vertexShader = 'varying vec3 shipPoint;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vec4 p = vec4(transformed, 1.);
      #ifdef USE_INSTANCING
        p = instanceMatrix * p;
      #endif
      shipPoint = (modelMatrix * p).xyz;`,
    );
    shader.fragmentShader = 'varying vec3 shipPoint;\nuniform sampler2D salt;\n' + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 st = vec2(shipPoint.x + shipPoint.z, shipPoint.y + shipPoint.z * 0.38);
        vec3 grain = texture2D(salt, st * 0.46).rgb;
        vec3 runs = texture2D(salt, vec2(st.x, shipPoint.y) * 0.22).rgb;
        float foot = 1. - smoothstep(0., 0.45, shipPoint.y);
        float rust = smoothstep(0.67, 0.83, dot(runs.rg, vec2(0.34, 0.66)) + 0.18 * (grain.r - 0.5));
        diffuseColor.rgb *= (0.55 + 0.5 * grain.r + 0.4 * runs.g) * (1. - foot * 0.58);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.18, 0.065, 0.027), rust * (0.49 + foot * 0.34));`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + 0.31 * (grain.b - 0.5) + rust * 0.18, 0.24, 1.);`);
  };
}

// Four enamel signs on one sheet, submitted together. Each quad is flush to
// existing steel. Face winding and lettering stay readable in mirrored rooms.
export function buildShipSigns(parent: THREE.Group, mirrored: boolean) {
  const ctx = surface(1024, 1024);
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.translate(0, i * 256);
    const stern = i % 2 === 0;
    const gantry = i < 2;
    ctx.fillStyle = gantry ? '#e3b54c' : '#214b5c';
    ctx.fillRect(0, 0, 1024, 256);
    const text = gantry ? '#1e2529' : enamel;
    ctx.strokeStyle = ctx.fillStyle = text;
    ctx.lineWidth = 7;
    ctx.strokeRect(14, 14, 996, 228);
    ctx.font = '900 186px sans-serif';
    ctx.fillText(stern ? '01' : '02', 54, 193);
    ctx.fillRect(306, 41, 6, 172);
    ctx.font = '900 91px sans-serif';
    ctx.fillText(gantry ? 'SWL  32 t' : stern ? 'STERN' : 'BOW', 358, 127);
    ctx.font = 'bold 46px monospace';
    ctx.fillText(gantry ? 'KEEP CLEAR' : 'M/V  PETREL', 358, 194);
    for (const x of [36, 988]) {
      for (const y of [36, 220]) {
        ctx.fillStyle = '#323538';
        ctx.fillRect(x - 7, y - 7, 14, 14);
        ctx.fillStyle = '#c4c0af';
        ctx.fillRect(x - 5, y - 6, 10, 9);
      }
    }
    ctx.restore();
  }
  abrade(ctx, 9700, 6);
  const texture = new THREE.CanvasTexture(ctx.canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const vertices: number[] = [], uvs: number[] = [], indices: number[] = [];
  function plate(x: number, y: number, z: number, facing: number, width: number, row: number) {
    const start = vertices.length / 3;
    for (const v of [0, 1]) {
      for (const u of [0, 1]) {
        vertices.push(x + (u - 0.5) * width * facing, y + (v - 0.5) * width / 4, z);
        uvs.push(mirrored ? 1 - u : u, 1 - (row + 0.99 - v * 0.98) / 4);
      }
    }
    indices.push(start, start + 1, start + 2, start + 1, start + 3, start + 2);
  }
  for (const sign of [-1, 1]) {
    const row = sign > 0 ? 0 : 1;
    for (const face of [-1, 1]) plate(0, 9.94, 10.5 * sign + 0.57 + face * 0.06, face, 3.12, row);
    for (const x of [-4.5, 4.5]) plate(x, 1.76, sign * 25.47, -sign, 2.58, row + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ map: texture, alphaTest: 0.5, roughness: 0.68 });
  const signs = new THREE.Mesh(geometry, material);
  signs.receiveShadow = true;
  parent.add(signs);
  return () => {
    geometry.dispose();
    material.dispose();
    texture.dispose();
  };
}
