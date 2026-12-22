import {
  DEFENSE_FATIGUE_PER_SHOT,
  DEFENSE_TIERS,
  GATE_ARMOR_MULT,
  INTERIOR_DEFENSES,
  INTERIOR_DEFENSE_LEVEL_MULTS,
  WEAPONS,
  WORLD,
  ZOMBIE_TYPES,
} from '../core/constants';
import { nextRandom, randInt, randRange } from '../core/rng';
import {
  computeIntruderAlert,
  getActiveRockCols,
  getFacilityEfficiency,
  getMountainBonusState,
  pushLog,
} from '../core/simulation';
import {
  createDefaultDefenseFatigue,
  createDefaultStats,
} from '../core/state';
import type {
  CombatEvents,
  DefenseFatigueKey,
  GameState,
  InputState,
  InteriorDefenseSlot,
  Raider,
  RaiderKind,
  ResourceKey,
  WeaponId,
  Zombie,
  ZombieTier,
} from '../core/types';

export function getOrbitalFireMult(state: GameState): number {
  return state.tech.modules.orbital_relay ? 1.35 : 1.0;
}

const GUN_PIVOT_LOCAL_X = 5.3;
const GUN_PIVOT_LOCAL_Y = -64.3;
const WEAPON_BARREL_LEN: Record<WeaponId, number> = {
  pistol: 16,
  crossbow: 23,
  shotgun: 24,
  pulse: 27,
  railgun: 31,
};

export function getPlayerMuzzleWorldPos(state: GameState): { x: number; y: number } {
  const p = state.player;
  const facing: 1 | -1 =
    Math.abs(Math.cos(p.aimAngle)) > 0.01 ? (Math.cos(p.aimAngle) >= 0 ? 1 : -1) : p.facing;
  const localAim = Math.atan2(Math.sin(p.aimAngle), Math.cos(p.aimAngle) * facing);
  const barrelLen = WEAPON_BARREL_LEN[p.weapon] ?? 16;
  const cosG = Math.cos(localAim);
  const sinG = Math.sin(localAim);
  return {
    x: p.x + (GUN_PIVOT_LOCAL_X + cosG * barrelLen) * facing,
    y: p.y + GUN_PIVOT_LOCAL_Y + sinG * barrelLen - 1.5 * cosG,
  };
}

function addDefenseFatigue(state: GameState, key: DefenseFatigueKey, amount: number): void {
  if (!state.shelter.defenseFatigue) {
    state.shelter.defenseFatigue = createDefaultDefenseFatigue();
  }
  const prev = state.shelter.defenseFatigue[key] ?? 0;
  const next = Math.min(100, prev + amount);
  state.shelter.defenseFatigue[key] = next;
  if (prev < 100 && next >= 100) {
    const names: Record<DefenseFatigueKey, string> = {
      turret: '0F 自动炮塔',
      shock_grid: '门外高压电网',
      rooftop_laser: '房顶高能激光炮',
      drone: '侦察攻击无人机',
    };
    pushLog(state, 'alert', `⚠ 防线过载：【${names[key]}】已达 100% 疲劳停机，请亲自维护或派防卫员维护！`);
  }
}

export function getIntelDamageMult(state: GameState, tier: ZombieTier): number {
  return state.intel?.[tier]?.analyzed ? 1.18 : 1.0;
}

function getSecurityDefenseBonuses(state: GameState): { cdRate: number; dmgMult: number } {
  const secCount = (state.survivors ?? []).filter((s) => s.rescued && s.role === 'security').length;
  return {
    cdRate: 1 + secCount * 0.22,
    dmgMult: 1 + secCount * 0.12,
  };
}

export function computeGateHitDamage(
  z: Zombie,
  isIsolationGate = false,
  gateLevel = 1,
  mountainMigrated = false,
  quantumShield = false,
  glacierBonus = 0,
): number {
  const armorFactor = isIsolationGate
    ? DEFENSE_TIERS.isolation_gate.armorFactor[Math.max(1, Math.min(3, gateLevel))] ?? 0.65
    : DEFENSE_TIERS.outer_gate.armorFactor[Math.max(1, Math.min(4, gateLevel))] ?? 1.0;
  const rockFactor = mountainMigrated ? 0.55 : 1.0;
  const shieldFactor = quantumShield ? 0.75 : 1.0;
  const networkFactor = Math.max(0.5, 1 - glacierBonus);
  return (
    z.damage *
    ZOMBIE_TYPES[z.tier].corrodeMult *
    GATE_ARMOR_MULT[z.tier] *
    armorFactor *
    rockFactor *
    shieldFactor *
    networkFactor
  );
}

function awardLoot(state: GameState, drops: Partial<Record<ResourceKey, number>>): void {
  const dest = state.player.x < 0 ? state.bag : state.resources;
  for (const [k, v] of Object.entries(drops) as [ResourceKey, number][]) {
    if (v > 0) dest[k] += v;
  }
}

export function reloadPlayerWeapon(state: GameState): boolean {
  const w = state.player.weapon;
  const def = WEAPONS[w];
  if (state.player.reloadTimer > 0) return false;
  if (state.player.mag[w] >= def.magSize) return false;
  if (state.resources.ammo < def.ammoPerShot) return false;

  const mult = state.tech.skills.fast_reload ? 0.65 : 1;
  state.player.reloadTimer = def.reloadTime * mult;
  state.audioQueue.push('reload');
  return true;
}

export function firePlayerWeapon(state: GameState): boolean {
  if (state.activeModal !== null || state.player.hp <= 0 || state.player.elevatorTarget !== null) {
    return false;
  }
  const w = state.player.weapon;
  if (!state.tech.craftedWeapons[w]) return false;
  if (state.player.reloadTimer > 0 || state.player.fireCd > 0) return false;
  if (state.player.mag[w] <= 0) {
    reloadPlayerWeapon(state);
    return false;
  }

  const def = WEAPONS[w];
  state.player.mag[w] -= 1;
  state.player.fireCd = def.fireInterval;
  state.player.recoilTimer = 0.16;
  state.cameraShake = Math.max(state.cameraShake ?? 0, w === 'railgun' ? 8.0 : w === 'shotgun' ? 5.5 : 2.5);

  const stressScatter =
    state.player.stress > 60 ? ((state.player.stress - 60) / 40) * 0.12 : 0;

  const p = state.player;
  const muzzle = getPlayerMuzzleWorldPos(state);
  // Keep projectile inside player's side if gun barrel protrudes past a closed steel gate
  const blockedOuter =
    !state.shelter.outerGateOpen &&
    !state.shelter.outerGateBreached &&
    ((p.x <= WORLD.OUTER_GATE_X && muzzle.x >= WORLD.OUTER_GATE_X) ||
      (p.x >= WORLD.OUTER_GATE_X && muzzle.x <= WORLD.OUTER_GATE_X));
  const blockedIso =
    !state.shelter.isolationGateOpen &&
    !def.pierceIsolation &&
    ((p.x <= WORLD.ISOLATION_GATE_X && muzzle.x >= WORLD.ISOLATION_GATE_X) ||
      (p.x >= WORLD.ISOLATION_GATE_X && muzzle.x <= WORLD.ISOLATION_GATE_X));
  const gateBlocked = blockedOuter || blockedIso;

  const spawnX = gateBlocked ? p.x : muzzle.x;
  const spawnY = muzzle.y;
  const tracerX1 = spawnX;
  const tracerY1 = spawnY;
  const tracerLen = gateBlocked ? 10 : 44;

  for (let i = 0; i < def.pellets; i++) {
    const jitter = (nextRandom(state) - 0.5) * (def.spreadRad + stressScatter);
    const angle = state.player.aimAngle + jitter;
    state.projectiles.push({
      id: state.nextEntityId++,
      owner: 'player',
      weapon: w,
      floor: state.player.floor,
      x: spawnX,
      y: spawnY,
      vx: Math.cos(angle) * def.projectileSpeed,
      vy: Math.sin(angle) * def.projectileSpeed,
      damage: def.damage,
      pierceArmor: def.pierceArmor,
      pierceIsolation: def.pierceIsolation,
      piercing: w === 'railgun',
      hitIds: w === 'railgun' ? [] : undefined,
      knockback: def.knockback,
      life: 1.1,
    });
  }

  if (w === 'railgun') {
    if (!state.laserBeams) state.laserBeams = [];
    const maxLen = gateBlocked ? 12 : 760;
    let rawX2 = spawnX + Math.cos(state.player.aimAngle) * maxLen;
    let rawY2 = spawnY + Math.sin(state.player.aimAngle) * maxLen;
    if (p.floor !== '0F') {
      const fY = WORLD.FLOOR_Y[p.floor];
      const cY = fY - WORLD.FLOOR_HEIGHT;
      const maxUnderX = getActiveRockCols(state) * WORLD.ROCK_CELL_W;
      rawX2 = Math.max(0, Math.min(maxUnderX, rawX2));
      rawY2 = Math.max(cY, Math.min(fY, rawY2));
    } else if (
      !state.shelter.outerGateOpen &&
      !state.shelter.outerGateBreached &&
      p.x >= WORLD.OUTER_GATE_X &&
      rawX2 < WORLD.OUTER_GATE_X
    ) {
      rawX2 = WORLD.OUTER_GATE_X;
    }
    state.laserBeams.push({
      x1: spawnX,
      y1: spawnY,
      x2: rawX2,
      y2: rawY2,
      color: '#e879f9',
      ttl: 0.22,
      width: 4,
    });
  }

  state.tracers.push({
    x1: tracerX1,
    y1: tracerY1,
    x2: tracerX1 + Math.cos(state.player.aimAngle) * tracerLen,
    y2: tracerY1 + Math.sin(state.player.aimAngle) * tracerLen,
    color: def.color,
    ttl: 0.08,
  });

  state.audioQueue.push(`gun_${w}`);
  if (state.player.mag[w] === 0 && state.resources.ammo >= def.ammoPerShot) {
    reloadPlayerWeapon(state);
  }
  return true;
}

