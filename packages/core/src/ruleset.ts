import { z } from 'zod';

export const PresetBaseSchema = z.enum([
  'cs2',
  'valorant',
  'overwatch',
  'titanfall2',
  'the_finals',
  'custom',
]);
export type PresetBase = z.infer<typeof PresetBaseSchema>;

export const GlobalConfigSchema = z.object({
  match: z.object({
    presetBase: PresetBaseSchema,
    mode: z.enum([
      'duel_1v1',
      'arena_1v1_ladder',
      'round_elimination',
      'tdm',
      'ffa',
      'defuse',
      'control',
      'sandbox',
    ]),
    maxPlayers: z.number().int().min(1).max(10),
    teamFormat: z.enum(['1v1', '2v2', '3v3', '4v4', '5v5', 'ffa']),
    allowSpectators: z.boolean(),
    maxSpectators: z.number().int().min(0).max(6),
    winScore: z.number().int().min(1).max(100),
    halftimeSwap: z.boolean(),
    overtimeMode: z.enum(['none', 'win_by_two', 'sudden_death']),
    roundTimeSec: z.number().min(15).max(300),
    freezeTimeSec: z.number().min(0).max(20),
    postRoundTimeSec: z.number().min(1).max(10),
    warmupEnabled: z.boolean(),
    warmupTimeSec: z.number().min(0).max(300),
    respawnDelaySec: z.number().min(0).max(15),
    spawnProtectionSec: z.number().min(0).max(5),
    friendlyFire: z.boolean(),
    friendlyFireScale: z.number().min(0).max(1),
  }),
  visuals: z.object({
    visualPack: z.enum(['whitebox_pro', 'tactical_pbr', 'scifi_clean', 'custom_manifest']),
    visualPackPolicy: z.enum(['default_allow_override', 'force_room']),
    lightingPreset: z.enum(['daylight_comp', 'overcast', 'dusk', 'night_contrast']),
    fovPolicy: z.enum(['range_limited', 'locked_uniform']),
    fovDefault: z.number().min(70).max(125),
    fovMin: z.number().min(70).max(125),
    fovMax: z.number().min(70).max(130),
    enemyOutlineMode: z.enum(['off', 'line_of_sight', 'always_high_contrast']),
    showEnemyHealthBar: z.enum(['off', 'on_hit', 'in_sight']),
    showDamageNumbers: z.enum(['off', 'sandbox_only', 'on']),
    hitmarkerEnabled: z.boolean(),
    radarMode: z.enum(['off', 'teammates_only', 'competitive_los', 'always_reveal']),
    allowThirdPerson: z.boolean(),
  }),
  vitality: z.object({
    bodyClassMode: z.enum(['uniform', 'light_medium_heavy']),
    hitboxScale: z.number().min(0.7).max(1.5),
    headHitboxScale: z.number().min(0.8).max(1.5),
    maxHealth: z.number().int().min(1).max(1000),
    armorSystem: z.enum(['none', 'cs_kevlar', 'val_shield', 'ow_layered']),
    maxArmor: z.number().int().min(0).max(500),
    helmetEnabled: z.boolean(),
    autoRegenEnabled: z.boolean(),
    autoRegenDelaySec: z.number().min(0.5).max(15),
    autoRegenRatePerSec: z.number().min(1).max(100),
    killHealAmount: z.number().min(0).max(200),
    killInstantReload: z.boolean(),
    fallDamageEnabled: z.boolean(),
    fallSafeHeight: z.number().min(1).max(20),
    fallDamageScale: z.number().min(0).max(3),
    selfDamageScale: z.number().min(0).max(1),
  }),
  rules: z.object({
    tickRate: z.union([z.literal(64), z.literal(128)]),
    lagCompMaxMs: z.number().min(0).max(250),
    economyMode: z.enum(['free_loadout', 'round_economy', 'arena_weapon_cycle', 'hero_kit']),
    allowMidMatchSwap: z.enum(['never', 'respawn_only', 'spawn_zone', 'anytime']),
    allowLiveHostTuning: z.boolean(),
    footstepAudioScale: z.number().min(0).max(2),
    soundOcclusionEnabled: z.boolean(),
    allowMovementHud: z.boolean(),
    replayRecordingEnabled: z.boolean(),
    replayVisibility: z.enum(['room_only', 'shareable_code']),
    killcamEnabled: z.boolean(),
  }),
});

