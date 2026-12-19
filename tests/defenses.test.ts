import { describe, expect, it } from 'vitest';
import { DEFENSE_TIERS } from '../src/core/constants';
import { computeShelterMetrics, enterClosedPhase } from '../src/core/simulation';
import { createInitialState } from '../src/core/state';
import type { InputState } from '../src/core/types';
import { computeGateHitDamage, stepCombat } from '../src/systems/combat';
import { buildTurret, unlockModule, upgradeDefense } from '../src/systems/shelter';

const idleInput: InputState = {
  left: false, right: false, up: false, down: false, sprint: false,
  interact: false, fire: false, reload: false, shove: false, smoke: false,
  aimX: 200, aimY: -40,
};

describe('progressive fortress defense upgrades, rooftop laser, drone & shock grid', () => {
  it('upgrades outer gate Lv.1->4, scaling maxHp and lowering damage per hit', () => {
    const s = createInitialState(50);
    s.resources.scrap = 500;
    s.resources.electronics = 100;
    s.resources.core = 20;
    s.resources.rarePart = 20;

    const sampleZombie = {
      id: 1, tier: 'acid' as const, x: -20, y: 0, vx: 0,
      hp: 125, maxHp: 125, speed: 72, damage: 18, attackCd: 0, corroding: true, stunnedUntil: 0,
    };
    const dmgLv1 = computeGateHitDamage(sampleZombie, false, 1);

    expect(upgradeDefense(s, 'outer_gate').ok).toBe(true);
    expect(s.shelter.outerGateLevel).toBe(2);
    expect(s.shelter.outerGateMaxHp).toBe(DEFENSE_TIERS.outer_gate.maxHp[2]);
    expect(s.shelter.outerGateHp).toBe(1500);

    expect(upgradeDefense(s, 'outer_gate').ok).toBe(true);
    expect(s.shelter.outerGateLevel).toBe(3);
    expect(upgradeDefense(s, 'outer_gate').ok).toBe(true);
    expect(s.shelter.outerGateLevel).toBe(4);
    expect(s.shelter.outerGateMaxHp).toBe(3200);
    expect(upgradeDefense(s, 'outer_gate').ok).toBe(false); // capped at Lv.4

    const dmgLv4 = computeGateHitDamage(sampleZombie, false, 4);
    expect(dmgLv4).toBeLessThan(dmgLv1 * 0.5);
  });

  it('enforces aerial_defense module prerequisite for rooftop laser & drone and tracks power load', () => {
    const s = createInitialState(51);
    s.resources.scrap = 500;
    s.resources.electronics = 100;
    s.resources.core = 20;
    s.resources.rarePart = 20;

    expect(upgradeDefense(s, 'rooftop_laser').ok).toBe(false);
    expect(upgradeDefense(s, 'drone').ok).toBe(false);

    expect(unlockModule(s, 'aerial_defense').ok).toBe(true);
    const baseLoad = computeShelterMetrics(s).powerLoad;

    expect(upgradeDefense(s, 'rooftop_laser').ok).toBe(true);
    expect(s.shelter.rooftopLaserLevel).toBe(1);
    expect(upgradeDefense(s, 'drone').ok).toBe(true);
    expect(s.shelter.droneLevel).toBe(1);

    const newLoad = computeShelterMetrics(s).powerLoad;
    expect(newLoad).toBe(
      baseLoad + DEFENSE_TIERS.rooftop_laser.powerW[1] + DEFENSE_TIERS.drone.powerW[1],
    );

    // Backward-compatible buildTurret aligns with turretLevel
    expect(unlockModule(s, 'turret_isolation').ok).toBe(true);
    expect(buildTurret(s).ok).toBe(true);
    expect(s.shelter.turretBuilt).toBe(true);
    expect(s.shelter.turretLevel).toBe(1);
    expect(upgradeDefense(s, 'turret').ok).toBe(true);
    expect(s.shelter.turretLevel).toBe(2);
  });

  it('fires rooftop laser at prioritized high-tier targets without spending ammo and stops on blackout', () => {
    const s = createInitialState(52);
    enterClosedPhase(s);
    s.tech.modules.aerial_defense = true;
    s.shelter.rooftopLaserLevel = 2; // pierce 2 targets
    s.shelter.rooftopLaserCooldown = 0;
    s.shelter.blackout = false;
    s.resources.ammo = 0;
    s.spawnTimer = 99;

    s.zombies.push(
      {
        id: 301, tier: 'white', x: -300, y: 0, vx: 0,
        hp: 46, maxHp: 46, speed: 58, damage: 8, attackCd: 5, corroding: false, stunnedUntil: 0,
      },
      {
        id: 302, tier: 'armored', x: -500, y: 0, vx: 0,
        hp: 260, maxHp: 260, speed: 44, damage: 24, attackCd: 5, corroding: false, stunnedUntil: 0,
      },
    );

    stepCombat(s, 0.05, idleInput);
    expect(s.zombies.find((z) => z.id === 302)!.hp).toBeLessThan(260);
    expect(s.resources.ammo).toBe(0);
    expect((s.laserBeams ?? []).length).toBeGreaterThanOrEqual(1);
    expect(s.audioQueue).toContain('laser_fire');

    // Halts completely during blackout
    s.shelter.blackout = true;
    s.shelter.rooftopLaserCooldown = 0;
    const hpBefore = s.zombies.find((z) => z.id === 302)!.hp;
    stepCombat(s, 0.05, idleInput);
    expect(s.zombies.find((z) => z.id === 302)!.hp).toBe(hpBefore);
  });

  it('launches autonomous surveillance/attack drone to scan, boost damage, fire and escort at Lv.3', () => {
    const s = createInitialState(53);
    enterClosedPhase(s);
    s.tech.modules.aerial_defense = true;
    s.shelter.droneLevel = 1;
    s.shelter.blackout = false;
    s.spawnTimer = 99;
    s.zombies.push({
      id: 401, tier: 'green', x: -320, y: 0, vx: 0,
      hp: 105, maxHp: 105, speed: 0, damage: 14, attackCd: 5, corroding: false, stunnedUntil: 0,
    });

    for (let i = 0; i < 60; i++) {
      s.elapsedTime += 0.05;
      stepCombat(s, 0.05, idleInput);
    }

    expect(s.shelter.drone.active).toBe(true);
    expect(s.shelter.drone.x).toBeLessThan(-100);
    expect(s.shelter.drone.scannedIds).toContain(401);
    expect(s.zombies[0].hp).toBeLessThan(105);
    expect(s.audioQueue).toContain('drone_shot');

    // At Lv.3 while player ventures deep outdoors, drone escorts player overhead
    s.shelter.droneLevel = 3;
    s.shelter.outerGateOpen = true;
    s.player.x = -1500;
    for (let i = 0; i < 60; i++) {
      s.elapsedTime += 0.05;
      stepCombat(s, 0.05, idleInput);
    }
    expect(Math.abs(s.shelter.drone.x - s.player.x)).toBeLessThan(260);
  });

  it('activates exterior shock grid & Lv.3 sonic pulse knockback in perimeter [-115, 0]', () => {
    const s = createInitialState(54);
    enterClosedPhase(s);
    s.shelter.shockGridLevel = 3;
    s.shelter.shockGridCooldown = 0;
    s.shelter.blackout = false;
    s.spawnTimer = 99;
    s.zombies.push({
      id: 501, tier: 'green', x: -50, y: 0, vx: 0,
      hp: 105, maxHp: 105, speed: 0, damage: 14, attackCd: 5, corroding: false, stunnedUntil: 0,
    });

    stepCombat(s, 0.05, idleInput);
    expect(s.zombies[0].hp).toBeLessThan(105);
    expect(s.zombies[0].x).toBeLessThan(-50); // Lv.3 sonic knockback pushes zombie left
    expect((s.sonicPulses ?? []).length).toBeGreaterThanOrEqual(1);
    expect(s.audioQueue).toContain('shock_zap');
    expect(s.audioQueue).toContain('sonic_pulse');
  });
});
