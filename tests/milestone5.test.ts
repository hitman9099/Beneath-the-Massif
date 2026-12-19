import { describe, expect, it } from 'vitest';
import { computeAudioMixParams } from '../src/audio/soundEngine';
import { SUPERWEAPONS, TRAIN_DISPATCH_CD, ZOMBIE_TYPES } from '../src/core/constants';
import {
  evaluateAchievements,
  getMountainBonusState,
  stepSimulation,
} from '../src/core/simulation';
import { createInitialState, deserializeState, serializeState } from '../src/core/state';
import { firePlayerWeapon, stepCombat } from '../src/systems/combat';
import {
  buildMountainOutpost,
  buildRoom,
  craftWeapon,
  dispatchMountainTrain,
  excavateFloor,
  grantTestResources,
  resolveMountainEvent,
  triggerEmpPulse,
  triggerMountainEventTest,
  triggerOrbitalStrike,
  unlockBlueprint,
  unlockModule,
} from '../src/systems/shelter';

const idleInput = {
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
  aimX: -500,
  aimY: -55,
};

describe('Milestone 5: Railgun, Superweapons, Mountain Outposts, Achievements & Save I/O', () => {
  it('unlocks, crafts, and fires piercing Railgun across multiple armored zombies in one shot', () => {
    const s = createInitialState(501);
    grantTestResources(s);
    expect(unlockModule(s, 'b1_excavation').ok).toBe(true);
    expect(excavateFloor(s, 'B1').ok).toBe(true);
    expect(buildRoom(s, 'B1-4', 'workshop').ok).toBe(true);
    expect(unlockBlueprint(s, 'railgun').ok).toBe(true);
    expect(craftWeapon(s, 'railgun').ok).toBe(true);
    expect(s.player.weapon).toBe('railgun');
    expect(s.player.mag.railgun).toBe(5);

    s.shelter.outerGateOpen = true;
    s.player.floor = '0F';
    s.player.x = -20;
    s.player.y = 0;
    s.player.facing = -1;
    s.player.aimAngle = Math.PI;

    const mkArmored = (id: number, x: number) => ({
      id,
      tier: 'armored' as const,
      x,
      y: 0,
      vx: 0,
      hp: 400,
      maxHp: 400,
      speed: ZOMBIE_TYPES.armored.speed,
      damage: ZOMBIE_TYPES.armored.damage,
      attackCd: 0,
      corroding: false,
      stunnedUntil: 0,
    });
    const z1 = mkArmored(901, -120);
    const z2 = mkArmored(902, -210);
    const z3 = mkArmored(903, -300);
    s.zombies.push(z1, z2, z3);

    expect(firePlayerWeapon(s)).toBe(true);
    expect(s.laserBeams?.some((b) => b.color === '#e879f9')).toBe(true);

    for (let i = 0; i < 8; i++) {
      stepCombat(s, 0.04, idleInput);
    }

    expect(z1.hp).toBeLessThan(400);
    expect(z2.hp).toBeLessThan(400);
    expect(z3.hp).toBeLessThan(400);
  });

  it('triggers Orbital Strike and EMP Pulse with gating, damage, stun, and cooldowns', () => {
    const s = createInitialState(502);
    grantTestResources(s);

    expect(triggerOrbitalStrike(s).ok).toBe(false);
    expect(triggerEmpPulse(s).ok).toBe(false);

    expect(unlockModule(s, 'orbital_relay').ok).toBe(true);
    expect(unlockModule(s, 'quantum_shield').ok).toBe(true);

    s.zombies.push({
      id: 910,
      tier: 'armored',
      x: -220,
      y: 0,
      vx: 0,
      hp: 600,
      maxHp: 600,
      speed: 24,
      damage: 20,
      attackCd: 0,
      corroding: false,
      stunnedUntil: 0,
    });
    s.raiders = [
      {
        id: 911,
        kind: 'breacher',
        x: -320,
        y: 0,
        vx: 0,
        hp: 450,
        maxHp: 450,
        fireCd: 0.5,
      },
    ];

    expect(triggerOrbitalStrike(s).ok).toBe(true);
    expect(s.zombies[0].hp).toBe(600 - SUPERWEAPONS.orbital.dmg);
    expect(s.raiders[0].hp).toBe(450 - SUPERWEAPONS.orbital.dmg);
    expect(s.shelter.superweapons?.orbitalCd).toBe(SUPERWEAPONS.orbital.cd);
    expect(triggerOrbitalStrike(s).ok).toBe(false);

    const hpAfterOrbital = s.zombies[0].hp;
    expect(triggerEmpPulse(s).ok).toBe(true);
    expect(s.zombies[0].hp).toBe(hpAfterOrbital - SUPERWEAPONS.emp.dmg);
    expect(s.zombies[0].x).toBe(-220 - SUPERWEAPONS.emp.knockback);
    expect(s.zombies[0].stunnedUntil).toBeGreaterThan(s.elapsedTime);
    expect(s.shelter.superweapons?.empCd).toBe(SUPERWEAPONS.emp.cd);
    expect(s.stats?.superweaponsFired).toBe(2);

    // Cooldown ticks down cleanly in simulation
    stepSimulation(s, 0.05, idleInput);
    expect(s.shelter.superweapons!.orbitalCd).toBeLessThan(SUPERWEAPONS.orbital.cd);
  });

  it('builds mountain outpost, dispatches Maglev supply train with cooldown, and resolves cross-mountain events', () => {
    const s = createInitialState(503);
    grantTestResources(s);
    const iron = s.shelter.mountains!.find((m) => m.id === 'mt_iron')!;
    iron.status = 'connected';
    iron.tunnelProgress = 100;

    const bonusBefore = getMountainBonusState(s).dailyResources.scrap ?? 0;
    expect(buildMountainOutpost(s, 'mt_iron').ok).toBe(true);
    expect(iron.outpostBuilt).toBe(true);
    const bonusAfter = getMountainBonusState(s).dailyResources.scrap ?? 0;
    expect(bonusAfter).toBeCloseTo(bonusBefore * 1.5, 4);

    const scrapBeforeTrain = s.resources.scrap;
    expect(dispatchMountainTrain(s, 'mt_iron').ok).toBe(true);
    expect(s.resources.scrap).toBeGreaterThan(scrapBeforeTrain);
    expect(iron.dispatchCd).toBe(TRAIN_DISPATCH_CD);
    expect(s.stats?.trainsDispatched).toBe(1);
    expect(dispatchMountainTrain(s, 'mt_iron').ok).toBe(false);

    expect(triggerMountainEventTest(s).ok).toBe(true);
    expect(s.shelter.mountainEvent).not.toBeNull();
    expect(resolveMountainEvent(s, 'mitigate').ok).toBe(true);
    expect(s.shelter.mountainEvent).toBeNull();
  });

  it('evaluates strategic achievements, B6/B7 ultra-deep audio mix, and save serialize/deserialize roundtrip', () => {
    const s = createInitialState(504);
    s.phase = 'closed';
    s.player.x = 400;
    s.shelter.outerGateOpen = false;
    s.tech.craftedWeapons.railgun = true;
    s.shelter.deepStrataTier = 2;
    s.shelter.mountainWidthTier = 4;
    for (const mt of s.shelter.mountains!) mt.status = 'connected';
    if (s.stats) s.stats.superweaponsFired = 1;

    evaluateAchievements(s);
    expect(s.achievements?.first_seal).toBe(true);
    expect(s.achievements?.apex_arsenal).toBe(true);
    expect(s.achievements?.deep_strata).toBe(true);
    expect(s.achievements?.full_mountain).toBe(true);
    expect(s.achievements?.mountain_federation).toBe(true);
    expect(s.achievements?.superweapon_cmd).toBe(true);
    expect(s.achievementToast).not.toBeNull();

    const b6Mix = computeAudioMixParams(false, 'B6', 200, false);
    const b7Mix = computeAudioMixParams(false, 'B7', 200, false);
    expect(b6Mix.cutoffHz).toBe(85);
    expect(b7Mix.cutoffHz).toBe(85);

    const raw = serializeState(s);
    const restored = deserializeState(raw);
    expect(restored).not.toBeNull();
    expect(restored!.achievements?.mountain_federation).toBe(true);
    expect(restored!.tech.craftedWeapons.railgun).toBe(true);
    expect(restored!.stats?.superweaponsFired).toBe(1);
  });
});
