import { describe, expect, it } from 'vitest';
import { createInitialState } from '../src/core/state';
import { startWindowPhase } from '../src/core/simulation';
import {
  buildRoom,
  buildTurret,
  commitWindowEarly,
  craftSupplies,
  craftWeapon,
  demolishRoom,
  excavateFloor,
  restAtCot,
  stepPlayerMovementAndLooting,
  toggleIsolationGate,
  toggleOuterGate,
  toggleRoomEnabled,
  unlockBlueprint,
  unlockModule,
  unlockSkill,
} from '../src/systems/shelter';

describe('shelter tech, B1/B2 rooms, gates & elevator', () => {
  it('blocks Brain unlocks when player is outside (x < 0) and succeeds at 0F shelter', () => {
    const s = createInitialState(1);
    s.resources.scrap = 50;
    s.resources.core = 5;
    s.player.x = -200;
    expect(unlockSkill(s, 'stamina').ok).toBe(false);
    s.player.x = 800;
    expect(unlockSkill(s, 'stamina').ok).toBe(true);
    expect(s.player.maxStamina).toBeGreaterThan(100);
  });

  it('supports duplicate B2 rooms, power overload battery drain, ON/OFF shed, and 50% demolish refund without soft-lock', () => {
    const s = createInitialState(2);
    s.resources.scrap = 200;
    s.resources.electronics = 50;
    unlockModule(s, 'b2_excavation');
    expect(excavateFloor(s, 'B2').ok).toBe(false);
    unlockModule(s, 'b1_excavation');
    expect(excavateFloor(s, 'B1').ok).toBe(true);
    expect(excavateFloor(s, 'B2').ok).toBe(true);

    expect(buildRoom(s, 'B2-1', 'hydroponics').ok).toBe(true);
    expect(buildRoom(s, 'B2-2', 'hydroponics').ok).toBe(true);
    expect(buildRoom(s, 'B2-3', 'mushroom').ok).toBe(true);
    expect(buildRoom(s, 'B2-4', 'air_filter').ok).toBe(true);
    s.shelter.batteryWh = 0;
    s.shelter.blackout = true;

    expect(toggleRoomEnabled(s, 'B2-1').ok).toBe(true);
    expect(toggleRoomEnabled(s, 'B2-2').ok).toBe(true);
    expect(s.shelter.blackout).toBe(false);

    const scrapBefore = s.resources.scrap;
    expect(demolishRoom(s, 'B2-3').ok).toBe(true);
    expect(s.resources.scrap).toBeGreaterThan(scrapBefore);
    expect(buildRoom(s, 'B2-3', 'generator').ok).toBe(true);
  });

  it('gates weapon crafting on blueprint + B1 workshop, handles multi-trip outer gate, turret, cot & elevator floor transition', () => {
    const s = createInitialState(3);
    s.resources.scrap = 240;
    s.resources.electronics = 60;
    s.resources.rarePart = 10;
    s.resources.gold = 200;

    expect(unlockBlueprint(s, 'crossbow').ok).toBe(true);
    expect(craftWeapon(s, 'crossbow').ok).toBe(false);
    unlockModule(s, 'b1_excavation');
    excavateFloor(s, 'B1');
    buildRoom(s, 'B1-1', 'workshop');
    expect(craftWeapon(s, 'crossbow').ok).toBe(true);
    expect(craftSupplies(s, 'ammo').ok).toBe(true);

    unlockModule(s, 'turret_isolation');
    expect(buildTurret(s).ok).toBe(true);
    expect(s.shelter.turretBuilt).toBe(true);

    expect(restAtCot(s, true).ok).toBe(true);
    expect(s.fastForward).toBe(true);

    startWindowPhase(s);
    s.player.x = 20;
    expect(toggleOuterGate(s).ok).toBe(true);
    expect(s.shelter.outerGateOpen).toBe(false);
    expect(toggleOuterGate(s).ok).toBe(true);
    expect(s.shelter.outerGateOpen).toBe(true);
    expect(toggleOuterGate(s).ok).toBe(true);
    // Lure a zombie inside 0F while gate is open, then seal the gate -> zombie stays trapped inside!
    s.zombies.push({
      id: 77, tier: 'runner', x: 80, y: 0, vx: 0,
      hp: 50, maxHp: 50, speed: 120, damage: 10, attackCd: 0, corroding: false, stunnedUntil: 0,
    });
    commitWindowEarly(s);
    expect(s.phase).toBe('closed');
    expect(s.zombies[0].x).toBeGreaterThanOrEqual(20);

    s.player.x = 460;
    s.player.floor = '0F';
    stepPlayerMovementAndLooting(s, 0.05, {
      left: false, right: false, up: false, down: true, sprint: false,
      interact: false, fire: false, reload: false, shove: false, smoke: false, aimX: 0, aimY: 0,
    });
    for (let i = 0; i < 25; i++) {
      stepPlayerMovementAndLooting(s, 0.05, {
        left: false, right: false, up: false, down: false, sprint: false,
        interact: false, fire: false, reload: false, shove: false, smoke: false, aimX: 0, aimY: 0,
      });
    }
    expect(s.player.floor).toBe('B1');

    expect(toggleIsolationGate(s).ok).toBe(true);
    expect(s.shelter.isolationGateOpen).toBe(false);
  });
});
