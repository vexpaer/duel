import {
  aabbFromCenterFoot,
  clamp,
  clampHorizontalSpeed,
  computeHorizontalWishDir,
  DEG_TO_RAD,
  dot,
  dotXZ,
  horizontalBasisFromYaw,
  lengthXZ,
  lerp,
  moveTowards,
  moveTowardsXZ,
  normalizeXZ,
  type AABB,
  type Vec3,
} from './math';
import { BUTTON, hasButton, type UserCmd } from './input';
import { CS2_PLAYER_DIMENSIONS, type StanceKind } from './hitbox';
import type { MovementConfig } from './ruleset';
import type { PlayerState } from './state';
import { COLLISION_MASK, type IWorldQuery } from './worldTypes';

export interface MovementContext {
  player: PlayerState;
  cmd: UserCmd;
  dt: number;
  config: MovementConfig;
  world: IWorldQuery;
  weaponMaxSpeed: number;
  isScoped: boolean;
  isADS: boolean;
  freezeMovement: boolean;
}

export interface IMovementOverride {
  id: string;
  step(ctx: MovementContext): boolean; // returns true while still active
}

export interface IMovementModifier {
  id: string;
  modifyMaxSpeed?(ctx: MovementContext, currentMax: number): number;
  postStep?(ctx: MovementContext): void;
}

export interface StepMovementResult {
  landed: boolean;
  landingImpactSpeed: number;
  jumped: boolean;
  wallkicked: boolean;
  steppedDistanceXZ: number;
}

const STEP_HEIGHT = 0.4572; // 18u
const GROUND_CHECK_DIST = 0.025;

export function getPlayerAABB(player: PlayerState, stanceOverride?: StanceKind): AABB {
  const stance = stanceOverride ?? player.stance;
  const s = player.bodyScale;
  const hw = CS2_PLAYER_DIMENSIONS.halfWidth * s;
  const h =
    stance === 'standing'
      ? CS2_PLAYER_DIMENSIONS.standHeight * s
      : CS2_PLAYER_DIMENSIONS.crouchHeight * s;
  const liftY = stance === 'air_crouching' ? CS2_PLAYER_DIMENSIONS.airCrouchLift * s : 0;
  return {
    min: { x: player.pos.x - hw, y: player.pos.y + liftY, z: player.pos.z - hw },
    max: { x: player.pos.x + hw, y: player.pos.y + liftY + h, z: player.pos.z + hw },
  };
}

export function applyMovementTagging(
  target: PlayerState,
  config: MovementConfig,
  weaponTaggingPower: number,
  targetWeaponMaxSpeed: number,
): void {
  if (!config.interaction.taggingEnabled) return;
  const mobilityNorm = clamp(targetWeaponMaxSpeed / 6.35, 0.5, 1.0);
  const strength = config.interaction.taggingStrength * weaponTaggingPower * (1.25 - mobilityNorm * 0.45);
  const ratio = clamp(1.0 - strength, 0.2, 0.9);
  target.vel.x *= ratio;
  target.vel.z *= ratio;
  target.taggedSpeedCap = Math.min(
    target.taggingRemaining > 0 ? target.taggedSpeedCap : targetWeaponMaxSpeed,
    targetWeaponMaxSpeed * ratio,
  );
  target.taggingDuration = config.interaction.taggingDurationSec;
  target.taggingRemaining = config.interaction.taggingDurationSec;
}

export class MovementPipeline {
  private modifiers: IMovementModifier[] = [];

  registerModifier(mod: IMovementModifier): void {
    this.modifiers.push(mod);
  }

