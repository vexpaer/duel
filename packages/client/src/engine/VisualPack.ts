import * as THREE from 'three';
import type { MaterialType, TeamId } from '@duel/core';

export type VisualPackId = 'whitebox_pro' | 'tactical_pbr' | 'scifi_clean' | 'custom_manifest';

export interface VisualPackDefinition {
  id: VisualPackId;
  name: string;
  skyHex: string;
  fogHex: string;
  ambientIntensity: number;
  sunIntensity: number;
  gridLineAlpha: number;
}

export const VISUAL_PACKS: Record<string, VisualPackDefinition> = {
  whitebox_pro: {
    id: 'whitebox_pro',
    name: 'Whitebox Pro (Competitive)',
    skyHex: '#151922',
    fogHex: '#151922',
    ambientIntensity: 0.72,
    sunIntensity: 1.15,
    gridLineAlpha: 0.35,
  },
  tactical_pbr: {
    id: 'tactical_pbr',
    name: 'Tactical PBR (High Contrast)',
    skyHex: '#1c2430',
    fogHex: '#1e2734',
    ambientIntensity: 0.58,
    sunIntensity: 1.45,
    gridLineAlpha: 0.16,
  },
  scifi_clean: {
    id: 'scifi_clean',
    name: 'Sci-Fi Clean (High Vis)',
    skyHex: '#0d1322',
    fogHex: '#0f1629',
    ambientIntensity: 0.78,
    sunIntensity: 1.25,
    gridLineAlpha: 0.45,
  },
};

export function getVisualPackDef(id: string): VisualPackDefinition {
  return VISUAL_PACKS[id] ?? VISUAL_PACKS.whitebox_pro;
}

const MATERIAL_PALETTES: Record<
  MaterialType,
  { whitebox: string; tactical: string; line: string; rough: number; metal: number; opacity?: number }
> = {
  concrete: { whitebox: '#3b424f', tactical: '#4e535c', line: '#64748b', rough: 0.85, metal: 0.05 },
  brick: { whitebox: '#6d4a44', tactical: '#7f4438', line: '#a16258', rough: 0.88, metal: 0.02 },
  wood: { whitebox: '#9a6e42', tactical: '#8f5d32', line: '#c29058', rough: 0.78, metal: 0.02 },
  plaster: { whitebox: '#8a8275', tactical: '#a69d8e', line: '#b5ada0', rough: 0.9, metal: 0.0 },
  glass: {
    whitebox: '#67c8f0',
    tactical: '#88d8f7',
    line: '#bae6fd',
    rough: 0.1,
    metal: 0.15,
    opacity: 0.38,
  },
  metal: { whitebox: '#536073', tactical: '#475569', line: '#94a3b8', rough: 0.42, metal: 0.75 },
  steel: { whitebox: '#36556e', tactical: '#284b63', line: '#60a5fa', rough: 0.35, metal: 0.88 },
  ground: { whitebox: '#2c313b', tactical: '#343840', line: '#475569', rough: 0.95, metal: 0.0 },
};

const textureCache = new Map<string, THREE.CanvasTexture>();

