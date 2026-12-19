import { describe, expect, it } from 'vitest';
import { ZOMBIE_TYPES } from '../src/core/constants';
import {
  computeDaylightState,
  enterClosedPhase,
  startWindowPhase,
  stepSimulation,
} from '../src/core/simulation';
import { createInitialState, deserializeState, serializeState } from '../src/core/state';
import type { InputState, Zombie } from '../src/core/types';
import { createRaider, stepCombat } from '../src/systems/combat';
import {
  setWeatherTest,
  stepPlayerMovementAndLooting,
  triggerLightningNow,
} from '../src/systems/shelter';

const IDLE_INPUT: InputState = {
  left: false,
  right: false,
  up: false,
  down: false,
  sprint: false,
  interact: false,
  fire: false,
  reload: false,
  shove: false,
  smoke: false,
  aimX: 0,
  aimY: 0,
};

function makeZombie(id: number, tier: Zombie['tier'], x: number): Zombie {
  const def = ZOMBIE_TYPES[tier];
  return {
    id,
    tier,
    x,
    y: 0,
    vx: 0,
    hp: def.hp,
    maxHp: def.hp,
    speed: def.speed,
    damage: def.damage,
    attackCd: 0,
    corroding: false,
    stunnedUntil: 0,
  };
}

describe('weather, day/night cycle & zombie-raider ecosystem', () => {
  it('computes distinct dawn, bright daytime, golden dusk, and night phases', () => {
    const s = createInitialState(42);
    const dawn = computeDaylightState(s);
    expect(dawn.label).toBe('破晓');
    expect(dawn.daylight).toBeGreaterThan(0.5);

    startWindowPhase(s);
    const midday = computeDaylightState(s);
    expect(midday.label).toBe('白昼');
    expect(midday.daylight).toBeGreaterThan(0.85);

    s.phaseTimer = s.phaseDuration * 0.1;
    const dusk = computeDaylightState(s);
    expect(dusk.label).toBe('黄昏');
    expect(dusk.daylight).toBeLessThan(midday.daylight);

    enterClosedPhase(s);
    const night = computeDaylightState(s);
    expect(night.label).toBe('黑夜');
    expect(night.daylight).toBeLessThan(0.15);
  });

  it('drives storm lightning & delayed thunder SFX plus indoor sanctuary comfort boost', () => {
    const clearState = createInitialState(7);
    clearState.player.stress = 60;
    stepSimulation(clearState, 0.1, IDLE_INPUT);

    const stormState = createInitialState(7);
    stormState.player.stress = 60;
    setWeatherTest(stormState, 'storm');
    triggerLightningNow(stormState);
    expect(stormState.weather?.lightningFlash).toBeGreaterThan(0.9);

    for (let i = 0; i < 8; i++) {
      stepSimulation(stormState, 0.05, IDLE_INPUT);
      stepSimulation(clearState, 0.05, IDLE_INPUT);
    }
    expect(stormState.audioQueue).toContain('thunder');
    expect(stormState.player.stress).toBeLessThan(clearState.player.stress);
  });

  it('accumulates snow, slows exterior movement, and raises exterior stress in a blizzard', () => {
    const clearP = createInitialState(9);
    const blizzP = createInitialState(9);
    clearP.phase = 'window';
    blizzP.phase = 'window';
    clearP.shelter.outerGateOpen = true;
    blizzP.shelter.outerGateOpen = true;
    clearP.player.x = -300;
    blizzP.player.x = -300;
    clearP.player.stress = 10;
    blizzP.player.stress = 10;

    setWeatherTest(blizzP, 'blizzard');
    blizzP.weather!.snowAccum = 0.2;
    const leftInput: InputState = { ...IDLE_INPUT, left: true };

    for (let i = 0; i < 15; i++) {
      stepSimulation(clearP, 0.1, leftInput);
      stepPlayerMovementAndLooting(clearP, 0.1, leftInput);
      stepSimulation(blizzP, 0.1, leftInput);
      stepPlayerMovementAndLooting(blizzP, 0.1, leftInput);
    }

    expect(blizzP.player.x).toBeGreaterThan(clearP.player.x);
    expect(blizzP.player.stress).toBeGreaterThan(clearP.player.stress);
    expect(blizzP.weather!.snowAccum).toBeGreaterThan(0.2);

    const loaded = deserializeState(serializeState(blizzP));
    expect(loaded?.weather?.kind).toBe('blizzard');
  });

  it('enables zombies and raiders to fight each other in a three-way wasteland ecosystem', () => {
    const s = createInitialState(42);
    s.phase = 'closed';
    s.shelter.outerGateOpen = false;
    s.player.x = 600;

    const goldBefore = s.resources.gold;
    const raider = createRaider(s, 'breacher', -420);
    raider.hp = 35;
    raider.fireCd = 99;
    const zombie = makeZombie(501, 'armored', -445);
    s.raiders = [raider];
    s.zombies = [zombie];

    for (let i = 0; i < 30; i++) {
      stepCombat(s, 0.1, IDLE_INPUT);
      if (s.raiders.length === 0) break;
    }

    expect(s.raiders.length).toBe(0);
    expect(s.resources.gold).toBe(goldBefore);
    expect(s.logs.some((l) => l.text.includes('被丧尸群围攻撕碎'))).toBe(true);

    // Now test rifleman defending himself against approaching zombies
    const s2 = createInitialState(43);
    s2.phase = 'closed';
    s2.shelter.outerGateOpen = false;
    s2.player.x = 600;
    const shooter = createRaider(s2, 'rifleman', -560);
    shooter.fireCd = 0;
    const targetZ = makeZombie(601, 'white', -440);
    const startZhp = targetZ.hp;
    s2.raiders = [shooter];
    s2.zombies = [targetZ];

    for (let i = 0; i < 12; i++) {
      stepCombat(s2, 0.05, IDLE_INPUT);
    }

    expect(shooter.facing).toBe(1);
    expect(targetZ.hp).toBeLessThan(startZhp);
  });
});
