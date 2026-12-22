import { describe, expect, it } from 'vitest';
import { ASSET_MANIFEST } from '../src/assets/manifest';
import { WORLD } from '../src/core/constants';
import { createInitialState } from '../src/core/state';
import { applyLightningStrike, enterClosedPhase, stepSimulation } from '../src/core/simulation';
import type { InputState } from '../src/core/types';
import { computeAudioMixParams, computeProximityGain } from '../src/audio/soundEngine';
import { createRaider, firePlayerWeapon, stepCombat } from '../src/systems/combat';
import {
  computeWalkableUndergroundRange,
  rideElevatorToFloor,
  setWeatherTest,
  stepPlayerMovementAndLooting,
  useAirlockDisinfect,
} from '../src/systems/shelter';
import { hitTestWorldTarget, isCombatHoverTarget } from '../src/systems/worldInteract';
import { computeGuidanceObjective } from '../src/render/hud';

const noInput: InputState = {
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
  aimX: 240,
  aimY: -40,
};

describe('realistic ballistics floor isolation, proximity audio & world click-to-inspect', () => {
  it('blocks shots fired upward from B2 (pistol & railgun) at the ceiling concrete slab and never hits 0F zombies or raiders', () => {
    const s = createInitialState(77);
    enterClosedPhase(s);
    s.shelter.unlockedFloors.B1 = true;
    s.shelter.unlockedFloors.B2 = true;
    for (const c of s.shelter.rockGrid ?? []) {
      if (c.floor === 'B2' && c.col <= 4) c.state = 'dug';
    }
    s.player.floor = 'B2';
    s.player.x = 240;
    s.player.y = WORLD.FLOOR_Y.B2;
    s.player.aimAngle = -Math.PI / 2;
    s.player.weapon = 'pistol';
    s.player.mag.pistol = 12;

    s.zombies.push({
      id: 101,
      tier: 'white',
      x: 240,
      y: 0,
      vx: 0,
      hp: 100,
      maxHp: 100,
      speed: 25,
      damage: 8,
      attackCd: 0,
      corroding: false,
      stunnedUntil: 0,
    });

    expect(firePlayerWeapon(s)).toBe(true);
    expect(s.projectiles[0]?.floor).toBe('B2');

    for (let i = 0; i < 30; i++) {
      stepCombat(s, 0.05, noInput);
    }
    expect(s.zombies[0].hp).toBe(100);

    // Railgun instant beam fired straight upward from B2 also terminates at the B2 ceiling slab
    s.tech.craftedWeapons.railgun = true;
    s.player.weapon = 'railgun';
    s.player.mag.railgun = 4;
    s.player.fireCd = 0;
    s.projectiles.length = 0;
    s.laserBeams = [];

    expect(firePlayerWeapon(s)).toBe(true);
    const beam = s.laserBeams?.[0];
    expect(beam).toBeDefined();
    expect(beam!.y2).toBeGreaterThanOrEqual(WORLD.FLOOR_Y.B2 - WORLD.FLOOR_HEIGHT);

    for (let i = 0; i < 20; i++) {
      stepCombat(s, 0.05, noInput);
    }
    expect(s.zombies[0].hp).toBe(100);

    // Separate check against a 0F raider directly above B2 (without zombies nearby)
    const s2 = createInitialState(78);
    enterClosedPhase(s2);
    s2.shelter.unlockedFloors.B2 = true;
    for (const c of s2.shelter.rockGrid ?? []) {
      if (c.floor === 'B2' && c.col <= 4) c.state = 'dug';
    }
    s2.player.floor = 'B2';
    s2.player.x = 240;
    s2.player.y = WORLD.FLOOR_Y.B2;
    s2.player.aimAngle = -Math.PI / 2;
    s2.tech.craftedWeapons.railgun = true;
    s2.player.weapon = 'railgun';
    s2.player.mag.railgun = 4;

    const raider = createRaider(s2, 'rifleman', 240);
    const raiderMax = raider.hp;
    raider.fireCd = 99;
    s2.raiders = [raider];

    expect(firePlayerWeapon(s2)).toBe(true);
    for (let i = 0; i < 10; i++) {
      stepCombat(s2, 0.05, noInput);
    }
    expect(s2.raiders[0].hp).toBe(raiderMax);
  });

  it('blocks underground bullets against solid unexcavated rock cells while 0F combat hits normally', () => {
    const s = createInitialState(79);
    enterClosedPhase(s);
    s.shelter.unlockedFloors.B2 = true;
    for (const c of s.shelter.rockGrid ?? []) {
      if (c.floor === 'B2') c.state = c.col <= 3 ? 'dug' : 'solid';
    }
    s.player.floor = 'B2';
    s.player.x = 3 * WORLD.ROCK_CELL_W + 40;
    s.player.y = WORLD.FLOOR_Y.B2;
    s.player.aimAngle = 0;
    s.player.weapon = 'pistol';
    s.player.mag.pistol = 10;

    expect(firePlayerWeapon(s)).toBe(true);
    for (let i = 0; i < 15; i++) {
      stepCombat(s, 0.04, noInput);
    }
    expect(s.projectiles.length).toBe(0);

    // Same pistol on 0F hits 0F zombie cleanly
    s.player.floor = '0F';
    s.player.x = 200;
    s.player.y = 0;
    s.player.aimAngle = 0;
    s.player.fireCd = 0;
    s.zombies.push({
      id: 301,
      tier: 'white',
      x: 290,
      y: 0,
      vx: 0,
      hp: 100,
      maxHp: 100,
      speed: 20,
      damage: 8,
      attackCd: 0,
      corroding: false,
      stunnedUntil: 0,
    });
    expect(firePlayerWeapon(s)).toBe(true);
    for (let i = 0; i < 15; i++) {
      stepCombat(s, 0.04, noInput);
    }
    expect(s.zombies[0].hp).toBeLessThan(100);
  });

  it('computes spatial proximity attenuation & pan for player OR camera and deepens muffle on B6/B7', () => {
    const far = computeProximityGain(900, 0, 900, 0, 120, 0, 720);
    const playerNear = computeProximityGain(160, 0, 900, 0, 120, 0, 720);
    const cameraNear = computeProximityGain(900, 0, 160, 0, 120, 0, 720);

    expect(far.gain).toBe(0);
    expect(playerNear.gain).toBeGreaterThan(0.85);
    expect(cameraNear.gain).toBeGreaterThan(0.85);

    const srcLeft = computeProximityGain(400, 0, 400, 0, -50, 0, 720);
    const srcRight = computeProximityGain(400, 0, 400, 0, 850, 0, 720);
    expect(srcLeft.pan).toBeLessThan(0);
    expect(srcRight.pan).toBeGreaterThan(0);

    expect(computeAudioMixParams(false, 'B6', 400, false)).toEqual({
      cutoffHz: 85,
      externalGain: 0.06,
      shelterGain: 0.92,
      hydroGain: 0.85,
    });
    expect(computeAudioMixParams(false, 'B7', 400, false).cutoffHz).toBe(85);
  });

  it('hit-tests every device, room slot, rock tile, tunnel, and zone cleanly', () => {
    const s = createInitialState(88);
    s.tech.modules.aerial_defense = true;
    s.shelter.unlockedFloors.B1 = true;
    s.shelter.unlockedFloors.B2 = true;
    for (const c of s.shelter.rockGrid ?? []) {
      if (c.floor === 'B1') c.state = 'dug';
      if (c.floor === 'B2' && c.col === 10) c.state = 'solid';
    }

    expect(hitTestWorldTarget(s, WORLD.BRAIN_X, -60)).toMatchObject({
      kind: 'modal',
      modal: 'brain',
    });
    expect(hitTestWorldTarget(s, WORLD.MONITOR_X, -95)).toMatchObject({
      kind: 'inspect',
      target: { kind: 'monitor' },
    });
    expect(hitTestWorldTarget(s, WORLD.OUTER_GATE_X, -80)).toMatchObject({
      kind: 'inspect',
      target: { kind: 'outer_gate' },
    });
    expect(hitTestWorldTarget(s, WORLD.ELEVATOR_CENTER_X, 120)).toMatchObject({
      kind: 'inspect',
      target: { kind: 'elevator' },
    });
    expect(hitTestWorldTarget(s, WORLD.LASER_X, WORLD.LASER_Y)).toMatchObject({
      kind: 'inspect',
      target: { kind: 'rooftop_laser' },
    });

    const b1Slot = s.shelter.slots.find((sl) => sl.floor === 'B1')!;
    expect(hitTestWorldTarget(s, b1Slot.x, WORLD.FLOOR_Y.B1 - 60)).toMatchObject({
      kind: 'build_slot',
      slotId: b1Slot.id,
    });

    expect(hitTestWorldTarget(s, 10 * WORLD.ROCK_CELL_W + 40, WORLD.FLOOR_Y.B2 - 80)).toMatchObject({
      kind: 'inspect',
      target: { kind: 'rock_cell', floor: 'B2', col: 10 },
    });
  });

  it('operates elevator transit to unlocked floors and airlock sterilization safely', () => {
    const s = createInitialState(99);
    s.shelter.unlockedFloors.B1 = true;

    expect(rideElevatorToFloor(s, 'B5').ok).toBe(false);
    const ride = rideElevatorToFloor(s, 'B1');
    expect(ride.ok).toBe(true);
    expect(s.player.elevatorTarget).toBe('B1');

    for (let i = 0; i < 12; i++) {
      stepPlayerMovementAndLooting(s, 0.2, noInput);
    }
    expect(s.player.floor).toBe('B1');
    expect(s.player.y).toBe(WORLD.FLOOR_Y.B1);

    s.player.x = WORLD.AIRLOCK_X;
    s.player.stress = 42;
    s.shelter.blackout = true;
    expect(useAirlockDisinfect(s).ok).toBe(false);

    s.shelter.blackout = false;
    const airRes = useAirlockDisinfect(s);
    expect(airRes.ok).toBe(true);
    expect(s.player.stress).toBeLessThan(42);
    expect(s.player.airlockTimer).toBeGreaterThan(0);
  });

  it('registers physical material textures, doors, clouds, electronics & multi-stage thunder audio in manifest', () => {
    const ids = new Set(ASSET_MANIFEST.map((e) => e.id));
    for (const reqId of [
      'bg_storm_clouds',
      'bg_mountain_massif',
      'tex_rock_granite',
      'tex_rock_deep',
      'tex_metal_bulkhead',
      'tex_bunker_wall',
      'sprite_blast_gate',
      'sprite_isolation_gate',
      'sprite_airlock',
      'sprite_elevator_cab',
      'sprite_monitor_wall',
      'sprite_water_purifier',
      'sprite_workshop',
      'sprite_warehouse',
      'sprite_med_bay',
      'sprite_server_cluster',
      'sfx_lightning_crack',
      'sfx_thunder_rumble',
    ]) {
      expect(ids.has(reqId)).toBe(true);
    }
  });

  it('triggers immediate lightning_crack SFX on strike followed by delayed rolling thunder', () => {
    const s = createInitialState(105);
    setWeatherTest(s, 'storm');
    s.audioQueue.length = 0;

    applyLightningStrike(s, false);
    expect(s.audioQueue).toContain('lightning_crack');
    expect(s.audioQueue).not.toContain('thunder');

    for (let i = 0; i < 12; i++) {
      stepSimulation(s, 0.06, noInput);
    }
    expect(s.audioQueue).toContain('thunder');
  });

  it('filters background terrain from passive combat hover while keeping devices and slots inspectable', () => {
    const s = createInitialState(112);
    s.shelter.unlockedFloors.B1 = true;
    for (const c of s.shelter.rockGrid ?? []) {
      if (c.floor === 'B1') c.state = 'dug';
      if (c.floor === 'B2' && c.col === 8) c.state = 'solid';
    }

    const skyHit = hitTestWorldTarget(s, -450, -80);
    expect(skyHit).toMatchObject({ kind: 'inspect', target: { kind: 'exterior_zone' } });
    expect(isCombatHoverTarget(skyHit)).toBe(false);

    const rockHit = hitTestWorldTarget(s, 8 * WORLD.ROCK_CELL_W + 30, WORLD.FLOOR_Y.B2 - 80);
    expect(rockHit).toMatchObject({ kind: 'inspect', target: { kind: 'rock_cell' } });
    expect(isCombatHoverTarget(rockHit)).toBe(false);

    const brainHit = hitTestWorldTarget(s, WORLD.BRAIN_X, -60);
    expect(isCombatHoverTarget(brainHit)).toBe(true);

    const gateHit = hitTestWorldTarget(s, WORLD.OUTER_GATE_X, -80);
    expect(isCombatHoverTarget(gateHit)).toBe(true);

    const b1Slot = s.shelter.slots.find((sl) => sl.floor === 'B1')!;
    const slotHit = hitTestWorldTarget(s, b1Slot.x, WORLD.FLOOR_Y.B1 - 60);
    expect(isCombatHoverTarget(slotHit)).toBe(true);
    expect(isCombatHoverTarget(null)).toBe(false);
  });

  it('computes accurate contextual next-step guidance across prep, window, urgency, closed, blackout and intruder states', () => {
    const s = createInitialState(115);
    expect(computeGuidanceObjective(s).urgency).toBe('normal');
    expect(computeGuidanceObjective(s).text).toContain('立即开门探索');

    s.phase = 'window';
    s.player.x = 120;
    expect(computeGuidanceObjective(s).urgency).toBe('warn');

    s.player.x = -320;
    s.phaseTimer = 15;
    expect(computeGuidanceObjective(s).urgency).toBe('danger');
    expect(computeGuidanceObjective(s).text).toContain('冲回');

    s.phase = 'closed';
    s.player.x = 240;
    s.shelter.blackout = true;
    expect(computeGuidanceObjective(s).urgency).toBe('danger');
    expect(computeGuidanceObjective(s).text).toContain('断电');

    s.shelter.blackout = false;
    s.zombies.push({
      id: 901,
      tier: 'white',
      x: 120,
      y: 0,
      vx: 0,
      hp: 40,
      maxHp: 40,
      speed: 25,
      damage: 8,
      attackCd: 0,
      corroding: false,
      stunnedUntil: 0,
    });
    expect(computeGuidanceObjective(s).urgency).toBe('danger');
    expect(computeGuidanceObjective(s).text).toContain('室内入侵');
  });

  it('blocks player movement at solid unexcavated underground mountain rock walls while allowing dug corridors', () => {
    const s = createInitialState(130);
    s.shelter.unlockedFloors.B1 = true;
    // Excavate only cols 4, 5 (elevator), and 6 on B1; leave cols 0..3 and 7..14 solid granite
    for (const c of s.shelter.rockGrid ?? []) {
      if (c.floor === 'B1') {
        c.state = c.col >= 4 && c.col <= 6 ? 'dug' : 'solid';
      }
    }
    s.player.floor = 'B1';
    s.player.x = WORLD.ELEVATOR_CENTER_X; // col 5 (460)
    s.player.y = WORLD.FLOOR_Y.B1;

    const range = computeWalkableUndergroundRange(s, 'B1', s.player.x);
    expect(range.minX).toBe(4 * WORLD.ROCK_CELL_W + 22);
    expect(range.maxX).toBe(7 * WORLD.ROCK_CELL_W - 22);

    // Try walking right continuously into solid col 7 rock
    for (let i = 0; i < 40; i++) {
      stepPlayerMovementAndLooting(s, 0.05, { ...noInput, right: true });
    }
    expect(s.player.x).toBeLessThanOrEqual(range.maxX);
    expect(s.player.vx).toBe(0);

    // Try walking left continuously into solid col 3 rock
    for (let i = 0; i < 40; i++) {
      stepPlayerMovementAndLooting(s, 0.05, { ...noInput, left: true });
    }
    expect(s.player.x).toBeGreaterThanOrEqual(range.minX);
    expect(s.player.vx).toBe(0);
  });

  it('prevents 0F zombies from camping above an underground player and lets them prowl or retreat naturally', () => {
    const s = createInitialState(131);
    s.phase = 'window';
    s.shelter.outerGateOpen = true;
    s.shelter.unlockedFloors.B1 = true;
    s.shelter.unlockedFloors.B2 = true;
    s.player.floor = 'B2';
    s.player.x = 800; // Standing on B2 at x = 800
    s.player.y = WORLD.FLOOR_Y.B2;
    s.spawnTimer = 99;

    // 1. Distant outside zombie while player is underground stays roaming wasteland (never sprints to 0F x=800)
    s.zombies.push({
      id: 951,
      tier: 'white',
      x: -480,
      y: 0,
      vx: 0,
      hp: 46,
      maxHp: 46,
      speed: 58,
      damage: 8,
      attackCd: 0,
      corroding: false,
      stunnedUntil: 0,
    });

    // 2. Interior 0F zombie when outer gate is CLOSED prowls 0F instead of sticking to x=800
    for (let i = 0; i < 80; i++) {
      s.elapsedTime += 0.05;
      stepCombat(s, 0.05, noInput);
    }
    expect(s.zombies[0].x).toBeLessThan(-100);
    expect(s.zombies[0].aiState).toBe('wander');

    // Now lock outer gate with a zombie inside 0F while player is on B2: zombie prowls 0F (never vanishes, never freezes over x=800)
    s.shelter.outerGateOpen = false;
    s.zombies = [
      {
        id: 952,
        tier: 'white',
        x: 790,
        y: 0,
        vx: 0,
        hp: 46,
        maxHp: 46,
        speed: 58,
        damage: 8,
        attackCd: 0,
        corroding: false,
        stunnedUntil: 0,
      },
    ];
    let movedAwayFromPlayerX = false;
    for (let i = 0; i < 120; i++) {
      s.elapsedTime += 0.05;
      stepCombat(s, 0.05, noInput);
      if (Math.abs(s.zombies[0].x - s.player.x) > 80) movedAwayFromPlayerX = true;
    }
    expect(s.zombies).toHaveLength(1);
    expect(s.zombies[0].x).toBeGreaterThanOrEqual(20);
    expect(movedAwayFromPlayerX).toBe(true);
  });
});
