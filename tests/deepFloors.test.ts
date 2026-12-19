import { describe, expect, it } from 'vitest';
import { WORLD } from '../src/core/constants';
import { computeAudioMixParams } from '../src/audio/soundEngine';
import { createInitialState, deserializeState, serializeState } from '../src/core/state';
import { computeShelterMetrics, stepSimulation } from '../src/core/simulation';
import type { InputState, ModuleId, UndergroundFloorId } from '../src/core/types';
import {
  buildRoom,
  excavateFloor,
  grantTestResources,
  stepPlayerMovementAndLooting,
  unlockModule,
} from '../src/systems/shelter';

const IDLE_INPUT: InputState = {
  left: false,
  right: false,
  up: false,
  down: false,
  sprint: false,
  fire: false,
  reload: false,
  interact: false,
  shove: false,
  smoke: false,
  aimX: 0,
  aimY: 0,
};

function unlockAndExcavateAll(state: ReturnType<typeof createInitialState>): void {
  const seq: Array<{ mod: ModuleId; floor: UndergroundFloorId }> = [
    { mod: 'b1_excavation', floor: 'B1' },
    { mod: 'b2_excavation', floor: 'B2' },
    { mod: 'b3_excavation', floor: 'B3' },
    { mod: 'b4_excavation', floor: 'B4' },
    { mod: 'b5_excavation', floor: 'B5' },
  ];
  for (const { mod, floor } of seq) {
    expect(unlockModule(state, mod).ok).toBe(true);
    expect(excavateFloor(state, floor).ok).toBe(true);
  }
}

