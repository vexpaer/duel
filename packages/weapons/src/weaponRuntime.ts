import {
  addVec3,
  applyMovementTagging,
  BUTTON,
  clamp,
  computePlayerHitboxes,
  createDefaultWeaponRuntime,
  DEG_TO_RAD,
  dotXZ,
  getEyeHeight,
  hasButton,
  horizontalBasisFromYaw,
  lookDirFromAngles,
  normalize,
  raycastPlayerHitboxes,
  subVec3,
  Xoshiro128,
  type ActiveWeaponRuntime,
  type IWorldQuery,
  type MatchRuleset,
  type PlayerPoseSnapshot,
  type PlayerState,
  type SimEvent,
  type SmokeVolumeState,
  type UserCmd,
  type Vec3,
  type WorldMutation,
} from '@duel/core';
import { getMaterialProps } from '@duel/world';
import { weaponRegistry, type WeaponDefinition } from './interfaces';
import { applyHitReactionToTarget, computeCS2HitDamage } from './damage';

export const WEAPON_INSPECT_SECONDS = 1.6;

export interface WeaponStepContext {
  player: PlayerState;
  allPlayers: PlayerState[];
  cmd: UserCmd;
  prevButtons: number;
  dt: number;
  tick: number;
  matchSeed: number;
  ruleset: MatchRuleset;
  world: IWorldQuery;
  smokes: SmokeVolumeState[];
  getPoseForLagComp: (targetId: number, shooterPingMs: number, subtick: number) => PlayerPoseSnapshot | null;
  onDamageElement: (elementId: number, damage: number, dir: Vec3) => WorldMutation | null;
}

export interface WeaponStepOutput {
  events: SimEvent[];
  switchedSlot: boolean;
}

export function getActiveWeaponRuntime(player: PlayerState): ActiveWeaponRuntime | null {
  if (player.activeSlot === 0) return player.primaryWeapon;
  if (player.activeSlot === 1) return player.secondaryWeapon;
  if (player.activeSlot === 2) return player.meleeWeapon;
  return null;
}

export function getEffectiveWeaponDef(weaponId: string, ruleset: MatchRuleset): WeaponDefinition {
  const base = weaponRegistry.getOrThrow(weaponId);
  const ov = ruleset.arsenal.weapons.weaponOverrides[weaponId];
  if (!ov) return base;
  return {
    ...base,
    price: ov.price ?? base.price,
    maxMoveSpeed: ov.maxMoveSpeed ?? base.maxMoveSpeed,
    trigger: {
      ...base.trigger,
      rpm: ov.rpm ?? base.trigger.rpm,
    },
    reload: {
      ...base.reload,
      magazineSize: ov.magazineSize ?? base.reload.magazineSize,
      reloadTimeSec: ov.reloadSec ?? base.reload.reloadTimeSec,
    },
    damage: {
      ...base.damage,
      baseDamage: ov.baseDamage ?? base.damage.baseDamage,
      armorPenetration: ov.armorPenetration ?? base.damage.armorPenetration,
    },
  };
}

export function createRuntimeForWeapon(weaponId: string, ruleset: MatchRuleset): ActiveWeaponRuntime {
  const def = getEffectiveWeaponDef(weaponId, ruleset);
  return createDefaultWeaponRuntime(def.id, def.reload.magazineSize, def.reload.reserveMax);
}

