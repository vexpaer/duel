import {
  BUTTON,
  clamp,
  distanceVec3,
  getEyeHeight,
  hasButton,
  lookDirFromAngles,
  normalize,
  RAD_TO_DEG,
  subVec3,
  type FireZoneState,
  type GrenadeKind,
  type GrenadeProjectileState,
  type IWorldQuery,
  type MatchRuleset,
  type PlayerState,
  type SimEvent,
  type SmokeVolumeState,
  type UserCmd,
  type Vec3,
  type WorldMutation,
} from '@duel/core';
import { getMaterialProps } from '@duel/world';
import { abilityRegistry, type IAbilityModule } from './interfaces';
import { spawnGrenadeProjectile, type ThrowStrength } from './grenadePhysics';

export function slotToGrenadeKind(slot: number): GrenadeKind | null {
  if (slot === 3) return 'hegrenade';
  if (slot === 4) return 'flashbang';
  if (slot === 5) return 'smoke';
  if (slot === 6) return 'molotov';
  return null;
}

export function tryThrowHeldGrenade(
  player: PlayerState,
  cmd: UserCmd,
  prevButtons: number,
  nextGrenadeId: number,
  ruleset: MatchRuleset,
  tick: number,
  events: SimEvent[],
): GrenadeProjectileState | null {
  if (!ruleset.arsenal.throwables.enabled) {
    player.grenadePinPulled = false;
    player.grenadePullTime = 0;
    return null;
  }
  const kind = slotToGrenadeKind(player.activeSlot);
  if (!kind) {
    player.grenadePinPulled = false;
    player.grenadePullTime = 0;
    return null;
  }

  const count = player.grenades[kind];
  if (count <= 0) {
    player.grenadePinPulled = false;
    player.grenadePullTime = 0;
    return null;
  }

  const fireHeld = hasButton(cmd, BUTTON.FIRE);
  const altHeld = hasButton(cmd, BUTTON.ALT_FIRE);
  const dt = 1 / ruleset.global.rules.tickRate;

  // Step 1: Pulling pin while button(s) held
  if (fireHeld || altHeld) {
    player.grenadePinPulled = true;
    player.grenadePullTime += dt;
    return null;
  }

  // Step 2: Released trigger after pulling pin -> launch projectile!
  if (player.grenadePinPulled) {
    const prevFire = (prevButtons & BUTTON.FIRE) !== 0;
    const prevAlt = (prevButtons & BUTTON.ALT_FIRE) !== 0;
    const strength: ThrowStrength =
      prevFire && prevAlt
        ? 'medium'
        : prevAlt && !prevFire
          ? 'underhand'
          : 'full';

    player.grenadePinPulled = false;
    player.grenadePullTime = 0;
    player.grenadeThrowAnim = 0.28;
    player.grenades[kind]--;

    const proj = spawnGrenadeProjectile(nextGrenadeId, kind, player, strength, ruleset);
    events.push({ type: 'grenade_throw', tick, playerId: player.id, kind });

    // Auto-switch back to primary/secondary/knife if grenade exhausted
    if (player.grenades[kind] <= 0) {
      player.activeSlot = player.primaryWeapon ? 0 : player.secondaryWeapon ? 1 : 2;
    }
    return proj;
  }

  return null;
}

