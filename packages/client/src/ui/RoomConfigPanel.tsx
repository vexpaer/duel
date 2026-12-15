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
import { useAppStore } from '../store/appStore';

interface Props {
  ruleset: MatchRuleset;
  canEdit: boolean;
  onChange: (next: MatchRuleset) => void;
  compact?: boolean;
}

type ModuleTab = 'global' | 'movement' | 'arsenal' | 'map';

export const RoomConfigPanel: React.FC<Props> = ({ ruleset, canEdit, onChange, compact }) => {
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
    onChange(deepClone(getPresetById(presetId)));
    showToast(`Applied preset: ${getPresetById(presetId).name}`);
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
              Tier 1 — Archetype Presets (1-Click)
            </span>
            <div className="flex items-center gap-2">
              {diffPaths.length > 0 && (
                <span className="px-2 py-0.5 text-xs rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  {diffPaths.length} modified
                </span>
              )}
              {canEdit && (
                <>
                  <button
                    onClick={() => onChange(deepClone(basePreset))}
                    className="flex items-center gap-1 px-2 py-1 text-xs rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
                    title="Reset to Base Preset"
                  >
                    <RotateCcw className="w-3 h-3" /> Reset
                  </button>
                  <button
                    onClick={() => setShowShareModal(!showShareModal)}
                    className="flex items-center gap-1 px-2 py-1 text-xs rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
                  >
                    <Copy className="w-3 h-3" /> Share Code
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
            {PRESETS.map((p) => {
              const active = ruleset.id === p.id;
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
                  <div className="font-semibold text-xs truncate">{p.name.split(' (')[0]}</div>
                  <div className="text-[10px] text-zinc-400 truncate mt-0.5">
                    {p.global.match.presetBase.toUpperCase()} · {p.global.match.mode}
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
                  showToast('Ruleset share code copied to clipboard!');
                }}
                className="flex items-center justify-center gap-1.5 px-3 py-1.5 rounded bg-amber-500 text-zinc-950 font-semibold text-xs hover:bg-amber-400"
              >
                <Download className="w-3.5 h-3.5" /> Copy Share Code
              </button>
              <input
                value={shareInput}
                onChange={(e) => setShareInput(e.target.value)}
                placeholder="Paste DUEL1:... share code or JSON here"
                className="flex-1 px-2.5 py-1.5 rounded bg-zinc-950 border border-zinc-700 text-xs text-zinc-200"
              />
              <button
                onClick={() => {
                  try {
                    const parsed = decodeRulesetShareCode(shareInput);
                    onChange(parsed);
                    setShareInput('');
                    showToast('Imported ruleset successfully!');
                  } catch {
                    showToast('Invalid ruleset share code or JSON');
                  }
                }}
                className="flex items-center justify-center gap-1.5 px-3 py-1.5 rounded bg-zinc-700 hover:bg-zinc-600 text-xs font-medium"
              >
                <Upload className="w-3.5 h-3.5" /> Import
              </button>
            </div>
          )}
        </div>
      )}

      {/* Tier 2: Four Module Tabs */}
      <div className="bg-zinc-900/80 border border-zinc-800 rounded-xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-zinc-800 px-2 pt-2">
          <div className="flex gap-1">
            {(
              [
                ['global', '1. Global'],
                ['movement', '2. Movement'],
                ['arsenal', '3. Weapons & Abilities'],
                ['map', '4. Map'],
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
            <Sliders className="w-3.5 h-3.5" /> {expertOpen ? 'Hide Expert' : 'Expert Params'}
          </button>
        </div>

        <div className="p-3.5 max-h-[380px] overflow-y-auto space-y-4">
          {tab === 'global' && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <SelectField
                  label="Match Mode"
                  diff={isDiff('global.match.mode')}
                  disabled={!canEdit}
                  value={ruleset.global.match.mode}
                  options={[
                    ['duel_1v1', '1v1 Duel (Rounds)'],
                    ['arena_1v1_ladder', 'Multi-Arena 1v1 Ladder'],
                    ['round_elimination', 'Team Elimination'],
                    ['tdm', 'Team Deathmatch'],
                    ['ffa', 'Free For All'],
                    ['sandbox', 'Practice Sandbox'],
                  ]}
                  onChange={(v) =>
                    mutate((d) => {
                      d.global.match.mode = v as MatchRuleset['global']['match']['mode'];
                    })
                  }
                />
                <SelectField
                  label="Economy Mode"
                  diff={isDiff('global.rules.economyMode')}
                  disabled={!canEdit}
                  value={ruleset.global.rules.economyMode}
                  options={[
                    ['free_loadout', 'Free Loadout (Instant)'],
                    ['round_economy', 'CS2 Economy ($800 Start)'],
                    ['arena_weapon_cycle', 'Arena Weapon Cycle'],
                  ]}
                  onChange={(v) =>
                    mutate((d) => {
                      d.global.rules.economyMode = v as MatchRuleset['global']['rules']['economyMode'];
                    })
                  }
                />
                <SelectField
                  label="Visual Style Pack"
                  diff={isDiff('global.visuals.visualPack')}
                  disabled={!canEdit}
                  value={ruleset.global.visuals.visualPack}
                  options={[
                    ['whitebox_pro', 'Whitebox Pro (Competitive)'],
                    ['tactical_pbr', 'Tactical PBR (Textured)'],
                    ['scifi_clean', 'Sci-Fi Clean'],
                  ]}
                  onChange={(v) =>
                    mutate((d) => {
                      d.global.visuals.visualPack = v as MatchRuleset['global']['visuals']['visualPack'];
                    })
                  }
                />
                <NumberField
                  label="Win Score / Rounds"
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
                  label="Default FOV (°)"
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
                  label="Max Health (HP)"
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
                  label="Kevlar Helmet"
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
                  label="Auto Health Regen"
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
                  label="Hitmarkers"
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
                  label="OW Replay Recording"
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
                    label="Armor System"
                    diff={isDiff('global.vitality.armorSystem')}
                    disabled={!canEdit}
                    value={ruleset.global.vitality.armorSystem}
                    options={[
                      ['cs_kevlar', 'CS2 Kevlar (Armor Pen)'],
                      ['val_shield', 'Valorant Shield (66% Absorb)'],
                      ['ow_layered', 'OW Layered Armor'],
                      ['none', 'None'],
                    ]}
                    onChange={(v) =>
                      mutate((d) => {
                        d.global.vitality.armorSystem = v as MatchRuleset['global']['vitality']['armorSystem'];
                      })
                    }
                  />
                  <NumberField
                    label="Max Armor"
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
                    label="Freeze Time (s)"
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
                    label="Round Time (s)"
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
                    label="Kill Heal (Vampirism)"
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
                    label="Lag Comp Window (ms)"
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
                  label="Ground Accel Model"
                  diff={isDiff('movement.ground.accelModel')}
                  disabled={!canEdit}
                  value={ruleset.movement.ground.accelModel}
                  options={[
                    ['source_quake', 'Source PMove (CS2 / TF2)'],
                    ['valorant_dual_brake', 'Valorant Dual Brake'],
                    ['instant_arcade', 'Instant AD (Overwatch 2)'],
                  ]}
                  onChange={(v) =>
                    mutate((d) => {
                      d.movement.ground.accelModel = v as MatchRuleset['movement']['ground']['accelModel'];
                    })
                  }
                />
                <NumberField
                  label="Base Ground Speed (m/s)"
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
                  label="Gravity (m/s²)"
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
                  label="Tagging (Hit Slow)"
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
                  label="Auto Bhop"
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
                  label="Slide"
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
                  label="Wallrun (TF2)"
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
                  label="Slide-Hop Momentum"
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
                  label="Lurch / Tap-Strafe"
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
                  label="Air Crouch-Jump"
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
                  label="Sprint"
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
                    label="Ground Accel (sv_accelerate)"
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
                    label="Ground Friction (sv_friction)"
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
                    label="Air Accel (sv_airaccelerate)"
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
                    label="Bhop Speed Cap Mult"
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
                    label="Extra Air Jumps (Double Jump)"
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
                    label="Tagging Strength"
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
                  label="Ammo Rule"
                  diff={isDiff('arsenal.gunplay.ammoMode')}
                  disabled={!canEdit}
                  value={ruleset.arsenal.gunplay.ammoMode}
                  options={[
                    ['native', 'Native (Limited Reserve)'],
                    ['infinite_reserve', 'Infinite Reserve'],
                    ['bottomless_mag', 'Bottomless Magazine'],
                  ]}
                  onChange={(v) =>
                    mutate((d) => {
                      d.arsenal.gunplay.ammoMode = v as MatchRuleset['arsenal']['gunplay']['ammoMode'];
                    })
                  }
                />
                <NumberField
                  label="Move Inaccuracy Scale"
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
                  label="Recoil Scale"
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
                  label="Headshot Only"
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
                  label="Wallbang Penetration"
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
                  label="Throwables Enabled"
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
                  label="Aim Punch"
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
                  Enabled Weapon Plugins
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
                      Per-Weapon Plugin Override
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
                      label="Base Damage"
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
                      label="Fire Rate (RPM)"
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
                      label="Magazine Size"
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
                      label="Price ($)"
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
                  label="Active Arena Map"
                  diff={isDiff('map.selection.mapId')}
                  disabled={!canEdit}
                  value={ruleset.map.selection.mapId}
                  options={MAPS.map((m) => [m.id, `${m.name} (${m.tags.slice(0, 2).join(', ')})`])}
                  onChange={(v) =>
                    mutate((d) => {
                      d.map.selection.mapId = v;
                    })
                  }
                />
                <SelectField
                  label="Destruction Level"
                  diff={isDiff('map.destruction.level')}
                  disabled={!canEdit}
                  value={ruleset.map.destruction.level}
                  options={[
                    ['off', 'Off'],
                    ['props_only', 'L1 Props (Glass / Wood Shutters)'],
                    ['light_walls', 'L1+ Structural Walls'],
                  ]}
                  onChange={(v) =>
                    mutate((d) => {
                      d.map.destruction.level = v as MatchRuleset['map']['destruction']['level'];
                    })
                  }
                />
                <SelectField
                  label="Cover Density Layer"
                  diff={isDiff('map.layout.coverLayer')}
                  disabled={!canEdit}
                  value={ruleset.map.layout.coverLayer}
                  options={[
                    ['minimal', 'Minimal (Pure Aim)'],
                    ['standard', 'Standard'],
                    ['dense', 'Dense (Extra Pillars)'],
                  ]}
                  onChange={(v) =>
                    mutate((d) => {
                      d.map.layout.coverLayer = v as MatchRuleset['map']['layout']['coverLayer'];
                    })
                  }
                />
                <NumberField
                  label="Map Scale"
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
                  label="Parkour Layer"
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
                  label="Jump Pads"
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
                  label="Bullet Destruction"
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
                  label="Reset Each Round"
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
        {diff && <span className="w-2 h-2 rounded-full bg-amber-400" title="Modified from preset" />}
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