export const MovementConfigSchema = z.object({
  ground: z.object({
    accelModel: z.enum(['source_quake', 'valorant_dual_brake', 'instant_arcade', 'heavy_inertia']),
    baseSpeed: z.number().min(2).max(15),
    walkSpeedScale: z.number().min(0.3).max(0.9),
    walkSilentFootsteps: z.boolean(),
    backpedalScale: z.number().min(0.6).max(1.0),
    strafeScale: z.number().min(0.7).max(1.0),
    groundAccel: z.number().min(1).max(150),
    groundFriction: z.number().min(0.5).max(30),
    stopSpeed: z.number().min(0.5).max(5),
    counterStrafeBonus: z.number().min(1).max(2.5),
    weaponWeightScale: z.number().min(0).max(1.5),
    adsSpeedScale: z.number().min(0.2).max(1.0),
  }),
  sprint: z.object({
    enabled: z.boolean(),
    speedScale: z.number().min(1.0).max(2.0),
    directionRule: z.enum(['forward_only', 'forward_diagonal', 'omnidirectional']),
    sprintToFireMs: z.number().min(0).max(400),
    allowAutoSprint: z.boolean(),
    staminaEnabled: z.boolean(),
    maxStamina: z.number().min(10).max(200),
    regenRate: z.number().min(1).max(100),
  }),
  crouch: z.object({
    enabled: z.boolean(),
    speedScale: z.number().min(0.2).max(0.8),
    heightRatio: z.number().min(0.45).max(0.85),
    transitionMs: z.number().min(0).max(300),
    spamPenaltyEnabled: z.boolean(),
    airCrouchJumpEnabled: z.boolean(),
    proneEnabled: z.boolean(),
  }),
  air: z.object({
    gravity: z.number().min(3).max(40),
    jumpHeight: z.number().min(0.5).max(4.0),
    airControlModel: z.enum(['source_airstrafe', 'direct_control', 'locked_arc']),
    airAccel: z.number().min(0).max(200),
    airSpeedCap: z.number().min(0.3).max(5.0),
    airDrag: z.number().min(0).max(2.0),
    coyoteTimeMs: z.number().min(0).max(150),
    jumpBufferMs: z.number().min(0).max(150),
    extraAirJumps: z.number().int().min(0).max(3),
    extraJumpHeightScale: z.number().min(0.5).max(1.5),
    extraJumpRedirect: z.number().min(0).max(1.0),
    lurchEnabled: z.boolean(),
    lurchWindowSec: z.number().min(0.1).max(0.6),
    lurchStrength: z.number().min(0).max(1.0),
  }),
  bhop: z.object({
    autoBhop: z.boolean(),
    perfectWindowTicks: z.number().int().min(1).max(6),
    landingSlowdown: z.number().min(0).max(0.8),
    speedRetention: z.number().min(0.5).max(1.05),
    speedCapMultiplier: z.number().min(1.0).max(5.0),
    overCapDecay: z.number().min(0).max(1.0),
    surfAndSlopeBoost: z.boolean(),
  }),
  slide: z.object({
    enabled: z.boolean(),
    minTriggerSpeed: z.number().min(2).max(10),
    initialBoost: z.number().min(0).max(8),
    maxSpeed: z.number().min(6).max(25),
    friction: z.number().min(0.2).max(8),
    downhillAccel: z.number().min(0).max(25),
    steerControl: z.number().min(0).max(1),
    minDurationSec: z.number().min(0.1).max(1.5),
    maxDurationSec: z.number().min(0.2).max(3.0),
    cooldownSec: z.number().min(0).max(3.0),
    chainFatigue: z.boolean(),
    slideHopEnabled: z.boolean(),
    allowFire: z.boolean(),
    spreadScale: z.number().min(0.5).max(3.0),
  }),
  wallrun: z.object({
    enabled: z.boolean(),
    minEntrySpeed: z.number().min(1).max(10),
    maxEntryAngleDeg: z.number().min(15).max(75),
    speedMultiplier: z.number().min(1.0).max(2.2),
    gravityScale: z.number().min(0).max(0.6),
    maxDurationSec: z.number().min(0.5).max(6.0),
    cameraTiltDeg: z.number().min(0).max(20),
    walljumpUpVelocity: z.number().min(3).max(12),
    walljumpAwayVelocity: z.number().min(2).max(12),
    walljumpForwardBoost: z.number().min(0).max(6),
    allowSameWallReattach: z.boolean(),
    mantleEnabled: z.boolean(),
    mantleMaxHeight: z.number().min(0.8).max(2.5),
    wallClimbEnabled: z.boolean(),
    wallClimbMaxHeight: z.number().min(2).max(8),
  }),
  interaction: z.object({
    taggingEnabled: z.boolean(),
    taggingStrength: z.number().min(0).max(0.85),
    taggingDurationSec: z.number().min(0.1).max(1.5),
    taggingDamageScaled: z.boolean(),
    knockbackScale: z.number().min(0).max(3.0),
    maxSlopeDeg: z.number().min(30).max(60),
    laddersEnabled: z.boolean(),
    ladderStrafeBoost: z.boolean(),
  }),
});

