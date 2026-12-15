import React, { useMemo, useState } from 'react';
import type { TeamId } from '@duel/core';
import type { BotDifficulty, RoomRosterPlayer } from '@duel/net';
import { getPresetById, getMapById } from '@duel/presets';
import {
  Bot,
  Check,
  Copy,
  LogOut,
  Play,
  Plus,
  Send,
  Settings,
  Shield,
  Trash2,
  Users,
} from 'lucide-react';
import { gameClient } from '../engine/GameClient';
import { getBotDiffLabel, getMapLabel, getPresetLabel, LanguageToggle, useI18n } from '../i18n';
import { useAppStore } from '../store/appStore';
import { RoomConfigPanel } from './RoomConfigPanel';

const BOT_DIFFICULTIES: BotDifficulty[] = [
  'static',
  'strafe',
  'duel_easy',
  'duel_normal',
  'duel_hard',
];

export const RoomLobby: React.FC = () => {
  const app = useAppStore();
  const { lang, t } = useI18n();
  const room = app.roomState;
  const [chatInput, setChatInput] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

  const localPlayer = useMemo(
    () => room?.roster.find((p) => p.id === app.localPlayerId) ?? null,
    [room, app.localPlayerId],
  );

  if (!room) {
    return (
      <div className="fixed inset-0 z-20 flex items-center justify-center bg-zinc-950/90">
        <div className="text-sm text-zinc-400">{t('正在连接房间...', 'Connecting to room...')}</div>
      </div>
    );
  }

  const isHost = app.isLocalRoom || room.hostPlayerId === app.localPlayerId;
  const teamT = room.roster.filter((p) => p.team === 'T');
  const teamCT = room.roster.filter((p) => p.team === 'CT');
  const spectators = room.roster.filter((p) => p.team === 'SPECTATOR');
  const bots = room.roster.filter((p) => p.isBot);
  const activePreset = getPresetById(room.ruleset.id);
  const activeMap = getMapById(room.ruleset.map.selection.mapId);

  const copyInvite = async () => {
    const invite = app.isLocalRoom
      ? room.roomCode
      : `${window.location.origin}/?room=${room.roomCode}`;
    try {
      await navigator.clipboard.writeText(invite);
      setCopiedCode(true);
      app.showToast(
        app.isLocalRoom
          ? t(`已复制本地房间号：${room.roomCode}`, `Copied local room code: ${room.roomCode}`)
          : t(`已复制邀请链接：${invite}`, `Copied invite link: ${invite}`),
      );
      setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      app.showToast(t(`房间码：${room.roomCode}`, `Room code: ${room.roomCode}`));
    }
  };

  const handleSwitchTeam = (team: TeamId) => {
    gameClient.sendControl({ action: 'switch_team', team });
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed) return;
    gameClient.sendControl({ action: 'chat', text: trimmed });
    setChatInput('');
  };

  const renderRosterRow = (p: RoomRosterPlayer) => {
    const isMe = p.id === app.localPlayerId;
    const isRoomHost = p.id === room.hostPlayerId;
    return (
      <div
        key={p.id}
        className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs ${
          isMe
            ? 'bg-zinc-800/90 border-amber-500/40'
            : 'bg-zinc-950/70 border-zinc-800/90'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {p.isBot && <Bot className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
          <span className="font-medium truncate text-zinc-100">
            {p.name}
            {isMe ? t(' (你)', ' (You)') : ''}
          </span>
          {isRoomHost && (
            <span className="px-1.5 py-0.5 text-[10px] font-semibold uppercase rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
              {t('房主', 'Host')}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] text-zinc-500 font-mono">
            {p.isBot ? 'BOT' : `${p.pingMs}ms`}
          </span>
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${
              p.ready || p.isBot
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'bg-zinc-800 text-zinc-400'
            }`}
          >
            {p.ready || p.isBot ? t('已就绪', 'Ready') : t('等待中', 'Wait')}
          </span>
          {isHost && p.isBot && (
            <button
              onClick={() =>
                gameClient.sendControl({ action: 'remove_bot', playerId: p.id })
              }
              title={t('移除人机', 'Remove bot')}
              className="p-1 rounded hover:bg-red-500/20 text-zinc-400 hover:text-red-300"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-20 bg-zinc-950/90 backdrop-blur-md flex flex-col overflow-hidden">
      {/* Top Bar */}
      <header className="shrink-0 border-b border-zinc-800 bg-zinc-900/90 px-5 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            onClick={() => {
              gameClient.disconnect();
              app.setScreen('menu');
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200"
          >
            <LogOut className="w-3.5 h-3.5" /> {t('离开房间', 'Leave')}
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold text-zinc-100">{room.roomName}</h1>
              <span
                className={`px-2 py-0.5 text-[10px] font-semibold uppercase rounded-full border ${
                  app.isLocalRoom
                    ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                    : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                }`}
              >
                {app.isLocalRoom ? t('本地回环', 'Local Loopback') : t('Cloudflare 边缘房', 'Cloudflare Edge Room')}
              </span>
            </div>
            <div className="text-[11px] text-zinc-400 flex items-center gap-2 mt-0.5">
              <span>
                {t('预设', 'Preset')}: {getPresetLabel(lang, room.ruleset.id, activePreset.name || room.ruleset.name)}
              </span>
              <span>•</span>
              <span>
                {t('地图', 'Map')}: {getMapLabel(lang, room.ruleset.map.selection.mapId, activeMap.name)}
              </span>
              <span>•</span>
              <span>{room.ruleset.global.rules.tickRate}Hz</span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <LanguageToggle />

          <button
            onClick={copyInvite}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-mono text-amber-300"
          >
            {copiedCode ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            {t(`房间码: ${room.roomCode}`, `Code: ${room.roomCode}`)}
          </button>

          <button
            onClick={() => app.setSettingsOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs font-medium text-zinc-200"
          >
            <Settings className="w-3.5 h-3.5" /> {t('设置', 'Settings')}
          </button>

          {!app.isLocalRoom && (
            <button
              onClick={() =>
                gameClient.sendControl({
                  action: 'set_ready',
                  ready: !(localPlayer?.ready ?? false),
                })
              }
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                localPlayer?.ready
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : 'bg-zinc-800 text-zinc-200 border-zinc-700 hover:bg-zinc-700'
              }`}
            >
              {localPlayer?.ready ? t('已准备 ✓', 'Ready ✓') : t('点击准备', 'Set Ready')}
            </button>
          )}

          <button
            disabled={!isHost}
            onClick={() => gameClient.sendControl({ action: 'start_match' })}
            className="flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed text-zinc-950 font-bold text-xs shadow-lg shadow-amber-500/20"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            {isHost ? t('开始对局', 'Start Match') : t('等待房主', 'Waiting Host')}
          </button>
        </div>
      </header>

      {/* Main Split Content */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-4 p-4 overflow-y-auto lg:overflow-hidden">
        {/* Left: Teams, Bots & Chat */}
        <aside className="lg:col-span-4 flex flex-col gap-4 min-h-0">
          {/* Teams Card */}
          <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-300">
                <Users className="w-4 h-4 text-amber-400" />
                {t('房间玩家', 'Players')} ({room.roster.length}/{room.ruleset.global.match.maxPlayers})
              </div>
              <button
                onClick={() => handleSwitchTeam('SPECTATOR')}
                className="text-[11px] px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
              >
                {t(`观战 (${spectators.length})`, `Spectate (${spectators.length})`)}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Team T */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase text-amber-400">
                    {t('进攻方 (T)', 'Attackers (T)')}
                  </span>
                  <button
                    onClick={() => handleSwitchTeam('T')}
                    className="text-[10px] px-2 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30"
                  >
                    {t('加入 T', 'Join T')}
                  </button>
                </div>
                <div className="space-y-1.5">
                  {teamT.length === 0 ? (
                    <div className="text-[11px] text-zinc-600 px-2 py-2 border border-dashed border-zinc-800 rounded-lg text-center">
                      {t('空位', 'Empty')}
                    </div>
                  ) : (
                    teamT.map(renderRosterRow)
                  )}
                </div>
              </div>

              {/* Team CT */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase text-sky-400">
                    {t('防守方 (CT)', 'Defenders (CT)')}
                  </span>
                  <button
                    onClick={() => handleSwitchTeam('CT')}
                    className="text-[10px] px-2 py-0.5 rounded bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 border border-sky-500/30"
                  >
                    {t('加入 CT', 'Join CT')}
                  </button>
                </div>
                <div className="space-y-1.5">
                  {teamCT.length === 0 ? (
                    <div className="text-[11px] text-zinc-600 px-2 py-2 border border-dashed border-zinc-800 rounded-lg text-center">
                      {t('空位', 'Empty')}
                    </div>
                  ) : (
                    teamCT.map(renderRosterRow)
                  )}
                </div>
              </div>
            </div>

            {spectators.length > 0 && (
              <div className="pt-2 border-t border-zinc-800/80 space-y-1">
                <div className="text-[10px] font-semibold uppercase text-zinc-500">
                  {t('观战席', 'Spectators')}
                </div>
                <div className="space-y-1">{spectators.map(renderRosterRow)}</div>
              </div>
            )}
          </div>

          {/* Bot Controls */}
          <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-zinc-300">
                <Bot className="w-4 h-4 text-sky-400" />
                {t(`练习人机 (${bots.length})`, `Practice Bots (${bots.length})`)}
              </div>
              <span className="text-[11px] text-zinc-500 flex items-center gap-1">
                <Shield className="w-3 h-3" /> {isHost ? t('房主控制', 'Host Control') : t('仅房主可调', 'Host Only')}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                disabled={!isHost}
                value={room.botDifficulty}
                onChange={(e) =>
                  gameClient.sendControl({
                    action: 'set_bot_difficulty',
                    difficulty: e.target.value as BotDifficulty,
                  })
                }
                className="flex-1 min-w-[140px] bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 disabled:opacity-50"
              >
                {BOT_DIFFICULTIES.map((d) => (
                  <option key={d} value={d}>
                    {getBotDiffLabel(lang, d)}
                  </option>
                ))}
              </select>

              <button
                disabled={!isHost}
                onClick={() =>
                  gameClient.sendControl({
                    action: 'add_bot',
                    team: localPlayer?.team === 'CT' ? 'T' : 'CT',
                    difficulty: room.botDifficulty,
                  })
                }
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/30 text-sky-300 text-xs font-medium disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" /> {t('添加人机', 'Add Bot')}
              </button>

              {bots.length > 0 && (
                <button
                  disabled={!isHost}
                  onClick={() => gameClient.sendControl({ action: 'remove_bot' })}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs disabled:opacity-40"
                >
                  <Trash2 className="w-3.5 h-3.5" /> {t('移除人机', 'Pop Bot')}
                </button>
              )}
            </div>
          </div>

          {/* Room Chat */}
          <div className="flex-1 min-h-[160px] bg-zinc-900/90 border border-zinc-800 rounded-2xl p-4 flex flex-col">
            <div className="text-xs font-bold uppercase tracking-wider text-zinc-400 mb-2">
              {t('房间日志与聊天', 'Room Log & Chat')}
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-1 text-xs">
              {room.chat.length === 0 ? (
                <div className="text-zinc-600 italic">
                  {t(
                    '在右侧配置好四大核心模块参数，然后点击「开始对局」。',
                    'Configure the 4 room modules on the right, then press Start Match.',
                  )}
                </div>
              ) : (
                room.chat.map((msg, idx) => (
                  <div key={`${msg.ts}-${idx}`} className="leading-relaxed">
                    <span className="font-semibold text-amber-300">{msg.sender}: </span>
                    <span className="text-zinc-300">{msg.text}</span>
                  </div>
                ))
              )}
            </div>
            <form onSubmit={handleSendChat} className="mt-2.5 flex gap-2">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder={t('输入聊天消息...', 'Type chat message...')}
                className="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-amber-500/50"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        </aside>

        {/* Right: Full 4-Module Room Configurator */}
        <section className="lg:col-span-8 min-h-0 bg-zinc-900/90 border border-zinc-800 rounded-2xl p-4 overflow-y-auto">
          <RoomConfigPanel
            ruleset={room.ruleset}
            canEdit={isHost}
            onChange={(next) =>
              gameClient.sendControl({ action: 'update_ruleset', ruleset: next })
            }
          />
        </section>
      </div>
    </div>
  );
};
