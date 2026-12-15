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
  onClose: () => void;
}

export const BuyMenu: React.FC<Props> = ({ money, armor, hasHelmet, onClose }) => {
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
  const smgs = allWeapons.filter((w) => w.category === 'smg');
  const rifles = allWeapons.filter((w) => w.category === 'rifle' || w.category === 'sniper');

  return (
    <div className="fixed inset-0 z-40 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-4xl bg-zinc-900/95 border border-zinc-700 rounded-2xl p-5 shadow-2xl">
        <div className="flex items-center justify-between mb-4 pb-3 border-b border-zinc-800">
          <div>
            <h2 className="text-lg font-bold tracking-wide text-zinc-100">
              {isEcon ? t('武器购买菜单', 'BUY MENU') : t('自由配装选择器', 'FREE LOADOUT SELECTOR')}
            </h2>
            <p className="text-xs text-zinc-400">
              {t(
                <>
                  点击物品即可装备 · 按 <kbd className="px-1.5 py-0.5 bg-zinc-800 rounded">B</kbd> 或{' '}
                  <kbd className="px-1.5 py-0.5 bg-zinc-800 rounded">Esc</kbd> 返回对局
                </>,
                <>
                  Click an item to equip · Press <kbd className="px-1.5 py-0.5 bg-zinc-800 rounded">B</kbd> or{' '}
                  <kbd className="px-1.5 py-0.5 bg-zinc-800 rounded">Esc</kbd> to return to match
                </>,
              )}
            </p>
          </div>
          <div className="flex items-center gap-4">
            <div className="text-right">
              <div className="text-[10px] uppercase text-zinc-400">
                {t('可用资金', 'Available')}
              </div>
              <div className="text-xl font-bold font-mono text-emerald-400">
                {isEcon ? `$${money}` : t('免费', 'FREE')}
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          {/* Pistols */}
          <div className="space-y-2">
            <div className="text-xs font-bold uppercase text-zinc-400 tracking-wider">
              {t('手枪 (副武器)', 'Pistols')}
            </div>
            {pistols.map((w) => (
              <BuyButton
                key={w.id}
                name={w.name}
                sub={t(
                  `${w.damage.baseDamage} 伤害 · ${w.reload.magazineSize} 发弹匣`,
                  `${w.damage.baseDamage} dmg · ${w.reload.magazineSize} mag`,
                )}
                price={isEcon ? w.price : 0}
                freeLabel={t('免费', 'FREE')}
                affordable={!isEcon || money >= w.price}
                onClick={() => buy(w.id)}
              />
            ))}
          </div>

          {/* SMGs & Snipers */}
          <div className="space-y-2">
            <div className="text-xs font-bold uppercase text-zinc-400 tracking-wider">
              {t('冲锋枪 / 狙击枪', 'SMG / Sniper')}
            </div>
            {[...smgs, ...rifles.filter((r) => r.category === 'sniper')].map((w) => (
              <BuyButton
                key={w.id}
                name={w.name}
                sub={t(
                  `${w.damage.baseDamage} 伤害 · ${w.trigger.rpm} RPM`,
                  `${w.damage.baseDamage} dmg · ${w.trigger.rpm} RPM`,
                )}
                price={isEcon ? w.price : 0}
                freeLabel={t('免费', 'FREE')}
                affordable={!isEcon || money >= w.price}
                onClick={() => buy(w.id)}
              />
            ))}
          </div>

          {/* Rifles */}
          <div className="space-y-2">
            <div className="text-xs font-bold uppercase text-zinc-400 tracking-wider">
              {t('突击步枪', 'Rifles')}
            </div>
            {rifles
              .filter((r) => r.category === 'rifle')
              .map((w) => (
                <BuyButton
                  key={w.id}
                  name={w.name}
                  sub={t(
                    `${w.damage.baseDamage} 伤害 · ${(w.damage.armorPenetration * 100).toFixed(1)}% 穿甲`,
                    `${w.damage.baseDamage} dmg · ${(w.damage.armorPenetration * 100).toFixed(1)}% pen`,
                  )}
                  price={isEcon ? w.price : 0}
                  freeLabel={t('免费', 'FREE')}
                  affordable={!isEcon || money >= w.price}
                  onClick={() => buy(w.id)}
                />
              ))}
          </div>

          {/* Gear & Grenades */}
          <div className="space-y-2">
            <div className="text-xs font-bold uppercase text-zinc-400 tracking-wider">
              {t('护甲与投掷物', 'Gear & Grenades')}
            </div>
            <BuyButton
              name={t('防弹衣 (半甲)', 'Kevlar Vest')}
              sub={t(`当前护甲：${armor}`, `Current Armor: ${armor}`)}
              price={isEcon ? 650 : 0}
              freeLabel={t('免费', 'FREE')}
              affordable={!isEcon || (money >= 650 && armor < 100)}
              onClick={() => buy('kevlar')}
            />
            <BuyButton
              name={t('防弹衣 + 头盔 (全甲)', 'Kevlar + Helmet')}
              sub={
                hasHelmet
                  ? t('头盔已穿戴', 'Helmet Active')
                  : t('防止头部致命穿甲减伤', 'Protects Headshots')
              }
              price={isEcon ? (armor >= 100 && !hasHelmet ? 350 : 1000) : 0}
              freeLabel={t('免费', 'FREE')}
              affordable={!isEcon || money >= (armor >= 100 && !hasHelmet ? 350 : 1000)}
              onClick={() => buy('kevlar_helmet')}
            />
            {ruleset.arsenal.throwables.enabled && (
              <>
                <BuyButton
                  name={t('闪光震撼弹', 'Flashbang')}
                  sub={t('致盲视野内敌人', 'Blinds LOS enemies')}
                  price={isEcon ? ruleset.arsenal.throwables.items.flashbang.price : 0}
                  freeLabel={t('免费', 'FREE')}
                  affordable={!isEcon || money >= ruleset.arsenal.throwables.items.flashbang.price}
                  onClick={() => buy('cs2_flashbang')}
                />
                <BuyButton
                  name={t('体积烟雾弹', 'Smoke Grenade')}
                  sub={t('封锁视野并瞬间扑灭燃烧瓶', 'Blocks vision & puts out fire')}
                  price={isEcon ? ruleset.arsenal.throwables.items.smoke.price : 0}
                  freeLabel={t('免费', 'FREE')}
                  affordable={!isEcon || money >= ruleset.arsenal.throwables.items.smoke.price}
                  onClick={() => buy('cs2_smoke')}
                />
                <BuyButton
                  name={t('高爆手雷 (HE)', 'HE Grenade')}
                  sub={t('范围爆炸伤害 · 驱散烟雾与破墙', 'Blast + breaks cover')}
                  price={isEcon ? ruleset.arsenal.throwables.items.frag.price : 0}
                  freeLabel={t('免费', 'FREE')}
                  affordable={!isEcon || money >= ruleset.arsenal.throwables.items.frag.price}
                  onClick={() => buy('cs2_hegrenade')}
                />
                <BuyButton
                  name={t('燃烧瓶', 'Molotov')}
                  sub={t('区域封锁持续递增灼烧', 'Area denial DoT')}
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
  name,
  sub,
  price,
  freeLabel,
  affordable,
  onClick,
}: {
  name: string;
  sub: string;
  price: number;
  freeLabel: string;
  affordable: boolean;
  onClick: () => void;
}) {
  return (
    <button
      disabled={!affordable}
      onClick={onClick}
      className={`w-full text-left p-2.5 rounded-lg border transition flex items-center justify-between ${
        affordable
          ? 'bg-zinc-950/90 border-zinc-800 hover:border-amber-400 hover:bg-zinc-800/80'
          : 'bg-zinc-950/40 border-zinc-900 opacity-45 cursor-not-allowed'
      }`}
    >
      <div>
        <div className="font-semibold text-xs text-zinc-100">{name}</div>
        <div className="text-[10px] text-zinc-400">{sub}</div>
      </div>
      <div className="font-mono text-xs font-bold text-emerald-400">
        {price > 0 ? `$${price}` : freeLabel}
      </div>
    </button>
  );
}