export function triggerMeleeShove(state: GameState): boolean {
  if (state.activeModal !== null || state.player.hp <= 0 || state.player.elevatorTarget !== null) return false;
  if (state.player.shoveCd > 0 || state.player.stamina < 12) return false;
  if (state.player.floor !== '0F') return false;

  state.player.stamina -= 12;
  state.player.shoveCd = 0.85;
  state.player.shoveAnimTimer = 0.28;
  state.cameraShake = Math.max(state.cameraShake ?? 0, 3.5);
  const heavy = state.tech.skills.heavy_shove;
  const pushDist = heavy ? 95 : 62;
  const dmg = heavy ? 24 : 16;
  const outerPassable = state.shelter.outerGateOpen || state.shelter.outerGateBreached;

  for (const z of state.zombies) {
    const sameSideOuter =
      outerPassable || (z.x < 0 && state.player.x < 0) || (z.x >= 0 && state.player.x >= 0);
    const sameSideIso =
      state.shelter.isolationGateOpen ||
      (z.x <= WORLD.ISOLATION_GATE_X && state.player.x <= WORLD.ISOLATION_GATE_X) ||
      (z.x >= WORLD.ISOLATION_GATE_X && state.player.x >= WORLD.ISOLATION_GATE_X);

    if (sameSideOuter && sameSideIso && Math.abs(z.x - state.player.x) <= 78) {
      const dir = z.x >= state.player.x ? 1 : -1;
      let targetX = z.x + dir * pushDist;
      if (!outerPassable) {
        if (z.x < 0) targetX = Math.min(-24, targetX);
        else targetX = Math.max(24, targetX);
      }
      if (!state.shelter.isolationGateOpen && z.x <= WORLD.ISOLATION_GATE_X) {
        targetX = Math.min(WORLD.ISOLATION_GATE_X - 24, targetX);
      }
      z.x = targetX;
      z.hp -= dmg;
      z.hurtTimer = 0.18;
      z.stunnedUntil = state.elapsedTime + (heavy ? 1.1 : 0.45);
      state.floatingTexts.push({
        x: z.x,
        y: -70,
        text: `击退 -${dmg}`,
        color: '#f8fafc',
        ttl: 0.7,
      });
    }
  }
  state.audioQueue.push('shove');
  return true;
}

export function throwSmokeGrenade(state: GameState): boolean {
  if (!state.tech.skills.smoke || state.player.smokeCount <= 0) return false;
  if (state.player.floor !== '0F') return false;
  state.player.smokeCount -= 1;
  state.smokeClouds.push({
    id: state.nextEntityId++,
    x: state.player.x + state.player.facing * 45,
    remaining: 5.0,
    radius: 140,
  });
  state.player.stress = Math.max(0, state.player.stress - 8);
  state.audioQueue.push('smoke');
  pushLog(state, 'info', '投掷应急烟雾弹：周围丧尸视野受阻。');
  return true;
}

function pickTierForZoneOrWave(state: GameState, x: number, isClosedWave: boolean): ZombieTier {
  const r = nextRandom(state);
  if (isClosedWave) {
    if (state.day >= 5) {
      if (r < 0.18) return 'armored';
      if (r < 0.36) return 'acid';
      if (r < 0.52) return 'howler';
      if (r < 0.76) return 'runner';
      return 'green';
    }
    if (state.day >= 3) {
      if (r < 0.14 && state.day >= 4) return 'acid';
      if (r < 0.26) return 'howler';
      if (r < 0.5) return 'runner';
      if (r < 0.8) return 'green';
      return 'white';
    }
    return r < 0.3 ? 'green' : 'white';
  }

  if (x < -1600) {
    if (r < 0.2) return 'armored';
    if (r < 0.4) return 'acid';
    if (r < 0.58) return 'howler';
    if (r < 0.82) return 'runner';
    return 'green';
  }
  if (x < -800) {
    if (r < 0.35) return 'runner';
    if (r < 0.72) return 'green';
    return 'white';
  }
  return r < 0.25 ? 'green' : 'white';
}

function createZombie(state: GameState, tier: ZombieTier, x: number): Zombie {
  const def = ZOMBIE_TYPES[tier];
  const dayScale = 1 + Math.max(0, state.day - 1) * 0.12;
  return {
    id: state.nextEntityId++,
    tier,
    x,
    y: 0,
    vx: 0,
    hp: Math.round(def.hp * dayScale),
    maxHp: Math.round(def.hp * dayScale),
    speed: def.speed,
    damage: def.damage,
    attackCd: 0,
    corroding: tier === 'acid',
    stunnedUntil: 0,
    attackAnimTimer: 0,
    attackKind: 'slam',
    hurtTimer: 0,
    animPhase: nextRandom(state) * Math.PI * 2,
    aiState: 'chase',
    gateHitsDone: 0,
    wanderTargetX: x - 180,
    wanderTimer: 0,
    howlCd: tier === 'howler' ? 2.5 : undefined,
  };
}

function spawnWaveTick(state: GameState, dt: number): void {
  if (state.phase === 'prep') return;

  state.spawnTimer -= dt;
  if (state.spawnTimer > 0) return;

  if (state.phase === 'locked_out') {
    state.spawnTimer = 0.65;
    if (state.zombies.length < 24) {
      const side = nextRandom(state) < 0.5 ? -1 : 1;
      const sx = Math.max(WORLD.EXTERIOR_MIN_X + 40, Math.min(-40, state.player.x + side * randRange(state, 180, 320)));
      const tier = nextRandom(state) < 0.6 ? 'runner' : 'green';
      state.zombies.push(createZombie(state, tier, sx));
    }
    return;
  }

  if (state.phase === 'window') {
    state.spawnTimer = randRange(state, 3.4, 5.2);
    const maxCap = 8 + state.day * 2;
    if (state.zombies.length < maxCap) {
      const sx = randRange(state, WORLD.EXTERIOR_MIN_X + 120, -240);
      const tier = pickTierForZoneOrWave(state, sx, false);
      state.zombies.push(createZombie(state, tier, sx));
    }
    return;
  }

  // Closed night siege / roaming outside
  const intervalBase = state.hordeWarning ? 1.55 : 3.4;
  const stealthMult =
    state.shelter.mountainFortressMigrated && !state.hordeWarning ? 1.65 : 1.0;
  state.spawnTimer = Math.max(0.95, (intervalBase - (state.day - 1) * 0.14) * stealthMult);
  if (state.hordeWarning && state.day >= 3 && (state.bossSpawnedDay ?? 0) < state.day) {
    state.bossSpawnedDay = state.day;
    state.zombies.push(createZombie(state, 'boss', -760));
    state.audioQueue.push('alarm');
    pushLog(state, 'alert', `⚠ 警告：第 ${state.day} 夜领主级尸潮爆发，【深渊领主】正在逼近防线！`);
  }
  const maxCap = state.hordeWarning ? 16 + state.day * 2 : 6 + state.day;
  if (state.zombies.length < maxCap) {
    const sx = randRange(state, -980, -480);
    const tier = pickTierForZoneOrWave(state, sx, true);
    state.zombies.push(createZombie(state, tier, sx));
  }
}

