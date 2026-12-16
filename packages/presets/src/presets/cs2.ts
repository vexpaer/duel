import {
  createDefaultCS2Ruleset,
  mergeRulesetOverrides,
  type MatchRuleset,
} from '@duel/core';

export const PRESET_CS2_DUEL_1V1: MatchRuleset = createDefaultCS2Ruleset();

export const PRESET_CS2_CARGO_SHIP: MatchRuleset = mergeRulesetOverrides(
  createDefaultCS2Ruleset(),
  {
    id: 'cs2_cargo_ship',
    name: 'CS2 Cargo Ship (运输船)',
    global: {
      match: {
        maxPlayers: 10,
        teamFormat: '5v5',
        winScore: 13,
        roundTimeSec: 90,
        freezeTimeSec: 3,
        postRoundTimeSec: 3,
        warmupEnabled: false,
      },
      visuals: {
        visualPack: 'tactical_pbr',
        hitmarkerEnabled: true,
      },
      rules: {
        economyMode: 'free_loadout',
        allowMidMatchSwap: 'anytime',
        allowLiveHostTuning: true,
      },
    },
    map: {
      selection: {
        mapId: 'cargo_ship',
      },
      layout: {
        spawnPolicy: 'team_fixed',
      },
    },
  },
);

export const PRESET_CS2_COMPETITIVE: MatchRuleset = mergeRulesetOverrides(
  createDefaultCS2Ruleset(),
  {
    id: 'cs2_competitive',
    name: 'CS2 Competitive (MR12 Economy)',
    global: {
      match: {
        maxPlayers: 10,
        teamFormat: '5v5',
        winScore: 13,
        roundTimeSec: 115,
        freezeTimeSec: 10,
        postRoundTimeSec: 4,
        warmupEnabled: true,
        warmupTimeSec: 20,
      },
      rules: {
        economyMode: 'round_economy',
        allowMidMatchSwap: 'spawn_zone',
      },
    },
    map: {
      selection: {
        mapId: 'duel_warehouse',
      },
      layout: {
        spawnPolicy: 'team_fixed',
      },
    },
  },
);

export const PRESET_CS2_SANDBOX: MatchRuleset = mergeRulesetOverrides(
  createDefaultCS2Ruleset(),
  {
    id: 'cs2_sandbox',
    name: 'CS2 Practice & Sandbox',
    global: {
      match: {
        mode: 'sandbox',
        maxPlayers: 10,
        teamFormat: 'ffa',
        winScore: 99,
        roundTimeSec: 300,
        freezeTimeSec: 0,
      },
      visuals: {
        showDamageNumbers: 'on',
        hitmarkerEnabled: true,
      },
      rules: {
        economyMode: 'free_loadout',
        allowMidMatchSwap: 'anytime',
        allowLiveHostTuning: true,
      },
    },
    arsenal: {
      gunplay: {
        ammoMode: 'infinite_reserve',
      },
      throwables: {
        trajectoryPreview: 'always',
      },
    },
  },
);
