import React from 'react';
import { Languages } from 'lucide-react';
import { useSettingsStore, type Language } from './store/settingsStore';

export function getLang(): Language {
  return useSettingsStore.getState().language;
}

export function tr(zh: string, en: string): string {
  return useSettingsStore.getState().language === 'zh-CN' ? zh : en;
}

export function useI18n() {
  const lang = useSettingsStore((s) => s.language);
  const updateSettings = useSettingsStore((s) => s.updateSettings);
  const isZh = lang === 'zh-CN';

  return {
    lang,
    isZh,
    setLang: (language: Language) => updateSettings({ language, languageSelected: true }),
    toggleLang: () =>
      updateSettings({
        language: isZh ? 'en-US' : 'zh-CN',
        languageSelected: true,
      }),
    t: <T extends React.ReactNode>(zh: T, en: T): T => (isZh ? zh : en),
  };
}

export function getPresetLabel(lang: Language, id: string, fallbackName: string): string {
  if (lang === 'en-US') return fallbackName;
  switch (id) {
    case 'cs2_cargo_ship':
      return 'CS2 运输船经典对枪';
    case 'cs2_duel_1v1':
      return 'CS2 1v1 枪法单挑';
    case 'cs2_competitive':
      return 'CS2 竞技赛制 (MR12 经济)';
    case 'cs2_sandbox':
      return 'CS2 练习靶场与沙盒';
    case 'valorant_preview':
      return 'Valorant 急停手感预览';
    case 'titanfall2_preview':
      return 'Titanfall 2 滑墙机动预览';
    case 'the_finals_preview':
      return 'The Finals 破坏与团队预览';
    case 'overwatch2_preview':
      return 'Overwatch 2 高速变向预览';
    default:
      return fallbackName;
  }
}

export function getMapLabel(lang: Language, id: string, fallbackName: string): string {
  if (lang === 'en-US') return fallbackName;
  switch (id) {
    case 'aim_redline_duel':
      return '红线对枪靶场 (aim_redline_duel)';
    case 'cargo_ship':
      return '运输船 (cargo_ship)';
    case 'duel_warehouse':
      return '战术仓库 (duel_warehouse)';
    default:
      return fallbackName;
  }
}

export function getModeLabel(lang: Language, mode: string): string {
  if (lang === 'en-US') {
    switch (mode) {
      case 'duel_1v1':
        return '1v1 Duel';
      case 'arena_1v1_ladder':
        return '1v1 Ladder';
      case 'round_elimination':
        return 'Elimination';
      case 'tdm':
        return 'TDM';
      case 'ffa':
        return 'FFA';
      case 'defuse':
        return 'Defuse';
      case 'control':
        return 'Control';
      case 'sandbox':
        return 'Sandbox';
      default:
        return mode;
    }
  }
  switch (mode) {
    case 'duel_1v1':
      return '1v1 回合单挑';
    case 'arena_1v1_ladder':
      return '多场 1v1 车轮战';
    case 'round_elimination':
      return '团队淘汰';
    case 'tdm':
      return '团队死斗';
    case 'ffa':
      return '个人混战';
    case 'defuse':
      return '爆破模式';
    case 'control':
      return '据点争夺';
    case 'sandbox':
      return '自由靶场';
    default:
      return mode;
  }
}

export function getAccelModelLabel(lang: Language, model: string): string {
  if (lang === 'en-US') {
    switch (model) {
      case 'source_quake':
        return 'Source PMove';
      case 'valorant_dual_brake':
        return 'Val Dual Brake';
      case 'instant_arcade':
        return 'OW Instant AD';
      default:
        return model;
    }
  }
  switch (model) {
    case 'source_quake':
      return 'Source 起源惯性';
    case 'valorant_dual_brake':
      return '无畏契约急停';
    case 'instant_arcade':
      return 'OW 即时变向';
    default:
      return model;
  }
}

export function getBotDiffLabel(lang: Language, diff: string): string {
  if (lang === 'en-US') {
    switch (diff) {
      case 'static':
        return 'Static';
      case 'strafe':
        return 'Strafe';
      case 'duel_easy':
        return 'Easy';
      case 'duel_normal':
        return 'Normal';
      case 'duel_hard':
        return 'Hard';
      default:
        return diff;
    }
  }
  switch (diff) {
    case 'static':
      return '站桩靶';
    case 'strafe':
      return '左右急停';
    case 'duel_easy':
      return '简单人机';
    case 'duel_normal':
      return '普通单挑 AI';
    case 'duel_hard':
      return '困难单挑 AI';
    default:
      return diff;
  }
}

export const LanguageToggle: React.FC<{ className?: string }> = ({ className = '' }) => {
  const { isZh, toggleLang } = useI18n();
  return React.createElement(
    'button',
    {
      type: 'button',
      onClick: toggleLang,
      title: isZh ? 'Switch to English' : '切换为简体中文',
      className: `flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-semibold text-zinc-200 ${className}`,
    },
    React.createElement(Languages, { className: 'w-3.5 h-3.5 text-amber-400' }),
    isZh ? '中文 / EN' : 'EN / 中文',
  );
};
