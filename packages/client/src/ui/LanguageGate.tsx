import React from 'react';
import { Check, Crosshair, Globe } from 'lucide-react';
import { useSettingsStore, type Language } from '../store/settingsStore';

export const LanguageGate: React.FC = () => {
  const { language, updateSettings } = useSettingsStore();

  const selectLanguage = (lang: Language) => {
    updateSettings({ language: lang, languageSelected: true });
  };

  return (
    <div className="fixed inset-0 z-50 bg-zinc-950/95 backdrop-blur-md flex items-center justify-center p-6">
      <div className="w-full max-w-2xl bg-zinc-900/95 border border-zinc-800 rounded-3xl p-8 shadow-2xl space-y-7">
        {/* Brand Header */}
        <div className="text-center space-y-2.5">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/40 text-amber-400 mb-1">
            <Crosshair className="w-7 h-7" />
          </div>
          <h1 className="text-3xl font-black tracking-tight text-zinc-50">
            DUEL
          </h1>
          <div className="flex items-center justify-center gap-2 text-sm font-semibold text-zinc-300">
            <Globe className="w-4 h-4 text-amber-400" />
            <span>选择界面语言 / Select Language</span>
          </div>
          <p className="text-xs text-zinc-500">
            轻量级开源网页 FPS 单挑平台 · Zero-Install Multi-Archetype Web FPS Arena
          </p>
        </div>

        {/* Language Choice Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <button
            type="button"
            onClick={() => selectLanguage('zh-CN')}
            className={`group text-left p-5 rounded-2xl border-2 transition-all bg-zinc-950/90 hover:bg-zinc-900 hover:border-amber-400 ${
              language === 'zh-CN' ? 'border-amber-500/80 shadow-lg shadow-amber-500/10' : 'border-zinc-800'
            }`}
          >
            <div className="flex items-center justify-between">
              <div>
                <div className="text-lg font-black text-zinc-50 group-hover:text-amber-300">
                  简体中文
                </div>
                <div className="text-[11px] font-mono text-zinc-400 mt-0.5">
                  Chinese (Simplified)
                </div>
              </div>
              <span className="w-7 h-7 rounded-full bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400">
                <Check className="w-4 h-4" />
              </span>
            </div>
            <p className="text-xs text-zinc-400 mt-3 leading-relaxed">
              完整中文大厅、四大模块房间参数配置、CS2 实战 HUD 与守望同款回放影院。
            </p>
          </button>

          <button
            type="button"
            onClick={() => selectLanguage('en-US')}
            className={`group text-left p-5 rounded-2xl border-2 transition-all bg-zinc-950/90 hover:bg-zinc-900 hover:border-sky-400 ${
              language === 'en-US' ? 'border-sky-500/80 shadow-lg shadow-sky-500/10' : 'border-zinc-800'
            }`}
          >
            <div className="flex items-center justify-between">
              <div>
                <div className="text-lg font-black text-zinc-50 group-hover:text-sky-300">
                  English
                </div>
                <div className="text-[11px] font-mono text-zinc-400 mt-0.5">
                  English (US)
                </div>
              </div>
              <span className="w-7 h-7 rounded-full bg-sky-500/15 border border-sky-500/40 flex items-center justify-center text-sky-400">
                <Globe className="w-4 h-4" />
              </span>
            </div>
            <p className="text-xs text-zinc-400 mt-3 leading-relaxed">
              Full English Lobby, 4-Module Room Configurator, CS2 Combat HUD &amp; OW-Style Replay Theater.
            </p>
          </button>
        </div>

        <div className="text-center text-[11px] text-zinc-500">
          随时可在顶部栏或设置中一键切换 · Switch anytime from the header or Settings
        </div>
      </div>
    </div>
  );
};