export const WeaponOverrideSchema = z.object({
  baseDamage: z.number().min(1).max(1000).optional(),
  rpm: z.number().min(20).max(2000).optional(),
  magazineSize: z.number().int().min(1).max(200).optional(),
  reloadSec: z.number().min(0.3).max(8).optional(),
  armorPenetration: z.number().min(0).max(1).optional(),
  maxMoveSpeed: z.number().min(2).max(15).optional(),
  price: z.number().int().min(0).max(16000).optional(),
});

export const ThrowableItemConfigSchema = z.object({
  enabled: z.boolean(),
  maxCarry: z.number().int().min(0).max(4),
  price: z.number().int().min(0).max(2000),
});

export const ArsenalConfigSchema = z.object({
  gunplay: z.object({
    moveInaccuracyScale: z.number().min(0).max(2.0),
    accurateSpeedRatioOverride: z.union([z.literal('per_weapon'), z.number().min(0.05).max(1.0)]),
    airInaccuracyScale: z.number().min(0).max(2.0),
    crouchAccuracyBonus: z.number().min(0).max(0.6),
    recoilModelOverride: z.enum([
      'per_weapon_native',
      'fixed_pattern',
      'semi_random_sway',
      'visual_kick_only',
    ]),
    recoilScale: z.number().min(0).max(2.0),
    spreadScale: z.number().min(0).max(2.0),
    aimPunchEnabled: z.boolean(),
    aimPunchScale: z.number().min(0).max(2.0),
    penetrationEnabled: z.boolean(),
    penetrationScale: z.number().min(0).max(2.0),
    globalDamageScale: z.number().min(0.2).max(5.0),
    headshotMultiplierMode: z.union([z.literal('per_weapon'), z.number().min(1.0).max(5.0)]),
    headshotOnly: z.boolean(),
    ammoMode: z.enum(['native', 'limited', 'infinite_reserve', 'bottomless_mag']),
    reloadSpeedScale: z.number().min(0.5).max(2.5),
    switchSpeedScale: z.number().min(0.5).max(2.5),
    dropWeaponsOnDeath: z.boolean(),
  }),
  weapons: z.object({
    slotLayout: z.object({
      primary: z.boolean(),
      secondary: z.boolean(),
      melee: z.boolean(),
    }),
    weaponSelectionMode: z.enum([
      'free_pick',
      'pool_restricted',
      'forced_single',
      'round_rotation',
      'gun_game',
    ]),
    forcedWeaponId: z.string().optional(),
    defaultPrimaryId: z.string(),
    defaultSecondaryId: z.string(),
    enabledCategories: z.array(
      z.enum([
        'rifle',
        'smg',
        'sniper',
        'dmr',
        'shotgun',
        'lmg',
        'pistol',
        'bow_thrown',
        'projectile_launcher',
        'beam',
        'melee_heavy',
        'melee',
        'shield_deflect',
      ]),
    ),
    enabledWeaponIds: z.array(z.string()),
    weaponOverrides: z.record(z.string(), WeaponOverrideSchema),
  }),
  throwables: z.object({
    enabled: z.boolean(),
    maxSlots: z.number().int().min(0).max(4),
    trajectoryPreview: z.enum(['off', 'sandbox_only', 'always']),
    throwPowerScale: z.number().min(0.5).max(2.0),
    bouncinessScale: z.number().min(0.5).max(2.0),
    items: z.object({
      flashbang: ThrowableItemConfigSchema,
      smoke: ThrowableItemConfigSchema,
      frag: ThrowableItemConfigSchema,
      molotov: ThrowableItemConfigSchema,
      gravity_star: ThrowableItemConfigSchema,
      sonar_blade: ThrowableItemConfigSchema,
    }),
  }),
  abilities: z.object({
    enabled: z.boolean(),
    resourceModel: z.enum(['cooldown', 'round_charges', 'kill_reset']),
    cooldownScale: z.number().min(0.1).max(3.0),
    maxSlots: z.number().int().min(0).max(3),
    allowUltimate: z.boolean(),
    loadoutMode: z.enum(['free_diy', 'preset_kits']),
    enabledAbilityIds: z.array(z.string()),
  }),
});

