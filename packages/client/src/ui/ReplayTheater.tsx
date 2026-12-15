import React, { useEffect, useState } from 'react';
import { encodeReplayBinary, type ReplayCameraMode, type ReplaySpeed } from '@duel/replay';
import {
  ArrowLeft,
  Camera,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  Film,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Upload,
} from 'lucide-react';
import { gameClient } from '../engine/GameClient';
import { LanguageToggle, useI18n } from '../i18n';
import { useAppStore } from '../store/appStore';

const SPEEDS: ReplaySpeed[] = [0.1, 0.25, 0.5, 1, 1.5, 2, 4];

export const ReplayTheater: React.FC = () => {
  const app = useAppStore();
  const { t } = useI18n();
  const [, setTickRevision] = useState(0);
  const [codeInput, setCodeInput] = useState('');
  const [hudHidden, setHudHidden] = useState(false);
  const [xray, setXray] = useState(false);
  const [tracers, setTracers] = useState(false);
  const [hitboxDebug, setHitboxDebug] = useState(false);

  useEffect(() => {
    const unsub = gameClient.subscribeReplay(() => setTickRevision((x) => x + 1));
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.code === 'KeyZ') {
        e.preventDefault();
        setHudHidden((h) => !h);
        return;
      }
      gameClient.handleReplayKeyDown(e);
    };
    const onKeyUp = (e: KeyboardEvent) => gameClient.handleReplayKeyUp(e);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      unsub();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const player = gameClient.getReplayPlayer();
  const renderer = gameClient.getRenderer();

  // Replay Loader / Browser view when no replay is loaded yet
  if (!player || !app.activeReplay) {
    return (
      <div className="fixed inset-0 z-30 bg-zinc-950/95 flex items-center justify-center p-6">
        <div className="w-full max-w-3xl bg-zinc-900 border border-zinc-800 rounded-2xl p-6 space-y-5 shadow-2xl">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Film className="w-5 h-5 text-sky-400" />
              <h2 className="text-xl font-bold">
                {t('守望先锋同款回放影院', 'Overwatch-Style Replay Theater')}
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <LanguageToggle />
              <button
                onClick={() => {
                  gameClient.disconnect();
                  app.setScreen('menu');
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium"
              >
                <ArrowLeft className="w-4 h-4" /> {t('返回', 'Back')}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Load by Replay Code */}
            <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-2.5">
              <div className="text-xs font-semibold uppercase text-zinc-400">
                {t('通过回放短码加载', 'Load by Replay Code')}
              </div>
              <div className="flex gap-2">
                <input
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value)}
                  placeholder={t('输入 6 位回放短码', 'Enter 6-char replay code')}
                  className="flex-1 bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-2 text-sm uppercase font-mono"
                />
                <button
                  onClick={async () => {
                    const ok = await gameClient.openRemoteReplayCode(codeInput);
                    if (!ok) app.showToast(t('未找到该回放短码', 'Replay code not found'));
                  }}
                  className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-zinc-950 font-bold text-xs"
                >
                  {t('加载', 'Load')}
                </button>
              </div>
            </div>

            {/* Import .duelreplay file */}
            <label className="bg-zinc-950 border border-dashed border-zinc-700 hover:border-sky-400 rounded-xl p-4 flex flex-col items-center justify-center cursor-pointer transition">
              <Upload className="w-5 h-5 text-sky-400 mb-1" />
              <span className="text-xs font-semibold text-zinc-200">
                {t('导入 .duelreplay 本地文件', 'Import .duelreplay File')}
              </span>
              <span className="text-[11px] text-zinc-500">
                {t('点击选择本地二进制录像文件', 'Click to choose a local binary replay')}
              </span>
              <input
                type="file"
                accept=".duelreplay,application/octet-stream"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    const bytes = new Uint8Array(await file.arrayBuffer());
                    await gameClient.openReplayBytes(bytes);
                  } catch {
                    app.showToast(t('解析 .duelreplay 文件失败', 'Failed to decode .duelreplay file'));
                  }
                }}
              />
            </label>
          </div>

          {/* Recent Local / Session Replays */}
          <div className="space-y-2">
            <div className="text-xs font-semibold uppercase text-zinc-400">
              {t(`最近对局回放 (${app.replays.length})`, `Recent Matches (${app.replays.length})`)}
            </div>
            {app.replays.length === 0 ? (
              <div className="text-center py-8 bg-zinc-950/60 border border-zinc-800/80 rounded-xl text-xs text-zinc-500">
                {t(
                  '暂无本地回放记录。进行一局 CS2 单挑，或在暂停菜单中点击「保存并观看守望同款回放」！',
                  'No recorded replays yet. Play a CS2 1v1 Duel or click "Save & Watch OW Replay" in the pause menu!',
                )}
              </div>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {app.replays.map((r) => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between bg-zinc-950 border border-zinc-800 rounded-xl px-4 py-2.5"
                  >
                    <div>
                      <div className="font-semibold text-sm text-zinc-100">
                        {r.mapId}{' '}
                        <span className="ml-2 font-mono text-xs text-sky-400">[{r.replayCode}]</span>
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        {(r.totalTicks / r.tickRate).toFixed(1)}s · {r.tickRate}Hz ·{' '}
                        {new Date(r.createdAt).toLocaleTimeString()}
                      </div>
                    </div>
                    <button
                      onClick={() => {
                        if (r.file) gameClient.openReplay(r.file);
                        else void gameClient.openRemoteReplayCode(r.replayCode);
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-zinc-950 font-bold text-xs"
                    >
                      {t('观看', 'Watch')}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  const interp = player.getInterpolatedState();
  const startT = player.getStartTick();
  const endT = player.getEndTick();
  const curT = player.getCurrentTick();
  const spanT = Math.max(1, endT - startT);
  const camMode = gameClient.replayCam.mode;

  const setCam = (m: ReplayCameraMode) => {
    gameClient.replayCam.setMode(m, interp.players);
    if (m === '1p' || m === 'overhead') {
      gameClient.input.exitLock();
    }
    gameClient.notifyReplayUi();
  };

  if (hudHidden) {
    return (
      <div className="fixed bottom-4 right-4 z-30">
        <button
          onClick={() => setHudHidden(false)}
          className="px-3 py-1.5 rounded-full bg-black/60 text-zinc-300 text-xs flex items-center gap-1.5 border border-zinc-700"
        >
          <Eye className="w-3.5 h-3.5" /> {t('显示回放界面 (Alt+Z)', 'Show Replay UI (Alt+Z)')}
        </button>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 pointer-events-none z-20 flex flex-col justify-between p-4">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="pointer-events-auto flex items-center gap-2 bg-zinc-950/85 border border-zinc-800 rounded-xl px-3 py-2">
          <button
            onClick={() => {
              gameClient.disconnect();
              app.setActiveReplay(null);
              app.setScreen('menu');
            }}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-xs font-medium"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> {t('退出', 'Exit')}
          </button>
          <div className="text-xs px-2 border-l border-zinc-800">
            <span className="font-bold text-sky-400">{t('回放', 'REPLAY')}</span>{' '}
            <span className="text-zinc-300">{app.activeReplay.header.mapId}</span>
            {app.activeReplay.header.replayCode && (
              <span className="ml-2 font-mono text-amber-300">
                [{app.activeReplay.header.replayCode}]
              </span>
            )}
          </div>
          {app.activeReplay.header.replayCode && (
            <button
              onClick={() => {
                navigator.clipboard?.writeText(app.activeReplay!.header.replayCode).catch(() => {});
                app.showToast(t('回放短码已复制！', 'Replay code copied!'));
              }}
              className="p-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
              title={t('复制回放短码', 'Copy Replay Code')}
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={async () => {
              const bytes = await encodeReplayBinary(app.activeReplay!);
              const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/octet-stream' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `duel-${app.activeReplay!.header.replayCode || 'match'}.duelreplay`;
              a.click();
              URL.revokeObjectURL(url);
            }}
            className="flex items-center gap-1 px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-xs"
            title={t('导出 .duelreplay 录像文件', 'Export .duelreplay')}
          >
            <Download className="w-3.5 h-3.5" /> .duelreplay
          </button>
        </div>

        {/* Center Score & Player Roster Strip */}
        <div className="pointer-events-auto flex items-center gap-2 bg-zinc-950/85 border border-zinc-800 rounded-xl px-3 py-1.5">
          {interp.players.map((p) => {
            const selected = gameClient.replayCam.followedPlayerId === p.id;
            return (
              <button
                key={p.id}
                onClick={() => {
                  gameClient.replayCam.followedPlayerId = p.id;
                  gameClient.notifyReplayUi();
                }}
                className={`px-2.5 py-1 rounded-lg text-xs border transition flex items-center gap-2 ${
                  selected
                    ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                    : 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:border-zinc-600'
                } ${!p.alive ? 'opacity-45' : ''}`}
              >
                <span className={p.team === 'T' ? 'text-amber-400 font-bold' : 'text-sky-400 font-bold'}>
                  {p.name}
                </span>
                <span className="font-mono text-[11px]">{Math.ceil(p.hp)}HP</span>
              </button>
            );
          })}
          <div className="px-2 border-l border-zinc-800 font-mono text-sm font-bold">
            <span className="text-amber-400">{interp.frame.scoreT}</span> :{' '}
            <span className="text-sky-400">{interp.frame.scoreCT}</span>
          </div>
        </div>

        {/* Overlay Toggles */}
        <div className="pointer-events-auto flex items-center gap-1.5 bg-zinc-950/85 border border-zinc-800 rounded-xl px-2.5 py-1.5">
          <OverlayToggle
            label={t('X-Ray 透视', 'X-Ray')}
            active={xray}
            onClick={() => {
              const v = !xray;
              setXray(v);
              if (renderer) renderer.xrayEnabled = v;
            }}
          />
          <OverlayToggle
            label={t('弹道轨迹', 'Tracers')}
            active={tracers}
            onClick={() => {
              const v = !tracers;
              setTracers(v);
              if (renderer) renderer.tracersOverlayEnabled = v;
            }}
          />
          <OverlayToggle
            label={t('受击盒 Hitbox', 'Hitboxes')}
            active={hitboxDebug}
            onClick={() => {
              const v = !hitboxDebug;
              setHitboxDebug(v);
              if (renderer) renderer.hitboxDebugEnabled = v;
            }}
          />
          <button
            onClick={() => setHudHidden(true)}
            className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-xs flex items-center gap-1"
            title={t('隐藏回放 HUD (Alt+Z)', 'Hide HUD (Alt+Z)')}
          >
            <EyeOff className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Click viewport for FreeCam / 3P Orbit mouse look */}
      {(camMode === 'freecam' || camMode === '3p') && !gameClient.input.pointerLocked && (
        <div
          onClick={() => gameClient.input.requestLock()}
          className="pointer-events-auto self-center cursor-pointer bg-sky-500/90 hover:bg-sky-400 text-zinc-950 font-bold text-xs px-4 py-1.5 rounded-full shadow"
        >
          {t(
            '点击画面旋转视角 / 自由飞镜 (WASD + Q/E 升降) · Esc 释放鼠标',
            'Click Arena to Orbit / Fly Camera (WASD + Q/E) · Esc to Release',
          )}
        </div>
      )}

      {/* Bottom Timeline & Controls Dock */}
      <div className="pointer-events-auto bg-zinc-950/90 border border-zinc-800 rounded-2xl p-3.5 space-y-3 shadow-2xl">
        {/* Timeline Scrubber + Event Bookmarks */}
        <div className="relative pt-4">
          <div className="absolute top-0 inset-x-0 h-4">
            {app.activeReplay.bookmarks.map((bm, i) => {
              const pct = clamp01((bm.tick - startT) / spanT) * 100;
              const col =
                bm.type === 'headshot'
                  ? 'bg-red-500'
                  : bm.type === 'multikill'
                    ? 'bg-purple-500'
                    : bm.type === 'kill'
                      ? 'bg-amber-400'
                      : bm.type === 'wall_break'
                        ? 'bg-orange-400'
                        : 'bg-sky-400';
              return (
                <button
                  key={`${bm.tick}_${i}`}
                  onClick={() => {
                    player.jumpToBookmark(i);
                    gameClient.notifyReplayUi();
                  }}
                  style={{ left: `${pct}%` }}
                  title={`${bm.label} (${bm.timeSec.toFixed(1)}s)`}
                  className={`absolute -translate-x-1/2 w-2.5 h-3.5 rounded-sm ${col} hover:scale-125 transition`}
                />
              );
            })}
          </div>
          <input
            type="range"
            min={startT}
            max={endT}
            value={curT}
            onChange={(e) => {
              player.seekToTick(Number(e.target.value));
              gameClient.notifyReplayUi();
            }}
            className="w-full accent-sky-400 cursor-pointer"
          />
          <div className="flex justify-between text-[11px] font-mono text-zinc-400">
            <span>
              {player.getCurrentTimeSec().toFixed(2)}s (Tick {curT})
            </span>
            <span>{player.getTotalDurationSec().toFixed(2)}s</span>
          </div>
        </div>

        {/* Transport + Speed + Cameras */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => {
                player.jumpSeconds(-5);
                gameClient.notifyReplayUi();
              }}
              className="px-2 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-xs flex items-center gap-0.5"
            >
              <RotateCcw className="w-3.5 h-3.5" /> 5s
            </button>
            <button
              onClick={() => {
                player.stepTick(-1);
                gameClient.notifyReplayUi();
              }}
              className="p-1.5 rounded bg-zinc-800 hover:bg-zinc-700"
              title={t('后退 1 Tick', '-1 Tick')}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              onClick={() => {
                player.togglePlay();
                gameClient.notifyReplayUi();
              }}
              className="px-4 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-zinc-950 font-bold flex items-center gap-1 text-xs"
            >
              {player.isPlaying() ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              {player.isPlaying() ? t('暂停', 'Pause') : t('播放', 'Play')}
            </button>
            <button
              onClick={() => {
                player.stepTick(1);
                gameClient.notifyReplayUi();
              }}
              className="p-1.5 rounded bg-zinc-800 hover:bg-zinc-700"
              title={t('前进 1 Tick', '+1 Tick')}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              onClick={() => {
                player.jumpSeconds(5);
                gameClient.notifyReplayUi();
              }}
              className="px-2 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-xs flex items-center gap-0.5"
            >
              5s <RotateCw className="w-3.5 h-3.5" />
            </button>

            <div className="ml-2 flex items-center gap-1">
              {SPEEDS.map((sp) => (
                <button
                  key={sp}
                  onClick={() => {
                    player.setSpeed(sp);
                    gameClient.notifyReplayUi();
                  }}
                  className={`px-2 py-1 rounded text-[11px] font-mono ${
                    player.getSpeed() === sp
                      ? 'bg-sky-500/25 border border-sky-400 text-sky-200'
                      : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {sp}x
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Camera className="w-4 h-4 text-zinc-400 mr-1" />
            {(
              [
                ['1p', t('第一人称 1P', '1P POV')],
                ['3p', t('第三人称 3P', '3P Orbit')],
                ['freecam', t('自由飞镜', 'Free Cam')],
                ['overhead', t('上帝俯视', 'Overhead')],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                onClick={() => setCam(m)}
                className={`px-2.5 py-1.5 rounded text-xs font-semibold border ${
                  camMode === m
                    ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                    : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {label}
              </button>
            ))}
            {camMode === 'freecam' && (
              <span className="text-[10px] text-zinc-400 ml-1">
                {t(
                  `Ctrl+1..9 存机位 · 1..9 瞬切（已存 ${gameClient.replayCam.bookmarks.size}）`,
                  `Ctrl+1..9 Save Cam · 1..9 Recall (${gameClient.replayCam.bookmarks.size} saved)`,
                )}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

function OverlayToggle({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`px-2.5 py-1 rounded text-xs font-semibold border ${
        active
          ? 'bg-sky-500/25 border-sky-400 text-sky-200'
          : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
      }`}
    >
      {label}
    </button>
  );
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
