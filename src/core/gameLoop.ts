import { clampDt, stepSimulation } from './simulation';
import type { GameState, InputState } from './types';
import { stepPlayerMovementAndLooting } from '../systems/shelter';
import { stepCombat } from '../systems/combat';
import type { CombatEvents } from './types';

export function stepWorld(
  state: GameState,
  rawDt: number,
  input: InputState,
): CombatEvents {
  const realDt = clampDt(rawDt);
  const emptyEvents: CombatEvents = {
    firedWeapon: null,
    gateBanged: false,
    gateBreached: false,
    turretFired: false,
    zombieKilled: false,
    hitPlayer: false,
  };
  if (realDt <= 0) return emptyEvents;

  const isFf = state.fastForward && (state.phase === 'prep' || state.phase === 'closed');
  const steps = isFf ? 8 : 1;

  for (let i = 0; i < steps; i++) {
    stepSimulation(state, realDt, input, false);
    stepPlayerMovementAndLooting(state, realDt, input);
    const ev = stepCombat(state, realDt, input);
    if (ev.firedWeapon) emptyEvents.firedWeapon = ev.firedWeapon;
    if (ev.gateBanged) emptyEvents.gateBanged = true;
    if (ev.gateBreached) emptyEvents.gateBreached = true;
    if (ev.turretFired) emptyEvents.turretFired = true;
    if (ev.zombieKilled) emptyEvents.zombieKilled = true;
    if (ev.hitPlayer) emptyEvents.hitPlayer = true;

    if (!state.fastForward || (state.phase !== 'prep' && state.phase !== 'closed')) {
      break;
    }
  }
  return emptyEvents;
}