export function detonateCS2Grenade(opts: {
  grenade: GrenadeProjectileState;
  tick: number;
  players: PlayerState[];
  smokes: SmokeVolumeState[];
  fires: FireZoneState[];
  world: IWorldQuery;
  ruleset: MatchRuleset;
  nextVolumeId: () => number;
  onDamageElement: (elementId: number, damage: number, impulseDir: Vec3) => WorldMutation | null;
  events: SimEvent[];
}): void {
  const { grenade: g, tick, players, smokes, fires, world, ruleset, events } = opts;

  if (g.kind === 'flashbang') {
    events.push({ type: 'flash_detonate', tick, pos: { ...g.pos }, ownerId: g.ownerId });
    applyFlashbangDetonation(g.pos, players, world);
    return;
  }

  if (g.kind === 'smoke') {
    const radius = 3.7;
    const smoke: SmokeVolumeState = {
      id: opts.nextVolumeId(),
      ownerId: g.ownerId,
      center: { ...g.pos },
      radius,
      remainingSec: 18.0,
      heClearedUntilTick: -1,
      carvedHoles: [],
    };
    smokes.push(smoke);
    events.push({ type: 'smoke_deploy', tick, pos: { ...g.pos }, radius });

    // CS2 Smoke immediately extinguishes overlapping Molotov fires
    for (let i = fires.length - 1; i >= 0; i--) {
      if (distanceVec3(fires[i].center, smoke.center) <= radius + fires[i].radius) {
        fires.splice(i, 1);
      }
    }
    return;
  }

  if (g.kind === 'hegrenade') {
    const blastRadius = 9.0;
    events.push({ type: 'he_detonate', tick, pos: { ...g.pos }, radius: blastRadius });

    // 1. Disperse nearby smokes briefly (0.8s)
    const tickRate = ruleset.global.rules.tickRate;
    for (let i = 0; i < smokes.length; i++) {
      if (distanceVec3(smokes[i].center, g.pos) <= smokes[i].radius + 4.5) {
        smokes[i].heClearedUntilTick = Math.max(
          smokes[i].heClearedUntilTick,
          tick + Math.round(0.8 * tickRate),
        );
      }
    }

    // 2. Apply L1 structural breach damage to nearby destructibles
    if (ruleset.map.destruction.level !== 'off') {
      const overlaps = world.overlapSphere(g.pos, 4.5);
      for (const hit of overlaps) {
        if (!hit.destructible) continue;
        const falloff = clamp(1 - hit.distance / 4.5, 0.2, 1.0);
        const structDmg = 180 * falloff * ruleset.map.destruction.explosiveDestructionScale;
        const dir = normalize(subVec3(hit.center, g.pos));
        const mut = opts.onDamageElement(hit.elementId, structDmg, dir);
        if (mut) {
          events.push({
            type: 'wall_break',
            tick,
            mutation: mut,
            pos: hit.center,
            material: hit.material,
          });
        }
      }
    }

    // 3. Apply player HE blast damage (max 98 unarmored, 57 armored)
    const attacker = players.find((p) => p.id === g.ownerId);
    for (const target of players) {
      if (!target.alive) continue;
      if (
        target.id !== g.ownerId &&
        !ruleset.global.match.friendlyFire &&
        g.team !== 'FFA' &&
        target.team === g.team
      ) {
        continue;
      }
      const centerPos = { x: target.pos.x, y: target.pos.y + 0.9, z: target.pos.z };
      const dist = distanceVec3(g.pos, centerPos);
      if (dist > blastRadius) continue;

      const toTarget = normalize(subVec3(centerPos, g.pos));
      const los = world.raycast(g.pos, toTarget, dist);
      let occlusionScale = 1.0;
      if (los.hit && los.distance < dist - 0.35) {
        const mat = getMaterialProps(los.material);
        // Solid walls heavily block HE damage
        occlusionScale = mat.penetrationMod >= 0.85 ? 0.55 : 0.08;
      }

      const falloff = clamp(1 - dist / blastRadius, 0, 1);
      const rawMax = target.armor > 0 ? 57 : 98;
      const selfMult = target.id === g.ownerId ? ruleset.global.vitality.selfDamageScale : 1.0;
      const dmg = Math.floor(rawMax * falloff * occlusionScale * selfMult * ruleset.arsenal.gunplay.globalDamageScale);
      if (dmg <= 0) continue;

      if (target.armor > 0) {
        const armorLoss = Math.min(target.armor, Math.floor(dmg * 0.45));
        target.armor -= armorLoss;
      }
      target.hp = Math.max(0, target.hp - dmg);
      target.lastDamagedTimeSec = tick / tickRate;
      if (attacker && attacker.id !== target.id) attacker.damageDealt += dmg;

      const fatal = target.hp <= 0;
      events.push({
        type: 'hit',
        tick,
        attackerId: g.ownerId,
        victimId: target.id,
        weaponId: 'cs2_hegrenade',
        zone: 'chest',
        damage: dmg,
        armorDamage: 0,
        wallbang: occlusionScale < 1,
        throughSmoke: false,
        point: centerPos,
        fatal,
      });

      if (fatal) {
        target.alive = false;
        target.deaths++;
        if (attacker && attacker.id !== target.id) {
          attacker.kills++;
          attacker.money = Math.min(16000, attacker.money + 300);
        }
        events.push({
          type: 'kill',
          tick,
          attackerId: g.ownerId,
          victimId: target.id,
          weaponId: 'cs2_hegrenade',
          headshot: false,
          wallbang: occlusionScale < 1,
          throughSmoke: false,
        });
      }
    }
    return;
  }

  if (g.kind === 'molotov') {
    const fireRadius = 3.2;
    // Check if landing inside an existing smoke -> instantly fizzles!
    for (const sm of smokes) {
      if (distanceVec3(sm.center, g.pos) <= sm.radius + fireRadius * 0.5) {
        return;
      }
    }
    // Snap fire center down to ground if exploded low
    const downRay = world.raycast(g.pos, { x: 0, y: -1, z: 0 }, 4.0);
    const center = downRay.hit ? { ...downRay.point } : { ...g.pos };

    fires.push({
      id: opts.nextVolumeId(),
      ownerId: g.ownerId,
      team: g.team,
      center,
      radius: fireRadius,
      remainingSec: 7.0,
      ageSec: 0,
    });
    events.push({ type: 'molotov_detonate', tick, pos: center, radius: fireRadius });
  }
}

