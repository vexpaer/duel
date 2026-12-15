import {
  createDefaultCS2Ruleset,
  mergeRulesetOverrides,
  type MatchRuleset,
} from '@duel/core';

export const PRESET_VALORANT_PREVIEW: MatchRuleset = mergeRulesetOverrides(
  createDefaultCS2Ruleset(),
  {
    id: 'valorant_preview',
    name: 'Valorant (Movement & Gunplay Preview)',
    global: {
      match: {
        presetBase: 'valorant',
        mode: 'duel_1v1',
        winScore: 13,
      },
      visuals: {
        fovPolicy: 'locked_uniform',
        fovDefault: 103,
        fovMin: 103,
        fovMax: 103,
        enemyOutlineMode: 'line_of_sight',
        hitmarkerEnabled: true,
      },
      vitality: {
        armorSystem: 'val_shield',
        maxArmor: 50,
        helmetEnabled: false,
      },
    },
    movement: {
      ground: {
        accelModel: 'valorant_dual_brake',
        baseSpeed: 6.75,
        walkSpeedScale: 0.55,
        groundAccel: 38.0,
        groundFriction: 8.5,
      },
      crouch: {
        speedScale: 0.45,
        heightRatio: 0.71,
        airCrouchJumpEnabled: false,
      },
      air: {
        gravity: 21.5,
        jumpHeight: 1.15,
        airControlModel: 'direct_control',
        airAccel: 6.5,
      },
      bhop: {
        speedCapMultiplier: 1.02,
      },
      interaction: {
        taggingEnabled: true,
        taggingStrength: 0.75,
        taggingDurationSec: 0.5,
      },
    },
    arsenal: {
      gunplay: {
        accurateSpeedRatioOverride: 0.275,
        recoilModelOverride: 'semi_random_sway',
      },
    },
  },
);

export const PRESET_TITANFALL2_PREVIEW: MatchRuleset = mergeRulesetOverrides(
  createDefaultCS2Ruleset(),
  {
    id: 'titanfall2_preview',
    name: 'Titanfall 2 (Wallrun + Slide-Hop + Lurch)',
    global: {
      match: {
        presetBase: 'titanfall2',
        mode: 'duel_1v1',
        winScore: 10,
      },
      visuals: {
        fovDefault: 110,
        hitmarkerEnabled: true,
      },
      vitality: {
        maxHealth: 100,
        armorSystem: 'none',
        maxArmor: 0,
        autoRegenEnabled: true,
        autoRegenDelaySec: 4.0,
        autoRegenRatePerSec: 35,
        fallDamageEnabled: false,
      },
    },
    movement: {
      ground: {
        accelModel: 'source_quake',
        baseSpeed: 6.6,
        groundAccel: 10.0,
        groundFriction: 5.5,
        weaponWeightScale: 0.0,
      },
      sprint: {
        enabled: true,
        speedScale: 1.18,
        sprintToFireMs: 0,
        allowAutoSprint: true,
      },
      air: {
        gravity: 19.05,
        jumpHeight: 1.32,
        airAccel: 18.0,
        airSpeedCap: 0.85,
        extraAirJumps: 1,
        extraJumpRedirect: 0.85,
        lurchEnabled: true,
        lurchWindowSec: 0.45,
        lurchStrength: 0.38,
      },
      bhop: {
        autoBhop: false,
        landingSlowdown: 0.0,
        speedRetention: 1.0,
        speedCapMultiplier: 3.5,
        overCapDecay: 0.0,
      },
      slide: {
        enabled: true,
        minTriggerSpeed: 5.2,
        initialBoost: 3.8,
        maxSpeed: 18.0,
        friction: 1.15,
        slideHopEnabled: true,
        spreadScale: 1.0,
      },
      wallrun: {
        enabled: true,
        minEntrySpeed: 4.0,
        speedMultiplier: 1.55,
        gravityScale: 0.08,
        maxDurationSec: 3.2,
        cameraTiltDeg: 14,
        walljumpUpVelocity: 7.2,
        walljumpAwayVelocity: 6.8,
        walljumpForwardBoost: 2.6,
      },
      interaction: {
        taggingEnabled: false,
      },
    },
    arsenal: {
      gunplay: {
        moveInaccuracyScale: 0.1,
        airInaccuracyScale: 0.25,
      },
    },
    map: {
      layout: {
        mapScale: 1.15,
        parkourLayerEnabled: true,
      },
      interactives: {
        mapJumpPadsEnabled: true,
        wallrunSurfacePolicy: 'all_vertical_walls',
      },
    },
  },
);