export function stepWeaponRuntime(ctx: WeaponStepContext): WeaponStepOutput {
  const { player: p, cmd, prevButtons, dt, ruleset } = ctx;
  const events: SimEvent[] = [];
  let switchedSlot = false;

  // Decay player aim punch
  if (Math.abs(p.aimPunchPitchDeg) > 0.01 || Math.abs(p.aimPunchYawDeg) > 0.01) {
    const apDecay = Math.pow(0.02, dt / 0.28);
    p.aimPunchPitchDeg *= apDecay;
    p.aimPunchYawDeg *= apDecay;
    if (Math.abs(p.aimPunchPitchDeg) < 0.02) p.aimPunchPitchDeg = 0;
    if (Math.abs(p.aimPunchYawDeg) < 0.02) p.aimPunchYawDeg = 0;
  }

  // Handle requested slot change
  if (cmd.weaponSlot !== 255 && cmd.weaponSlot !== p.activeSlot) {
    const canSwitch =
      (cmd.weaponSlot === 0 && p.primaryWeapon !== null) ||
      (cmd.weaponSlot === 1 && p.secondaryWeapon !== null) ||
      cmd.weaponSlot === 2 ||
      (cmd.weaponSlot === 3 && p.grenades.hegrenade > 0) ||
      (cmd.weaponSlot === 4 && p.grenades.flashbang > 0) ||
      (cmd.weaponSlot === 5 && p.grenades.smoke > 0) ||
      (cmd.weaponSlot === 6 && p.grenades.molotov > 0);

    if (canSwitch) {
      const curRt = getActiveWeaponRuntime(p);
      if (curRt) {
        curRt.reloadRemaining = 0;
        curRt.reloadTotal = 0;
        curRt.inspectRemaining = 0;
        curRt.scopeLevel = 0;
        curRt.burstRemaining = 0;
      }
      p.grenadePinPulled = false;
      p.grenadePullTime = 0;
      p.previousSlot = p.activeSlot;
      p.activeSlot = cmd.weaponSlot;
      const nextRt = getActiveWeaponRuntime(p);
      if (nextRt) {
        const def = getEffectiveWeaponDef(nextRt.weaponId, ruleset);
        const depTime = def.deployTimeSec / ruleset.arsenal.gunplay.switchSpeedScale;
        nextRt.deployRemaining = depTime;
        nextRt.deployTotal = depTime;
        events.push({ type: 'weapon_deploy', tick: ctx.tick, playerId: p.id, weaponId: def.id });
      }
      switchedSlot = true;
    }
  }

  const runtime = getActiveWeaponRuntime(p);
  if (!runtime) {
    return { events, switchedSlot };
  }

  const def = getEffectiveWeaponDef(runtime.weaponId, ruleset);

  // Tick cooldowns & recovery on all equipped weapons
  for (const w of [p.primaryWeapon, p.secondaryWeapon, p.meleeWeapon]) {
    if (!w) continue;
    const wDef = getEffectiveWeaponDef(w.weaponId, ruleset);
    if (w.fireCooldown > 0) w.fireCooldown = Math.max(0, w.fireCooldown - dt);
    if (w.deployRemaining > 0) w.deployRemaining = Math.max(0, w.deployRemaining - dt);
    if (w.inspectRemaining > 0) w.inspectRemaining = Math.max(0, w.inspectRemaining - dt);
    wDef.recoil.onTickRecovery(w, dt);
    wDef.spread.onTick(w, p, dt);
  }

  const fireHeld = hasButton(cmd, BUTTON.FIRE);
  const firePressed = fireHeld && (prevButtons & BUTTON.FIRE) === 0;
  const altHeld = hasButton(cmd, BUTTON.ALT_FIRE);
  const altPressed = altHeld && (prevButtons & BUTTON.ALT_FIRE) === 0;
  const reloadPressed = hasButton(cmd, BUTTON.RELOAD) && (prevButtons & BUTTON.RELOAD) === 0;
  const inspectPressed = hasButton(cmd, BUTTON.INSPECT) && (prevButtons & BUTTON.INSPECT) === 0;

  const ammoMode = ruleset.arsenal.gunplay.ammoMode;

  // Allow interrupting single_shell shotgun reload by pressing fire (CS2 authentic mechanic!)
  if (
    def.reload.kind === 'single_shell' &&
    runtime.reloadRemaining > 0 &&
    firePressed &&
    runtime.magAmmo > 0
  ) {
    runtime.reloadRemaining = 0;
    runtime.reloadTotal = 0;
  }

  // Complete active reload (magazine vs shell-by-shell)
  if (runtime.reloadRemaining > 0) {
    runtime.reloadRemaining = Math.max(0, runtime.reloadRemaining - dt);
    if (runtime.reloadRemaining === 0) {
      if (def.reload.kind === 'single_shell') {
        insertSingleShell(runtime, def, ruleset);
        events.push({ type: 'shell_insert', tick: ctx.tick, playerId: p.id, weaponId: def.id });
        const hasMoreReserve =
          ammoMode === 'infinite_reserve' || runtime.reserveAmmo > 0;
        if (runtime.magAmmo < def.reload.magazineSize && hasMoreReserve) {
          const shellSec = def.reload.reloadTimeSec / ruleset.arsenal.gunplay.reloadSpeedScale;
          runtime.reloadRemaining = shellSec;
          runtime.reloadTotal = shellSec;
        } else {
          runtime.reloadTotal = 0;
        }
      } else {
        finishReload(runtime, def, ruleset);
        runtime.reloadTotal = 0;
      }
    }
  }

  if (inspectPressed && runtime.deployRemaining === 0 && runtime.reloadRemaining === 0 && runtime.scopeLevel === 0) {
    runtime.inspectRemaining = WEAPON_INSPECT_SECONDS;
  }

  // Start reload manually or on empty trigger
  const needsReload =
    def.reload.kind !== 'infinite_no_reload' &&
    ammoMode !== 'bottomless_mag' &&
    runtime.magAmmo < def.reload.magazineSize &&
    (ammoMode === 'infinite_reserve' || runtime.reserveAmmo > 0);

  if (
    runtime.deployRemaining === 0 &&
    runtime.reloadRemaining === 0 &&
    (reloadPressed || (firePressed && runtime.magAmmo === 0)) &&
    needsReload
  ) {
    const reloadSec = def.reload.reloadTimeSec / ruleset.arsenal.gunplay.reloadSpeedScale;
    runtime.reloadRemaining = reloadSec;
    runtime.reloadTotal = reloadSec;
    runtime.scopeLevel = 0;
    runtime.burstRemaining = 0;
    runtime.inspectRemaining = 0;
    events.push({ type: 'reload', tick: ctx.tick, playerId: p.id, weaponId: def.id });
    return { events, switchedSlot };
  }

  // Alt-fire handling (Scope, ADS Zoom, Burst Toggle, Silencer Toggle, Knife Heavy Stab)
  if (altPressed && runtime.deployRemaining === 0 && runtime.reloadRemaining === 0) {
    if (
      (def.altFire.kind === 'dual_scope' || def.altFire.kind === 'ads_zoom') &&
      def.altFire.scopeFovLevels
    ) {
      const levels = def.altFire.scopeFovLevels.length;
      if (runtime.fireCooldown <= 0.05) {
        runtime.scopeLevel = (runtime.scopeLevel + 1) % (levels + 1);
      }
    } else if (def.altFire.kind === 'burst_toggle') {
      runtime.burstModeEnabled = !runtime.burstModeEnabled;
    } else if (def.altFire.kind === 'silencer_toggle') {
      runtime.silencerDetached = !runtime.silencerDetached;
      runtime.fireCooldown = Math.max(runtime.fireCooldown, 0.75);
      events.push({
        type: 'silencer_toggle',
        tick: ctx.tick,
        playerId: p.id,
        weaponId: def.id,
        detached: runtime.silencerDetached,
      });
      return { events, switchedSlot };
    } else if (def.altFire.kind === 'heavy_stab' && runtime.fireCooldown === 0) {
      executeKnifeSwing(ctx, def, runtime, true, events);
      return { events, switchedSlot };
    }
  }

  // Glock / FAMAS 3-round burst queue processing
  if (runtime.burstRemaining > 0) {
    runtime.burstTimer -= dt;
    if (runtime.burstTimer <= 0 && runtime.magAmmo > 0) {
      runtime.burstRemaining--;
      runtime.burstTimer = def.trigger.burstDelaySec ?? 0.05;
      fireBulletShot(ctx, def, runtime, cmd.subtick, events);
    }
    return { events, switchedSlot };
  }

  // Primary fire gates
  if (runtime.deployRemaining > 0 || runtime.reloadRemaining > 0 || runtime.fireCooldown > 0) {
    return { events, switchedSlot };
  }

  if (def.ballistics.kind === 'swept_arc_melee') {
    if (fireHeld) {
      executeKnifeSwing(ctx, def, runtime, false, events);
    }
    return { events, switchedSlot };
  }

  const wantsShoot = def.trigger.kind === 'full_auto' ? fireHeld : firePressed;
  if (!wantsShoot) return { events, switchedSlot };

  if (ammoMode !== 'bottomless_mag' && runtime.magAmmo <= 0) {
    return { events, switchedSlot };
  }

  runtime.inspectRemaining = 0;

  // Burst fire mode trigger
  if (runtime.burstModeEnabled && def.trigger.burstCount && def.trigger.burstCount > 1) {
    runtime.burstRemaining = Math.min(def.trigger.burstCount - 1, Math.max(0, runtime.magAmmo - 1));
    runtime.burstTimer = def.trigger.burstDelaySec ?? 0.05;
    runtime.fireCooldown = 0.45;
  } else {
    runtime.fireCooldown = 60.0 / Math.max(20, def.trigger.rpm);
  }

  fireBulletShot(ctx, def, runtime, cmd.subtick, events);

  // Bolt-action dual-scope snipers unscope after firing
  if (def.altFire.kind === 'dual_scope' && runtime.scopeLevel > 0) {
    runtime.scopeLevel = 0;
  }

  return { events, switchedSlot };
}

