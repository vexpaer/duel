import * as THREE from 'three';
import { WEAPON_INSPECT_SECONDS } from '@duel/weapons';
import { clamp } from '@duel/core';
import type { ViewmodelAnimInput } from '../Renderer';
import type { WeaponRig } from './WeaponModels';

interface BaseRigPose {
  boltPos: THREE.Vector3;
  magPos: THREE.Vector3;
  pumpPos: THREE.Vector3;
  pinPos: THREE.Vector3;
  leftArmPos: THREE.Vector3;
  leftArmRot: THREE.Euler;
  rightArmPos: THREE.Vector3;
  rightArmRot: THREE.Euler;
}

export class ViewmodelAnimator {
  private basePose: BaseRigPose | null = null;
  private boundWeaponId = '';

  private bobPhase = 0;
  private swayX = 0;
  private swayY = 0;
  private strafeRoll = 0;
  private kickZ = 0;
  private kickPitch = 0;
  private boltBlowback = 0;
  private pumpRemaining = 0;
  private landDip = 0;
  private binding = true;
  private fallSpeed = 0;
  private stride = 0;
  private meleeSwingTimer = 0;
  private silencerTwistTimer = 0;

  private prevOnGround = true;
  private prevShotCount = 0;
  private prevMeleeCount = 0;
  private prevSilencerDetached = false;
  private lastWasHeavy = false;

  onWeaponChanged(rig: WeaponRig, weaponId: string, silencerDetached: boolean): void {
    this.boundWeaponId = weaponId;
    this.prevSilencerDetached = silencerDetached;
    this.silencerTwistTimer = 0;
    this.binding = true;
    this.pumpRemaining = 0;
    this.landDip = 0;
    this.fallSpeed = 0;
    this.meleeSwingTimer = 0;
    this.kickZ = 0;
    this.kickPitch = 0;
    this.boltBlowback = 0;

    this.basePose = {
      boltPos: rig.boltOrSlide ? rig.boltOrSlide.position.clone() : new THREE.Vector3(),
      magPos: rig.magazine ? rig.magazine.position.clone() : new THREE.Vector3(),
      pumpPos: rig.pumpForend ? rig.pumpForend.position.clone() : new THREE.Vector3(),
      pinPos: rig.grenadePin ? rig.grenadePin.position.clone() : new THREE.Vector3(),
      leftArmPos: rig.leftArmGroup ? rig.leftArmGroup.position.clone() : new THREE.Vector3(),
      leftArmRot: rig.leftArmGroup ? rig.leftArmGroup.rotation.clone() : new THREE.Euler(),
      rightArmPos: rig.rightArmGroup ? rig.rightArmGroup.position.clone() : new THREE.Vector3(),
      rightArmRot: rig.rightArmGroup ? rig.rightArmGroup.rotation.clone() : new THREE.Euler(),
    };

    if (rig.silencer) {
      rig.silencer.visible = !silencerDetached;
    }
  }

