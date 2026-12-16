import { create } from 'zustand';

export type Language = 'zh-CN' | 'en-US';
export type SensGame = 'cs2' | 'valorant' | 'overwatch' | 'titanfall2' | 'the_finals';

export interface CrosshairConfig {
  color: string;
  size: number;
  gap: number;
  thickness: number;
  outline: boolean;
  dot: boolean;
  alpha: number;
  dynamicSpread: boolean;
  followRecoil: boolean;
}

export interface KeybindsConfig {
  forward: string;
  backward: string;
  left: string;
  right: string;
  jump: string;
  jumpWheelDown: boolean;
  crouch: string;
  walk: string;
  sprint: string;
  reload: string;
  inspect: string;
  quickSwitch: string;
  buyMenu: string;
  scoreboard: string;
}

export interface ClientSettings {
  language: Language;
  languageSelected: boolean;
  playerName: string;
  sensGame: SensGame;
  sensValue: number;
  dpi: number;
  cm360: number;
  zoomSensScale: number;
  fovOverride: number | null;
  visualPackOverride: 'room_default' | 'whitebox_pro' | 'tactical_pbr';
  resolutionScale: number;
  shadows: boolean;
  showMovementHud: boolean;
  masterVolume: number;
  sfxVolume: number;
  footstepVolume: number;
  crosshair: CrosshairConfig;
  keybinds: KeybindsConfig;
}

const STORAGE_KEY = 'duel_client_settings_v2';

// Degrees turned per raw mouse count in each game at sensitivity = 1.0
export const GAME_YAW_DEG_PER_COUNT: Record<SensGame, number> = {
  cs2: 0.022,
  titanfall2: 0.022,
  valorant: 0.07,
  overwatch: 0.0066,
  the_finals: 0.0175,
};

export function sensToCm360(game: SensGame, sens: number, dpi: number): number {
  const degPerCount = GAME_YAW_DEG_PER_COUNT[game] * Math.max(0.01, sens);
  const countsFor360 = 360 / degPerCount;
  const inches = countsFor360 / Math.max(100, dpi);
  return Number((inches * 2.54).toFixed(2));
}

export function cm360ToSens(game: SensGame, cm360: number, dpi: number): number {
  const inches = Math.max(1, cm360) / 2.54;
  const countsFor360 = inches * Math.max(100, dpi);
  const degPerCount = 360 / countsFor360;
  return Number((degPerCount / GAME_YAW_DEG_PER_COUNT[game]).toFixed(4));
}

export const DEFAULT_SETTINGS: ClientSettings = {
  language: 'zh-CN',
  languageSelected: false,
  playerName: 'DUEL_Player',
  sensGame: 'cs2',
  sensValue: 1.25,
  dpi: 800,
  cm360: sensToCm360('cs2', 1.25, 800),
  zoomSensScale: 0.8189,
  fovOverride: null,
  visualPackOverride: 'room_default',
  resolutionScale: 1.0,
  shadows: true,
  showMovementHud: false,
  masterVolume: 0.7,
  sfxVolume: 0.85,
  footstepVolume: 1.0,
  crosshair: {
    color: '#22ff66',
    size: 5,
    gap: -2,
    thickness: 2,
    outline: true,
    dot: false,
    alpha: 0.95,
    dynamicSpread: true,
    followRecoil: false,
  },
  keybinds: {
    forward: 'KeyW',
    backward: 'KeyS',
    left: 'KeyA',
    right: 'KeyD',
    jump: 'Space',
    jumpWheelDown: true,
    crouch: 'ControlLeft',
    walk: 'ShiftLeft',
    sprint: 'KeyV',
    reload: 'KeyR',
    inspect: 'KeyF',
    quickSwitch: 'KeyQ',
    buyMenu: 'KeyB',
    scoreboard: 'Tab',
  },
};

function loadInitialSettings(): ClientSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<ClientSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      crosshair: { ...DEFAULT_SETTINGS.crosshair, ...(parsed.crosshair ?? {}) },
      keybinds: { ...DEFAULT_SETTINGS.keybinds, ...(parsed.keybinds ?? {}) },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function saveSettings(s: ClientSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    // ignore storage errors
  }
}

interface SettingsStore extends ClientSettings {
  updateSettings: (patch: Partial<ClientSettings>) => void;
  setSensFromGame: (game: SensGame, value: number, dpi?: number) => void;
  setCm360: (cm360: number) => void;
  updateCrosshair: (patch: Partial<CrosshairConfig>) => void;
  updateKeybinds: (patch: Partial<KeybindsConfig>) => void;
  resetDefaults: () => void;
  exportShareCode: () => string;
  importShareCode: (code: string) => boolean;
}

export const useSettingsStore = create<SettingsStore>((set, get) => ({
  ...loadInitialSettings(),
  updateSettings: (patch) => {
    set((state) => {
      const next = { ...state, ...patch };
      saveSettings(next);
      return next;
    });
  },
  setSensFromGame: (game, value, dpiOverride) => {
    const dpi = dpiOverride ?? get().dpi;
    const cm360 = sensToCm360(game, value, dpi);
    set((state) => {
      const next = { ...state, sensGame: game, sensValue: value, dpi, cm360 };
      saveSettings(next);
      return next;
    });
  },
  setCm360: (cm360) => {
    const { sensGame, dpi } = get();
    const sensValue = cm360ToSens(sensGame, cm360, dpi);
    set((state) => {
      const next = { ...state, cm360, sensValue };
      saveSettings(next);
      return next;
    });
  },
  updateCrosshair: (patch) => {
    set((state) => {
      const next = { ...state, crosshair: { ...state.crosshair, ...patch } };
      saveSettings(next);
      return next;
    });
  },
  updateKeybinds: (patch) => {
    set((state) => {
      const next = { ...state, keybinds: { ...state.keybinds, ...patch } };
      saveSettings(next);
      return next;
    });
  },
  resetDefaults: () => {
    set((state) => {
      const next: ClientSettings = {
        ...DEFAULT_SETTINGS,
        language: state.language,
        languageSelected: true,
      };
      saveSettings(next);
      return next;
    });
  },
  exportShareCode: () => {
    const s = get();
    const payload = {
      sensGame: s.sensGame,
      sensValue: s.sensValue,
      dpi: s.dpi,
      zoomSensScale: s.zoomSensScale,
      crosshair: s.crosshair,
      keybinds: s.keybinds,
    };
    return 'DUELCFG1:' + btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
  },
  importShareCode: (code) => {
    try {
      const clean = code.trim().replace(/^DUELCFG1:/, '');
      const obj = JSON.parse(decodeURIComponent(escape(atob(clean))));
      get().updateSettings(obj);
      return true;
    } catch {
      return false;
    }
  },
}));
