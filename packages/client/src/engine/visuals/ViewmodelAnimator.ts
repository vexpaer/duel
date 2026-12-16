import * as THREE from 'three';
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
  private landDip = 0;
  private inspectPhase = 0;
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
    this.inspectPhase = 0;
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

    // Trigger landing dip spring on touchdown
    if (!this.prevOnGround && state.onGround) {
      this.landDip = clamp(Math.abs(state.velY) * 0.006, 0.015, 0.068);
    }
    this.prevOnGround = state.onGround;
    this.landDip = Math.max(0, this.landDip - dt * 0.34);

    // Trigger shoot blowback & recoil
    if (state.shotCount !== this.prevShotCount) {
      this.prevShotCount = state.shotCount;
      const isHeavyGun = state.weaponId === 'cs2_awp' || state.weaponId === 'cs2_deagle' || rig.isShotgun;
      this.kickZ = isHeavyGun ? 0.068 : rig.isTwoHanded ? 0.036 : 0.044;
      this.kickPitch = isHeavyGun ? 0.095 : 0.042;
      this.boltBlowback = 1.0;
    }
    this.kickZ = Math.max(0, this.kickZ - dt * 0.34);
    this.kickPitch = Math.max(0, this.kickPitch - dt * 0.45);
    this.boltBlowback = Math.max(0, this.boltBlowback - dt * 10.5);

    // Trigger knife swing
    if (rig.isMelee && state.meleeSwingCount !== this.prevMeleeCount) {
      this.prevMeleeCount = state.meleeSwingCount;
      this.lastWasHeavy = state.lastMeleeHeavy;
      this.meleeSwingTimer = state.lastMeleeHeavy ? 0.46 : 0.32;
    }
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

    // Mouse look inertia sway
    const targetSwayX = clamp(state.aimDeltaX * 0.35, -0.025, 0.025);
    const targetSwayY = clamp(-state.aimDeltaY * 0.35, -0.022, 0.022);
    const lerpRate = Math.min(1, dt * 14);
    this.swayX += (targetSwayX - this.swayX) * lerpRate;
    this.swayY += (targetSwayY - this.swayY) * lerpRate;

    // Speed-driven figure-8 movement bob
    if (state.onGround && state.speed > 0.35) {
      this.bobPhase += dt * clamp(state.speed * 2.15, 3.5, 13.5);
    }
    const moveNorm = state.onGround ? clamp(state.speed / 6.0, 0, 1) : 0;
    const bobX = Math.cos(this.bobPhase * 0.5) * 0.0085 * moveNorm;
    const bobY = Math.abs(Math.sin(this.bobPhase)) * -0.011 * moveNorm;

    const crouchShiftY = state.stance === 'crouching' ? -0.014 : 0;
    const targetRoll = clamp(state.aimDeltaX * 0.65, -0.08, 0.08);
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

    // 2. Reload Animation (4-stage Tactical Mag vs Single-Shell Shotgun)
    if (state.reloading && state.reloadTotal > 0.05) {
      if (rig.isShotgun) {
        const cycle = (performance.now() * 0.0019) % 1;
        const pulse = Math.sin(cycle * Math.PI);
        offY -= 0.03;
        offX -= 0.02;
        rotX += 0.22;
        rotZ += 0.58;
        rotY += 0.14;
        if (rig.leftArmGroup) {
          rig.leftArmGroup.position.y += -0.05 + pulse * 0.055;
          rig.leftArmGroup.position.z += 0.12 - pulse * 0.06;
        }
        if (rig.pumpForend && state.reloadRemaining < 0.35) {
          rig.pumpForend.position.z = base.pumpPos.z + Math.sin((1 - state.reloadRemaining / 0.35) * Math.PI) * 0.055;
        }
      } else {
        const p = clamp(1 - state.reloadRemaining / state.reloadTotal, 0, 1);
        rotZ += Math.sin(p * Math.PI) * 0.38;
        rotY += Math.sin(p * Math.PI) * 0.26;
        offY -= Math.sin(p * Math.PI) * 0.045;

        if (rig.magazine) {
          if (p < 0.25) {
            const drop = p / 0.25;
            rig.magazine.position.y = base.magPos.y - drop * 0.14;
            if (rig.leftArmGroup) {
              rig.leftArmGroup.position.y -= drop * 0.09;
              rig.leftArmGroup.position.z += drop * 0.08;
            }
          } else if (p < 0.58) {
            const insertP = (p - 0.25) / 0.33;
            if (insertP < 0.3) {
              rig.magazine.visible = false;
            } else {
              const up = (insertP - 0.3) / 0.7;
              rig.magazine.position.y = base.magPos.y - (1 - up) * 0.16;
            }
            if (rig.leftArmGroup) {
              rig.leftArmGroup.position.y -= 0.09;
              rig.leftArmGroup.position.z += 0.08;
            }
          } else if (p < 0.76) {
            // Slap bump
            const slap = Math.sin(((p - 0.58) / 0.18) * Math.PI);
            offY += slap * 0.018;
          } else {
            // Rack charging handle
            const rack = Math.sin(((p - 0.76) / 0.24) * Math.PI);
            if (rig.boltOrSlide) {
              rig.boltOrSlide.position.z = base.boltPos.z + rack * 0.048;
            }
            if (rig.leftArmGroup) {
              rig.leftArmGroup.position.y += rack * 0.04;
              rig.leftArmGroup.position.z += rack * 0.11;
            }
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

    // 4. Weapon Inspect (F Key CS2 Two-Angle Showcase)
    if (state.inspectRemaining > 0 && !state.reloading && state.deployRemaining <= 0) {
      this.inspectPhase = clamp(state.inspectRemaining / 3.2, 0, 1);
      const t = 1 - this.inspectPhase;
      const env = Math.sin(t * Math.PI);
      const flip = Math.sin(t * Math.PI * 2) * 0.45;
      offX -= env * 0.065;
      offY += env * 0.032;
      offZ -= env * 0.03;
      rotY += env * 0.58 + flip * 0.35;
      rotZ += env * 0.44 - Math.max(0, flip) * 0.55;
      rotX += Math.sin(t * Math.PI * 2) * 0.14;
    } else {
      this.inspectPhase = 0;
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
        offY -= tp * 0.12;
        rotX -= whip * 0.85;
      }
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