  step(
    ctx: MovementContext,
    activeOverride?: IMovementOverride | null,
  ): StepMovementResult {
    const { player: p, cmd, dt, config, world } = ctx;
    const prevPosX = p.pos.x;
    const prevPosZ = p.pos.z;
    const wasOnGround = p.onGround;
    const prevVelY = p.vel.y;

    let jumped = false;
    let wallkicked = false;

    if (ctx.freezeMovement) {
      p.vel.x = 0;
      p.vel.y = 0;
      p.vel.z = 0;
      p.yaw = cmd.yaw;
      p.pitch = cmd.pitch;
      updateGroundState(p, world, config);
      p.jumpHeldPrev = hasButton(cmd, BUTTON.JUMP);
      p.crouchHeldPrev = hasButton(cmd, BUTTON.CROUCH);
      return { landed: false, landingImpactSpeed: 0, jumped: false, wallkicked: false, steppedDistanceXZ: 0 };
    }

    p.yaw = cmd.yaw;
    p.pitch = cmd.pitch;

    // 1. Update timers
    if (p.slideBoostCooldown > 0) p.slideBoostCooldown = Math.max(0, p.slideBoostCooldown - dt);
    if (p.wallAttachCooldown > 0) p.wallAttachCooldown = Math.max(0, p.wallAttachCooldown - dt);
    if (p.lurchTimer > 0) p.lurchTimer = Math.max(0, p.lurchTimer - dt);

    const jumpHeld = hasButton(cmd, BUTTON.JUMP);
    const crouchHeld = hasButton(cmd, BUTTON.CROUCH);
    const jumpPressed = jumpHeld && !p.jumpHeldPrev;
    const walkHeld = hasButton(cmd, BUTTON.WALK);
    const sprintHeld = hasButton(cmd, BUTTON.SPRINT);

    if (jumpPressed) {
      p.jumpBufferTimer = config.air.jumpBufferMs * 0.001;
    } else if (p.jumpBufferTimer > 0) {
      p.jumpBufferTimer = Math.max(0, p.jumpBufferTimer - dt);
    }

    // 2. Handle Stance / Crouch transitions with ceiling clearance safety
    updateCrouchStance(p, crouchHeld, dt, config, world);

    // 3. Active Movement Override (Hook / Dash / Sword Lunge / Mantle)
    if (activeOverride && activeOverride.step(ctx)) {
      stepSlideMoveAABB(p, dt, world, config);
      updateGroundState(p, world, config);
      p.jumpHeldPrev = jumpHeld;
      p.crouchHeldPrev = crouchHeld;
      return {
        landed: !wasOnGround && p.onGround,
        landingImpactSpeed: !wasOnGround && p.onGround ? Math.max(0, -prevVelY) : 0,
        jumped: false,
        wallkicked: false,
        steppedDistanceXZ: Math.hypot(p.pos.x - prevPosX, p.pos.z - prevPosZ),
      };
    }

    // 4. Compute effective max speed
    const baseWeaponSpeed = lerp(config.ground.baseSpeed, ctx.weaponMaxSpeed, config.ground.weaponWeightScale);
    let maxSpeed = baseWeaponSpeed * p.activeSpeedMultiplier;

    if (ctx.isScoped || ctx.isADS) {
      maxSpeed *= config.ground.adsSpeedScale;
    }

    // Sprint
    p.isSprinting = false;
    if (
      config.sprint.enabled &&
      sprintHeld &&
      !crouchHeld &&
      !ctx.isADS &&
      !ctx.isScoped &&
      isSprintDirectionAllowed(cmd, config.sprint.directionRule)
    ) {
      if (!config.sprint.staminaEnabled || p.sprintStamina > 0) {
        p.isSprinting = true;
        maxSpeed *= config.sprint.speedScale;
        if (config.sprint.staminaEnabled) {
          p.sprintStamina = Math.max(0, p.sprintStamina - 20 * dt);
        }
      }
    } else if (config.sprint.staminaEnabled) {
      p.sprintStamina = Math.min(config.sprint.maxStamina, p.sprintStamina + config.sprint.regenRate * dt);
    }

    // Directional speed modifiers (OW backpedal penalty, etc.)
    if (cmd.forwardMove < 0) {
      maxSpeed *= cmd.sideMove !== 0 ? lerp(1, config.ground.backpedalScale, 0.7) : config.ground.backpedalScale;
    } else if (cmd.forwardMove === 0 && cmd.sideMove !== 0) {
      maxSpeed *= config.ground.strafeScale;
    }

    if (p.stance !== 'standing' && p.onGround && !p.isSliding) {
      maxSpeed *= config.crouch.speedScale;
    } else if (walkHeld && p.onGround && !p.isSprinting) {
      maxSpeed *= config.ground.walkSpeedScale;
    }

    if (p.taggingRemaining > 0) {
      maxSpeed = Math.min(maxSpeed, p.taggedSpeedCap);
      p.taggingRemaining = Math.max(0, p.taggingRemaining - dt);
    }

    for (let i = 0; i < this.modifiers.length; i++) {
      const m = this.modifiers[i];
      if (m.modifyMaxSpeed) maxSpeed = m.modifyMaxSpeed(ctx, maxSpeed);
    }

    // 5. Check Ladder interaction
    const ladderZone = config.interaction.laddersEnabled
      ? world.isInsideZone(
          { x: p.pos.x, y: p.pos.y + 0.9, z: p.pos.z },
          'ladder',
        )
      : null;

    if (ladderZone) {
      p.onLadder = true;
      p.isWallrunning = false;
      p.isSliding = false;
      stepLadderMove(p, cmd, dt, config, ladderZone.ladderNormal ?? { x: 0, y: 0, z: 1 });
      if (jumpPressed) {
        const ln = ladderZone.ladderNormal ?? { x: 0, y: 0, z: 1 };
        p.vel.x = ln.x * 4.2;
        p.vel.z = ln.z * 4.2;
        p.vel.y = 4.5;
        p.onLadder = false;
        jumped = true;
      }
      stepSlideMoveAABB(p, dt, world, config);
      updateGroundState(p, world, config);
      p.jumpHeldPrev = jumpHeld;
      p.crouchHeldPrev = crouchHeld;
      return {
        landed: !wasOnGround && p.onGround,
        landingImpactSpeed: !wasOnGround && p.onGround ? Math.max(0, -prevVelY) : 0,
        jumped,
        wallkicked: false,
        steppedDistanceXZ: Math.hypot(p.pos.x - prevPosX, p.pos.z - prevPosZ),
      };
    }
    p.onLadder = false;

    const wishDir = computeHorizontalWishDir(cmd.yaw, cmd.forwardMove, cmd.sideMove);
    const wishSpeed = wishDir.x !== 0 || wishDir.z !== 0 ? maxSpeed : 0;
    const jumpImpulse = Math.sqrt(2 * config.air.gravity * config.air.jumpHeight);

    // 6. Wallrun detection & movement (Titanfall 2 preset)
    if (config.wallrun.enabled && !p.onGround && !p.isWallrunning && p.wallAttachCooldown <= 0) {
      const wall = probeSideWall(p, world, config.wallrun.walljumpAwayVelocity > 0 ? 0.52 : 0.45);
      if (wall && lengthXZ(p.vel) >= config.wallrun.minEntrySpeed) {
        const velDir = normalizeXZ(p.vel);
        const approachCos = Math.abs(dotXZ(velDir, wall.normal));
        const maxCos = Math.sin(config.wallrun.maxEntryAngleDeg * DEG_TO_RAD);
        const sameWall =
          !config.wallrun.allowSameWallReattach &&
          p.lastWallNormal !== null &&
          dot(p.lastWallNormal, wall.normal) > 0.92;
        if (approachCos <= maxCos && !sameWall) {
          p.isWallrunning = true;
          p.wallrunTimer = 0;
          p.wallNormal = wall.normal;
          p.wallSide = wall.side;
          p.extraJumpsRemaining = config.air.extraAirJumps;
        }
      }
    }

    if (p.isWallrunning) {
      p.wallrunTimer += dt;
      p.extraJumpsRemaining = config.air.extraAirJumps;
      const { forward } = horizontalBasisFromYaw(cmd.yaw);
      const tangent = computeWallTangent(p.wallNormal, forward);
      const currentAlong = dotXZ(p.vel, tangent);
      const targetAlong = Math.max(currentAlong, baseWeaponSpeed * config.wallrun.speedMultiplier);
      const nextAlong = moveTowards(currentAlong, targetAlong, 24.0 * dt);
      p.vel.x = tangent.x * nextAlong;
      p.vel.z = tangent.z * nextAlong;
      p.vel.y = Math.max(
        p.vel.y - config.air.gravity * config.wallrun.gravityScale * dt,
        -1.8,
      );
      p.cameraRollDeg = moveTowards(p.cameraRollDeg, p.wallSide * config.wallrun.cameraTiltDeg, 90 * dt);

      const stillTouching = probeWallWithNormal(p, world, p.wallNormal, 0.6);
      if (jumpPressed || p.jumpBufferTimer > 0) {
        const kickWindowBonus =
          p.wallrunTimer < 0.25
            ? config.wallrun.walljumpForwardBoost
            : config.wallrun.walljumpForwardBoost * 0.55;
        p.vel.x += p.wallNormal.x * config.wallrun.walljumpAwayVelocity + tangent.x * kickWindowBonus;
        p.vel.z += p.wallNormal.z * config.wallrun.walljumpAwayVelocity + tangent.z * kickWindowBonus;
        p.vel.y = config.wallrun.walljumpUpVelocity;
        p.isWallrunning = false;
        p.lastWallNormal = { ...p.wallNormal };
        p.wallAttachCooldown = 0.22;
        p.jumpBufferTimer = 0;
        if (config.air.lurchEnabled) p.lurchTimer = config.air.lurchWindowSec;
        wallkicked = true;
        jumped = true;
      } else if (
        p.wallrunTimer >= config.wallrun.maxDurationSec ||
        !stillTouching ||
        crouchHeld
      ) {
        p.isWallrunning = false;
        p.lastWallNormal = { ...p.wallNormal };
        p.wallAttachCooldown = 0.25;
      }
    } else {
      p.cameraRollDeg = moveTowards(p.cameraRollDeg, 0, 90 * dt);
    }

    // 7. Ground / Slide / Air State Machine
    if (!p.isWallrunning) {
      if (p.onGround) {
        p.coyoteTimer = config.air.coyoteTimeMs * 0.001;
        p.lastWallNormal = null;
        p.extraJumpsRemaining = config.air.extraAirJumps;
        p.stamina = Math.max(0, p.stamina - 60.0 * dt);

        const horizSpeed = lengthXZ(p.vel);
        // Enter slide if enabled and crouch pressed at speed
        if (
          config.slide.enabled &&
          crouchHeld &&
          !p.isSliding &&
          horizSpeed >= config.slide.minTriggerSpeed
        ) {
          p.isSliding = true;
          p.slideTimer = 0;
          if (p.slideBoostCooldown <= 0 && horizSpeed < config.slide.maxSpeed) {
            const dir = normalizeXZ(p.vel);
            p.vel.x += dir.x * config.slide.initialBoost;
            p.vel.z += dir.z * config.slide.initialBoost;
            clampHorizontalSpeed(p.vel, config.slide.maxSpeed);
            p.slideBoostCooldown = config.slide.cooldownSec;
          }
        }

        const wantJump =
          (config.bhop.autoBhop && jumpHeld) || jumpPressed || p.jumpBufferTimer > 0;

        if (wantJump) {
          // CS2 / Val bhop cap vs TF2 Slide-Hop
          if (!(p.isSliding && config.slide.slideHopEnabled)) {
            const cap = maxSpeed * config.bhop.speedCapMultiplier;
            if (horizSpeed > cap && config.bhop.overCapDecay > 0) {
              const targetCap = lerp(horizSpeed, cap, config.bhop.overCapDecay);
              const scale = targetCap / horizSpeed;
              p.vel.x *= scale;
              p.vel.z *= scale;
            }
          }
          const staminaFactor = 1.0 - (p.stamina / 100.0) * config.bhop.landingSlowdown * 0.6;
          p.vel.y = jumpImpulse * staminaFactor;
          p.stamina = Math.min(80.0, p.stamina + 25.0);
          p.onGround = false;
          p.isSliding = false;
          p.coyoteTimer = 0;
          p.jumpBufferTimer = 0;
          if (config.air.lurchEnabled) p.lurchTimer = config.air.lurchWindowSec;
          jumped = true;
        } else if (p.isSliding) {
          p.slideTimer += dt;
          applySlideUpdate(p, wishDir, dt, config);
          if (
            !crouchHeld ||
            p.slideTimer >= config.slide.maxDurationSec ||
            (p.slideTimer >= config.slide.minDurationSec && lengthXZ(p.vel) < 3.0)
          ) {
            p.isSliding = false;
          }
        } else {
          // Ground Friction & Acceleration based on selected model
          applyGroundModel(p, wishDir, wishSpeed, dt, config);
        }
      } else {
        // Airborne
        p.isSliding = false;
        if (p.coyoteTimer > 0) p.coyoteTimer = Math.max(0, p.coyoteTimer - dt);

        // Coyote jump or Extra Air Jump (Double Jump)
        if ((jumpPressed || p.jumpBufferTimer > 0) && p.coyoteTimer > 0) {
          p.vel.y = jumpImpulse;
          p.coyoteTimer = 0;
          p.jumpBufferTimer = 0;
          if (config.air.lurchEnabled) p.lurchTimer = config.air.lurchWindowSec;
          jumped = true;
        } else if (jumpPressed && p.extraJumpsRemaining > 0) {
          p.extraJumpsRemaining--;
          p.vel.y = jumpImpulse * config.air.extraJumpHeightScale;
          if (config.air.extraJumpRedirect > 0 && (wishDir.x !== 0 || wishDir.z !== 0)) {
            const curSpd = Math.max(lengthXZ(p.vel), maxSpeed);
            const curDir = normalizeXZ(p.vel);
            const redir = normalizeXZ({
              x: lerp(curDir.x, wishDir.x, config.air.extraJumpRedirect),
              y: 0,
              z: lerp(curDir.z, wishDir.z, config.air.extraJumpRedirect),
            });
            p.vel.x = redir.x * curSpd;
            p.vel.z = redir.z * curSpd;
          }
          if (config.air.lurchEnabled) p.lurchTimer = config.air.lurchWindowSec;
          jumped = true;
        }

        // Lurch / Tap-Strafing (Respawn engine mechanic)
        if (config.air.lurchEnabled && p.lurchTimer > 0 && cmd.hasNewDirectionalPress) {
          if (wishDir.x !== 0 || wishDir.z !== 0) {
            const speed = lengthXZ(p.vel);
            if (speed > 0.1) {
              const decay = p.lurchTimer / config.air.lurchWindowSec;
              const blend = config.air.lurchStrength * decay;
              const curDir = normalizeXZ(p.vel);
              const cosAngle = clamp(dotXZ(curDir, wishDir), -1, 1);
              const preserve = cosAngle >= 0 ? 1.0 : lerp(0.75, 1.0, cosAngle + 1);
              const nextDir = normalizeXZ({
                x: curDir.x * (1 - blend) + wishDir.x * blend,
                y: 0,
                z: curDir.z * (1 - blend) + wishDir.z * blend,
              });
              p.vel.x = nextDir.x * speed * preserve;
              p.vel.z = nextDir.z * speed * preserve;
            }
          }
        }

        // Half-step gravity + Air Control + Half-step gravity (exact Source integration)
        p.vel.y -= 0.5 * config.air.gravity * dt;

        if (config.air.airControlModel === 'source_airstrafe') {
          if (wishSpeed > 0) {
            const wishSpd = Math.min(wishSpeed, config.air.airSpeedCap);
            const currentSpeed = dotXZ(p.vel, wishDir);
            const addSpeed = wishSpd - currentSpeed;
            if (addSpeed > 0) {
              const accelSpeed = Math.min(config.air.airAccel * wishSpeed * dt, addSpeed);
              p.vel.x += accelSpeed * wishDir.x;
              p.vel.z += accelSpeed * wishDir.z;
            }
          }
        } else if (config.air.airControlModel === 'direct_control') {
          if (wishSpeed > 0) {
            const airCap = Math.max(lengthXZ(p.vel), maxSpeed);
            p.vel.x += wishDir.x * config.air.airAccel * dt;
            p.vel.z += wishDir.z * config.air.airAccel * dt;
            clampHorizontalSpeed(p.vel, airCap);
          }
        }

        if (config.air.airDrag > 0) {
          const drag = Math.max(0, 1 - config.air.airDrag * dt);
          p.vel.x *= drag;
          p.vel.z *= drag;
        }

        p.vel.y -= 0.5 * config.air.gravity * dt;
      }

      // 8. Execute Swept AABB StepSlideMove
      stepSlideMoveAABB(p, dt, world, config);
      updateGroundState(p, world, config);

      // Landing deceleration if configured
      if (!wasOnGround && p.onGround && config.bhop.landingSlowdown > 0 && !p.isSliding) {
        if (!config.bhop.autoBhop && !jumpHeld) {
          const factor = 1.0 - config.bhop.landingSlowdown * 0.25;
          p.vel.x *= factor;
          p.vel.z *= factor;
        }
      }
    }

    for (let i = 0; i < this.modifiers.length; i++) {
      this.modifiers[i].postStep?.(ctx);
    }

    p.jumpHeldPrev = jumpHeld;
    p.crouchHeldPrev = crouchHeld;

    return {
      landed: !wasOnGround && p.onGround,
      landingImpactSpeed: !wasOnGround && p.onGround ? Math.max(0, -prevVelY) : 0,
      jumped,
      wallkicked,
      steppedDistanceXZ: Math.hypot(p.pos.x - prevPosX, p.pos.z - prevPosZ),
    };
  }
}