export function stepCombat(state: GameState, dt: number, input: InputState): CombatEvents {
  const events: CombatEvents = {
    firedWeapon: null,
    gateBanged: false,
    gateBreached: false,
    turretFired: false,
    zombieKilled: false,
    hitPlayer: false,
  };

  if (state.activeModal !== null || state.player.hp <= 0) return events;
  if (state.victory.achieved && !state.victory.continuingEndless) return events;

  // Periodic red intruder strobe SFX whenever zombies are inside 0F
  state.intruderAlarmCooldown = Math.max(0, (state.intruderAlarmCooldown ?? 0) - dt);
  if (computeIntruderAlert(state).level === 'intruder' && state.intruderAlarmCooldown <= 0) {
    state.intruderAlarmCooldown = 2.6;
    state.audioQueue.push('alarm');
  }

  // Update aim angle from gun-pivot height
  if (input.aimX !== 0 || input.aimY !== 0) {
    state.player.aimAngle = Math.atan2(
      input.aimY - (state.player.y + GUN_PIVOT_LOCAL_Y),
      input.aimX - state.player.x,
    );
    if (Math.abs(input.aimX - state.player.x) > 4) {
      state.player.facing = input.aimX >= state.player.x ? 1 : -1;
    }
  }

  // Timers
  state.player.fireCd = Math.max(0, state.player.fireCd - dt);
  state.player.shoveCd = Math.max(0, state.player.shoveCd - dt);
  state.player.recoilTimer = Math.max(0, (state.player.recoilTimer ?? 0) - dt);
  state.player.shoveAnimTimer = Math.max(0, (state.player.shoveAnimTimer ?? 0) - dt);
  state.player.hurtTimer = Math.max(0, (state.player.hurtTimer ?? 0) - dt);

  if (state.player.reloadTimer > 0) {
    state.player.reloadTimer -= dt;
    if (state.player.reloadTimer <= 0) {
      state.player.reloadTimer = 0;
      const w = state.player.weapon;
      const def = WEAPONS[w];
      const need = def.magSize - state.player.mag[w];
      const affordable = Math.floor(state.resources.ammo / def.ammoPerShot);
      const take = Math.min(need, affordable);
      state.resources.ammo = Math.max(0, state.resources.ammo - take * def.ammoPerShot);
      state.player.mag[w] += take;
    }
  }

  // Input triggers
  if (input.reload) reloadPlayerWeapon(state);
  if (input.shove) triggerMeleeShove(state);
  if (input.smoke) throwSmokeGrenade(state);
  if (input.fire && firePlayerWeapon(state)) {
    events.firedWeapon = state.player.weapon;
  }

  // VFX decay
  for (let i = state.tracers.length - 1; i >= 0; i--) {
    state.tracers[i].ttl -= dt;
    if (state.tracers[i].ttl <= 0) state.tracers.splice(i, 1);
  }
  for (let i = state.floatingTexts.length - 1; i >= 0; i--) {
    state.floatingTexts[i].y -= 18 * dt;
    state.floatingTexts[i].ttl -= dt;
    if (state.floatingTexts[i].ttl <= 0) state.floatingTexts.splice(i, 1);
  }
  for (let i = state.smokeClouds.length - 1; i >= 0; i--) {
    state.smokeClouds[i].remaining -= dt;
    if (state.smokeClouds[i].remaining <= 0) state.smokeClouds.splice(i, 1);
  }
  if (!state.laserBeams) state.laserBeams = [];
  for (let i = state.laserBeams.length - 1; i >= 0; i--) {
    state.laserBeams[i].ttl -= dt;
    if (state.laserBeams[i].ttl <= 0) state.laserBeams.splice(i, 1);
  }
  if (!state.sonicPulses) state.sonicPulses = [];
  for (let i = state.sonicPulses.length - 1; i >= 0; i--) {
    const sp = state.sonicPulses[i];
    sp.ttl -= dt;
    sp.radius += (sp.maxRadius - sp.radius) * Math.min(1, dt * 10);
    if (sp.ttl <= 0) state.sonicPulses.splice(i, 1);
  }

  // Spawning
  spawnWaveTick(state, dt);

  const secBonus = getSecurityDefenseBonuses(state);

  // 0F Auto-Turret at x = 90 (upgradable Lv.1-3)
  const turretEff = getFacilityEfficiency(state.shelter.defenseFatigue?.turret ?? 0);
  state.shelter.turretCooldown = Math.max(
    0,
    state.shelter.turretCooldown - dt * secBonus.cdRate * turretEff,
  );
  const turretLvl = Math.max(state.shelter.turretLevel ?? 0, state.shelter.turretBuilt ? 1 : 0);
  if (
    turretLvl >= 1 &&
    turretEff > 0 &&
    !state.shelter.blackout &&
    state.resources.ammo >= 1 &&
    state.shelter.turretCooldown <= 0
  ) {
    const tDef = DEFENSE_TIERS.turret;
    const tRange = tDef.range[turretLvl] ?? 480;
    const findTurretTarget = (): { x: number } | null => {
      let picked: { x: number } | null = null;
      let dist = Infinity;
      const consider = (list: Array<{ x: number; hp: number }>) => {
        for (const e of list) {
          if (e.x >= -tRange && e.x <= 80 && e.hp > 0) {
            const d = Math.abs(e.x - WORLD.TURRET_X);
            if (d < dist) {
              dist = d;
              picked = e;
            }
          }
        }
      };
      consider(state.zombies);
      consider(state.raiders ?? []);
      return picked;
    };
    const best = findTurretTarget();
    if (best) {
      state.resources.ammo -= 1;
      state.shelter.turretCooldown = tDef.cd[turretLvl] ?? 0.42;
      addDefenseFatigue(state, 'turret', DEFENSE_FATIGUE_PER_SHOT.turret);
      events.turretFired = true;
      const muzzleX = WORLD.TURRET_X;
      const muzzleY = -98;
      const angle = Math.atan2(-36 - muzzleY, best.x - muzzleX);
      state.projectiles.push({
        id: state.nextEntityId++,
        owner: 'turret',
        weapon: turretLvl >= 3 ? 'pulse' : 'pistol',
        floor: '0F',
        x: muzzleX,
        y: muzzleY,
        vx: Math.cos(angle) * 1150,
        vy: Math.sin(angle) * 1150,
        damage: Math.max(
          1,
          Math.round(
            (tDef.dmg[turretLvl] ?? 24) * secBonus.dmgMult * turretEff * getOrbitalFireMult(state),
          ),
        ),
        pierceArmor: Boolean(tDef.pierceArmor[turretLvl]),
        pierceIsolation: false,
        knockback: 18,
        life: Math.max(0.7, tRange / 1000),
      });
      state.tracers.push({
        x1: muzzleX,
        y1: muzzleY,
        x2: muzzleX + Math.cos(angle) * 52,
        y2: muzzleY + Math.sin(angle) * 52,
        color: turretLvl >= 3 ? '#38bdf8' : '#f97316',
        ttl: 0.06,
      });
      state.audioQueue.push('turret_shot');
    }
  }

  // Exterior shock, rooftop laser, drone & interior shelter defenses
  stepRooftopLaser(state, dt);
  stepDrone(state, dt);
  stepShockGrid(state, dt);
  stepInteriorDefenses(state, dt, secBonus);
  stepRaiders(state, dt);

  // Projectiles
  for (let i = state.projectiles.length - 1; i >= 0; i--) {
    const p = state.projectiles[i];
    const prevX = p.x;
    const prevY = p.y;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;

    if (p.life <= 0 || p.x < WORLD.EXTERIOR_MIN_X || p.x > getActiveRockCols(state) * WORLD.ROCK_CELL_W) {
      state.projectiles.splice(i, 1);
      continue;
    }

    const pFloor = p.floor ?? '0F';
    if (pFloor !== '0F') {
      const floorY = WORLD.FLOOR_Y[pFloor];
      const ceilY = floorY - WORLD.FLOOR_HEIGHT;
      const maxUnderX = getActiveRockCols(state) * WORLD.ROCK_CELL_W;
      if (p.y <= ceilY || p.y >= floorY || p.x < 0 || p.x > maxUnderX) {
        state.projectiles.splice(i, 1);
        continue;
      }
      const hitCol = Math.floor(p.x / WORLD.ROCK_CELL_W);
      const hitCell = (state.shelter.rockGrid ?? []).find(
        (rc) => rc.floor === pFloor && rc.col === hitCol,
      );
      if (hitCell && hitCell.state !== 'dug') {
        state.projectiles.splice(i, 1);
        continue;
      }
      // Underground bullets never cross concrete floor slabs to strike 0F zombies/raiders
      continue;
    }

    if ((p.x >= 0 && p.y <= -194) || p.y >= 6) {
      state.projectiles.splice(i, 1);
      continue;
    }

    // Closed Outer Gate blocks player & enemy bullets (turret shoots from overhead embrasure)
    if (
      p.owner !== 'turret' &&
      !state.shelter.outerGateOpen &&
      !state.shelter.outerGateBreached &&
      ((prevX <= WORLD.OUTER_GATE_X && p.x >= WORLD.OUTER_GATE_X) ||
        (prevX >= WORLD.OUTER_GATE_X && p.x <= WORLD.OUTER_GATE_X))
    ) {
      state.projectiles.splice(i, 1);
      continue;
    }

    // Closed Isolation Gate blocks everything EXCEPT Tier-4 Pulse / Tier-5 Railgun
    if (
      !state.shelter.isolationGateOpen &&
      !p.pierceIsolation &&
      ((prevX <= WORLD.ISOLATION_GATE_X && p.x >= WORLD.ISOLATION_GATE_X) ||
        (prevX >= WORLD.ISOLATION_GATE_X && p.x <= WORLD.ISOLATION_GATE_X))
    ) {
      state.projectiles.splice(i, 1);
      continue;
    }

    const segMinX = Math.min(prevX, p.x) - 24;
    const segMaxX = Math.max(prevX, p.x) + 24;

    if (p.owner === 'enemy') {
      const enemyOrderedZ =
        p.vx >= 0
          ? [...state.zombies].sort((a, b) => a.x - b.x)
          : [...state.zombies].sort((a, b) => b.x - a.x);
      let hitZombie = false;
      for (const z of enemyOrderedZ) {
        if (z.hp <= 0) continue;
        if (z.x >= segMinX && z.x <= segMaxX && p.y >= -96 && p.y <= 12) {
          const zDef = ZOMBIE_TYPES[z.tier];
          const dmg = Math.max(1, Math.round(p.damage * (1 - zDef.armor)));
          z.hp -= dmg;
          z.hurtTimer = 0.16;
          z.x += Math.sign(p.vx || 1) * p.knockback * 0.25;
          state.floatingTexts.push({
            x: z.x,
            y: -76,
            text: `-${dmg}`,
            color: '#fb923c',
            ttl: 0.55,
          });
          hitZombie = true;
          break;
        }
      }
      if (hitZombie) {
        state.projectiles.splice(i, 1);
        continue;
      }

      if (
        state.player.floor === '0F' &&
        state.player.x >= segMinX &&
        state.player.x <= segMaxX &&
        p.y >= -88 &&
        p.y <= 12
      ) {
        state.player.hp = Math.max(0, state.player.hp - p.damage);
        state.player.hurtTimer = 0.28;
        state.cameraShake = Math.max(state.cameraShake ?? 0, 4.5);
        events.hitPlayer = true;
        state.audioQueue.push('player_hurt');
        state.floatingTexts.push({
          x: state.player.x,
          y: -84,
          text: `-${p.damage}`,
          color: '#ef4444',
          ttl: 0.7,
        });
        state.projectiles.splice(i, 1);
        if (state.player.hp <= 0) {
          state.player.hp = 0;
          state.fastForward = false;
          state.activeModal = 'gameover';
          state.gameOverReason = '遭废土掠夺者火力击倒阵亡';
          state.audioQueue.push('alarm');
          pushLog(state, 'alert', `GAME OVER：${state.gameOverReason}`);
          return events;
        }
      }
      continue;
    }

    const dx = p.x - prevX;
    const ordered =
      p.vx >= 0
        ? [...state.zombies].sort((a, b) => a.x - b.x)
        : [...state.zombies].sort((a, b) => b.x - a.x);

    let removeProj = false;
    for (const z of ordered) {
      if (z.hp <= 0) continue;
      if (p.piercing && p.hitIds?.includes(z.id)) continue;
      if (z.x >= segMinX && z.x <= segMaxX) {
        const tHit = Math.abs(dx) < 0.001 ? 1 : Math.max(0, Math.min(1, (z.x - prevX) / dx));
        const yAtHit = prevY + (p.y - prevY) * tHit;
        if (yAtHit > 12 || yAtHit < -96) continue;

        const zDef = ZOMBIE_TYPES[z.tier];
        const armorMult = p.pierceArmor ? 1 : 1 - zDef.armor;
        const isWeakPoint = yAtHit <= -72;
        const weakBonus =
          isWeakPoint ? WEAPONS[p.weapon].headshotMult * (state.tech.skills.weak_point ? 1.45 : 1) : 1;
        const droneLvl = state.shelter.droneLevel ?? 0;
        const scanMult =
          droneLvl > 0 && state.shelter.drone?.active && state.shelter.drone.scannedIds.includes(z.id)
            ? 1 + (DEFENSE_TIERS.drone.scanBonus[droneLvl] ?? 0.2)
            : 1;
        const intelMult = getIntelDamageMult(state, z.tier);
        const dmg = Math.max(1, Math.round(p.damage * armorMult * weakBonus * scanMult * intelMult));
        z.hp -= dmg;
        z.hurtTimer = 0.16;
        z.x += Math.sign(p.vx || 1) * p.knockback * 0.25;
        state.floatingTexts.push({
          x: z.x,
          y: -76,
          text: isWeakPoint ? `弱点 -${dmg}` : p.piercing ? `⚡贯穿 -${dmg}` : `-${dmg}`,
          color: isWeakPoint ? '#fde047' : p.piercing ? '#e879f9' : '#f87171',
          ttl: 0.6,
        });
        if (z.hp <= 0 && p.weapon === 'crossbow' && nextRandom(state) < 0.4) {
          state.resources.ammo += 1;
        }
        if (p.piercing) {
          p.hitIds?.push(z.id);
        } else {
          removeProj = true;
          break;
        }
      }
    }
    if (p.piercing || !removeProj) {
      for (const r of state.raiders ?? []) {
        if (r.hp <= 0) continue;
        if (p.piercing && p.hitIds?.includes(r.id)) continue;
        if (r.x >= segMinX && r.x <= segMaxX) {
          const tHit = Math.abs(dx) < 0.001 ? 1 : Math.max(0, Math.min(1, (r.x - prevX) / dx));
          const yAtHit = prevY + (p.y - prevY) * tHit;
          if (yAtHit > 12 || yAtHit < -96) continue;
          const isHead = yAtHit <= -72;
          const dmg = Math.max(1, Math.round(p.damage * (isHead ? 1.5 : 1)));
          r.hp -= dmg;
          r.hurtTimer = 0.16;
          r.lastHitBy = p.owner === 'player' ? 'player' : 'defense';
          r.x += Math.sign(p.vx || 1) * p.knockback * 0.22;
          state.floatingTexts.push({
            x: r.x,
            y: -76,
            text: isHead ? `暴击 -${dmg}` : `-${dmg}`,
            color: isHead ? '#fde047' : '#fb923c',
            ttl: 0.6,
          });
          if (p.piercing) {
            p.hitIds?.push(r.id);
          } else {
            removeProj = true;
            break;
          }
        }
      }
    }
    if (removeProj) state.projectiles.splice(i, 1);
  }

  // Prune dead zombies & grant drops
  for (let i = state.zombies.length - 1; i >= 0; i--) {
    const z = state.zombies[i];
    if (z.hp <= 0) {
      events.zombieKilled = true;
      if (!state.stats) state.stats = createDefaultStats();
      state.stats.totalZombiesKilled += 1;
      if (state.intel?.[z.tier]) {
        state.intel[z.tier].kills += 1;
      }
      const drops: Partial<Record<ResourceKey, number>> =
        z.tier === 'boss'
          ? { scrap: 80, electronics: 16, core: 12, rarePart: 6, gold: 120, ammo: 24 }
          : z.tier === 'howler'
            ? { scrap: 8, core: 2, gold: 12, ammo: 2 }
            : {
                scrap: randInt(state, 2, 4),
                core:
                  z.tier === 'white'
                    ? nextRandom(state) < 0.35
                      ? 1
                      : 0
                    : z.tier === 'green' || z.tier === 'runner'
                      ? 1
                      : 2,
                rarePart: z.tier === 'armored' || z.tier === 'acid' ? 1 : 0,
                gold: z.tier === 'white' ? 2 : 5,
                ammo: nextRandom(state) < 0.28 ? 2 : 0,
              };
      if (z.tier === 'boss') {
        pushLog(state, 'info', '👑 击杀【深渊领主】！获得晶核+12、高阶残骸+6、废料+80、金币+120！');
        state.floatingTexts.push({
          x: z.x,
          y: -110,
          text: '👑 领主陨落！',
          color: '#fde047',
          ttl: 2.2,
        });
      }
      awardLoot(state, drops);
      state.zombies.splice(i, 1);
    }
  }
  pruneDeadRaiders(state);

  // Zombie movement, traps, gates & player attacks
  for (const z of state.zombies) {
    z.attackCd = Math.max(0, z.attackCd - dt);
    z.attackAnimTimer = Math.max(0, (z.attackAnimTimer ?? 0) - dt);
    z.hurtTimer = Math.max(0, (z.hurtTimer ?? 0) - dt);
    z.animPhase = (z.animPhase ?? 0) + (Math.abs(z.vx) > 5 ? (z.speed / 58) * 7.5 : 2.0) * dt;
    if (z.stunnedUntil > state.elapsedTime) continue;

    if (z.tier === 'howler' && z.x < 0 && z.hp > 0) {
      z.howlCd = (z.howlCd ?? 4.0) - dt;
      if (z.howlCd <= 0) {
        z.howlCd = 7.5;
        z.attackAnimTimer = 0.56;
        z.attackKind = 'slam';
        state.sonicPulses!.push({
          x: z.x,
          y: -46,
          radius: 14,
          maxRadius: 150,
          ttl: 0.42,
        });
        for (const oz of state.zombies) {
          if (oz.aiState === 'wander' && Math.abs(oz.x - z.x) <= 500) {
            oz.aiState = 'chase';
            oz.gateHitsDone = 0;
          }
        }
        if (state.zombies.length < 22) {
          state.zombies.push(createZombie(state, 'runner', Math.min(-60, z.x + 55)));
        }
        state.audioQueue.push('zombie_attack');
        state.floatingTexts.push({
          x: z.x,
          y: -86,
          text: '🔊 嘶吼唤潮',
          color: '#c084fc',
          ttl: 1.0,
        });
      }
    }

    const inSmoke = state.smokeClouds.some((c) => Math.abs(c.x - z.x) <= c.radius);
    const inShock =
      (state.shelter.shockGridLevel ?? 0) > 0 &&
      !state.shelter.blackout &&
      z.x >= -115 &&
      z.x <= 0;
    const speedMult = (inSmoke ? 0.25 : 1) * (inShock ? 0.58 : 1);

    // Exterior traps
    let blockedByBarricade = false;
    let trapSlow = 1;
    for (const trap of state.shelter.traps) {
      if (!trap.kind || trap.hp <= 0) continue;
      if (Math.abs(z.x - trap.x) <= 28) {
        if (trap.kind === 'wire_trap') {
          trapSlow = 0.45;
          z.hp -= 12 * dt;
          trap.hp = Math.max(0, trap.hp - 4 * dt);
        } else {
          blockedByBarricade = true;
          if (z.attackCd <= 0) {
            z.attackCd = 1.05 + (z.id % 3) * 0.14;
            z.attackAnimTimer = 0.62;
            z.attackKind = 'slam';
            state.audioQueue.push('door_bang');
            state.audioQueue.push('zombie_attack');
            trap.hp = Math.max(0, trap.hp - z.damage * ZOMBIE_TYPES[z.tier].corrodeMult);
            if (trap.hp <= 0) {
              trap.kind = null;
              pushLog(state, 'warn', '一处门外拒马已被尸潮拆毁！');
            }
          }
        }
      }
    }
    if (blockedByBarricade) continue;

    const outerPassable = state.shelter.outerGateOpen || state.shelter.outerGateBreached;
    const wasOutside = z.x < 0;
    const wasLeftIso = z.x <= WORLD.ISOLATION_GATE_X;
    const crowdSlot = (z.id % 4) * 7;

    // Three-way ecosystem: zombies also spot and maul nearby raiders on the same reachable side
    const playerReachable =
      state.player.floor === '0F' && isSameReachableZone(state, z.x, state.player.x);
    let nearRaider: Raider | null = null;
    let nearRaiderDist = Infinity;
    for (const r of state.raiders ?? []) {
      if (r.hp <= 0) continue;
      if (!isSameReachableZone(state, z.x, r.x)) continue;
      const d = Math.abs(r.x - z.x);
      if (d <= 440 && d < nearRaiderDist) {
        nearRaiderDist = d;
        nearRaider = r;
      }
    }
    if (
      nearRaider &&
      (!playerReachable || nearRaiderDist < Math.abs(state.player.x - z.x) + 40)
    ) {
      z.aiState = 'chase';
      z.gateHitsDone = 0;
      if (nearRaiderDist > 34) {
        const rDir = nearRaider.x >= z.x ? 1 : -1;
        z.vx = rDir * z.speed * speedMult * trapSlow;
        z.x += z.vx * dt;
        if (!outerPassable && wasOutside && z.x > WORLD.OUTER_GATE_X - 20) {
          z.x = WORLD.OUTER_GATE_X - 20;
        }
        if (!state.shelter.isolationGateOpen && wasLeftIso && z.x > WORLD.ISOLATION_GATE_X - 20) {
          z.x = WORLD.ISOLATION_GATE_X - 20;
        }
      } else {
        z.vx = 0;
        if (z.attackCd <= 0) {
          z.attackCd = 1.0 + (z.id % 3) * 0.1;
          z.attackAnimTimer = 0.52;
          z.attackKind = 'bite';
          nearRaider.hp -= z.damage;
          nearRaider.hurtTimer = 0.22;
          nearRaider.lastHitBy = 'zombie';
          state.audioQueue.push('zombie_bite');
          state.floatingTexts.push({
            x: nearRaider.x,
            y: -76,
            text: `🧟 -${z.damage}`,
            color: '#f87171',
            ttl: 0.7,
          });
        }
      }
      continue;
    }

    const playerUnderground = state.player.floor !== '0F';

    // Re-aggro wandering zombies ONLY when a real 0F trigger exists (never X-ray tracking underground player!)
    if (
      z.aiState === 'wander' &&
      !playerUnderground &&
      (outerPassable || !wasOutside || state.player.x < 0 || state.hordeWarning || (z.hurtTimer ?? 0) > 0)
    ) {
      z.aiState = 'chase';
      z.gateHitsDone = 0;
    }

    // Underground Player Logic: zombies on 0F lose scent/line-of-sight when player descends to B1-B7.
    // - Outside non-horde zombies roam far in the wasteland instead of camping above the player or gluing to the door.
    // - Interior 0F zombies actively attack live 0F interior defenses or prowl empty 0F corridors (drifting back outside if the outer gate is open, or prowling trapped indoors if sealed).
    if (playerUnderground && !state.hordeWarning && z.tier !== 'boss' && (z.hurtTimer ?? 0) <= 0) {
      if (wasOutside) {
        // Distant/non-sieging wasteland zombies drift out and roam the ruins
        const shouldRoamFar = !outerPassable ? z.aiState === 'wander' : z.x < -220 || z.aiState === 'wander';
        if (shouldRoamFar) {
          z.aiState = 'wander';
          z.wanderTimer = (z.wanderTimer ?? 0) - dt;
          if (
            z.wanderTimer <= 0 ||
            z.wanderTargetX === undefined ||
            z.wanderTargetX > -180 ||
            Math.abs(z.wanderTargetX - z.x) <= 20
          ) {
            z.wanderTargetX = -260 - randRange(state, 80, 940);
            z.wanderTimer = 3.8 + nextRandom(state) * 4.2;
          }
          const wDir = z.wanderTargetX > z.x ? 1 : -1;
          const wDist = Math.abs(z.wanderTargetX - z.x);
          if (wDist > 18) {
            z.vx = wDir * z.speed * 0.44 * speedMult * trapSlow;
            z.x += z.vx * dt;
          } else {
            z.vx = 0;
          }
          z.x = Math.max(WORLD.EXTERIOR_MIN_X + 60, Math.min(WORLD.OUTER_GATE_X - 110, z.x));
          continue;
        }
      } else {
        // Zombie is already INSIDE 0F while player is underground -> NEVER camp over player.x!
        // First look for live reachable 0F interior defenses (sentries/tesla/barricades) to sabotage
        let defTarget: InteriorDefenseSlot | null = null;
        let defDist = Infinity;
        for (const idef of state.shelter.interiorDefenses ?? []) {
          if (!idef.kind || idef.hp <= 0) continue;
          if (!isSameReachableZone(state, z.x, idef.x)) continue;
          const d = Math.abs(idef.x - z.x);
          if (d < defDist) {
            defDist = d;
            defTarget = idef;
          }
        }
        if (defTarget) {
          if (defDist > 26) {
            const dDir = defTarget.x > z.x ? 1 : -1;
            z.vx = dDir * z.speed * 0.85 * speedMult * trapSlow;
            z.x += z.vx * dt;
          } else {
            z.vx = 0;
            if (z.attackCd <= 0) {
              z.attackCd = 1.05 + (z.id % 3) * 0.14;
              z.attackAnimTimer = 0.6;
              z.attackKind = 'slam';
              state.audioQueue.push('door_bang');
              defTarget.hp = Math.max(0, defTarget.hp - z.damage * ZOMBIE_TYPES[z.tier].corrodeMult * 0.65);
              if (defTarget.hp <= 0) {
                defTarget.kind = null;
                pushLog(state, 'alert', `⚠ 0F 室内防线 ${defTarget.id} 已被潜入丧尸摧毁！`);
              }
            }
          }
          continue;
        }

        // Otherwise actively prowl reachable 0F rooms (or drift back out into wasteland if outer gate was left open)
        z.aiState = 'wander';
        z.wanderTimer = (z.wanderTimer ?? 0) - dt;
        const minProwlX = outerPassable
          ? -640
          : !state.shelter.isolationGateOpen && !wasLeftIso
            ? WORLD.ISOLATION_GATE_X + 36
            : WORLD.OUTER_GATE_X + 36;
        const maxProwlX =
          !state.shelter.isolationGateOpen && wasLeftIso
            ? WORLD.ISOLATION_GATE_X - 36
            : WORLD.SHELTER_MAX_X - 70;

        if (
          z.wanderTimer <= 0 ||
          z.wanderTargetX === undefined ||
          z.wanderTargetX < minProwlX ||
          z.wanderTargetX > maxProwlX ||
          Math.abs(z.wanderTargetX - z.x) <= 22
        ) {
          // If outer gate is open, prowling zombies without a 0F target tend to drift back out to the wasteland
          if (outerPassable && nextRandom(state) < 0.65) {
            z.wanderTargetX = -220 - randRange(state, 40, 420);
          } else {
            const span = Math.max(40, maxProwlX - minProwlX);
            let candidate = minProwlX + nextRandom(state) * span;
            if (Math.abs(candidate - z.x) < 120 && span > 260) {
              candidate = z.x > (minProwlX + maxProwlX) * 0.5 ? minProwlX + 40 : maxProwlX - 40;
            }
            z.wanderTargetX = candidate;
          }
          z.wanderTimer = 3.0 + nextRandom(state) * 3.5;
        }

        const pDir = z.wanderTargetX > z.x ? 1 : -1;
        const pDist = Math.abs(z.wanderTargetX - z.x);
        if (pDist > 16) {
          z.vx = pDir * z.speed * 0.52 * speedMult * trapSlow;
          z.x += z.vx * dt;
        } else {
          z.vx = 0;
        }
        // Respect closed gates strictly (trapped zombies never clip or vanish through sealed blast doors)
        if (!outerPassable && z.x < WORLD.OUTER_GATE_X + 20) {
          z.x = WORLD.OUTER_GATE_X + 20;
        }
        if (!state.shelter.isolationGateOpen && wasLeftIso && z.x > WORLD.ISOLATION_GATE_X - 20) {
          z.x = WORLD.ISOLATION_GATE_X - 20;
        } else if (!state.shelter.isolationGateOpen && !wasLeftIso && z.x < WORLD.ISOLATION_GATE_X + 20) {
          z.x = WORLD.ISOLATION_GATE_X + 20;
        }
        continue;
      }
    }

    // Wandering outside after losing interest in sealed safe gate
    if (z.aiState === 'wander' && wasOutside && !outerPassable && state.player.x >= 0) {
      z.wanderTimer = (z.wanderTimer ?? 0) - dt;
      if (z.wanderTimer <= 0 || z.wanderTargetX === undefined || Math.abs(z.wanderTargetX - z.x) <= 16) {
        z.wanderTargetX = -180 - randRange(state, 40, 780);
        z.wanderTimer = 3.5 + nextRandom(state) * 4.0;
      }
      const wDir = z.wanderTargetX > z.x ? 1 : -1;
      const wDist = Math.abs(z.wanderTargetX - z.x);
      if (wDist > 16) {
        z.vx = wDir * z.speed * 0.4 * speedMult * trapSlow;
        z.x += z.vx * dt;
      } else {
        z.vx = 0;
      }
      if (z.x > WORLD.OUTER_GATE_X - 90) {
        z.x = Math.min(z.x, WORLD.OUTER_GATE_X - 90);
      }
      continue;
    }

    // Target selection (horde/boss when player is underground pushes toward 0F fortifications/patrol instead of player's B2 X)
    const fallbackIndoorTarget = !state.shelter.isolationGateOpen
      ? WORLD.ISOLATION_GATE_X - 20 - crowdSlot
      : WORLD.ELEVATOR_CENTER_X + ((z.id % 5) - 2) * 55;
    const effectiveTargetX = playerUnderground ? fallbackIndoorTarget : state.player.x;

    let targetX =
      !playerUnderground && state.player.x < 0 && outerPassable
        ? state.player.x
        : !wasOutside
          ? (!state.shelter.isolationGateOpen && effectiveTargetX > WORLD.ISOLATION_GATE_X
              ? WORLD.ISOLATION_GATE_X - 20 - crowdSlot
              : effectiveTargetX)
          : outerPassable
            ? effectiveTargetX
            : WORLD.OUTER_GATE_X - 20 - crowdSlot;

    if (!state.shelter.isolationGateOpen && wasLeftIso) {
      targetX = Math.min(targetX, WORLD.ISOLATION_GATE_X - 20 - crowdSlot);
    }

    const approachingOuterGate = !outerPassable && wasOutside;
    const approachingIsoGate =
      !state.shelter.isolationGateOpen &&
      wasLeftIso &&
      !approachingOuterGate &&
      targetX >= WORLD.ISOLATION_GATE_X - 48;
    const stopDist = approachingOuterGate || approachingIsoGate ? 2 : 12;

    const dir = targetX > z.x ? 1 : -1;
    const dist = Math.abs(targetX - z.x);
    if (dist > stopDist) {
      z.vx = dir * z.speed * speedMult * trapSlow;
      z.x += z.vx * dt;
    } else {
      z.vx = 0;
    }

    // Clamp only forward crossings into closed gates — never teleport zombies backwards through doors
    if (!outerPassable && wasOutside && z.x > WORLD.OUTER_GATE_X - 20) {
      z.x = WORLD.OUTER_GATE_X - 20;
    } else if (!outerPassable && !wasOutside && z.x < WORLD.OUTER_GATE_X + 20) {
      z.x = WORLD.OUTER_GATE_X + 20;
    }
    if (!state.shelter.isolationGateOpen && wasLeftIso && z.x > WORLD.ISOLATION_GATE_X - 20) {
      z.x = WORLD.ISOLATION_GATE_X - 20;
    } else if (!state.shelter.isolationGateOpen && !wasLeftIso && z.x < WORLD.ISOLATION_GATE_X + 20) {
      z.x = WORLD.ISOLATION_GATE_X + 20;
    }

    // Interior Steel Barricades intercept interior zombies advancing right
    let blockedByIntBarricade = false;
    if (!wasOutside && z.vx >= 0) {
      for (const idef of state.shelter.interiorDefenses ?? []) {
        if (idef.kind === 'steel_barricade' && idef.hp > 0 && z.x >= idef.x - 30 && z.x <= idef.x + 8) {
          z.x = Math.min(z.x, idef.x - 20);
          z.vx = 0;
          blockedByIntBarricade = true;
          if (z.attackCd <= 0) {
            z.attackCd = 1.05 + (z.id % 3) * 0.14;
            z.attackAnimTimer = 0.62;
            z.attackKind = 'slam';
            state.audioQueue.push('door_bang');
            idef.hp = Math.max(0, idef.hp - z.damage * ZOMBIE_TYPES[z.tier].corrodeMult * 0.6);
            if (idef.hp <= 0) {
              idef.kind = null;
              pushLog(state, 'alert', `⚠ 室内防暴拒马 ${idef.id} 已被冲毁！`);
            }
          }
          break;
        }
      }
    }
    if (blockedByIntBarricade) continue;

    // Attack Outer Gate
    if (!outerPassable && z.x >= WORLD.OUTER_GATE_X - 48 && z.x <= 0 && z.attackCd <= 0) {
      z.attackCd = 1.05 + (z.id % 3) * 0.14;
      z.attackAnimTimer = 0.62;
      z.attackKind = 'slam';
      state.gateImpactTimer = 0.22;
      state.cameraShake = Math.max(state.cameraShake ?? 0, 2.0);
      const dmg = computeGateHitDamage(
        z,
        false,
        state.shelter.outerGateLevel ?? 1,
        Boolean(state.shelter.mountainFortressMigrated),
        Boolean(state.tech.modules.quantum_shield),
        getMountainBonusState(state).gateArmorBonus,
      );
      state.shelter.outerGateHp = Math.max(0, state.shelter.outerGateHp - dmg);
      events.gateBanged = true;
      state.audioQueue.push('door_bang');
      state.audioQueue.push('zombie_attack');
      z.gateHitsDone = (z.gateHitsDone ?? 0) + 1;
      const maxSiegeHits =
        state.hordeWarning || z.tier === 'acid' || z.tier === 'armored'
          ? 14
          : playerUnderground
            ? 1 + (z.id % 2)
            : 3 + (z.id % 3);
      if (z.gateHitsDone >= maxSiegeHits && state.shelter.outerGateHp > 0 && state.player.x >= 0) {
        z.aiState = 'wander';
        z.wanderTargetX = -240 - randRange(state, 80, 620);
        z.wanderTimer = 5.0;
      }
      if (state.shelter.outerGateHp <= 0) {
        state.shelter.outerGateBreached = true;
        events.gateBreached = true;
        state.audioQueue.push('alarm');
        pushLog(state, 'alert', '警告！防爆外闸已被丧尸攻破，丧尸涌入 0F 外侧缓冲区！');
      }
      continue;
    }

    // Attack Isolation Gate
    if (
      !state.shelter.isolationGateOpen &&
      z.x >= WORLD.ISOLATION_GATE_X - 48 &&
      z.x <= WORLD.ISOLATION_GATE_X &&
      z.attackCd <= 0
    ) {
      z.attackCd = 1.05 + (z.id % 3) * 0.14;
      z.attackAnimTimer = 0.62;
      z.attackKind = 'slam';
      state.gateImpactTimer = 0.22;
      state.cameraShake = Math.max(state.cameraShake ?? 0, 2.2);
      const dmg = computeGateHitDamage(
        z,
        true,
        state.shelter.isolationGateLevel ?? 1,
        Boolean(state.shelter.mountainFortressMigrated),
        Boolean(state.tech.modules.quantum_shield),
        getMountainBonusState(state).gateArmorBonus,
      );
      state.shelter.isolationGateHp = Math.max(0, state.shelter.isolationGateHp - dmg);
      events.gateBanged = true;
      state.audioQueue.push('door_bang');
      state.audioQueue.push('zombie_attack');
      if (state.shelter.isolationGateHp <= 0) {
        state.shelter.isolationGateOpen = true;
        pushLog(state, 'alert', '内部密封隔离闸被击穿！');
      }
      continue;
    }

    // Attack Player if same side on 0F
    const sameSideOuter =
      outerPassable || (z.x < 0 && state.player.x < 0) || (z.x >= 0 && state.player.x >= 0);
    const sameSideIso =
      state.shelter.isolationGateOpen ||
      (z.x <= WORLD.ISOLATION_GATE_X && state.player.x <= WORLD.ISOLATION_GATE_X) ||
      (z.x >= WORLD.ISOLATION_GATE_X && state.player.x >= WORLD.ISOLATION_GATE_X);

    if (
      state.player.floor === '0F' &&
      sameSideOuter &&
      sameSideIso &&
      Math.abs(z.x - state.player.x) <= 32 &&
      z.attackCd <= 0
    ) {
      z.attackCd = inSmoke ? 1.8 : 0.95;
      z.attackAnimTimer = 0.56;
      z.attackKind = (z.id + Math.floor(state.elapsedTime * 2)) % 2 === 0 ? 'bite' : 'claw';
      state.player.hurtTimer = 0.32;
      state.cameraShake = Math.max(state.cameraShake ?? 0, 6.0);
      state.player.hp = Math.max(0, state.player.hp - z.damage);
      state.player.stress = Math.min(100, state.player.stress + 6);
      events.hitPlayer = true;
      state.audioQueue.push('zombie_attack');
      state.audioQueue.push('player_hurt');
      state.audioQueue.push('zombie_bite');
      state.floatingTexts.push({
        x: state.player.x,
        y: -85,
        text: `-${z.damage}`,
        color: '#ef4444',
        ttl: 0.7,
      });
      if (state.player.hp <= 0) {
        state.player.hp = 0;
        state.fastForward = false;
        state.activeModal = 'gameover';
        state.gameOverReason =
          state.phase === 'locked_out' ? '探索窗口超时，被门外尸潮围杀' : '被丧尸撕咬重伤阵亡';
        state.audioQueue.push('alarm');
        pushLog(state, 'alert', `GAME OVER：${state.gameOverReason}`);
        return events;
      }
    }
  }

  return events;
}