export function applyFlashbangDetonation(
  detPos: Vec3,
  players: PlayerState[],
  world: IWorldQuery,
): void {
  for (const p of players) {
    if (!p.alive) continue;
    const eyePos: Vec3 = {
      x: p.pos.x,
      y: p.pos.y + getEyeHeight(p.stance, p.bodyScale),
      z: p.pos.z,
    };
    const dist = distanceVec3(detPos, eyePos);
    if (dist > 42) continue;

    // Check LOS from slightly above detPos to eyePos
    const dirToDet = normalize(subVec3(detPos, eyePos));
    const los = world.raycast(eyePos, dirToDet, dist);
    if (los.hit && los.distance < dist - 0.3) continue;

    const lookDir = lookDirFromAngles(p.yaw, p.pitch);
    const dotVal = clamp(
      lookDir.x * dirToDet.x + lookDir.y * dirToDet.y + lookDir.z * dirToDet.z,
      -1,
      1,
    );
    const angleDeg = Math.acos(dotVal) * RAD_TO_DEG;

    // 4-tier CS2 flash attenuation by view angle
    let baseDuration: number;
    if (angleDeg < 53) {
      baseDuration = 3.2 + 1.4; // full white + fade
    } else if (angleDeg < 72) {
      baseDuration = 2.6;
    } else if (angleDeg < 101) {
      baseDuration = 1.65;
    } else {
      baseDuration = 0.85; // back-flash brief fade
    }

    const distScale = clamp(1 - Math.max(0, dist - 8) / 36, 0.25, 1.0);
    const totalBlind = baseDuration * distScale;

    if (totalBlind > p.flashBlindRemaining) {
      p.flashBlindRemaining = totalBlind;
      p.flashBlindTotal = totalBlind;
    }
  }
}