export const PRESET_THE_FINALS_PREVIEW: MatchRuleset = mergeRulesetOverrides(
  createDefaultCS2Ruleset(),
  {
    id: 'the_finals_preview',
    name: 'The Finals (Medium Build + Destruction Preview)',
    global: {
      match: {
        presetBase: 'the_finals',
        mode: 'duel_1v1',
        winScore: 9,
      },
      visuals: {
        fovDefault: 105,
        showEnemyHealthBar: 'in_sight',
        hitmarkerEnabled: true,
      },
      vitality: {
        bodyClassMode: 'light_medium_heavy',
        maxHealth: 250,
        armorSystem: 'none',
        maxArmor: 0,
        autoRegenEnabled: true,
        autoRegenDelaySec: 10.0,
        autoRegenRatePerSec: 35,
      },
    },
    movement: {
      ground: {
        accelModel: 'source_quake',
        baseSpeed: 4.6,
        groundAccel: 14.0,
        groundFriction: 7.0,
        weaponWeightScale: 0.2,
        adsSpeedScale: 0.72,
      },
      sprint: {
        enabled: true,
        speedScale: 1.37,
        directionRule: 'forward_diagonal',
      },
      air: {
        gravity: 19.6,
        jumpHeight: 1.18,
        airControlModel: 'direct_control',
        airAccel: 10,
      },
      slide: {
        enabled: true,
        minTriggerSpeed: 4.5,
        initialBoost: 2.2,
        maxSpeed: 12.0,
        friction: 1.8,
        slideHopEnabled: false,
      },
      wallrun: {
        mantleEnabled: true,
      },
      interaction: {
        taggingEnabled: false,
      },
    },
    arsenal: {
      gunplay: {
        ammoMode: 'infinite_reserve',
        moveInaccuracyScale: 0.45,
      },
    },
    map: {
      interactives: {
        mapJumpPadsEnabled: true,
        mapZiplinesEnabled: true,
      },
      destruction: {
        level: 'light_walls',
        explosiveDestructionScale: 1.5,
      },
    },
  },
);

export const PRESET_OVERWATCH2_PREVIEW: MatchRuleset = mergeRulesetOverrides(
  createDefaultCS2Ruleset(),
  {
    id: 'overwatch2_preview',
    name: 'Overwatch 2 (Zero-Inertia AD Tracking Preview)',
    global: {
      match: {
        presetBase: 'overwatch',
        mode: 'duel_1v1',
        winScore: 9,
      },
      visuals: {
        fovDefault: 103,
        enemyOutlineMode: 'always_high_contrast',
        showEnemyHealthBar: 'in_sight',
        hitmarkerEnabled: true,
      },
      vitality: {
        maxHealth: 250,
        armorSystem: 'ow_layered',
        maxArmor: 0,
        autoRegenEnabled: true,
        autoRegenDelaySec: 5.0,
        autoRegenRatePerSec: 20,
        fallDamageEnabled: false,
      },
    },
    movement: {
      ground: {
        accelModel: 'instant_arcade',
        baseSpeed: 5.5,
        backpedalScale: 0.9,
        groundAccel: 110.0,
        groundFriction: 20.0,
        weaponWeightScale: 0.0,
      },
      air: {
        gravity: 19.0,
        jumpHeight: 1.05,
        airControlModel: 'direct_control',
        airAccel: 12.0,
      },
      interaction: {
        taggingEnabled: false,
      },
    },
    arsenal: {
      gunplay: {
        moveInaccuracyScale: 0.0,
        airInaccuracyScale: 0.0,
        recoilModelOverride: 'visual_kick_only',
        recoilScale: 0.25,
        ammoMode: 'infinite_reserve',
      },
    },
  },
);