function getScanBonusMult(state: GameState, zombieId: number): number {
  const droneLvl = state.shelter.droneLevel ?? 0;
  if (
    droneLvl > 0 &&
    state.shelter.drone?.active &&
    state.shelter.drone.scannedIds.includes(zombieId)
  ) {
    return 1 + (DEFENSE_TIERS.drone.scanBonus[droneLvl] ?? 0.2);
  }
  return 1;
}

function stepRooftopLaser(state: GameState, dt: number): void {
  const level = state.shelter.rooftopLaserLevel ?? 0;
  const secBonus = getSecurityDefenseBonuses(state);
  const laserEff = getFacilityEfficiency(state.shelter.defenseFatigue?.rooftop_laser ?? 0);
  state.shelter.rooftopLaserCooldown = Math.max(
    0,
    (state.shelter.rooftopLaserCooldown ?? 0) - dt * secBonus.cdRate * laserEff,
  );
  if (level <= 0 || state.shelter.blackout || laserEff <= 0) return;

  const def = DEFENSE_TIERS.rooftop_laser;
  const range = def.range[level] ?? 820;
  const tierScore = (t: ZombieTier): number =>
    t === 'boss' ? 6 : t === 'howler' ? 5 : t === 'armored' ? 4 : t === 'acid' ? 3 : t === 'runner' ? 2 : t === 'green' ? 1 : 0;

  const candidates: Array<{
    id: number;
    x: number;
    score: number;
    intelMult: number;
    applyDmg: (dmg: number) => void;
  }> = [];

  for (const z of state.zombies) {
    if (z.hp > 0 && z.x >= -range && z.x <= 60) {
      candidates.push({
        id: z.id,
        x: z.x,
        score: tierScore(z.tier),
        intelMult: getIntelDamageMult(state, z.tier),
        applyDmg: (dmg) => {
          z.hp -= dmg;
          z.hurtTimer = 0.2;
        },
      });
    }
  }
  for (const r of state.raiders ?? []) {
    if (r.hp > 0 && r.x >= -range && r.x <= 60) {
      candidates.push({
        id: r.id,
        x: r.x,
        score: r.kind === 'breacher' ? 4 : 3.5,
        intelMult: 1,
        applyDmg: (dmg) => {
          r.hp -= dmg;
          r.hurtTimer = 0.2;
          r.lastHitBy = 'defense';
        },
      });
    }
  }

  candidates.sort((a, b) => {
    const ds = b.score - a.score;
    return ds !== 0 ? ds : Math.abs(a.x) - Math.abs(b.x);
  });

  if (candidates.length === 0) return;

  const primary = candidates[0];
  state.shelter.rooftopLaserAngle = Math.atan2(-44 - WORLD.LASER_Y, primary.x - WORLD.LASER_X);
  if (state.shelter.rooftopLaserCooldown > 0) return;

  state.shelter.rooftopLaserCooldown = def.cd[level] ?? 1.45;
  addDefenseFatigue(state, 'rooftop_laser', DEFENSE_FATIGUE_PER_SHOT.rooftop_laser);
  const pierceCount = def.pierceCount[level] ?? 1;
  const baseDmg = def.dmg[level] ?? 58;
  const beamColor = level >= 3 ? '#38bdf8' : level === 2 ? '#f43f5e' : '#ef4444';

  const targets = candidates.slice(0, pierceCount);
  for (const t of targets) {
    const dmg = Math.max(
      1,
      Math.round(
        baseDmg *
          getScanBonusMult(state, t.id) *
          t.intelMult *
          secBonus.dmgMult *
          laserEff *
          getOrbitalFireMult(state),
      ),
    );
    t.applyDmg(dmg);
    state.laserBeams!.push({
      x1: WORLD.LASER_X,
      y1: WORLD.LASER_Y,
      x2: t.x,
      y2: -44,
      color: beamColor,
      ttl: 0.18,
      width: 2.5 + level,
    });
    state.floatingTexts.push({
      x: t.x,
      y: -82,
      text: `⚡ -${dmg}`,
      color: '#38bdf8',
      ttl: 0.65,
    });
  }
  state.audioQueue.push('laser_fire');
}

