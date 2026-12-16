import * as THREE from 'three';
import type { FireZoneState, MaterialType, SmokeVolumeState, Vec3 } from '@duel/core';

interface BulletDecalSlot {
  mesh: THREE.Mesh;
  life: number;
}

interface BrassShellSlot {
  mesh: THREE.Mesh;
  vel: Vec3;
  rotVel: Vec3;
  life: number;
}

interface ZeusArcSlot {
  line: THREE.Line;
  life: number;
}

function makeDecalTexture(kind: 'hole' | 'glass' | 'blood'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 64, 64);

  if (kind === 'blood') {
    const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 26);
    grad.addColorStop(0, 'rgba(120,10,10,0.92)');
    grad.addColorStop(0.55, 'rgba(155,18,18,0.65)');
    grad.addColorStop(1, 'rgba(120,10,10,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  } else if (kind === 'glass') {
    ctx.strokeStyle = 'rgba(225,245,255,0.9)';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(32, 32);
      ctx.lineTo(32 + Math.cos(a) * 28, 32 + Math.sin(a) * 28);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(20,30,40,0.85)';
    ctx.beginPath();
    ctx.arc(32, 32, 5, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 24);
    grad.addColorStop(0, 'rgba(12,12,14,0.98)');
    grad.addColorStop(0.32, 'rgba(38,38,42,0.82)');
    grad.addColorStop(0.68, 'rgba(85,85,90,0.35)');
    grad.addColorStop(1, 'rgba(40,40,45,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSoftSmokePuffTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(232,238,244,0.92)');
  grad.addColorStop(0.45, 'rgba(204,213,224,0.72)');
  grad.addColorStop(0.78, 'rgba(170,180,192,0.34)');
  grad.addColorStop(1, 'rgba(150,162,175,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeFlameTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 68, 4, 32, 48, 36);
  grad.addColorStop(0, 'rgba(255,250,210,1)');
  grad.addColorStop(0.35, 'rgba(255,175,45,0.9)');
  grad.addColorStop(0.75, 'rgba(234,88,12,0.45)');
  grad.addColorStop(1, 'rgba(180,30,5,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 96);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class VfxSystem {
  private decalPool: BulletDecalSlot[] = [];
  private decalCursor = 0;
  private shellPool: BrassShellSlot[] = [];
  private arcPool: ZeusArcSlot[] = [];

  private decalMatHole: THREE.MeshBasicMaterial;
  private decalMatGlass: THREE.MeshBasicMaterial;
  private decalMatBlood: THREE.MeshBasicMaterial;
  private smokePuffTex: THREE.CanvasTexture;
  private flameTex: THREE.CanvasTexture;

  private smokeGroups = new Map<number, THREE.Group>();
  private fireGroups = new Map<number, THREE.Group>();

  // 1P muzzle flash group + warm point light on viewmodelScene
  private fpMuzzleGroup = new THREE.Group();
  private fpMuzzleLight = new THREE.PointLight(0xffb454, 0, 6);
  private fpMuzzleTimer = 0;

  constructor(worldScene: THREE.Scene, viewmodelScene: THREE.Scene) {
    this.decalMatHole = new THREE.MeshBasicMaterial({
      map: makeDecalTexture('hole'),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.decalMatGlass = new THREE.MeshBasicMaterial({
      map: makeDecalTexture('glass'),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.decalMatBlood = new THREE.MeshBasicMaterial({
      map: makeDecalTexture('blood'),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.smokePuffTex = makeSoftSmokePuffTexture();
    this.flameTex = makeFlameTexture();

    // 128 bullet impact decals
    const decGeo = new THREE.PlaneGeometry(0.18, 0.18);
    for (let i = 0; i < 128; i++) {
      const m = new THREE.Mesh(decGeo, this.decalMatHole);
      m.visible = false;
      worldScene.add(m);
      this.decalPool.push({ mesh: m, life: 0 });
    }

    // 32 spinning brass casings
    const shellGeo = new THREE.CylinderGeometry(0.008, 0.009, 0.036, 6);
    const shellMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.25, metalness: 0.92 });
    for (let i = 0; i < 32; i++) {
      const m = new THREE.Mesh(shellGeo, shellMat);
      m.visible = false;
      worldScene.add(m);
      this.shellPool.push({
        mesh: m,
        vel: { x: 0, y: 0, z: 0 },
        rotVel: { x: 0, y: 0, z: 0 },
        life: 0,
      });
    }

    // 4 Zeus lightning arcs
    for (let i = 0; i < 4; i++) {
      const pts = Array.from({ length: 8 }, () => new THREE.Vector3());
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.95 });
      const line = new THREE.Line(geo, mat);
      line.visible = false;
      worldScene.add(line);
      this.arcPool.push({ line, life: 0 });
    }

    // 1P crossed-star muzzle flash in viewmodelScene
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xffd275,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const planeA = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16), flashMat);
    const planeB = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16), flashMat);
    planeB.rotation.z = Math.PI / 4;
    const planeC = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.2), flashMat);
    planeC.rotation.y = Math.PI / 2;
    this.fpMuzzleGroup.add(planeA, planeB, planeC);
    this.fpMuzzleGroup.visible = false;
    viewmodelScene.add(this.fpMuzzleGroup, this.fpMuzzleLight);
  }

  spawnImpactDecal(point: Vec3, normal: Vec3, mat?: MaterialType): void {
    const slot = this.decalPool[this.decalCursor % this.decalPool.length];
    this.decalCursor++;
    slot.mesh.material = mat === 'glass' ? this.decalMatGlass : this.decalMatHole;
    slot.mesh.position.set(
      point.x + normal.x * 0.008,
      point.y + normal.y * 0.008,
      point.z + normal.z * 0.008,
    );
    const q = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(normal.x, normal.y, normal.z).normalize(),
    );
    slot.mesh.quaternion.copy(q);
    slot.mesh.rotateZ((this.decalCursor * 1.17) % (Math.PI * 2));
    const scale = mat === 'glass' ? 1.5 : 0.85 + (this.decalCursor % 4) * 0.12;
    slot.mesh.scale.setScalar(scale);
    slot.mesh.visible = true;
    slot.life = 18;
  }

  spawnBrassShell(pos: Vec3, yaw: number): void {
    const slot = this.shellPool.find((s) => s.life <= 0) ?? this.shellPool[0];
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    slot.mesh.position.set(pos.x + rightX * 0.18, pos.y - 0.06, pos.z + rightZ * 0.18);
    slot.mesh.rotation.set(0, yaw, Math.PI / 2);
    const k = (this.decalCursor % 5) * 0.15;
    slot.vel = {
      x: rightX * (2.2 + k) + Math.sin(yaw) * 0.4,
      y: 1.55 + k,
      z: rightZ * (2.2 + k) + Math.cos(yaw) * 0.4,
    };
    slot.rotVel = { x: 18, y: 14, z: 22 };
    slot.life = 1.6;
    slot.mesh.visible = true;
  }

  trigger1PMuzzleFlash(): void {
    this.fpMuzzleTimer = 0.048;
    this.fpMuzzleGroup.rotation.z = Math.random() * Math.PI * 2;
    this.fpMuzzleGroup.scale.setScalar(0.85 + Math.random() * 0.35);
    this.fpMuzzleGroup.visible = true;
    this.fpMuzzleLight.intensity = 4.5;
  }

  spawnZeusArc(origin: Vec3, end: Vec3): void {
    const slot = this.arcPool.find((a) => a.life <= 0) ?? this.arcPool[0];
    const pos = slot.line.geometry.attributes.position as THREE.BufferAttribute;
    const n = pos.count;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const jitter = i === 0 || i === n - 1 ? 0 : 0.14;
      pos.setXYZ(
        i,
        origin.x + (end.x - origin.x) * t + Math.sin(i * 4.1) * jitter,
        origin.y - 0.06 + (end.y - origin.y + 0.06) * t + Math.cos(i * 3.7) * jitter,
        origin.z + (end.z - origin.z) * t + Math.sin(i * 5.3) * jitter,
      );
    }
    pos.needsUpdate = true;
    slot.line.visible = true;
    slot.life = 0.22;
  }

  update(
    worldScene: THREE.Scene,
    smokes: SmokeVolumeState[],
    fires: FireZoneState[],
    fpMuzzleWorldPos: THREE.Vector3 | null,
    dt: number,
  ): void {
    // 1P muzzle flash tracking
    if (this.fpMuzzleTimer > 0 && fpMuzzleWorldPos) {
      this.fpMuzzleTimer -= dt;
      this.fpMuzzleGroup.position.copy(fpMuzzleWorldPos);
      this.fpMuzzleLight.position.copy(fpMuzzleWorldPos);
      this.fpMuzzleLight.intensity = Math.max(0, (this.fpMuzzleTimer / 0.048) * 4.5);
      if (this.fpMuzzleTimer <= 0) {
        this.fpMuzzleGroup.visible = false;
        this.fpMuzzleLight.intensity = 0;
      }
    } else {
      this.fpMuzzleGroup.visible = false;
      this.fpMuzzleLight.intensity = 0;
    }

    // Bullet Decals lifetime
    for (const d of this.decalPool) {
      if (d.life > 0) {
        d.life -= dt;
        if (d.life <= 0) d.mesh.visible = false;
      }
    }

    // Ejecting Brass Casings physics
    for (const s of this.shellPool) {
      if (s.life > 0) {
        s.life -= dt;
        s.vel.y -= 9.8 * dt;
        s.mesh.position.x += s.vel.x * dt;
        s.mesh.position.y += s.vel.y * dt;
        s.mesh.position.z += s.vel.z * dt;
        if (s.mesh.position.y < 0.02 && s.vel.y < 0) {
          s.mesh.position.y = 0.02;
          s.vel.y *= -0.38;
          s.vel.x *= 0.65;
          s.vel.z *= 0.65;
        }
        s.mesh.rotation.x += s.rotVel.x * dt;
        s.mesh.rotation.y += s.rotVel.y * dt;
        s.mesh.rotation.z += s.rotVel.z * dt;
        if (s.life <= 0) s.mesh.visible = false;
      }
    }

    // Zeus Lightning Arcs
    for (const a of this.arcPool) {
      if (a.life > 0) {
        a.life -= dt;
        (a.line.material as THREE.LineBasicMaterial).opacity = Math.max(0, a.life / 0.22);
        if (a.life <= 0) a.line.visible = false;
      }
    }

    // Volumetric Multi-Puff CS2 Smoke Clouds
    const activeSmIds = new Set<number>();
    for (const sm of smokes) {
      activeSmIds.add(sm.id);
      let grp = this.smokeGroups.get(sm.id);
      if (!grp) {
        grp = new THREE.Group();
        const count = 16;
        for (let i = 0; i < count; i++) {
          const spMat = new THREE.SpriteMaterial({
            map: this.smokePuffTex,
            color: i % 3 === 0 ? 0xcfd7e3 : 0xe3e8ef,
            transparent: true,
            opacity: 0.82,
            depthWrite: false,
          });
          const sprite = new THREE.Sprite(spMat);
          const phi = (i / count) * Math.PI * 2;
          const ring = i < 6 ? 0.35 : i < 12 ? 0.65 : 0.2;
          const heightOff = i >= 12 ? 1.55 : i >= 6 ? 1.05 : 0.65;
          sprite.position.set(
            Math.cos(phi) * sm.radius * ring,
            heightOff + Math.sin(i * 2.1) * 0.28,
            Math.sin(phi) * sm.radius * ring,
          );
          const puffSize = sm.radius * (i < 6 ? 1.4 : 1.18);
          sprite.scale.set(puffSize, puffSize, 1);
          grp.add(sprite);
        }
        worldScene.add(grp);
        this.smokeGroups.set(sm.id, grp);
      }

      grp.position.set(sm.center.x, sm.center.y, sm.center.z);
      grp.rotation.y += dt * 0.14;
      const fade = sm.remainingSec < 2.2 ? sm.remainingSec / 2.2 : 1.0;
      const holeScale = sm.carvedHoles.length > 0 ? 0.78 : 1.0;
      const heClear = sm.heClearedUntilTick > 0 ? 0.24 : 1.0;
      const op = 0.84 * fade * holeScale * heClear;
      for (const ch of grp.children) {
        if (ch instanceof THREE.Sprite) {
          ch.material.opacity = op;
        }
      }
    }
    for (const [id, grp] of this.smokeGroups) {
      if (!activeSmIds.has(id)) {
        worldScene.remove(grp);
        this.smokeGroups.delete(id);
      }
    }

    // Layered Flickering Molotov Fire Zones
    const activeFIds = new Set<number>();
    const now = performance.now() * 0.001;
    for (const f of fires) {
      activeFIds.add(f.id);
      let grp = this.fireGroups.get(f.id);
      if (!grp) {
        grp = new THREE.Group();
        const emberDisc = new THREE.Mesh(
          new THREE.CircleGeometry(f.radius, 20),
          new THREE.MeshBasicMaterial({
            color: 0xea580c,
            transparent: true,
            opacity: 0.42,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        );
        emberDisc.rotation.x = -Math.PI / 2;
        emberDisc.position.y = 0.025;
        grp.add(emberDisc);

        for (let i = 0; i < 12; i++) {
          const sp = new THREE.Sprite(
            new THREE.SpriteMaterial({
              map: this.flameTex,
              transparent: true,
              opacity: 0.86,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
            }),
          );
          const ang = (i / 12) * Math.PI * 2;
          const dist = ((i % 3) * 0.34 + 0.18) * f.radius;
          sp.position.set(Math.cos(ang) * dist, 0.55, Math.sin(ang) * dist);
          sp.scale.set(0.75, 1.15, 1);
          grp.add(sp);
        }

        const light = new THREE.PointLight(0xf97316, 4.5, f.radius * 3.2);
        light.position.y = 0.9;
        grp.add(light);
        worldScene.add(grp);
        this.fireGroups.set(f.id, grp);
      }

      grp.position.set(f.center.x, f.center.y, f.center.z);
      for (let i = 0; i < grp.children.length; i++) {
        const ch = grp.children[i];
        if (ch instanceof THREE.Sprite) {
          const pulse = 0.85 + Math.sin(now * 14 + i * 1.7 + f.id) * 0.25;
          ch.scale.set(0.72 * pulse, 1.15 * (0.9 + Math.cos(now * 19 + i) * 0.22), 1);
        } else if (ch instanceof THREE.PointLight) {
          ch.intensity = 3.8 + Math.sin(now * 22 + f.id) * 1.1;
        }
      }
    }
    for (const [id, grp] of this.fireGroups) {
      if (!activeFIds.has(id)) {
        worldScene.remove(grp);
        this.fireGroups.delete(id);
      }
    }
  }

  clearAll(worldScene: THREE.Scene): void {
    for (const d of this.decalPool) d.mesh.visible = false;
    for (const s of this.shellPool) s.mesh.visible = false;
    for (const a of this.arcPool) a.line.visible = false;
    for (const grp of this.smokeGroups.values()) worldScene.remove(grp);
    this.smokeGroups.clear();
    for (const grp of this.fireGroups.values()) worldScene.remove(grp);
    this.fireGroups.clear();
  }
}
