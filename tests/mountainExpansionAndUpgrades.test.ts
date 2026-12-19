import { describe, expect, it } from 'vitest';
import { ZOMBIE_TYPES } from '../src/core/constants';
import {
  computeShelterMetrics,
  getActiveRockCols,
  getActiveUndergroundFloors,
  getFloorDepthMult,
  getMountainBonusState,
  stepShelterBots,
} from '../src/core/simulation';
import { createInitialState } from '../src/core/state';
import { stepCombat } from '../src/systems/combat';
import {
  buildRoom,
  deployInteriorDefense,
  excavateFloor,
  expandDeepStrata,
  expandMountainWidth,
  grantTestResources,
  markRockCells,
  startMountainTunnel,
  unlockModule,
  upgradeInteriorDefense,
  upgradeMountainTunnel,
  upgradeRoom,
} from '../src/systems/shelter';

describe('Tiered upgrades, expandable mountain rock strata & multi-mountain tunnel network', () => {
  it('upgrades built rooms Lv.1 -> Lv.2 -> Lv.3 with scaled metrics and rejects Lv.4', () => {
    const s = createInitialState(201);
    grantTestResources(s);
    expect(unlockModule(s, 'b1_excavation').ok).toBe(true);
    expect(excavateFloor(s, 'B1').ok).toBe(true);
    expect(buildRoom(s, 'B1-1', 'warehouse').ok).toBe(true);

    const m1 = computeShelterMetrics(s);
    expect(upgradeRoom(s, 'B1-1').ok).toBe(true);
    const slot = s.shelter.slots.find((sl) => sl.id === 'B1-1')!;
    expect(slot.level).toBe(2);
    const m2 = computeShelterMetrics(s);
    expect(m2.storageCapMultiplier).toBeGreaterThan(m1.storageCapMultiplier);

    expect(upgradeRoom(s, 'B1-1').ok).toBe(true);
    expect(slot.level).toBe(3);
    const m3 = computeShelterMetrics(s);
    expect(m3.storageCapMultiplier).toBeGreaterThan(m2.storageCapMultiplier);

    expect(upgradeRoom(s, 'B1-1').ok).toBe(false);
  });

  it('upgrades interior defenses Lv.1 -> Lv.3 and increases maxHp and combat damage', () => {
    const s = createInitialState(202);
    grantTestResources(s);
    expect(deployInteriorDefense(s, 'int-1', 'auto_sentry').ok).toBe(true);
    const idef = s.shelter.interiorDefenses!.find((d) => d.id === 'int-1')!;
    const hp1 = idef.maxHp;

    const z1 = {
      id: 901,
      tier: 'armored' as const,
      x: idef.x - 10,
      y: 0,
      vx: 0,
      hp: 500,
      maxHp: 500,
      speed: ZOMBIE_TYPES.armored.speed,
      damage: ZOMBIE_TYPES.armored.damage,
      attackCd: 0,
      corroding: false,
      stunnedUntil: 0,
    };
    s.zombies.push(z1);
    stepCombat(s, 0.05, {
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
    });
    const dmgLv1 = 500 - z1.hp;
    expect(dmgLv1).toBeGreaterThan(0);

    expect(upgradeInteriorDefense(s, 'int-1').ok).toBe(true);
    expect(upgradeInteriorDefense(s, 'int-1').ok).toBe(true);
    expect(idef.level).toBe(3);
    expect(idef.maxHp).toBeGreaterThan(hp1);
    expect(upgradeInteriorDefense(s, 'int-1').ok).toBe(false);

    idef.cooldown = 0;
    const hpBeforeLv3 = z1.hp;
    stepCombat(s, 0.05, {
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
    });
    const dmgLv3 = hpBeforeLv3 - z1.hp;
    expect(dmgLv3).toBeGreaterThan(dmgLv1);
  });

  it('expands mountain horizontally (15 -> 30 cols) & exposes B6/B7 deep strata with 1.25x depth mult', () => {
    const s = createInitialState(203);
    grantTestResources(s);
    s.resources.scrap = 4000;
    s.resources.electronics = 800;
    s.resources.core = 300;
    s.resources.rarePart = 200;

    expect(getActiveRockCols(s)).toBe(15);
    expect(markRockCells(s, 'B1', 20, 22, true).ok).toBe(true); // clamped before expand to 14
    const preCell20 = s.shelter.rockGrid!.find((c) => c.floor === 'B1' && c.col === 20);
    expect(preCell20).toBeUndefined();

    expect(expandMountainWidth(s).ok).toBe(true);
    expect(getActiveRockCols(s)).toBe(20);
    expect(expandMountainWidth(s).ok).toBe(true);
    expect(getActiveRockCols(s)).toBe(25);
    expect(expandMountainWidth(s).ok).toBe(true);
    expect(getActiveRockCols(s)).toBe(30);
    expect(expandMountainWidth(s).ok).toBe(false);

    expect(markRockCells(s, 'B1', 24, 24, true).ok).toBe(true);
    const cell24 = s.shelter.rockGrid!.find((c) => c.floor === 'B1' && c.col === 24)!;
    expect(cell24.state).toBe('marked');

    // Deep strata B6 / B7 gate until B5 excavated
    expect(expandDeepStrata(s).ok).toBe(false);
    unlockModule(s, 'b1_excavation');
    unlockModule(s, 'b2_excavation');
    unlockModule(s, 'b3_excavation');
    unlockModule(s, 'b4_excavation');
    unlockModule(s, 'b5_excavation');
    excavateFloor(s, 'B1');
    excavateFloor(s, 'B2');
    excavateFloor(s, 'B3');
    excavateFloor(s, 'B4');
    excavateFloor(s, 'B5');

    expect(expandDeepStrata(s).ok).toBe(true);
    expect(getActiveUndergroundFloors(s)).toContain('B6');
    expect(getFloorDepthMult('B6')).toBe(1.25);

    expect(excavateFloor(s, 'B6').ok).toBe(true);
    expect(expandDeepStrata(s).ok).toBe(true);
    expect(getActiveUndergroundFloors(s)).toContain('B7');
    expect(getFloorDepthMult('B7')).toBe(1.25);
    expect(expandDeepStrata(s).ok).toBe(false);
  });

  it('bores cross-mountain tunnels, enforces prereqs, upgrades Lv.1 -> Lv.3, and aggregates bonuses', () => {
    const s = createInitialState(204);
    grantTestResources(s);
    s.resources.scrap = 3000;
    s.resources.electronics = 600;
    s.resources.core = 200;
    s.resources.rarePart = 100;

    // Glacier requires Iron Ridge first
    expect(startMountainTunnel(s, 'mt_glacier').ok).toBe(false);
    expect(startMountainTunnel(s, 'mt_iron').ok).toBe(true);
    expect(startMountainTunnel(s, 'mt_geo').ok).toBe(true);

    // Bots advance tunnel progress sequentially to completion
    for (let i = 0; i < 400; i++) {
      stepShelterBots(s, 0.25);
    }

    const iron = s.shelter.mountains!.find((m) => m.id === 'mt_iron')!;
    const geo = s.shelter.mountains!.find((m) => m.id === 'mt_geo')!;
    expect(iron.status).toBe('connected');
    expect(geo.status).toBe('connected');

    // Now Glacier can be bored
    expect(startMountainTunnel(s, 'mt_glacier').ok).toBe(true);
    for (let i = 0; i < 250; i++) {
      stepShelterBots(s, 0.25);
    }
    const glacier = s.shelter.mountains!.find((m) => m.id === 'mt_glacier')!;
    expect(glacier.status).toBe('connected');

    const b1 = getMountainBonusState(s);
    expect(b1.powerBonusW).toBeCloseTo(120, 4);
    expect(b1.botSpeedBonus).toBeCloseTo(0.2, 4);
    expect(b1.storageBonus).toBeCloseTo(0.5, 4);
    expect(b1.gateArmorBonus).toBeCloseTo(0.15, 4);
    expect(b1.dailyResources.scrap).toBeCloseTo(35, 4);

    expect(upgradeMountainTunnel(s, 'mt_geo').ok).toBe(true);
    expect(upgradeMountainTunnel(s, 'mt_geo').ok).toBe(true);
    expect(geo.tunnelLevel).toBe(3);
    expect(upgradeMountainTunnel(s, 'mt_geo').ok).toBe(false);

    const b3 = getMountainBonusState(s);
    expect(b3.powerBonusW).toBeGreaterThan(b1.powerBonusW);
  });
});