export const MapConfigSchema = z.object({
  selection: z.object({
    mapId: z.string(),
    mapPool: z.array(z.string()),
    rotationMode: z.enum(['fixed', 'sequential', 'random', 'end_vote']),
    mirrorFlip: z.enum(['off', 'on', 'random_per_match']),
  }),
  layout: z.object({
    mapScale: z.number().min(0.8).max(1.5),
    spawnPolicy: z.enum(['team_fixed', 'duel_lanes', 'furthest_safe', 'random']),
    coverLayer: z.enum(['minimal', 'standard', 'dense']),
    parkourLayerEnabled: z.boolean(),
    outOfBoundsRule: z.enum(['invisible_wall', 'countdown_kill', 'instant_kill']),
  }),
  interactives: z.object({
    mapJumpPadsEnabled: z.boolean(),
    powerScale: z.number().min(0.5).max(2.0),
    mapZiplinesEnabled: z.boolean(),
    wallrunSurfacePolicy: z.enum(['all_vertical_walls', 'marked_surfaces_only']),
    pickupsEnabled: z.boolean(),
    pickupRespawnSec: z.number().min(5).max(60),
    dynamicMechanismsEnabled: z.boolean(),
  }),
  destruction: z.object({
    level: z.enum(['off', 'props_only', 'light_walls', 'full_structural']),
    structureHpScale: z.number().min(0.25).max(3.0),
    bulletDestruction: z.boolean(),
    explosiveDestructionScale: z.number().min(0).max(3.0),
    resetEachRound: z.boolean(),
    wallbangResistanceScale: z.number().min(0.25).max(2.5),
    debrisLifetimeSec: z.number().min(0).max(30),
  }),
});

export const MatchRulesetSchema = z.object({
  version: z.literal(1),
  id: z.string(),
  name: z.string(),
  global: GlobalConfigSchema,
  movement: MovementConfigSchema,
  arsenal: ArsenalConfigSchema,
  map: MapConfigSchema,
});

export type GlobalConfig = z.infer<typeof GlobalConfigSchema>;
export type MovementConfig = z.infer<typeof MovementConfigSchema>;
export type ArsenalConfig = z.infer<typeof ArsenalConfigSchema>;
export type MapConfig = z.infer<typeof MapConfigSchema>;
export type MatchRuleset = z.infer<typeof MatchRulesetSchema>;

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends Array<infer U>
    ? Array<U>
    : T[K] extends Record<string, unknown>
      ? DeepPartial<T[K]>
      : T[K];
};

