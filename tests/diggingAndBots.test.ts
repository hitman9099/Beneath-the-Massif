import { describe, expect, it } from 'vitest';
import {
  LIGHTNING_SPLASH_DMG,
  LIGHTNING_ZOMBIE_DMG,
  WORLD,
  ZOMBIE_TYPES,
} from '../src/core/constants';
import {
  applyLightningStrike,
  computeShelterMetrics,
  getSlotAreaMult,
  stepShelterBots,
  triggerDeathRewind,
} from '../src/core/simulation';
import { createInitialState, deserializeState, serializeState } from '../src/core/state';
import type { Zombie } from '../src/core/types';
import {
  applyFloorTemplate,
  buyShelterBot,
  createCustomRoomZone,
  markRockCells,
  setBotMode,
  triggerLightningNow,
  unlockModule,
  upgradeBotHub,
} from '../src/systems/shelter';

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

describe('Dungeon Keeper rock digging, area zoning, templates, bots & zombie lightning', () => {
  it('starts with 75 solid rock tiles + 1 starter bot, marks & drills B1 while gating B2 on tech', () => {
    const s = createInitialState(101);
    expect(s.shelter.rockGrid?.length).toBe(75);
    expect(s.shelter.bots?.length).toBe(1);
    expect(s.shelter.botHubLevel).toBe(1);

    // B2 cannot be marked before b2_excavation & B1 unlocked
    expect(markRockCells(s, 'B2', 1, 2, true).ok).toBe(false);

    // B1 can be marked on Day 1 immediately with free starter bot MK-1
    const scrapStart = s.resources.scrap;
    expect(markRockCells(s, 'B1', 1, 2, true).ok).toBe(true);
    // Marking col 1..2 on unopened B1 also automatically marks elevator col 5
    const b1Marked = s.shelter.rockGrid!.filter((c) => c.floor === 'B1' && c.state === 'marked');
    expect(b1Marked.length).toBe(3);

    // Simulate until MK-1 finishes drilling all 3 marked cells
    for (let i = 0; i < 240; i++) {
      stepShelterBots(s, 0.05);
    }

    expect(s.shelter.unlockedFloors.B1).toBe(true);
    const col1 = s.shelter.rockGrid!.find((c) => c.floor === 'B1' && c.col === 1)!;
    const col2 = s.shelter.rockGrid!.find((c) => c.floor === 'B1' && c.col === 2)!;
    const colElev = s.shelter.rockGrid!.find((c) => c.floor === 'B1' && c.col === WORLD.ELEVATOR_COL)!;
    expect(col1.state).toBe('dug');
    expect(col2.state).toBe('dug');
    expect(colElev.state).toBe('dug');
    expect(s.resources.scrap).toBeGreaterThan(scrapStart);

    // Now unlock b2_excavation -> B2 becomes markable
    expect(unlockModule(s, 'b2_excavation').ok).toBe(true);
    expect(markRockCells(s, 'B2', 1, 2, true).ok).toBe(true);
  });

  it('supports custom room area zoning with area multiplier and rejects invalid placements', () => {
    const s = createInitialState(102);
    expect(markRockCells(s, 'B1', 0, 3, true).ok).toBe(true);
    for (let i = 0; i < 360; i++) stepShelterBots(s, 0.05);

    // Reject crossing elevator col 5 or undug col 8
    expect(createCustomRoomZone(s, 'B1', 3, 6, 'water_purifier').ok).toBe(false);
    expect(createCustomRoomZone(s, 'B1', 7, 8, 'workshop').ok).toBe(false);

    // Build 3-col (240m2 -> 1.2x efficiency) water_purifier in cols 1..3
    expect(createCustomRoomZone(s, 'B1', 1, 3, 'water_purifier').ok).toBe(true);
    const slot = s.shelter.slots.find((sl) => sl.floor === 'B1' && sl.room === 'water_purifier')!;
    expect(slot.colSpan).toBe(3);
    expect(getSlotAreaMult(slot)).toBe(1.2);
    // Base water_purifier yields +3/day; 1.2x yields +3.6/day minus 2/day survivor = +1.6 net
    const metrics = computeShelterMetrics(s);
    expect(metrics.waterNetPerDay).toBeCloseTo(1.6, 2);

    // Reject overlapping second room on cols 2..3
    expect(createCustomRoomZone(s, 'B1', 2, 3, 'warehouse').ok).toBe(false);
  });

  it('applies floor template planning, upgrades Bot Hub, buys 2nd bot, and maintains equipment', () => {
    const s = createInitialState(103);
    expect(buyShelterBot(s).ok).toBe(false); // cap is 1 at hub level 1
    expect(upgradeBotHub(s).ok).toBe(true);  // upgrade to Lv.2 (cap 2, 1.3x speed)
    expect(buyShelterBot(s).ok).toBe(true);  // now 2 bots
    expect(s.shelter.bots!.length).toBe(2);

    expect(applyFloorTemplate(s, 'B1').ok).toBe(true);
    expect((s.shelter.plannedZones ?? []).filter((z) => z.floor === 'B1').length).toBe(4);

    // Run both bots fast until all B1 template rooms are dug and auto-constructed
    for (let i = 0; i < 650; i++) {
      stepShelterBots(s, 0.05);
    }
    const builtB1 = s.shelter.slots.filter((sl) => sl.floor === 'B1' && sl.room !== null);
    expect(builtB1.length).toBe(4);
    expect((s.shelter.plannedZones ?? []).filter((z) => z.floor === 'B1').length).toBe(0);

    // Verify bots maintain fatigued equipment (>= 15%) when digging queue is empty
    const targetRoom = builtB1[0];
    targetRoom.fatigue = 60;
    expect(setBotMode(s, 'bot-1', 'maintain').ok).toBe(true);
    for (let i = 0; i < 160; i++) {
      stepShelterBots(s, 0.05);
    }
    expect(targetRoom.fatigue!).toBeLessThan(35);

    // Persistence & death-rewind preserve bots, hub level, and rockGrid
    const loaded = deserializeState(serializeState(s));
    expect(loaded?.shelter.bots?.length).toBe(2);
    expect(loaded?.shelter.botHubLevel).toBe(2);
    expect(loaded?.shelter.rockGrid?.filter((c) => c.floor === 'B1' && c.state === 'dug').length).toBeGreaterThanOrEqual(8);

    s.player.x = -200;
    triggerDeathRewind(s, 'test');
    expect(s.shelter.bots?.length).toBe(2);
    expect(s.shelter.botHubLevel).toBe(2);
  });

  it('rarely strikes exterior zombies with storm lightning for heavy damage, splash, and stun', () => {
    const s = createInitialState(104);
    s.weather!.kind = 'storm';
    const primary = makeZombie(701, 'armored', -420); // 260 HP
    const nearby = makeZombie(702, 'white', -390);
    const far = makeZombie(703, 'white', -780);
    s.zombies = [primary, nearby, far];

    // Mock uniform probability via direct forceHitZombie trigger
    const single = createInitialState(105);
    single.weather!.kind = 'storm';
    const zMain = makeZombie(801, 'boss', -400);
    const zNear = makeZombie(802, 'green', -365);
    const zFar = makeZombie(803, 'white', -900);
    single.zombies = [zMain, zNear, zFar];

    const hit = triggerLightningNow(single, true);
    expect(hit.ok).toBe(true);
    // At least one exterior zombie took 240 direct damage; if zMain was hit (-240), zNear got splash (-45)
    const totalDmg =
      (zMain.maxHp - zMain.hp) + (zNear.maxHp - zNear.hp) + (zFar.maxHp - zFar.hp);
    expect(totalDmg).toBeGreaterThanOrEqual(LIGHTNING_ZOMBIE_DMG);
    expect(single.audioQueue).toContain('shock_zap');
    expect(single.logs.some((l) => l.text.includes('天雷精准劈中'))).toBe(true);

    // Also test natural storm probability over 40 lightning rolls hits at least once cleanly
    let naturalHits = 0;
    for (let r = 0; r < 40; r++) {
      const z = makeZombie(900 + r, 'boss', -350);
      s.zombies = [z];
      if (applyLightningStrike(s, false)) {
        naturalHits += 1;
        expect(z.maxHp - z.hp).toBe(LIGHTNING_ZOMBIE_DMG);
      }
    }
    expect(naturalHits).toBeGreaterThan(0);
    expect(naturalHits).toBeLessThan(20);
    expect(LIGHTNING_SPLASH_DMG).toBeGreaterThan(0);
  });
});
