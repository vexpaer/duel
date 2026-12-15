import React, { useEffect, useRef, useState } from 'react';
import { Copy, RotateCcw, Upload, X } from 'lucide-react';
import {
  cm360ToSens,
  useSettingsStore,
  type SensGame,
} from '../store/settingsStore';
import { useAppStore } from '../store/appStore';
import { gameClient } from '../engine/GameClient';

export const SettingsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const settings = useSettingsStore();
  const showToast = useAppStore((s) => s.showToast);
  const [tab, setTab] = useState<'mouse' | 'crosshair' | 'visuals' | 'audio' | 'binds'>('mouse');
  const [cfgCode, setCfgCode] = useState('');
  const previewRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const c = previewRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#18181b';
    ctx.fillRect(0, 0, c.width, c.height);
    // Subtle target background
    ctx.strokeStyle = '#27272a';
    ctx.beginPath();
    ctx.arc(c.width / 2, c.height / 2, 28, 0, Math.PI * 2);
    ctx.stroke();

    const ch = settings.crosshair;
    const cx = c.width / 2;
    const cy = c.height / 2;
    const gap = Math.max(0, 4 + ch.gap);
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
  }, [settings.crosshair, tab]);

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-3xl bg-zinc-900 border border-zinc-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-zinc-800">
          <h2 className="text-base font-bold tracking-wide text-zinc-100">
            Client Settings & Sensitivity Converter
          </h2>
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                settings.resetDefaults();
                gameClient.syncSettingsToRenderer();
                showToast('Settings reset to defaults');
              }}
              className="flex items-center gap-1 px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-300"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </button>
            <button onClick={onClose} className="p-1 rounded hover:bg-zinc-800 text-zinc-400">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="flex gap-1 px-4 pt-2 border-b border-zinc-800 bg-zinc-950/40">
          {(
            [
              ['mouse', 'Mouse & cm/360'],
              ['crosshair', 'Crosshair'],
              ['visuals', 'VisualPack & Video'],
              ['audio', 'Audio'],
              ['binds', 'Controls'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`px-3 py-2 text-xs font-semibold border-b-2 transition ${
                tab === id
                  ? 'border-amber-400 text-amber-300'
                  : 'border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="p-5 overflow-y-auto space-y-5 text-sm flex-1">
          {tab === 'mouse' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-zinc-400">Player Nickname</span>
                  <input
                    value={settings.playerName}
                    onChange={(e) => settings.updateSettings({ playerName: e.target.value })}
                    className="bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-zinc-400">Source Game</span>
                  <select
                    value={settings.sensGame}
                    onChange={(e) =>
                      settings.setSensFromGame(e.target.value as SensGame, settings.sensValue)
                    }
                    className="bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                  >
                    <option value="cs2">CS2 / TF2 (0.022°)</option>
                    <option value="valorant">Valorant (0.070°)</option>
                    <option value="overwatch">Overwatch 2 (0.0066°)</option>
                    <option value="the_finals">The Finals</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-zinc-400">Mouse DPI</span>
                  <input
                    type="number"
                    value={settings.dpi}
                    min={100}
                    max={6400}
                    step={50}
                    onChange={(e) =>
                      settings.setSensFromGame(
                        settings.sensGame,
                        settings.sensValue,
                        Number(e.target.value) || 800,
                      )
                    }
                    className="bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-zinc-400">In-Game Sensitivity</span>
                  <input
                    type="number"
                    value={settings.sensValue}
                    min={0.05}
                    max={30}
                    step={0.05}
                    onChange={(e) =>
                      settings.setSensFromGame(settings.sensGame, Number(e.target.value) || 1)
                    }
                    className="bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-zinc-400">True cm / 360°</span>
                  <input
                    type="number"
                    value={settings.cm360}
                    min={3}
                    max={150}
                    step={0.5}
                    onChange={(e) => settings.setCm360(Number(e.target.value) || 30)}
                    className="bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-amber-300 font-semibold"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-zinc-400">Zoom Sensitivity Mult</span>
                  <input
                    type="number"
                    value={settings.zoomSensScale}
                    min={0.2}
                    max={2.0}
                    step={0.01}
                    onChange={(e) =>
                      settings.updateSettings({ zoomSensScale: Number(e.target.value) || 0.8189 })
                    }
                    className="bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                  />
                </label>
              </div>

              <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3">
                <div className="text-xs text-zinc-400 mb-2">
                  Live Cross-Game Equivalents @ {settings.dpi} DPI ({settings.cm360} cm/360)
                </div>
                <div className="grid grid-cols-4 gap-2 text-xs">
                  {(['cs2', 'valorant', 'overwatch', 'the_finals'] as SensGame[]).map((g) => (
                    <div key={g} className="bg-zinc-900 rounded p-2">
                      <div className="text-zinc-500 uppercase text-[10px]">{g}</div>
                      <div className="font-mono font-semibold text-zinc-200">
                        {cm360ToSens(g, settings.cm360, settings.dpi)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'crosshair' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div className="space-y-3">
                <label className="flex items-center justify-between">
                  <span className="text-xs text-zinc-400">Color</span>
                  <input
                    type="color"
                    value={settings.crosshair.color}
                    onChange={(e) => settings.updateCrosshair({ color: e.target.value })}
                    className="w-10 h-7 bg-transparent border-0 cursor-pointer"
                  />
                </label>
                <SliderRow
                  label="Size"
                  value={settings.crosshair.size}
                  min={1}
                  max={16}
                  step={0.5}
                  onChange={(v) => settings.updateCrosshair({ size: v })}
                />
                <SliderRow
                  label="Gap"
                  value={settings.crosshair.gap}
                  min={-5}
                  max={12}
                  step={0.5}
                  onChange={(v) => settings.updateCrosshair({ gap: v })}
                />
                <SliderRow
                  label="Thickness"
                  value={settings.crosshair.thickness}
                  min={1}
                  max={6}
                  step={0.5}
                  onChange={(v) => settings.updateCrosshair({ thickness: v })}
                />
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <CheckChip
                    label="Outline"
                    checked={settings.crosshair.outline}
                    onChange={(v) => settings.updateCrosshair({ outline: v })}
                  />
                  <CheckChip
                    label="Center Dot"
                    checked={settings.crosshair.dot}
                    onChange={(v) => settings.updateCrosshair({ dot: v })}
                  />
                  <CheckChip
                    label="Dynamic Spread"
                    checked={settings.crosshair.dynamicSpread}
                    onChange={(v) => settings.updateCrosshair({ dynamicSpread: v })}
                  />
                  <CheckChip
                    label="CS2 Follow Recoil"
                    checked={settings.crosshair.followRecoil}
                    onChange={(v) => settings.updateCrosshair({ followRecoil: v })}
                  />
                </div>
              </div>
              <div className="flex flex-col items-center justify-center bg-zinc-950 rounded-xl border border-zinc-800 p-4">
                <canvas
                  ref={previewRef}
                  width={200}
                  height={200}
                  className="rounded-lg border border-zinc-800"
                />
                <span className="text-[11px] text-zinc-500 mt-2">Live Crosshair Preview</span>
              </div>
            </div>
          )}

          {tab === 'visuals' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="flex flex-col gap-1">
                  <span className="text-xs text-zinc-400">
                    Local VisualPack Override (Hot-Switchable)
                  </span>
                  <select
                    value={settings.visualPackOverride}
                    onChange={(e) => {
                      settings.updateSettings({
                        visualPackOverride: e.target.value as typeof settings.visualPackOverride,
                      });
                      gameClient.syncSettingsToRenderer();
                    }}
                    className="bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                  >
                    <option value="room_default">Follow Room Setting</option>
                    <option value="whitebox_pro">Whitebox Pro (Max FPS)</option>
                    <option value="tactical_pbr">Tactical PBR (Textured)</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-xs text-zinc-400">Local FOV Override (null = Room)</span>
                  <input
                    type="number"
                    placeholder="Room Default"
                    value={settings.fovOverride ?? ''}
                    min={70}
                    max={125}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      settings.updateSettings({ fovOverride: raw ? Number(raw) : null });
                    }}
                    className="bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-sm"
                  />
                </label>
              </div>

              <SliderRow
                label="Render Resolution Scale"
                value={settings.resolutionScale}
                min={0.5}
                max={1.5}
                step={0.1}
                onChange={(v) => {
                  settings.updateSettings({ resolutionScale: v });
                  gameClient.syncSettingsToRenderer();
                }}
              />

              <div className="grid grid-cols-2 gap-3">
                <CheckChip
                  label="Dynamic Shadows"
                  checked={settings.shadows}
                  onChange={(v) => {
                    settings.updateSettings({ shadows: v });
                    gameClient.syncSettingsToRenderer();
                  }}
                />
                <CheckChip
                  label="CS2 Speed & Counter-Strafe HUD"
                  checked={settings.showMovementHud}
                  onChange={(v) => settings.updateSettings({ showMovementHud: v })}
                />
              </div>
            </div>
          )}

          {tab === 'audio' && (
            <div className="space-y-4">
              <SliderRow
                label="Master Volume"
                value={settings.masterVolume}
                min={0}
                max={1}
                step={0.05}
                onChange={(v) => settings.updateSettings({ masterVolume: v })}
              />
              <SliderRow
                label="Weapon & Explosion SFX"
                value={settings.sfxVolume}
                min={0}
                max={1}
                step={0.05}
                onChange={(v) => settings.updateSettings({ sfxVolume: v })}
              />
              <SliderRow
                label="Footsteps"
                value={settings.footstepVolume}
                min={0}
                max={1}
                step={0.05}
                onChange={(v) => settings.updateSettings({ footstepVolume: v })}
              />
            </div>
          )}

          {tab === 'binds' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="bg-zinc-950 p-2.5 rounded border border-zinc-800 flex justify-between">
                  <span className="text-zinc-400">Move</span>
                  <span className="font-mono text-zinc-200">W A S D</span>
                </div>
                <div className="bg-zinc-950 p-2.5 rounded border border-zinc-800 flex justify-between">
                  <span className="text-zinc-400">Jump / Crouch / Walk</span>
                  <span className="font-mono text-zinc-200">Space / Ctrl / Shift</span>
                </div>
                <div className="bg-zinc-950 p-2.5 rounded border border-zinc-800 flex justify-between">
                  <span className="text-zinc-400">Weapons & Grenades</span>
                  <span className="font-mono text-zinc-200">1 / 2 / 3 / 4..7 / Q</span>
                </div>
                <div className="bg-zinc-950 p-2.5 rounded border border-zinc-800 flex justify-between">
                  <span className="text-zinc-400">Buy / Reload / Score</span>
                  <span className="font-mono text-zinc-200">B / R / Tab</span>
                </div>
              </div>
              <CheckChip
                label="Mouse Wheel Down Jump (Bhop)"
                checked={settings.keybinds.jumpWheelDown}
                onChange={(v) => settings.updateKeybinds({ jumpWheelDown: v })}
              />
            </div>
          )}
        </div>

        {/* Share config footer */}
        <div className="px-5 py-3 border-t border-zinc-800 bg-zinc-950/60 flex flex-col sm:flex-row gap-2 items-center">
          <button
            onClick={() => {
              const code = settings.exportShareCode();
              navigator.clipboard?.writeText(code).catch(() => {});
              showToast('Copied config share code!');
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-xs"
          >
            <Copy className="w-3.5 h-3.5" /> Copy Config Code
          </button>
          <input
            value={cfgCode}
            onChange={(e) => setCfgCode(e.target.value)}
            placeholder="Paste DUELCFG1:... config code"
            className="flex-1 bg-zinc-900 border border-zinc-700 rounded px-2.5 py-1.5 text-xs"
          />
          <button
            onClick={() => {
              if (settings.importShareCode(cfgCode)) {
                setCfgCode('');
                gameClient.syncSettingsToRenderer();
                showToast('Imported config code!');
              } else {
                showToast('Invalid config code');
              }
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-amber-500 text-zinc-950 font-semibold text-xs hover:bg-amber-400"
          >
            <Upload className="w-3.5 h-3.5" /> Apply
          </button>
        </div>
      </div>
    </div>
  );
};

function SliderRow({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="flex flex-col gap-1">
      <div className="flex justify-between text-xs">
        <span className="text-zinc-400">{label}</span>
        <span className="font-mono text-zinc-200">{value}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full accent-amber-400"
      />
    </label>
  );
}

function CheckChip({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className={`px-3 py-2 rounded-lg border text-xs font-medium text-left flex items-center justify-between ${
        checked
          ? 'bg-amber-500/15 border-amber-400/50 text-amber-200'
          : 'bg-zinc-950 border-zinc-800 text-zinc-400'
      }`}
    >
      <span>{label}</span>
      <span className={`w-2 h-2 rounded-full ${checked ? 'bg-emerald-400' : 'bg-zinc-600'}`} />
    </button>
  );
}