function insertSingleShell(
  runtime: ActiveWeaponRuntime,
  def: WeaponDefinition,
  ruleset: MatchRuleset,
): void {
  if (runtime.magAmmo >= def.reload.magazineSize) return;
  if (ruleset.arsenal.gunplay.ammoMode === 'infinite_reserve') {
    runtime.magAmmo++;
    return;
  }
  if (runtime.reserveAmmo > 0) {
    runtime.magAmmo++;
    runtime.reserveAmmo--;
  }
}

function finishReload(
  runtime: ActiveWeaponRuntime,
  def: WeaponDefinition,
  ruleset: MatchRuleset,
): void {
  const needed = def.reload.magazineSize - runtime.magAmmo;
  if (needed <= 0) return;
  if (ruleset.arsenal.gunplay.ammoMode === 'infinite_reserve') {
    runtime.magAmmo = def.reload.magazineSize;
    return;
  }
  const taken = Math.min(needed, runtime.reserveAmmo);
  runtime.magAmmo += taken;
  runtime.reserveAmmo -= taken;
}

function fireBulletShot(
  ctx: WeaponStepContext,
  def: WeaponDefinition,
  runtime: ActiveWeaponRuntime,
  subtick: number,
  events: SimEvent[],
): void {
  const { player: p, ruleset, world } = ctx;
  if (ruleset.arsenal.gunplay.ammoMode !== 'bottomless_mag') {
    runtime.magAmmo = Math.max(0, runtime.magAmmo - 1);
  }
  runtime.shotSeq++;

  const rng = Xoshiro128.fromParts(ctx.matchSeed, ctx.tick, p.id, runtime.shotSeq);

  // ADS optics (AUG / SG553) reduce recoil noticeably
  const recoilScopeMult =
    def.altFire.kind === 'ads_zoom' && runtime.scopeLevel > 0 ? 0.72 : 1.0;

  const totalSpreadRad = def.spread.computeTotalSpreadRad(p, runtime, def, ruleset);
  const spreadOffsets = def.spread.sampleSpreadOffsetsRad(totalSpreadRad, rng);
  const recoilRes = def.recoil.onShot(
    runtime,
    rng,
    ruleset.arsenal.gunplay.recoilScale * recoilScopeMult,
  );
  def.spread.onShot(runtime, p);

  const eyeOrigin: Vec3 = {
    x: p.pos.x,
    y: p.pos.y + getEyeHeight(p.stance, p.bodyScale),
    z: p.pos.z,
  };

  const pelletCount = Math.max(1, def.ballistics.pelletCount ?? 1);
  const pelletSpreadRad = def.ballistics.pelletSpreadRad ?? 0;
  const maxDist = def.ballistics.maxRangeMeters;
  const penEnabled = ruleset.arsenal.gunplay.penetrationEnabled && def.ballistics.penetrationPower > 0;
  const penPower = def.ballistics.penetrationPower * ruleset.arsenal.gunplay.penetrationScale;
  const isSilenced = !!def.silenced && !runtime.silencerDetached;

  for (let pelletIdx = 0; pelletIdx < pelletCount; pelletIdx++) {
    let pelletPitchOff = 0;
    let pelletYawOff = 0;
    if (pelletCount > 1 && pelletSpreadRad > 0) {
      // Deterministic ring + core pellet distribution matching CS2 shotguns
      const r = Math.sqrt((pelletIdx + 0.3) / pelletCount) * pelletSpreadRad;
      const theta = pelletIdx * 2.39996 + rng.nextFloat() * 0.4; // golden angle
      pelletPitchOff = Math.sin(theta) * r;
      pelletYawOff = Math.cos(theta) * r;
    }

    const shotPitch = clamp(
      p.pitch +
        (recoilRes.pitchDeg + p.aimPunchPitchDeg) * DEG_TO_RAD +
        spreadOffsets.pitchRad +
        pelletPitchOff,
      -89 * DEG_TO_RAD,
      89 * DEG_TO_RAD,
    );
    const shotYaw =
      p.yaw -
      (recoilRes.yawDeg + p.aimPunchYawDeg) * DEG_TO_RAD +
      spreadOffsets.yawRad +
      pelletYawOff;

    const bulletDir = lookDirFromAngles(shotYaw, shotPitch);

    const worldPen = penEnabled
      ? world.raycastPenetration(eyeOrigin, bulletDir, maxDist, penPower, def.damage.baseDamage, 4)
      : (() => {
          const hit = world.raycast(eyeOrigin, bulletDir, maxDist);
          return {
            segments: hit.hit
              ? [
                  {
                    enterPoint: hit.point,
                    exitPoint: hit.point,
                    thicknessMeters: 0,
                    material: hit.material,
                    elementId: hit.elementId,
                    remainingDamage: 0,
                  },
                ]
              : [],
            endPoint: hit.point,
            stoppedInWall: hit.hit,
            remainingDamage: 0,
          };
        })();

    if (ruleset.map.destruction.bulletDestruction && worldPen.segments.length > 0) {
      const firstWall = worldPen.segments[0];
      if (firstWall.elementId !== undefined) {
        const matProps = getMaterialProps(firstWall.material);
        if (matProps.bulletDestructible) {
          const structDmg = def.damage.baseDamage * def.impactPolicy.destructibleDamageMultiplier;
          const mut = ctx.onDamageElement(firstWall.elementId, structDmg, bulletDir);
          if (mut) {
            events.push({
              type: 'wall_break',
              tick: ctx.tick,
              mutation: mut,
              pos: firstWall.enterPoint,
              material: firstWall.material,
            });
          }
        }
      }
    }

    const firstWallDist =
      worldPen.segments.length > 0
        ? Math.hypot(
            worldPen.segments[0].enterPoint.x - eyeOrigin.x,
            worldPen.segments[0].enterPoint.y - eyeOrigin.y,
            worldPen.segments[0].enterPoint.z - eyeOrigin.z,
          )
        : maxDist;

    let playerHit = findClosestPlayerHitInRange(
      ctx,
      p,
      eyeOrigin,
      bulletDir,
      0,
      firstWallDist,
      subtick,
    );

    let hitWallbang = false;
    let overrideBaseDamage: number | undefined;
    let finalTraceEnd = worldPen.segments.length > 0 ? worldPen.segments[0].enterPoint : worldPen.endPoint;

    if (!playerHit && penEnabled && worldPen.segments.length > 0) {
      for (let sIdx = 0; sIdx < worldPen.segments.length; sIdx++) {
        const seg = worldPen.segments[sIdx];
        if (seg.remainingDamage <= 1) break;
        const segStartDist = Math.hypot(
          seg.exitPoint.x - eyeOrigin.x,
          seg.exitPoint.y - eyeOrigin.y,
          seg.exitPoint.z - eyeOrigin.z,
        );
        const nextWallDist =
          sIdx + 1 < worldPen.segments.length
            ? Math.hypot(
                worldPen.segments[sIdx + 1].enterPoint.x - eyeOrigin.x,
                worldPen.segments[sIdx + 1].enterPoint.y - eyeOrigin.y,
                worldPen.segments[sIdx + 1].enterPoint.z - eyeOrigin.z,
              )
            : Math.hypot(
                worldPen.endPoint.x - eyeOrigin.x,
                worldPen.endPoint.y - eyeOrigin.y,
                worldPen.endPoint.z - eyeOrigin.z,
              );

        const penHit = findClosestPlayerHitInRange(
          ctx,
          p,
          eyeOrigin,
          bulletDir,
          segStartDist,
          nextWallDist,
          subtick,
        );
        if (penHit) {
          playerHit = penHit;
          hitWallbang = true;
          overrideBaseDamage = seg.remainingDamage;
          break;
        }
        finalTraceEnd = worldPen.endPoint;
      }
    }

    if (playerHit) {
      finalTraceEnd = playerHit.hit.point;
    }

    let throughSmoke = false;
    const hitDist = Math.hypot(
      finalTraceEnd.x - eyeOrigin.x,
      finalTraceEnd.y - eyeOrigin.y,
      finalTraceEnd.z - eyeOrigin.z,
    );
    for (let i = 0; i < ctx.smokes.length; i++) {
      const sm = ctx.smokes[i];
      if (sm.heClearedUntilTick > ctx.tick) continue;
      if (rayIntersectsSphere(eyeOrigin, bulletDir, sm.center, sm.radius, hitDist)) {
        throughSmoke = true;
        sm.carvedHoles.push({
          origin: { ...eyeOrigin },
          dir: { ...bulletDir },
          expiresAtTick: ctx.tick + Math.round(0.35 * ruleset.global.rules.tickRate),
        });
        if (sm.carvedHoles.length > 16) sm.carvedHoles.shift();
      }
    }

    events.push({
      type: 'shot',
      tick: ctx.tick,
      playerId: p.id,
      weaponId: def.id,
      origin: eyeOrigin,
      endPoint: finalTraceEnd,
      wallbang: hitWallbang,
      silenced: isSilenced,
      impactNormal:
        !playerHit && worldPen.segments.length > 0
          ? world.raycast(eyeOrigin, bulletDir, maxDist).normal
          : undefined,
      impactMaterial: !playerHit && worldPen.segments.length > 0 ? worldPen.segments[0].material : undefined,
      throughSmoke,
    });

    if (playerHit && playerHit.target.alive) {
      const victim = playerHit.target;
      const hadArmor = victim.armor > 0;
      const breakdown = computeCS2HitDamage(
        def,
        playerHit.hit.distance,
        playerHit.hit.zone,
        victim.armor,
        victim.hasHelmet,
        ruleset,
        overrideBaseDamage,
      );

      victim.armor = Math.max(0, victim.armor - breakdown.armorDamage);
      victim.hp = Math.max(0, victim.hp - breakdown.hpDamage);
      victim.lastDamagedTimeSec = ctx.tick / ruleset.global.rules.tickRate;
      p.damageDealt += breakdown.hpDamage;

      const targetDef = getEffectiveWeaponDef(
        (getActiveWeaponRuntime(victim) ?? victim.meleeWeapon).weaponId,
        ruleset,
      );
      applyMovementTagging(victim, ruleset.movement, def.damage.taggingPower, targetDef.maxMoveSpeed);
      applyHitReactionToTarget(victim, def, playerHit.hit.zone, hadArmor, ruleset);

      const fatal = victim.hp <= 0;
      events.push({
        type: 'hit',
        tick: ctx.tick,
        attackerId: p.id,
        victimId: victim.id,
        weaponId: def.id,
        zone: playerHit.hit.zone,
        damage: breakdown.hpDamage,
        armorDamage: breakdown.armorDamage,
        wallbang: hitWallbang,
        throughSmoke,
        point: playerHit.hit.point,
        fatal,
      });

      if (fatal) {
        victim.alive = false;
        victim.deaths++;
        p.kills++;
        const headshot = playerHit.hit.zone === 'head';
        if (headshot) p.headshots++;
        if (ruleset.global.vitality.killHealAmount > 0) {
          p.hp = Math.min(p.maxHp, p.hp + ruleset.global.vitality.killHealAmount);
        }
        if (ruleset.global.vitality.killInstantReload) {
          runtime.magAmmo = def.reload.magazineSize;
        }
        p.money = Math.min(16000, p.money + def.killReward);
        events.push({
          type: 'kill',
          tick: ctx.tick,
          attackerId: p.id,
          victimId: victim.id,
          weaponId: def.id,
          headshot,
          wallbang: hitWallbang,
          throughSmoke,
        });
      }
    }
  }
}