function isSprintDirectionAllowed(
  cmd: UserCmd,
  rule: MovementConfig['sprint']['directionRule'],
): boolean {
  if (rule === 'omnidirectional') return cmd.forwardMove !== 0 || cmd.sideMove !== 0;
  if (rule === 'forward_only') return cmd.forwardMove > 0 && cmd.sideMove === 0;
  return cmd.forwardMove > 0;
}

function updateCrouchStance(
  p: PlayerState,
  crouchHeld: boolean,
  dt: number,
  config: MovementConfig,
  world: IWorldQuery,
): void {
  if (!config.crouch.enabled) {
    p.stance = 'standing';
    p.crouchRatio = 0;
    return;
  }

  // Crouch spam fatigue recovery
  p.crouchStamina = Math.min(1.0, p.crouchStamina + 0.45 * dt);
  if (crouchHeld !== p.crouchHeldPrev && config.crouch.spamPenaltyEnabled) {
    p.crouchStamina = Math.max(0.2, p.crouchStamina - 0.24);
  }

  const transitionRate =
    config.crouch.transitionMs <= 0
      ? 100
      : (1000 / config.crouch.transitionMs) * clamp(p.crouchStamina, 0.25, 1.0);

  if (crouchHeld) {
    p.crouchRatio = moveTowards(p.crouchRatio, 1, transitionRate * dt);
    if (!p.onGround && config.crouch.airCrouchJumpEnabled) {
      p.stance = 'air_crouching';
    } else {
      p.stance = 'crouching';
    }
  } else {
    // Verify standing AABB has no ceiling collision before uncrouching
    const standBox = getPlayerAABB(p, 'standing');
    const upTest = world.sweepAABB(standBox, { x: 0, y: 0.001, z: 0 }, COLLISION_MASK.ALL_WORLD);
    if (!upTest.startedSolid) {
      // If coming out of air_crouching in midair, make sure lowering feet doesn't penetrate floor
      if (p.stance === 'air_crouching' && !p.onGround) {
        const curBox = getPlayerAABB(p, 'air_crouching');
        const downDist = CS2_PLAYER_DIMENSIONS.airCrouchLift * p.bodyScale;
        const floorCheck = world.sweepAABB(
          curBox,
          { x: 0, y: -downDist, z: 0 },
          COLLISION_MASK.ALL_WORLD,
        );
        if (floorCheck.hit) {
          // Shift foot pos up slightly so player stands cleanly on top of box
          p.pos.y += downDist * (1 - floorCheck.fraction);
          p.onGround = true;
        }
      }
      p.stance = 'standing';
      p.crouchRatio = moveTowards(p.crouchRatio, 0, transitionRate * dt);
    }
  }
}