function stepDrone(state: GameState, dt: number): void {
  const level = state.shelter.droneLevel ?? 0;
  const drone = state.shelter.drone;
  if (!drone) return;

  const droneEff = getFacilityEfficiency(state.shelter.defenseFatigue?.drone ?? 0);
  if (level <= 0 || state.shelter.blackout || droneEff <= 0) {
    drone.active = false;
    drone.scannedIds = [];
    const dxHome = WORLD.DRONE_BAY_X - drone.x;
    const dyHome = WORLD.DRONE_BAY_Y - drone.y;
    drone.vx = Math.abs(dxHome) > 2 ? Math.sign(dxHome) * 180 : 0;
    drone.x += dxHome * Math.min(1, dt * 4);
    drone.y += dyHome * Math.min(1, dt * 4);
    return;
  }

  const secBonus = getSecurityDefenseBonuses(state);
  drone.active = true;
  drone.fireCd = Math.max(0, drone.fireCd - dt * secBonus.cdRate * droneEff);
  const def = DEFENSE_TIERS.drone;
  const patrolRange = def.patrolRange[level] ?? 900;

  let goalX: number;
  if (def.escortPlayer[level] && state.player.x < -10) {
    goalX = Math.max(WORLD.EXTERIOR_MIN_X + 60, Math.min(-40, state.player.x - 10));
  } else {
    const outdoor = state.zombies
      .filter((z) => z.hp > 0 && z.x >= -patrolRange && z.x <= -10)
      .sort((a, b) => Math.abs(a.x - drone.x) - Math.abs(b.x - drone.x));
    if (outdoor.length > 0) {
      goalX = Math.max(-patrolRange, Math.min(-55, outdoor[0].x + 24));
    } else {
      const span = patrolRange * 0.55;
      goalX = -90 - span * (0.5 + 0.5 * Math.sin(state.elapsedTime * 0.45));
    }
  }
  drone.targetX = goalX;
  const diff = goalX - drone.x;
  drone.vx = Math.max(-360, Math.min(360, diff * 4.5));
  drone.x += drone.vx * dt;
  drone.y = -194 + Math.sin(state.elapsedTime * 3.4) * 6;

  // Radar scan cone tags all zombies & raiders below within 230px horizontally
  const scanned: Array<{ id: number; x: number }> = [
    ...state.zombies.filter((z) => z.hp > 0 && Math.abs(z.x - drone.x) <= 230),
    ...(state.raiders ?? []).filter((r) => r.hp > 0 && Math.abs(r.x - drone.x) <= 230),
  ];
  drone.scannedIds = scanned.map((e) => e.id);

  if (drone.fireCd <= 0 && scanned.length > 0) {
    scanned.sort((a, b) => Math.abs(a.x - drone.x) - Math.abs(b.x - drone.x));
    const target = scanned[0];
    drone.fireCd = def.cd[level] ?? 0.65;
    addDefenseFatigue(state, 'drone', DEFENSE_FATIGUE_PER_SHOT.drone);
    const angle = Math.atan2(-42 - drone.y, target.x - drone.x);
    state.projectiles.push({
      id: state.nextEntityId++,
      owner: 'turret',
      weapon: 'pulse',
      floor: '0F',
      x: drone.x,
      y: drone.y + 8,
      vx: Math.cos(angle) * 1350,
      vy: Math.sin(angle) * 1350,
      damage: Math.max(
        1,
        Math.round((def.dmg[level] ?? 22) * secBonus.dmgMult * droneEff * getOrbitalFireMult(state)),
      ),
      pierceArmor: level >= 3,
      pierceIsolation: false,
      knockback: 14,
      life: 0.6,
    });
    state.tracers.push({
      x1: drone.x,
      y1: drone.y + 8,
      x2: drone.x + Math.cos(angle) * 42,
      y2: drone.y + 8 + Math.sin(angle) * 42,
      color: '#34d399',
      ttl: 0.06,
    });
    state.audioQueue.push('drone_shot');
  }
}