describe('deep underground floors B1-B5, specialized rooms & abundant resources', () => {
  it('enforces Brain module + sequential floor prerequisite for B1-B5 excavation and elevator traversal', () => {
    const s = createInitialState(10);

    // Cannot excavate B3 without b3_excavation or before B2 is dug
    expect(excavateFloor(s, 'B3').ok).toBe(false);
    expect(unlockModule(s, 'b3_excavation').ok).toBe(true);
    expect(excavateFloor(s, 'B3').ok).toBe(false);

    // Excavate B1 -> B2 -> B3 sequentially
    expect(unlockModule(s, 'b1_excavation').ok).toBe(true);
    expect(excavateFloor(s, 'B1').ok).toBe(true);
    expect(unlockModule(s, 'b2_excavation').ok).toBe(true);
    expect(excavateFloor(s, 'B2').ok).toBe(true);
    expect(excavateFloor(s, 'B3').ok).toBe(true);
    expect(unlockModule(s, 'b4_excavation').ok).toBe(true);
    expect(excavateFloor(s, 'B4').ok).toBe(true);
    expect(unlockModule(s, 'b5_excavation').ok).toBe(true);
    expect(excavateFloor(s, 'B5').ok).toBe(true);

    // Elevator descends 0F -> B1 -> B2 -> B3 -> B4 -> B5 and back up to 0F
    s.player.x = WORLD.ELEVATOR_CENTER_X;
    for (const expectedFloor of ['B1', 'B2', 'B3', 'B4', 'B5'] as const) {
      stepPlayerMovementAndLooting(s, 0.05, { ...IDLE_INPUT, down: true });
      stepPlayerMovementAndLooting(s, 1.1, IDLE_INPUT);
      expect(s.player.floor).toBe(expectedFloor);
      expect(s.player.y).toBe(WORLD.FLOOR_Y[expectedFloor]);
    }
    for (const expectedFloor of ['B4', 'B3', 'B2', 'B1', '0F'] as const) {
      stepPlayerMovementAndLooting(s, 0.05, { ...IDLE_INPUT, up: true });
      stepPlayerMovementAndLooting(s, 1.1, IDLE_INPUT);
      expect(s.player.floor).toBe(expectedFloor);
    }
  });

  it('validates B3-B5 floor-restricted room construction and operational bonuses', () => {
    const s = createInitialState(20);
    unlockAndExcavateAll(s);

    // Cross-floor placement must fail
    expect(buildRoom(s, 'B1-1', 'living_pod').ok).toBe(false);
    expect(buildRoom(s, 'B3-1', 'geothermal_reactor').ok).toBe(false);

    // B4 energy & B5 armory
    expect(buildRoom(s, 'B4-1', 'geothermal_reactor').ok).toBe(true);
    expect(buildRoom(s, 'B4-2', 'super_capacitor').ok).toBe(true);
    expect(buildRoom(s, 'B4-3', 'rad_scrubber').ok).toBe(true);
    expect(buildRoom(s, 'B3-1', 'living_pod').ok).toBe(true);
    expect(buildRoom(s, 'B3-2', 'lounge').ok).toBe(true);
    expect(buildRoom(s, 'B3-3', 'aquaculture').ok).toBe(true);
    expect(buildRoom(s, 'B5-1', 'med_bay').ok).toBe(true);
    expect(buildRoom(s, 'B5-2', 'brain_cluster').ok).toBe(true);
    expect(buildRoom(s, 'B5-3', 'armory_vault').ok).toBe(true);

    const m = computeShelterMetrics(s);
    expect(m.powerCapacity).toBeGreaterThanOrEqual(170);
    expect(s.shelter.batteryMaxWh).toBeGreaterThanOrEqual(360);
    expect(m.ventCapacity).toBeGreaterThanOrEqual(150);
    expect(m.storageCapMultiplier).toBeCloseTo(1.8, 2);
    expect(s.player.maxHp).toBe(115);

    // Nightly closed-phase economy & med_bay healing
    s.phase = 'closed';
    s.phaseDuration = 100;
    s.phaseTimer = 100;
    s.player.hp = 60;
    s.player.neuralShockDays = 2;
    const scrapBefore = s.resources.scrap;
    const elecBefore = s.resources.electronics;
    const coreBefore = s.resources.core;
    const ammoBefore = s.resources.ammo;

    s.player.stress = 80;
    for (let i = 0; i < 40; i++) {
      stepSimulation(s, 0.05, IDLE_INPUT, false); // 2.0s total
    }

    expect(s.player.hp).toBeGreaterThan(68);
    expect(s.player.stress).toBeLessThan(75);
    expect(s.player.neuralShockDays).toBe(0);
    expect(s.resources.scrap).toBeGreaterThan(scrapBefore);
    expect(s.resources.electronics).toBeGreaterThan(elecBefore);
    expect(s.resources.core).toBeGreaterThan(coreBefore);
    expect(s.resources.ammo).toBeGreaterThan(ammoBefore);

    // Deeper floors isolate exterior audio further without breaking B2 mix
    expect(computeAudioMixParams(false, 'B4', WORLD.BRAIN_X, false).externalGain).toBeLessThan(
      computeAudioMixParams(false, 'B2', WORLD.BRAIN_X, false).externalGain,
    );
  });

  it('backfills legacy 2-floor saves cleanly and supports grantTestResources', () => {
    const s = createInitialState(33);
    const parsedRaw = JSON.parse(serializeState(s));
    delete parsedRaw.shelter.unlockedFloors.B3;
    delete parsedRaw.shelter.unlockedFloors.B4;
    delete parsedRaw.shelter.unlockedFloors.B5;
    parsedRaw.shelter.slots = parsedRaw.shelter.slots.slice(0, 8);
    delete parsedRaw.tech.modules.b3_excavation;
    delete parsedRaw.tech.modules.b4_excavation;
    delete parsedRaw.tech.modules.b5_excavation;
    parsedRaw.resources.scrap = 10;
    parsedRaw.resources.core = 0;

    const migrated = deserializeState(JSON.stringify(parsedRaw));
    expect(migrated).not.toBeNull();
    expect(migrated!.shelter.slots).toHaveLength(20);
    expect(migrated!.shelter.unlockedFloors.B5).toBe(false);
    expect(migrated!.tech.modules.b3_excavation).toBe(false);

    expect(grantTestResources(migrated!).ok).toBe(true);
    expect(migrated!.resources.scrap).toBeGreaterThanOrEqual(900);
    expect(migrated!.resources.core).toBeGreaterThanOrEqual(120);
  });
});
