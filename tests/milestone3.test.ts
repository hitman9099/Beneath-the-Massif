import { describe, expect, it } from 'vitest';
import { WORLD, ZOMBIE_TYPES } from '../src/core/constants';
import { computeShelterMetrics, stepSimulation, triggerDeathRewind } from '../src/core/simulation';
import { createInitialState, deserializeState, serializeState } from '../src/core/state';
import type { InputState, Zombie } from '../src/core/types';
import { computeGateHitDamage, getIntelDamageMult, stepCombat } from '../src/systems/combat';
import {
  analyzeMonsterIntel,
  assignSurvivorRole,
  excavateFloor,
  migrateMountainFortress,
  rescueSurvivor,
  spawnBossWaveTest,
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

function makeTestZombie(id: number, tier: Zombie['tier'], x: number): Zombie {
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
    corroding: tier === 'acid',
    stunnedUntil: 0,
    aiState: 'chase',
    howlCd: 0,
  };
}

describe('Milestone 3: Howler/Boss, Monster Intel, Survivors & Mountain Fortress Migration', () => {
  it('supports howler sonic summoning, Day 3+ Boss horde spawn, and massive Boss loot/intel kill count', () => {
    const s = createInitialState(77);
    s.phase = 'closed';
    s.phaseDuration = 120;
    s.phaseTimer = 120;
    s.hordeWarning = true;
    s.day = 3;
    s.shelter.outerGateOpen = false;
    s.player.x = WORLD.BRAIN_X;

    // Howler summons a runner & emits purple sonic pulse when howlCd reaches 0
    const howler = makeTestZombie(501, 'howler', -340);
    howler.howlCd = 0;
    s.zombies.push(howler);
    stepCombat(s, 0.05, IDLE_INPUT);
    expect(s.zombies.some((z) => z.tier === 'runner')).toBe(true);
    expect((s.sonicPulses ?? []).length).toBeGreaterThan(0);

    // Closed Day 3+ horde wave spawns Boss automatically (once per night)
    s.spawnTimer = 0.01;
    stepCombat(s, 0.05, IDLE_INPUT);
    expect(s.bossSpawnedDay).toBe(3);
    const boss = s.zombies.find((z) => z.tier === 'boss');
    expect(boss).toBeDefined();

    // Killing Boss records kill count in Intel DB and awards core/rarePart/gold
    const coreBefore = s.resources.core;
    const rareBefore = s.resources.rarePart;
    boss!.hp = 0;
    stepCombat(s, 0.05, IDLE_INPUT);
    expect(s.intel.boss.kills).toBe(1);
    expect(s.resources.core).toBeGreaterThanOrEqual(coreBefore + 12);
    expect(s.resources.rarePart).toBeGreaterThanOrEqual(rareBefore + 6);

    // Test Boss trigger sets closed siege with Boss
    s.zombies = [];
    expect(spawnBossWaveTest(s).ok).toBe(true);
    expect(s.zombies.some((z) => z.tier === 'boss')).toBe(true);
    expect(s.phase).toBe('closed');
  });

  it('analyzes monster intel weaknesses to deal +18% damage against analyzed tiers', () => {
    const s = createInitialState(88);
    expect(getIntelDamageMult(s, 'boss')).toBe(1);

    const coreBefore = s.resources.core;
    expect(analyzeMonsterIntel(s, 'boss').ok).toBe(true);
    expect(s.intel.boss.analyzed).toBe(true);
    expect(s.resources.core).toBe(coreBefore - 4);
    expect(getIntelDamageMult(s, 'boss')).toBeCloseTo(1.18, 2);
    expect(analyzeMonsterIntel(s, 'boss').ok).toBe(false);

    // Verify player projectile deals boosted damage to analyzed Boss
    s.phase = 'window';
    s.shelter.outerGateOpen = true;
    const b1 = makeTestZombie(601, 'boss', -120);
    s.zombies = [b1];
    s.player.x = -20;
    s.projectiles.push({
      id: 700,
      owner: 'player',
      weapon: 'pulse',
      x: -110,
      y: -30,
      vx: -900,
      vy: 0,
      damage: 100,
      pierceArmor: true,
      pierceIsolation: true,
      knockback: 0,
      life: 1,
    });
    stepCombat(s, 0.03, IDLE_INPUT);
    expect(b1.hp).toBe(ZOMBIE_TYPES.boss.hp - 118);
  });

  it('rescues field survivors and applies farming, engineering, and security role effects', () => {
    const s = createInitialState(99);
    const lin = s.survivors.find((x) => x.id === 'surv-lin')!;
    const chen = s.survivors.find((x) => x.id === 'surv-chen')!;
    const zhao = s.survivors.find((x) => x.id === 'surv-zhao')!;

    expect(rescueSurvivor(s, lin.id).ok).toBe(true);
    expect(rescueSurvivor(s, chen.id).ok).toBe(true);
    expect(rescueSurvivor(s, zhao.id).ok).toBe(true);

    // Assign roles: farming, engineering, security
    expect(assignSurvivorRole(s, lin.id, 'farming').ok).toBe(true);
    expect(assignSurvivorRole(s, chen.id, 'engineering').ok).toBe(true);
    expect(assignSurvivorRole(s, zhao.id, 'security').ok).toBe(true);

    // Farming (+2.5 food, +1.5 water) with 3 rescued (+3/+3 extra upkeep + 2/2 base)
    const m = computeShelterMetrics(s);
    expect(m.foodNetPerDay).toBeCloseTo(2.5 - (2 + 3), 2);
    expect(m.waterNetPerDay).toBeCloseTo(1.5 - (2 + 3), 2);

    // Engineering auto-repairs damaged outer gate during closed phase
    s.phase = 'closed';
    s.phaseDuration = 120;
    s.phaseTimer = 120;
    s.shelter.outerGateHp = 500;
    s.shelter.outerGateBreached = false;
    stepSimulation(s, 0.05, IDLE_INPUT, false);
    stepSimulation(s, 0.05, IDLE_INPUT, false);
    expect(s.shelter.outerGateHp).toBeGreaterThan(500);

    // Security boosts rooftop laser damage (+12% per guard)
    s.tech.modules.aerial_defense = true;
    s.shelter.rooftopLaserLevel = 1;
    s.shelter.rooftopLaserCooldown = 0;
    const white = makeTestZombie(801, 'white', -200);
    white.hp = 500;
    s.zombies = [white];
    stepCombat(s, 0.05, IDLE_INPUT);
    // Lv.1 laser base = 58; with 1 guard (+12%) = Math.round(58 * 1.12) = 65
    expect(500 - white.hp).toBeGreaterThanOrEqual(64);
  });

  it('migrates to deep mountain fortress once prerequisites met, fortifies gates, and persists', () => {
    const s = createInitialState(105);
    expect(migrateMountainFortress(s).ok).toBe(false);

    unlockModule(s, 'b1_excavation');
    excavateFloor(s, 'B1');
    unlockModule(s, 'b2_excavation');
    excavateFloor(s, 'B2');
    unlockModule(s, 'b3_excavation');
    excavateFloor(s, 'B3');
    unlockModule(s, 'mountain_vein');

    const baseBossHit = computeGateHitDamage(makeTestZombie(901, 'boss', -20), false, 1, false);
    const maxHpBefore = s.shelter.outerGateMaxHp;
    expect(migrateMountainFortress(s).ok).toBe(true);
    expect(s.shelter.mountainFortressMigrated).toBe(true);
    expect(s.shelter.outerGateMaxHp).toBe(maxHpBefore + 1000);
    expect(s.shelter.outerGateHp).toBe(s.shelter.outerGateMaxHp);

    const migBossHit = computeGateHitDamage(makeTestZombie(902, 'boss', -20), false, 1, true);
    expect(migBossHit).toBeCloseTo(baseBossHit * 0.55, 2);

    // Persists across save roundtrip and death rewind
    const roundTrip = deserializeState(serializeState(s));
    expect(roundTrip?.shelter.mountainFortressMigrated).toBe(true);

    s.phase = 'window';
    triggerDeathRewind(s, 'test');
    expect(s.shelter.mountainFortressMigrated).toBe(true);
  });
});