function applyGroundModel(
  p: PlayerState,
  wishDir: Vec3,
  wishSpeed: number,
  dt: number,
  config: MovementConfig,
): void {
  const model = config.ground.accelModel;

  if (model === 'instant_arcade') {
    const accel = Math.max(config.ground.groundAccel, 80);
    moveTowardsXZ(p.vel, wishDir.x * wishSpeed, wishDir.z * wishSpeed, accel * dt);
    return;
  }

  if (model === 'valorant_dual_brake') {
    const expFriction = 3.3;
    const flatBrake = 28.6;
    if (wishSpeed <= 0.001) {
      const speed = lengthXZ(p.vel);
      if (speed > 0.001) {
        const drop = (speed * expFriction + flatBrake) * dt;
        const newSpeed = Math.max(0, speed - drop);
        const s = newSpeed / speed;
        p.vel.x *= s;
        p.vel.z *= s;
      }
    } else {
      const targetX = wishDir.x * wishSpeed;
      const targetZ = wishDir.z * wishSpeed;
      const dotVel = dotXZ(p.vel, wishDir);
      const accel = dotVel < 0 ? config.ground.groundAccel + flatBrake : config.ground.groundAccel;
      moveTowardsXZ(p.vel, targetX, targetZ, accel * dt);
    }
    return;
  }

  // Default: Source 2 / Quake PMove exact friction + acceleration
  const speed = lengthXZ(p.vel);
  if (speed > 0.0001) {
    const control = Math.max(speed, config.ground.stopSpeed);
    const drop = control * config.ground.groundFriction * p.surfaceFriction * dt;
    const newSpeed = Math.max(0, speed - drop);
    if (newSpeed !== speed) {
      const ratio = newSpeed / speed;
      p.vel.x *= ratio;
      p.vel.z *= ratio;
    }
  }

  if (wishSpeed > 0.0001) {
    const currentSpeed = dotXZ(p.vel, wishDir);
    const addSpeed = wishSpeed - currentSpeed;
    if (addSpeed > 0) {
      const bonus = currentSpeed < 0 ? config.ground.counterStrafeBonus : 1.0;
      const accelSpeed = Math.min(
        config.ground.groundAccel * bonus * dt * wishSpeed * p.surfaceFriction,
        addSpeed,
      );
      p.vel.x += accelSpeed * wishDir.x;
      p.vel.z += accelSpeed * wishDir.z;
    }
  }
}

