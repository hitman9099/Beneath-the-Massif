import { describe, expect, it } from 'vitest';
import { MANUAL_MAINTAIN_STAMINA } from '../src/core/constants';
import {
  computeShelterMetrics,
  enterClosedPhase,
  getFacilityEfficiency,
  stepSimulation,
  triggerDeathRewind,
} from '../src/core/simulation';
import { createInitialState, deserializeState, serializeState } from '../src/core/state';
import type { InputState, Zombie } from '../src/core/types';
import { stepCombat } from '../src/systems/combat';
import {
  assignSurvivorRole,
  buildRoom,
  excavateFloor,
  maintainAllManual,
  maintainDefense,
  maintainRoom,
  rescueNearestTestSurvivor,
  rescueSurvivor,
  unlockModule,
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

function setupB2Rooms(state: ReturnType<typeof createInitialState>): void {
  expect(unlockModule(state, 'b1_excavation').ok).toBe(true);
  expect(excavateFloor(state, 'B1').ok).toBe(true);
  expect(unlockModule(state, 'b2_excavation').ok).toBe(true);
  expect(excavateFloor(state, 'B2').ok).toBe(true);
  expect(buildRoom(state, 'B2-1', 'hydroponics').ok).toBe(true); // +4 food/day, -1 water/day, 25W
  expect(buildRoom(state, 'B2-2', 'generator').ok).toBe(true);   // +60W
}

function makeSampleZombie(id: number, x: number): Zombie {
  return {
    id,
    tier: 'white',
    x,
    y: 0,
    vx: 0,
    hp: 100,
    maxHp: 100,
    speed: 58,
    damage: 8,
    attackCd: 5,
    corroding: false,
    stunnedUntil: 0,
    aiState: 'chase',
  };
}

describe('Equipment fatigue cycle, manual maintenance & rescued survivor management', () => {
  it('accumulates fatigue during operation and throttles to 60% (>=70%) or shuts down (100%)', () => {
    expect(getFacilityEfficiency(0)).toBe(1);
    expect(getFacilityEfficiency(69.9)).toBe(1);
    expect(getFacilityEfficiency(70)).toBe(0.6);
    expect(getFacilityEfficiency(99)).toBe(0.6);
    expect(getFacilityEfficiency(100)).toBe(0);

    const s = createInitialState(201);
    setupB2Rooms(s);
    const hydro = s.shelter.slots.find((x) => x.id === 'B2-1')!;
    const gen = s.shelter.slots.find((x) => x.id === 'B2-2')!;

    expect(computeShelterMetrics(s).powerCapacity).toBe(90); // 30 base + 60 gen

    // Closed phase accumulates fatigue cleanly on running rooms
    enterClosedPhase(s);
    for (let i = 0; i < 40; i++) stepSimulation(s, 0.05, IDLE_INPUT, false);
    expect(hydro.fatigue).toBeGreaterThan(0.5);
    expect(gen.fatigue).toBeGreaterThan(0.5);

    // At 75% fatigue -> 60% efficiency: generator produces 36W (+30W base = 66W), hydro yields 2.4 food (-2 upkeep = +0.4)
    gen.fatigue = 75;
    hydro.fatigue = 75;
    const mWarn = computeShelterMetrics(s);
    expect(mWarn.powerCapacity).toBeCloseTo(66, 1);
    expect(mWarn.foodNetPerDay).toBeCloseTo(0.4, 2);

    // At 100% fatigue -> 0% shutdown
    gen.fatigue = 100;
    hydro.fatigue = 100;
    const mDead = computeShelterMetrics(s);
    expect(mDead.powerCapacity).toBe(30);
    expect(mDead.foodNetPerDay).toBe(-2);
  });

  it('allows player manual maintenance when no survivors are rescued and blocks if stamina too low or already clean', () => {
    const s = createInitialState(202);
    setupB2Rooms(s);
    const hydro = s.shelter.slots.find((x) => x.id === 'B2-1')!;
    const gen = s.shelter.slots.find((x) => x.id === 'B2-2')!;

    expect(maintainRoom(s, 'B2-1').ok).toBe(false); // 0% fatigue cannot be maintained

    gen.fatigue = 100;
    hydro.fatigue = 82;
    s.player.stamina = MANUAL_MAINTAIN_STAMINA - 1;
    expect(maintainRoom(s, 'B2-2').ok).toBe(false); // not enough stamina

    s.player.stamina = 100;
    expect(maintainRoom(s, 'B2-2').ok).toBe(true);
    expect(gen.fatigue).toBe(0);
    expect(s.player.stamina).toBe(100 - MANUAL_MAINTAIN_STAMINA);
    expect(computeShelterMetrics(s).powerCapacity).toBe(90);

    // Rooftop laser manual maintenance & maintainAllManual
    s.tech.modules.aerial_defense = true;
    s.shelter.rooftopLaserLevel = 1;
    s.shelter.defenseFatigue!.rooftop_laser = 100;
    const target = makeSampleZombie(1001, -200);
    s.zombies.push(target);
    stepCombat(s, 0.05, IDLE_INPUT);
    expect(target.hp).toBe(100); // 100% fatigued laser cannot fire!

    expect(maintainDefense(s, 'rooftop_laser').ok).toBe(true);
    expect(s.shelter.defenseFatigue!.rooftop_laser).toBe(0);
    stepCombat(s, 0.05, IDLE_INPUT);
    expect(target.hp).toBeLessThan(100); // restored and fires!

    // maintainAllManual cleans remaining fatigued rooms/defenses
    expect(hydro.fatigue).toBeGreaterThan(0);
    expect(maintainAllManual(s).ok).toBe(true);
    expect(hydro.fatigue).toBe(0);
  });

  it('rescued survivors automatically maintain farms, power plants & defenses and boost yields', () => {
    const s = createInitialState(203);
    setupB2Rooms(s);
    s.tech.modules.aerial_defense = true;
    s.shelter.rooftopLaserLevel = 1;
    const hydro = s.shelter.slots.find((x) => x.id === 'B2-1')!;
    const gen = s.shelter.slots.find((x) => x.id === 'B2-2')!;
    hydro.fatigue = 60;
    gen.fatigue = 65;
    s.shelter.defenseFatigue!.rooftop_laser = 70;

    // Rescue Lin (farming -> B2), Zhou (power -> B2/B4), Zhao (security -> 0F)
    expect(rescueNearestTestSurvivor(s).ok).toBe(true); // rescues surv-lin (-300)
    expect(rescueNearestTestSurvivor(s).ok).toBe(true); // rescues surv-zhou (-640)
    expect(rescueSurvivor(s, 'surv-zhao').ok).toBe(true);

    const lin = s.survivors.find((x) => x.id === 'surv-lin')!;
    const zhou = s.survivors.find((x) => x.id === 'surv-zhou')!;
    const zhao = s.survivors.find((x) => x.id === 'surv-zhao')!;
    expect(lin.role).toBe('farming');
    expect(zhou.role).toBe('power');
    expect(assignSurvivorRole(s, zhou.id, 'power').ok).toBe(true);

    // Output bonuses: powerCount=1 -> gen 60*1.15 = 69W (+30 base = 99W); farmingCount=1 -> hydro 4*1.25 = 5 food + 2.5 farming bonus = 7.5 food vs 2+3 upkeep
    const m = computeShelterMetrics(s);
    expect(m.powerCapacity).toBeCloseTo(99, 1);
    expect(m.foodNetPerDay).toBeCloseTo(2.5, 2);

    // Run 6 seconds of simulation -> survivors actively drive fatigued facilities downward!
    enterClosedPhase(s);
    for (let i = 0; i < 120; i++) stepSimulation(s, 0.05, IDLE_INPUT, false);

    expect(hydro.fatigue!).toBeLessThan(35);
    expect(gen.fatigue!).toBeLessThan(35);
    expect(s.shelter.defenseFatigue!.rooftop_laser).toBeLessThan(40);
    expect(lin.floor).toBe('B2');
    expect(zhou.floor).toBe('B2');
    expect(lin.taskText).toContain('水培');
    expect(zhou.taskText).toContain('发电');
    expect(zhao.taskText).toBeTruthy();
  });

  it('persists fatigue, defenseFatigue, and 4 survivors across saves and death rewind', () => {
    const s = createInitialState(204);
    expect(s.survivors).toHaveLength(4);
    setupB2Rooms(s);
    s.shelter.slots.find((x) => x.id === 'B2-1')!.fatigue = 42;
    s.shelter.defenseFatigue!.turret = 55;

    const roundTrip = deserializeState(serializeState(s));
    expect(roundTrip?.survivors).toHaveLength(4);
    expect(roundTrip?.shelter.slots.find((x) => x.id === 'B2-1')!.fatigue).toBe(42);
    expect(roundTrip?.shelter.defenseFatigue?.turret).toBe(55);

    s.phase = 'window';
    triggerDeathRewind(s, 'test');
    expect(s.shelter.slots.find((x) => x.id === 'B2-1')!.fatigue).toBe(42);
    expect(s.shelter.defenseFatigue?.turret).toBe(55);
  });
});
