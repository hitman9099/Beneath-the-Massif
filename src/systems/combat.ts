import {
  DEFENSE_FATIGUE_PER_SHOT,
  DEFENSE_TIERS,
  GATE_ARMOR_MULT,
  WEAPONS,
  WORLD,
  ZOMBIE_TYPES,
} from '../core/constants';
import { nextRandom, randInt, randRange } from '../core/rng';
import { computeIntruderAlert, getFacilityEfficiency, pushLog } from '../core/simulation';
import { createDefaultDefenseFatigue } from '../core/state';
import type {
  CombatEvents,
  DefenseFatigueKey,
  GameState,
  InputState,
  ResourceKey,
  WeaponId,
  Zombie,
  ZombieTier,
} from '../core/types';

const GUN_PIVOT_LOCAL_X = 5.3;
const GUN_PIVOT_LOCAL_Y = -64.3;
const WEAPON_BARREL_LEN: Record<WeaponId, number> = {
  pistol: 16,
  crossbow: 23,
  shotgun: 24,
  pulse: 27,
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
): number {
  const armorFactor = isIsolationGate
    ? DEFENSE_TIERS.isolation_gate.armorFactor[Math.max(1, Math.min(3, gateLevel))] ?? 0.65
    : DEFENSE_TIERS.outer_gate.armorFactor[Math.max(1, Math.min(4, gateLevel))] ?? 1.0;
  const rockFactor = mountainMigrated ? 0.55 : 1.0;
  return z.damage * ZOMBIE_TYPES[z.tier].corrodeMult * GATE_ARMOR_MULT[z.tier] * armorFactor * rockFactor;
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
  state.cameraShake = Math.max(state.cameraShake ?? 0, w === 'shotgun' ? 5.5 : 2.5);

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
      x: spawnX,
      y: spawnY,
      vx: Math.cos(angle) * def.projectileSpeed,
      vy: Math.sin(angle) * def.projectileSpeed,
      damage: def.damage,
      pierceArmor: def.pierceArmor,
      pierceIsolation: def.pierceIsolation,
      knockback: def.knockback,
      life: 1.1,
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
    let best: Zombie | null = null;
    let bestDist = Infinity;
    for (const z of state.zombies) {
      if (z.x >= -tRange && z.x <= 80 && z.hp > 0) {
        const d = Math.abs(z.x - WORLD.TURRET_X);
        if (d < bestDist) {
          bestDist = d;
          best = z;
        }
      }
    }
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
        x: muzzleX,
        y: muzzleY,
        vx: Math.cos(angle) * 1150,
        vy: Math.sin(angle) * 1150,
        damage: Math.max(1, Math.round((tDef.dmg[turretLvl] ?? 24) * secBonus.dmgMult * turretEff)),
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

  // Rooftop High-Energy Laser Cannon (consumes power, zero ammo, prioritizes armored/acid)
  stepRooftopLaser(state, dt);

  // Autonomous Surveillance & Attack Drone (patrols, radar-scans, boosts damage, shoots, escorts at Lv.3)
  stepDrone(state, dt);

  // Exterior Shock & Sonic Defense Grid ([-115, 0] perimeter shock + Lv.3 sonic knockback)
  stepShockGrid(state, dt);

  // Projectiles
  for (let i = state.projectiles.length - 1; i >= 0; i--) {
    const p = state.projectiles[i];
    const prevX = p.x;
    const prevY = p.y;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;

    if (p.life <= 0 || p.x < WORLD.EXTERIOR_MIN_X || p.x > WORLD.SHELTER_MAX_X) {
      state.projectiles.splice(i, 1);
      continue;
    }

    // Closed Outer Gate blocks player bullets (turret shoots from overhead embrasure)
    if (
      p.owner === 'player' &&
      !state.shelter.outerGateOpen &&
      !state.shelter.outerGateBreached &&
      ((prevX <= WORLD.OUTER_GATE_X && p.x >= WORLD.OUTER_GATE_X) ||
        (prevX >= WORLD.OUTER_GATE_X && p.x <= WORLD.OUTER_GATE_X))
    ) {
      state.projectiles.splice(i, 1);
      continue;
    }

    // Closed Isolation Gate blocks everything EXCEPT Tier-4 Pulse Rifle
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
    const dx = p.x - prevX;
    const ordered =
      p.vx >= 0
        ? [...state.zombies].sort((a, b) => a.x - b.x)
        : [...state.zombies].sort((a, b) => b.x - a.x);

    let hit = false;
    for (const z of ordered) {
      if (z.hp <= 0) continue;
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
          text: isWeakPoint ? `弱点 -${dmg}` : `-${dmg}`,
          color: isWeakPoint ? '#fde047' : '#f87171',
          ttl: 0.6,
        });
        if (z.hp <= 0 && p.weapon === 'crossbow' && nextRandom(state) < 0.4) {
          state.resources.ammo += 1;
        }
        hit = true;
        break;
      }
    }
    if (hit) state.projectiles.splice(i, 1);
  }

  // Prune dead zombies & grant drops
  for (let i = state.zombies.length - 1; i >= 0; i--) {
    const z = state.zombies[i];
    if (z.hp <= 0) {
      events.zombieKilled = true;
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

    // Re-aggro wandering zombies if outer gate opens, player ventures out, horde strikes, or zombie takes damage
    if (
      z.aiState === 'wander' &&
      (outerPassable || !wasOutside || state.player.x < 0 || state.hordeWarning || (z.hurtTimer ?? 0) > 0)
    ) {
      z.aiState = 'chase';
      z.gateHitsDone = 0;
    }

    // Wandering outside after losing interest in sealed safe gate
    if (z.aiState === 'wander' && wasOutside && !outerPassable && state.player.x >= 0) {
      z.wanderTimer = (z.wanderTimer ?? 0) - dt;
      if (z.wanderTimer <= 0 || z.wanderTargetX === undefined || Math.abs(z.wanderTargetX - z.x) <= 16) {
        z.wanderTargetX = -150 - randRange(state, 40, 760);
        z.wanderTimer = 3.5 + nextRandom(state) * 4.0;
      }
      const wDir = z.wanderTargetX > z.x ? 1 : -1;
      const wDist = Math.abs(z.wanderTargetX - z.x);
      if (wDist > 16) {
        z.vx = wDir * z.speed * 0.38 * speedMult * trapSlow;
        z.x += z.vx * dt;
      } else {
        z.vx = 0;
      }
      if (z.x > WORLD.OUTER_GATE_X - 90) {
        z.x = Math.min(z.x, WORLD.OUTER_GATE_X - 90);
      }
      continue;
    }

    let targetX =
      state.player.x < 0 && outerPassable
        ? state.player.x
        : !wasOutside
          ? (!state.shelter.isolationGateOpen && state.player.x > WORLD.ISOLATION_GATE_X
              ? WORLD.ISOLATION_GATE_X - 20 - crowdSlot
              : state.player.x)
          : outerPassable
            ? state.player.x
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
      );
      state.shelter.outerGateHp = Math.max(0, state.shelter.outerGateHp - dmg);
      events.gateBanged = true;
      state.audioQueue.push('door_bang');
      state.audioQueue.push('zombie_attack');
      z.gateHitsDone = (z.gateHitsDone ?? 0) + 1;
      const maxSiegeHits =
        state.hordeWarning || z.tier === 'acid' || z.tier === 'armored' ? 14 : 3 + (z.id % 3);
      if (z.gateHitsDone >= maxSiegeHits && state.shelter.outerGateHp > 0 && state.player.x >= 0) {
        z.aiState = 'wander';
        z.wanderTargetX = -180 - randRange(state, 80, 560);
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

  const candidates = state.zombies
    .filter((z) => z.hp > 0 && z.x >= -range && z.x <= 60)
    .sort((a, b) => {
      const ds = tierScore(b.tier) - tierScore(a.tier);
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
      Math.round(baseDmg * getScanBonusMult(state, t.id) * getIntelDamageMult(state, t.tier) * secBonus.dmgMult * laserEff),
    );
    t.hp -= dmg;
    t.hurtTimer = 0.2;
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

  // Radar scan cone tags all zombies below within 230px horizontally
  const scanned = state.zombies.filter((z) => z.hp > 0 && Math.abs(z.x - drone.x) <= 230);
  drone.scannedIds = scanned.map((z) => z.id);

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
      x: drone.x,
      y: drone.y + 8,
      vx: Math.cos(angle) * 1350,
      vy: Math.sin(angle) * 1350,
      damage: Math.max(1, Math.round((def.dmg[level] ?? 22) * secBonus.dmgMult * droneEff)),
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

  const trapped = state.zombies.filter((z) => z.hp > 0 && z.x >= -115 && z.x <= 0);
  if (trapped.length === 0) return;

  const def = DEFENSE_TIERS.shock_grid;
  state.shelter.shockGridCooldown = def.cd[level] ?? 0.85;
  addDefenseFatigue(state, 'shock_grid', DEFENSE_FATIGUE_PER_SHOT.shock_grid);
  const baseDmg = def.dmg[level] ?? 14;
  const knockback = def.knockback[level] ?? 0;

  for (const z of trapped.slice(0, 4)) {
    const dmg = Math.max(
      1,
      Math.round(baseDmg * getScanBonusMult(state, z.id) * getIntelDamageMult(state, z.tier) * secBonus.dmgMult * shockEff),
    );
    z.hp -= dmg;
    z.hurtTimer = 0.16;
    if (knockback > 0) {
      z.x -= knockback * 0.45;
      z.stunnedUntil = Math.max(z.stunnedUntil, state.elapsedTime + 0.28);
    }
    state.floatingTexts.push({
      x: z.x,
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