function applySlideUpdate(
  p: PlayerState,
  wishDir: Vec3,
  dt: number,
  config: MovementConfig,
): void {
  const speed = lengthXZ(p.vel);
  if (speed > 0.001) {
    const drop = speed * config.slide.friction * dt;
    const newSpeed = Math.max(0, speed - drop);
    const ratio = newSpeed / speed;
    p.vel.x *= ratio;
    p.vel.z *= ratio;

    // Slight steering while sliding
    if ((wishDir.x !== 0 || wishDir.z !== 0) && config.slide.steerControl > 0) {
      const curDir = normalizeXZ(p.vel);
      const steered = normalizeXZ({
        x: lerp(curDir.x, wishDir.x, config.slide.steerControl * dt * 2.5),
        y: 0,
        z: lerp(curDir.z, wishDir.z, config.slide.steerControl * dt * 2.5),
      });
      const spd = lengthXZ(p.vel);
      p.vel.x = steered.x * spd;
      p.vel.z = steered.z * spd;
    }
  }
}

function stepLadderMove(
  p: PlayerState,
  cmd: UserCmd,
  dt: number,
  config: MovementConfig,
  ladderNormal: Vec3,
): void {
  const climbSpeed = 5.08; // ~200 u/s
  const { forward, right } = horizontalBasisFromYaw(cmd.yaw);
  const lookUp = Math.sin(cmd.pitch);
  const horizForward = forward;

  // Vertical along ladder when pressing W/S based on pitch
  let vy = 0;
  let vx = 0;
  let vz = 0;

  if (cmd.forwardMove !== 0) {
    const pitchBoost = Math.abs(lookUp) > 0.15 ? Math.sign(lookUp) : 1;
    vy += cmd.forwardMove * pitchBoost * climbSpeed;
    // Slight push toward ladder normal
    vx += horizForward.x * cmd.forwardMove * 0.6;
    vz += horizForward.z * cmd.forwardMove * 0.6;
  }

  // CS classic strafe boost on ladders
  if (config.interaction.ladderStrafeBoost && cmd.sideMove !== 0) {
    const tangent = normalizeXZ({ x: -ladderNormal.z, y: 0, z: ladderNormal.x });
    const strafeSign = Math.sign(dotXZ(right, tangent)) || 1;
    const strafeSpd = climbSpeed * 0.72;
    vx += tangent.x * cmd.sideMove * strafeSign * strafeSpd;
    vz += tangent.z * cmd.sideMove * strafeSign * strafeSpd;
  }

  p.vel.x = vx;
  p.vel.y = vy;
  p.vel.z = vz;
  void dt;
}

