import { z } from 'zod';
import type { MapDocument } from '@duel/core';

const Vec3Schema = z.object({
  x: z.number(),
  y: z.number(),
  z: z.number(),
});

const MaterialSchema = z.enum([
  'concrete',
  'brick',
  'wood',
  'plaster',
  'glass',
  'metal',
  'steel',
  'ground',
]);

const LayerTagSchema = z.enum(['standard', 'cover_minimal', 'cover_dense', 'parkour_ext']);

export const MapDocumentSchema = z.object({
  version: z.number().int().min(1),
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string(),
  tags: z.array(z.string()),
  bounds: z.object({
    min: Vec3Schema,
    max: Vec3Schema,
  }),
  baseGeometry: z.array(
    z.object({
      id: z.string(),
      min: Vec3Schema,
      max: Vec3Schema,
      material: MaterialSchema,
      colorHint: z.string().optional(),
      layerTag: LayerTagSchema.optional(),
      wallrunAllowed: z.boolean().optional(),
    }),
  ),
  structuralElements: z.array(
    z.object({
      id: z.number().int(),
      name: z.string().optional(),
      min: Vec3Schema,
      max: Vec3Schema,
      material: MaterialSchema,
      destructible: z.boolean(),
      maxHp: z.number().min(1),
      layerTag: LayerTagSchema.optional(),
      colorHint: z.string().optional(),
      wallrunAllowed: z.boolean().optional(),
      gridSubdivision: z
        .object({
          nx: z.number().int().min(1),
          ny: z.number().int().min(1),
          nz: z.number().int().min(1),
        })
        .optional(),
    }),
  ),
  semanticZones: z.array(
    z.object({
      id: z.string(),
      kind: z.enum([
        'spawn_t',
        'spawn_ct',
        'spawn_ffa',
        'duel_lane',
        'buy_zone_t',
        'buy_zone_ct',
        'ladder',
        'wallrun_surface',
        'out_of_bounds',
      ]),
      min: Vec3Schema,
      max: Vec3Schema,
      yaw: z.number().optional(),
      laneIndex: z.number().int().optional(),
      ladderNormal: Vec3Schema.optional(),
    }),
  ),
  interactives: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(['jump_pad', 'zipline']),
      position: Vec3Schema,
      endPosition: Vec3Schema.optional(),
      normal: Vec3Schema.optional(),
      power: z.number().optional(),
    }),
  ),
  visualAnchors: z
    .array(
      z.object({
        id: z.string(),
        assetKey: z.string(),
        position: Vec3Schema,
        rotationEuler: Vec3Schema.optional(),
        scale: Vec3Schema.optional(),
      }),
    )
    .optional(),
});

export function parseMapDocument(input: unknown): MapDocument {
  return MapDocumentSchema.parse(input) as MapDocument;
}