export function createDefaultCS2Ruleset(): MatchRuleset {
  return {
    version: 1,
    id: 'cs2_duel_1v1',
    name: 'CS2 1v1 Duel',
    global: {
      match: {
        presetBase: 'cs2',
        mode: 'duel_1v1',
        maxPlayers: 2,
        teamFormat: '1v1',
        allowSpectators: true,
        maxSpectators: 4,
        winScore: 9,
        halftimeSwap: true,
        overtimeMode: 'win_by_two',
        roundTimeSec: 60,
        freezeTimeSec: 3,
        postRoundTimeSec: 3,
        warmupEnabled: false,
        warmupTimeSec: 30,
        respawnDelaySec: 2,
        spawnProtectionSec: 0,
        friendlyFire: false,
        friendlyFireScale: 0.35,
      },
      visuals: {
        visualPack: 'tactical_pbr',
        visualPackPolicy: 'default_allow_override',
        lightingPreset: 'daylight_comp',
        fovPolicy: 'range_limited',
        fovDefault: 106,
        fovMin: 80,
        fovMax: 120,
        enemyOutlineMode: 'off',
        showEnemyHealthBar: 'off',
        showDamageNumbers: 'off',
        hitmarkerEnabled: false,
        radarMode: 'competitive_los',
        allowThirdPerson: false,
      },
      vitality: {
        bodyClassMode: 'uniform',
        hitboxScale: 1.0,
        headHitboxScale: 1.0,
        maxHealth: 100,
        armorSystem: 'cs_kevlar',
        maxArmor: 100,
        helmetEnabled: true,
        autoRegenEnabled: false,
        autoRegenDelaySec: 6,
        autoRegenRatePerSec: 20,
        killHealAmount: 0,
        killInstantReload: false,
        fallDamageEnabled: true,
        fallSafeHeight: 5.5,
        fallDamageScale: 1.0,
        selfDamageScale: 1.0,
      },
      rules: {
        tickRate: 64,
        lagCompMaxMs: 150,
        economyMode: 'free_loadout',
        allowMidMatchSwap: 'spawn_zone',
        allowLiveHostTuning: true,
        footstepAudioScale: 1.0,
        soundOcclusionEnabled: true,
        allowMovementHud: true,
        replayRecordingEnabled: true,
        replayVisibility: 'shareable_code',
        killcamEnabled: false,
      },
    },
    movement: {
      ground: {
        accelModel: 'source_quake',
        baseSpeed: 6.35, // 250 u/s knife baseline
        walkSpeedScale: 0.52,
        walkSilentFootsteps: true,
        backpedalScale: 1.0,
        strafeScale: 1.0,
        groundAccel: 5.5,
        groundFriction: 5.2,
        stopSpeed: 2.032, // 80 u/s
        counterStrafeBonus: 1.0,
        weaponWeightScale: 1.0,
        adsSpeedScale: 0.5,
      },
      sprint: {
        enabled: false,
        speedScale: 1.3,
        directionRule: 'forward_only',
        sprintToFireMs: 120,
        allowAutoSprint: false,
        staminaEnabled: false,
        maxStamina: 100,
        regenRate: 25,
      },
      crouch: {
        enabled: true,
        speedScale: 0.34,
        heightRatio: 0.75, // 54u / 72u
        transitionMs: 150,
        spamPenaltyEnabled: true,
        airCrouchJumpEnabled: true,
        proneEnabled: false,
      },
      air: {
        gravity: 20.32, // 800 u/s^2
        jumpHeight: 1.448, // sv_jump_impulse = 301.993 u/s = 7.6706 m/s
        airControlModel: 'source_airstrafe',
        airAccel: 12,
        airSpeedCap: 0.762, // 30 u/s
        airDrag: 0,
        coyoteTimeMs: 0,
        jumpBufferMs: 16,
        extraAirJumps: 0,
        extraJumpHeightScale: 1.0,
        extraJumpRedirect: 0,
        lurchEnabled: false,
        lurchWindowSec: 0.45,
        lurchStrength: 0.38,
      },
      bhop: {
        autoBhop: false,
        perfectWindowTicks: 2,
        landingSlowdown: 0.2,
        speedRetention: 0.96,
        speedCapMultiplier: 1.15,
        overCapDecay: 1.0,
        surfAndSlopeBoost: true,
      },
      slide: {
        enabled: false,
        minTriggerSpeed: 5.2,
        initialBoost: 3.5,
        maxSpeed: 12,
        friction: 1.2,
        downhillAccel: 18,
        steerControl: 0.4,
        minDurationSec: 0.3,
        maxDurationSec: 1.2,
        cooldownSec: 1.5,
        chainFatigue: true,
        slideHopEnabled: false,
        allowFire: true,
        spreadScale: 1.25,
      },
      wallrun: {
        enabled: false,
        minEntrySpeed: 4.0,
        maxEntryAngleDeg: 70,
        speedMultiplier: 1.55,
        gravityScale: 0.08,
        maxDurationSec: 3.2,
        cameraTiltDeg: 14,
        walljumpUpVelocity: 7.2,
        walljumpAwayVelocity: 6.8,
        walljumpForwardBoost: 2.6,
        allowSameWallReattach: false,
        mantleEnabled: false,
        mantleMaxHeight: 1.5,
        wallClimbEnabled: false,
        wallClimbMaxHeight: 4.0,
      },
      interaction: {
        taggingEnabled: true,
        taggingStrength: 0.65,
        taggingDurationSec: 0.45,
        taggingDamageScaled: true,
        knockbackScale: 0.0,
        maxSlopeDeg: 45.5,
        laddersEnabled: true,
        ladderStrafeBoost: true,
      },
    },
    arsenal: {
      gunplay: {
        moveInaccuracyScale: 1.0,
        accurateSpeedRatioOverride: 'per_weapon',
        airInaccuracyScale: 1.0,
        crouchAccuracyBonus: 0.25,
        recoilModelOverride: 'per_weapon_native',
        recoilScale: 1.0,
        spreadScale: 1.0,
        aimPunchEnabled: true,
        aimPunchScale: 1.0,
        penetrationEnabled: true,
        penetrationScale: 1.0,
        globalDamageScale: 1.0,
        headshotMultiplierMode: 'per_weapon',
        headshotOnly: false,
        ammoMode: 'native',
        reloadSpeedScale: 1.0,
        switchSpeedScale: 1.0,
        dropWeaponsOnDeath: false,
      },
      weapons: {
        slotLayout: {
          primary: true,
          secondary: true,
          melee: true,
        },
        weaponSelectionMode: 'free_pick',
        defaultPrimaryId: 'cs2_ak47',
        defaultSecondaryId: 'cs2_deagle',
        enabledCategories: ['rifle', 'smg', 'sniper', 'shotgun', 'pistol', 'melee'],
        enabledWeaponIds: [
          'cs2_glock',
          'cs2_usps',
          'cs2_p250',
          'cs2_fiveseven',
          'cs2_tec9',
          'cs2_deagle',
          'cs2_mac10',
          'cs2_mp9',
          'cs2_p90',
          'cs2_nova',
          'cs2_xm1014',
          'cs2_galil',
          'cs2_famas',
          'cs2_ak47',
          'cs2_m4a4',
          'cs2_m4a1s',
          'cs2_sg553',
          'cs2_aug',
          'cs2_ssg08',
          'cs2_awp',
          'cs2_zeus',
          'cs2_knife',
        ],
        weaponOverrides: {},
      },
      throwables: {
        enabled: true,
        maxSlots: 4,
        trajectoryPreview: 'sandbox_only',
        throwPowerScale: 1.0,
        bouncinessScale: 1.0,
        items: {
          flashbang: { enabled: true, maxCarry: 2, price: 200 },
          smoke: { enabled: true, maxCarry: 1, price: 300 },
          frag: { enabled: true, maxCarry: 1, price: 300 },
          molotov: { enabled: true, maxCarry: 1, price: 400 },
          gravity_star: { enabled: false, maxCarry: 1, price: 400 },
          sonar_blade: { enabled: false, maxCarry: 1, price: 400 },
        },
      },
      abilities: {
        enabled: false,
        resourceModel: 'cooldown',
        cooldownScale: 1.0,
        maxSlots: 2,
        allowUltimate: false,
        loadoutMode: 'free_diy',
        enabledAbilityIds: [],
      },
    },
    map: {
      selection: {
        mapId: 'aim_redline_duel',
        mapPool: ['cargo_ship', 'aim_redline_duel', 'duel_warehouse'],
        rotationMode: 'fixed',
        mirrorFlip: 'off',
      },
      layout: {
        mapScale: 1.0,
        spawnPolicy: 'duel_lanes',
        coverLayer: 'standard',
        parkourLayerEnabled: false,
        outOfBoundsRule: 'invisible_wall',
      },
      interactives: {
        mapJumpPadsEnabled: false,
        powerScale: 1.0,
        mapZiplinesEnabled: false,
        wallrunSurfacePolicy: 'marked_surfaces_only',
        pickupsEnabled: false,
        pickupRespawnSec: 15,
        dynamicMechanismsEnabled: false,
      },
      destruction: {
        level: 'props_only',
        structureHpScale: 1.0,
        bulletDestruction: true,
        explosiveDestructionScale: 1.0,
        resetEachRound: true,
        wallbangResistanceScale: 1.0,
        debrisLifetimeSec: 8,
      },
    },
  };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function deepClone<T>(val: T): T {
  return JSON.parse(JSON.stringify(val)) as T;
}

export function mergeRulesetOverrides(
  base: MatchRuleset,
  overrides: DeepPartial<MatchRuleset>,
): MatchRuleset {
  const merged = deepMerge(base as Record<string, unknown>, overrides as Record<string, unknown>);
  return MatchRulesetSchema.parse(merged);
}

function deepMerge(
  target: Record<string, unknown>,
  patch: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...target };
  for (const key of Object.keys(patch)) {
    const pv = patch[key];
    if (pv === undefined) continue;
    const tv = out[key];
    if (isPlainObject(tv) && isPlainObject(pv)) {
      out[key] = deepMerge(tv, pv);
    } else {
      out[key] = pv;
    }
  }
  return out;
}