/**
 * Source-style StepSlideMove with Swept AABB.
 * Handles up to 4 collision plane clips + 18u (0.4572m) automatic step-up.
 */
function stepSlideMoveAABB(
  p: PlayerState,
  dt: number,
  world: IWorldQuery,
  config: MovementConfig,
): void {
  const startPos = { ...p.pos };
  const startVel = { ...p.vel };

  slideMoveAABB(p, dt, world, config);

  // If moving horizontally on ground (or trying to step over small edge), also try stepping up 18u
  if (p.onGround || Math.abs(p.vel.y) < 1.0) {
    const downPos = { ...p.pos };
    const downVel = { ...p.vel };
    const distFlat = Math.hypot(downPos.x - startPos.x, downPos.z - startPos.z);

    // Restore and test step-up
    p.pos.x = startPos.x;
    p.pos.y = startPos.y;
    p.pos.z = startPos.z;
    p.vel.x = startVel.x;
    p.vel.y = startVel.y;
    p.vel.z = startVel.z;

    const upBox = getPlayerAABB(p);
    const stepUpHit = world.sweepAABB(upBox, { x: 0, y: STEP_HEIGHT, z: 0 }, COLLISION_MASK.ALL_WORLD);
    if (!stepUpHit.startedSolid) {
      p.pos.y += STEP_HEIGHT * stepUpHit.fraction;
      slideMoveAABB(p, dt, world, config);

      // Step back down onto surface
      const curBox = getPlayerAABB(p);
      const stepDownHit = world.sweepAABB(
        curBox,
        { x: 0, y: -(STEP_HEIGHT + 0.01), z: 0 },
        COLLISION_MASK.ALL_WORLD,
      );
      if (!stepDownHit.startedSolid) {
        p.pos.y -= (STEP_HEIGHT + 0.01) * stepDownHit.fraction;
      }

      const stepDistFlat = Math.hypot(p.pos.x - startPos.x, p.pos.z - startPos.z);
      const minWalkY = Math.cos(config.interaction.maxSlopeDeg * DEG_TO_RAD);
      const validStepFloor = !stepDownHit.hit || stepDownHit.normal.y >= minWalkY;

      if (stepDistFlat <= distFlat + 0.0005 || !validStepFloor) {
        // Keep original non-stepped result
        p.pos = downPos;
        p.vel = downVel;
      } else {
        p.vel.y = downVel.y;
      }
    } else {
      p.pos = downPos;
      p.vel = downVel;
    }
  }
}

