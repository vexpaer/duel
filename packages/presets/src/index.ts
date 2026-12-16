import type { MapDocument, MatchRuleset } from '@duel/core';
import {
  PRESET_CS2_CARGO_SHIP,
  PRESET_CS2_COMPETITIVE,
  PRESET_CS2_DUEL_1V1,
  PRESET_CS2_SANDBOX,
} from './presets/cs2';
import {
  PRESET_OVERWATCH2_PREVIEW,
  PRESET_THE_FINALS_PREVIEW,
  PRESET_TITANFALL2_PREVIEW,
  PRESET_VALORANT_PREVIEW,
} from './presets/otherGenres';
import { MAP_AIM_REDLINE_DUEL } from './maps/aimRedlineDuel';
import { MAP_CARGO_SHIP } from './maps/cargoShip';
import { MAP_DUEL_WAREHOUSE } from './maps/duelWarehouse';

export const PRESETS: MatchRuleset[] = [
  PRESET_CS2_DUEL_1V1,
  PRESET_CS2_CARGO_SHIP,
  PRESET_CS2_COMPETITIVE,
  PRESET_CS2_SANDBOX,
  PRESET_VALORANT_PREVIEW,
  PRESET_TITANFALL2_PREVIEW,
  PRESET_THE_FINALS_PREVIEW,
  PRESET_OVERWATCH2_PREVIEW,
];

export const MAPS: MapDocument[] = [MAP_AIM_REDLINE_DUEL, MAP_CARGO_SHIP, MAP_DUEL_WAREHOUSE];

export function getPresetById(id: string): MatchRuleset {
  return PRESETS.find((p) => p.id === id) ?? PRESET_CS2_DUEL_1V1;
}

export function getMapById(id: string): MapDocument {
  return MAPS.find((m) => m.id === id) ?? MAP_AIM_REDLINE_DUEL;
}

export * from './presets/cs2';
export * from './presets/otherGenres';
export * from './maps/aimRedlineDuel';
export * from './maps/cargoShip';
export * from './maps/duelWarehouse';
