import * as THREE from 'three';
import {
  clamp,
  computePlayerHitboxes,
  DEG_TO_RAD,
  getEyeHeight,
  lengthXZ,
  type FireZoneState,
  type GrenadeProjectileState,
  type IWorldQuery,
  type MatchRuleset,
  type SimEvent,
  type SmokeVolumeState,
  type StanceKind,
  type TeamId,
  type Vec3,
} from '@duel/core';
import {
  applyWorldSpaceBoxUVs,
  buildWeaponMesh,
  createCharacterRig,
  createWorldBoxMaterial,
  getVisualPackDef,
  type CharacterRig,
} from './VisualPack';

export interface RenderPlayerInput {
  id: number;
  name: string;
  team: TeamId;
  alive: boolean;
  pos: Vec3;
  vel: Vec3;
  yaw: number;
  pitch: number;
  cameraRollDeg: number;
  stance: StanceKind;
  weaponId: string;
  scopeLevel: number;
  reloadRemaining: number;
}

interface TracerEffect {
  line: THREE.Line;
  life: number;
  maxLife: number;
}

interface DebrisParticle {
  mesh: THREE.Mesh;
  vel: Vec3;
  life: number;
}

export class FpsRenderer {
  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer | null = null;
  private worldScene = new THREE.Scene();
  private worldCamera = new THREE.PerspectiveCamera(74, 16 / 9, 0.08, 400);
  private viewmodelScene = new THREE.Scene();
  private viewmodelCamera = new THREE.PerspectiveCamera(68, 16 / 9, 0.02, 10);

  private worldGroup = new THREE.Group();
  private worldBoxMeshes = new Map<string, { mesh: THREE.Mesh; elementId?: number }>();
  private interactiveGroup = new THREE.Group();
  private playerRigs = new Map<number, CharacterRig>();
  private grenadeMeshes = new Map<number, THREE.Mesh>();
  private smokeMeshes = new Map<number, THREE.Mesh>();
  private fireMeshes = new Map<number, THREE.Group>();
  private hitboxDebugGroup = new THREE.Group();
  private persistentTracerGroup = new THREE.Group();

  private viewmodelPivot = new THREE.Group();
  private viewmodelMesh: THREE.Group | null = null;
  private currentViewmodelWeaponId = '';
  private viewmodelKick = 0;
  private bobPhase = 0;

  private tracerPool: TracerEffect[] = [];
  private debrisPool: DebrisParticle[] = [];
  private ambientLight = new THREE.AmbientLight(0xffffff, 0.72);
  private sunLight = new THREE.DirectionalLight(0xfff7ed, 1.15);
  private vmAmbient = new THREE.AmbientLight(0xffffff, 0.85);
  private vmDir = new THREE.DirectionalLight(0xffffff, 1.2);

  private activePackId = 'whitebox_pro';
  private activeMapHash = '';
  private resolutionScale = 1.0;
  private shadowsEnabled = true;