function stepShockGrid(state: GameState, dt: number): void {
  const level = state.shelter.shockGridLevel ?? 0;
  const secBonus = getSecurityDefenseBonuses(state);
  const shockEff = getFacilityEfficiency(state.shelter.defenseFatigue?.shock_grid ?? 0);
  state.shelter.shockGridCooldown = Math.max(
    0,
    (state.shelter.shockGridCooldown ?? 0) - dt * secBonus.cdRate * shockEff,
  );
  if (level <= 0 || state.shelter.blackout || shockEff <= 0) return;
  if (state.shelter.shockGridCooldown > 0) return;

  const trapped: Array<{
    id: number;
    x: number;
    intelMult: number;
    applyShock: (dmg: number, kb: number) => void;
  }> = [];
  for (const z of state.zombies) {
    if (z.hp > 0 && z.x >= -115 && z.x <= 0) {
      trapped.push({
        id: z.id,
        x: z.x,
        intelMult: getIntelDamageMult(state, z.tier),
        applyShock: (dmg, kb) => {
          z.hp -= dmg;
          z.hurtTimer = 0.16;
          if (kb > 0) {
            z.x -= kb * 0.45;
            z.stunnedUntil = Math.max(z.stunnedUntil, state.elapsedTime + 0.28);
          }
        },
      });
    }
  }
  for (const r of state.raiders ?? []) {
    if (r.hp > 0 && r.x >= -115 && r.x <= 0) {
      trapped.push({
        id: r.id,
        x: r.x,
        intelMult: 1,
        applyShock: (dmg, kb) => {
          r.hp -= dmg;
          r.hurtTimer = 0.16;
          r.lastHitBy = 'defense';
          if (kb > 0) {
            r.x -= kb * 0.45;
            r.fireCd = Math.max(r.fireCd, 0.4);
          }
        },
      });
    }
  }
  if (trapped.length === 0) return;

  const def = DEFENSE_TIERS.shock_grid;
  state.shelter.shockGridCooldown = def.cd[level] ?? 0.85;
  addDefenseFatigue(state, 'shock_grid', DEFENSE_FATIGUE_PER_SHOT.shock_grid);
  const baseDmg = def.dmg[level] ?? 14;
  const knockback = def.knockback[level] ?? 0;

  for (const t of trapped.slice(0, 4)) {
    const dmg = Math.max(
      1,
      Math.round(baseDmg * getScanBonusMult(state, t.id) * t.intelMult * secBonus.dmgMult * shockEff),
    );
    t.applyShock(dmg, knockback);
    state.floatingTexts.push({
      x: t.x,
      y: -72,
      text: `⚡ -${dmg}`,
      color: '#a7f3d0',
      ttl: 0.55,
    });
  }
  state.audioQueue.push('shock_zap');
  if (knockback > 0) {
    state.sonicPulses!.push({
      x: -58,
      y: -36,
      radius: 16,
      maxRadius: 112,
      ttl: 0.34,
    });
    state.audioQueue.push('sonic_pulse');
  }
}

