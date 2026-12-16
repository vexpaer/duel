import React from 'react';
import { weaponRegistry } from '@duel/weapons';
import { X } from 'lucide-react';
import { gameClient } from '../engine/GameClient';
import { useI18n } from '../i18n';
import { useAppStore } from '../store/appStore';

interface Props {
  money: number;
  armor: number;
  hasHelmet: boolean;
  activeWeaponId: string;
  onClose: () => void;
}

export const BuyMenu: React.FC<Props> = ({ money, armor, hasHelmet, activeWeaponId, onClose }) => {
  const { t } = useI18n();
  const roomState = useAppStore((s) => s.roomState);
  const ruleset = roomState?.ruleset;
  if (!ruleset) return null;

  const isEcon = ruleset.global.rules.economyMode === 'round_economy';
  const enabledIds = new Set(ruleset.arsenal.weapons.enabledWeaponIds);
  const allWeapons = weaponRegistry
    .listAll()
    .filter((w) => enabledIds.has(w.id) && w.slotCategory !== 'melee');

  const buy = (itemId: string) => {
    gameClient.sendControl({ action: 'buy_item', itemId });
  };

  const pistols = allWeapons.filter((w) => w.category === 'pistol');
  const midTier = allWeapons.filter((w) => w.category === 'smg' || w.category === 'shotgun');
  const rifles = allWeapons.filter((w) => w.category === 'rifle');
  const snipersSpecial = allWeapons.filter(
    (w) => w.category === 'sniper' || w.category === 'melee_heavy',
  );

  return (
    <div className="fixed inset-0 z-40 bg-black/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-3">
      <div className="w-full max-w-6xl bg-zinc-900/95 border border-zinc-700 rounded-2xl p-4 shadow-2xl max-h-[94vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-3 pb-2.5 border-b border-zinc-800">
          <div>
            <h2 className="text-base font-bold tracking-wide text-zinc-100">
              {isEcon ? t('CS2 全武器购买菜单', 'CS2 BUY MENU') : t('自由配装选择器 (全22武器)', 'FREE LOADOUT SELECTOR')}
            </h2>
            <p className="text-[11px] text-zinc-400">
              {t(
                <>
                  点击武器即可立即装备 · 按 <kbd className="px-1.5 py-0.5 bg-zinc-800 rounded">B</kbd> 或{' '}
                  <kbd className="px-1.5 py-0.5 bg-zinc-800 rounded">Esc</kbd> 返回对局 ·{' '}
                  <kbd className="px-1.5 py-0.5 bg-zinc-800 rounded">F</kbd> 检视 / 右键开镜或拆消音器
                </>,
                <>
                  Click any weapon to equip · Press <kbd className="px-1.5 py-0.5 bg-zinc-800 rounded">B</kbd> or{' '}
                  <kbd className="px-1.5 py-0.5 bg-zinc-800 rounded">Esc</kbd> to return ·{' '}
                  <kbd className="px-1.5 py-0.5 bg-zinc-800 rounded">F</kbd> inspect / RMB scope or silencer
                </>,
              )}
            </p>
          </div>
          <div className="flex items-center gap-4">
            <div className="text-right">
              <div className="text-[10px] uppercase text-zinc-400">
                {t('可用资金', 'Available')}
              </div>
              <div className="text-lg font-bold font-mono text-emerald-400">
                {isEcon ? `$${money}` : t('免费', 'FREE')}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          {/* Col 1: Pistols */}
          <div className="space-y-1">
            <div className="text-[11px] font-bold uppercase text-amber-400 tracking-wider pb-1 border-b border-zinc-800">
              {t('手枪 (副武器)', 'Pistols')}
            </div>
            {pistols.map((w) => (
              <BuyButton
                key={w.id}
                weaponId={w.id}
                active={activeWeaponId === w.id}
                equippedLabel={t('已装备', 'EQUIPPED')}
                name={w.name}
                badge={
                  w.altFire.kind === 'silencer_toggle'
                    ? t('消音', 'SIL')
                    : w.altFire.kind === 'burst_toggle'
                      ? t('连发', 'BRST')
                      : undefined
                }
                sub={t(
                  `${w.damage.baseDamage} 伤 · ${w.reload.magazineSize} 发`,
                  `${w.damage.baseDamage} dmg · ${w.reload.magazineSize} mag`,
                )}
                price={isEcon ? w.price : 0}
                freeLabel={t('免费', 'FREE')}
                affordable={!isEcon || money >= w.price}
                onClick={() => buy(w.id)}
              />
            ))}
          </div>

          {/* Col 2: SMGs & Shotguns */}
          <div className="space-y-1">
            <div className="text-[11px] font-bold uppercase text-sky-400 tracking-wider pb-1 border-b border-zinc-800">
              {t('微型冲锋 / 霰弹', 'SMG & Shotgun')}
            </div>
            {midTier.map((w) => {
              const pellets = w.ballistics.pelletCount ?? 1;
              return (
                <BuyButton
                  key={w.id}
                  weaponId={w.id}
                  active={activeWeaponId === w.id}
                  equippedLabel={t('已装备', 'EQUIPPED')}
                  name={w.name}
                  badge={w.category === 'shotgun' ? t(`${pellets}弹丸`, `${pellets}P`) : `${w.trigger.rpm}RPM`}
                  sub={
                    pellets > 1
                      ? t(
                          `${w.damage.baseDamage}×${pellets} · 逐发装填`,
                          `${w.damage.baseDamage}×${pellets} · shell`,
                        )
                      : t(
                          `${w.damage.baseDamage} 伤 · ${w.reload.magazineSize} 发`,
                          `${w.damage.baseDamage} dmg · ${w.reload.magazineSize} mag`,
                        )
                  }
                  price={isEcon ? w.price : 0}
                  freeLabel={t('免费', 'FREE')}
                  affordable={!isEcon || money >= w.price}
                  onClick={() => buy(w.id)}
                />
              );
            })}
          </div>

          {/* Col 3: Rifles */}
          <div className="space-y-1">
            <div className="text-[11px] font-bold uppercase text-emerald-400 tracking-wider pb-1 border-b border-zinc-800">
              {t('突击步枪', 'Rifles')}
            </div>
            {rifles.map((w) => (
              <BuyButton
                key={w.id}
                weaponId={w.id}
                active={activeWeaponId === w.id}
                equippedLabel={t('已装备', 'EQUIPPED')}
                name={w.name}
                badge={
                  w.altFire.kind === 'ads_zoom'
                    ? t('倍镜', 'OPTIC')
                    : w.altFire.kind === 'silencer_toggle'
                      ? t('消音', 'SIL')
                      : w.altFire.kind === 'burst_toggle'
                        ? t('3连发', '3-RD')
                        : undefined
                }
                sub={t(
                  `${w.damage.baseDamage} 伤 · ${w.trigger.rpm} RPM`,
                  `${w.damage.baseDamage} dmg · ${w.trigger.rpm} RPM`,
                )}
                price={isEcon ? w.price : 0}
                freeLabel={t('免费', 'FREE')}
                affordable={!isEcon || money >= w.price}
                onClick={() => buy(w.id)}
              />
            ))}
          </div>

          {/* Col 4: Snipers & Zeus */}
          <div className="space-y-1">
            <div className="text-[11px] font-bold uppercase text-purple-400 tracking-wider pb-1 border-b border-zinc-800">
              {t('狙击步枪 / 特种', 'Snipers & Special')}
            </div>
            {snipersSpecial.map((w) => (
              <BuyButton
                key={w.id}
                weaponId={w.id}
                active={activeWeaponId === w.id}
                equippedLabel={t('已装备', 'EQUIPPED')}
                name={w.name}
                badge={w.id === 'cs2_zeus' ? t('电击', 'TASER') : t('双倍镜', '2×ZOOM')}
                sub={
                  w.id === 'cs2_zeus'
                    ? t('近距离一击必杀', 'Close 1-shot')
                    : t(
                        `${w.damage.baseDamage} 伤 · ${(w.damage.armorPenetration * 100).toFixed(0)}% 穿甲`,
                        `${w.damage.baseDamage} dmg · ${(w.damage.armorPenetration * 100).toFixed(0)}% pen`,
                      )
                }
                price={isEcon ? w.price : 0}
                freeLabel={t('免费', 'FREE')}
                affordable={!isEcon || money >= w.price}
                onClick={() => buy(w.id)}
              />
            ))}
          </div>

          {/* Col 5: Gear & Grenades */}
          <div className="space-y-1">
            <div className="text-[11px] font-bold uppercase text-orange-400 tracking-wider pb-1 border-b border-zinc-800">
              {t('护甲与投掷物', 'Gear & Grenades')}
            </div>
            <BuyButton
              weaponId="kevlar"
              name={t('防弹衣 (半甲)', 'Kevlar Vest')}
              sub={t(`当前护甲：${armor}`, `Armor: ${armor}`)}
              price={isEcon ? 650 : 0}
              freeLabel={t('免费', 'FREE')}
              affordable={!isEcon || (money >= 650 && armor < 100)}
              onClick={() => buy('kevlar')}
            />
            <BuyButton
              weaponId="kevlar_helmet"
              name={t('全甲 (含头盔)', 'Kevlar + Helmet')}
              sub={hasHelmet ? t('头盔已装备', 'Helmet Active') : t('防爆头减伤', 'Headshot Armor')}
              price={isEcon ? (armor >= 100 && !hasHelmet ? 350 : 1000) : 0}
              freeLabel={t('免费', 'FREE')}
              affordable={!isEcon || money >= (armor >= 100 && !hasHelmet ? 350 : 1000)}
              onClick={() => buy('kevlar_helmet')}
            />
            {ruleset.arsenal.throwables.enabled && (
              <>
                <BuyButton
                  weaponId="cs2_flashbang"
                  name={t('闪光震撼弹', 'Flashbang')}
                  sub={t('左键远投 / 右键轻抛', 'LMB far / RMB short')}
                  price={isEcon ? ruleset.arsenal.throwables.items.flashbang.price : 0}
                  freeLabel={t('免费', 'FREE')}
                  affordable={!isEcon || money >= ruleset.arsenal.throwables.items.flashbang.price}
                  onClick={() => buy('cs2_flashbang')}
                />
                <BuyButton
                  weaponId="cs2_smoke"
                  name={t('体积烟雾弹', 'Smoke Grenade')}
                  sub={t('高爆手雷可震散', 'HE scatters smoke')}
                  price={isEcon ? ruleset.arsenal.throwables.items.smoke.price : 0}
                  freeLabel={t('免费', 'FREE')}
                  affordable={!isEcon || money >= ruleset.arsenal.throwables.items.smoke.price}
                  onClick={() => buy('cs2_smoke')}
                />
                <BuyButton
                  weaponId="cs2_hegrenade"
                  name={t('高爆手雷 (HE)', 'HE Grenade')}
                  sub={t('AOE 爆破 + 破窗破木', 'Blast + break cover')}
                  price={isEcon ? ruleset.arsenal.throwables.items.frag.price : 0}
                  freeLabel={t('免费', 'FREE')}
                  affordable={!isEcon || money >= ruleset.arsenal.throwables.items.frag.price}
                  onClick={() => buy('cs2_hegrenade')}
                />
                <BuyButton
                  weaponId="cs2_molotov"
                  name={t('燃烧瓶', 'Molotov')}
                  sub={t('区域封锁递增灼烧', 'Incendiary denial')}
                  price={isEcon ? ruleset.arsenal.throwables.items.molotov.price : 0}
                  freeLabel={t('免费', 'FREE')}
                  affordable={!isEcon || money >= ruleset.arsenal.throwables.items.molotov.price}
                  onClick={() => buy('cs2_molotov')}
                />
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

function BuyButton({
  weaponId,
  active,
  equippedLabel,
  name,
  badge,
  sub,
  price,
  freeLabel,
  affordable,
  onClick,
}: {
  weaponId: string;
  active?: boolean;
  equippedLabel?: string;
  name: string;
  badge?: string;
  sub: string;
  price: number;
  freeLabel: string;
  affordable: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-weapon-id={weaponId}
      disabled={!affordable}
      onClick={onClick}
      className={`w-full text-left px-2.5 py-1.5 rounded-lg border transition ${
        !affordable
          ? 'bg-zinc-950/35 border-zinc-900 text-zinc-600 cursor-not-allowed'
          : active
            ? 'bg-amber-500/15 border-amber-400 text-zinc-50 ring-1 ring-amber-400/60'
            : 'bg-zinc-950/85 hover:bg-zinc-800 border-zinc-800 hover:border-amber-500/50 text-zinc-100'
      }`}
    >
      <div className="flex items-center justify-between gap-1">
        <span className="font-semibold text-xs truncate">{name}</span>
        <div className="flex items-center gap-1 shrink-0">
          {active && equippedLabel && (
            <span className="text-[9px] px-1 py-0.5 rounded bg-amber-400 text-zinc-950 font-bold">
              {equippedLabel}
            </span>
          )}
          {badge && (
            <span className="text-[9px] px-1 py-0.5 rounded bg-zinc-800 text-amber-300 font-semibold">
              {badge}
            </span>
          )}
          <span className="font-mono text-[11px] font-bold text-emerald-400">
            {price > 0 ? `$${price}` : freeLabel}
          </span>
        </div>
      </div>
      <div className="text-[10px] text-zinc-400 mt-0.5 truncate">{sub}</div>
    </button>
  );
}
