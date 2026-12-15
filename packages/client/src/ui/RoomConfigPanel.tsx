import React, { useMemo, useState } from 'react';
import {
  computeRulesetDiff,
  decodeRulesetShareCode,
  deepClone,
  encodeRulesetShareCode,
  type MatchRuleset,
} from '@duel/core';
import { weaponRegistry } from '@duel/weapons';
import { getPresetById, MAPS, PRESETS } from '@duel/presets';
import { Copy, Download, RotateCcw, Sliders, Upload } from 'lucide-react';
import { getMapLabel, getModeLabel, getPresetLabel, useI18n } from '../i18n';
import { useAppStore } from '../store/appStore';

interface Props {
  ruleset: MatchRuleset;
  canEdit: boolean;
  onChange: (next: MatchRuleset) => void;
  compact?: boolean;
}

type ModuleTab = 'global' | 'movement' | 'arsenal' | 'map';

export const RoomConfigPanel: React.FC<Props> = ({ ruleset, canEdit, onChange, compact }) => {
  const { lang, t } = useI18n();
  const [tab, setTab] = useState<ModuleTab>('global');
  const [expertOpen, setExpertOpen] = useState(false);
  const [shareInput, setShareInput] = useState('');
  const [showShareModal, setShowShareModal] = useState(false);
  const [selectedWeaponEdit, setSelectedWeaponEdit] = useState('cs2_ak47');
  const showToast = useAppStore((s) => s.showToast);

  const basePreset = useMemo(() => {
    const baseId =
      ruleset.global.match.presetBase === 'cs2'
        ? ruleset.id === 'cs2_competitive'
          ? 'cs2_competitive'
          : ruleset.id === 'cs2_sandbox'
            ? 'cs2_sandbox'
            : 'cs2_duel_1v1'
        : `${ruleset.global.match.presetBase}_preview`;
    return getPresetById(baseId);
  }, [ruleset.global.match.presetBase, ruleset.id]);

  const diffPaths = useMemo(() => computeRulesetDiff(basePreset, ruleset), [basePreset, ruleset]);
  const diffSet = useMemo(() => new Set(diffPaths), [diffPaths]);

  const mutate = (fn: (draft: MatchRuleset) => void) => {
    if (!canEdit) return;
    const draft = deepClone(ruleset);
    fn(draft);
    onChange(draft);
  };

  const applyPreset = (presetId: string) => {
    if (!canEdit) return;
    const preset = getPresetById(presetId);
    onChange(deepClone(preset));
    showToast(
      t(
        `已应用预设：${getPresetLabel(lang, preset.id, preset.name)}`,
        `Applied preset: ${preset.name}`,
      ),
    );
  };

  const isDiff = (path: string) => diffSet.has(path);

  const allWeapons = weaponRegistry.listAll();
  const selWeaponDef = weaponRegistry.get(selectedWeaponEdit) ?? allWeapons[0];
  const selWeaponOv = ruleset.arsenal.weapons.weaponOverrides[selectedWeaponEdit] ?? {};

  return (
    <div className="flex flex-col gap-3 text-sm">
      {/* Tier 1: One-Click Preset Cards */}
      {!compact && (
        <div className="bg-zinc-900/80 border border-zinc-800 rounded-xl p-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              {t('第一层 — 流派预设（一键套用）', 'Tier 1 — Archetype Presets (1-Click)')}
            </span>
            <div className="flex items-center gap-2">
              {diffPaths.length > 0 && (
                <span className="px-2 py-0.5 text-xs rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  {t(`${diffPaths.length} 项已修改`, `${diffPaths.length} modified`)}
                </span>
              )}
              {canEdit && (
                <>
                  <button
                    onClick={() => onChange(deepClone(basePreset))}
                    className="flex items-center gap-1 px-2 py-1 text-xs rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
                    title={t('重置为当前预设默认值', 'Reset to Base Preset')}
                  >
                    <RotateCcw className="w-3 h-3" /> {t('重置', 'Reset')}
                  </button>
                  <button
                    onClick={() => setShowShareModal(!showShareModal)}
                    className="flex items-center gap-1 px-2 py-1 text-xs rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
                  >
                    <Copy className="w-3 h-3" /> {t('分享规则码', 'Share Code')}
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
            {PRESETS.map((p) => {
              const active = ruleset.id === p.id;
              const shortLabel = getPresetLabel(lang, p.id, p.name).split(' (')[0];
              return (
                <button
                  key={p.id}
                  disabled={!canEdit}
                  onClick={() => applyPreset(p.id)}
                  className={`text-left p-2 rounded-lg border transition ${
                    active
                      ? 'bg-amber-500/15 border-amber-400 text-amber-200'
                      : 'bg-zinc-950/70 border-zinc-800 hover:border-zinc-600 text-zinc-300'
                  } ${!canEdit ? 'opacity-70 cursor-not-allowed' : ''}`}
                >
                  <div className="font-semibold text-xs truncate">{shortLabel}</div>
                  <div className="text-[10px] text-zinc-400 truncate mt-0.5">
                    {p.global.match.presetBase.toUpperCase()} · {getModeLabel(lang, p.global.match.mode)}
                  </div>
                </button>
              );
            })}
          </div>

          {showShareModal && (
            <div className="mt-3 pt-3 border-t border-zinc-800 flex flex-col sm:flex-row gap-2">
              <button
                onClick={() => {
                  const code = encodeRulesetShareCode(ruleset);
                  navigator.clipboard?.writeText(code).catch(() => {});
                  showToast(t('规则配置分享码已复制到剪贴板！', 'Ruleset share code copied to clipboard!'));
                }}
                className="flex items-center justify-center gap-1.5 px-3 py-1.5 rounded bg-amber-500 text-zinc-950 font-semibold text-xs hover:bg-amber-400"
              >
                <Download className="w-3.5 h-3.5" /> {t('复制分享码', 'Copy Share Code')}
              </button>
              <input
                value={shareInput}
                onChange={(e) => setShareInput(e.target.value)}
                placeholder={t('在此粘贴 DUEL1:... 分享码或 JSON', 'Paste DUEL1:... share code or JSON here')}
                className="flex-1 px-2.5 py-1.5 rounded bg-zinc-950 border border-zinc-700 text-xs text-zinc-200"
              />
              <button
                onClick={() => {
                  try {
                    const parsed = decodeRulesetShareCode(shareInput);
                    onChange(parsed);
                    setShareInput('');
                    showToast(t('规则导入成功！', 'Imported ruleset successfully!'));
                  } catch {
                    showToast(t('无效的规则分享码或 JSON', 'Invalid ruleset share code or JSON'));
                  }
                }}
                className="flex items-center justify-center gap-1.5 px-3 py-1.5 rounded bg-zinc-700 hover:bg-zinc-600 text-xs font-medium"
              >
                <Upload className="w-3.5 h-3.5" /> {t('导入', 'Import')}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Tier 2: Four Module Tabs */}
      <div className="bg-zinc-900/80 border border-zinc-800 rounded-xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between border-b border-zinc-800 px-2 pt-2 gap-1">
          <div className="flex flex-wrap gap-1">
            {(
              [
                ['global', t('1. 全局设置', '1. Global')],
                ['movement', t('2. 移动物理', '2. Movement')],
                ['arsenal', t('3. 武器与技能', '3. Weapons & Abilities')],
                ['map', t('4. 地图与破坏', '4. Map')],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                className={`px-3 py-2 text-xs font-semibold rounded-t-lg border-b-2 transition ${
                  tab === key
                    ? 'border-amber-400 text-amber-300 bg-zinc-800/70'
                    : 'border-transparent text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            onClick={() => setExpertOpen(!expertOpen)}
            className={`mr-1 mb-1 flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium border ${
              expertOpen
                ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                : 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:bg-zinc-700'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />{' '}
            {expertOpen ? t('收起专家参数', 'Hide Expert') : t('专家高级参数', 'Expert Params')}
          </button>
        </div>

        <div className="p-3.5 max-h-[380px] overflow-y-auto space-y-4">
          {tab === 'global' && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <SelectField
                  label={t('对战模式', 'Match Mode')}
                  diff={isDiff('global.match.mode')}
                  disabled={!canEdit}
                  value={ruleset.global.match.mode}
                  options={[
                    ['duel_1v1', t('1v1 回合单挑', '1v1 Duel (Rounds)')],
                    ['arena_1v1_ladder', t('多场 1v1 车轮战', 'Multi-Arena 1v1 Ladder')],
                    ['round_elimination', t('团队回合淘汰', 'Team Elimination')],
                    ['tdm', t('团队死斗', 'Team Deathmatch')],
                    ['ffa', t('个人混战', 'Free For All')],
                    ['sandbox', t('自由练习靶场', 'Practice Sandbox')],
                  ]}
                  onChange={(v) =>
                    mutate((d) => {
                      d.global.match.mode = v as MatchRuleset['global']['match']['mode'];
                    })
                  }
                />
                <SelectField
                  label={t('经济配装系统', 'Economy Mode')}
                  diff={isDiff('global.rules.economyMode')}
                  disabled={!canEdit}
                  value={ruleset.global.rules.economyMode}
                  options={[
                    ['free_loadout', t('免费自由配装（即时）', 'Free Loadout (Instant)')],
                    ['round_economy', t('CS2 回合经济（$800 起始）', 'CS2 Economy ($800 Start)')],
                    ['arena_weapon_cycle', t('竞技轮换武器', 'Arena Weapon Cycle')],
                  ]}
                  onChange={(v) =>
                    mutate((d) => {
                      d.global.rules.economyMode = v as MatchRuleset['global']['rules']['economyMode'];
                    })
                  }
                />
                <SelectField
                  label={t('画面视觉主题包', 'Visual Style Pack')}
                  diff={isDiff('global.visuals.visualPack')}
                  disabled={!canEdit}
                  value={ruleset.global.visuals.visualPack}
                  options={[
                    ['whitebox_pro', t('竞技白膜 (高帧清晰)', 'Whitebox Pro (Competitive)')],
                    ['tactical_pbr', t('战术 PBR (质感材质)', 'Tactical PBR (Textured)')],
                    ['scifi_clean', t('洁净科幻风', 'Sci-Fi Clean')],
                  ]}
                  onChange={(v) =>
                    mutate((d) => {
                      d.global.visuals.visualPack = v as MatchRuleset['global']['visuals']['visualPack'];
                    })
                  }
                />
                <NumberField
                  label={t('获胜分数 / 回合数', 'Win Score / Rounds')}
                  diff={isDiff('global.match.winScore')}
                  disabled={!canEdit}
                  value={ruleset.global.match.winScore}
                  min={1}
                  max={50}
                  step={1}
                  onChange={(v) =>
                    mutate((d) => {
                      d.global.match.winScore = v;
                    })
                  }
                />
                <NumberField
                  label={t('默认视场角 FOV (°)', 'Default FOV (°)')}
                  diff={isDiff('global.visuals.fovDefault')}
                  disabled={!canEdit}
                  value={ruleset.global.visuals.fovDefault}
                  min={70}
                  max={125}
                  step={1}
                  onChange={(v) =>
                    mutate((d) => {
                      d.global.visuals.fovDefault = v;
                    })
                  }
                />
                <NumberField
                  label={t('最大生命值 (HP)', 'Max Health (HP)')}
                  diff={isDiff('global.vitality.maxHealth')}
                  disabled={!canEdit}
                  value={ruleset.global.vitality.maxHealth}
                  min={1}
                  max={500}
                  step={10}
                  onChange={(v) =>
                    mutate((d) => {
                      d.global.vitality.maxHealth = v;
                    })
                  }
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <ToggleField
                  label={t('启用头盔', 'Kevlar Helmet')}
                  diff={isDiff('global.vitality.helmetEnabled')}
                  disabled={!canEdit}
                  checked={ruleset.global.vitality.helmetEnabled}
                  onChange={(v) =>
                    mutate((d) => {
                      d.global.vitality.helmetEnabled = v;
                    })
                  }
                />
                <ToggleField
                  label={t('脱战自动回血', 'Auto Health Regen')}
                  diff={isDiff('global.vitality.autoRegenEnabled')}
                  disabled={!canEdit}
                  checked={ruleset.global.vitality.autoRegenEnabled}
                  onChange={(v) =>
                    mutate((d) => {
                      d.global.vitality.autoRegenEnabled = v;
                    })
                  }
                />
                <ToggleField
                  label={t('命中准星反馈', 'Hitmarkers')}
                  diff={isDiff('global.visuals.hitmarkerEnabled')}
                  disabled={!canEdit}
                  checked={ruleset.global.visuals.hitmarkerEnabled}
                  onChange={(v) =>
                    mutate((d) => {
                      d.global.visuals.hitmarkerEnabled = v;
                    })
                  }
                />
                <ToggleField
                  label={t('守望同款全场录制', 'OW Replay Recording')}
                  diff={isDiff('global.rules.replayRecordingEnabled')}
                  disabled={!canEdit}
                  checked={ruleset.global.rules.replayRecordingEnabled}
                  onChange={(v) =>
                    mutate((d) => {
                      d.global.rules.replayRecordingEnabled = v;
                    })
                  }
                />
              </div>

              {expertOpen && (
                <div className="pt-3 border-t border-zinc-800 grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <SelectField
                    label={t('护甲机制类型', 'Armor System')}
                    diff={isDiff('global.vitality.armorSystem')}
                    disabled={!canEdit}
                    value={ruleset.global.vitality.armorSystem}
                    options={[
                      ['cs_kevlar', t('CS2 防弹衣（护甲穿透率）', 'CS2 Kevlar (Armor Pen)')],
                      ['val_shield', t('瓦罗兰特护盾（66% 吸收）', 'Valorant Shield (66% Absorb)')],
                      ['ow_layered', t('守望先锋分层黄甲', 'OW Layered Armor')],
                      ['none', t('无护甲', 'None')],
                    ]}
                    onChange={(v) =>
                      mutate((d) => {
                        d.global.vitality.armorSystem = v as MatchRuleset['global']['vitality']['armorSystem'];
                      })
                    }
                  />
                  <NumberField
                    label={t('护甲上限', 'Max Armor')}
                    diff={isDiff('global.vitality.maxArmor')}
                    disabled={!canEdit}
                    value={ruleset.global.vitality.maxArmor}
                    min={0}
                    max={500}
                    step={25}
                    onChange={(v) =>
                      mutate((d) => {
                        d.global.vitality.maxArmor = v;
                      })
                    }
                  />
                  <NumberField
                    label={t('开局冻结时间 (秒)', 'Freeze Time (s)')}
                    diff={isDiff('global.match.freezeTimeSec')}
                    disabled={!canEdit}
                    value={ruleset.global.match.freezeTimeSec}
                    min={0}
                    max={20}
                    step={1}
                    onChange={(v) =>
                      mutate((d) => {
                        d.global.match.freezeTimeSec = v;
                      })
                    }
                  />
                  <NumberField
                    label={t('单回合时长 (秒)', 'Round Time (s)')}
                    diff={isDiff('global.match.roundTimeSec')}
                    disabled={!canEdit}
                    value={ruleset.global.match.roundTimeSec}
                    min={15}
                    max={300}
                    step={5}
                    onChange={(v) =>
                      mutate((d) => {
                        d.global.match.roundTimeSec = v;
                      })
                    }
                  />
                  <NumberField
                    label={t('击杀回血量 (吸血)', 'Kill Heal (Vampirism)')}
                    diff={isDiff('global.vitality.killHealAmount')}
                    disabled={!canEdit}
                    value={ruleset.global.vitality.killHealAmount}
                    min={0}
                    max={200}
                    step={10}
                    onChange={(v) =>
                      mutate((d) => {
                        d.global.vitality.killHealAmount = v;
                      })
                    }
                  />
                  <NumberField
                    label={t('延迟补偿最大窗口 (ms)', 'Lag Comp Window (ms)')}
                    diff={isDiff('global.rules.lagCompMaxMs')}
                    disabled={!canEdit}
                    value={ruleset.global.rules.lagCompMaxMs}
                    min={0}
                    max={250}
                    step={10}
                    onChange={(v) =>
                      mutate((d) => {
                        d.global.rules.lagCompMaxMs = v;
                      })
                    }
                  />
                </div>
              )}
            </>
          )}

          {tab === 'movement' && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <SelectField
                  label={t('地面加减速模型', 'Ground Accel Model')}
                  diff={isDiff('movement.ground.accelModel')}
                  disabled={!canEdit}
                  value={ruleset.movement.ground.accelModel}
                  options={[
                    ['source_quake', t('Source 起源 PMove (CS2 / TF2)', 'Source PMove (CS2 / TF2)')],
                    ['valorant_dual_brake', t('无畏契约双段急停', 'Valorant Dual Brake')],
                    ['instant_arcade', t('守望先锋即时 AD 变向', 'Instant AD (Overwatch 2)')],
                  ]}
                  onChange={(v) =>
                    mutate((d) => {
                      d.movement.ground.accelModel = v as MatchRuleset['movement']['ground']['accelModel'];
                    })
                  }
                />
                <NumberField
                  label={t('基础地速 (m/s)', 'Base Ground Speed (m/s)')}
                  diff={isDiff('movement.ground.baseSpeed')}
                  disabled={!canEdit}
                  value={ruleset.movement.ground.baseSpeed}
                  min={2}
                  max={14}
                  step={0.1}
                  onChange={(v) =>
                    mutate((d) => {
                      d.movement.ground.baseSpeed = v;
                    })
                  }
                />
                <NumberField
                  label={t('重力加速度 (m/s²)', 'Gravity (m/s²)')}
                  diff={isDiff('movement.air.gravity')}
                  disabled={!canEdit}
                  value={ruleset.movement.air.gravity}
                  min={4}
                  max={35}
                  step={0.5}
                  onChange={(v) =>
                    mutate((d) => {
                      d.movement.air.gravity = v;
                    })
                  }
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <ToggleField
                  label={t('受击减速 (Tagging)', 'Tagging (Hit Slow)')}
                  diff={isDiff('movement.interaction.taggingEnabled')}
                  disabled={!canEdit}
                  checked={ruleset.movement.interaction.taggingEnabled}
                  onChange={(v) =>
                    mutate((d) => {
                      d.movement.interaction.taggingEnabled = v;
                    })
                  }
                />
                <ToggleField
                  label={t('按住空格自动连跳', 'Auto Bhop')}
                  diff={isDiff('movement.bhop.autoBhop')}
                  disabled={!canEdit}
                  checked={ruleset.movement.bhop.autoBhop}
                  onChange={(v) =>
                    mutate((d) => {
                      d.movement.bhop.autoBhop = v;
                    })
                  }
                />
                <ToggleField
                  label={t('允许滑铲', 'Slide')}
                  diff={isDiff('movement.slide.enabled')}
                  disabled={!canEdit}
                  checked={ruleset.movement.slide.enabled}
                  onChange={(v) =>
                    mutate((d) => {
                      d.movement.slide.enabled = v;
                    })
                  }
                />
                <ToggleField
                  label={t('允许滑墙 (TF2)', 'Wallrun (TF2)')}
                  diff={isDiff('movement.wallrun.enabled')}
                  disabled={!canEdit}
                  checked={ruleset.movement.wallrun.enabled}
                  onChange={(v) =>
                    mutate((d) => {
                      d.movement.wallrun.enabled = v;
                    })
                  }
                />
                <ToggleField
                  label={t('滑铲跳保留动量', 'Slide-Hop Momentum')}
                  diff={isDiff('movement.slide.slideHopEnabled')}
                  disabled={!canEdit}
                  checked={ruleset.movement.slide.slideHopEnabled}
                  onChange={(v) =>
                    mutate((d) => {
                      d.movement.slide.slideHopEnabled = v;
                    })
                  }
                />
                <ToggleField
                  label={t('空中 Lurch / Tap-Strafe', 'Lurch / Tap-Strafe')}
                  diff={isDiff('movement.air.lurchEnabled')}
                  disabled={!canEdit}
                  checked={ruleset.movement.air.lurchEnabled}
                  onChange={(v) =>
                    mutate((d) => {
                      d.movement.air.lurchEnabled = v;
                    })
                  }
                />
                <ToggleField
                  label={t('空中蹲跳缩腿', 'Air Crouch-Jump')}
                  diff={isDiff('movement.crouch.airCrouchJumpEnabled')}
                  disabled={!canEdit}
                  checked={ruleset.movement.crouch.airCrouchJumpEnabled}
                  onChange={(v) =>
                    mutate((d) => {
                      d.movement.crouch.airCrouchJumpEnabled = v;
                    })
                  }
                />
                <ToggleField
                  label={t('启用战术冲刺', 'Sprint')}
                  diff={isDiff('movement.sprint.enabled')}
                  disabled={!canEdit}
                  checked={ruleset.movement.sprint.enabled}
                  onChange={(v) =>
                    mutate((d) => {
                      d.movement.sprint.enabled = v;
                    })
                  }
                />
              </div>

              {expertOpen && (
                <div className="pt-3 border-t border-zinc-800 grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <NumberField
                    label={t('地面加速度 (sv_accelerate)', 'Ground Accel (sv_accelerate)')}
                    diff={isDiff('movement.ground.groundAccel')}
                    disabled={!canEdit}
                    value={ruleset.movement.ground.groundAccel}
                    min={1}
                    max={150}
                    step={0.5}
                    onChange={(v) =>
                      mutate((d) => {
                        d.movement.ground.groundAccel = v;
                      })
                    }
                  />
                  <NumberField
                    label={t('地面摩擦系数 (sv_friction)', 'Ground Friction (sv_friction)')}
                    diff={isDiff('movement.ground.groundFriction')}
                    disabled={!canEdit}
                    value={ruleset.movement.ground.groundFriction}
                    min={0.5}
                    max={25}
                    step={0.2}
                    onChange={(v) =>
                      mutate((d) => {
                        d.movement.ground.groundFriction = v;
                      })
                    }
                  />
                  <NumberField
                    label={t('空中加速度 (sv_airaccelerate)', 'Air Accel (sv_airaccelerate)')}
                    diff={isDiff('movement.air.airAccel')}
                    disabled={!canEdit}
                    value={ruleset.movement.air.airAccel}
                    min={0}
                    max={200}
                    step={1}
                    onChange={(v) =>
                      mutate((d) => {
                        d.movement.air.airAccel = v;
                      })
                    }
                  />
                  <NumberField
                    label={t('连跳超速上限倍率', 'Bhop Speed Cap Mult')}
                    diff={isDiff('movement.bhop.speedCapMultiplier')}
                    disabled={!canEdit}
                    value={ruleset.movement.bhop.speedCapMultiplier}
                    min={1.0}
                    max={5.0}
                    step={0.1}
                    onChange={(v) =>
                      mutate((d) => {
                        d.movement.bhop.speedCapMultiplier = v;
                      })
                    }
                  />
                  <NumberField
                    label={t('额外空中跳跃次数 (二段跳)', 'Extra Air Jumps (Double Jump)')}
                    diff={isDiff('movement.air.extraAirJumps')}
                    disabled={!canEdit}
                    value={ruleset.movement.air.extraAirJumps}
                    min={0}
                    max={3}
                    step={1}
                    onChange={(v) =>
                      mutate((d) => {
                        d.movement.air.extraAirJumps = v;
                      })
                    }
                  />
                  <NumberField
                    label={t('受击减速强度', 'Tagging Strength')}
                    diff={isDiff('movement.interaction.taggingStrength')}
                    disabled={!canEdit}
                    value={ruleset.movement.interaction.taggingStrength}
                    min={0}
                    max={0.85}
                    step={0.05}
                    onChange={(v) =>
                      mutate((d) => {
                        d.movement.interaction.taggingStrength = v;
                      })
                    }
                  />
                </div>
              )}
            </>
          )}

          {tab === 'arsenal' && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <SelectField
                  label={t('备弹规则', 'Ammo Rule')}
                  diff={isDiff('arsenal.gunplay.ammoMode')}
                  disabled={!canEdit}
                  value={ruleset.arsenal.gunplay.ammoMode}
                  options={[
                    ['native', t('原生有限备弹', 'Native (Limited Reserve)')],
                    ['infinite_reserve', t('无限备弹（需换弹）', 'Infinite Reserve')],
                    ['bottomless_mag', t('无限弹匣（免换弹）', 'Bottomless Magazine')],
                  ]}
                  onChange={(v) =>
                    mutate((d) => {
                      d.arsenal.gunplay.ammoMode = v as MatchRuleset['arsenal']['gunplay']['ammoMode'];
                    })
                  }
                />
                <NumberField
                  label={t('移动散布倍率', 'Move Inaccuracy Scale')}
                  diff={isDiff('arsenal.gunplay.moveInaccuracyScale')}
                  disabled={!canEdit}
                  value={ruleset.arsenal.gunplay.moveInaccuracyScale}
                  min={0}
                  max={2}
                  step={0.1}
                  onChange={(v) =>
                    mutate((d) => {
                      d.arsenal.gunplay.moveInaccuracyScale = v;
                    })
                  }
                />
                <NumberField
                  label={t('后坐力倍率', 'Recoil Scale')}
                  diff={isDiff('arsenal.gunplay.recoilScale')}
                  disabled={!canEdit}
                  value={ruleset.arsenal.gunplay.recoilScale}
                  min={0}
                  max={2}
                  step={0.1}
                  onChange={(v) =>
                    mutate((d) => {
                      d.arsenal.gunplay.recoilScale = v;
                    })
                  }
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <ToggleField
                  label={t('仅限爆头伤害', 'Headshot Only')}
                  diff={isDiff('arsenal.gunplay.headshotOnly')}
                  disabled={!canEdit}
                  checked={ruleset.arsenal.gunplay.headshotOnly}
                  onChange={(v) =>
                    mutate((d) => {
                      d.arsenal.gunplay.headshotOnly = v;
                    })
                  }
                />
                <ToggleField
                  label={t('墙体穿透 (Wallbang)', 'Wallbang Penetration')}
                  diff={isDiff('arsenal.gunplay.penetrationEnabled')}
                  disabled={!canEdit}
                  checked={ruleset.arsenal.gunplay.penetrationEnabled}
                  onChange={(v) =>
                    mutate((d) => {
                      d.arsenal.gunplay.penetrationEnabled = v;
                    })
                  }
                />
                <ToggleField
                  label={t('启用投掷物 (闪/烟/雷/火)', 'Throwables Enabled')}
                  diff={isDiff('arsenal.throwables.enabled')}
                  disabled={!canEdit}
                  checked={ruleset.arsenal.throwables.enabled}
                  onChange={(v) =>
                    mutate((d) => {
                      d.arsenal.throwables.enabled = v;
                    })
                  }
                />
                <ToggleField
                  label={t('受击准星上跳 (Aim Punch)', 'Aim Punch')}
                  diff={isDiff('arsenal.gunplay.aimPunchEnabled')}
                  disabled={!canEdit}
                  checked={ruleset.arsenal.gunplay.aimPunchEnabled}
                  onChange={(v) =>
                    mutate((d) => {
                      d.arsenal.gunplay.aimPunchEnabled = v;
                    })
                  }
                />
              </div>

              <div>
                <div className="text-xs font-semibold text-zinc-400 mb-1.5">
                  {t('本局启用武器插件（点击开关）', 'Enabled Weapon Plugins')}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {allWeapons.map((w) => {
                    const enabled = ruleset.arsenal.weapons.enabledWeaponIds.includes(w.id);
                    return (
                      <button
                        key={w.id}
                        disabled={!canEdit}
                        onClick={() =>
                          mutate((d) => {
                            const arr = d.arsenal.weapons.enabledWeaponIds;
                            const idx = arr.indexOf(w.id);
                            if (idx >= 0) arr.splice(idx, 1);
                            else arr.push(w.id);
                          })
                        }
                        className={`px-2 py-1 rounded text-xs border ${
                          enabled
                            ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-200'
                            : 'bg-zinc-950 border-zinc-800 text-zinc-500'
                        }`}
                      >
                        {w.shortName}
                      </button>
                    );
                  })}
                </div>
              </div>

              {expertOpen && selWeaponDef && (
                <div className="pt-3 border-t border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-zinc-300">
                      {t('单把武器独立数值覆盖', 'Per-Weapon Plugin Override')}
                    </span>
                    <select
                      value={selectedWeaponEdit}
                      onChange={(e) => setSelectedWeaponEdit(e.target.value)}
                      className="bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-xs"
                    >
                      {allWeapons.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <NumberField
                      label={t('基础伤害', 'Base Damage')}
                      diff={selWeaponOv.baseDamage !== undefined}
                      disabled={!canEdit}
                      value={selWeaponOv.baseDamage ?? selWeaponDef.damage.baseDamage}
                      min={1}
                      max={500}
                      step={1}
                      onChange={(v) =>
                        mutate((d) => {
                          d.arsenal.weapons.weaponOverrides[selectedWeaponEdit] = {
                            ...selWeaponOv,
                            baseDamage: v,
                          };
                        })
                      }
                    />
                    <NumberField
                      label={t('射速 (RPM)', 'Fire Rate (RPM)')}
                      diff={selWeaponOv.rpm !== undefined}
                      disabled={!canEdit}
                      value={selWeaponOv.rpm ?? selWeaponDef.trigger.rpm}
                      min={20}
                      max={1500}
                      step={10}
                      onChange={(v) =>
                        mutate((d) => {
                          d.arsenal.weapons.weaponOverrides[selectedWeaponEdit] = {
                            ...selWeaponOv,
                            rpm: v,
                          };
                        })
                      }
                    />
                    <NumberField
                      label={t('弹匣容量', 'Magazine Size')}
                      diff={selWeaponOv.magazineSize !== undefined}
                      disabled={!canEdit}
                      value={selWeaponOv.magazineSize ?? selWeaponDef.reload.magazineSize}
                      min={1}
                      max={150}
                      step={1}
                      onChange={(v) =>
                        mutate((d) => {
                          d.arsenal.weapons.weaponOverrides[selectedWeaponEdit] = {
                            ...selWeaponOv,
                            magazineSize: v,
                          };
                        })
                      }
                    />
                    <NumberField
                      label={t('购买价格 ($)', 'Price ($)')}
                      diff={selWeaponOv.price !== undefined}
                      disabled={!canEdit}
                      value={selWeaponOv.price ?? selWeaponDef.price}
                      min={0}
                      max={16000}
                      step={100}
                      onChange={(v) =>
                        mutate((d) => {
                          d.arsenal.weapons.weaponOverrides[selectedWeaponEdit] = {
                            ...selWeaponOv,
                            price: v,
                          };
                        })
                      }
                    />
                  </div>
                </div>
              )}
            </>
          )}

          {tab === 'map' && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <SelectField
                  label={t('当前对战地图', 'Active Arena Map')}
                  diff={isDiff('map.selection.mapId')}
                  disabled={!canEdit}
                  value={ruleset.map.selection.mapId}
                  options={MAPS.map((m) => [
                    m.id,
                    getMapLabel(lang, m.id, `${m.name} (${m.tags.slice(0, 2).join(', ')})`),
                  ])}
                  onChange={(v) =>
                    mutate((d) => {
                      d.map.selection.mapId = v;
                    })
                  }
                />
                <SelectField
                  label={t('场景可破坏等级', 'Destruction Level')}
                  diff={isDiff('map.destruction.level')}
                  disabled={!canEdit}
                  value={ruleset.map.destruction.level}
                  options={[
                    ['off', t('关闭', 'Off')],
                    ['props_only', t('L1 轻型掩体（玻璃 / 木板挡板）', 'L1 Props (Glass / Wood Shutters)')],
                    ['light_walls', t('L1+ 结构墙体破坏', 'L1+ Structural Walls')],
                  ]}
                  onChange={(v) =>
                    mutate((d) => {
                      d.map.destruction.level = v as MatchRuleset['map']['destruction']['level'];
                    })
                  }
                />
                <SelectField
                  label={t('掩体密度层', 'Cover Density Layer')}
                  diff={isDiff('map.layout.coverLayer')}
                  disabled={!canEdit}
                  value={ruleset.map.layout.coverLayer}
                  options={[
                    ['minimal', t('极简（纯拼枪）', 'Minimal (Pure Aim)')],
                    ['standard', t('标准竞技掩体', 'Standard')],
                    ['dense', t('密集（额外立柱遮挡）', 'Dense (Extra Pillars)')],
                  ]}
                  onChange={(v) =>
                    mutate((d) => {
                      d.map.layout.coverLayer = v as MatchRuleset['map']['layout']['coverLayer'];
                    })
                  }
                />
                <NumberField
                  label={t('地图整体缩放倍率', 'Map Scale')}
                  diff={isDiff('map.layout.mapScale')}
                  disabled={!canEdit}
                  value={ruleset.map.layout.mapScale}
                  min={0.8}
                  max={1.5}
                  step={0.05}
                  onChange={(v) =>
                    mutate((d) => {
                      d.map.layout.mapScale = v;
                    })
                  }
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <ToggleField
                  label={t('开启跑酷层板', 'Parkour Layer')}
                  diff={isDiff('map.layout.parkourLayerEnabled')}
                  disabled={!canEdit}
                  checked={ruleset.map.layout.parkourLayerEnabled}
                  onChange={(v) =>
                    mutate((d) => {
                      d.map.layout.parkourLayerEnabled = v;
                    })
                  }
                />
                <ToggleField
                  label={t('地图弹射跳板', 'Jump Pads')}
                  diff={isDiff('map.interactives.mapJumpPadsEnabled')}
                  disabled={!canEdit}
                  checked={ruleset.map.interactives.mapJumpPadsEnabled}
                  onChange={(v) =>
                    mutate((d) => {
                      d.map.interactives.mapJumpPadsEnabled = v;
                    })
                  }
                />
                <ToggleField
                  label={t('子弹可击碎掩体', 'Bullet Destruction')}
                  diff={isDiff('map.destruction.bulletDestruction')}
                  disabled={!canEdit}
                  checked={ruleset.map.destruction.bulletDestruction}
                  onChange={(v) =>
                    mutate((d) => {
                      d.map.destruction.bulletDestruction = v;
                    })
                  }
                />
                <ToggleField
                  label={t('每回合复原破坏状态', 'Reset Each Round')}
                  diff={isDiff('map.destruction.resetEachRound')}
                  disabled={!canEdit}
                  checked={ruleset.map.destruction.resetEachRound}
                  onChange={(v) =>
                    mutate((d) => {
                      d.map.destruction.resetEachRound = v;
                    })
                  }
                />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

function FieldWrapper({
  label,
  diff,
  children,
}: {
  label: string;
  diff?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="flex items-center justify-between text-[11px] font-medium text-zinc-400">
        <span>{label}</span>
        {diff && <span className="w-2 h-2 rounded-full bg-amber-400" title="已相对默认预设修改" />}
      </span>
      {children}
    </label>
  );
}

function SelectField({
  label,
  value,
  options,
  disabled,
  diff,
  onChange,
}: {
  label: string;
  value: string;
  options: Array<[string, string]>;
  disabled?: boolean;
  diff?: boolean;
  onChange: (val: string) => void;
}) {
  return (
    <FieldWrapper label={label} diff={diff}>
      <select
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full bg-zinc-950 border border-zinc-700 rounded-md px-2 py-1.5 text-xs text-zinc-100 disabled:opacity-60"
      >
        {options.map(([v, txt]) => (
          <option key={v} value={v}>
            {txt}
          </option>
        ))}
      </select>
    </FieldWrapper>
  );
}

function NumberField({
  label,
  value,
  min,
  max,
  step,
  disabled,
  diff,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  disabled?: boolean;
  diff?: boolean;
  onChange: (val: number) => void;
}) {
  return (
    <FieldWrapper label={label} diff={diff}>
      <input
        type="number"
        disabled={disabled}
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => {
          const n = parseFloat(e.target.value);
          if (!Number.isNaN(n)) onChange(Math.min(max, Math.max(min, n)));
        }}
        className="w-full bg-zinc-950 border border-zinc-700 rounded-md px-2 py-1.5 text-xs text-zinc-100 disabled:opacity-60"
      />
    </FieldWrapper>
  );
}

function ToggleField({
  label,
  checked,
  disabled,
  diff,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  diff?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`flex items-center justify-between px-2.5 py-2 rounded-lg border text-xs font-medium transition ${
        checked
          ? 'bg-amber-500/15 border-amber-500/40 text-amber-200'
          : 'bg-zinc-950/70 border-zinc-800 text-zinc-400'
      } disabled:opacity-60`}
    >
      <span className="truncate">{label}</span>
      <span className="flex items-center gap-1.5">
        {diff && <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />}
        <span className={`w-2 h-2 rounded-full ${checked ? 'bg-emerald-400' : 'bg-zinc-600'}`} />
      </span>
    </button>
  );
}