export function stepActiveZones(opts: {
  dt: number;
  tick: number;
  players: PlayerState[];
  smokes: SmokeVolumeState[];
  fires: FireZoneState[];
  ruleset: MatchRuleset;
  events: SimEvent[];
}): void {
  const { dt, tick, players, smokes, fires, ruleset, events } = opts;
  const tickRate = ruleset.global.rules.tickRate;

  // Update flash timers
  for (const p of players) {
    if (p.flashBlindRemaining > 0) {
      p.flashBlindRemaining = Math.max(0, p.flashBlindRemaining - dt);
    }
  }

  // Update smoke volumes & prune expired carved holes
  for (let i = smokes.length - 1; i >= 0; i--) {
    const sm = smokes[i];
    sm.remainingSec -= dt;
    sm.carvedHoles = sm.carvedHoles.filter((h) => h.expiresAtTick > tick);
    if (sm.remainingSec <= 0) {
      smokes.splice(i, 1);
    }
  }

  // Update fire zones & apply ramping DPS (20 -> 40 HP/s)
  for (let i = fires.length - 1; i >= 0; i--) {
    const f = fires[i];
    f.remainingSec -= dt;
    f.ageSec += dt;
    if (f.remainingSec <= 0) {
      fires.splice(i, 1);
      continue;
    }

    // Extinguish if overlapped by active smoke
    let extinguished = false;
    for (const sm of smokes) {
      if (distanceVec3(sm.center, f.center) <= sm.radius + f.radius * 0.6) {
        extinguished = true;
        break;
      }
    }
    if (extinguished) {
      fires.splice(i, 1);
      continue;
    }

    // Apply burn ticks every 0.25s (16 ticks @ 64Hz)
    const burnIntervalTicks = Math.max(1, Math.round(0.25 * tickRate));
    if (tick % burnIntervalTicks === 0) {
      const dps = clamp(20 + (f.ageSec / 2.5) * 20, 20, 40);
      const tickDmg = Math.max(1, Math.round(dps * 0.25));
      const attacker = players.find((p) => p.id === f.ownerId);

      for (const target of players) {
        if (!target.alive) continue;
        if (
          target.id !== f.ownerId &&
          !ruleset.global.match.friendlyFire &&
          f.team !== 'FFA' &&
          target.team === f.team
        ) {
          continue;
        }
        const dx = target.pos.x - f.center.x;
        const dz = target.pos.z - f.center.z;
        const dy = Math.abs(target.pos.y - f.center.y);
        if (Math.hypot(dx, dz) <= f.radius && dy <= 1.8) {
          const mult = target.id === f.ownerId ? ruleset.global.vitality.selfDamageScale : 1.0;
          const dmg = Math.max(1, Math.floor(tickDmg * mult));
          target.hp = Math.max(0, target.hp - dmg);
          target.lastDamagedTimeSec = tick / tickRate;
          if (attacker && attacker.id !== target.id) attacker.damageDealt += dmg;

          const fatal = target.hp <= 0;
          events.push({
            type: 'hit',
            tick,
            attackerId: f.ownerId,
            victimId: target.id,
            weaponId: 'cs2_molotov',
            zone: 'legs',
            damage: dmg,
            armorDamage: 0,
            wallbang: false,
            throughSmoke: false,
            point: { ...target.pos },
            fatal,
          });
          if (fatal) {
            target.alive = false;
            target.deaths++;
            if (attacker && attacker.id !== target.id) {
              attacker.kills++;
              attacker.money = Math.min(16000, attacker.money + 300);
            }
            events.push({
              type: 'kill',
              tick,
              attackerId: f.ownerId,
              victimId: target.id,
              weaponId: 'cs2_molotov',
              headshot: false,
              wallbang: false,
              throughSmoke: false,
            });
          }
        }
      }
    }
  }
}

// Register placeholder/metadata entries in AbilityRegistry for CS2 grenades
const cs2GrenadeMeta: Array<{ id: string; name: string }> = [
  { id: 'cs2_flashbang', name: 'Flashbang' },
  { id: 'cs2_smoke', name: 'Smoke Grenade' },
  { id: 'cs2_hegrenade', name: 'HE Grenade' },
  { id: 'cs2_molotov', name: 'Molotov' },
];

for (const meta of cs2GrenadeMeta) {
  const mod: IAbilityModule = {
    id: meta.id,
    name: meta.name,
    kind: 'throwable',
    cooldownSec: 0,
    maxCharges: 2,
    canActivate: () => true,
    onActivate: () => {},
  };
  abilityRegistry.register(mod);
}