  // Replay overlay toggles
  xrayEnabled = false;
  tracersOverlayEnabled = false;
  hitboxDebugEnabled = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.initRenderer();
  }

  private initRenderer(): void {
    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: true,
        powerPreference: 'high-performance',
      });
      this.renderer.autoClear = false;
      this.renderer.shadowMap.enabled = this.shadowsEnabled;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.08;
    } catch {
      this.renderer = null;
      return;
    }

    this.worldCamera.rotation.order = 'YXZ';
    this.viewmodelCamera.rotation.order = 'YXZ';

    this.sunLight.position.set(18, 32, 14);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 90;
    const d = 28;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;

    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.35);
    this.worldScene.add(this.ambientLight, this.sunLight, hemi);
    this.worldScene.add(this.worldGroup, this.interactiveGroup, this.hitboxDebugGroup, this.persistentTracerGroup);

    this.vmDir.position.set(1, 2, 1.5);
    this.viewmodelScene.add(this.vmAmbient, this.vmDir, this.viewmodelPivot);

    // Pre-allocate tracer pool (Zero-GC during gunfights)
    for (let i = 0; i < 48; i++) {
      const geo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(),
        new THREE.Vector3(0, 0, -1),
      ]);
      const mat = new THREE.LineBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0,
      });
      const line = new THREE.Line(geo, mat);
      line.visible = false;
      this.worldScene.add(line);
      this.tracerPool.push({ line, life: 0, maxLife: 0.12 });
    }

    // Pre-allocate debris pool
    const debGeo = new THREE.BoxGeometry(0.16, 0.16, 0.06);
    for (let i = 0; i < 64; i++) {
      const mat = new THREE.MeshStandardMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.85 });
      const mesh = new THREE.Mesh(debGeo, mat);
      mesh.visible = false;
      this.worldScene.add(mesh);
      this.debrisPool.push({ mesh, vel: { x: 0, y: 0, z: 0 }, life: 0 });
    }

    this.applyVisualPack('whitebox_pro', 'daylight_comp');
    this.resize();
  }

  resize(): void {
    if (!this.renderer) return;
    const w = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const h = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * this.resolutionScale);
    this.renderer.setSize(w, h, false);
    const aspect = w / h;
    this.worldCamera.aspect = aspect;
    this.worldCamera.updateProjectionMatrix();
    this.viewmodelCamera.aspect = aspect;
    this.viewmodelCamera.updateProjectionMatrix();
  }

  setGraphicsOptions(opts: { resolutionScale?: number; shadows?: boolean }): void {
    if (opts.resolutionScale !== undefined && opts.resolutionScale !== this.resolutionScale) {
      this.resolutionScale = clamp(opts.resolutionScale, 0.5, 1.5);
      this.resize();
    }
    if (opts.shadows !== undefined && this.renderer) {
      this.shadowsEnabled = opts.shadows;
      this.renderer.shadowMap.enabled = opts.shadows;
      this.sunLight.castShadow = opts.shadows;
    }
  }

  applyVisualPack(packId: string, lightingPreset = 'daylight_comp'): void {
    this.activePackId = packId;
    const def = getVisualPackDef(packId);

    let sky = new THREE.Color(def.skyHex);
    let sunMult = 1.0;
    if (lightingPreset === 'dusk') {
      sky = new THREE.Color('#271c28');
      sunMult = 0.85;
    } else if (lightingPreset === 'night_contrast') {
      sky = new THREE.Color('#090d16');
      sunMult = 0.72;
    } else if (lightingPreset === 'overcast') {
      sky = new THREE.Color('#232933');
      sunMult = 0.92;
    }

    this.worldScene.background = sky;
    this.worldScene.fog = new THREE.FogExp2(sky.getHex(), 0.0085);
    this.ambientLight.intensity = def.ambientIntensity;
    this.sunLight.intensity = def.sunIntensity * sunMult;
    this.activeMapHash = ''; // Force map material rebuild cleanly on hot-switch
  }

  syncWorld(world: IWorldQuery): void {
    const boxes = world.getRenderBoxes();
    const mapHash = `${world.getMapId()}_${boxes.length}_${this.activePackId}`;

    if (mapHash !== this.activeMapHash) {
      this.activeMapHash = mapHash;
      this.clearGroup(this.worldGroup);
      this.worldBoxMeshes.clear();
      this.clearGroup(this.interactiveGroup);

      for (const b of boxes) {
        const sx = Math.max(0.02, b.max.x - b.min.x);
        const sy = Math.max(0.02, b.max.y - b.min.y);
        const sz = Math.max(0.02, b.max.z - b.min.z);
        const geo = new THREE.BoxGeometry(sx, sy, sz);
        applyWorldSpaceBoxUVs(geo, sx, sy, sz);
        const mat = createWorldBoxMaterial(b.material, this.activePackId, b.colorHint);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(
          (b.min.x + b.max.x) * 0.5,
          (b.min.y + b.max.y) * 0.5,
          (b.min.z + b.max.z) * 0.5,
        );
        mesh.castShadow = b.material !== 'glass' && b.min.y >= -0.05;
        mesh.receiveShadow = true;
        this.worldGroup.add(mesh);
        this.worldBoxMeshes.set(b.id, { mesh, elementId: b.elementId });
      }

      // Render jump pads
      for (const inter of world.getInteractives()) {
        if (inter.kind === 'jump_pad') {
          const pad = new THREE.Mesh(
            new THREE.CylinderGeometry(1.0, 1.15, 0.14, 16),
            new THREE.MeshStandardMaterial({
              color: 0x06b6d4,
              emissive: 0x0891b2,
              emissiveIntensity: 0.7,
            }),
          );
          pad.position.set(inter.position.x, inter.position.y + 0.05, inter.position.z);
          this.interactiveGroup.add(pad);
        }
      }
    }

    // Update destructible / dematerialized visibility every frame
    for (const b of boxes) {
      const entry = this.worldBoxMeshes.get(b.id);
      if (entry) {
        entry.mesh.visible = !b.destroyed && !b.dematerialized;
      }
    }
  }

  triggerShotEffects(events: SimEvent[], localPlayerId: number | null): void {
    for (const ev of events) {
      if (ev.type === 'shot') {
        this.spawnTracer(ev.origin, ev.endPoint, ev.wallbang ? 0xf97316 : 0xfef08a);
        if (ev.playerId === localPlayerId) {
          this.viewmodelKick = Math.min(0.06, this.viewmodelKick + 0.032);
        }
        if (ev.impactMaterial) {
          this.spawnDebrisBurst(ev.endPoint, ev.impactMaterial === 'glass' ? 0x7dd3fc : 0xfbbf24, 4);
        }
      } else if (ev.type === 'wall_break') {
        this.spawnDebrisBurst(
          ev.pos,
          ev.material === 'glass' ? 0x93c5fd : 0xb45309,
          14,
        );
      } else if (ev.type === 'hit') {
        this.spawnDebrisBurst(ev.point, 0xef4444, 5);
      } else if (ev.type === 'he_detonate') {
        this.spawnDebrisBurst(ev.pos, 0xf97316, 18);
      }
    }
  }

  private spawnTracer(origin: Vec3, end: Vec3, colorHex: number): void {
    const slot = this.tracerPool.find((t) => t.life <= 0) ?? this.tracerPool[0];
    const posAttr = slot.line.geometry.attributes.position as THREE.BufferAttribute;
    // Offset slightly down/forward near muzzle if long distance
    posAttr.setXYZ(0, origin.x, origin.y - 0.05, origin.z);
    posAttr.setXYZ(1, end.x, end.y, end.z);
    posAttr.needsUpdate = true;
    const mat = slot.line.material as THREE.LineBasicMaterial;
    mat.color.setHex(colorHex);
    mat.opacity = 0.85;
    slot.line.visible = true;
    slot.life = 0.09;
    slot.maxLife = 0.09;
  }

  private spawnDebrisBurst(pos: Vec3, colorHex: number, count: number): void {
    let spawned = 0;
    for (let i = 0; i < this.debrisPool.length && spawned < count; i++) {
      const p = this.debrisPool[i];
      if (p.life > 0) continue;
      p.life = 0.45 + (spawned % 4) * 0.12;
      p.mesh.position.set(pos.x, pos.y, pos.z);
      const ang = (spawned / count) * Math.PI * 2;
      p.vel = {
        x: Math.cos(ang) * (2.2 + (spawned % 3)),
        y: 2.5 + (spawned % 4) * 0.8,
        z: Math.sin(ang) * (2.2 + (spawned % 3)),
      };
      (p.mesh.material as THREE.MeshStandardMaterial).color.setHex(colorHex);
      p.mesh.visible = true;
      spawned++;
    }
  }

  renderFrame(opts: {
    dt: number;
    world: IWorldQuery;
    ruleset: MatchRuleset;
    players: RenderPlayerInput[];
    grenades: GrenadeProjectileState[];
    smokes: SmokeVolumeState[];
    fires: FireZoneState[];
    cameraPose: {
      position: Vec3;
      yaw: number;
      pitch: number;
      rollDeg: number;
      hidePlayerId: number | null;
      fovDeg: number;
      showViewmodel: boolean;
      viewmodelWeaponId: string;
      viewmodelSpeed: number;
      viewmodelReloading: boolean;
      aimPunchPitchDeg: number;
      aimPunchYawDeg: number;
    };
    recentReplayEvents?: SimEvent[];
  }): void {
    if (!this.renderer) return;
    const { dt, world, ruleset, players, grenades, smokes, fires, cameraPose } = opts;

    this.syncWorld(world);

    // Update transient pools
    for (const t of this.tracerPool) {
      if (t.life > 0) {
        t.life -= dt;
        if (t.life <= 0) {
          t.line.visible = false;
        } else {
          (t.line.material as THREE.LineBasicMaterial).opacity = (t.life / t.maxLife) * 0.85;
        }
      }
    }
    for (const d of this.debrisPool) {
      if (d.life > 0) {
        d.life -= dt;
        d.vel.y -= 15 * dt;
        d.mesh.position.x += d.vel.x * dt;
        d.mesh.position.y += d.vel.y * dt;
        d.mesh.position.z += d.vel.z * dt;
        d.mesh.rotation.x += 6 * dt;
        d.mesh.rotation.y += 5 * dt;
        if (d.life <= 0) d.mesh.visible = false;
      }
    }

    // Update Players
    const activeIds = new Set<number>();
    this.clearGroup(this.hitboxDebugGroup);

    for (const p of players) {
      activeIds.add(p.id);
      let rig = this.playerRigs.get(p.id);
      if (!rig) {
        rig = createCharacterRig(p.team);
        this.worldScene.add(rig.root);
        this.playerRigs.set(p.id, rig);
      }

      const hideSelf = cameraPose.hidePlayerId === p.id;
      rig.root.visible = p.alive && !hideSelf;
      if (!p.alive) continue;

      const liftY = p.stance === 'air_crouching' ? 0.457 : 0;
      rig.root.position.set(p.pos.x, p.pos.y + liftY, p.pos.z);
      rig.root.rotation.y = p.yaw;
      rig.bodyGroup.scale.y = p.stance === 'standing' ? 1.0 : 0.74;
      rig.headMesh.rotation.x = p.pitch * 0.6;
      rig.xrayGroup.visible = this.xrayEnabled && !hideSelf;

      // Leg stride animation
      const spd = lengthXZ(p.vel);
      if (spd > 0.4) {
        const stride = Math.sin(performance.now() * 0.012 * clamp(spd / 5, 0.5, 1.5)) * 0.45;
        rig.leftLeg.rotation.x = stride;
        rig.rightLeg.rotation.x = -stride;
      } else {
        rig.leftLeg.rotation.x = 0;
        rig.rightLeg.rotation.x = 0;
      }

      if (rig.currentWeaponId !== p.weaponId) {
        this.clearGroup(rig.weaponMount);
        rig.weaponMount.add(buildWeaponMesh(p.weaponId, false));
        rig.currentWeaponId = p.weaponId;
      }

      // Hitbox Debug wireframe overlay (Replay Theater)
      if (this.hitboxDebugEnabled && !hideSelf) {
        const capsules = computePlayerHitboxes(
          p.pos,
          p.yaw,
          p.pitch,
          p.stance,
          1.0,
          ruleset.global.vitality.hitboxScale,
          ruleset.global.vitality.headHitboxScale,
        );
        for (const c of capsules) {
          const color = c.zone === 'head' ? 0xef4444 : c.zone === 'stomach' ? 0xf59e0b : 0x22c55e;
          const len = Math.hypot(c.b.x - c.a.x, c.b.y - c.a.y, c.b.z - c.a.z);
          const geo = new THREE.CapsuleGeometry(c.radius, Math.max(0.01, len), 4, 8);
          const mat = new THREE.MeshBasicMaterial({
            color,
            wireframe: true,
            transparent: true,
            opacity: 0.75,
            depthTest: false,
          });
          const m = new THREE.Mesh(geo, mat);
          m.position.set((c.a.x + c.b.x) * 0.5, (c.a.y + c.b.y) * 0.5, (c.a.z + c.b.z) * 0.5);
          const dir = new THREE.Vector3(c.b.x - c.a.x, c.b.y - c.a.y, c.b.z - c.a.z).normalize();
          if (dir.lengthSq() > 0.001) {
            m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
          }
          this.hitboxDebugGroup.add(m);
        }
      }
    }

    // Cleanup removed players
    for (const [id, rig] of this.playerRigs) {
      if (!activeIds.has(id)) {
        this.worldScene.remove(rig.root);
        this.playerRigs.delete(id);
      }
    }

    // Update Grenades
    const activeGIds = new Set<number>();
    for (const g of grenades) {
      activeGIds.add(g.id);
      let m = this.grenadeMeshes.get(g.id);
      if (!m) {
        const col =
          g.kind === 'flashbang'
            ? 0xe0f2fe
            : g.kind === 'smoke'
              ? 0x9ca3af
              : g.kind === 'hegrenade'
                ? 0x65a30d
                : 0xf59e0b;
        m = new THREE.Mesh(
          new THREE.SphereGeometry(0.11, 10, 8),
          new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.25 }),
        );
        this.worldScene.add(m);
        this.grenadeMeshes.set(g.id, m);
      }
      m.position.set(g.pos.x, g.pos.y, g.pos.z);
    }
    for (const [id, m] of this.grenadeMeshes) {
      if (!activeGIds.has(id)) {
        this.worldScene.remove(m);
        this.grenadeMeshes.delete(id);
      }
    }

    // Update Smoke Volumes
    const activeSmIds = new Set<number>();
    for (const sm of smokes) {
      activeSmIds.add(sm.id);
      let m = this.smokeMeshes.get(sm.id);
      if (!m) {
        m = new THREE.Mesh(
          new THREE.IcosahedronGeometry(sm.radius, 2),
          new THREE.MeshStandardMaterial({
            color: 0xd1d5db,
            roughness: 0.95,
            transparent: true,
            opacity: 0.88,
            depthWrite: false,
          }),
        );
        this.worldScene.add(m);
        this.smokeMeshes.set(sm.id, m);
      }
      m.position.set(sm.center.x, sm.center.y + 1.0, sm.center.z);
      const mat = m.material as THREE.MeshStandardMaterial;
      const fade = sm.remainingSec < 2.0 ? sm.remainingSec / 2.0 : 1.0;
      const holeShrink = sm.carvedHoles.length > 0 ? 0.82 : 1.0;
      const heCleared = sm.heClearedUntilTick > 0 ? 0.25 : 1.0;
      mat.opacity = 0.88 * fade * holeShrink * heCleared;
      m.rotation.y += dt * 0.25;
    }
    for (const [id, m] of this.smokeMeshes) {
      if (!activeSmIds.has(id)) {
        this.worldScene.remove(m);
        this.smokeMeshes.delete(id);
      }
    }

    // Update Fire Zones
    const activeFIds = new Set<number>();
    for (const f of fires) {
      activeFIds.add(f.id);
      let fg = this.fireMeshes.get(f.id);
      if (!fg) {
        fg = new THREE.Group();
        const disc = new THREE.Mesh(
          new THREE.CylinderGeometry(f.radius, f.radius, 0.08, 20),
          new THREE.MeshBasicMaterial({
            color: 0xf97316,
            transparent: true,
            opacity: 0.65,
          }),
        );
        const light = new THREE.PointLight(0xf97316, 4.5, f.radius * 2.5);
        light.position.y = 0.8;
        fg.add(disc, light);
        this.worldScene.add(fg);
        this.fireMeshes.set(f.id, fg);
      }
      fg.position.set(f.center.x, f.center.y + 0.04, f.center.z);
      const pulse = 0.92 + Math.sin(performance.now() * 0.025 + f.id) * 0.08;
      fg.scale.set(pulse, 1, pulse);
    }
    for (const [id, fg] of this.fireMeshes) {
      if (!activeFIds.has(id)) {
        this.worldScene.remove(fg);
        this.fireMeshes.delete(id);
      }
    }

    // Persistent Tracer Overlay in Replay Mode
    this.clearGroup(this.persistentTracerGroup);
    if (this.tracersOverlayEnabled && opts.recentReplayEvents) {
      for (const ev of opts.recentReplayEvents) {
        if (ev.type === 'shot') {
          const g = new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(ev.origin.x, ev.origin.y - 0.04, ev.origin.z),
            new THREE.Vector3(ev.endPoint.x, ev.endPoint.y, ev.endPoint.z),
          ]);
          const mat = new THREE.LineBasicMaterial({
            color: ev.wallbang ? 0xf97316 : 0x38bdf8,
            transparent: true,
            opacity: 0.72,
          });
          this.persistentTracerGroup.add(new THREE.Line(g, mat));
        }
      }
    }

    // Update Main World Camera (Hor+ vertical FOV from desired horizontal FOV)
    const hFovRad = clamp(cameraPose.fovDeg, 15, 130) * DEG_TO_RAD;
    const vFovRad = 2 * Math.atan(Math.tan(hFovRad / 2) / Math.max(0.5, this.worldCamera.aspect));
    this.worldCamera.fov = (vFovRad * 180) / Math.PI;
    this.worldCamera.updateProjectionMatrix();

    this.worldCamera.position.set(
      cameraPose.position.x,
      cameraPose.position.y,
      cameraPose.position.z,
    );
    this.worldCamera.rotation.y = cameraPose.yaw - cameraPose.aimPunchYawDeg * DEG_TO_RAD;
    this.worldCamera.rotation.x = clamp(
      cameraPose.pitch + cameraPose.aimPunchPitchDeg * DEG_TO_RAD,
      -89 * DEG_TO_RAD,
      89 * DEG_TO_RAD,
    );
    this.worldCamera.rotation.z = cameraPose.rollDeg * DEG_TO_RAD;

    // Update Viewmodel Pass
    this.viewmodelPivot.visible = cameraPose.showViewmodel;
    if (cameraPose.showViewmodel) {
      if (this.currentViewmodelWeaponId !== cameraPose.viewmodelWeaponId) {
        if (this.viewmodelMesh) this.viewmodelPivot.remove(this.viewmodelMesh);
        this.viewmodelMesh = buildWeaponMesh(cameraPose.viewmodelWeaponId, true);
        this.viewmodelPivot.add(this.viewmodelMesh);
        this.currentViewmodelWeaponId = cameraPose.viewmodelWeaponId;
      }

      this.viewmodelKick = Math.max(0, this.viewmodelKick - dt * 0.28);
      if (cameraPose.viewmodelSpeed > 0.4) {
        this.bobPhase += dt * clamp(cameraPose.viewmodelSpeed * 2.1, 3, 14);
      }
      const bobX = Math.cos(this.bobPhase * 0.5) * 0.01 * clamp(cameraPose.viewmodelSpeed / 6, 0, 1);
      const bobY = Math.abs(Math.sin(this.bobPhase)) * -0.012 * clamp(cameraPose.viewmodelSpeed / 6, 0, 1);
      const reloadDip = cameraPose.viewmodelReloading ? -0.14 : 0;

      this.viewmodelPivot.position.set(0.2 + bobX, -0.19 + bobY + reloadDip, -0.34 + this.viewmodelKick);
      this.viewmodelPivot.rotation.x =
        (cameraPose.viewmodelReloading ? -0.45 : 0) + this.viewmodelKick * 2.2;
    }

    // Dual-Pass Render!
    this.renderer.clear();
    this.renderer.render(this.worldScene, this.worldCamera);
    if (cameraPose.showViewmodel) {
      this.renderer.clearDepth();
      this.renderer.render(this.viewmodelScene, this.viewmodelCamera);
    }
  }

  private clearGroup(group: THREE.Group): void {
    while (group.children.length > 0) {
      const ch = group.children[group.children.length - 1];
      group.remove(ch);
      if (ch instanceof THREE.Mesh || ch instanceof THREE.Line) {
        ch.geometry.dispose();
        if (Array.isArray(ch.material)) {
          ch.material.forEach((m) => m.dispose());
        } else {
          ch.material.dispose();
        }
      }
    }
  }

  dispose(): void {
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer = null;
    }
  }
}

export { getEyeHeight };
