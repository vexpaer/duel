import React from 'react';
import { weaponRegistry } from '@duel/weapons';
import { X } from 'lucide-react';
import { useAppStore } from '../store/appStore';
import { gameClient } from '../engine/GameClient';

interface Props {
  money: number;
  armor: number;
  hasHelmet: boolean;
  onClose: () => void;
}

export const BuyMenu: React.FC<Props> = ({ money, armor, hasHelmet, onClose }) => {
  const roomState = useAppStore((s) => s.roomState);
  const ruleset = roomState?.ruleset;
  if (!ruleset) return null;

  const isEcon = ruleset.global.rules.economyMode === 'round_economy';
  const enabledIds = new Set(ruleset.arsenal.weapons.enabledWeaponIds);
  const allWeapons = weaponRegistry.listAll().filter((w) => enabledIds.has(w.id) && w.slotCategory !== 'melee');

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
              {isEcon ? 'BUY MENU' : 'FREE LOADOUT SELECTOR'}
            </h2>
            <p className="text-xs text-zinc-400">
              Click an item to equip · Press <kbd className="px-1.5 py-0.5 bg-zinc-800 rounded">B</kbd> or{' '}
              <kbd className="px-1.5 py-0.5 bg-zinc-800 rounded">Esc</kbd> to return to match
            </p>
          </div>
          <div className="flex items-center gap-4">
            <div className="text-right">
              <div className="text-[10px] uppercase text-zinc-400">Available</div>
              <div className="text-xl font-bold font-mono text-emerald-400">
                {isEcon ? `$${money}` : 'FREE'}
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
            <div className="text-xs font-bold uppercase text-zinc-400 tracking-wider">Pistols</div>
            {pistols.map((w) => (
              <BuyButton
                key={w.id}
                name={w.name}
                sub={`${w.damage.baseDamage} dmg · ${w.reload.magazineSize} mag`}
                price={isEcon ? w.price : 0}
                affordable={!isEcon || money >= w.price}
                onClick={() => buy(w.id)}
              />
            ))}
          </div>

          {/* SMGs & Snipers */}
          <div className="space-y-2">
            <div className="text-xs font-bold uppercase text-zinc-400 tracking-wider">SMG / Sniper</div>
            {[...smgs, ...rifles.filter((r) => r.category === 'sniper')].map((w) => (
              <BuyButton
                key={w.id}
                name={w.name}
                sub={`${w.damage.baseDamage} dmg · ${w.trigger.rpm} RPM`}
                price={isEcon ? w.price : 0}
                affordable={!isEcon || money >= w.price}
                onClick={() => buy(w.id)}
              />
            ))}
          </div>

          {/* Rifles */}
          <div className="space-y-2">
            <div className="text-xs font-bold uppercase text-zinc-400 tracking-wider">Rifles</div>
            {rifles
              .filter((r) => r.category === 'rifle')
              .map((w) => (
                <BuyButton
                  key={w.id}
                  name={w.name}
                  sub={`${w.damage.baseDamage} dmg · ${(w.damage.armorPenetration * 100).toFixed(1)}% pen`}
                  price={isEcon ? w.price : 0}
                  affordable={!isEcon || money >= w.price}
                  onClick={() => buy(w.id)}
                />
              ))}
          </div>

          {/* Gear & Grenades */}
          <div className="space-y-2">
            <div className="text-xs font-bold uppercase text-zinc-400 tracking-wider">Gear & Grenades</div>
            <BuyButton
              name="Kevlar Vest"
              sub={`Current Armor: ${armor}`}
              price={isEcon ? 650 : 0}
              affordable={!isEcon || (money >= 650 && armor < 100)}
              onClick={() => buy('kevlar')}
            />
            <BuyButton
              name="Kevlar + Helmet"
              sub={hasHelmet ? 'Helmet Active' : 'Protects Headshots'}
              price={isEcon ? (armor >= 100 && !hasHelmet ? 350 : 1000) : 0}
              affordable={!isEcon || money >= (armor >= 100 && !hasHelmet ? 350 : 1000)}
              onClick={() => buy('kevlar_helmet')}
            />
            {ruleset.arsenal.throwables.enabled && (
              <>
                <BuyButton
                  name="Flashbang"
                  sub="Blinds LOS enemies"
                  price={isEcon ? ruleset.arsenal.throwables.items.flashbang.price : 0}
                  affordable={!isEcon || money >= ruleset.arsenal.throwables.items.flashbang.price}
                  onClick={() => buy('cs2_flashbang')}
                />
                <BuyButton
                  name="Smoke Grenade"
                  sub="Blocks vision & puts out fire"
                  price={isEcon ? ruleset.arsenal.throwables.items.smoke.price : 0}
                  affordable={!isEcon || money >= ruleset.arsenal.throwables.items.smoke.price}
                  onClick={() => buy('cs2_smoke')}
                />
                <BuyButton
                  name="HE Grenade"
                  sub="Blast + breaks cover"
                  price={isEcon ? ruleset.arsenal.throwables.items.frag.price : 0}
                  affordable={!isEcon || money >= ruleset.arsenal.throwables.items.frag.price}
                  onClick={() => buy('cs2_hegrenade')}
                />
                <BuyButton
                  name="Molotov"
                  sub="Area denial DoT"
                  price={isEcon ? ruleset.arsenal.throwables.items.molotov.price : 0}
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
  affordable,
  onClick,
}: {
  name: string;
  sub: string;
  price: number;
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
        {price > 0 ? `$${price}` : 'FREE'}
      </div>
    </button>
  );
}
