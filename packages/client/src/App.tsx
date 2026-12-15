import React, { useEffect, useRef } from 'react';
import { gameClient } from './engine/GameClient';
import { useAppStore } from './store/appStore';
import { useSettingsStore } from './store/settingsStore';
import { CombatHud } from './ui/CombatHud';
import { LanguageGate } from './ui/LanguageGate';
import { MainMenu } from './ui/MainMenu';
import { ReplayTheater } from './ui/ReplayTheater';
import { RoomLobby } from './ui/RoomLobby';
import { SettingsModal } from './ui/SettingsModal';

export const App: React.FC = () => {
  const app = useAppStore();
  const language = useSettingsStore((s) => s.language);
  const languageSelected = useSettingsStore((s) => s.languageSelected);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    gameClient.attachCanvas(canvas);
    return () => {
      gameClient.detachCanvas();
    };
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
    document.title =
      language === 'zh-CN'
        ? 'DUEL — 多流派网页 FPS 竞技平台'
        : 'DUEL — Multi-Archetype Web FPS Arena';
  }, [language]);

  return (
    <div className="relative w-full h-full overflow-hidden bg-zinc-950 text-zinc-100 select-none">
      {/* Persistent Three.js WebGL Viewport */}
      <canvas ref={canvasRef} className="fixed inset-0 w-full h-full block" />

      {!languageSelected ? (
        <LanguageGate />
      ) : (
        <>
          {app.screen === 'menu' && <MainMenu />}
          {app.screen === 'lobby' && <RoomLobby />}
          {app.screen === 'playing' && <CombatHud />}
          {app.screen === 'replay' && <ReplayTheater />}
        </>
      )}

      {app.settingsOpen && (
        <SettingsModal onClose={() => app.setSettingsOpen(false)} />
      )}

      {app.toast && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-zinc-900/95 border border-amber-500/40 text-xs font-medium text-amber-200 shadow-2xl pointer-events-none">
          {app.toast}
        </div>
      )}
    </div>
  );
};

export default App;
