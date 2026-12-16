import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

export interface LoadedBotTemplate {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
  height: number;
  footOffset: number;
}

export interface LoadedPropTemplate {
  scene: THREE.Group;
  size: THREE.Vector3;
  centerOffset: THREE.Vector3;
  minY: number;
}

export type PropAssetName =
  | 'cargo_container_closed'
  | 'cargo_container_tunnel'
  | 'cargo_ship_env'
  | 'wooden_crate_01'
  | 'wooden_military_crate'
  | 'barrel_01'
  | 'concrete_road_barrier'
  | 'flood_lights'
  | 'ammo_box';

const BOT_VARIANTS = ['bot_mask', 'bot_wrap_goggles'] as const;
const CORE_WEAPONS = ['cs2_ak47'] as const;
const CORE_PROPS: readonly PropAssetName[] = [
  'cargo_container_closed',
  'cargo_container_tunnel',
  'cargo_ship_env',
  'wooden_crate_01',
  'wooden_military_crate',
  'barrel_01',
  'concrete_road_barrier',
  'flood_lights',
  'ammo_box',
] as const;

const WEAPON_FILE_MAP: Record<string, string> = {
  cs2_ak47: '/models/weapons/cs2_ak47.glb',
  cs2_m4a4: '/models/weapons/cs2_m4a4.glb',
  cs2_m4a1s: '/models/weapons/cs2_m4a1s.glb',
  cs2_galil: '/models/weapons/cs2_galil.glb',
  cs2_famas: '/models/weapons/cs2_famas.glb',
  cs2_aug: '/models/weapons/cs2_aug.glb',
  cs2_sg553: '/models/weapons/cs2_sg553.glb',
  cs2_awp: '/models/weapons/cs2_awp.glb',
  cs2_ssg08: '/models/weapons/cs2_ssg08.glb',
  cs2_p90: '/models/weapons/cs2_p90.glb',
  cs2_mp9: '/models/weapons/cs2_mp9.glb',
  cs2_mac10: '/models/weapons/cs2_mac10.glb',
  cs2_nova: '/models/weapons/cs2_nova.glb',
  cs2_xm1014: '/models/weapons/cs2_xm1014.glb',
  cs2_deagle: '/models/weapons/cs2_deagle.glb',
  cs2_usps: '/models/weapons/cs2_usps.glb',
  cs2_glock: '/models/weapons/cs2_glock.glb',
  cs2_p250: '/models/weapons/cs2_p250.glb',
  cs2_fiveseven: '/models/weapons/cs2_fiveseven.glb',
  cs2_tec9: '/models/weapons/cs2_tec9.glb',
  cs2_zeus: '/models/weapons/cs2_zeus.glb',
  cs2_knife: '/models/weapons/cs2_knife.glb',
  cs2_hegrenade: '/models/weapons/cs2_hegrenade.glb',
  cs2_flashbang: '/models/weapons/cs2_flashbang.glb',
  cs2_smoke: '/models/weapons/cs2_smoke.glb',
  cs2_molotov: '/models/weapons/cs2_molotov.glb',
  cs2_c4: '/models/weapons/cs2_c4.glb',
};

class AssetLibraryImpl {
  private loader = new GLTFLoader();
  private botTemplates = new Map<string, LoadedBotTemplate>();
  private weaponTemplates = new Map<string, THREE.Group>();
  private propTemplates = new Map<PropAssetName, LoadedPropTemplate>();
  private pending = new Map<string, Promise<unknown>>();
  private listeners = new Set<() => void>();
  private corePreloadStarted = false;
  private coreReady = false;
  private weaponPackLoaded = false;
  private activeFetches = 0;
  private fetchQueue: Array<() => void> = [];
  private readyTimer: ReturnType<typeof setTimeout> | null = null;

  getLoadedPropCount(): number {
    return this.propTemplates.size;
  }

  onAssetsReady(cb: () => void): () => void {
    this.listeners.add(cb);
    if (this.coreReady) cb();
    return () => {
      this.listeners.delete(cb);
    };
  }

  private emitReady(): void {
    if (this.readyTimer !== null) {
      clearTimeout(this.readyTimer);
      this.readyTimer = null;
    }
    for (const cb of this.listeners) cb();
  }

  private scheduleEmitReady(): void {
    if (this.readyTimer !== null) return;
    this.readyTimer = setTimeout(() => {
      this.readyTimer = null;
      for (const cb of this.listeners) cb();
    }, 100);
  }

  async loadWeaponPack(): Promise<void> {
    if (this.weaponPackLoaded) return;
    this.weaponPackLoaded = true;
    try {
      const gltf = await this.loadGltfOnce('/models/weapons/cs2_weapons_pack.glb');
      for (const child of [...gltf.scene.children]) {
        if (!child.name.startsWith('WEAPON_')) continue;
        const weaponId = child.name.slice('WEAPON_'.length);
        const group = new THREE.Group();
        group.name = weaponId;
        for (const sub of [...child.children]) {
          group.add(sub);
        }
        this.weaponTemplates.set(weaponId, group);
      }
      this.scheduleEmitReady();
    } catch {
      await Promise.allSettled(CORE_WEAPONS.map((w) => this.loadWeapon(w)));
    }
  }

