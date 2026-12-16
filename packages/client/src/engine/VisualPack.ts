import * as THREE from 'three';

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
    skyHex: '#355c82',
    fogHex: '#6c8dab',
    ambientIntensity: 0.65,
    sunIntensity: 1.55,
    gridLineAlpha: 0.35,
  },
  tactical_pbr: {
    id: 'tactical_pbr',
    name: 'Tactical PBR (Source 2 Daylight)',
    skyHex: '#5a9dd4',
    fogHex: '#c3d9ea',
    ambientIntensity: 0.45,
    sunIntensity: 2.35,
    gridLineAlpha: 0.14,
  },
  scifi_clean: {
    id: 'scifi_clean',
    name: 'Sci-Fi Clean (High Vis)',
    skyHex: '#0d1322',
    fogHex: '#0f1629',
    ambientIntensity: 0.58,
    sunIntensity: 1.45,
    gridLineAlpha: 0.45,
  },
};

export function getVisualPackDef(id: string): VisualPackDefinition {
  return VISUAL_PACKS[id] ?? VISUAL_PACKS.tactical_pbr;
}

export function applyWorldSpaceBoxUVs(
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
