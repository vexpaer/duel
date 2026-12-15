import type {
  IMovementOverride,
  IWorldQuery,
  MatchRuleset,
  PlayerState,
  SimEvent,
  WorldMutation,
} from '@duel/core';

export interface AbilityContext {
  player: PlayerState;
  allPlayers: PlayerState[];
  world: IWorldQuery;
  ruleset: MatchRuleset;
  tick: number;
  dt: number;
  emitEvent: (ev: SimEvent) => void;
  applyMutation: (mut: WorldMutation) => void;
  pushMovementOverride?: (playerId: number, ov: IMovementOverride) => void;
}

export interface IAbilityModule {
  id: string;
  name: string;
  kind: 'throwable' | 'movement' | 'utility' | 'defensive' | 'ultimate';
  cooldownSec: number;
  maxCharges: number;
  canActivate(ctx: AbilityContext): boolean;
  onActivate(ctx: AbilityContext): void;
  onTick?(ctx: AbilityContext): void;
  onInterrupt?(ctx: AbilityContext): void;
  onExpire?(ctx: AbilityContext): void;
}

export class AbilityRegistry {
  private abilities = new Map<string, IAbilityModule>();

  register(mod: IAbilityModule): void {
    this.abilities.set(mod.id, mod);
  }

  get(id: string): IAbilityModule | undefined {
    return this.abilities.get(id);
  }

  listAll(): IAbilityModule[] {
    return Array.from(this.abilities.values());
  }
}

export const abilityRegistry = new AbilityRegistry();