export function computeRulesetDiff(
  base: MatchRuleset,
  current: MatchRuleset,
  prefix = '',
): string[] {
  const diffs: string[] = [];
  const rec = (a: unknown, b: unknown, path: string) => {
    if (Array.isArray(a) || Array.isArray(b)) {
      if (JSON.stringify(a) !== JSON.stringify(b)) diffs.push(path);
      return;
    }
    if (isPlainObject(a) && isPlainObject(b)) {
      const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
      for (const k of keys) {
        rec(a[k], b[k], path ? `${path}.${k}` : k);
      }
      return;
    }
    if (a !== b) diffs.push(path);
  };
  rec(base, current, prefix);
  return diffs;
}

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(str: string): Uint8Array {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export function encodeRulesetShareCode(ruleset: MatchRuleset): string {
  const json = JSON.stringify(ruleset);
  const bytes = new TextEncoder().encode(json);
  return `DUEL1:${toBase64Url(bytes)}`;
}

export function decodeRulesetShareCode(code: string): MatchRuleset {
  const trimmed = code.trim();
  if (trimmed.startsWith('{')) {
    return MatchRulesetSchema.parse(JSON.parse(trimmed));
  }
  const payload = trimmed.startsWith('DUEL1:') ? trimmed.slice(6) : trimmed;
  const bytes = fromBase64Url(payload);
  const json = new TextDecoder().decode(bytes);
  return MatchRulesetSchema.parse(JSON.parse(json));
}
