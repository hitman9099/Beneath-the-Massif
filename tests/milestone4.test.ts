import { describe, expect, it } from 'vitest';
import { WORLD, ZOMBIE_TYPES } from '../src/core/constants';
import {
  computeIntruderAlert,
  computeShelterMetrics,
  enterClosedPhase,
  stepSimulation,
  triggerDeathRewind,
} from '../src/core/simulation';
import { createInitialState, deserializeState, serializeState } from '../src/core/state';
import type { InputState, Zombie } from '../src/core/types';
import { computeGateHitDamage, stepCombat } from '../src/systems/combat';
import {
  deployInteriorDefense,
  dismantleInteriorDefense,
  maintainRoom,
  repairInteriorDefense,
  setLightingTheme,
  spawnRaiderRaidTest,
  unlockDecor,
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
    corroding: tier === 'acid',
    stunnedUntil: 0,
    aiState: 'chase',
  };
}

describe('Milestone 4: Interior Defenses, Raiders, Expeditions, Apex Tech & Decor', () => {
  it('deploys, powers, fires, repairs, and dismantles all 4 interior shelter defenses', () => {
    const s = createInitialState(301);
    enterClosedPhase(s);
    s.player.x = WORLD.BRAIN_X;

    expect(deployInteriorDefense(s, 'int-1', 'auto_sentry').ok).toBe(true);
    expect(deployInteriorDefense(s, 'int-2', 'laser_tripwire').ok).toBe(true);
    expect(deployInteriorDefense(s, 'int-3', 'tesla_coil').ok).toBe(true);
    expect(deployInteriorDefense(s, 'int-4', 'steel_barricade').ok).toBe(true);

    // Total interior power draw = 8 + 4 + 10 + 0 = 22W <= 30W base
    const m = computeShelterMetrics(s);
    expect(m.powerLoad).toBe(22);
    expect(s.shelter.blackout).toBe(false);

    // Breach outer gate and place zombie right on int-2/int-3 inside 0F
    s.shelter.outerGateBreached = true;
    const z = makeZombie(1201, 'armored', 290); // right on int-2 laser tripwire and near int-1 & int-3!
    const hpBefore = z.hp;
    s.zombies.push(z);
    stepCombat(s, 0.05, IDLE_INPUT);

    // Laser tripwire burns & stuns, tesla coil & auto_sentry fire
    expect(z.hp).toBeLessThan(hpBefore);
    expect(z.stunnedUntil).toBeGreaterThan(s.elapsedTime);

    // Place zombie advancing on int-4 steel_barricade (x = 740) and verify physical block + repair + dismantle
    const zBar = makeZombie(1202, 'green', 715);
    zBar.attackCd = 0;
    s.zombies.push(zBar);
    for (let i = 0; i < 4; i++) stepCombat(s, 0.05, IDLE_INPUT);
    const barSlot = s.shelter.interiorDefenses!.find((d) => d.id === 'int-4')!;
    expect(zBar.x).toBeLessThanOrEqual(barSlot.x);
    expect(barSlot.hp).toBeLessThan(barSlot.maxHp);

    expect(repairInteriorDefense(s, 'int-4').ok).toBe(true);
    expect(barSlot.hp).toBe(barSlot.maxHp);

    const scrapBefore = s.resources.scrap;
    expect(dismantleInteriorDefense(s, 'int-4').ok).toBe(true);
    expect(barSlot.kind).toBeNull();
    expect(s.resources.scrap).toBeGreaterThan(scrapBefore);
  });

  it('spawns hostile human raiders, triggers intruder alert when inside, and rewards rich loot on kill', () => {
    const s = createInitialState(302);
    expect(spawnRaiderRaidTest(s).ok).toBe(true);
    expect((s.raiders ?? []).length).toBeGreaterThanOrEqual(4);
    expect(s.phase).toBe('closed');

    // Move rifleman right up to shoot while gate is closed -> enemy bullet is blocked by closed outer gate
    s.player.x = 600;
    const rifleman = s.raiders!.find((r) => r.kind === 'rifleman')!;
    rifleman.x = -120;
    rifleman.fireCd = 0;
    for (let i = 0; i < 12; i++) stepCombat(s, 0.05, IDLE_INPUT);
    expect(s.player.hp).toBe(s.player.maxHp);

    // Raider inside 0F triggers computeIntruderAlert 'intruder'
    rifleman.x = 120;
    expect(computeIntruderAlert(s).level).toBe('intruder');

    // Player bullet kills interior raider and awards gold/ammo
    const goldBefore = s.resources.gold;
    const ammoBefore = s.resources.ammo;
    s.projectiles.push({
      id: 9901,
      owner: 'player',
      weapon: 'pulse',
      x: 100,
      y: -50,
      vx: 900,
      vy: 0,
      damage: 500,
      pierceArmor: true,
      pierceIsolation: true,
      knockback: 0,
      life: 1,
    });
    stepCombat(s, 0.05, IDLE_INPUT);
    expect(s.resources.gold).toBeGreaterThanOrEqual(goldBefore + 25);
    expect(s.resources.ammo).toBeGreaterThanOrEqual(ammoBefore + 10);
  });

  it('includes expedition landmarks and applies quantum_shield & orbital_relay endgame tech effects', () => {
    const s = createInitialState(303);
    const exps = s.lootNodes.filter((n) => n.isExpedition);
    expect(exps.length).toBeGreaterThanOrEqual(2);

    const sample = makeZombie(1301, 'boss', -20);
    const baseHit = computeGateHitDamage(sample, false, 1, false, false);
    expect(unlockModule(s, 'quantum_shield').ok).toBe(true);
    const shieldHit = computeGateHitDamage(sample, false, 1, false, true);
    expect(shieldHit).toBeCloseTo(baseHit * 0.75, 2);

    // Closed-phase shield regeneration restores damaged outer gate HP
    enterClosedPhase(s);
    s.shelter.outerGateHp = 800;
    stepSimulation(s, 0.05, IDLE_INPUT, false);
    stepSimulation(s, 0.05, IDLE_INPUT, false);
    expect(s.shelter.outerGateHp).toBeGreaterThan(800);

    // Orbital relay boosts interior auto_sentry damage by +35%
    deployInteriorDefense(s, 'int-1', 'auto_sentry');
    s.shelter.outerGateBreached = true;
    const zNoRelay = makeZombie(1302, 'armored', 180);
    zNoRelay.hp = 500;
    s.zombies = [zNoRelay];
    stepCombat(s, 0.05, IDLE_INPUT);
    const dmgBase = 500 - zNoRelay.hp;

    expect(unlockModule(s, 'orbital_relay').ok).toBe(true);
    s.shelter.interiorDefenses!.find((d) => d.id === 'int-1')!.cooldown = 0;
    const zWithRelay = makeZombie(1303, 'armored', 180);
    zWithRelay.hp = 500;
    s.zombies = [zWithRelay];
    stepCombat(s, 0.05, IDLE_INPUT);
    const dmgRelay = 500 - zWithRelay.hp;
    expect(dmgRelay).toBeGreaterThan(dmgBase);
  });

  it('unlocks decor & lighting themes, lowers maintenance stamina with coffee_bar, and persists', () => {
    const s = createInitialState(304);
    expect(unlockDecor(s, 'warm_rugs').ok).toBe(true);
    expect(unlockDecor(s, 'aquarium_wall').ok).toBe(true);
    expect(unlockDecor(s, 'coffee_bar').ok).toBe(true);
    expect(unlockDecor(s, 'bookshelf_lounge').ok).toBe(true);
    expect(setLightingTheme(s, 'warm_home').ok).toBe(true);

    // Coffee bar reduces manual room maintenance stamina from 8 to 5
    s.shelter.unlockedFloors.B1 = true;
    const slot = s.shelter.slots.find((x) => x.id === 'B1-1')!;
    slot.room = 'warehouse';
    slot.fatigue = 50;
    s.player.stamina = 100;
    expect(maintainRoom(s, 'B1-1').ok).toBe(true);
    expect(s.player.stamina).toBe(95);

    // Decor multiplies indoor stress relief
    s.player.x = WORLD.BRAIN_X;
    s.player.stress = 60;
    stepSimulation(s, 0.05, IDLE_INPUT, false);
    expect(s.player.stress).toBeLessThan(60 - 0.12);

    const roundTrip = deserializeState(serializeState(s));
    expect(roundTrip?.shelter.decor?.lightingTheme).toBe('warm_home');
    expect(roundTrip?.shelter.decor?.unlocked.aquarium_wall).toBe(true);

    s.phase = 'window';
    triggerDeathRewind(s, 'test');
    expect(s.shelter.decor?.lightingTheme).toBe('warm_home');
    expect(s.raiders ?? []).toHaveLength(0);
  });
});
