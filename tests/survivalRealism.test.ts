import { describe, expect, it } from 'vitest';
import {
  computeIntruderAlert,
  enterClosedPhase,
  startWindowPhase,
  stepSimulation,
  triggerDeathRewind,
} from '../src/core/simulation';
import { createInitialState } from '../src/core/state';
import type { InputState } from '../src/core/types';
import { stepCombat } from '../src/systems/combat';
import { commitWindowEarly, toggleOuterGate } from '../src/systems/shelter';

const idleInput: InputState = {
  left: false, right: false, up: false, down: false, sprint: false,
  interact: false, fire: false, reload: false, shove: false, smoke: false,
  aimX: 200, aimY: -40,
};

describe('zombie wandering, open-gate intruder alarms, trapped zombies & GAME OVER', () => {
  it('switches ordinary zombies to wandering outside after brief gate pounding, and re-aggros when leaving or opening gate', () => {
    const s = createInitialState(61);
    enterClosedPhase(s);
    s.spawnTimer = 99;
    s.player.x = 500;
    s.zombies.push({
      id: 701, tier: 'white', x: -22, y: 0, vx: 0,
      hp: 46, maxHp: 46, speed: 58, damage: 8, attackCd: 0, corroding: false, stunnedUntil: 0,
    });

    for (let i = 0; i < 200; i++) {
      s.elapsedTime += 0.05;
      stepCombat(s, 0.05, idleInput);
    }

    const hpAfterBriefSiege = s.shelter.outerGateHp;
    expect(hpAfterBriefSiege).toBeLessThan(s.shelter.outerGateMaxHp);
    expect(s.zombies[0].aiState).toBe('wander');
    expect(s.zombies[0].x).toBeLessThan(-60);

    // Extra 5s passes without further gate pounding while wandering outside
    for (let i = 0; i < 100; i++) {
      s.elapsedTime += 0.05;
      stepCombat(s, 0.05, idleInput);
    }
    expect(s.shelter.outerGateHp).toBe(hpAfterBriefSiege);

    // Opening outer gate or venturing out immediately triggers chase re-aggro
    s.shelter.outerGateOpen = true;
    s.player.x = -200;
    stepCombat(s, 0.05, idleInput);
    expect(s.zombies[0].aiState).toBe('chase');
  });

  it('keeps zombies lured inside 0F trapped indoors when closing the outer blast gate', () => {
    const s = createInitialState(62);
    startWindowPhase(s);
    s.player.x = 420;
    s.zombies.push(
      {
        id: 710, tier: 'white', x: 60, y: 0, vx: 0,
        hp: 46, maxHp: 46, speed: 58, damage: 8, attackCd: 5, corroding: false, stunnedUntil: 0,
      },
      {
        id: 711, tier: 'runner', x: 140, y: 0, vx: 0,
        hp: 58, maxHp: 58, speed: 146, damage: 13, attackCd: 5, corroding: false, stunnedUntil: 0,
      },
    );

    expect(toggleOuterGate(s).ok).toBe(true);
    expect(s.zombies).toHaveLength(2);
    expect(s.zombies[0].x).toBeGreaterThanOrEqual(20);
    expect(s.zombies[1].x).toBeGreaterThanOrEqual(20);

    // Re-open & commit early -> still kept indoors!
    toggleOuterGate(s);
    commitWindowEarly(s);
    expect(s.zombies).toHaveLength(2);
    expect(s.zombies[0].x).toBeGreaterThanOrEqual(20);
    expect(s.zombies[1].x).toBeGreaterThanOrEqual(20);
  });

  it('detects open-gate proximity warnings and red interior intruder alarms via computeIntruderAlert', () => {
    const s = createInitialState(63);
    expect(computeIntruderAlert(s).level).toBe('none');
    expect(computeIntruderAlert(s).wallStrobe).toBe(false);

    s.shelter.outerGateOpen = true;
    s.zombies.push({
      id: 720, tier: 'white', x: -40, y: 0, vx: 0,
      hp: 46, maxHp: 46, speed: 58, damage: 8, attackCd: 0, corroding: false, stunnedUntil: 0,
    });
    const warn = computeIntruderAlert(s);
    expect(warn.level).toBe('warn');
    expect(warn.wallStrobe).toBe(true);

    // Zombie enters shelter -> red intruder alert whether gate is open or closed
    s.zombies[0].x = 90;
    s.shelter.outerGateOpen = false;
    const intr = computeIntruderAlert(s);
    expect(intr.level).toBe('intruder');
    expect(intr.insideCount).toBe(1);
    expect(intr.wallStrobe).toBe(true);
  });

  it('triggers explicit GAME OVER modal on lethal bite without auto-rewinding until Continue is chosen', () => {
    const s = createInitialState(64);
    startWindowPhase(s);
    s.player.x = -120;
    s.player.hp = 5;
    s.zombies.push({
      id: 730, tier: 'green', x: -115, y: 0, vx: 0,
      hp: 105, maxHp: 105, speed: 62, damage: 14, attackCd: 0, corroding: false, stunnedUntil: 0,
    });

    stepCombat(s, 0.05, idleInput);
    expect(s.player.hp).toBe(0);
    expect(s.activeModal).toBe('gameover');
    expect((s.gameOverReason ?? '').length).toBeGreaterThan(0);

    // Simulation pauses cleanly while GAME OVER screen is displayed
    const timerBefore = s.phaseTimer;
    stepSimulation(s, 0.05, idleInput);
    expect(s.phaseTimer).toBe(timerBefore);
    expect(s.activeModal).toBe('gameover');

    // Explicit Continue triggers rebirth rewind & clears GAME OVER modal
    triggerDeathRewind(s, s.gameOverReason || '战斗重伤阵亡');
    expect(s.activeModal).toBeNull();
    expect(s.player.hp).toBe(s.player.maxHp);
  });

  it('applies hunger/thirst stress and HP pressure during closed night when food & water run out', () => {
    const s = createInitialState(65);
    enterClosedPhase(s);
    s.resources.food = 0;
    s.resources.water = 0;
    s.player.hp = 80;
    s.player.stress = 10;

    for (let i = 0; i < 120; i++) {
      stepSimulation(s, 0.05, idleInput);
    }

    expect(s.player.stress).toBeGreaterThan(10);
    expect(s.player.hp).toBeLessThan(80);
    expect(s.player.hp).toBeGreaterThanOrEqual(15);
  });
});