export function createMeterGridTexture(
  baseHex: string,
  lineHex: string,
  packId: string,
  material: MaterialType,
): THREE.CanvasTexture {
  const key = `${packId}_${material}_${baseHex}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, size, size);

    if (packId === 'tactical_pbr') {
      // Subtle surface grain / wood planks / brick seams
      ctx.fillStyle = 'rgba(0,0,0,0.08)';
      if (material === 'wood') {
        for (let y = 0; y < size; y += 32) {
          ctx.fillRect(0, y, size, 2);
        }
      } else if (material === 'brick') {
        for (let y = 0; y < size; y += 32) {
          ctx.fillRect(0, y, size, 2);
          const off = (y / 32) % 2 === 0 ? 0 : 32;
          for (let x = off; x < size; x += 64) ctx.fillRect(x, y, 2, 32);
        }
      } else {
        for (let i = 0; i < 240; i++) {
          const rx = (i * 73) % size;
          const ry = (i * 137) % size;
          ctx.fillRect(rx, ry, 4, 4);
        }
      }
    }

    // 0.25m sub-grid
    ctx.strokeStyle = lineHex;
    ctx.globalAlpha = packId === 'tactical_pbr' ? 0.14 : 0.22;
    ctx.lineWidth = 1;
    for (let p = 64; p < size; p += 64) {
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }

    // 1.0m major grid border
    ctx.globalAlpha = packId === 'tactical_pbr' ? 0.25 : 0.55;
    ctx.lineWidth = 3;
    ctx.strokeRect(1.5, 1.5, size - 3, size - 3);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  textureCache.set(key, tex);
  return tex;
}

export function createWorldBoxMaterial(
  material: MaterialType,
  packId: string,
  colorHint?: string,
): THREE.MeshStandardMaterial {
  const pal = MATERIAL_PALETTES[material] ?? MATERIAL_PALETTES.concrete;
  const baseHex = colorHint ?? (packId === 'tactical_pbr' ? pal.tactical : pal.whitebox);
  const tex = createMeterGridTexture(baseHex, pal.line, packId, material);

  const isGlass = material === 'glass';
  return new THREE.MeshStandardMaterial({
    map: tex,
    roughness: pal.rough,
    metalness: pal.metal,
    transparent: isGlass,
    opacity: isGlass ? pal.opacity ?? 0.38 : 1.0,
    depthWrite: !isGlass,
  });
}

/**
 * Scales BoxGeometry UVs so each texture tile corresponds cleanly to 1m x 1m world units.
 */
export function applyWorldSpaceBoxUVs(
  geo: THREE.BoxGeometry,
  sx: number,
  sy: number,
  sz: number,
): void {
  const uv = geo.attributes.uv;
  if (!uv) return;
  // BoxGeometry face order: +X (sz, sy), -X (sz, sy), +Y (sx, sz), -Y (sx, sz), +Z (sx, sy), -Z (sx, sy)
  const faceScales: Array<[number, number]> = [
    [sz, sy],
    [sz, sy],
    [sx, sz],
    [sx, sz],
    [sx, sy],
    [sx, sy],
  ];
  for (let f = 0; f < 6; f++) {
    const [uScale, vScale] = faceScales[f];
    for (let v = 0; v < 4; v++) {
      const idx = f * 4 + v;
      uv.setXY(idx, uv.getX(idx) * uScale, uv.getY(idx) * vScale);
    }
  }
  uv.needsUpdate = true;
}

export interface CharacterRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  headMesh: THREE.Mesh;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  weaponMount: THREE.Group;
  xrayGroup: THREE.Group;
  currentWeaponId: string;
}

export function createCharacterRig(team: TeamId): CharacterRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const isT = team === 'T';
  const primaryHex = isT ? 0xe07a2f : team === 'CT' ? 0x2f8be0 : 0x9333ea;
  const darkHex = isT ? 0x3b2a1e : team === 'CT' ? 0x1e2c3b : 0x2a1e3b;
  const skinHex = 0xd6b49c;

  const torsoMat = new THREE.MeshStandardMaterial({
    color: primaryHex,
    roughness: 0.55,
    metalness: 0.1,
  });
  const limbMat = new THREE.MeshStandardMaterial({
    color: darkHex,
    roughness: 0.65,
    metalness: 0.1,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: isT ? 0xc29c7e : 0x385470,
    roughness: 0.45,
  });

  // Legs (0..0.86m)
  const legGeo = new THREE.BoxGeometry(0.18, 0.84, 0.2);
  const leftLeg = new THREE.Mesh(legGeo, limbMat);
  leftLeg.position.set(-0.12, 0.42, 0);
  const rightLeg = new THREE.Mesh(legGeo, limbMat);
  rightLeg.position.set(0.12, 0.42, 0);
  bodyGroup.add(leftLeg, rightLeg);

  // Torso (0.86..1.48m)
  const torsoGeo = new THREE.BoxGeometry(0.46, 0.62, 0.26);
  const torso = new THREE.Mesh(torsoGeo, torsoMat);
  torso.position.set(0, 1.17, 0);
  bodyGroup.add(torso);

  // Arms holding weapon forward (-Z)
  const armGeo = new THREE.BoxGeometry(0.13, 0.13, 0.42);
  const leftArm = new THREE.Mesh(armGeo, limbMat);
  leftArm.position.set(-0.26, 1.32, -0.18);
  leftArm.rotation.y = -0.3;
  const rightArm = new THREE.Mesh(armGeo, limbMat);
  rightArm.position.set(0.26, 1.32, -0.18);
  rightArm.rotation.y = 0.2;
  bodyGroup.add(leftArm, rightArm);

  // Head (center ~1.64m)
  const headGeo = new THREE.SphereGeometry(0.125, 14, 12);
  const headMesh = new THREE.Mesh(headGeo, headMat);
  headMesh.position.set(0, 1.65, 0);
  bodyGroup.add(headMesh);

  // Visor/face strip so facing direction (-Z) is unmistakable
  const visorGeo = new THREE.BoxGeometry(0.18, 0.06, 0.05);
  const visorMat = new THREE.MeshBasicMaterial({ color: isT ? 0xfbbf24 : 0x38bdf8 });
  const visor = new THREE.Mesh(visorGeo, visorMat);
  visor.position.set(0, 1.66, -0.11);
  bodyGroup.add(visor);
  void skinHex;

  // Third-person weapon mount
  const weaponMount = new THREE.Group();
  weaponMount.position.set(0.16, 1.3, -0.35);
  bodyGroup.add(weaponMount);

  // X-Ray Silhouette Group (depthTest disabled for Replay Theater)
  const xrayGroup = new THREE.Group();
  const xrayMat = new THREE.MeshBasicMaterial({
    color: isT ? 0xf97316 : 0x38bdf8,
    wireframe: true,
    transparent: true,
    opacity: 0.72,
    depthTest: false,
    depthWrite: false,
  });
  const xrayBody = new THREE.Mesh(new THREE.BoxGeometry(0.56, 1.5, 0.34), xrayMat);
  xrayBody.position.set(0, 0.75, 0);
  const xrayHead = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), xrayMat);
  xrayHead.position.set(0, 1.65, 0);
  xrayGroup.add(xrayBody, xrayHead);
  xrayGroup.visible = false;
  xrayGroup.renderOrder = 999;
  bodyGroup.add(xrayGroup);

  return {
    root,
    bodyGroup,
    headMesh,
    leftLeg,
    rightLeg,
    weaponMount,
    xrayGroup,
    currentWeaponId: '',
  };
}

/**
 * Builds distinct, crisp stylized 3D viewmodel/world weapon silhouettes for every CS2 weapon & grenade.
 */
export function buildWeaponMesh(weaponId: string, isViewmodel = true): THREE.Group {
  const g = new THREE.Group();
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x22262e, roughness: 0.38, metalness: 0.8 });
  const steelMetal = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.3, metalness: 0.88 });
  const chromeMetal = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.2, metalness: 0.95 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x8b5228, roughness: 0.72, metalness: 0.05 });
  const oliveMat = new THREE.MeshStandardMaterial({ color: 0x365336, roughness: 0.65, metalness: 0.1 });

  const addBox = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    rx = 0,
  ) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.rotation.x = rx;
    g.add(m);
    return m;
  };

  if (weaponId === 'cs2_ak47') {
    addBox(0.055, 0.08, 0.36, 0, 0, -0.1, darkMetal); // receiver
    addBox(0.045, 0.06, 0.22, 0, -0.02, 0.18, woodMat, 0.12); // stock
    addBox(0.05, 0.06, 0.2, 0, 0.0, -0.36, woodMat); // handguard
    addBox(0.018, 0.018, 0.32, 0, 0.01, -0.52, steelMetal); // barrel
    addBox(0.036, 0.16, 0.065, 0, -0.11, -0.18, woodMat, 0.25); // curved mag
    addBox(0.036, 0.1, 0.042, 0, -0.09, 0.04, woodMat, -0.25); // grip
  } else if (weaponId === 'cs2_m4a4' || weaponId === 'cs2_m4a1s') {
    addBox(0.055, 0.08, 0.34, 0, 0, -0.1, darkMetal);
    addBox(0.045, 0.07, 0.22, 0, -0.01, 0.18, darkMetal); // buffer stock
    addBox(0.052, 0.065, 0.24, 0, 0.005, -0.38, steelMetal); // rail shroud
    addBox(0.018, 0.018, 0.26, 0, 0.01, -0.56, darkMetal); // barrel
    if (weaponId === 'cs2_m4a1s') {
      const sup = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.2, 10), darkMetal);
      sup.rotation.x = Math.PI / 2;
      sup.position.set(0, 0.01, -0.72);
      g.add(sup);
    }
    addBox(0.034, 0.14, 0.058, 0, -0.1, -0.16, steelMetal, 0.1);
    addBox(0.036, 0.09, 0.04, 0, -0.08, 0.03, darkMetal, -0.25);
    addBox(0.02, 0.035, 0.06, 0, 0.055, -0.08, steelMetal); // iron sight
  } else if (weaponId === 'cs2_awp' || weaponId === 'cs2_ssg08') {
    const bodyMat = weaponId === 'cs2_awp' ? oliveMat : darkMetal;
    addBox(0.055, 0.075, 0.54, 0, -0.01, -0.12, bodyMat);
    addBox(0.02, 0.02, 0.45, 0, 0.02, -0.58, darkMetal); // long barrel
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.28, 12), darkMetal);
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0, 0.065, -0.14);
    g.add(scope);
    addBox(0.035, 0.09, 0.04, 0, -0.08, 0.06, bodyMat, -0.2);
  } else if (weaponId === 'cs2_mp9') {
    addBox(0.05, 0.08, 0.3, 0, 0, -0.12, darkMetal);
    addBox(0.022, 0.022, 0.12, 0, 0.01, -0.32, steelMetal);
    addBox(0.032, 0.15, 0.042, 0, -0.11, -0.06, darkMetal, -0.08);
    addBox(0.028, 0.08, 0.032, 0, -0.08, -0.22, darkMetal, 0.1);
  } else if (weaponId === 'cs2_deagle') {
    addBox(0.038, 0.045, 0.24, 0, 0.02, -0.15, chromeMetal); // heavy slide
    addBox(0.034, 0.025, 0.18, 0, -0.01, -0.12, darkMetal);
    addBox(0.034, 0.1, 0.048, 0, -0.05, -0.02, darkMetal, -0.25);
  } else if (weaponId === 'cs2_usps' || weaponId === 'cs2_glock') {
    addBox(0.032, 0.036, 0.2, 0, 0.015, -0.13, darkMetal);
    addBox(0.03, 0.09, 0.042, 0, -0.045, -0.02, steelMetal, -0.25);
    if (weaponId === 'cs2_usps') {
      const sup = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.16, 10), darkMetal);
      sup.rotation.x = Math.PI / 2;
      sup.position.set(0, 0.015, -0.31);
      g.add(sup);
    }
  } else if (weaponId === 'cs2_knife') {
    addBox(0.022, 0.028, 0.11, 0, -0.01, -0.04, darkMetal);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.032, 0.18), chromeMetal);
    blade.position.set(0, 0.0, -0.18);
    g.add(blade);
    if (isViewmodel) {
      g.rotation.set(0.25, 0.45, -0.3);
    }
  } else {
    // Grenades
    const color =
      weaponId === 'cs2_flashbang'
        ? 0xdbeafe
        : weaponId === 'cs2_smoke'
          ? 0x9ca3af
          : weaponId === 'cs2_hegrenade'
            ? 0x3f6212
            : 0xd97706;
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.2 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.11, 12), mat);
    body.position.set(0, 0, -0.14);
    g.add(body);
  }

  // First-person gloves/arms stub
  if (isViewmodel) {
    const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x27272a, roughness: 0.8 });
    const rightArm = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.085, 0.38), sleeveMat);
    rightArm.position.set(0.04, -0.08, 0.22);
    rightArm.rotation.set(0.18, 0.12, 0);
    g.add(rightArm);
  }

  return g;
}
