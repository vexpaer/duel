import { horizontalBasisFromYaw, type IWorldQuery, type Vec3 } from '@duel/core';
import { useSettingsStore } from '../store/settingsStore';
import ak47FireDataUrl from '../assets/audio/ak47_fire.ogg?inline';
import awpFireDataUrl from '../assets/audio/awp_fire.ogg?inline';
import ak47Reload1DataUrl from '../assets/audio/ak47_reload_1.ogg?inline';
import ak47Reload2DataUrl from '../assets/audio/ak47_reload_2.ogg?inline';
import awpBolt1DataUrl from '../assets/audio/awp_bolt_1.ogg?inline';
import headshotDataUrl from '../assets/audio/headshot.ogg?inline';
import hurtDataUrl from '../assets/audio/hurt.ogg?inline';
import knifeSwingDataUrl from '../assets/audio/knife_swing.ogg?inline';
import knifeFlesh1DataUrl from '../assets/audio/knife_flesh_1.ogg?inline';
import knifeWallDataUrl from '../assets/audio/knife_wall.ogg?inline';

const INLINED_CS2_SAMPLES: Record<string, string> = {
  'ak47_fire.ogg': ak47FireDataUrl,
  'awp_fire.ogg': awpFireDataUrl,
  'ak47_reload_1.ogg': ak47Reload1DataUrl,
  'ak47_reload_2.ogg': ak47Reload2DataUrl,
  'awp_bolt_1.ogg': awpBolt1DataUrl,
  'headshot.ogg': headshotDataUrl,
  'hurt.ogg': hurtDataUrl,
  'knife_swing.ogg': knifeSwingDataUrl,
  'knife_flesh_1.ogg': knifeFlesh1DataUrl,
  'knife_wall.ogg': knifeWallDataUrl,
};

