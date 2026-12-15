import React, { useEffect, useRef, useState } from 'react';
import { Shield } from 'lucide-react';
import { gameClient, type HudState } from '../engine/GameClient';
import { getMapLabel, LanguageToggle, useI18n } from '../i18n';
import { useAppStore } from '../store/appStore';
import { useSettingsStore } from '../store/settingsStore';
import { BuyMenu } from './BuyMenu';
import { RoomConfigPanel } from './RoomConfigPanel';

export const CombatHud: React.FC = () => {
  const app = useAppStore();
  const settings = useSettingsStore();
  const { lang, t } = useI18n();
  const [hud, setHud] = useState<HudState | null>(null);
  const crosshairCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastUiSyncRef = useRef(0);

  useEffect(() => {
    return gameClient.subscribeHud((next) => {
      const c = crosshairCanvasRef.current;
      if (c) {
        if (c.width !== window.innerWidth || c.height !== window.innerHeight) {
          c.width = window.innerWidth;
          c.height = window.innerHeight;
        }
        const ctx = c.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, c.width, c.height);
          const ch = useSettingsStore.getState().crosshair;
          const cx =
            c.width / 2 - (ch.followRecoil ? next.aimPunchYawDeg * 9 : 0);
          const cy =
            c.height / 2 - (ch.followRecoil ? next.aimPunchPitchDeg * 9 : 0);

          if (next.alive && next.scopeLevel === 0) {
            const dynGap = ch.dynamicSpread ? next.spreadRad * 420 : 0;
            const gap = Math.max(0, 4 + ch.gap + dynGap);
            const len = ch.size * 2;
            const thick = ch.thickness;

            ctx.globalAlpha = ch.alpha;
            const drawRect = (x: number, y: number, w: number, h: number) => {
              if (ch.outline) {
                ctx.fillStyle = '#000000';
                ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
              }
              ctx.fillStyle = ch.color;
              ctx.fillRect(x, y, w, h);
            };
            drawRect(cx - gap - len, cy - thick / 2, len, thick);
            drawRect(cx + gap, cy - thick / 2, len, thick);
            drawRect(cx - thick / 2, cy - gap - len, thick, len);
            drawRect(cx - thick / 2, cy + gap, thick, len);
            if (ch.dot) {
              drawRect(cx - thick / 2, cy - thick / 2, thick, thick);
            }
            ctx.globalAlpha = 1;
          }

          if (next.hitmarkerAlpha > 0.02) {
            ctx.save();
            ctx.strokeStyle = next.hitmarkerHeadshot ? '#ef4444' : '#ffffff';
            ctx.globalAlpha = next.hitmarkerAlpha;
            ctx.lineWidth = 2;
            const d1 = 6;
            const d2 = 14;
            const mcx = c.width / 2;
            const mcy = c.height / 2;
            ctx.beginPath();
            ctx.moveTo(mcx - d2, mcy - d2);
            ctx.lineTo(mcx - d1, mcy - d1);
            ctx.moveTo(mcx + d2, mcy - d2);
            ctx.lineTo(mcx + d1, mcy - d1);
            ctx.moveTo(mcx - d2, mcy + d2);
            ctx.lineTo(mcx - d1, mcy + d1);
            ctx.moveTo(mcx + d2, mcy + d2);
            ctx.lineTo(mcx + d1, mcy + d1);
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      const now = performance.now();
      if (now - lastUiSyncRef.current >= 32) {
        lastUiSyncRef.current = now;
        setHud(next);
      }
    });
  }, []);

  const ruleset = app.roomState?.ruleset;
  const isHost = app.roomState?.hostPlayerId === app.localPlayerId;
  const anyOverlay = app.buyMenuOpen || app.pauseMenuOpen || app.settingsOpen || app.liveTuningOpen;

  return (
    <div className="fixed inset-0 pointer-events-none select-none z-20">
      {/* Dynamic 144Hz Crosshair + Hitmarker Canvas */}
      <canvas ref={crosshairCanvasRef} className="absolute inset-0 w-full h-full" />

      {/* Sniper Scope Vignette */}
      {hud && hud.alive && hud.scopeLevel > 0 && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_32%,black_34%)]" />
          <div className="absolute inset-x-0 top-1/2 h-[1px] bg-black/85" />
          <div className="absolute inset-y-0 left-1/2 w-[1px] bg-black/85" />
          {!hud.accurateMove && (
            <div className="absolute inset-0 backdrop-blur-[1.5px] pointer-events-none" />
          )}
        </div>
      )}

      {/* Flashbang Whiteout */}
      {hud && hud.flashAlpha > 0.01 && (
        <div
          className="absolute inset-0 bg-white pointer-events-none"
          style={{ opacity: Math.min(0.98, hud.flashAlpha) }}
        />
      )}

      {/* Top Score & Round Timer */}
      {hud && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 flex items-center gap-3 bg-zinc-950/80 border border-zinc-800/90 px-4 py-1.5 rounded-xl shadow-lg">
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400">T</span>
            <span className="text-xl font-black font-mono text-amber-300">{hud.scoreT}</span>
          </div>
          <div className="px-3 border-x border-zinc-800 text-center">
            <div className="text-[10px] uppercase tracking-widest text-zinc-400">
              {hud.phase === 'round_freeze'
                ? t('准备冻结', 'FREEZE')
                : hud.phase === 'warmup'
                  ? t('热身模式', 'WARMUP')
                  : hud.phase === 'post_match'
                    ? t('比赛结束', 'MATCH OVER')
                    : t(`第 ${hud.roundNumber} 回合`, `R${hud.roundNumber}`)}
            </div>
            <div className="text-sm font-bold font-mono text-zinc-100">
              {formatTime(hud.phaseRemainingSec)}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xl font-black font-mono text-sky-300">{hud.scoreCT}</span>
            <span className="text-[10px] font-bold uppercase tracking-wider text-sky-400">CT</span>
          </div>
        </div>
      )}

      {/* Top-Right Killfeed */}
      {hud && hud.killfeed.length > 0 && (
        <div className="absolute top-3 right-4 flex flex-col items-end gap-1.5">
          {hud.killfeed.map((k) => (
            <div
              key={k.id}
              className="flex items-center gap-1.5 bg-zinc-950/85 border border-zinc-800 px-2.5 py-1 rounded text-xs shadow"
            >
              <span className={k.killerTeam === 'T' ? 'text-amber-400 font-semibold' : 'text-sky-400 font-semibold'}>
                {k.killerName}
              </span>
              <span className="text-zinc-400 font-mono text-[11px]">[{k.weaponShort}]</span>
              {k.headshot && <span className="text-red-400 font-bold text-[10px]">{t('爆头', 'HS')}</span>}
              {k.wallbang && <span className="text-orange-300 text-[10px]">{t('穿墙', 'WB')}</span>}
              {k.throughSmoke && <span className="text-zinc-300 text-[10px]">{t('穿烟', 'SMK')}</span>}
              <span className={k.victimTeam === 'T' ? 'text-amber-400 font-semibold' : 'text-sky-400 font-semibold'}>
                {k.victimName}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Optional CS2 Movement Telemetry HUD */}
      {hud && settings.showMovementHud && ruleset?.global.rules.allowMovementHud && (
        <div className="absolute bottom-24 left-1/2 -translate-x-1/2 flex items-center gap-3 bg-zinc-950/70 border border-zinc-800/80 px-3 py-1 rounded-full text-[11px] font-mono">
          <span className="text-zinc-200">{Math.round(hud.speedUnits)} u/s</span>
          <span className="text-zinc-500">({hud.speedMs.toFixed(2)} m/s)</span>
          <span
            className={`font-bold ${
              !hud.onGround
                ? 'text-purple-400'
                : hud.accurateMove
                  ? 'text-emerald-400'
                  : 'text-amber-400'
            }`}
          >
            {!hud.onGround
              ? t('腾空', 'AIR')
              : hud.accurateMove
                ? t('急停精准', 'ACCURATE')
                : t('移动失准', 'MOVING')}
          </span>
        </div>
      )}

      {/* Bottom-Left Vitality & Money */}
      {hud && (
        <div className="absolute bottom-4 left-4 flex items-center gap-4 bg-zinc-950/80 border border-zinc-800/90 px-4 py-2.5 rounded-xl">
          <div>
            <div className="text-[10px] uppercase text-zinc-400">{t('生命值', 'Health')}</div>
            <div
              className={`text-2xl font-black font-mono ${
                hud.hp <= 25 ? 'text-red-400' : 'text-zinc-100'
              }`}
            >
              {Math.ceil(hud.hp)}
            </div>
          </div>
          <div className="border-l border-zinc-800 pl-3 flex items-center gap-1.5">
            <Shield className={`w-4 h-4 ${hud.hasHelmet ? 'text-sky-400' : 'text-zinc-400'}`} />
            <div>
              <div className="text-[10px] uppercase text-zinc-400">
                {hud.hasHelmet ? t('防弹衣+头盔', 'Kevlar+Helm') : t('护甲', 'Armor')}
              </div>
              <div className="text-lg font-bold font-mono text-zinc-200">{Math.ceil(hud.armor)}</div>
            </div>
          </div>
          <div className="border-l border-zinc-800 pl-3">
            <div className="text-[10px] uppercase text-zinc-400">{t('资金', 'Money')}</div>
            <div className="text-lg font-bold font-mono text-emerald-400">${hud.money}</div>
          </div>
        </div>
      )}

      {/* Bottom-Right Weapon, Ammo & Grenades */}
      {hud && (
        <div className="absolute bottom-4 right-4 flex flex-col items-end gap-1.5">
          <div className="flex gap-1.5">
            {[
              { slot: 4, label: t('闪光', 'FLASH'), count: hud.grenades.flashbang },
              { slot: 5, label: t('烟雾', 'SMOKE'), count: hud.grenades.smoke },
              { slot: 3, label: t('高爆', 'HE'), count: hud.grenades.hegrenade },
              { slot: 6, label: t('燃烧', 'MOLY'), count: hud.grenades.molotov },
            ].map((g) => (
              <div
                key={g.slot}
                className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                  hud.activeSlot === g.slot
                    ? 'bg-amber-500/30 border-amber-400 text-amber-200'
                    : g.count > 0
                      ? 'bg-zinc-950/80 border-zinc-700 text-zinc-300'
                      : 'bg-zinc-950/40 border-zinc-900 text-zinc-600'
                }`}
              >
                {g.label} ×{g.count}
              </div>
            ))}
          </div>
          <div className="flex items-center gap-4 bg-zinc-950/80 border border-zinc-800/90 px-4 py-2 rounded-xl">
            <div className="text-right">
              <div className="text-xs font-bold text-zinc-200">{hud.weaponName}</div>
              <div className="text-[10px] text-zinc-400">
                {hud.reloading
                  ? t('正在换弹...', 'RELOADING...')
                  : t('B: 购买 · R: 换弹 · Q: 切枪', 'B: Buy · R: Reload · Q: Switch')}
              </div>
            </div>
            {hud.activeSlot < 2 && (
              <div className="border-l border-zinc-800 pl-3 font-mono">
                <span className="text-2xl font-black text-zinc-100">{hud.magAmmo}</span>
                <span className="text-sm text-zinc-500 ml-1">/ {hud.reserveAmmo}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Click-to-Lock-Mouse Banner when playing without pointer lock */}
      {hud && !hud.pointerLocked && !anyOverlay && hud.phase !== 'post_match' && (
        <div
          onClick={() => gameClient.input.requestLock()}
          className="pointer-events-auto absolute top-20 left-1/2 -translate-x-1/2 cursor-pointer bg-amber-500/95 hover:bg-amber-400 text-zinc-950 font-bold text-xs px-4 py-2 rounded-full shadow-lg"
        >
          {t(
            '点击画面锁定准星瞄准 · Esc 打开菜单 / 调参 · B 打开购买菜单',
            'Click Arena to Lock Mouse & Aim · Esc for Menu · B for Buy Menu',
          )}
        </div>
      )}

      {/* Post-Match Banner */}
      {hud?.phase === 'post_match' && !anyOverlay && (
        <div className="pointer-events-auto fixed inset-0 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-700 rounded-2xl p-6 max-w-md w-full text-center space-y-4">
            <div className="text-xs uppercase tracking-widest text-amber-400 font-bold">
              {t('对局结束', 'Match Complete')}
            </div>
            <div className="text-3xl font-black">
              {hud.scoreT > hud.scoreCT
                ? t('进攻方 (T) 获胜', 'Terrorists Win')
                : hud.scoreCT > hud.scoreT
                  ? t('防守方 (CT) 获胜', 'Counter-Terrorists Win')
                  : t('平局', 'Draw')}
            </div>
            <div className="text-xl font-mono text-zinc-300">
              <span className="text-amber-400">{hud.scoreT}</span> :{' '}
              <span className="text-sky-400">{hud.scoreCT}</span>
            </div>
            <div className="flex flex-col sm:flex-row gap-2 pt-2">
              <button
                onClick={() => gameClient.sendControl({ action: 'save_replay' })}
                className="flex-1 py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-zinc-950 font-bold text-sm"
              >
                {t('观看守望同款回放', 'Watch OW Replay')}
              </button>
              <button
                onClick={() => gameClient.sendControl({ action: 'return_lobby' })}
                className="flex-1 py-2.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 font-semibold text-sm"
              >
                {t('返回房间大厅', 'Back to Lobby')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tab Scoreboard */}
      {hud?.scoreboardHeld && app.roomState && (
        <div className="fixed inset-0 flex items-center justify-center bg-black/50">
          <div className="w-full max-w-2xl bg-zinc-900/95 border border-zinc-700 rounded-xl p-4 shadow-2xl">
            <div className="flex justify-between items-center mb-3 pb-2 border-b border-zinc-800">
              <span className="font-bold text-sm">{app.roomState.roomName}</span>
              <span className="text-xs font-mono text-zinc-400">
                {getMapLabel(lang, app.roomState.ruleset.map.selection.mapId, app.roomState.ruleset.map.selection.mapId)} ·{' '}
                {app.roomState.ruleset.global.rules.tickRate}Hz
              </span>
            </div>
            <table className="w-full text-xs">
              <thead>
                <tr className="text-zinc-400 border-b border-zinc-800 text-left">
                  <th className="py-1.5">{t('玩家', 'Player')}</th>
                  <th>{t('阵营', 'Team')}</th>
                  <th className="text-right">{t('击杀', 'K')}</th>
                  <th className="text-right">{t('死亡', 'D')}</th>
                  <th className="text-right">{t('伤害', 'DMG')}</th>
                  <th className="text-right">$</th>
                  <th className="text-right">{t('延迟', 'Ping')}</th>
                </tr>
              </thead>
              <tbody>
                {app.roomState.roster.map((r) => (
                  <tr key={r.id} className="border-b border-zinc-800/50">
                    <td className="py-2 font-medium text-zinc-100">
                      {r.name} {r.isBot && <span className="text-[10px] text-zinc-500">[BOT]</span>}
                    </td>
                    <td className={r.team === 'T' ? 'text-amber-400 font-bold' : 'text-sky-400 font-bold'}>
                      {r.team}
                    </td>
                    <td className="text-right font-mono">{r.kills}</td>
                    <td className="text-right font-mono">{r.deaths}</td>
                    <td className="text-right font-mono">{Math.round(r.damageDealt)}</td>
                    <td className="text-right font-mono text-emerald-400">${r.money}</td>
                    <td className="text-right font-mono text-zinc-400">{Math.round(r.pingMs)}ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Buy Menu */}
      {app.buyMenuOpen && hud && (
        <div className="pointer-events-auto">
          <BuyMenu
            money={hud.money}
            armor={hud.armor}
            hasHelmet={hud.hasHelmet}
            onClose={() => {
              app.setBuyMenuOpen(false);
              gameClient.input.requestLock();
            }}
          />
        </div>
      )}

      {/* Pause Menu (Esc) */}
      {app.pauseMenuOpen && (
        <div className="pointer-events-auto fixed inset-0 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-zinc-900 border border-zinc-700 rounded-2xl p-6 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-zinc-100">{t('比赛已暂停', 'Match Paused')}</h2>
              <LanguageToggle />
            </div>
            <button
              onClick={() => {
                app.setPauseMenuOpen(false);
                gameClient.input.requestLock();
              }}
              className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold text-sm"
            >
              {t('继续对战', 'Resume Match')}
            </button>
            {isHost && ruleset?.global.rules.allowLiveHostTuning && (
              <button
                onClick={() => app.setLiveTuningOpen(true)}
                className="w-full py-2.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-sm font-medium"
              >
                {t('局内实时调参（四大模块）', 'Live Ruleset Tuning (4 Modules)')}
              </button>
            )}
            <button
              onClick={() => app.setSettingsOpen(true)}
              className="w-full py-2.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 text-sm font-medium"
            >
              {t('灵敏度、准星与画面设置', 'Settings & Crosshair')}
            </button>
            <button
              onClick={() => gameClient.sendControl({ action: 'save_replay' })}
              className="w-full py-2.5 rounded-lg bg-sky-500/20 border border-sky-500/40 hover:bg-sky-500/30 text-sky-200 text-sm font-medium"
            >
              {t('保存并观看守望同款回放', 'Save & Watch OW Replay')}
            </button>
            <button
              onClick={() => gameClient.sendControl({ action: 'return_lobby' })}
              className="w-full py-2.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-sm font-medium"
            >
              {t('返回房间大厅', 'Return to Room Lobby')}
            </button>
            <button
              onClick={() => {
                gameClient.disconnect();
                app.setPauseMenuOpen(false);
                app.setScreen('menu');
              }}
              className="w-full py-2.5 rounded-lg bg-red-500/15 border border-red-500/30 hover:bg-red-500/25 text-red-300 text-sm font-medium"
            >
              {t('退出至主菜单', 'Leave to Main Menu')}
            </button>
          </div>
        </div>
      )}

      {/* Live Host Tuning Modal */}
      {app.liveTuningOpen && ruleset && (
        <div className="pointer-events-auto fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-4xl bg-zinc-900 border border-zinc-700 rounded-2xl p-5 max-h-[90vh] overflow-y-auto space-y-3">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-base">
                {t('房主局内热调参数（四大模块）', 'Live Host Ruleset Hot-Tuning')}
              </h3>
              <button
                onClick={() => app.setLiveTuningOpen(false)}
                className="px-3 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-xs"
              >
                {t('完成', 'Done')}
              </button>
            </div>
            <RoomConfigPanel
              ruleset={ruleset}
              canEdit={isHost}
              compact
              onChange={(next) => gameClient.sendControl({ action: 'update_ruleset', ruleset: next })}
            />
          </div>
        </div>
      )}
    </div>
  );
};

function formatTime(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, '0')}`;
}