  update(
    pivot: THREE.Group,
    rig: WeaponRig,
    state: ViewmodelAnimInput,
    dt: number,
  ): void {
    if (!this.basePose || this.boundWeaponId !== state.weaponId) {
      this.onWeaponChanged(rig, state.weaponId, state.silencerDetached);
    }
    const base = this.basePose!;

    // A newly bound weapon can already have fired in an earlier slot or life.
    if (this.binding) {
      this.prevShotCount = state.shotCount;
      this.prevMeleeCount = state.meleeSwingCount;
      this.prevOnGround = state.onGround;
      this.binding = false;
    }

    // The physics step zeroes vertical velocity on contact.
    if (!state.onGround) this.fallSpeed = Math.max(0, -state.velY);
    if (!this.prevOnGround && state.onGround) {
      this.landDip = clamp(this.fallSpeed * 0.006, 0.015, 0.068);
    }
    this.prevOnGround = state.onGround;
    this.landDip = Math.max(0, this.landDip - dt * 0.34);

    // Trigger shoot blowback & recoil
    if (!rig.isMelee && !rig.isGrenade && state.shotCount > this.prevShotCount) {
      const isHeavyGun = state.weaponId === 'cs2_awp' || state.weaponId === 'cs2_deagle' || rig.isShotgun;
      this.kickZ = isHeavyGun ? 0.068 : rig.isTwoHanded ? 0.036 : 0.044;
      this.kickPitch = isHeavyGun ? 0.095 : 0.042;
      this.boltBlowback = 1.0;
      if (rig.pumpForend) this.pumpRemaining = 0.52;
    }
    this.prevShotCount = state.shotCount;
    this.kickZ = Math.max(0, this.kickZ - dt * 0.34);
    this.kickPitch = Math.max(0, this.kickPitch - dt * 0.45);
    this.boltBlowback = Math.max(0, this.boltBlowback - dt * 10.5);

    // Trigger knife swing
    if (rig.isMelee && state.meleeSwingCount > this.prevMeleeCount) {
      this.lastWasHeavy = state.lastMeleeHeavy;
      this.meleeSwingTimer = state.lastMeleeHeavy ? 0.46 : 0.32;
    }
    this.prevMeleeCount = state.meleeSwingCount;
    if (this.meleeSwingTimer > 0) {
      this.meleeSwingTimer = Math.max(0, this.meleeSwingTimer - dt);
    }

    // Trigger silencer attach/detach twist animation
    if (state.silencerDetached !== this.prevSilencerDetached) {
      this.prevSilencerDetached = state.silencerDetached;
      this.silencerTwistTimer = 0.55;
      if (rig.silencer) {
        rig.silencer.visible = !state.silencerDetached;
      }
    }
    if (this.silencerTwistTimer > 0) {
      this.silencerTwistTimer = Math.max(0, this.silencerTwistTimer - dt);
    }

    // Input reports radians accumulated since the preceding render.
    const rate = dt > 0 ? 1 / (60 * dt) : 0;
    const targetSwayX = clamp(state.aimDeltaX * rate * 0.35, -0.025, 0.025);
    const targetSwayY = clamp(-state.aimDeltaY * rate * 0.35, -0.022, 0.022);
    const lerpRate = 1 - Math.exp(-14 * dt);
    this.swayX += (targetSwayX - this.swayX) * lerpRate;
    this.swayY += (targetSwayY - this.swayY) * lerpRate;

    // Speed-driven figure-8 movement bob
    if (state.onGround && state.speed > 0.35) {
      this.bobPhase += dt * clamp(state.speed * 2.15, 3.5, 13.5);
    }
    const moveNorm = state.onGround ? clamp(state.speed / 6.0, 0, 1) : 0;
    this.stride += (moveNorm - this.stride) * lerpRate;
    const bobX = Math.cos(this.bobPhase * 0.5) * 0.0085 * this.stride;
    const bobY = Math.abs(Math.sin(this.bobPhase)) * -0.011 * this.stride;

    const crouchShiftY = state.stance === 'crouching' ? -0.014 : 0;
    const targetRoll = clamp(state.aimDeltaX * rate * 0.65, -0.08, 0.08);
    this.strafeRoll += (targetRoll - this.strafeRoll) * lerpRate;

    // Base CS2 right-hand camera placement calibrated per Blender weapon GLB
    const basePivotX = rig.viewOffset[0];
    const basePivotY = rig.viewOffset[1];
    const basePivotZ = rig.viewOffset[2];

    let offX = bobX + this.swayX;
    let offY = bobY - this.landDip + crouchShiftY + this.swayY;
    let offZ = this.kickZ;
    let rotX = this.kickPitch + (state.stance === 'air_crouching' ? 0.04 : 0);
    let rotY = -this.swayX * 0.85;
    let rotZ = this.strafeRoll;

    // Reset sub-parts to rest pose before animation layering
    if (rig.boltOrSlide) rig.boltOrSlide.position.copy(base.boltPos);
    if (rig.magazine) {
      rig.magazine.position.copy(base.magPos);
      rig.magazine.visible = true;
    }
    if (rig.pumpForend) rig.pumpForend.position.copy(base.pumpPos);
    if (rig.grenadePin) {
      rig.grenadePin.position.copy(base.pinPos);
      rig.grenadePin.visible = true;
    }
    if (rig.leftArmGroup) {
      rig.leftArmGroup.position.copy(base.leftArmPos);
      rig.leftArmGroup.rotation.copy(base.leftArmRot);
    }
    if (rig.rightArmGroup) {
      rig.rightArmGroup.position.copy(base.rightArmPos);
      rig.rightArmGroup.rotation.copy(base.rightArmRot);
    }

    // Molotov cloth flame pulse
    if (rig.flameMesh) {
      const flick = 0.85 + Math.sin(performance.now() * 0.028) * 0.2;
      rig.flameMesh.scale.set(flick, 0.9 + Math.cos(performance.now() * 0.037) * 0.25, flick);
    }

    // 1. Deploy / Draw Animation (with bolt rack near completion)
    if (state.deployRemaining > 0 && state.deployTotal > 0.05) {
      const p = clamp(1 - state.deployRemaining / state.deployTotal, 0, 1);
      const lift = (1 - p) * (1 - p);
      offY -= lift * 0.18;
      offX += lift * 0.08;
      rotX -= lift * 0.55;
      rotZ -= lift * 0.35;
      if (rig.boltOrSlide && p > 0.55 && p < 0.9) {
        const rack = Math.sin(((p - 0.55) / 0.35) * Math.PI);
        rig.boltOrSlide.position.z = base.boltPos.z + rack * 0.045;
      }
    }

    // 2. All tracks sample the simulation clock. A reload may start mid-cycle
    // when spectating, or be interrupted after any individual shell.
    if (state.reloading && state.reloadTotal > 0.05) {
      const p = clamp(1 - state.reloadRemaining / state.reloadTotal, 0, 1);
      const ease = THREE.MathUtils.smootherstep;
      if (rig.isShotgun) {
        const pulse = Math.sin(p * Math.PI) ** 2;
        rotZ += 0.41 * pulse;
        rotX += 0.13 * pulse;
        offY += 0.016 * pulse;
        if (rig.leftArmGroup) {
          rig.leftArmGroup.position.y -= 0.056 * pulse;
          rig.leftArmGroup.position.z += 0.17 * pulse;
        }
      } else {
        const tilt = ease(p, 0, 0.23) - ease(p, 0.68, 1);
        rotZ += 0.46 * tilt;
        rotY += 0.31 * tilt;
        offY += 0.053 * tilt;
        offZ -= 0.065 * tilt;
        offX -= 0.038 * tilt;

        if (rig.magazine && rig.magazineGrip) {
          const reach = ease(p, 0.02, 0.21) - ease(p, 0.66, 0.91);
          const travel = ease(p, 0.21, 0.39) - ease(p, 0.43, 0.65);
          // P90 feeds from above. Keep the hand and magazine on the same
          // trajectory without hiding or teleporting either mesh.
          const topFeed = state.weaponId === 'cs2_p90';
          const dy = (topFeed ? 0.095 : -0.235) * travel;
          const dx = (topFeed ? -0.20 : -0.048) * travel;
          rig.magazine.position.x += dx;
          rig.magazine.position.y += dy;
          if (rig.leftArmGroup) {
            const hand = rig.leftArmGroup.position;
            if (rig.isTwoHanded) {
              hand.lerp(rig.magazineGrip, reach);
              hand.y -= 0.019 * reach;
              hand.x -= 0.052 * Math.sin(Math.PI * reach);
            } else {
              hand.y -= 0.062 * reach;
            }
            hand.x += dx;
            hand.y += dy;
          }
          offY += 0.012 * (ease(p, 0.59, 0.66) - ease(p, 0.66, 0.75));
          if (rig.boltOrSlide) {
            rig.boltOrSlide.position.z += 0.045 * (ease(p, 0.74, 0.83) - ease(p, 0.83, 0.91));
          }
        }
      }
    }

    // 3. Silencer Twist Animation
    if (this.silencerTwistTimer > 0) {
      const sp = Math.sin((this.silencerTwistTimer / 0.55) * Math.PI);
      rotZ += sp * 0.65;
      rotY += sp * 0.32;
      offY -= sp * 0.05;
    }

    // 4. Lift, roll across the light, then settle at the original pose.
    if (state.inspectRemaining > 0 && !state.reloading && state.deployRemaining <= 0) {
      const t = 1 - state.inspectRemaining / WEAPON_INSPECT_SECONDS;
      const ease = THREE.MathUtils.smootherstep;
      const lift = ease(t, 0, 0.31) - ease(t, 0.67, 1);
      const roll = ease(t, 0.28, 0.69);
      offX -= 0.043 * lift;
      offY += 0.077 * lift;
      offZ -= 0.085 * lift;
      rotY += (0.82 - 0.29 * roll) * lift;
      rotZ += (0.17 - 0.61 * roll) * lift;
      rotX += (0.10 - 0.13 * roll) * lift;
    }

    // 5. Knife Slash / Heavy Stab Animation
    if (rig.isMelee && this.meleeSwingTimer > 0) {
      const total = this.lastWasHeavy ? 0.46 : 0.32;
      const p = 1 - this.meleeSwingTimer / total;
      const swing = Math.sin(p * Math.PI);
      const dir = state.meleeSwingCount % 2 === 0 ? 1 : -1;
      if (this.lastWasHeavy) {
        offZ -= swing * 0.14;
        offY += swing * 0.04;
        rotX -= swing * 0.95;
        rotZ -= swing * 0.35;
      } else {
        offX -= dir * swing * 0.11;
        offZ -= swing * 0.11;
        rotY += dir * swing * 0.85;
        rotZ += dir * swing * 0.72;
        rotX -= swing * 0.25;
      }
    }

    // 6. Grenade Pin-Pull Hold & Throw Release Follow-Through
    if (rig.isGrenade) {
      if (state.grenadePinPulled) {
        offX += 0.055;
        offY += 0.025;
        offZ += 0.095;
        rotX += 0.28;
        rotZ -= 0.24;
        if (rig.grenadePin) {
          rig.grenadePin.position.x = base.pinPos.x - 0.065;
          rig.grenadePin.position.y = base.pinPos.y - 0.02;
        }
        if (rig.leftArmGroup) {
          rig.leftArmGroup.position.x = base.leftArmPos.x - 0.055;
          rig.leftArmGroup.position.y = base.leftArmPos.y - 0.04;
        }
      } else if (state.grenadeThrowAnim > 0) {
        const tp = 1 - clamp(state.grenadeThrowAnim / 0.28, 0, 1);
        const whip = Math.sin(tp * Math.PI);
        offZ -= whip * 0.18;
        offY -= whip * 0.12;
        rotX -= whip * 0.85;
      }
    }

    if (rig.pumpForend && this.pumpRemaining > 0) {
      this.pumpRemaining = state.reloading ? 0 : Math.max(0, this.pumpRemaining - dt);
      const p = 1 - this.pumpRemaining / 0.52;
      const travel = 0.062 * (THREE.MathUtils.smootherstep(p, 0.18, 0.54)
        - THREE.MathUtils.smootherstep(p, 0.58, 0.95));
      rig.pumpForend.position.z += travel;
      if (rig.leftArmGroup) rig.leftArmGroup.position.z += travel;
    }

    // Apply bolt/slide blowback
    if (rig.boltOrSlide && this.boltBlowback > 0.01) {
      rig.boltOrSlide.position.z =
        base.boltPos.z + this.boltBlowback * (rig.isTwoHanded ? 0.036 : 0.044);
    }

    // Smooth gun placement inside viewmodelPivot
    pivot.position.set(basePivotX + offX, basePivotY + offY, basePivotZ + offZ);
    pivot.rotation.set(rotX, rotY, rotZ);
  }
}
