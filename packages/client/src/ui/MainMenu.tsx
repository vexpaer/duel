import React, { useCallback, useEffect, useState } from 'react';
import type { BotDifficulty } from '@duel/net';
import {
  PRESETS,
  PRESET_CS2_CARGO_SHIP,
  PRESET_CS2_DUEL_1V1,
  PRESET_CS2_SANDBOX,
  getPresetById,
} from '@duel/presets';
import {
  Anchor,
  Crosshair,
  Film,
  Globe,
  Laptop,
  Play,
  Plus,
  RefreshCw,
  Settings,
  Sparkles,
  Swords,
  Users,
  Wrench,
} from 'lucide-react';
import { gameClient } from '../engine/GameClient';
import {
  getAccelModelLabel,
  getBotDiffLabel,
  getMapLabel,
  getModeLabel,
  getPresetLabel,
  LanguageToggle,
  useI18n,
} from '../i18n';
import { useAppStore } from '../store/appStore';

const BOT_VALUES: BotDifficulty[] = ['static', 'strafe', 'duel_easy', 'duel_normal', 'duel_hard'];

export const MainMenu: React.FC = () => {
  const app = useAppStore();
  const { lang, isZh, t } = useI18n();
  const [selectedPresetId, setSelectedPresetId] = useState(PRESET_CS2_CARGO_SHIP.id);
  const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>('duel_normal');
  const [onlineRoomName, setOnlineRoomName] = useState(() =>
    isZh ? 'CS2 运输船对战房' : 'CS2 Cargo Ship Arena',
  );
  const [isPublicRoom, setIsPublicRoom] = useState(true);
  const [joinCode, setJoinCode] = useState('');
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const fetchPublicRooms = useCallback(async () => {
    setLoadingRooms(true);
    try {
      const res = await fetch('/api/rooms');
      if (!res.ok) {
        setLoadingRooms(false);
        return;
      }
      const data = (await res.json()) as {
        rooms?: Array<{
          code: string;
          name: string;
          presetId: string;
          mapId: string;
          players: number;
          maxPlayers: number;
          phase: string;
        }>;
      };
      if (Array.isArray(data.rooms)) {
        app.setPublicRooms(data.rooms);
      }
    } catch {
      // Quietly ignore when running client-only Vite dev server without Worker backend
    } finally {
      setLoadingRooms(false);
    }
  }, [app]);

  useEffect(() => {
    const isLocalClientOnly =
      ['127.0.0.1', 'localhost'].includes(window.location.hostname) &&
      window.location.port !== '8787';
    if (!isLocalClientOnly) {
      void fetchPublicRooms();
    }

    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    const replayParam = params.get('replay');

    if (roomParam) {
      const code = roomParam.trim().toUpperCase();
      setJoinCode(code);
      setBusyAction(t(`正在加入房间 ${code}...`, `Joining ${code}...`));
      gameClient
        .joinRemoteRoom(code)
        .catch(() => {
          app.showToast(
            t(
              `无法加入房间 ${code}，请确认后端或 Cloudflare Worker 已启动。`,
              `Could not join room ${code}. Is the server deployed/running?`,
            ),
          );
        })
        .finally(() => setBusyAction(null));
    } else if (replayParam) {
      const code = replayParam.trim().toUpperCase();
      app.setScreen('replay');
      void gameClient.openRemoteReplayCode(code);
    }
    // Run once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedPreset = getPresetById(selectedPresetId);

  const handleCargoShip = async () => {
    setBusyAction(t('正在启动 CS2 运输船 3v3 战斗...', 'Launching CS2 Cargo Ship (3v3)...'));
    try {
      await gameClient.startLocalRoom(PRESET_CS2_CARGO_SHIP, botDifficulty, true, {
        allies: 2,
        enemies: 3,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleQuickDuel = async () => {
    setBusyAction(t('正在启动 CS2 1v1 单挑...', 'Starting CS2 1v1 Duel...'));
    try {
      await gameClient.startLocalRoom(PRESET_CS2_DUEL_1V1, botDifficulty, true);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSandboxRange = async () => {
    setBusyAction(t('正在加载 CS2 靶场与穿墙实验室...', 'Loading CS2 Sandbox Range...'));
    try {
      await gameClient.startLocalRoom(PRESET_CS2_SANDBOX, 'strafe', true);
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenLocalLobby = async () => {
    setBusyAction(t('正在创建本地可调参房间...', 'Creating local configurable room...'));
    try {
      await gameClient.startLocalRoom(selectedPreset, botDifficulty, false);
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateOnlineRoom = async () => {
    setBusyAction(t('正在 Cloudflare 边缘节点创建房间...', 'Deploying Edge Room on Cloudflare...'));
    try {
      await gameClient.createAndJoinRemoteRoom({
        name: onlineRoomName.trim() || t('DUEL 自定义单挑房', 'DUEL Custom Room'),
        presetId: selectedPreset.id,
        ruleset: selectedPreset,
        isPublic: isPublicRoom,
      });
    } catch (err) {
      app.showToast(
        err instanceof Error
          ? t(
              `联机服务器暂不可用（${err.message}），请使用本地单挑或运行 pnpm dev:server。`,
              `Online server unavailable (${err.message}). Use Local Duel or run pnpm dev:server.`,
            )
          : t(
              '联机服务器暂不可用，请使用本地单挑或运行 pnpm dev:server。',
              'Online server unavailable. Use Local Duel or run pnpm dev:server.',
            ),
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleJoinCode = async (codeRaw: string) => {
    const code = codeRaw.trim().toUpperCase();
    if (!code) {
      app.showToast(t('请先输入房间号。', 'Enter a room code first.'));
      return;
    }
    setBusyAction(t(`正在连接房间 ${code}...`, `Connecting to ${code}...`));
    try {
      await gameClient.joinRemoteRoom(code);
    } catch {
      app.showToast(
        t(
          `房间 ${code} 无法连接（本地服务未运行或已过期）。`,
          `Room ${code} unreachable (local server not running or expired).`,
        ),
      );
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="fixed inset-0 z-20 bg-gradient-to-br from-zinc-950/95 via-zinc-950/90 to-zinc-900/90 backdrop-blur-sm overflow-y-auto">
      <div className="max-w-6xl mx-auto px-6 py-8 space-y-8">
        {/* Top Hero Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800/90 pb-6">
          <div className="space-y-1.5">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400">
                <Crosshair className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-3xl font-black tracking-tight text-zinc-50 flex items-center gap-2.5">
                  DUEL
                  <span className="text-[11px] font-semibold uppercase tracking-widest px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    {t('开源网页 FPS 竞技平台', 'Open FPS Platform')}
                  </span>
                </h1>
                <p className="text-xs text-zinc-400">
                  {t(
                    '1v1 至 5v5 在线单挑 · 原子级 CS2 复刻 · 四大模块引擎调参 · 守望同款回放 · Cloudflare DO 边缘联机',
                    '1v1 to 5v5 Browser Duel Arena • Atomic CS2 Mechanics • 4-Module Engine Rulesets • Overwatch-Style Replay • Cloudflare DO',
                  )}
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <LanguageToggle />
            <button
              onClick={() => app.setScreen('replay')}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-semibold text-sky-300"
            >
              <Film className="w-4 h-4" />
              {t(`回放影院 (${app.replays.length})`, `Replay Theater (${app.replays.length})`)}
            </button>
            <button
              onClick={() => app.setSettingsOpen(true)}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-semibold text-zinc-200"
            >
              <Settings className="w-4 h-4" />
              {t('灵敏度 / 准星 / 设置', 'Sensitivity & Video')}
            </button>
          </div>
        </header>

        {busyAction && (
          <div className="px-4 py-2.5 rounded-xl bg-amber-500/15 border border-amber-500/40 text-amber-200 text-xs font-medium">
            {busyAction}
          </div>
        )}

        {/* Primary Play Modes */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Instant Play & Local Room */}
          <div className="lg:col-span-7 space-y-5">
            {/* Hero Quick Duel Card */}
            <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-6 space-y-4 shadow-2xl">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
                    <Swords className="w-3.5 h-3.5" /> {t('CS2 完整复刻版 · 22 全武器', 'CS2 Full Replication · 22 Weapons')}
                    <span className="ml-1 px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[10px] font-mono">
                      0ms LOCAL ENGINE
                    </span>
                  </div>
                  <h2 className="text-xl font-bold text-zinc-50 mt-0.5">
                    {t('单机本地 0 延迟秒开 或 全球边缘联机对战', 'Zero-Latency Local Singleplayer or Global Edge Multiplayer')}
                  </h2>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-zinc-400">{t('人机难度：', 'Bot AI:')}</span>
                  <select
                    value={botDifficulty}
                    onChange={(e) => setBotDifficulty(e.target.value as BotDifficulty)}
                    className="bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100"
                  >
                    {BOT_VALUES.map((b) => (
                      <option key={b} value={b}>
                        {getBotDiffLabel(lang, b)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <button
                  disabled={!!busyAction}
                  onClick={() => void handleCargoShip()}
                  className="group text-left p-4 rounded-xl bg-gradient-to-br from-amber-400 to-amber-500 hover:from-amber-300 hover:to-amber-400 text-zinc-950 transition shadow-lg shadow-amber-500/20"
                >
                  <div className="flex items-center justify-between font-black text-sm">
                    <span className="flex items-center gap-1.5">
                      <Anchor className="w-4 h-4" />
                      {t('CS2 运输船经典对战', 'CS2 Cargo Ship 3v3')}
                    </span>
                    <Play className="w-4 h-4 fill-current" />
                  </div>
                  <p className="text-[11px] text-zinc-950/85 mt-1.5 font-medium leading-snug">
                    {t(
                      '52×28m 运输船甲板 · 全 22 把 CS2 武器自由装备 · 天桥集装箱攻防 · 0ms 本地直驱',
                      '52×28m freighter deck · All 22 CS2 weapons · Containers, catwalks & 0ms local sim.',
                    )}
                  </p>
                </button>

                <button
                  disabled={!!busyAction}
                  onClick={() => void handleQuickDuel()}
                  className="text-left p-4 rounded-xl bg-zinc-950 hover:bg-zinc-800/80 border border-amber-500/40 text-zinc-100 transition"
                >
                  <div className="flex items-center justify-between font-bold text-sm text-amber-300">
                    <span>{t('CS2 1v1 红线单挑', 'CS2 1v1 Redline')}</span>
                    <Play className="w-4 h-4 fill-current" />
                  </div>
                  <p className="text-[11px] text-zinc-400 mt-1.5 leading-snug">
                    {t(
                      '红线图抢 9 胜 · 反向急停 · 经济买枪 · 闪烟雷火道具博弈',
                      'First-to-9 duel on aim_redline_duel · Counter-strafe, grenades & round economy.',
                    )}
                  </p>
                </button>

                <button
                  disabled={!!busyAction}
                  onClick={() => void handleSandboxRange()}
                  className="text-left p-4 rounded-xl bg-zinc-950 hover:bg-zinc-800/80 border border-zinc-700 text-zinc-100 transition"
                >
                  <div className="flex items-center justify-between font-bold text-sm text-sky-300">
                    <span>{t('靶场与穿墙实验室', 'Sandbox & Wallbang')}</span>
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <p className="text-[11px] text-zinc-400 mt-1.5 leading-snug">
                    {t(
                      '战术仓库无限 $16,000 · L1 可破坏玻璃/木板 · 弹道练习',
                      'Free loadout on duel_warehouse · Destructible glass/crates & recoil drills.',
                    )}
                  </p>
                </button>
              </div>
            </div>

            {/* Preset Selector + Open Configurable Room Lobby */}
            <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-zinc-100 flex items-center gap-2">
                    <Wrench className="w-4 h-4 text-amber-400" />
                    {t('选择流派预设并进入四大模块房间', 'Choose Engine Preset & Enter 4-Module Room')}
                  </h3>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    {t(
                      '所有物理参数、后坐力/散布、经济武器与地图破坏规则均可在房间大厅实时热调。',
                      'Every physics, recoil, spread, economy, destruction, and map knob is live-editable inside the lobby.',
                    )}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {PRESETS.map((preset) => {
                  const active = preset.id === selectedPresetId;
                  const isAtomic = preset.global.match.presetBase === 'cs2';
                  return (
                    <button
                      key={preset.id}
                      onClick={() => setSelectedPresetId(preset.id)}
                      className={`text-left p-3 rounded-xl border transition ${
                        active
                          ? 'bg-zinc-800 border-amber-500/60 shadow-inner'
                          : 'bg-zinc-950/70 border-zinc-800 hover:border-zinc-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-zinc-100">
                          {getPresetLabel(lang, preset.id, preset.name)}
                        </span>
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded uppercase font-semibold ${
                            isAtomic
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-sky-500/15 text-sky-300'
                          }`}
                        >
                          {isAtomic ? t('完整复刻', 'Atomic') : t('物理预览', 'Preview')}
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-400 mt-1 line-clamp-2">
                        {getModeLabel(lang, preset.global.match.mode)} •{' '}
                        {getMapLabel(lang, preset.map.selection.mapId, preset.map.selection.mapId)} •{' '}
                        {preset.global.rules.tickRate}Hz •{' '}
                        {getAccelModelLabel(lang, preset.movement.ground.accelModel)}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  disabled={!!busyAction}
                  onClick={() => void handleOpenLocalLobby()}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-bold text-zinc-100"
                >
                  <Laptop className="w-4 h-4 text-sky-400" />
                  {t('创建本地房间（进入四大模块配置）', 'Create Local Room (4-Module Lobby)')}
                </button>
              </div>
            </div>
          </div>

          {/* Right Column: Cloudflare Online Multiplayer */}
          <div className="lg:col-span-5 space-y-5">
            {/* Create Online Room */}
            <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-zinc-100 flex items-center gap-2">
                  <Globe className="w-4 h-4 text-emerald-400" />
                  {t('Cloudflare 联机房间（多人对战）', 'Cloudflare Edge Room (Multiplayer)')}
                </h3>
                <span className="text-[10px] px-2 py-0.5 rounded bg-zinc-800 text-zinc-400 font-mono">
                  WebSocket + DO
                </span>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">
                    {t('房间名称', 'Room Name')}
                  </label>
                  <input
                    type="text"
                    value={onlineRoomName}
                    onChange={(e) => setOnlineRoomName(e.target.value)}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-100 focus:outline-none focus:border-emerald-500/50"
                  />
                </div>

                <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isPublicRoom}
                    onChange={(e) => setIsPublicRoom(e.target.checked)}
                    className="rounded border-zinc-700 bg-zinc-950"
                  />
                  {t('公开显示在房间列表中', 'List room in Public Directory')}
                </label>

                <button
                  disabled={!!busyAction}
                  onClick={() => void handleCreateOnlineRoom()}
                  className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-bold"
                >
                  <Plus className="w-4 h-4" />
                  {t(
                    `创建在线房间（${getPresetLabel(lang, selectedPreset.id, selectedPreset.name)}）`,
                    `Create Online Room (${selectedPreset.name})`,
                  )}
                </button>
              </div>

              {/* Join Code */}
              <div className="pt-3 border-t border-zinc-800 space-y-2">
                <label className="block text-[11px] text-zinc-400">
                  {t('通过邀请码加入房间', 'Join Invite Code')}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder={t('例如：DUEL42', 'e.g. DUEL42')}
                    className="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-2 text-xs font-mono uppercase text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-sky-500/50"
                  />
                  <button
                    disabled={!!busyAction}
                    onClick={() => void handleJoinCode(joinCode)}
                    className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-zinc-950 text-xs font-bold"
                  >
                    {t('加入', 'Join')}
                  </button>
                </div>
              </div>
            </div>

            {/* Public Rooms Directory */}
            <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-300">
                  <Users className="w-4 h-4 text-sky-400" />
                  {t('公开房间列表', 'Public Rooms')}
                </div>
                <button
                  onClick={() => void fetchPublicRooms()}
                  className="flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-200"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${loadingRooms ? 'animate-spin' : ''}`}
                  />
                  {t('刷新', 'Refresh')}
                </button>
              </div>

              {app.publicRooms.length === 0 ? (
                <div className="text-xs text-zinc-500 bg-zinc-950/70 border border-dashed border-zinc-800 rounded-xl p-4 text-center">
                  {t(
                    <>
                      当前暂无活跃的公开联机房间，你可以直接点击左侧开始单机/人机单挑，或通过{' '}
                      <code className="text-zinc-300">pnpm deploy</code> 一键部署到 Cloudflare。
                    </>,
                    <>
                      No public online rooms active right now. Start a Quick Local Duel or deploy with{' '}
                      <code className="text-zinc-300">pnpm deploy</code>.
                    </>,
                  )}
                </div>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {app.publicRooms.map((rm) => (
                    <div
                      key={rm.code}
                      className="flex items-center justify-between p-2.5 rounded-xl bg-zinc-950 border border-zinc-800 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-zinc-100 truncate">
                          {rm.name}
                        </div>
                        <div className="text-[11px] text-zinc-500 font-mono">
                          {rm.code} • {rm.mapId} • {rm.players}/{rm.maxPlayers} • {rm.phase}
                        </div>
                      </div>
                      <button
                        onClick={() => void handleJoinCode(rm.code)}
                        className="px-3 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 font-semibold shrink-0"
                      >
                        {t('加入', 'Join')}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