/**
 * Pure Web Audio API 3D spatial procedural FPS audio synthesizer.
 * Uses interactive low-latency AudioContext with weapon-specific acoustic curves,
 * helmet-dink harmonics, foley cues, and raycast wall occlusion.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private sampleCache = new Map<string, AudioBuffer>();
  private samplesPreloaded = false;
  private listenerPos: Vec3 = { x: 0, y: 1.6, z: 0 };

  ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      try {
        try {
          this.ctx = new AC({ latencyHint: 'interactive' });
        } catch {
          this.ctx = new AC();
        }
        this.noiseBuffer = this.createNoiseBuffer(this.ctx);
        this.preloadCs2Samples(this.ctx);
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private preloadCs2Samples(ctx: AudioContext): void {
    if (this.samplesPreloaded) return;
    this.samplesPreloaded = true;
    for (const [file, dataUrl] of Object.entries(INLINED_CS2_SAMPLES)) {
      if (!dataUrl.startsWith('data:')) continue;
      try {
        const commaIdx = dataUrl.indexOf(',');
        const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
        const binary = atob(b64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        void ctx
          .decodeAudioData(bytes.buffer)
          .then((decoded) => {
            this.sampleCache.set(file, decoded);
          })
          .catch(() => {
            // Safe fallback to procedural Web Audio synthesis
          });
      } catch {
        // Safe fallback to procedural Web Audio synthesis
      }
    }
  }

  private playDecodedSample(
    ctx: AudioContext,
    dest: AudioNode,
    file: string,
    playbackRate = 1.0,
    gainScale = 1.0,
  ): boolean {
    const buf = this.sampleCache.get(file);
    if (!buf) return false;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = playbackRate;
    if (gainScale !== 1.0) {
      const g = ctx.createGain();
      g.gain.value = gainScale;
      src.connect(g);
      g.connect(dest);
    } else {
      src.connect(dest);
    }
    src.start(ctx.currentTime);
    return true;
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
    const vol = settings.masterVolume * settings.sfxVolume * (isLocal ? 0.52 : 0.64);
    if (vol <= 0.01) return;

    const now = ctx.currentTime;
    const dest = this.connectOutput(ctx, isLocal ? null : pos, world, occlusion, vol);

    // Special electric zap for Zeus x27
    if (weaponId === 'cs2_zeus') {
      const zap = ctx.createOscillator();
      zap.type = 'sawtooth';
      zap.frequency.setValueAtTime(1450, now);
      zap.frequency.exponentialRampToValueAtTime(190, now + 0.16);
      const zEnv = ctx.createGain();
      zEnv.gain.setValueAtTime(0.95, now);
      zEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      zap.connect(zEnv);
      zEnv.connect(dest);
      zap.start(now);
      zap.stop(now + 0.19);
      return;
    }

    const isAwp = weaponId === 'cs2_awp';
    const isScout = weaponId === 'cs2_ssg08';
    const isShotgun = weaponId === 'cs2_nova' || weaponId === 'cs2_xm1014';
    const isDeagle = weaponId === 'cs2_deagle';
    const isSmg = weaponId === 'cs2_mac10' || weaponId === 'cs2_mp9' || weaponId === 'cs2_p90';

    const jitter = 0.97 + Math.random() * 0.06;
    if (!silenced) {
      const sampleFile = isAwp || isShotgun ? 'awp_fire.ogg' : 'ak47_fire.ogg';
      const pitch = isAwp
        ? 1.0
        : isShotgun
          ? 0.88
          : isScout
            ? 1.15
            : isDeagle
              ? 0.94
              : isSmg
                ? 1.24
                : 1.0;
      const gain = isShotgun ? 0.95 : isSmg ? 0.72 : 1.0;
      if (this.playDecodedSample(ctx, dest, sampleFile, pitch * jitter, gain)) {
        return;
      }
    }

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = silenced ? 'bandpass' : 'lowpass';
    filter.frequency.value = isAwp
      ? 1350
      : silenced
        ? 2300
        : isShotgun
          ? 2000
          : isDeagle
            ? 2750
            : isSmg
              ? 3600
              : isScout
                ? 2600
                : 3100;

    const env = ctx.createGain();
    const dur = isAwp
      ? 0.44
      : isShotgun
        ? 0.34
        : silenced
          ? 0.095
          : isSmg
            ? 0.12
            : isScout
              ? 0.28
              : 0.21;
    env.gain.setValueAtTime(silenced ? 0.38 : isAwp ? 1.15 : 0.95, now);
    env.gain.exponentialRampToValueAtTime(0.001, now + dur);

    noise.connect(filter);
    filter.connect(env);
    env.connect(dest);
    noise.start(now);
    noise.stop(now + dur);

    // Low chest punch oscillator
    const osc = ctx.createOscillator();
    osc.type = isAwp || isShotgun ? 'sawtooth' : 'triangle';
    const startFreq = isAwp
      ? 118
      : isShotgun
        ? 142
        : isDeagle
          ? 205
          : silenced
            ? 290
            : isSmg
              ? 245
              : 170;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(isAwp ? 32 : 40, now + Math.min(0.22, dur));
    const oscEnv = ctx.createGain();
    oscEnv.gain.setValueAtTime(silenced ? 0.22 : isShotgun || isAwp ? 0.85 : 0.7, now);
    oscEnv.gain.exponentialRampToValueAtTime(0.001, now + Math.min(0.24, dur));
    osc.connect(oscEnv);
    oscEnv.connect(dest);
    osc.start(now);
    osc.stop(now + Math.min(0.24, dur));
  }

  playHit(headshot: boolean): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const s = useSettingsStore.getState();
    const vol = s.masterVolume * s.sfxVolume * 0.48;
    if (vol <= 0.01) return;

    if (headshot) {
      const dest = this.connectOutput(ctx, null, null, false, vol);
      if (this.playDecodedSample(ctx, dest, 'headshot.ogg', 1.0, 1.0)) {
        return;
      }
    }

    const now = ctx.currentTime;
    if (headshot) {
      // Crisp CS2 metallic helmet-dink dual harmonic ping
      for (const freq of [1860, 2780]) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        osc.frequency.exponentialRampToValueAtTime(freq * 0.72, now + 0.14);
        gain.gain.setValueAtTime(vol * 0.65, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.16);
      }
    } else {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(280, now);
      osc.frequency.exponentialRampToValueAtTime(88, now + 0.07);
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.09);
    }
  }

  playFootstep(pos: Vec3, isLocal: boolean, world: IWorldQuery | null, occlusion: boolean, scale = 1): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;
    const s = useSettingsStore.getState();
    const vol = s.masterVolume * s.footstepVolume * scale * (isLocal ? 0.16 : 0.34);
    if (vol <= 0.01) return;

    const now = ctx.currentTime;
    const dest = this.connectOutput(ctx, isLocal ? null : pos, world, occlusion, vol);
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 360;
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
    const dur = kind === 'he' ? 0.78 : kind === 'smoke' ? 0.92 : 0.45;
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
    const vol = s.masterVolume * s.sfxVolume * 0.34;
    if (vol <= 0.01) return;
    const dest = this.connectOutput(ctx, null, null, false, vol);
    if (this.playDecodedSample(ctx, dest, 'ak47_reload_1.ogg', 1.0, 1.0)) {
      return;
    }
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

  playDeploy(_weaponId: string): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const s = useSettingsStore.getState();
    const vol = s.masterVolume * s.sfxVolume * 0.2;
    if (vol <= 0.01) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(480, now);
    osc.frequency.setValueAtTime(920, now + 0.045);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  playShellInsert(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const s = useSettingsStore.getState();
    const vol = s.masterVolume * s.sfxVolume * 0.24;
    if (vol <= 0.01) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(960, now);
    osc.frequency.exponentialRampToValueAtTime(510, now + 0.065);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  playSilencerToggle(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const s = useSettingsStore.getState();
    const vol = s.masterVolume * s.sfxVolume * 0.2;
    if (vol <= 0.01) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.linearRampToValueAtTime(680, now + 0.14);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  playMeleeSwing(
    heavy: boolean,
    pos: Vec3 | null,
    isLocal: boolean,
    world: IWorldQuery | null,
  ): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;
    const s = useSettingsStore.getState();
    const vol = s.masterVolume * s.sfxVolume * (isLocal ? 0.34 : 0.26);
    if (vol <= 0.01) return;
    const dest = this.connectOutput(ctx, isLocal ? null : pos, world, true, vol);
    if (this.playDecodedSample(ctx, dest, 'knife_swing.ogg', heavy ? 0.85 : 1.05, 1.0)) {
      return;
    }
    const now = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(heavy ? 1400 : 1900, now);
    bp.frequency.exponentialRampToValueAtTime(450, now + (heavy ? 0.19 : 0.12));
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.9, now);
    env.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.2 : 0.13));
    noise.connect(bp);
    bp.connect(env);
    env.connect(dest);
    noise.start(now);
    noise.stop(now + (heavy ? 0.21 : 0.14));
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