  preloadCoreAssets(): void {
    if (this.corePreloadStarted) return;
    this.corePreloadStarted = true;

    const tasks: Array<Promise<unknown>> = [
      ...CORE_PROPS.map((p) => this.loadProp(p)),
      ...BOT_VARIANTS.map((v) => this.loadBot(v)),
      this.loadWeaponPack(),
    ];

    Promise.allSettled(tasks).then(() => {
      this.coreReady = true;
      this.emitReady();
    });

    // Also notify incremental milestones cleanly (debounced) as props & bots finish
    Promise.allSettled(CORE_PROPS.map((p) => this.loadProp(p))).then(() => this.scheduleEmitReady());
    Promise.allSettled(BOT_VARIANTS.map((v) => this.loadBot(v))).then(() => this.scheduleEmitReady());
  }

  private loadGltfOnce(url: string): Promise<GLTF> {
    const existing = this.pending.get(url) as Promise<GLTF> | undefined;
    if (existing) return existing;
    const p = new Promise<GLTF>((resolve, reject) => {
      const start = () => {
        this.activeFetches++;
        this.loader
          .loadAsync(url)
          .then(resolve, reject)
          .finally(() => {
            this.activeFetches--;
            const next = this.fetchQueue.shift();
            if (next) next();
          });
      };
      if (this.activeFetches < 4) {
        start();
      } else {
        this.fetchQueue.push(start);
      }
    });
    this.pending.set(url, p);
    return p;
  }

  async loadBot(variant: (typeof BOT_VARIANTS)[number]): Promise<LoadedBotTemplate | null> {
    const cached = this.botTemplates.get(variant);
    if (cached) return cached;
    try {
      const gltf = await this.loadGltfOnce(`/models/bots/${variant}.glb`);
      gltf.scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.castShadow = true;
          o.receiveShadow = true;
          o.frustumCulled = false;
        }
      });
      gltf.scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(gltf.scene);
      const height = Math.max(0.5, box.max.y - box.min.y);
      const tpl: LoadedBotTemplate = {
        scene: gltf.scene,
        animations: gltf.animations ?? [],
        height,
        footOffset: box.min.y,
      };
      this.botTemplates.set(variant, tpl);
      return tpl;
    } catch {
      return null;
    }
  }

  getBotTemplateSync(variantIndex: number): LoadedBotTemplate | null {
    const v = BOT_VARIANTS[((variantIndex % BOT_VARIANTS.length) + BOT_VARIANTS.length) % BOT_VARIANTS.length];
    const hit = this.botTemplates.get(v);
    if (hit) return hit;
    for (const alt of BOT_VARIANTS) {
      const fallback = this.botTemplates.get(alt);
      if (fallback) return fallback;
    }
    this.loadBot(v);
    return null;
  }

  async loadWeapon(weaponId: string): Promise<THREE.Group | null> {
    const cached = this.weaponTemplates.get(weaponId);
    if (cached) return cached;
    const url = WEAPON_FILE_MAP[weaponId] ?? WEAPON_FILE_MAP.cs2_ak47;
    try {
      const gltf = await this.loadGltfOnce(url);
      this.weaponTemplates.set(weaponId, gltf.scene);
      return gltf.scene;
    } catch {
      return null;
    }
  }

  getWeaponGlbSync(weaponId: string, onLoaded?: () => void): THREE.Group | null {
    const hit = this.weaponTemplates.get(weaponId);
    if (hit) return hit;
    this.loadWeapon(weaponId).then((loaded) => {
      if (loaded) {
        onLoaded?.();
        this.scheduleEmitReady();
      }
    });
    return null;
  }

  async loadProp(name: PropAssetName): Promise<LoadedPropTemplate | null> {
    const cached = this.propTemplates.get(name);
    if (cached) return cached;
    try {
      const gltf = await this.loadGltfOnce(`/models/props/${name}.glb`);
      gltf.scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
      gltf.scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(gltf.scene);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);
      const tpl: LoadedPropTemplate = {
        scene: gltf.scene,
        size: new THREE.Vector3(Math.max(0.01, size.x), Math.max(0.01, size.y), Math.max(0.01, size.z)),
        centerOffset: center,
        minY: box.min.y,
      };
      this.propTemplates.set(name, tpl);
      return tpl;
    } catch {
      return null;
    }
  }

  getPropTemplateSync(name: PropAssetName): LoadedPropTemplate | null {
    const hit = this.propTemplates.get(name);
    if (hit) return hit;
    this.loadProp(name).then((loaded) => {
      if (loaded) this.scheduleEmitReady();
    });
    return null;
  }
}

export const AssetLibrary = new AssetLibraryImpl();
