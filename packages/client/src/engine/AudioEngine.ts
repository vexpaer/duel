import { horizontalBasisFromYaw, type IWorldQuery, type Vec3 } from '@duel/core';
import { useSettingsStore } from '../store/settingsStore';

/**
 * Pure Web Audio API 3D spatial procedural FPS audio synthesizer.
 * Zero external MP3 dependencies, instant gunshot/dink/footstep/grenade feedback,
 * with optional raycast low-pass wall occlusion.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private listenerPos: Vec3 = { x: 0, y: 1.6, z: 0 };
  private listenerYaw = 0;

  ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      try {
        this.ctx = new AC();
        this.noiseBuffer = this.createNoiseBuffer(this.ctx);
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const len = ctx.sampleRate;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  updateListener(pos: Vec3, yaw: number): void {
    this.listenerPos = pos;
    this.listenerYaw = yaw;
    const ctx = this.ctx;
    if (!ctx || !ctx.listener) return;
    const { forward } = horizontalBasisFromYaw(yaw);
    if ('positionX' in ctx.listener) {
      ctx.listener.positionX.value = pos.x;
      ctx.listener.positionY.value = pos.y;
      ctx.listener.positionZ.value = pos.z;
      ctx.listener.forwardX.value = forward.x;
      ctx.listener.forwardY.value = 0;
      ctx.listener.forwardZ.value = forward.z;
      ctx.listener.upX.value = 0;
      ctx.listener.upY.value = 1;
      ctx.listener.upZ.value = 0;
    }
  }

  private connectOutput(
    ctx: AudioContext,
    sourcePos: Vec3 | null,
    world: IWorldQuery | null,
    occlusionEnabled: boolean,
    gainVal: number,
  ): AudioNode {
    const gain = ctx.createGain();
    gain.gain.value = gainVal;

    let tail: AudioNode = gain;

    if (sourcePos && occlusionEnabled && world) {
      const dx = sourcePos.x - this.listenerPos.x;
      const dy = sourcePos.y - this.listenerPos.y;
      const dz = sourcePos.z - this.listenerPos.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > 1.0) {
        const hit = world.raycast(
          this.listenerPos,
          { x: dx / dist, y: dy / dist, z: dz / dist },
          dist,
        );
        if (hit.hit && hit.distance < dist - 0.4) {
          const lp = ctx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.value = 780;
          gain.connect(lp);
          tail = lp;
        }
      }
    }

    if (sourcePos) {
      const panner = ctx.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = 3;
      panner.maxDistance = 60;
      panner.rolloffFactor = 1.1;
      panner.positionX.value = sourcePos.x;
      panner.positionY.value = sourcePos.y;
      panner.positionZ.value = sourcePos.z;
      tail.connect(panner);
      panner.connect(ctx.destination);
    } else {
      tail.connect(ctx.destination);
    }

    return gain;
  }

  playShot(
    weaponId: string,
    silenced: boolean,
    pos: Vec3 | null,
    isLocal: boolean,
    world: IWorldQuery | null,
    occlusion: boolean,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;
    const settings = useSettingsStore.getState();
    const vol = settings.masterVolume * settings.sfxVolume * (isLocal ? 0.55 : 0.65);
    if (vol <= 0.01) return;

    const now = ctx.currentTime;
    const dest = this.connectOutput(ctx, isLocal ? null : pos, world, occlusion, vol);

    // Filtered noise crack
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = silenced ? 'bandpass' : 'lowpass';
    filter.frequency.value =
      weaponId === 'cs2_awp'
        ? 1400
        : silenced
          ? 2400
          : weaponId === 'cs2_deagle'
            ? 2800
            : 3200;

    const env = ctx.createGain();
    const dur = weaponId === 'cs2_awp' ? 0.38 : silenced ? 0.11 : 0.2;
    env.gain.setValueAtTime(silenced ? 0.45 : 1.0, now);
    env.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(filter);
    filter.connect(env);
    env.connect(dest);
    noise.start(now);
    noise.stop(now + dur);

    // Low punch oscillator
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    const startFreq = weaponId === 'cs2_awp' ? 130 : weaponId === 'cs2_deagle' ? 210 : silenced ? 280 : 175;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + Math.min(0.16, dur));
    const oscEnv = ctx.createGain();
    oscEnv.gain.setValueAtTime(silenced ? 0.25 : 0.75, now);
    oscEnv.gain.exponentialRampToValueAtTime(0.001, now + Math.min(0.18, dur));
    osc.connect(oscEnv);
    oscEnv.connect(dest);
    osc.start(now);
    osc.stop(now + Math.min(0.18, dur));
  }

  playHit(headshot: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const s = useSettingsStore.getState();
    const vol = s.masterVolume * s.sfxVolume * 0.4;
    if (vol <= 0.01) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = headshot ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(headshot ? 1650 : 280, now);
    osc.frequency.exponentialRampToValueAtTime(headshot ? 980 : 90, now + (headshot ? 0.12 : 0.07));
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (headshot ? 0.14 : 0.08));
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  playFootstep(pos: Vec3, isLocal: boolean, world: IWorldQuery | null, occlusion: boolean, scale = 1): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;
    const s = useSettingsStore.getState();
    const vol = s.masterVolume * s.footstepVolume * scale * (isLocal ? 0.18 : 0.34);
    if (vol <= 0.01) return;

    const now = ctx.currentTime;
    const dest = this.connectOutput(ctx, isLocal ? null : pos, world, occlusion, vol);
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 340;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.9, now);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    noise.connect(bp);
    bp.connect(env);
    env.connect(dest);
    noise.start(now);
    noise.stop(now + 0.09);
  }

  playExplosion(pos: Vec3, kind: 'he' | 'flash' | 'smoke' | 'molotov', world: IWorldQuery | null): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;
    const s = useSettingsStore.getState();
    const vol = s.masterVolume * s.sfxVolume * 0.7;
    if (vol <= 0.01) return;

    const now = ctx.currentTime;
    const dest = this.connectOutput(ctx, pos, world, false, vol);
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = kind === 'smoke' ? 'bandpass' : 'lowpass';
    lp.frequency.value = kind === 'he' ? 520 : kind === 'flash' ? 4200 : 1200;
    const dur = kind === 'he' ? 0.75 : kind === 'smoke' ? 0.9 : 0.45;
    const env = ctx.createGain();
    env.gain.setValueAtTime(1.0, now);
    env.gain.exponentialRampToValueAtTime(0.001, now + dur);
    noise.connect(lp);
    lp.connect(env);
    env.connect(dest);
    noise.start(now);
    noise.stop(now + dur);
  }

  playReload(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const s = useSettingsStore.getState();
    const vol = s.masterVolume * s.sfxVolume * 0.25;
    if (vol <= 0.01) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.setValueAtTime(840, now + 0.06);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  playBounce(pos: Vec3): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const s = useSettingsStore.getState();
    const vol = s.masterVolume * s.sfxVolume * 0.35;
    if (vol <= 0.01) return;
    const now = ctx.currentTime;
    const dest = this.connectOutput(ctx, pos, null, false, vol);
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(410, now + 0.06);
    const g = ctx.createGain();
    g.gain.setValueAtTime(1, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(g);
    g.connect(dest);
    osc.start(now);
    osc.stop(now + 0.08);
  }
}
