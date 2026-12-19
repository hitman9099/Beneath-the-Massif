import { describe, expect, it } from 'vitest';
import { createInitialState } from '../src/core/state';
import { enterClosedPhase } from '../src/core/simulation';
import {
  firePlayerWeapon,
  reloadPlayerWeapon,
  stepCombat,
  throwSmokeGrenade,
  triggerMeleeShove,
} from '../src/systems/combat';
import type { InputState } from '../src/core/types';

const noInput: InputState = {
  left: false, right: false, up: false, down: false, sprint: false,
  interact: false, fire: false, reload: false, shove: false, smoke: false,
  aimX: 100, aimY: -40,
};

describe('combat, isolation gate pierce & 4-tier zombie AI', () => {
  it('blocks Tier-1/2/3 bullets and zombies at closed Isolation Gate while allowing Tier-4 pulse rifle through', () => {
    const s = createInitialState(10);
    enterClosedPhase(s);
    s.shelter.outerGateOpen = false;
    s.shelter.outerGateBreached = true;
    s.shelter.outerGateHp = 0;
    s.tech.modules.turret_isolation = true;
    s.shelter.isolationGateOpen = false;
    s.player.x = 600;
    s.player.floor = '0F';

    s.zombies.push({
      id: 1, tier: 'armored', x: 240, y: 0, vx: 0,
      hp: 100, maxHp: 100, speed: 55, damage: 15, attackCd: 0, corroding: false, stunnedUntil: 0,
    });

    for (let i = 0; i < 40; i++) stepCombat(s, 0.05, noInput);
    expect(s.zombies[0].x).toBeLessThanOrEqual(360);

    s.player.weapon = 'pistol';
    s.player.mag.pistol = 12;
    expect(firePlayerWeapon(s)).toBe(true);
    for (let i = 0; i < 20; i++) stepCombat(s, 0.05, noInput);
    expect(s.zombies[0].hp).toBe(100);

    s.tech.craftedWeapons.pulse = true;
    s.player.weapon = 'pulse';
    s.player.mag.pulse = 20;
    expect(firePlayerWeapon(s)).toBe(true);
    for (let i = 0; i < 20; i++) stepCombat(s, 0.05, noInput);
    expect(s.zombies[0].hp).toBeLessThan(100);
  });

  it('prevents muzzle-spawn gunfire and melee shove bypass when standing right at x=18 or x=378 against closed gates', () => {
    const s = createInitialState(12);
    enterClosedPhase(s);
    s.tech.modules.turret_isolation = true;
    s.shelter.outerGateOpen = false;
    s.shelter.outerGateBreached = false;
    s.shelter.isolationGateOpen = false;

    // Zombie just outside Outer Gate at x = -22, player pressed against inside of Outer Gate at x = 18
    s.player.x = 18;
    s.player.aimAngle = Math.PI;
    s.player.weapon = 'pistol';
    s.player.mag.pistol = 12;
    s.zombies.push({
      id: 10, tier: 'white', x: -22, y: 0, vx: 0,
      hp: 60, maxHp: 60, speed: 50, damage: 8, attackCd: 0, corroding: false, stunnedUntil: 0,
    });
    firePlayerWeapon(s);
    triggerMeleeShove(s);
    for (let i = 0; i < 10; i++) stepCombat(s, 0.05, { ...noInput, aimX: -100, aimY: -40 });
    expect(s.zombies[0].hp).toBe(60);

    // Zombie in breach buffer at x = 340, player pressed against Isolation Gate at x = 378 with shotgun
    s.shelter.outerGateBreached = true;
    s.player.x = 378;
    s.tech.craftedWeapons.shotgun = true;
    s.player.weapon = 'shotgun';
    s.player.mag.shotgun = 6;
    s.zombies[0].x = 340;
    firePlayerWeapon(s);
    triggerMeleeShove(s);
    for (let i = 0; i < 10; i++) stepCombat(s, 0.05, { ...noInput, aimX: 200, aimY: -40 });
    expect(s.zombies[0].hp).toBe(60);
  });

  it('prevents high-speed pulse projectile tunneling at dt=0.05 and consumes 2 ammo per shotgun shell', () => {
    const s = createInitialState(13);
    s.player.x = -300;
    s.player.aimAngle = 0;
    s.tech.craftedWeapons.pulse = true;
    s.player.weapon = 'pulse';
    s.player.mag.pulse = 24;
    // Place zombie 35px ahead so 69px/step pulse travel crosses cleanly
    s.zombies.push({
      id: 11, tier: 'white', x: -230, y: 0, vx: 0,
      hp: 60, maxHp: 60, speed: 0, damage: 8, attackCd: 0, corroding: false, stunnedUntil: 0,
    });
    firePlayerWeapon(s);
    for (let i = 0; i < 5; i++) stepCombat(s, 0.05, { ...noInput, aimX: 0, aimY: -42 });
    expect(s.zombies[0].hp).toBeLessThan(60);

    // Shotgun reload consumes ammoPerShot (2) per shell
    s.tech.craftedWeapons.shotgun = true;
    s.player.weapon = 'shotgun';
    s.player.mag.shotgun = 5;
    s.resources.ammo = 10;
    expect(reloadPlayerWeapon(s)).toBe(true);
    for (let i = 0; i < 50; i++) stepCombat(s, 0.05, noInput);
    expect(s.player.mag.shotgun).toBe(6);
    expect(s.resources.ammo).toBe(8);
  });

  it('handles Space melee shove knockback, Q smoke stealth suppression, and 0F turret auto-fire', () => {
    const s = createInitialState(11);
    s.player.x = -200;
    s.zombies.push({
      id: 2, tier: 'runner', x: -165, y: 0, vx: 0,
      hp: 40, maxHp: 40, speed: 150, damage: 12, attackCd: 0, corroding: false, stunnedUntil: 0,
    });

    expect(triggerMeleeShove(s)).toBe(true);
    expect(s.zombies[0].x).toBeGreaterThan(-165);

    s.tech.skills.smoke = true;
    s.player.smokeCount = 1;
    expect(throwSmokeGrenade(s)).toBe(true);
    expect(s.smokeClouds).toHaveLength(1);
    expect(s.player.smokeCount).toBe(0);

    s.tech.modules.turret_isolation = true;
    s.shelter.turretBuilt = true;
    s.resources.ammo = 10;
    s.zombies[0].x = -120;
    const ev = stepCombat(s, 0.05, noInput);
    expect(ev.turretFired || s.resources.ammo < 10).toBe(true);
  });
});