function slideMoveAABB(
  p: PlayerState,
  dt: number,
  world: IWorldQuery,
  config: MovementConfig,
): void {
  let timeLeft = dt;
  const planes: Vec3[] = [];
  const primalVel = { ...p.vel };
  const minWalkY = Math.cos(config.interaction.maxSlopeDeg * DEG_TO_RAD);

  for (let bump = 0; bump < 4; bump++) {
    if (timeLeft <= 1e-6) break;
    const delta = {
      x: p.vel.x * timeLeft,
      y: p.vel.y * timeLeft,
      z: p.vel.z * timeLeft,
    };
    const box = getPlayerAABB(p);
    const trace = world.sweepAABB(box, delta, COLLISION_MASK.ALL_WORLD);

    if (trace.allSolid) {
      p.vel.x = 0;
      p.vel.y = 0;
      p.vel.z = 0;
      return;
    }

    if (trace.fraction > 0) {
      p.pos.x += delta.x * trace.fraction;
      p.pos.y += delta.y * trace.fraction;
      p.pos.z += delta.z * trace.fraction;
    }

    if (!trace.hit || trace.fraction >= 1.0) {
      break;
    }

    timeLeft -= timeLeft * trace.fraction;

    // On walkable floor, clear downward velocity cleanly
    const n = trace.normal;
    if (n.y >= minWalkY && p.vel.y < 0 && !config.bhop.surfAndSlopeBoost) {
      p.vel.y = 0;
    }

    planes.push(n);

    // Clip velocity against accumulated planes
    let clipped = false;
    for (let i = 0; i < planes.length; i++) {
      clipVelocity(p.vel, planes[i], 1.001);
      // Verify velocity doesn't point back into any earlier plane
      let valid = true;
      for (let j = 0; j < planes.length; j++) {
        if (j !== i && dot(p.vel, planes[j]) < -1e-4) {
          valid = false;
          break;
        }
      }
      if (valid) {
        clipped = true;
        break;
      }
    }

    if (!clipped) {
      if (planes.length === 2) {
        // Slide along crease of two planes
        const p0 = planes[0];
        const p1 = planes[1];
        const dir = {
          x: p0.y * p1.z - p0.z * p1.y,
          y: p0.z * p1.x - p0.x * p1.z,
          z: p0.x * p1.y - p0.y * p1.x,
        };
        const lenSq = dot(dir, dir);
        if (lenSq > 1e-8) {
          const d = dot(dir, p.vel) / lenSq;
          p.vel.x = dir.x * d;
          p.vel.y = dir.y * d;
          p.vel.z = dir.z * d;
        } else {
          p.vel.x = 0;
          p.vel.y = 0;
          p.vel.z = 0;
          break;
        }
      } else {
        p.vel.x = 0;
        p.vel.y = 0;
        p.vel.z = 0;
        break;
      }
    }

    if (dot(p.vel, primalVel) <= 0) {
      p.vel.x = 0;
      p.vel.y = 0;
      p.vel.z = 0;
      break;
    }
  }
}

