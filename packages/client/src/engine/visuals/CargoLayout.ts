import type { IWorldQuery } from '@duel/core';

// The environment GLB and paint atlas are authored in metres. Derive the
// transform from resolved colliders (including replay and mirrored rooms).
export function cargoLayout(boxes: ReturnType<IWorldQuery['getRenderBoxes']>) {
  const deck = boxes.find(b => b.id === 'deck_main');
  const tunnel = boxes.find(b => b.id === 'west_tunnel_roof');
  const scale = deck ? (deck.max.x - deck.min.x) / 28 : 1;
  const mirrored = !!tunnel && tunnel.min.x > 0;
  const xScale = mirrored ? -scale : scale;
  return { scale, xScale, mirrored, tunnelX: -6.8 * xScale };
}

// Positions shared by the painted oxidation and the instanced grating.
export const deckDrains: ReadonlyArray<readonly [number, number]> =
  [[1.82, 20.7], [3.48, 11.2], [3.48, 3.1], [9.42, 17.52]]
    .flatMap(([x, z]) => [[x, z], [-x, z]] as const);