function stepInteriorDefenses(
  state: GameState,
  dt: number,
  secBonus: { cdRate: number; dmgMult: number },
): void {
  const slots = state.shelter.interiorDefenses ?? [];
  if (slots.length === 0) return;

  const orbitalMult = getOrbitalFireMult(state);
  const raiders = state.raiders ?? [];

  const getSameZoneIntruders = (x: number, range: number) => {
    const isoGateOpen = state.shelter.isolationGateOpen || Boolean(state.tech.modules.orbital_relay);
    const sameSide = (tx: number) =>
      isoGateOpen ||
      (x <= WORLD.ISOLATION_GATE_X && tx <= WORLD.ISOLATION_GATE_X) ||
      (x >= WORLD.ISOLATION_GATE_X && tx >= WORLD.ISOLATION_GATE_X);
    const targets: Array<{ x: number; hp: number; hurtTimer?: number; stunnedUntil?: number; fireCd?: number; isZombie: boolean }> = [];
    for (const z of state.zombies) {
      if (z.hp > 0 && z.x >= 0 && Math.abs(z.x - x) <= range && sameSide(z.x)) {
        targets.push({
          get x() { return z.x; },
          get hp() { return z.hp; },
          set hp(v: number) { z.hp = v; },
          set hurtTimer(v: number) { z.hurtTimer = v; },
          set stunnedUntil(v: number) { z.stunnedUntil = v; },
          isZombie: true,
        });
      }
    }
    for (const r of raiders) {
      if (r.hp > 0 && r.x >= 0 && Math.abs(r.x - x) <= range && sameSide(r.x)) {
        targets.push({
          get x() { return r.x; },
          get hp() { return r.hp; },
          set hp(v: number) { r.hp = v; r.lastHitBy = 'defense'; },
          set hurtTimer(v: number) { r.hurtTimer = v; },
          get fireCd() { return r.fireCd; },
          set fireCd(v: number) { r.fireCd = v; },
          isZombie: false,
        });
      }
    }
    return targets.sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x));
  };

  for (const idef of slots) {
    if (!idef.kind || idef.hp <= 0 || idef.kind === 'steel_barricade') continue;
    const eff = getFacilityEfficiency(idef.fatigue ?? 0);
    idef.cooldown = Math.max(0, idef.cooldown - dt * secBonus.cdRate * eff);
    if (state.shelter.blackout || eff <= 0 || idef.cooldown > 0) continue;

    const def = INTERIOR_DEFENSES[idef.kind];
    const lvlMult = INTERIOR_DEFENSE_LEVEL_MULTS[Math.max(1, Math.min(3, idef.level ?? 1))] ?? 1;
    const inRange = getSameZoneIntruders(idef.x, def.range);
    if (inRange.length === 0) continue;

    idef.cooldown = def.cd;
    if (idef.kind === 'auto_sentry') {
      const target = inRange[0];
      const dmg = Math.max(1, Math.round(def.dmg * lvlMult * secBonus.dmgMult * orbitalMult * eff));
      target.hp -= dmg;
      target.hurtTimer = 0.16;
      idef.fatigue = Math.min(100, (idef.fatigue ?? 0) + 1.2);
      state.laserBeams!.push({
        x1: idef.x,
        y1: -160,
        x2: target.x,
        y2: -44,
        color: '#38bdf8',
        ttl: 0.12,
        width: 2.2,
      });
      state.floatingTexts.push({
        x: target.x,
        y: -80,
        text: `哨塔 -${dmg}`,
        color: '#38bdf8',
        ttl: 0.55,
      });
      state.audioQueue.push('turret_shot');
    } else if (idef.kind === 'laser_tripwire') {
      const target = inRange[0];
      const dmg = Math.max(1, Math.round(def.dmg * lvlMult * orbitalMult * eff));
      target.hp -= dmg;
      target.hurtTimer = 0.2;
      if (target.isZombie) {
        target.stunnedUntil = state.elapsedTime + 0.9;
      } else {
        target.fireCd = (target.fireCd ?? 0) + 0.9;
      }
      idef.fatigue = Math.min(100, (idef.fatigue ?? 0) + 2.0);
      state.laserBeams!.push({
        x1: idef.x,
        y1: -172,
        x2: idef.x,
        y2: 0,
        color: '#ef4444',
        ttl: 0.2,
        width: 3.0,
      });
      state.floatingTexts.push({
        x: target.x,
        y: -82,
        text: `绊雷定身 -${dmg}`,
        color: '#fb7185',
        ttl: 0.65,
      });
      state.audioQueue.push('laser_fire');
    } else if (idef.kind === 'tesla_coil') {
      const dmg = Math.max(1, Math.round(def.dmg * lvlMult * secBonus.dmgMult * orbitalMult * eff));
      for (const target of inRange.slice(0, 3)) {
        target.hp -= dmg;
        target.hurtTimer = 0.16;
        state.laserBeams!.push({
          x1: idef.x,
          y1: -76,
          x2: target.x,
          y2: -44,
          color: '#22d3ee',
          ttl: 0.16,
          width: 2.0,
        });
        state.floatingTexts.push({
          x: target.x,
          y: -76,
          text: `⚡ -${dmg}`,
          color: '#67e8f9',
          ttl: 0.55,
        });
      }
      idef.fatigue = Math.min(100, (idef.fatigue ?? 0) + 1.6);
      state.audioQueue.push('shock_zap');
    }
  }
}

export function createRaider(state: GameState, kind: RaiderKind, x: number): Raider {
  const isBreacher = kind === 'breacher';
  return {
    id: state.nextEntityId++,
    kind,
    x,
    y: 0,
    vx: 0,
    hp: isBreacher ? 150 : 105,
    maxHp: isBreacher ? 150 : 105,
    fireCd: 0.8 + nextRandom(state) * 0.6,
    hurtTimer: 0,
    animPhase: nextRandom(state) * Math.PI * 2,
  };
}

/** Checks whether two X coordinates lie on the same passable side of closed blast/isolation gates. */
function isSameReachableZone(state: GameState, x1: number, x2: number): boolean {
  const outerClosed = !state.shelter.outerGateOpen && !state.shelter.outerGateBreached;
  if (outerClosed && (x1 < 0) !== (x2 < 0)) return false;
  if (!state.shelter.isolationGateOpen && (x1 <= WORLD.ISOLATION_GATE_X) !== (x2 <= WORLD.ISOLATION_GATE_X)) {
    return false;
  }
  return true;
}