function clipVelocity(vel: Vec3, normal: Vec3, overbounce: number): void {
  const backoff = dot(vel, normal) * overbounce;
  if (backoff >= 0) return;
  vel.x -= normal.x * backoff;
  vel.y -= normal.y * backoff;
  vel.z -= normal.z * backoff;
  if (Math.abs(vel.x) < 1e-5) vel.x = 0;
  if (Math.abs(vel.y) < 1e-5) vel.y = 0;
  if (Math.abs(vel.z) < 1e-5) vel.z = 0;
}

function updateGroundState(p: PlayerState, world: IWorldQuery, config: MovementConfig): void {
  if (p.vel.y > 2.2) {
    p.onGround = false;
    return;
  }
  const minWalkY = Math.cos(config.interaction.maxSlopeDeg * DEG_TO_RAD);
  const box = getPlayerAABB(p);
  const trace = world.sweepAABB(box, { x: 0, y: -GROUND_CHECK_DIST, z: 0 }, COLLISION_MASK.ALL_WORLD);
  if (trace.hit && trace.normal.y >= minWalkY) {
    p.onGround = true;
    p.surfaceFriction = 1.0;
    if (p.vel.y < 0) p.vel.y = 0;
    // Snap down cleanly
    p.pos.y -= GROUND_CHECK_DIST * trace.fraction;
  } else {
    p.onGround = false;
  }
}

function probeSideWall(
  p: PlayerState,
  world: IWorldQuery,
  dist: number,
): { normal: Vec3; side: number } | null {
  const { right } = horizontalBasisFromYaw(p.yaw);
  const origin = { x: p.pos.x, y: p.pos.y + 1.0, z: p.pos.z };
  const hitRight = world.raycast(origin, right, dist + CS2_PLAYER_DIMENSIONS.halfWidth);
  if (hitRight.hit && Math.abs(hitRight.normal.y) < 0.25) {
    return { normal: hitRight.normal, side: 1 };
  }
  const left = { x: -right.x, y: 0, z: -right.z };
  const hitLeft = world.raycast(origin, left, dist + CS2_PLAYER_DIMENSIONS.halfWidth);
  if (hitLeft.hit && Math.abs(hitLeft.normal.y) < 0.25) {
    return { normal: hitLeft.normal, side: -1 };
  }
  return null;
}

function probeWallWithNormal(
  p: PlayerState,
  world: IWorldQuery,
  wallNormal: Vec3,
  dist: number,
): boolean {
  const origin = { x: p.pos.x, y: p.pos.y + 1.0, z: p.pos.z };
  const intoWall = { x: -wallNormal.x, y: 0, z: -wallNormal.z };
  const hit = world.raycast(origin, intoWall, dist + CS2_PLAYER_DIMENSIONS.halfWidth);
  return hit.hit && dot(hit.normal, wallNormal) > 0.8;
}

function computeWallTangent(wallNormal: Vec3, lookForward: Vec3): Vec3 {
  // Two tangents in XZ plane: (-n.z, 0, n.x) and (n.z, 0, -n.x)
  const t1 = normalizeXZ({ x: -wallNormal.z, y: 0, z: wallNormal.x });
  const t2 = { x: -t1.x, y: 0, z: -t1.z };
  return dotXZ(lookForward, t1) >= 0 ? t1 : t2;
}

export { aabbFromCenterFoot };