function executeKnifeSwing(
  ctx: WeaponStepContext,
  def: WeaponDefinition,
  runtime: ActiveWeaponRuntime,
  isHeavy: boolean,
  events: SimEvent[],
): void {
  const { player: p, ruleset, world } = ctx;
  runtime.fireCooldown = isHeavy ? 1.0 : 0.4;
  runtime.inspectRemaining = 0;
  runtime.meleeSwingCount++;
  runtime.lastMeleeHeavy = isHeavy;

  const eyeOrigin: Vec3 = {
    x: p.pos.x,
    y: p.pos.y + getEyeHeight(p.stance, p.bodyScale),
    z: p.pos.z,
  };
  const dir = lookDirFromAngles(p.yaw, p.pitch);
  const range = isHeavy
    ? def.ballistics.meleeAltRangeMeters ?? 0.813
    : def.ballistics.meleePrimaryRangeMeters ?? 1.219;

  const wallHit = world.raycast(eyeOrigin, dir, range);
  const maxCheck = wallHit.hit ? wallHit.distance : range;

  const hitRes = findClosestPlayerHitInRange(ctx, p, eyeOrigin, dir, 0, maxCheck, 0.5);
  events.push({
    type: 'melee_swing',
    tick: ctx.tick,
    playerId: p.id,
    heavy: isHeavy,
    hit: !!hitRes || wallHit.hit,
  });

  events.push({
    type: 'shot',
    tick: ctx.tick,
    playerId: p.id,
    weaponId: def.id,
    origin: eyeOrigin,
    endPoint: hitRes ? hitRes.hit.point : addVec3(eyeOrigin, { x: dir.x * maxCheck, y: dir.y * maxCheck, z: dir.z * maxCheck }),
    wallbang: false,
    silenced: true,
    impactNormal: !hitRes && wallHit.hit ? wallHit.normal : undefined,
    impactMaterial: !hitRes && wallHit.hit ? wallHit.material : undefined,
  });

  if (hitRes) {
    const victim = hitRes.target;
    const { forward: victimFwd } = horizontalBasisFromYaw(victim.yaw);
    const attackDirXZ = normalize({ x: dir.x, y: 0, z: dir.z });
    const isBackstab = dotXZ(attackDirXZ, victimFwd) > 0.35;

    const rawBase = isHeavy
      ? isBackstab
        ? def.damage.meleeBackstabDmg ?? 180
        : def.damage.meleeAltDmg ?? 65
      : isBackstab
        ? 90
        : def.damage.meleePrimaryDmg ?? 40;

    const breakdown = computeCS2HitDamage(
      def,
      hitRes.hit.distance,
      'chest',
      victim.armor,
      victim.hasHelmet,
      ruleset,
      rawBase,
    );
    victim.armor = Math.max(0, victim.armor - breakdown.armorDamage);
    victim.hp = Math.max(0, victim.hp - breakdown.hpDamage);
    p.damageDealt += breakdown.hpDamage;

    const fatal = victim.hp <= 0;
    events.push({
      type: 'hit',
      tick: ctx.tick,
      attackerId: p.id,
      victimId: victim.id,
      weaponId: def.id,
      zone: 'chest',
      damage: breakdown.hpDamage,
      armorDamage: breakdown.armorDamage,
      wallbang: false,
      throughSmoke: false,
      point: hitRes.hit.point,
      fatal,
    });
    if (fatal) {
      victim.alive = false;
      victim.deaths++;
      p.kills++;
      p.money = Math.min(16000, p.money + def.killReward);
      events.push({
        type: 'kill',
        tick: ctx.tick,
        attackerId: p.id,
        victimId: victim.id,
        weaponId: def.id,
        headshot: false,
        wallbang: false,
        throughSmoke: false,
      });
    }
  } else if (wallHit.hit && wallHit.elementId !== undefined && ruleset.map.destruction.bulletDestruction) {
    const mut = ctx.onDamageElement(wallHit.elementId, isHeavy ? 65 : 40, dir);
    if (mut) {
      events.push({
        type: 'wall_break',
        tick: ctx.tick,
        mutation: mut,
        pos: wallHit.point,
        material: wallHit.material,
      });
    }
  }
}

