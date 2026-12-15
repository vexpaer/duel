import { create } from 'zustand';
import type { ReplayFile } from '@duel/replay';
import type { BotDifficulty, RoomStatePayload } from '@duel/net';

export type AppScreen = 'menu' | 'lobby' | 'playing' | 'replay';

export interface StoredReplayItem {
  id: string;
  replayCode: string;
  mapId: string;
  createdAt: string;
  totalTicks: number;
  tickRate: number;
  file?: ReplayFile;
  binary?: Uint8Array;
}

export interface PublicRoomSummary {
  code: string;
  name: string;
  presetId: string;
  mapId: string;
  players: number;
  maxPlayers: number;
  phase: string;
}

interface AppStore {
  screen: AppScreen;
  isLocalRoom: boolean;
  localPlayerId: number;
  roomState: RoomStatePayload | null;
  publicRooms: PublicRoomSummary[];
  replays: StoredReplayItem[];
  activeReplay: ReplayFile | null;
  settingsOpen: boolean;
  buyMenuOpen: boolean;
  pauseMenuOpen: boolean;
  liveTuningOpen: boolean;
  toast: string | null;

  setScreen: (screen: AppScreen) => void;
  setRoomInfo: (opts: {
    roomState: RoomStatePayload | null;
    localPlayerId?: number;
    isLocalRoom?: boolean;
  }) => void;
  setPublicRooms: (rooms: PublicRoomSummary[]) => void;
  addReplay: (item: StoredReplayItem) => void;
  setActiveReplay: (file: ReplayFile | null) => void;
  setSettingsOpen: (open: boolean) => void;
  setBuyMenuOpen: (open: boolean) => void;
  setPauseMenuOpen: (open: boolean) => void;
  setLiveTuningOpen: (open: boolean) => void;
  showToast: (msg: string) => void;
  updateBotDifficultyLocal: (diff: BotDifficulty) => void;
}

export const useAppStore = create<AppStore>((set) => ({
  screen: 'menu',
  isLocalRoom: true,
  localPlayerId: 1,
  roomState: null,
  publicRooms: [],
  replays: [],
  activeReplay: null,
  settingsOpen: false,
  buyMenuOpen: false,
  pauseMenuOpen: false,
  liveTuningOpen: false,
  toast: null,

  setScreen: (screen) => set({ screen }),
  setRoomInfo: ({ roomState, localPlayerId, isLocalRoom }) =>
    set((s) => ({
      roomState,
      localPlayerId: localPlayerId ?? s.localPlayerId,
      isLocalRoom: isLocalRoom ?? s.isLocalRoom,
    })),
  setPublicRooms: (publicRooms) => set({ publicRooms }),
  addReplay: (item) =>
    set((s) => ({
      replays: [item, ...s.replays.filter((r) => r.id !== item.id)].slice(0, 12),
    })),
  setActiveReplay: (activeReplay) => set({ activeReplay }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  setBuyMenuOpen: (buyMenuOpen) => set({ buyMenuOpen }),
  setPauseMenuOpen: (pauseMenuOpen) => set({ pauseMenuOpen }),
  setLiveTuningOpen: (liveTuningOpen) => set({ liveTuningOpen }),
  showToast: (msg) => {
    set({ toast: msg });
    setTimeout(() => {
      set((s) => (s.toast === msg ? { toast: null } : {}));
    }, 3200);
  },
  updateBotDifficultyLocal: (diff) =>
    set((s) =>
      s.roomState ? { roomState: { ...s.roomState, botDifficulty: diff } } : {},
    ),
}));
