import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  clamp,
  computePlayerHitboxes,
  DEG_TO_RAD,
  getEyeHeight,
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
  applyBoxWorldUVs,
  buildProceduralSkyAndEnv,
  createContactAoMaterial,
  getContainerMaterialSet,
  getCrateFaceMaterial,
  getDeckMaterial,
  getWorldPbrMaterial,
  setTextureAnisotropy,
  type SkyEnvResult,
} from './visuals/PbrTextures';
import { AssetLibrary } from './visuals/AssetLibrary';
import { buildWeaponRig, type WeaponRig } from './visuals/WeaponModels';
import { setWeaponTextureAnisotropy } from './visuals/WeaponTextures';
import { weaponRegistry } from '@duel/weapons';
import { ViewmodelLight } from './visuals/ViewmodelLight';
import { ViewmodelAnimator } from './visuals/ViewmodelAnimator';
import {
  createCharacterRigV2,
  RagdollPool,
  releaseCharacter,
  updateCharacterRigV2,
  type CharacterRigV2,
} from './visuals/CharacterModels';
import { VfxSystem } from './visuals/VfxSystem';
import { CargoLight } from './visuals/CargoLight';
import { cargoLayout } from './visuals/CargoLayout';
import { buildMapDecor, type MapDecorHandle } from './visuals/MapDecorBuilder';