function findClosestPlayerHitInRange(
  ctx: WeaponStepContext,
  shooter: PlayerState,
  origin: Vec3,
  dir: Vec3,
  minDist: number,
  maxDist: number,
  subtick: number,
) {
  let best: {
    target: PlayerState;
    hit: ReturnType<typeof raycastPlayerHitboxes>;
  } | null = null;
  let bestDist = maxDist;

  for (let i = 0; i < ctx.allPlayers.length; i++) {
    const target = ctx.allPlayers[i];
    if (target.id === shooter.id || !target.alive) continue;
    if (
      !ctx.ruleset.global.match.friendlyFire &&
      shooter.team !== 'FFA' &&
      target.team === shooter.team
    ) {
      continue;
    }

    const pose = ctx.getPoseForLagComp(target.id, shooter.pingMs, subtick);
    const pos = pose ? pose.pos : target.pos;
    const yaw = pose ? pose.yaw : target.yaw;
    const pitch = pose ? pose.pitch : target.pitch;
    const stance = pose ? pose.stance : target.stance;

    const capsules = computePlayerHitboxes(
      pos,
      yaw,
      pitch,
      stance,
      target.bodyScale,
      ctx.ruleset.global.vitality.hitboxScale,
      ctx.ruleset.global.vitality.headHitboxScale,
    );
    const hit = raycastPlayerHitboxes(origin, dir, bestDist, capsules);
    if (hit.hit && hit.distance >= minDist && hit.distance < bestDist) {
      bestDist = hit.distance;
      best = { target, hit };
    }
  }

  return best;
}

function rayIntersectsSphere(
  origin: Vec3,
  dir: Vec3,
  center: Vec3,
  radius: number,
  maxDist: number,
): boolean {
  const oc = subVec3(origin, center);
  const b = oc.x * dir.x + oc.y * dir.y + oc.z * dir.z;
  const c = oc.x * oc.x + oc.y * oc.y + oc.z * oc.z - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return false;
  const t = -b - Math.sqrt(disc);
  return (t >= 0 && t <= maxDist) || c <= 0;
}
