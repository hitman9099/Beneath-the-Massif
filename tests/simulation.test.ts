import { describe, expect, it } from 'vitest';
import { createInitialState } from '../src/core/state';
import {
  bankBagLoot,
  clampDt,
  computeShelterMetrics,
  enterClosedPhase,
  startWindowPhase,
  stepSimulation,
  toggleFastForward,
  triggerDeathRewind,
} from '../src/core/simulation';
import { stepWorld } from '../src/core/gameLoop';
import type { InputState } from '../src/core/types';

const idleInput: InputState = {
  left: false, right: false, up: false, down: false, sprint: false,
  interact: false, fire: false, reload: false, shove: false, smoke: false,
  aimX: 0, aimY: 0,
};

describe('simulation phase, economy & rewind', () => {
  it('clamps background-tab dt spikes to <= 0.05s', () => {
    expect(clampDt(60)).toBe(0.05);
    expect(clampDt(-1)).toBe(0);
    const s = createInitialState(1);
    const before = s.phaseTimer;
    stepSimulation(s, 60, idleInput);
    expect(before - s.phaseTimer).toBeCloseTo(0.05, 4);
  });

  it('skips Day 1 prep with zero survival upkeep and enters Window 1 with snapshot', () => {
    const s = createInitialState(1);
    const initWater = s.resources.water;
    const initFood = s.resources.food;
    startWindowPhase(s);
    expect(s.phase).toBe('window');
    expect(s.phaseTimer).toBe(210);
    expect(s.shelter.outerGateOpen).toBe(true);
    expect(s.resources.water).toBe(initWater);
    expect(s.resources.food).toBe(initFood);
    expect(s.windowStartSnapshot).not.toBe('');
  });

  it('ticks continuous economy during Closed Phase (8x fast-forward) and pauses production on blackout', () => {
    const s = createInitialState(2);
    s.tech.modules.b1_excavation = true;
    s.tech.modules.b2_excavation = true;
    s.shelter.unlockedFloors.B1 = true;
    s.shelter.unlockedFloors.B2 = true;
    s.shelter.slots.find((x) => x.id === 'B1-1')!.room = 'water_purifier'; // +3 water/day, 15W
    s.shelter.slots.find((x) => x.id === 'B2-1')!.room = 'hydroponics';    // +4 food, -1 water/day, 25W
    s.shelter.slots.find((x) => x.id === 'B2-2')!.room = 'generator';      // +60W (total 90W)
    enterClosedPhase(s);
    toggleFastForward(s, true);
    const foodBefore = s.resources.food;
    for (let i = 0; i < 600; i++) stepSimulation(s, 0.05, idleInput);
    const m = computeShelterMetrics(s);
    expect(m.waterNetPerDay).toBe(0);
    expect(m.foodNetPerDay).toBe(2);
    expect(s.resources.food).toBeCloseTo(foodBefore + 2, 1);
    expect(s.shelter.blackout).toBe(false);

    // During blackout, powered production rooms pause while survivor consumption still ticks
    const sBlackout = createInitialState(22);
    sBlackout.shelter.slots.find((x) => x.id === 'B2-1')!.room = 'hydroponics'; // 25W
    sBlackout.shelter.slots.find((x) => x.id === 'B2-2')!.room = 'hydroponics'; // +25W = 50W > 30W
    sBlackout.shelter.batteryWh = 0;
    enterClosedPhase(sBlackout);
    const f0 = sBlackout.resources.food;
    for (let i = 0; i < 200; i++) stepSimulation(sBlackout, 0.05, idleInput);
    expect(sBlackout.shelter.blackout).toBe(true);
    expect(sBlackout.resources.food).toBeLessThan(f0);
  });

  it('rewinds Closed-Phase death to same-day Window_Start without duplicating spent resources or stripping maxStamina', () => {
    const s = createInitialState(3);
    s.day = 3;
    s.resources.water = 0;
    s.resources.food = 0;
    s.resources.scrap = 30;
    s.resources.core = 4;
    startWindowPhase(s);
    // Spend scrap & core inside after Window_Start
    s.resources.scrap = 18;
    s.resources.core = 2;
    s.tech.skills.stamina = true;
    s.player.maxStamina = 140;
    s.bag.core = 5;
    enterClosedPhase(s);
    triggerDeathRewind(s, 'night_breach');
    expect(s.phase).toBe('window');
    expect(s.day).toBe(3);
    expect(s.bag.core).toBe(0);
    expect(s.resources.water).toBeGreaterThanOrEqual(2);
    expect(s.resources.food).toBeGreaterThanOrEqual(2);
    expect(s.resources.scrap).toBe(18);
    expect(s.player.maxStamina).toBe(140);
    expect(s.player.neuralShockDays).toBe(1);
  });

  it('scales combat & zombie attacks at 8x during fast-forward via stepWorld', () => {
    const s = createInitialState(31);
    enterClosedPhase(s);
    s.zombies.push({
      id: 99, tier: 'green', x: -18, y: 0, vx: 0,
      hp: 100, maxHp: 100, speed: 60, damage: 15, attackCd: 0, corroding: false, stunnedUntil: 0,
    });
    toggleFastForward(s, true);
    const gateBefore = s.shelter.outerGateHp;
    for (let i = 0; i < 40; i++) stepWorld(s, 0.05, idleInput);
    // 40 * 0.05 * 8x = 16s of combat (~14 attacks * 15*1.25 = ~262 dmg -> drops gate below 40% and auto-interrupts FF)
    expect(gateBefore - s.shelter.outerGateHp).toBeGreaterThan(150);
  });

  it('handles timeout inside (auto-slam to closed) vs outside (locked_out) and checks Day 5 victory', () => {
    const inside = createInitialState(4);
    startWindowPhase(inside);
    inside.bag.scrap = 10;
    inside.player.x = 150;
    bankBagLoot(inside);
    expect(inside.bag.scrap).toBe(0);
    inside.phaseTimer = 0.02;
    stepSimulation(inside, 0.05, idleInput);
    expect(inside.phase).toBe('closed');
    expect(inside.shelter.outerGateOpen).toBe(false);

    const outside = createInitialState(5);
    startWindowPhase(outside);
    outside.player.x = -500;
    outside.phaseTimer = 0.02;
    stepSimulation(outside, 0.05, idleInput);
    expect(outside.phase).toBe('locked_out');
    expect(outside.shelter.outerGateOpen).toBe(false);

    const champ = createInitialState(6);
    champ.day = 5;
    champ.tech.modules.mountain_vein = true;
    champ.tech.modules.b1_excavation = true;
    champ.tech.modules.b2_excavation = true;
    champ.shelter.slots.find((x) => x.id === 'B1-1')!.room = 'water_purifier';
    champ.shelter.slots.find((x) => x.id === 'B2-1')!.room = 'hydroponics';
    champ.shelter.slots.find((x) => x.id === 'B2-2')!.room = 'generator';
    enterClosedPhase(champ);
    champ.phaseTimer = 0.02;
    stepSimulation(champ, 0.05, idleInput);
    expect(champ.victory.achieved).toBe(true);
  });
});
