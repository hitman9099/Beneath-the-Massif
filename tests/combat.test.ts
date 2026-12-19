import { describe, expect, it } from 'vitest';
import { createInitialState } from '../src/core/state';
import { enterClosedPhase } from '../src/core/simulation';
import {
  computeGateHitDamage,
  firePlayerWeapon,
  getPlayerMuzzleWorldPos,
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

  it('triggers zombie roar, player hurt cry, bite audio and attack/hurt/recoil animation timers', () => {
    const s = createInitialState(14);
    s.player.x = -200;
    s.player.hp = 100;
    s.zombies.push({
      id: 21, tier: 'green', x: -195, y: 0, vx: 0,
      hp: 80, maxHp: 80, speed: 60, damage: 14, attackCd: 0, corroding: false, stunnedUntil: 0,
    });
    const ev = stepCombat(s, 0.05, { ...noInput, aimX: -100, aimY: -40 });
    expect(ev.hitPlayer).toBe(true);
    expect(s.audioQueue).toContain('zombie_attack');
    expect(s.audioQueue).toContain('player_hurt');
    expect(s.audioQueue).toContain('zombie_bite');
    expect(s.zombies[0].attackAnimTimer).toBeGreaterThan(0);
    expect(s.player.hurtTimer).toBeGreaterThan(0);

    // Firing & shoving drive player recoil/shove animation timers
    s.player.mag.pistol = 12;
    expect(firePlayerWeapon(s)).toBe(true);
    expect(s.player.recoilTimer).toBeGreaterThan(0);
    expect(triggerMeleeShove(s)).toBe(true);
    expect(s.player.shoveAnimTimer).toBeGreaterThan(0);

    // Gate attack triggers door_bang + zombie_attack + attackAnimTimer
    const g = createInitialState(15);
    enterClosedPhase(g);
    g.audioQueue.length = 0;
    g.zombies.push({
      id: 22, tier: 'white', x: -18, y: 0, vx: 0,
      hp: 50, maxHp: 50, speed: 50, damage: 8, attackCd: 0, corroding: false, stunnedUntil: 0,
    });
    const gev = stepCombat(g, 0.05, noInput);
    expect(gev.gateBanged).toBe(true);
    expect(g.audioQueue).toContain('door_bang');
    expect(g.audioQueue).toContain('zombie_attack');
    expect(g.zombies[0].attackAnimTimer).toBeGreaterThan(0);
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

  it('approaches closed outer and isolation gates from afar without stopping short of attack range', () => {
    const s = createInitialState(16);
    enterClosedPhase(s);
    s.audioQueue.length = 0;
    s.zombies.push(
      {
        id: 101, tier: 'white', x: -200, y: 0, vx: 0,
        hp: 60, maxHp: 60, speed: 50, damage: 10, attackCd: 0, corroding: false, stunnedUntil: 0,
      },
      {
        id: 102, tier: 'green', x: -240, y: 0, vx: 0,
        hp: 90, maxHp: 90, speed: 55, damage: 14, attackCd: 0, corroding: false, stunnedUntil: 0,
      },
    );

    for (let i = 0; i < 120; i++) {
      stepCombat(s, 0.05, noInput);
    }

    expect(s.shelter.outerGateHp).toBeLessThan(s.shelter.outerGateMaxHp);
    expect(s.audioQueue).toContain('door_bang');
    expect(s.audioQueue).toContain('zombie_attack');
    const attackers = s.zombies.filter((z) => (z.id === 101 || z.id === 102) && z.x >= -48 && z.x <= 0);
    expect(attackers.length).toBeGreaterThanOrEqual(1);
    expect(attackers.some((z) => z.attackKind === 'slam')).toBe(true);

    // Closed Isolation Gate approach from breach area
    const iso = createInitialState(17);
    enterClosedPhase(iso);
    iso.shelter.outerGateBreached = true;
    iso.shelter.outerGateHp = 0;
    iso.tech.modules.turret_isolation = true;
    iso.shelter.isolationGateOpen = false;
    iso.player.x = 600;
    iso.zombies.push({
      id: 201, tier: 'armored', x: 220, y: 0, vx: 0,
      hp: 150, maxHp: 150, speed: 55, damage: 16, attackCd: 0, corroding: false, stunnedUntil: 0,
    });

    for (let i = 0; i < 80; i++) {
      stepCombat(iso, 0.05, noInput);
    }

    expect(iso.shelter.isolationGateHp).toBeLessThan(iso.shelter.isolationGateMaxHp);
    expect(iso.zombies.find((z) => z.id === 201)?.attackKind).toBe('slam');
  });

  it('holds the closed outer blast gate intact across a full 120s Day-1 night siege while acid/armored threats deal higher damage', () => {
    const s = createInitialState(18);
    enterClosedPhase(s);
    s.shelter.turretBuilt = false;
    s.player.x = 500;

    // Simulate full 120s Day 1 closed night (2400 steps * 0.05s) without any repair or traps
    let everBreached = false;
    for (let i = 0; i < 2400; i++) {
      s.elapsedTime += 0.05;
      stepCombat(s, 0.05, noInput);
      if (s.shelter.outerGateBreached) everBreached = true;
    }

    expect(everBreached).toBe(false);
    expect(s.phase).toBe('closed');
    expect(s.player.hp).toBe(s.player.maxHp);
    expect(s.shelter.outerGateBreached).toBe(false);
    expect(s.shelter.outerGateHp).toBeLessThan(s.shelter.outerGateMaxHp);
    expect(s.shelter.outerGateHp).toBeGreaterThanOrEqual(s.shelter.outerGateMaxHp * 0.25);

    const whiteDmg = computeGateHitDamage({
      id: 1, tier: 'white', x: -20, y: 0, vx: 0,
      hp: 46, maxHp: 46, speed: 58, damage: 8, attackCd: 0, corroding: false, stunnedUntil: 0,
    });
    const acidDmg = computeGateHitDamage({
      id: 2, tier: 'acid', x: -20, y: 0, vx: 0,
      hp: 125, maxHp: 125, speed: 72, damage: 18, attackCd: 0, corroding: true, stunnedUntil: 0,
    });
    expect(acidDmg).toBeGreaterThan(whiteDmg * 10);
  });

  it('spawns projectiles and tracers directly from the gun muzzle at barrel height while keeping closed-gate protection', () => {
    const s = createInitialState(19);
    s.player.x = -300;
    s.player.y = 0;
    s.player.facing = -1;
    s.player.aimAngle = Math.PI;
    s.player.weapon = 'pistol';
    s.player.mag.pistol = 12;

    const muzzleLeft = getPlayerMuzzleWorldPos(s);
    expect(muzzleLeft.x).toBeLessThan(s.player.x - 15);
    expect(muzzleLeft.y).toBeLessThan(-60);
    expect(muzzleLeft.y).toBeGreaterThan(-72);

    expect(firePlayerWeapon(s)).toBe(true);
    expect(s.projectiles[0].x).toBeCloseTo(muzzleLeft.x, 2);
    expect(s.projectiles[0].y).toBeCloseTo(muzzleLeft.y, 2);
    expect(s.tracers[0].x1).toBeCloseTo(muzzleLeft.x, 2);
    expect(s.tracers[0].y1).toBeCloseTo(muzzleLeft.y, 2);

    // Flip right and switch to Pulse rifle
    s.tech.craftedWeapons.pulse = true;
    s.player.weapon = 'pulse';
    s.player.mag.pulse = 20;
    s.player.fireCd = 0;
    s.player.facing = 1;
    s.player.aimAngle = 0;

    const muzzleRight = getPlayerMuzzleWorldPos(s);
    expect(muzzleRight.x).toBeGreaterThan(s.player.x + 25);
    expect(firePlayerWeapon(s)).toBe(true);
    expect(s.projectiles[1].x).toBeCloseTo(muzzleRight.x, 2);
    expect(s.projectiles[1].y).toBeCloseTo(muzzleRight.y, 2);
    expect(s.tracers[1].x1).toBeCloseTo(muzzleRight.x, 2);
    expect(s.tracers[1].y1).toBeCloseTo(muzzleRight.y, 2);
  });
});