export interface ViewmodelAnimInput {
  weaponId: string;
  team: TeamId;
  speed: number;
  onGround: boolean;
  velY: number;
  stance: StanceKind;
  aimDeltaX: number;
  aimDeltaY: number;
  reloading: boolean;
  reloadRemaining: number;
  reloadTotal: number;
  deployRemaining: number;
  deployTotal: number;
  inspectRemaining: number;
  silencerDetached: boolean;
  meleeSwingCount: number;
  lastMeleeHeavy: boolean;
  grenadePinPulled: boolean;
  grenadeThrowAnim: number;
  shotCount: number;
}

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
  reloadTotal?: number;
  onGround?: boolean;
  inspectRemaining?: number;
  silencerDetached?: boolean;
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
  private worldCamera = new THREE.PerspectiveCamera(74, 16 / 9, 0.08, 420);
  private viewmodelScene = new THREE.Scene();
  private viewmodelCamera = new THREE.PerspectiveCamera(58, 16 / 9, 0.015, 10);

  private worldGroup = new THREE.Group();
  private decorGroup = new THREE.Group();
  private decorHandle: MapDecorHandle | null = null;
  private worldBoxMeshes = new Map<string, { obj: THREE.Object3D; elementId?: number; contact?: THREE.Mesh }>();
  private mapResources = new Set<THREE.BufferGeometry | THREE.Material>();
  private interactiveGroup = new THREE.Group();
  private cargoLight?: CargoLight;
  private playerRigs = new Map<number, CharacterRigV2>();
  private grenadeMeshes = new Map<number, THREE.Mesh>();
  private hitboxDebugGroup = new THREE.Group();
  private persistentTracerGroup = new THREE.Group();

  private viewmodelPivot = new THREE.Group();
  private viewmodelRig: WeaponRig | null = null;
  private currentViewmodelKey = '';
  private vmAnimator = new ViewmodelAnimator();
  private vfx: VfxSystem | null = null;
  private ragdollPool = new RagdollPool();

  private lastPlayerInfo = new Map<
    number,
    { pos: Vec3; yaw: number; team: TeamId; weaponId: string; alive: boolean }
  >();
  private lastHitImpulseByVictim = new Map<number, Vec3>();

  private tracerPool: TracerEffect[] = [];
  private debrisPool: DebrisParticle[] = [];
  private ambientLight = new THREE.AmbientLight(0xffffff, 0.52);
  private hemiLight = new THREE.HemisphereLight(0xa8d5ff, 0x728090, 0.78);
  private sunLight = new THREE.DirectionalLight(0xfff5e0, 2.55);
  private fillLight = new THREE.DirectionalLight(0xcfe4ff, 0.82);

  private vmLight = new ViewmodelLight();
  private vmAmbient = new THREE.AmbientLight(0xffffff, 0.36);
  private vmKeyLight = new THREE.DirectionalLight(0xfff3de, 1.35);
  private vmRimLight = new THREE.DirectionalLight(0xbcd8f5, 0.32);

  private skyEnv: SkyEnvResult | null = null;
  private activePackId = 'tactical_pbr';
  private activeLightingPreset = 'daylight_comp';
  private activeMapHash = '';
  private activeWorld: IWorldQuery | null = null;
  private resolutionScale = 1.0;
  private shadowsEnabled = true;
  private isSoftwareRenderer = false;

  private composer: EffectComposer | null = null;
  private vmRenderPass: RenderPass | null = null;
  private slowComposerFrames = 0;
  private unsubAssets: (() => void) | null = null;
  private _vmInvQ = new THREE.Quaternion();
  private _vmSunVec = new THREE.Vector3();

  // Replay overlay toggles
  xrayEnabled = false;
  tracersOverlayEnabled = false;
  hitboxDebugEnabled = false;
  private shadowFrameCounter = 0;
  private lastPropTemplateCount = -1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.initRenderer();
  }

  private initRenderer(): void {
    try {
      const isHeadless = typeof navigator !== 'undefined' && navigator.webdriver === true;
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: !isHeadless,
        powerPreference: 'high-performance',
      });
      const gl = this.renderer.getContext();
      const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
      const vendorStr = String(
        (debugExt ? gl.getParameter(debugExt.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR)) || '',
      );
      const rendererStr = String(
        (debugExt ? gl.getParameter(debugExt.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || '',
      );
      this.isSoftwareRenderer =
        isHeadless ||
        /SwiftShader|llvmpipe|softpipe|Software|Subzero|Microsoft Basic/i.test(
          `${rendererStr} ${vendorStr}`,
        );
      this.canvas.dataset.glRenderer = rendererStr;
      this.canvas.dataset.swMode = String(this.isSoftwareRenderer);
      if (this.isSoftwareRenderer) {
        setTextureAnisotropy(1);
        setWeaponTextureAnisotropy(1);
      }
      this.renderer.autoClear = false;
      this.renderer.shadowMap.enabled = this.shadowsEnabled;
      this.renderer.shadowMap.type = THREE.PCFShadowMap;
      if (this.isSoftwareRenderer) {
        this.renderer.shadowMap.autoUpdate = false;
        this.renderer.shadowMap.needsUpdate = true;
      }
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.12;
    } catch {
      this.renderer = null;
      return;
    }

    this.worldCamera.rotation.order = 'YXZ';
    this.viewmodelCamera.rotation.order = 'YXZ';

    // Sunlight covering full 52m Cargo Ship deck
    this.sunLight.position.set(22, 34, 24);
    this.sunLight.castShadow = true;
    const shadowRes = this.isSoftwareRenderer ? 1024 : 2048;
    this.sunLight.shadow.mapSize.set(shadowRes, shadowRes);
    this.sunLight.shadow.bias = -0.00018;
    this.sunLight.shadow.normalBias = 0.016;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 115;

    this.fillLight.position.set(-24, 18, -22);

    this.worldScene.add(
      this.ambientLight,
      this.hemiLight,
      this.sunLight,
      this.fillLight,
      this.worldGroup,
      this.decorGroup,
      this.interactiveGroup,
      this.hitboxDebugGroup,
      this.persistentTracerGroup,
    );

    this.vmKeyLight.position.set(1.8, 2.6, 1.4);
    this.vmKeyLight.castShadow = !this.isSoftwareRenderer && this.shadowsEnabled;
    this.vmKeyLight.target.position.set(0, -0.10, -0.45);
    this.viewmodelScene.add(this.vmKeyLight.target);
    const handShadow = this.vmKeyLight.shadow;
    handShadow.mapSize.set(512, 512);
    handShadow.camera.left = handShadow.camera.bottom = -0.76;
    handShadow.camera.right = handShadow.camera.top = 0.76;
    handShadow.camera.near = 3.5;
    handShadow.camera.far = 6.5;
    handShadow.camera.updateProjectionMatrix();
    handShadow.normalBias = 0.0016;
    handShadow.bias = -0.00028;
    this.vmRimLight.position.set(-2.2, 1.2, -1.8);
    this.viewmodelScene.add(this.vmAmbient, this.vmKeyLight, this.vmRimLight, this.viewmodelPivot);

    this.vfx = new VfxSystem(this.worldScene, this.viewmodelScene);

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
      this.tracerPool.push({ line, life: 0, maxLife: 0.09 });
    }

    // Pre-allocate debris pool
    const debGeo = new THREE.BoxGeometry(0.14, 0.14, 0.06);
    for (let i = 0; i < 64; i++) {
      const mat = new THREE.MeshStandardMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.88 });
      const mesh = new THREE.Mesh(debGeo, mat);
      mesh.visible = false;
      this.worldScene.add(mesh);
      this.debrisPool.push({ mesh, vel: { x: 0, y: 0, z: 0 }, life: 0 });
    }

    this.applyVisualPack('tactical_pbr', 'daylight_comp');

    if (!this.isSoftwareRenderer) {
      this.setupComposer();
    }

    AssetLibrary.preloadCoreAssets();
    this.unsubAssets = AssetLibrary.onAssetsReady(() => {
      const propCount = AssetLibrary.getLoadedPropCount();
      if (propCount !== this.lastPropTemplateCount) {
        this.lastPropTemplateCount = propCount;
        this.activeMapHash = '';
        if (this.renderer && this.isSoftwareRenderer) {
          this.renderer.shadowMap.needsUpdate = true;
        }
      }
      for (const [id, r] of this.playerRigs) {
        if (!r.isGlb) {
          releaseCharacter(r);
          this.playerRigs.delete(id);
        }
      }
    });
    this.resize();
  }

  private setupComposer(): void {
    if (!this.renderer) return;
    const w = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const h = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    try {
      const target = new THREE.WebGLRenderTarget(w, h, {
        type: THREE.HalfFloatType,
        samples: 4,
      });
      const composer = new EffectComposer(this.renderer, target);
      composer.setPixelRatio(1);
      const worldPass = new RenderPass(this.worldScene, this.worldCamera);
      const gtaoPass = new GTAOPass(this.worldScene, this.worldCamera, w, h);
      gtaoPass.blendIntensity = 0.52;
      gtaoPass.updateGtaoMaterial({ radius: 0.35 });
      const vmPass = new RenderPass(this.viewmodelScene, this.viewmodelCamera);
      vmPass.clear = false;
      vmPass.clearDepth = true;
      const bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.09, 0.24, 1.35);
      const outputPass = new OutputPass();

      composer.addPass(worldPass);
      composer.addPass(gtaoPass);
      composer.addPass(vmPass);
      composer.addPass(bloomPass);
      composer.addPass(outputPass);

      this.composer = composer;
      this.vmRenderPass = vmPass;
    } catch {
      this.composer = null;
    }
  }

  resize(): void {
    if (!this.renderer) return;
    const w = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const h = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    const pr = this.isSoftwareRenderer
      ? 0.85
      : Math.min(window.devicePixelRatio || 1, 2) * this.resolutionScale;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    const aspect = w / h;
    this.worldCamera.aspect = aspect;
    this.worldCamera.updateProjectionMatrix();
    this.viewmodelCamera.aspect = aspect;
    this.viewmodelCamera.updateProjectionMatrix();
    if (this.composer) {
      // Keep intermediate targets at the drawing buffer dimensions.
      this.composer.setSize(this.canvas.width, this.canvas.height);
    }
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
      this.vmKeyLight.castShadow = !this.isSoftwareRenderer && opts.shadows;
      if (opts.shadows) this.renderer.shadowMap.needsUpdate = true;
    }
  }

  applyVisualPack(packId: string, lightingPreset = 'daylight_comp'): void {
    if (this.skyEnv && this.activePackId === packId && this.activeLightingPreset === lightingPreset) {
      return;
    }
    this.activePackId = packId;
    this.activeLightingPreset = lightingPreset;
    this.activeMapHash = ''; // Force map geometry & decor rebuild cleanly

    if (!this.renderer) return;

    if (this.skyEnv) {
      this.worldScene.remove(this.skyEnv.skyMesh);
      this.skyEnv.dispose();
      this.skyEnv = null;
    }

    const skyEnv = buildProceduralSkyAndEnv(this.renderer, lightingPreset, packId, (env) => {
      this.worldScene.environment = this.isSoftwareRenderer ? null : env;
      this.viewmodelScene.environment = env;
      this.currentViewmodelKey = '';
    });
    this.skyEnv = skyEnv;
    this.worldScene.add(skyEnv.skyMesh);
    this.worldScene.background = new THREE.Color(skyEnv.skyColorHex);
    this.worldScene.fog = new THREE.FogExp2(skyEnv.fogColorHex, skyEnv.fogDensity);
    this.worldScene.environment = this.isSoftwareRenderer ? null : skyEnv.envMap;
    this.worldScene.environmentIntensity = packId === 'tactical_pbr' ? 0.58 : 1;
    this.viewmodelScene.environment = skyEnv.envMap;
    this.currentViewmodelKey = '';
    this.vmKeyLight.color.set(skyEnv.sunColorHex);

    const hemiBoost = this.isSoftwareRenderer ? 1.45 : 1.0;
    const ambBoost = this.isSoftwareRenderer ? 1.35 : 1.0;
    this.ambientLight.intensity = skyEnv.ambientIntensity * ambBoost;
    this.hemiLight.color.set(skyEnv.hemiSkyHex);
    this.hemiLight.groundColor.set(skyEnv.hemiGroundHex);
    this.hemiLight.intensity = skyEnv.hemiIntensity * hemiBoost;

    this.sunLight.color.set(skyEnv.sunColorHex);
    this.sunLight.intensity = skyEnv.sunIntensity;
    this.sunLight.position.copy(skyEnv.sunDirection).multiplyScalar(48);
  }

  syncWorld(world: IWorldQuery): void {
    const boxes = world.getRenderBoxes();
    const mapHash = `${world.getMapId()}_${boxes.length}_${this.activePackId}_${this.activeLightingPreset}`;

    if (world !== this.activeWorld || mapHash !== this.activeMapHash) {
      this.activeWorld = world;
      const layout = cargoLayout(boxes);
      const shadowCamera = this.sunLight.shadow.camera;
      const extent = world.getMapId() === 'cargo_ship' ? 31 * layout.scale : 34;
      shadowCamera.left = shadowCamera.bottom = -extent;
      shadowCamera.right = shadowCamera.top = extent;
      shadowCamera.updateProjectionMatrix();
      this.activeMapHash = mapHash;
      if (this.renderer && this.isSoftwareRenderer) {
        this.renderer.shadowMap.needsUpdate = true;
      }
      this.releaseMapResources();
      this.clearGroup(this.worldGroup);
      this.worldBoxMeshes.clear();
      this.clearGroup(this.interactiveGroup);

      if (this.decorHandle) {
        this.decorGroup.remove(this.decorHandle.group);
        this.decorHandle.dispose();
        this.decorHandle = null;
      }

      const useRealModels =
        this.activePackId !== 'whitebox_pro' && world.getMapId() === 'cargo_ship';
      this.cargoLight = useRealModels ? new CargoLight(boxes) : undefined;
      const containerTpl = useRealModels
        ? AssetLibrary.getPropTemplateSync('cargo_container_closed')
        : null;
      const tunnelTpl = useRealModels
        ? AssetLibrary.getPropTemplateSync('cargo_container_tunnel')
        : null;
      const envTpl = useRealModels ? AssetLibrary.getPropTemplateSync('cargo_ship_env') : null;
      const aoMat = useRealModels ? createContactAoMaterial() : null;
      let addedTunnel = false;

      const addContactAo = (id: string, cx: number, minY: number, cz: number, w: number, d: number) => {
        const entry = this.worldBoxMeshes.get(id);
        if (!entry || !aoMat || minY > 0.05) return;
        if (this.activePackId === 'tactical_pbr' && entry.elementId == null) return;
        const ao = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.85, d + 0.85), aoMat);
        ao.rotation.x = -Math.PI / 2;
        ao.position.set(cx, 0.011, cz);
        this.mapResources.add(ao.geometry);
        entry.contact = ao;
        this.worldGroup.add(ao);
      };

      const lifted = new Map<THREE.Material, THREE.MeshStandardMaterial>();
      const bindContainerMats = (root: THREE.Object3D, colorHint?: string, tunnel = false) => {
        const set = getContainerMaterialSet(colorHint, this.activePackId);
        root.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          o.castShadow = true;
          o.receiveShadow = true;
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          const mapped = mats.map((m) => {
            const n = m?.name ?? '';
            if (n.startsWith('container_side')) return set.side;
            if (n.startsWith('container_roof')) return set.roof;
            if (n.startsWith('container_frame')) return set.frame;
            if (n.startsWith('container_doors')) return tunnel ? set.roof : set.doors;
            if (n.startsWith('container_hardware')) return set.hardware;
            return m;
          });
          o.material = Array.isArray(o.material) ? mapped : mapped[0];
        });
      };

      for (const b of boxes) {
        const sx = Math.max(0.02, b.max.x - b.min.x);
        const sy = Math.max(0.02, b.max.y - b.min.y);
        const sz = Math.max(0.02, b.max.z - b.min.z);
        const cx = (b.min.x + b.max.x) * 0.5;
        const cy = (b.min.y + b.max.y) * 0.5;
        const cz = (b.min.z + b.max.z) * 0.5;

        if (useRealModels && envTpl && b.id.startsWith('ladder_rail_')) {
          continue;
        }

        if (useRealModels && tunnelTpl && b.id.startsWith('west_tunnel_')) {
          if (!addedTunnel) {
            addedTunnel = true;
            const tun = tunnelTpl.scene.clone(true);
            bindContainerMats(tun, b.colorHint, true);
            tun.position.set(layout.tunnelX, 0, 0);
            tun.scale.setScalar(layout.scale);
            this.worldGroup.add(tun);
          }
          continue;
        }

        const isClosedContainer =
          useRealModels &&
          containerTpl !== null &&
          b.material === 'steel' &&
          sy >= 2.2 * layout.scale &&
          Math.max(sx, sz) >= 4 * layout.scale &&
          !b.id.startsWith('bulkhead_') &&
          !b.id.startsWith('bulwark_') &&
          !b.id.startsWith('west_tunnel_');

        if (isClosedContainer && containerTpl) {
          const cont = containerTpl.scene.clone(true);
          bindContainerMats(cont, b.colorHint);
          if (sx > sz) {
            cont.rotation.y = Math.PI / 2;
            cont.scale.set(sz, sy, sx);
          } else {
            cont.scale.set(sx, sy, sz);
          }
          cont.position.set(cx, b.min.y, cz);
          this.worldGroup.add(cont);
          this.worldBoxMeshes.set(b.id, { obj: cont, elementId: b.elementId });
          addContactAo(b.id, cx, b.min.y, cz, sx, sz);
          continue;
        }

        if (useRealModels && b.material === 'wood') {
          const aspect = Math.max(sx, sz) / Math.min(sx, sz);
          const crateKey = aspect < 1.35 ? 'wooden_crate_01' : 'wooden_military_crate';
          const crateTpl = AssetLibrary.getPropTemplateSync(crateKey);
          if (crateTpl) {
            const crate = crateTpl.scene.clone(true);
            crate.traverse((o) => {
              if (!(o instanceof THREE.Mesh)) return;
              const src = o.material;
              if (!(src instanceof THREE.MeshStandardMaterial)) return;
              let mat = lifted.get(src);
              if (!mat) {
                mat = src.clone();
                mat.metalness = Math.min(mat.metalness, 0.08);
                mat.color.setRGB(1.42, 1.46, 1.4);
                mat.needsUpdate = true;
                lifted.set(src, mat);
                this.mapResources.add(mat);
              }
              o.material = mat;
            });
            const scX = sx / crateTpl.size.x;
            const scY = sy / crateTpl.size.y;
            const scZ = sz / crateTpl.size.z;
            crate.scale.set(scX, scY, scZ);
            crate.position.set(
              cx - crateTpl.centerOffset.x * scX,
              b.min.y - crateTpl.minY * scY,
              cz - crateTpl.centerOffset.z * scZ,
            );
            this.worldGroup.add(crate);
            this.worldBoxMeshes.set(b.id, { obj: crate, elementId: b.elementId });
            addContactAo(b.id, cx, b.min.y, cz, sx, sz);
            continue;
          }
          const geo = new THREE.BoxGeometry(sx, sy, sz);
          this.mapResources.add(geo);
          const mat = getCrateFaceMaterial(this.activePackId);
          const mesh = new THREE.Mesh(geo, mat);
          mesh.position.set(cx, cy, cz);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          this.worldGroup.add(mesh);
          this.worldBoxMeshes.set(b.id, { obj: mesh, elementId: b.elementId });
          addContactAo(b.id, cx, b.min.y, cz, sx, sz);
          continue;
        }

        const geo = new THREE.BoxGeometry(sx, sy, sz);
        this.mapResources.add(geo);
        const paintedDeck = this.activePackId === 'tactical_pbr' && b.id === 'deck_main';
        if (paintedDeck) applyBoxWorldUVs(geo, 28, sy, 52);
        else applyBoxWorldUVs(geo, sx, sy, sz);
        const mat = paintedDeck
          ? getDeckMaterial(this.activePackId, layout.mirrored)
          : getWorldPbrMaterial(b.material, this.activePackId, b.colorHint);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(cx, cy, cz);
        mesh.castShadow = b.material !== 'glass' && b.min.y >= -0.05;
        mesh.receiveShadow = true;
        this.worldGroup.add(mesh);
        this.worldBoxMeshes.set(b.id, { obj: mesh, elementId: b.elementId });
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
          this.mapResources.add(pad.geometry);
          this.mapResources.add(pad.material);
          pad.position.set(inter.position.x, inter.position.y + 0.05, inter.position.z);
          this.interactiveGroup.add(pad);
        }
      }

      // Build map-specific environmental scenery (Cargo Ship hull, bridge, cranes, animated ocean)
      const sunDir = this.skyEnv?.sunDirection ?? new THREE.Vector3(0.46, 0.62, 0.48).normalize();
      const fogHex = this.skyEnv?.fogColorHex ?? '#c3d9ea';
      const sunHex = this.skyEnv?.sunColorHex ?? '#fff5e0';
      this.decorHandle = buildMapDecor(
        world,
        this.activePackId,
        this.activeLightingPreset,
        sunDir,
        fogHex,
        sunHex,
        layout.mirrored,
      );
      this.decorHandle.group.scale.set(layout.xScale, layout.scale, layout.scale);
      this.decorGroup.add(this.decorHandle.group);
    }

    // Update destructible / dematerialized visibility every frame
    for (const b of boxes) {
      const entry = this.worldBoxMeshes.get(b.id);
      if (entry) {
        const visible = !b.destroyed && !b.dematerialized;
        if (entry.obj.visible !== visible && this.renderer) this.renderer.shadowMap.needsUpdate = true;
        entry.obj.visible = visible;
        if (entry.contact) entry.contact.visible = visible;
      }
    }
  }

  triggerShotEffects(events: SimEvent[], localPlayerId: number | null): void {
    for (const ev of events) {
      if (ev.type === 'shot') {
        const isZeus = ev.weaponId === 'cs2_zeus';
        if (isZeus) {
          this.vfx?.spawnZeusArc(ev.origin, ev.endPoint);
        } else {
          this.spawnTracer(ev.origin, ev.endPoint, ev.wallbang ? 0xf97316 : 0xfef08a);
        }

        if (ev.playerId === localPlayerId) {
          if (!ev.silenced && !isZeus) {
            this.vfx?.trigger1PMuzzleFlash();
          }
          if (ev.weaponId !== 'cs2_knife' && !isZeus) {
            const pInfo = this.lastPlayerInfo.get(ev.playerId);
            this.vfx?.spawnBrassShell(ev.origin, pInfo?.yaw ?? 0);
          }
        } else {
          const shooterRig = this.playerRigs.get(ev.playerId);
          if (shooterRig && !ev.silenced && !isZeus) {
            shooterRig.muzzleFlashTimer = 0.045;
          }
        }

        if (ev.impactMaterial) {
          const dx = ev.origin.x - ev.endPoint.x;
          const dy = ev.origin.y - ev.endPoint.y;
          const dz = ev.origin.z - ev.endPoint.z;
          const len = Math.max(0.001, Math.hypot(dx, dy, dz));
          const fallbackN = { x: dx / len, y: dy / len, z: dz / len };
          const n = ev.impactNormal ?? fallbackN;
          this.vfx?.spawnImpactDecal(ev.endPoint, n, ev.impactMaterial);
          this.spawnDebrisBurst(ev.endPoint, ev.impactMaterial === 'glass' ? 0x7dd3fc : 0xfbbf24, 4);
        }
      } else if (ev.type === 'wall_break') {
        this.spawnDebrisBurst(
          ev.pos,
          ev.material === 'glass' ? 0x93c5fd : 0xb45309,
          16,
        );
      } else if (ev.type === 'hit') {
        this.spawnDebrisBurst(ev.point, 0xef4444, 5);
        const shooterInfo = this.lastPlayerInfo.get(ev.attackerId);
        if (shooterInfo) {
          const dx = ev.point.x - shooterInfo.pos.x;
          const dz = ev.point.z - shooterInfo.pos.z;
          const l = Math.max(0.001, Math.hypot(dx, dz));
          this.lastHitImpulseByVictim.set(ev.victimId, { x: dx / l, y: 0, z: dz / l });
        }
      } else if (ev.type === 'he_detonate') {
        this.spawnDebrisBurst(ev.pos, 0xf97316, 20);
      } else if (ev.type === 'round_start') {
        this.vfx?.clearAll(this.worldScene);
        this.ragdollPool.clear(this.worldScene);
      } else if (ev.type === 'kill') {
        const info = this.lastPlayerInfo.get(ev.victimId);
        if (info && ev.victimId !== localPlayerId) {
          this.ragdollPool.spawnDeathCollapse(
            this.worldScene,
            info.team,
            info.pos,
            info.yaw,
            info.weaponId,
            this.lastHitImpulseByVictim.get(ev.victimId),
          );
        }
      }
    }
  }

  private spawnTracer(origin: Vec3, end: Vec3, colorHex: number): void {
    const slot = this.tracerPool.find((t) => t.life <= 0) ?? this.tracerPool[0];
    const posAttr = slot.line.geometry.attributes.position as THREE.BufferAttribute;
    posAttr.setXYZ(0, origin.x, origin.y - 0.05, origin.z);
    posAttr.setXYZ(1, end.x, end.y, end.z);
    posAttr.needsUpdate = true;
    const mat = slot.line.material as THREE.LineBasicMaterial;
    mat.color.setHex(colorHex);
    mat.opacity = 0.88;
    slot.line.visible = true;
    slot.life = 0.085;
    slot.maxLife = 0.085;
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

  private reloadDuration(weaponId: string, ruleset: MatchRuleset) {
    return (ruleset.arsenal.weapons.weaponOverrides[weaponId]?.reloadSec
      ?? weaponRegistry.get(weaponId)?.reload.reloadTimeSec ?? 0) / ruleset.arsenal.gunplay.reloadSpeedScale;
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
      viewmodelAnim?: ViewmodelAnimInput;
    };
    recentReplayEvents?: SimEvent[];
  }): void {
    if (!this.renderer) return;
    const { dt, world, ruleset, players, grenades, smokes, fires, cameraPose } = opts;

    this.syncWorld(world);
    this.decorHandle?.update(dt);
    this.ragdollPool.update(this.worldScene, dt);

    // Update transient pools
    for (const t of this.tracerPool) {
      if (t.life > 0) {
        t.life -= dt;
        if (t.life <= 0) {
          t.line.visible = false;
        } else {
          (t.line.material as THREE.LineBasicMaterial).opacity = (t.life / t.maxLife) * 0.88;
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
      this.lastPlayerInfo.set(p.id, {
        pos: { ...p.pos },
        yaw: p.yaw,
        team: p.team,
        weaponId: p.weaponId,
        alive: p.alive,
      });

      let rig = this.playerRigs.get(p.id);
      const glbReady = AssetLibrary.getBotTemplateSync(p.id) !== null;
      if (!rig || rig.team !== p.team || (!rig.isGlb && glbReady)) {
        if (rig) releaseCharacter(rig);
        rig = createCharacterRigV2(p.team, p.id, !this.isSoftwareRenderer);
        this.worldScene.add(rig.root);
        this.playerRigs.set(p.id, rig);
      }

      const hideSelf = cameraPose.hidePlayerId === p.id;
      rig.root.visible = p.alive && !hideSelf;
      if (!p.alive) continue;

      const reloadTotal = p.reloadRemaining > 0 ? p.reloadTotal || this.reloadDuration(p.weaponId, ruleset) : 0;
      updateCharacterRigV2(rig, {
        pos: p.pos,
        vel: p.vel,
        yaw: p.yaw,
        pitch: p.pitch,
        stance: p.stance,
        weaponId: p.weaponId,
        reloading: p.reloadRemaining > 0,
        reloadProgress: reloadTotal > 0 ? clamp(1 - p.reloadRemaining / reloadTotal, 0, 1) : 0,
        grounded: p.onGround,
        lighting: this.cargoLight,
        silencerDetached: p.silencerDetached,
        dt,
        xrayEnabled: this.xrayEnabled,
        hideSelf,
      });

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
        releaseCharacter(rig);
        this.playerRigs.delete(id);
      }
    }

    // Update Airborne Grenades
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
                ? 0x4d7c0f
                : 0xf97316;
        m = new THREE.Mesh(
          new THREE.CylinderGeometry(0.055, 0.055, 0.14, 10),
          new THREE.MeshStandardMaterial({ color: col, roughness: 0.45, metalness: 0.5 }),
        );
        m.castShadow = true;
        this.worldScene.add(m);
        this.grenadeMeshes.set(g.id, m);
      }
      m.position.set(g.pos.x, g.pos.y, g.pos.z);
      m.rotation.x += dt * 9;
      m.rotation.z += dt * 7;
    }
    for (const [id, m] of this.grenadeMeshes) {
      if (!activeGIds.has(id)) {
        this.worldScene.remove(m);
        this.grenadeMeshes.delete(id);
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
    this.skyEnv?.skyMesh.position.copy(this.worldCamera.position);
    this.worldCamera.rotation.y = cameraPose.yaw - cameraPose.aimPunchYawDeg * DEG_TO_RAD;
    this.worldCamera.rotation.x = clamp(
      cameraPose.pitch + cameraPose.aimPunchPitchDeg * DEG_TO_RAD,
      -89 * DEG_TO_RAD,
      89 * DEG_TO_RAD,
    );
    this.worldCamera.rotation.z = cameraPose.rollDeg * DEG_TO_RAD;

    // Update 1P Viewmodel Pass with Full CS2 Animation State Machine
    this.viewmodelPivot.visible = cameraPose.showViewmodel;
    let fpMuzzleWorldPos: THREE.Vector3 | null = null;

    if (cameraPose.showViewmodel) {
      const localTeam =
        cameraPose.viewmodelAnim?.team ??
        players.find((p) => p.id === cameraPose.hidePlayerId)?.team ??
        'T';
      const vmKey = `${cameraPose.viewmodelWeaponId}_${localTeam}`;
      const vmGlbReady = AssetLibrary.getWeaponGlbSync(cameraPose.viewmodelWeaponId) !== null;
      if (
        this.currentViewmodelKey !== vmKey ||
        !this.viewmodelRig ||
        (!this.viewmodelRig.isGlb && vmGlbReady)
      ) {
        if (this.viewmodelRig) {
          this.viewmodelPivot.remove(this.viewmodelRig.root);
          this.viewmodelRig.surface?.dispose();
        }
        this.viewmodelRig = buildWeaponRig(
          cameraPose.viewmodelWeaponId,
          true,
          localTeam,
          this.skyEnv?.envMap ?? null,
        );
        this.viewmodelPivot.add(this.viewmodelRig.root);
        this.currentViewmodelKey = vmKey;
        this.vmAnimator.onWeaponChanged(
          this.viewmodelRig,
          cameraPose.viewmodelWeaponId,
          cameraPose.viewmodelAnim?.silencerDetached ?? false,
        );
      }

      // Sync viewmodel lighting & HDR reflections to world camera orientation
      this._vmInvQ.copy(this.worldCamera.quaternion).invert();
      if (this.skyEnv) {
        const sky = this.skyEnv;
        const lit = this.vmLight.sample(world, this.worldCamera.position,
          this.worldCamera.quaternion, sky.sunDirection, dt);
        this._vmSunVec.copy(sky.sunDirection).applyQuaternion(this._vmInvQ).multiplyScalar(5);
        this.vmKeyLight.position.copy(this._vmSunVec).add(this.vmKeyLight.target.position);
        this.vmKeyLight.intensity = sky.sunIntensity * 0.90 * lit;
        this.vmAmbient.intensity = sky.ambientIntensity * (1.17 + 0.23 * lit);
        this.vmRimLight.intensity = sky.hemiIntensity * (0.55 + 0.46 * lit);
        const reflections = 0.59 + 0.41 * lit;
        this.viewmodelScene.environmentIntensity = reflections;
        this.viewmodelScene.environmentRotation.setFromQuaternion(this._vmInvQ);
        this.viewmodelRig.surface?.updateEnvironment(this.viewmodelScene.environmentRotation, reflections);
      }

      const followed = !cameraPose.viewmodelAnim
        ? players.find(p => p.id === cameraPose.hidePlayerId)
        : undefined;
      const animState: ViewmodelAnimInput = cameraPose.viewmodelAnim ?? {
        weaponId: cameraPose.viewmodelWeaponId,
        team: localTeam,
        speed: cameraPose.viewmodelSpeed,
        onGround: true,
        velY: 0,
        stance: 'standing',
        aimDeltaX: 0,
        aimDeltaY: 0,
        reloading: cameraPose.viewmodelReloading,
        reloadRemaining: followed?.reloadRemaining ?? 0,
        reloadTotal: this.reloadDuration(cameraPose.viewmodelWeaponId, ruleset),
        deployRemaining: 0,
        deployTotal: 1.0,
        inspectRemaining: 0,
        silencerDetached: false,
        meleeSwingCount: 0,
        lastMeleeHeavy: false,
        grenadePinPulled: false,
        grenadeThrowAnim: 0,
        shotCount: 0,
      };

      this.vmAnimator.update(this.viewmodelPivot, this.viewmodelRig, animState, dt);
      this.viewmodelPivot.updateMatrixWorld(true);
      fpMuzzleWorldPos = new THREE.Vector3();
      this.viewmodelRig.muzzleAnchor.getWorldPosition(fpMuzzleWorldPos);
    }

    this.vfx?.update(this.worldScene, smokes, fires, fpMuzzleWorldPos, dt);

    if (this.isSoftwareRenderer && this.shadowsEnabled) {
      if (this.shadowFrameCounter === 0 || this.shadowFrameCounter % 8 === 0) {
        this.renderer.shadowMap.needsUpdate = true;
      }
      this.shadowFrameCounter++;
    }

    if (this.composer && !this.isSoftwareRenderer) {
      if (this.vmRenderPass) {
        this.vmRenderPass.enabled = cameraPose.showViewmodel;
      }
      const renderT0 = performance.now();
      this.composer.render(dt);
      const elapsed = performance.now() - renderT0;
      if (elapsed > 55) {
        this.slowComposerFrames++;
        if (this.slowComposerFrames >= 3) {
          // High postprocessing cost does not imply a software GPU. Keep
          // real-time input, lighting and animation on the direct render path.
          this.disposeComposer();
        }
      } else {
        this.slowComposerFrames = 0;
      }
    } else {
      this.renderer.clear();
      this.renderer.render(this.worldScene, this.worldCamera);
      if (cameraPose.showViewmodel) {
        this.renderer.clearDepth();
        this.renderer.render(this.viewmodelScene, this.viewmodelCamera);
      }
    }
  }

  isSoftwareWebGL(): boolean {
    return this.isSoftwareRenderer;
  }

  flushSoftwareGpu(): number {
    if (!this.isSoftwareRenderer || !this.renderer) return 0;
    const t0 = performance.now();
    this.renderer.getContext().finish();
    const gpuMs = performance.now() - t0;
    this.canvas.dataset.gpuMs = String(Math.round(gpuMs));
    this.canvas.dataset.tris = String(this.renderer.info.render.triangles);
    this.canvas.dataset.calls = String(this.renderer.info.render.calls);
    return gpuMs;
  }

  private disposeComposer(): void {
    if (!this.composer) return;
    for (const pass of this.composer.passes) pass.dispose();
    this.composer.dispose();
    this.composer = null;
    this.vmRenderPass = null;
  }

  private releaseMapResources(): void {
    // Only per-map allocations belong here. GLB templates and the PBR cache
    // are shared by later matches and visual pack switches.
    for (const resource of this.mapResources) resource.dispose();
    this.mapResources.clear();
  }

  private clearGroup(group: THREE.Group): void {
    while (group.children.length > 0) {
      const ch = group.children[group.children.length - 1];
      group.remove(ch);
    }
  }

  dispose(): void {
    this.releaseMapResources();
    this.viewmodelRig?.surface?.dispose();
    for (const rig of this.playerRigs.values()) releaseCharacter(rig);
    this.playerRigs.clear();
    this.ragdollPool.clear(this.worldScene);
    this.vmKeyLight.shadow.dispose();
    this.unsubAssets?.();
    this.unsubAssets = null;
    this.decorHandle?.dispose();
    this.skyEnv?.dispose();
    this.disposeComposer();
    if (this.renderer) {
      this.renderer.resetState();
      this.renderer.dispose();
      this.renderer = null;
    }
  }
}

export { getEyeHeight };