/** Prunes dead raiders and awards scavenged bounty immediately on the kill tick. */
function pruneDeadRaiders(state: GameState): void {
  if (!state.raiders) return;
  for (let i = state.raiders.length - 1; i >= 0; i--) {
    const r = state.raiders[i];
    if (r.hp <= 0) {
      if (!state.stats) state.stats = createDefaultStats();
      state.stats.totalRaidersKilled += 1;
      const label = r.kind === 'breacher' ? '爆破掠夺者' : '持枪掠夺者';
      if (r.lastHitBy === 'zombie') {
        state.floatingTexts.push({
          x: r.x,
          y: -86,
          text: '☠ 遭尸潮吞噬',
          color: '#f87171',
          ttl: 1.4,
        });
        pushLog(state, 'warn', `☠ 废土【${label}】在屋外被丧尸群围攻撕碎！`);
      } else {
        awardLoot(state, {
          gold: 25,
          ammo: 10,
          electronics: 3,
          scrap: 12,
          food: 1,
          rarePart: r.kind === 'breacher' ? 1 : 0,
        });
        state.floatingTexts.push({
          x: r.x,
          y: -86,
          text: '🏴‍☠️ 击退掠夺者 (+25金 +10弹)',
          color: '#fbbf24',
          ttl: 1.4,
        });
        pushLog(state, 'info', `击杀废土【${label}】，缴获金币+25、弹药+10！`);
      }
      state.raiders.splice(i, 1);
    }
  }
}

function stepRaiders(state: GameState, dt: number): void {
  if (!state.raiders) state.raiders = [];

  // Scheduled raider incursion on Day 2+ closed phases (once per night)
  if (
    state.phase === 'closed' &&
    state.day >= 2 &&
    (state.raiderRaidDay ?? 0) < state.day &&
    state.phaseTimer < state.phaseDuration * 0.75
  ) {
    state.raiderRaidDay = state.day;
    state.raiders.push(createRaider(state, 'breacher', -840));
    state.raiders.push(createRaider(state, 'rifleman', -940));
    if (state.day >= 4) {
      state.raiders.push(createRaider(state, 'rifleman', -1020));
    }
    state.audioQueue.push('alarm');
    pushLog(state, 'alert', `🏴‍☠️ 警告：第 ${state.day} 夜废土人类掠夺者趁夜迫近防线，请注意枪火交锋！`);
  }

  pruneDeadRaiders(state);

  const outerPassable = state.shelter.outerGateOpen || state.shelter.outerGateBreached;
  const rockFactor = state.shelter.mountainFortressMigrated ? 0.55 : 1.0;
  const shieldFactor = state.tech.modules.quantum_shield ? 0.75 : 1.0;
  const glacierFactor = Math.max(0.5, 1 - getMountainBonusState(state).gateArmorBonus);

  for (const r of state.raiders) {
    r.fireCd = Math.max(0, r.fireCd - dt);
    r.hurtTimer = Math.max(0, (r.hurtTimer ?? 0) - dt);
    r.animPhase = (r.animPhase ?? 0) + (Math.abs(r.vx) > 5 ? 6.5 : 2.0) * dt;

    const wasOutside = r.x < 0;
    const wasLeftIso = r.x <= WORLD.ISOLATION_GATE_X;

    // Three-way ecosystem: raiders defend themselves against nearby reachable zombies
    let nearZombie: Zombie | null = null;
    let nearZombieDist = Infinity;
    for (const z of state.zombies) {
      if (z.hp <= 0 || !isSameReachableZone(state, r.x, z.x)) continue;
      const d = Math.abs(z.x - r.x);
      if (d <= 340 && d < nearZombieDist) {
        nearZombieDist = d;
        nearZombie = z;
      }
    }
    if (nearZombie) {
      const zDir: 1 | -1 = nearZombie.x >= r.x ? 1 : -1;
      r.facing = zDir;
      if (r.kind === 'rifleman') {
        if (nearZombieDist < 150) {
          r.vx = -zDir * 70;
          r.x += r.vx * dt;
          if (r.x < WORLD.EXTERIOR_MIN_X + 20) r.x = WORLD.EXTERIOR_MIN_X + 20;
          if (!outerPassable && wasOutside && r.x > WORLD.OUTER_GATE_X - 22) r.x = WORLD.OUTER_GATE_X - 22;
          if (!outerPassable && !wasOutside && r.x < WORLD.OUTER_GATE_X + 22) r.x = WORLD.OUTER_GATE_X + 22;
          if (!state.shelter.isolationGateOpen && wasLeftIso && r.x > WORLD.ISOLATION_GATE_X - 22) {
            r.x = WORLD.ISOLATION_GATE_X - 22;
          }
          if (!state.shelter.isolationGateOpen && !wasLeftIso && r.x < WORLD.ISOLATION_GATE_X + 22) {
            r.x = WORLD.ISOLATION_GATE_X + 22;
          }
        } else {
          r.vx = 0;
        }
        if (r.fireCd <= 0) {
          r.fireCd = 1.15;
          state.projectiles.push({
            id: state.nextEntityId++,
            owner: 'enemy',
            weapon: 'pistol',
            floor: '0F',
            x: r.x + zDir * 18,
            y: -58,
            vx: zDir * 720,
            vy: 0,
            damage: 22,
            pierceArmor: false,
            pierceIsolation: false,
            knockback: 16,
            life: 0.65,
          });
          state.tracers.push({
            x1: r.x + zDir * 18,
            y1: -58,
            x2: r.x + zDir * 56,
            y2: -58,
            color: '#ef4444',
            ttl: 0.08,
          });
          state.audioQueue.push('gun_pistol');
        }
        continue;
      }
      if (r.kind === 'breacher' && nearZombieDist <= 64) {
        r.vx = 0;
        if (r.fireCd <= 0) {
          r.fireCd = 1.15;
          nearZombie.hp -= 26;
          nearZombie.hurtTimer = 0.2;
          nearZombie.x += zDir * 36;
          state.floatingTexts.push({
            x: nearZombie.x,
            y: -74,
            text: '💥 -26',
            color: '#fb923c',
            ttl: 0.65,
          });
          state.audioQueue.push('door_bang');
        }
        continue;
      }
    }

    r.facing = state.player.x >= r.x ? 1 : -1;
    const speed = r.kind === 'breacher' ? 78 : 88;
    const standOff = r.kind === 'rifleman' ? 240 : 28;
    const goalX =
      state.player.x < 0 && outerPassable
        ? state.player.x - Math.sign(state.player.x - r.x || 1) * standOff
        : wasOutside && !outerPassable
          ? WORLD.OUTER_GATE_X - (r.kind === 'breacher' ? 26 : 160)
          : !state.shelter.isolationGateOpen && wasLeftIso && state.player.x > WORLD.ISOLATION_GATE_X
            ? WORLD.ISOLATION_GATE_X - 26
            : state.player.x - Math.sign(state.player.x - r.x || 1) * standOff;

    const dx = goalX - r.x;
    if (Math.abs(dx) > 14) {
      r.vx = Math.sign(dx) * speed;
      r.x += r.vx * dt;
    } else {
      r.vx = 0;
    }

    if (!outerPassable && wasOutside && r.x > WORLD.OUTER_GATE_X - 22) {
      r.x = WORLD.OUTER_GATE_X - 22;
      r.vx = 0;
    }
    if (!state.shelter.isolationGateOpen && wasLeftIso && r.x > WORLD.ISOLATION_GATE_X - 22) {
      r.x = WORLD.ISOLATION_GATE_X - 22;
      r.vx = 0;
    }

    // Intercept at interior steel barricades
    if (!wasOutside && r.vx >= 0) {
      for (const idef of state.shelter.interiorDefenses ?? []) {
        if (idef.kind === 'steel_barricade' && idef.hp > 0 && r.x >= idef.x - 32 && r.x <= idef.x + 8) {
          r.x = Math.min(r.x, idef.x - 24);
          r.vx = 0;
          if (r.fireCd <= 0) {
            r.fireCd = 1.25;
            idef.hp = Math.max(0, idef.hp - (r.kind === 'breacher' ? 32 : 12));
            state.audioQueue.push('door_bang');
            if (idef.hp <= 0) {
              idef.kind = null;
              pushLog(state, 'alert', `⚠ 掠夺者摧毁了室内拒马 ${idef.id}！`);
            }
          }
        }
      }
    }

    // Breacher attacks closed gates; Rifleman fires hostile bullets
    if (!outerPassable && r.x >= WORLD.OUTER_GATE_X - 42 && r.x <= 0 && r.fireCd <= 0) {
      r.fireCd = 1.3;
      const armorFactor =
        DEFENSE_TIERS.outer_gate.armorFactor[Math.max(1, Math.min(4, state.shelter.outerGateLevel ?? 1))] ?? 1.0;
      const dmg = (r.kind === 'breacher' ? 28 : 9) * armorFactor * rockFactor * shieldFactor * glacierFactor;
      state.shelter.outerGateHp = Math.max(0, state.shelter.outerGateHp - dmg);
      state.gateImpactTimer = 0.2;
      state.audioQueue.push('door_bang');
      if (state.shelter.outerGateHp <= 0) {
        state.shelter.outerGateBreached = true;
        state.audioQueue.push('alarm');
        pushLog(state, 'alert', '🚨 掠夺者爆破攻破了防爆外闸！');
      }
      continue;
    }

    if (
      !state.shelter.isolationGateOpen &&
      r.x >= WORLD.ISOLATION_GATE_X - 42 &&
      r.x <= WORLD.ISOLATION_GATE_X &&
      r.fireCd <= 0
    ) {
      r.fireCd = 1.3;
      const isoFactor =
        DEFENSE_TIERS.isolation_gate.armorFactor[Math.max(1, Math.min(3, state.shelter.isolationGateLevel ?? 1))] ?? 0.65;
      const dmg = (r.kind === 'breacher' ? 26 : 8) * isoFactor * rockFactor * shieldFactor * glacierFactor;
      state.shelter.isolationGateHp = Math.max(0, state.shelter.isolationGateHp - dmg);
      state.audioQueue.push('door_bang');
      if (state.shelter.isolationGateHp <= 0) {
        state.shelter.isolationGateOpen = true;
        pushLog(state, 'alert', '🚨 掠夺者炸穿了内部隔离闸！');
      }
      continue;
    }

    if (r.kind === 'rifleman' && r.fireCd <= 0 && Math.abs(state.player.x - r.x) <= 680) {
      r.fireCd = 1.65;
      const dir = state.player.x >= r.x ? 1 : -1;
      state.projectiles.push({
        id: state.nextEntityId++,
        owner: 'enemy',
        weapon: 'pistol',
        floor: '0F',
        x: r.x + dir * 18,
        y: -58,
        vx: dir * 680,
        vy: 0,
        damage: 14,
        pierceArmor: false,
        pierceIsolation: false,
        knockback: 8,
        life: 0.95,
      });
      state.tracers.push({
        x1: r.x + dir * 18,
        y1: -58,
        x2: r.x + dir * 56,
        y2: -58,
        color: '#ef4444',
        ttl: 0.08,
      });
      state.audioQueue.push('gun_pistol');
    }
  }
}
