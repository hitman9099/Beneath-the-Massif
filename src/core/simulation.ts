import {
  ACHIEVEMENTS,
  ACHIEVEMENT_IDS,
  BASE_SHELTER_POWER_W,
  BASE_SHELTER_VENT,
  BASE_STORAGE_CAPS,
  BOT_HUB_TIERS,
  DEFENSE_FATIGUE_PASSIVE_PER_SEC,
  DEFENSE_TIERS,
  INTERIOR_DEFENSES,
  LIGHTNING_SPLASH_DMG,
  LIGHTNING_ZOMBIE_DMG,
  LIGHTNING_ZOMBIE_STRIKE_CHANCE,
  MOUNTAIN_RANGES,
  MOUNTAIN_WIDTH_TIERS,
  ROOMS,
  ROOM_DOMAIN,
  ROOM_FATIGUE_CLOSED_PER_SEC,
  ROOM_FATIGUE_WINDOW_PER_SEC,
  ROOM_LEVEL_MULTS,
  SURVIVOR_DAILY_FOOD,
  SURVIVOR_DAILY_WATER,
  SURVIVOR_EXTRA_FOOD,
  SURVIVOR_EXTRA_WATER,
  TIMING,
  TUNNEL_LEVEL_MULTS,
  TURRET_POWER_W,
  WEATHER_META,
  WORLD,
  ZOMBIE_TYPES,
  getClosedDuration,
  getWindowDuration,
} from './constants';
import { nextRandom } from './rng';
import {
  captureWindowSnapshot,
  createDefaultAchievements,
  createDefaultBots,
  createDefaultDecor,
  createDefaultDefenseFatigue,
  createDefaultInteriorDefenses,
  createDefaultMountains,
  createDefaultRockGrid,
  createDefaultStats,
  createDefaultSuperweapons,
  createDefaultWeather,
  emptyResources,
} from './state';
import type {
  DefenseFatigueKey,
  FloorId,
  GameState,
  InputState,
  MountainEventState,
  MountainId,
  ResourceKey,
  Resources,
  RockCell,
  RoomSlot,
  ShelterBot,
  ShelterMetrics,
  UndergroundFloorId,
  WeatherKind,
} from './types';

export function getRoomLevelMult(slot: Pick<RoomSlot, 'level'>): number {
  const lvl = Math.max(1, Math.min(3, slot.level ?? 1));
  return ROOM_LEVEL_MULTS[lvl] ?? 1.0;
}

export function getFloorDepthMult(floor: UndergroundFloorId): number {
  return floor === 'B6' || floor === 'B7' ? 1.25 : 1.0;
}

export function getActiveRockCols(state: GameState): number {
  const tier = Math.max(1, Math.min(MOUNTAIN_WIDTH_TIERS.maxTier, state.shelter.mountainWidthTier ?? 1));
  return MOUNTAIN_WIDTH_TIERS.cols[tier] ?? WORLD.ROCK_COLS;
}

export function getActiveUndergroundFloors(state: GameState): UndergroundFloorId[] {
  const floors: UndergroundFloorId[] = ['B1', 'B2', 'B3', 'B4', 'B5'];
  const dt = state.shelter.deepStrataTier ?? 0;
  if (dt >= 1) floors.push('B6');
  if (dt >= 2) floors.push('B7');
  return floors;
}

export interface MountainAggregateBonus {
  powerBonusW: number;
  botSpeedBonus: number;
  storageBonus: number;
  gateArmorBonus: number;
  dailyResources: Partial<Record<ResourceKey, number>>;
}

export function getMountainBonusState(state: GameState): MountainAggregateBonus {
  const dailyResources: Partial<Record<ResourceKey, number>> = {};
  let powerBonusW = 0;
  let botSpeedBonus = 0;
  let storageBonus = 0;
  let gateArmorBonus = 0;

  for (const m of state.shelter.mountains ?? []) {
    if (m.status !== 'connected') continue;
    const def = MOUNTAIN_RANGES[m.id];
    const tMult = TUNNEL_LEVEL_MULTS[Math.max(1, Math.min(3, m.tunnelLevel ?? 1))] ?? 1.0;
    const outpostMult = m.outpostBuilt ? 1.5 : 1.0;
    const mult = tMult * outpostMult;
    powerBonusW += def.powerBonusW * mult;
    botSpeedBonus += def.botSpeedBonus * mult;
    storageBonus += def.storageBonus * mult;
    gateArmorBonus += def.gateArmorBonus * (tMult >= 2 ? 1.35 : 1.0) * (m.outpostBuilt ? 1.25 : 1.0);
    for (const [k, v] of Object.entries(def.dailyResources) as [ResourceKey, number][]) {
      dailyResources[k] = (dailyResources[k] ?? 0) + (v ?? 0) * mult;
    }
  }

  return {
    powerBonusW,
    botSpeedBonus,
    storageBonus,
    gateArmorBonus: Math.min(0.45, gateArmorBonus),
    dailyResources,
  };
}

export function getSlotAreaMult(slot: Pick<RoomSlot, 'colSpan'>): number {
  const span = slot.colSpan ?? 2;
  if (span <= 1) return 0.85;
  if (span === 2) return 1.0;
  if (span === 3) return 1.2;
  return 1.4;
}

export function getSlotColRange(slot: Pick<RoomSlot, 'x' | 'colStart' | 'colSpan'>): {
  start: number;
  end: number;
} {
  const span = slot.colSpan ?? 2;
  const start =
    slot.colStart !== undefined
      ? slot.colStart
      : Math.max(0, Math.round((slot.x - (span * WORLD.ROCK_CELL_W) / 2) / WORLD.ROCK_CELL_W));
  return { start, end: start + span - 1 };
}

function canAffordCost(res: Resources, cost: Partial<Resources>): boolean {
  for (const [k, v] of Object.entries(cost) as [ResourceKey, number][]) {
    if (res[k] < (v ?? 0)) return false;
  }
  return true;
}

function spendResourceCost(res: Resources, cost: Partial<Resources>): void {
  for (const [k, v] of Object.entries(cost) as [ResourceKey, number][]) {
    res[k] -= v ?? 0;
  }
}

export function tryAutoBuildPlannedZones(
  state: GameState,
  floor?: UndergroundFloorId,
): number {
  const zones = state.shelter.plannedZones;
  if (!zones || zones.length === 0 || !state.shelter.rockGrid) return 0;

  let builtCount = 0;
  const remaining = [];
  for (const zone of zones) {
    if (floor && zone.floor !== floor) {
      remaining.push(zone);
      continue;
    }

    let allDug = true;
    for (let c = zone.colStart; c < zone.colStart + zone.colSpan; c++) {
      const cell = state.shelter.rockGrid.find((rc) => rc.floor === zone.floor && rc.col === c);
      if (!cell || cell.state !== 'dug') {
        allDug = false;
        break;
      }
    }
    if (!allDug) {
      remaining.push(zone);
      continue;
    }

    const zStart = zone.colStart;
    const zEnd = zone.colStart + zone.colSpan - 1;
    const hasOverlap = state.shelter.slots.some((s) => {
      if (s.floor !== zone.floor || !s.room) return false;
      const r = getSlotColRange(s);
      return !(zEnd < r.start || zStart > r.end);
    });
    if (hasOverlap) continue; // Discard obsolete plan overlapped by an already-built room

    const def = ROOMS[zone.room];
    if (!canAffordCost(state.resources, def.cost)) {
      remaining.push(zone);
      continue;
    }

    spendResourceCost(state.resources, def.cost);
    state.shelter.slots = state.shelter.slots.filter((s) => {
      if (s.floor !== zone.floor || s.room !== null) return true;
      const r = getSlotColRange(s);
      return zEnd < r.start || zStart > r.end;
    });
    state.shelter.slots.push({
      id: `${zone.floor}-z${zStart + 1}`,
      floor: zone.floor,
      x: (zStart + zone.colSpan / 2) * WORLD.ROCK_CELL_W,
      colStart: zStart,
      colSpan: zone.colSpan,
      room: zone.room,
      enabled: true,
      fatigue: 0,
    });
    state.shelter.unlockedFloors[zone.floor] = true;
    builtCount += 1;
    pushLog(
      state,
      'info',
      `🤖 模板自动施工完成：【${zone.floor}】${def.name} (${zone.colSpan * 80}㎡)`,
    );
  }
  state.shelter.plannedZones = remaining;
  if (builtCount > 0) computeShelterMetrics(state);
  return builtCount;
}

export interface DaylightInfo {
  daylight: number;
  label: '破晓' | '白昼' | '黄昏' | '黑夜';
  icon: string;
  sunProgress: number;
}

export function computeDaylightState(state: GameState): DaylightInfo {
  const dur = Math.max(1, state.phaseDuration || 1);
  const progress = Math.max(0, Math.min(1, 1 - state.phaseTimer / dur));

  if (state.phase === 'prep') {
    return {
      daylight: 0.55 + 0.25 * progress,
      label: '破晓',
      icon: '🌅',
      sunProgress: 0.08 + 0.12 * progress,
    };
  }
  if (state.phase === 'window') {
    if (progress < 0.72) {
      return {
        daylight: 0.96 - Math.abs(progress - 0.35) * 0.15,
        label: '白昼',
        icon: '☀',
        sunProgress: 0.2 + progress * 0.75,
      };
    }
    const duskT = (progress - 0.72) / 0.28;
    return {
      daylight: 0.88 - 0.62 * duskT,
      label: '黄昏',
      icon: '🌇',
      sunProgress: 0.74 + duskT * 0.24,
    };
  }
  return {
    daylight: 0.06,
    label: '黑夜',
    icon: '🌙',
    sunProgress: progress,
  };
}

export function rollWeatherForPhase(state: GameState): void {
  if (!state.weather) state.weather = createDefaultWeather('clear');
  const prev = state.weather.kind;
  let nextKind: WeatherKind = 'clear';
  if (!(state.day === 1 && state.phase === 'window')) {
    const r = nextRandom(state);
    nextKind = r < 0.38 ? 'clear' : r < 0.7 ? 'storm' : 'blizzard';
  }
  state.weather.kind = nextKind;
  if (nextKind !== prev) {
    if (nextKind === 'storm') {
      state.weather.lightningCooldown = Math.min(state.weather.lightningCooldown, 2.2);
      pushLog(state, 'warn', '⛈ 外界突降暴雨雷电！狂风闪电肆虐，好在防爆门内依然干燥温暖。');
    } else if (nextKind === 'blizzard') {
      pushLog(state, 'warn', '❄ 极寒暴雪袭来！积雪覆盖废墟且外出移速下降，恒温安全屋愈发温暖安稳。');
    } else {
      pushLog(state, 'info', '☀ 外围极端天气逐渐消散，天空转晴。');
    }
  }
}

function stepWeather(state: GameState, dt: number): void {
  if (!state.weather) state.weather = createDefaultWeather('clear');
  const w = state.weather;
  const targetIntensity = w.kind === 'clear' ? 0 : 1;
  if (w.intensity < targetIntensity) {
    w.intensity = Math.min(targetIntensity, w.intensity + 0.65 * dt);
  } else if (w.intensity > targetIntensity) {
    w.intensity = Math.max(targetIntensity, w.intensity - 0.65 * dt);
  }

  if (w.kind === 'blizzard') {
    w.snowAccum = Math.min(1, w.snowAccum + 0.08 * dt);
  } else if (w.kind === 'storm') {
    w.snowAccum = Math.max(0, w.snowAccum - 0.05 * dt);
  } else {
    w.snowAccum = Math.max(0, w.snowAccum - 0.025 * dt);
  }

  w.lightningFlash = Math.max(0, w.lightningFlash - dt * 2.2);

  if (w.thunderDelay > 0) {
    w.thunderDelay -= dt;
    if (w.thunderDelay <= 0) {
      w.thunderDelay = 0;
      state.audioQueue.push('thunder');
      state.cameraShake = Math.max(state.cameraShake ?? 0, state.player.x < 0 ? 3.8 : 1.5);
    }
  }

  if (w.kind === 'storm') {
    w.lightningCooldown -= dt;
    if (w.lightningCooldown <= 0) {
      applyLightningStrike(state, false);
    }
  }
}

export function applyLightningStrike(state: GameState, forceHitZombie = false): boolean {
  if (!state.weather) state.weather = createDefaultWeather('storm');
  const w = state.weather;
  w.lightningFlash = 1.0;
  w.thunderDelay = 0.22 + nextRandom(state) * 0.28;
  w.lightningCooldown = 5.0 + nextRandom(state) * 6.5;
  state.audioQueue.push('lightning_crack');

  const extZombies = state.zombies.filter((z) => z.hp > 0 && z.x < 0);
  if (
    extZombies.length > 0 &&
    (forceHitZombie || nextRandom(state) < LIGHTNING_ZOMBIE_STRIKE_CHANCE)
  ) {
    const idx = Math.floor(nextRandom(state) * extZombies.length);
    const victim = extZombies[Math.min(extZombies.length - 1, Math.max(0, idx))];
    w.lightningX = victim.x;

    victim.hp -= LIGHTNING_ZOMBIE_DMG;
    victim.hurtTimer = 0.45;
    victim.stunnedUntil = Math.max(victim.stunnedUntil, state.elapsedTime + 1.5);
    for (const z of extZombies) {
      if (z.id !== victim.id && Math.abs(z.x - victim.x) <= 65) {
        z.hp -= LIGHTNING_SPLASH_DMG;
        z.hurtTimer = 0.3;
        z.stunnedUntil = Math.max(z.stunnedUntil, state.elapsedTime + 0.7);
      }
    }

    state.audioQueue.push('shock_zap');
    if (state.sonicPulses) {
      state.sonicPulses.push({
        x: victim.x,
        y: -38,
        radius: 14,
        maxRadius: 96,
        ttl: 0.38,
      });
    }
    state.floatingTexts.push({
      x: victim.x,
      y: -96,
      text: `⚡ 天雷劈中! -${LIGHTNING_ZOMBIE_DMG}`,
      color: '#e0f2fe',
      ttl: 1.5,
    });
    pushLog(state, 'warn', `⚡ 轰隆！一道天雷精准劈中门外的【${ZOMBIE_TYPES[victim.tier].label}】！`);
    return true;
  }

  w.lightningX = -160 - nextRandom(state) * 1600;
  return false;
}

export function getFacilityEfficiency(fatigue: number): number {
  if (fatigue >= 100) return 0;
  if (fatigue >= 70) return 0.6;
  return 1.0;
}

const DEFENSE_LABEL_MAP: Record<DefenseFatigueKey, string> = {
  turret: '0F 自动炮塔',
  shock_grid: '门外高压电网',
  rooftop_laser: '房顶高能激光炮',
  drone: '侦察攻击无人机',
};

function getBuiltDefenseKeys(state: GameState): DefenseFatigueKey[] {
  const keys: DefenseFatigueKey[] = [];
  if (state.shelter.turretBuilt || (state.shelter.turretLevel ?? 0) > 0) keys.push('turret');
  if ((state.shelter.shockGridLevel ?? 0) > 0) keys.push('shock_grid');
  if ((state.shelter.rooftopLaserLevel ?? 0) > 0) keys.push('rooftop_laser');
  if ((state.shelter.droneLevel ?? 0) > 0) keys.push('drone');
  return keys;
}

export interface IntruderAlertState {
  level: 'none' | 'warn' | 'intruder';
  insideCount: number;
  gateOpen: boolean;
  wallStrobe: boolean;
  message: string;
}

export function computeIntruderAlert(state: GameState): IntruderAlertState {
  const insideZombies = state.zombies.filter((z) => z.hp > 0 && z.x >= 0).length;
  const insideRaiders = (state.raiders ?? []).filter((r) => r.hp > 0 && r.x >= 0).length;
  const insideCount = insideZombies + insideRaiders;
  const gateOpen = state.shelter.outerGateOpen || state.shelter.outerGateBreached;
  if (insideCount > 0) {
    return {
      level: 'intruder',
      insideCount,
      gateOpen,
      wallStrobe: true,
      message:
        insideRaiders > 0
          ? `🚨 警报！已有 ${insideCount} 名敌对目标侵入安全屋内，请立即清除！`
          : `🚨 警报！已有 ${insideCount} 只丧尸侵入安全屋内，请立即清除！`,
    };
  }
  if (gateOpen) {
    const nearDoor =
      state.zombies.some((z) => z.hp > 0 && z.x >= -220 && z.x < 0) ||
      (state.raiders ?? []).some((r) => r.hp > 0 && r.x >= -220 && r.x < 0);
    return {
      level: 'warn',
      insideCount: 0,
      gateOpen: true,
      wallStrobe: true,
      message: nearDoor
        ? '⚠ 警告：防爆外闸未关闭，门外丧尸正在逼近侵入！'
        : state.player.x >= 0
          ? '⚠ 提示：防爆外闸未关闭，请注意防御丧尸侵入！'
          : '',
    };
  }
  return {
    level: 'none',
    insideCount: 0,
    gateOpen: false,
    wallStrobe: false,
    message: '',
  };
}

export function pushLog(
  state: GameState,
  level: 'info' | 'warn' | 'alert',
  text: string,
): void {
  const sec = Math.max(0, Math.ceil(state.phaseTimer));
  state.logs.push({
    id: state.nextLogId++,
    time: `D${state.day} ${sec}s`,
    level,
    text,
  });
  if (state.logs.length > 60) {
    state.logs.splice(0, state.logs.length - 60);
  }
}

export function clampDt(rawDt: number): number {
  if (!Number.isFinite(rawDt) || rawDt <= 0) return 0;
  return Math.min(TIMING.MAX_DT, rawDt);
}

export function computeShelterMetrics(state: GameState): ShelterMetrics {
  let powerCapacity = BASE_SHELTER_POWER_W;
  const turretLvl = Math.max(state.shelter.turretLevel ?? 0, state.shelter.turretBuilt ? 1 : 0);
  const turretDraw =
    turretLvl > 0
      ? DEFENSE_TIERS.turret.powerW[turretLvl] ?? TURRET_POWER_W
      : 0;
  const shockDraw = DEFENSE_TIERS.shock_grid.powerW[state.shelter.shockGridLevel ?? 0] ?? 0;
  const laserDraw = DEFENSE_TIERS.rooftop_laser.powerW[state.shelter.rooftopLaserLevel ?? 0] ?? 0;
  const droneDraw = DEFENSE_TIERS.drone.powerW[state.shelter.droneLevel ?? 0] ?? 0;
  let powerLoad = turretDraw + shockDraw + laserDraw + droneDraw;
  let ventCapacity = BASE_SHELTER_VENT;
  let ventLoad = 0;
  let batteryMaxWh = 0;
  let roomWater = 0;
  let roomFood = 0;
  let warehouseCount = 0;
  let armoryVaultCount = 0;
  let livingPodCount = 0;
  let scrapSorterCount = 0;
  let hasWorkshop = false;

  const rescuedSurvivors = (state.survivors ?? []).filter((s) => s.rescued);
  const farmingCount = rescuedSurvivors.filter((s) => s.role === 'farming').length;
  const powerCount = rescuedSurvivors.filter((s) => s.role === 'power').length;
  const mtBonus = getMountainBonusState(state);
  powerCapacity += mtBonus.powerBonusW;
  roomWater += mtBonus.dailyResources.water ?? 0;
  roomFood += mtBonus.dailyResources.food ?? 0;

  for (const slot of state.shelter.slots) {
    if (!slot.room || !slot.enabled) continue;
    const eff = getFacilityEfficiency(slot.fatigue ?? 0);
    if (eff <= 0) continue;

    const def = ROOMS[slot.room];
    const areaMult = getSlotAreaMult(slot);
    const lvlMult = getRoomLevelMult(slot);
    const deepMult = getFloorDepthMult(slot.floor);
    const roomScale = areaMult * lvlMult * deepMult;
    const farmMult = ROOM_DOMAIN[slot.room] === 'farming' ? 1 + farmingCount * 0.25 : 1;
    const powMult = def.powerW < 0 ? 1 + powerCount * 0.15 : 1;
    if (def.powerW < 0) powerCapacity += (-def.powerW) * eff * powMult * roomScale;
    else powerLoad += def.powerW * eff;

    if (def.vent < 0) ventCapacity += (-def.vent) * eff * roomScale;
    else ventLoad += def.vent * eff;

    batteryMaxWh += def.batteryWh * eff * roomScale;
    roomWater += (def.waterPerDay > 0 ? def.waterPerDay * farmMult * roomScale : def.waterPerDay) * eff;
    roomFood += (def.foodPerDay > 0 ? def.foodPerDay * farmMult * roomScale : def.foodPerDay) * eff;

    if (slot.room === 'warehouse') warehouseCount += roomScale;
    if (slot.room === 'armory_vault') armoryVaultCount += roomScale;
    if (slot.room === 'living_pod') livingPodCount += roomScale;
    if (slot.room === 'scrap_sorter') scrapSorterCount += 1;
    if (slot.room === 'workshop') hasWorkshop = true;
  }

  for (const idef of state.shelter.interiorDefenses ?? []) {
    if (!idef.kind || idef.hp <= 0) continue;
    if (getFacilityEfficiency(idef.fatigue ?? 0) <= 0) continue;
    powerLoad += INTERIOR_DEFENSES[idef.kind].powerW;
  }

  state.player.maxHp = 100 + Math.round(livingPodCount * 15);
  state.player.hp = Math.min(state.player.hp, state.player.maxHp);

  state.shelter.powerCapacity = powerCapacity;
  state.shelter.powerLoad = powerLoad;
  state.shelter.ventCapacity = ventCapacity;
  state.shelter.ventLoad = ventLoad;
  state.shelter.batteryMaxWh = batteryMaxWh;
  if (state.shelter.batteryWh > batteryMaxWh) {
    state.shelter.batteryWh = batteryMaxWh;
  }

  const poweredWater = state.shelter.blackout ? 0 : roomWater + farmingCount * 1.5;
  const poweredFood = state.shelter.blackout ? 0 : roomFood + farmingCount * 2.5;
  const dailyWater = SURVIVOR_DAILY_WATER + rescuedSurvivors.length * SURVIVOR_EXTRA_WATER;
  const dailyFood = SURVIVOR_DAILY_FOOD + rescuedSurvivors.length * SURVIVOR_EXTRA_FOOD;
  const waterNetPerDay = poweredWater - dailyWater;
  const foodNetPerDay = poweredFood - dailyFood;

  const netDaysWater =
    waterNetPerDay >= 0 ? Infinity : state.resources.water / Math.abs(waterNetPerDay);
  const netDaysFood =
    foodNetPerDay >= 0 ? Infinity : state.resources.food / Math.abs(foodNetPerDay);

  const airQualityTarget =
    ventCapacity >= ventLoad
      ? Math.min(100, 88 + (ventCapacity - ventLoad) * 0.25)
      : Math.max(20, 88 - (ventLoad - ventCapacity) * 1.6);

  return {
    powerCapacity,
    powerLoad,
    ventCapacity,
    ventLoad,
    waterNetPerDay,
    foodNetPerDay,
    storageCapMultiplier: 1 + warehouseCount * 0.6 + armoryVaultCount * 0.8 + mtBonus.storageBonus,
    scrapBonus: 1 + scrapSorterCount * 0.25,
    repairDiscount: hasWorkshop ? 0.3 : 0,
    netDaysWater,
    netDaysFood,
    airQualityTarget,
  };
}

export function bankBagLoot(state: GameState): boolean {
  if (state.player.x <= 0) return false;
  const metrics = computeShelterMetrics(state);
  const keys = Object.keys(state.bag) as ResourceKey[];
  const gained: string[] = [];

  for (const key of keys) {
    const amount = state.bag[key];
    if (amount > 0) {
      const cap = Math.round(BASE_STORAGE_CAPS[key] * metrics.storageCapMultiplier);
      state.resources[key] = Math.min(cap, state.resources[key] + amount);
      state.bag[key] = 0;
      gained.push(`${key}+${amount}`);
    }
  }

  if (gained.length > 0) {
    pushLog(state, 'info', `战利品已安全入库：${gained.join('、')}`);
    return true;
  }
  return false;
}

export function startWindowPhase(state: GameState): void {
  if (state.phase === 'closed') {
    state.day += 1;
    state.player.neuralShockDays = Math.max(0, state.player.neuralShockDays - 1);
  }
  state.phase = 'window';
  state.phaseDuration = getWindowDuration(state.day);
  state.phaseTimer = state.phaseDuration;
  state.fastForward = false;
  state.shelter.outerGateOpen = true;
  state.hordeWarning = state.day === 3 || state.day === 5 || (state.day > 5 && state.day % 2 === 1);
  state.smokeClouds = [];
  state.projectiles = [];
  state.zombies = state.zombies.slice(0, 3);
  state.raiders = (state.raiders ?? []).filter((r) => r.x >= 0).slice(0, 2);
  state.player.lastAirlockWindow = 0;
  rollWeatherForPhase(state);

  for (const node of state.lootNodes) {
    node.lootedThisWindow = false;
    node.progress = 0;
  }

  state.windowStartSnapshot = captureWindowSnapshot(state);
  state.audioQueue.push('window_open');
  pushLog(
    state,
    state.hordeWarning ? 'warn' : 'info',
    state.hordeWarning
      ? `第 ${state.day} 天探索窗口开启（${state.phaseDuration}s）！智脑预警：今晚将迎来高强度大尸潮，请抓紧搜集防御材料。`
      : `第 ${state.day} 天探索窗口开启（${state.phaseDuration}s），防爆外闸已解锁。`,
  );
}

export function ejectInteriorZombiesOnGateClose(state: GameState): void {
  if (state.shelter.outerGateBreached) return;
  // Never erase or expel zombies already inside 0F; only separate zombies literally overlapping the door slab.
  for (const z of state.zombies) {
    if (Math.abs(z.x) < 18) {
      z.x = z.x < 0 ? -22 : 22;
      z.vx = 0;
    }
  }
}

export function enterClosedPhase(state: GameState): void {
  const wasOpen = state.shelter.outerGateOpen;
  state.phase = 'closed';
  state.phaseDuration = getClosedDuration(state.day);
  state.phaseTimer = state.phaseDuration;
  state.fastForward = false;
  state.hordeWarning = state.day === 3 || state.day === 5 || (state.day > 5 && state.day % 2 === 1);
  rollWeatherForPhase(state);

  const insideCount = state.zombies.filter((z) => z.hp > 0 && z.x >= 0).length;
  if (!state.shelter.outerGateBreached) {
    state.shelter.outerGateOpen = false;
    ejectInteriorZombiesOnGateClose(state);
    if (insideCount === 0) {
      state.safeBannerTimer = 3.2;
      state.safeBannerText = '🛡 安全域已锁闭 · 外界威胁已隔绝（恒温供氧与防线在线）';
    } else {
      state.safeBannerTimer = 0;
    }
    state.cameraShake = Math.max(state.cameraShake ?? 0, 5.0);
    if (wasOpen) {
      state.audioQueue.push('gate_slam');
      if (insideCount === 0) state.audioQueue.push('gate_lock_safe');
    }
  }
  bankBagLoot(state);
  if (!state.shelter.mountainEvent) {
    const connectedRemote = (state.shelter.mountains ?? []).filter(
      (m) => m.id !== 'mt_main' && m.status === 'connected',
    );
    if (connectedRemote.length > 0 && nextRandom(state) < 0.45) {
      const pick = connectedRemote[Math.floor(nextRandom(state) * connectedRemote.length)];
      spawnCrossMountainEvent(state, pick.id);
    }
  }
  pushLog(
    state,
    insideCount > 0 || state.hordeWarning ? 'alert' : 'info',
    state.shelter.outerGateBreached
      ? `第 ${state.day} 夜降临！外闸已破损，请依靠隔离闸与火力守住安全区！`
      : insideCount > 0
        ? `防爆闸门已锁闭，但仍有 ${insideCount} 只丧尸被关在安全屋内！请立即清除！`
        : state.hordeWarning
          ? `防爆闸门已锁闭，第 ${state.day} 夜大尸潮正在逼近！`
          : `防爆闸门已锁闭，进入第 ${state.day} 夜安全封闭期。`,
  );
}

export function spawnCrossMountainEvent(
  state: GameState,
  preferredId?: MountainId,
): MountainEventState {
  const mtId: MountainId =
    preferredId ??
    (state.shelter.mountains ?? []).find((m) => m.id !== 'mt_main' && m.status === 'connected')?.id ??
    'mt_main';
  const mtName = MOUNTAIN_RANGES[mtId].name;
  const r = nextRandom(state);
  const kind: MountainEventState['kind'] =
    r < 0.36 ? 'rich_vein' : r < 0.72 ? 'thermal_surge' : 'tunnel_breach';
  const meta: Record<MountainEventState['kind'], { title: string; desc: string }> = {
    rich_vein: {
      title: `💎【${mtName}】发现富集晶核矿脉`,
      desc: '深处钻机探测到高纯度高阶残骸与晶核带，可选择常规机器人采集或加压爆破开采。',
    },
    thermal_surge: {
      title: `🔥【${mtName}】地脉热能涌动异常`,
      desc: '岩浆热能管道压差飙升，可安全泄压回收废料，或消耗部件导入超容电池组充能。',
    },
    tunnel_breach: {
      title: `🚨【${mtName}】地下支洞变异震颤`,
      desc: '盲区岩壁渗出残余晶核波动，可派工程机器人抢险加固并收缴物资，或强行爆破清空。',
    },
  };
  const ev: MountainEventState = {
    id: state.nextEntityId++,
    mountainId: mtId,
    kind,
    title: meta[kind].title,
    desc: meta[kind].desc,
    expiresIn: 90,
  };
  state.shelter.mountainEvent = ev;
  pushLog(state, kind === 'tunnel_breach' ? 'warn' : 'info', `🗺 跨山奇遇事件触发：${ev.title}（按 [M] 打开山脉网络处置）`);
  return ev;
}

export function toggleFastForward(state: GameState, active?: boolean): boolean {
  if (state.phase !== 'prep' && state.phase !== 'closed') {
    state.fastForward = false;
    return false;
  }
  state.fastForward = active ?? !state.fastForward;
  return state.fastForward;
}

export function triggerDeathRewind(state: GameState, reason: string): void {
  const preservedTech = JSON.parse(JSON.stringify(state.tech));
  const preservedResources = JSON.parse(JSON.stringify(state.resources));
  const preservedSlots = JSON.parse(JSON.stringify(state.shelter.slots));
  const preservedFloors = JSON.parse(JSON.stringify(state.shelter.unlockedFloors));
  const preservedMigrated = Boolean(state.shelter.mountainFortressMigrated);
  const preservedIntel = JSON.parse(JSON.stringify(state.intel));
  const preservedSurvivors = JSON.parse(JSON.stringify(state.survivors));
  const preservedBossDay = state.bossSpawnedDay;
  const preservedTurret = state.shelter.turretBuilt;
  const preservedOuterGateLvl = state.shelter.outerGateLevel;
  const preservedOuterGateMaxHp = state.shelter.outerGateMaxHp;
  const preservedIsoGateLvl = state.shelter.isolationGateLevel;
  const preservedIsoGateMaxHp = state.shelter.isolationGateMaxHp;
  const preservedTurretLvl = state.shelter.turretLevel;
  const preservedShockLvl = state.shelter.shockGridLevel;
  const preservedLaserLvl = state.shelter.rooftopLaserLevel;
  const preservedDroneLvl = state.shelter.droneLevel;
  const preservedDefFatigue = JSON.parse(
    JSON.stringify(state.shelter.defenseFatigue ?? createDefaultDefenseFatigue()),
  );
  const preservedIntDef = JSON.parse(
    JSON.stringify(state.shelter.interiorDefenses ?? createDefaultInteriorDefenses()),
  );
  const preservedDecor = JSON.parse(
    JSON.stringify(state.shelter.decor ?? createDefaultDecor()),
  );
  const preservedWeather = JSON.parse(
    JSON.stringify(state.weather ?? createDefaultWeather('clear')),
  );
  const preservedRockGrid = JSON.parse(
    JSON.stringify(state.shelter.rockGrid ?? createDefaultRockGrid()),
  );
  const preservedBots = JSON.parse(
    JSON.stringify(state.shelter.bots ?? createDefaultBots()),
  );
  const preservedBotHubLevel = state.shelter.botHubLevel ?? 1;
  const preservedPlannedZones = JSON.parse(
    JSON.stringify(state.shelter.plannedZones ?? []),
  );
  const preservedWidthTier = state.shelter.mountainWidthTier ?? 1;
  const preservedDeepTier = state.shelter.deepStrataTier ?? 0;
  const preservedMountains = JSON.parse(
    JSON.stringify(state.shelter.mountains ?? createDefaultMountains()),
  );
  const preservedSuperweapons = JSON.parse(
    JSON.stringify(state.shelter.superweapons ?? createDefaultSuperweapons()),
  );
  const preservedMtEvent = state.shelter.mountainEvent
    ? JSON.parse(JSON.stringify(state.shelter.mountainEvent))
    : null;
  const preservedStats = JSON.parse(JSON.stringify(state.stats ?? createDefaultStats()));
  const preservedAchievements = JSON.parse(
    JSON.stringify(state.achievements ?? createDefaultAchievements()),
  );
  const preservedRaidDay = state.raiderRaidDay ?? 0;
  const preservedVictory = JSON.parse(JSON.stringify(state.victory));
  const preservedSmoke = state.player.smokeCount;
  const preservedLogs = state.logs.slice(-20);
  const currentDay = state.day;

  if (state.windowStartSnapshot) {
    try {
      const snap = JSON.parse(state.windowStartSnapshot) as GameState;
      Object.assign(state, snap);
    } catch {
      // fallback to keeping current baseline
    }
  }

  state.tech = preservedTech;
  state.resources = preservedResources;
  state.shelter.slots = preservedSlots;
  state.shelter.unlockedFloors = preservedFloors;
  state.shelter.mountainFortressMigrated = preservedMigrated;
  state.intel = preservedIntel;
  state.survivors = preservedSurvivors;
  state.bossSpawnedDay = preservedBossDay;
  state.shelter.turretBuilt = preservedTurret;
  state.shelter.outerGateLevel = preservedOuterGateLvl;
  state.shelter.outerGateMaxHp = preservedOuterGateMaxHp;
  state.shelter.isolationGateLevel = preservedIsoGateLvl;
  state.shelter.isolationGateMaxHp = preservedIsoGateMaxHp;
  state.shelter.turretLevel = preservedTurretLvl;
  state.shelter.shockGridLevel = preservedShockLvl;
  state.shelter.rooftopLaserLevel = preservedLaserLvl;
  state.shelter.droneLevel = preservedDroneLvl;
  state.shelter.defenseFatigue = preservedDefFatigue;
  state.shelter.interiorDefenses = preservedIntDef;
  state.shelter.decor = preservedDecor;
  state.weather = preservedWeather;
  state.shelter.rockGrid = preservedRockGrid;
  state.shelter.bots = preservedBots;
  state.shelter.botHubLevel = preservedBotHubLevel;
  state.shelter.plannedZones = preservedPlannedZones;
  state.shelter.mountainWidthTier = preservedWidthTier;
  state.shelter.deepStrataTier = preservedDeepTier;
  state.shelter.mountains = preservedMountains;
  state.shelter.superweapons = preservedSuperweapons;
  state.shelter.mountainEvent = preservedMtEvent;
  state.stats = preservedStats;
  state.achievements = preservedAchievements;
  state.achievementToast = null;
  state.raiderRaidDay = preservedRaidDay;
  state.victory = preservedVictory;
  state.day = currentDay;
  state.phase = 'window';
  state.phaseDuration = getWindowDuration(state.day);
  state.phaseTimer = state.phaseDuration;
  state.fastForward = false;
  state.activeModal = null;
  state.gameOverReason = '';
  state.activeBuildSlotId = null;
  state.shelter.outerGateOpen = true;
  state.shelter.outerGateBreached = false;
  state.shelter.outerGateHp = Math.max(state.shelter.outerGateHp, Math.round(state.shelter.outerGateMaxHp * 0.6));
  state.bag = emptyResources();
  state.zombies = [];
  state.raiders = [];
  state.projectiles = [];
  state.smokeClouds = [];
  state.tracers = [];
  state.laserBeams = [];
  state.sonicPulses = [];
  state.floatingTexts = [];
  state.resources.water = Math.max(2, state.resources.water);
  state.resources.food = Math.max(2, state.resources.food);

  state.player.x = WORLD.MONITOR_X;
  state.player.y = WORLD.FLOOR_Y['0F'];
  state.player.floor = '0F';
  state.player.maxStamina = state.tech.skills.stamina ? 140 : 100;
  state.player.hp = state.player.maxHp;
  state.player.stamina = state.player.maxStamina;
  state.player.stress = 48;
  state.player.smokeCount = preservedSmoke;
  state.player.reloadTimer = 0;
  state.player.fireCd = 0;
  state.player.shoveCd = 0;
  state.player.recoilTimer = 0;
  state.player.shoveAnimTimer = 0;
  state.player.hurtTimer = 0;
  state.player.airlockTimer = 0;
  state.safeBannerTimer = 0;
  state.gateImpactTimer = 0;
  state.cameraShake = 0;
  state.player.elevatorTarget = null;
  state.player.elevatorProgress = 0;
  state.player.neuralShockDays = 1;

  state.logs = preservedLogs;
  state.nextLogId = (preservedLogs[preservedLogs.length - 1]?.id ?? 0) + 1;
  state.windowStartSnapshot = captureWindowSnapshot(state);
  computeShelterMetrics(state);
  pushLog(
    state,
    'alert',
    `重生时间回溯（${reason}）：未入库背包物资已清空，智脑科技与基建已保留，当前附带 1 天神经震荡状态。`,
  );
}

export function evaluateAchievements(state: GameState, metrics?: ShelterMetrics): void {
  if (!state.achievements) state.achievements = createDefaultAchievements();
  const m = metrics ?? computeShelterMetrics(state);
  const checks: Record<keyof typeof ACHIEVEMENTS, boolean> = {
    first_seal:
      state.phase === 'closed' &&
      state.player.x >= 0 &&
      !state.shelter.outerGateOpen &&
      !state.shelter.outerGateBreached,
    self_sufficient:
      m.waterNetPerDay >= 0 &&
      m.foodNetPerDay >= 0 &&
      !state.shelter.blackout &&
      m.powerCapacity >= m.powerLoad &&
      m.powerLoad > 0,
    boss_slayer: (state.intel?.boss?.kills ?? 0) >= 1,
    raider_bane: (state.stats?.totalRaidersKilled ?? 0) >= 1,
    full_rescue:
      (state.survivors?.length ?? 0) > 0 && state.survivors.every((s) => s.rescued),
    deep_strata: (state.shelter.deepStrataTier ?? 0) >= 2,
    full_mountain: (state.shelter.mountainWidthTier ?? 1) >= 4,
    mountain_federation:
      (state.shelter.mountains?.length ?? 0) >= 4 &&
      state.shelter.mountains!.every((mt) => mt.status === 'connected'),
    apex_arsenal: Boolean(state.tech.craftedWeapons.railgun),
    superweapon_cmd: (state.stats?.superweaponsFired ?? 0) >= 1,
  };

  for (const id of ACHIEVEMENT_IDS) {
    if (!state.achievements[id] && checks[id]) {
      state.achievements[id] = true;
      const def = ACHIEVEMENTS[id];
      state.achievementToast = {
        title: `${def.icon} 成就解锁：${def.name}`,
        desc: def.desc,
        ttl: 4.5,
      };
      state.audioQueue.push('achievement_unlock');
      pushLog(state, 'info', `🏆 达成战略成就【${def.name}】— ${def.desc}`);
    }
  }
}

function checkVictoryConditions(state: GameState, metrics: ShelterMetrics): boolean {
  return (
    state.day >= 5 &&
    state.tech.modules.mountain_vein &&
    metrics.waterNetPerDay >= 0 &&
    metrics.foodNetPerDay >= 0 &&
    !state.shelter.blackout &&
    metrics.powerCapacity >= metrics.powerLoad
  );
}

export function stepSimulation(
  state: GameState,
  rawDt: number,
  input: InputState,
  applyFastForward = true,
): void {
  void input;
  const realDt = clampDt(rawDt);
  if (realDt <= 0) return;

  if (state.activeModal !== null) return;
  if (state.victory.achieved && !state.victory.continuingEndless) return;

  const scale =
    applyFastForward && state.fastForward && (state.phase === 'prep' || state.phase === 'closed')
      ? TIMING.FAST_FORWARD_SCALE
      : 1;
  const simDt = realDt * scale;
  state.elapsedTime += simDt;
  stepWeather(state, Math.min(0.15, simDt));
  state.safeBannerTimer = Math.max(0, (state.safeBannerTimer ?? 0) - realDt);
  state.gateImpactTimer = Math.max(0, (state.gateImpactTimer ?? 0) - realDt);
  state.cameraShake = Math.max(0, (state.cameraShake ?? 0) - realDt * 18);

  if (state.achievementToast) {
    state.achievementToast.ttl -= realDt;
    if (state.achievementToast.ttl <= 0) state.achievementToast = null;
  }
  if (!state.shelter.superweapons) state.shelter.superweapons = createDefaultSuperweapons();
  state.shelter.superweapons.orbitalCd = Math.max(0, state.shelter.superweapons.orbitalCd - simDt);
  state.shelter.superweapons.empCd = Math.max(0, state.shelter.superweapons.empCd - simDt);
  state.shelter.superweapons.orbitalFlashTimer = Math.max(
    0,
    state.shelter.superweapons.orbitalFlashTimer - realDt,
  );
  for (const m of state.shelter.mountains ?? []) {
    if ((m.dispatchCd ?? 0) > 0) m.dispatchCd = Math.max(0, (m.dispatchCd ?? 0) - simDt);
  }
  if (state.shelter.mountainEvent) {
    state.shelter.mountainEvent.expiresIn -= simDt;
    if (state.shelter.mountainEvent.expiresIn <= 0) state.shelter.mountainEvent = null;
  }

  const metrics = computeShelterMetrics(state);

  // Power overload -> battery buffer -> blackout
  if (metrics.powerLoad > metrics.powerCapacity) {
    const overload = metrics.powerLoad - metrics.powerCapacity;
    const drain = (overload / 60) * simDt * 12;
    state.shelter.batteryWh = Math.max(0, state.shelter.batteryWh - drain);
    if (state.shelter.batteryWh <= 0 && !state.shelter.blackout) {
      state.shelter.blackout = true;
      state.fastForward = false;
      state.audioQueue.push('blackout');
      pushLog(state, 'alert', '电力过载且电池耗尽！避难所陷入停电，炮塔与生产舱停止运转！');
    }
  } else {
    state.shelter.blackout = false;
    const spare = metrics.powerCapacity - metrics.powerLoad;
    state.shelter.batteryWh = Math.min(
      state.shelter.batteryMaxWh,
      state.shelter.batteryWh + spare * 0.25 * simDt,
    );
  }

  // Air quality drifts toward ventilation target
  state.shelter.airQuality += (metrics.airQualityTarget - state.shelter.airQuality) * Math.min(1, simDt * 0.6);

  // Facility fatigue accumulation & survivor automatic management/maintenance
  if (!state.shelter.defenseFatigue) {
    state.shelter.defenseFatigue = createDefaultDefenseFatigue();
  }
  if (state.phase === 'closed' || state.phase === 'window') {
    const roomRate = state.phase === 'closed' ? ROOM_FATIGUE_CLOSED_PER_SEC : ROOM_FATIGUE_WINDOW_PER_SEC;
    for (const slot of state.shelter.slots) {
      if (!slot.room || !slot.enabled) continue;
      if (state.shelter.blackout && ROOM_DOMAIN[slot.room] !== 'power') continue;
      const prev = slot.fatigue ?? 0;
      if (prev < 100) {
        const next = Math.min(100, prev + roomRate * simDt);
        slot.fatigue = next;
        if (prev < 100 && next >= 100) {
          pushLog(state, 'alert', `⚠ 设备过载：【${slot.id} ${ROOMS[slot.room].name}】疲劳度达 100% 停机，请亲自或指派遇难者维护！`);
        }
      }
    }
    if (!state.shelter.blackout) {
      for (const dk of getBuiltDefenseKeys(state)) {
        const prev = state.shelter.defenseFatigue[dk] ?? 0;
        if (prev < 100) {
          state.shelter.defenseFatigue[dk] = Math.min(100, prev + DEFENSE_FATIGUE_PASSIVE_PER_SEC * simDt);
        }
      }
      for (const idef of state.shelter.interiorDefenses ?? []) {
        if (!idef.kind || idef.kind === 'steel_barricade' || idef.hp <= 0) continue;
        if (idef.fatigue < 100) {
          idef.fatigue = Math.min(100, idef.fatigue + DEFENSE_FATIGUE_PASSIVE_PER_SEC * simDt);
        }
      }
    }
  }

  const decorMaintMult = state.shelter.decor?.unlocked?.bookshelf_lounge ? 1.15 : 1.0;

  for (const surv of state.survivors ?? []) {
    if (!surv.rescued) continue;
    if (surv.role === 'idle') {
      surv.taskText = '休整待命';
      continue;
    }
    if (surv.role === 'security') {
      surv.floor = '0F';
      surv.x = 140;
      const builtDefs = getBuiltDefenseKeys(state).sort(
        (a, b) => (state.shelter.defenseFatigue![b] ?? 0) - (state.shelter.defenseFatigue![a] ?? 0),
      );
      const targetKey = builtDefs[0];
      if (targetKey && (state.shelter.defenseFatigue[targetKey] ?? 0) > 0) {
        state.shelter.defenseFatigue[targetKey] = Math.max(
          0,
          state.shelter.defenseFatigue[targetKey] - 7.0 * decorMaintMult * simDt,
        );
        surv.taskText = `维护 ${DEFENSE_LABEL_MAP[targetKey]} (${Math.round(state.shelter.defenseFatigue[targetKey])}%)`;
      } else {
        const dirtyInt = (state.shelter.interiorDefenses ?? [])
          .filter((d) => d.kind && d.fatigue > 0)
          .sort((a, b) => b.fatigue - a.fatigue)[0];
        if (dirtyInt && dirtyInt.kind) {
          dirtyInt.fatigue = Math.max(0, dirtyInt.fatigue - 6.5 * decorMaintMult * simDt);
          surv.x = dirtyInt.x;
          surv.taskText = `维护 ${INTERIOR_DEFENSES[dirtyInt.kind].name} (${Math.round(dirtyInt.fatigue)}%)`;
        } else {
          surv.taskText = targetKey ? '防线值守协同 (全绿)' : '0F 警戒巡逻';
        }
      }
      continue;
    }

    const domainSlots = state.shelter.slots
      .filter((s): s is RoomSlot & { room: NonNullable<RoomSlot['room']> } =>
        Boolean(s.room && ROOM_DOMAIN[s.room] === surv.role),
      )
      .sort((a, b) => (b.fatigue ?? 0) - (a.fatigue ?? 0));

    const fallbackSlots =
      surv.role === 'engineering' && domainSlots.length === 0
        ? state.shelter.slots
            .filter((s): s is RoomSlot & { room: NonNullable<RoomSlot['room']> } => Boolean(s.room))
            .sort((a, b) => (b.fatigue ?? 0) - (a.fatigue ?? 0))
        : domainSlots;

    const target = fallbackSlots[0];
    if (target) {
      surv.floor = target.floor;
      surv.x = target.x;
      const healRate = (surv.role === 'engineering' ? 5.5 : 6.5) * decorMaintMult;
      if ((target.fatigue ?? 0) > 0) {
        target.fatigue = Math.max(0, (target.fatigue ?? 0) - healRate * simDt);
        surv.taskText = `维护 ${ROOMS[target.room].name} (${Math.round(target.fatigue)}%)`;
      } else {
        const verb = surv.role === 'farming' ? '托管' : surv.role === 'power' ? '值守' : '巡检';
        surv.taskText = `${verb} ${ROOMS[target.room].name}`;
      }
    } else {
      surv.taskText =
        surv.role === 'farming'
          ? '待命（无种植净水设施）'
          : surv.role === 'power'
            ? '待命（无能源通风设施）'
            : '巡检结构通道';
    }
  }

  stepShelterBots(state, simDt);

  // Continuous nightly economy during Closed Phase
  if (state.phase === 'closed') {
    const dayFrac = simDt / state.phaseDuration;
    const rescuedSurvivors = (state.survivors ?? []).filter((s) => s.rescued);
    const farmingCount = rescuedSurvivors.filter((s) => s.role === 'farming').length;
    const engCount = rescuedSurvivors.filter((s) => s.role === 'engineering').length;

    state.resources.food = Math.max(
      0,
      state.resources.food - (SURVIVOR_DAILY_FOOD + rescuedSurvivors.length * SURVIVOR_EXTRA_FOOD) * dayFrac,
    );
    state.resources.water = Math.max(
      0,
      state.resources.water - (SURVIVOR_DAILY_WATER + rescuedSurvivors.length * SURVIVOR_EXTRA_WATER) * dayFrac,
    );

    if (engCount > 0) {
      if (!state.shelter.outerGateBreached && state.shelter.outerGateHp < state.shelter.outerGateMaxHp) {
        state.shelter.outerGateHp = Math.min(
          state.shelter.outerGateMaxHp,
          state.shelter.outerGateHp + 6 * engCount * simDt,
        );
      }
      if (state.shelter.isolationGateHp < state.shelter.isolationGateMaxHp) {
        state.shelter.isolationGateHp = Math.min(
          state.shelter.isolationGateMaxHp,
          state.shelter.isolationGateHp + 5 * engCount * simDt,
        );
      }
      for (const trap of state.shelter.traps) {
        if (trap.kind && trap.hp > 0 && trap.hp < trap.maxHp) {
          trap.hp = Math.min(trap.maxHp, trap.hp + 3 * engCount * simDt);
        }
      }
      for (const idef of state.shelter.interiorDefenses ?? []) {
        if (idef.kind && idef.hp > 0 && idef.hp < idef.maxHp) {
          idef.hp = Math.min(idef.maxHp, idef.hp + 4 * engCount * simDt);
        }
      }
    }

    if (!state.shelter.blackout && state.tech.modules.quantum_shield) {
      if (!state.shelter.outerGateBreached && state.shelter.outerGateHp < state.shelter.outerGateMaxHp) {
        state.shelter.outerGateHp = Math.min(
          state.shelter.outerGateMaxHp,
          state.shelter.outerGateHp + 4 * simDt,
        );
      }
      if (state.shelter.isolationGateHp < state.shelter.isolationGateMaxHp) {
        state.shelter.isolationGateHp = Math.min(
          state.shelter.isolationGateMaxHp,
          state.shelter.isolationGateHp + 4 * simDt,
        );
      }
    }

    if (!state.shelter.blackout) {
      if (farmingCount > 0) {
        state.resources.food += farmingCount * 2.5 * dayFrac;
        state.resources.water += farmingCount * 1.5 * dayFrac;
      }
      for (const slot of state.shelter.slots) {
        if (!slot.room || !slot.enabled) continue;
        const eff = getFacilityEfficiency(slot.fatigue ?? 0);
        if (eff <= 0) continue;
        const def = ROOMS[slot.room];
        const roomScale =
          getSlotAreaMult(slot) * getRoomLevelMult(slot) * getFloorDepthMult(slot.floor);
        const farmMult = ROOM_DOMAIN[slot.room] === 'farming' ? 1 + farmingCount * 0.25 : 1;
        if (def.waterPerDay > 0) {
          state.resources.water += def.waterPerDay * farmMult * roomScale * eff * dayFrac;
        } else if (def.waterPerDay < 0) {
          const needed = Math.abs(def.waterPerDay) * eff * dayFrac;
          if (state.resources.water >= needed * 0.1) {
            state.resources.water = Math.max(0, state.resources.water - needed);
            state.resources.food += def.foodPerDay * farmMult * roomScale * eff * dayFrac;
          }
          continue;
        }
        if (def.foodPerDay > 0) {
          state.resources.food += def.foodPerDay * farmMult * roomScale * eff * dayFrac;
        }
        if (slot.room === 'brain_cluster') {
          state.resources.scrap = Math.min(
            Math.round(BASE_STORAGE_CAPS.scrap * metrics.storageCapMultiplier),
            state.resources.scrap + 12 * roomScale * eff * dayFrac,
          );
          state.resources.electronics = Math.min(
            Math.round(BASE_STORAGE_CAPS.electronics * metrics.storageCapMultiplier),
            state.resources.electronics + 3 * roomScale * eff * dayFrac,
          );
          state.resources.core = Math.min(
            Math.round(BASE_STORAGE_CAPS.core * metrics.storageCapMultiplier),
            state.resources.core + 1 * roomScale * eff * dayFrac,
          );
        } else if (slot.room === 'armory_vault') {
          state.resources.ammo = Math.min(
            Math.round(BASE_STORAGE_CAPS.ammo * metrics.storageCapMultiplier),
            state.resources.ammo + 18 * roomScale * eff * dayFrac,
          );
        }
      }

      const mtDaily = getMountainBonusState(state).dailyResources;
      for (const [k, v] of Object.entries(mtDaily) as [ResourceKey, number][]) {
        if ((v ?? 0) <= 0) continue;
        const cap = Math.round(BASE_STORAGE_CAPS[k] * metrics.storageCapMultiplier);
        state.resources[k] = Math.min(cap, state.resources[k] + v * dayFrac);
      }

      const medBayPower = state.shelter.slots
        .filter((s) => s.enabled && s.room === 'med_bay')
        .reduce(
          (acc, s) =>
            acc +
            getFacilityEfficiency(s.fatigue ?? 0) *
              getSlotAreaMult(s) *
              getRoomLevelMult(s) *
              getFloorDepthMult(s.floor),
          0,
        );
      if (medBayPower > 0 && state.player.x >= 0) {
        state.player.hp = Math.min(state.player.maxHp, state.player.hp + 5 * medBayPower * simDt);
        if (state.player.neuralShockDays > 0) {
          state.player.neuralShockDays = 0;
        }
      }
    }

    if (state.tech.skills.regen && state.player.x >= 0 && state.resources.food > 0 && state.resources.water > 0) {
      state.player.hp = Math.min(state.player.maxHp, state.player.hp + 1.8 * simDt);
    }

    if (state.resources.food <= 0 || state.resources.water <= 0) {
      const scarcity = (state.resources.food <= 0 ? 1 : 0) + (state.resources.water <= 0 ? 1 : 0);
      state.player.stress = Math.min(100, state.player.stress + 1.6 * scarcity * simDt);
      state.player.hp = Math.max(15, state.player.hp - 0.65 * scarcity * simDt);
    }
  }

  // Stress & physiology
  const weatherKind = state.weather?.kind ?? 'clear';
  if (state.player.x < 0) {
    const urgency = state.phaseTimer < 30 ? 2.2 : 1.0;
    const shock = state.player.neuralShockDays > 0 ? 1.4 : 1.0;
    state.player.stress = Math.min(
      100,
      state.player.stress + 1.5 * urgency * shock * WEATHER_META[weatherKind].exteriorStressMult * simDt,
    );
  } else {
    const hasHydro = !state.shelter.blackout && state.shelter.slots.some((s) => s.enabled && s.room === 'hydroponics');
    const livingPodCnt = state.shelter.blackout
      ? 0
      : state.shelter.slots.filter((s) => s.enabled && s.room === 'living_pod').length;
    const loungeCnt = state.shelter.blackout
      ? 0
      : state.shelter.slots.filter((s) => s.enabled && s.room === 'lounge').length;
    const comfortMult = 1 + (hasHydro ? 0.4 : 0) + livingPodCnt * 0.45 + loungeCnt * 0.65;
    if (state.shelter.blackout || state.shelter.airQuality < 60) {
      state.player.stress = Math.min(100, state.player.stress + 1.2 * simDt);
    } else {
      const floorRecovery =
        state.player.floor === 'B3' || state.player.floor === 'B4' || state.player.floor === 'B5'
          ? 4.0
          : state.player.floor === 'B1' || state.player.floor === 'B2'
            ? 3.2
            : 1.8;
      const dUnlocked = state.shelter.decor?.unlocked;
      const decorMult =
        1 +
        (dUnlocked?.warm_rugs ? 0.25 : 0) +
        (dUnlocked?.aquarium_wall ? 0.35 : 0) +
        (dUnlocked?.bookshelf_lounge ? 0.3 : 0);
      const recovery =
        floorRecovery * comfortMult * decorMult * WEATHER_META[weatherKind].indoorComfortMult;
      const shockDiv = state.player.neuralShockDays > 0 ? 0.5 : 1.0;
      state.player.stress = Math.max(0, state.player.stress - recovery * shockDiv * simDt);
    }
  }

  // Phase countdown & fast-forward safety interrupts
  evaluateAchievements(state, metrics);
  state.phaseTimer = Math.max(0, state.phaseTimer - simDt);

  if (state.fastForward) {
    const gatePct = state.shelter.outerGateHp / state.shelter.outerGateMaxHp;
    if (gatePct < 0.4 || state.shelter.blackout || state.phaseTimer <= TIMING.FAST_FORWARD_INTERRUPT_SEC) {
      state.fastForward = false;
      if (gatePct < 0.4) {
        pushLog(state, 'alert', '警报：外闸耐久低于 40%，时间推演已自动中断！');
      } else if (state.phaseTimer <= TIMING.FAST_FORWARD_INTERRUPT_SEC) {
        pushLog(state, 'warn', '智脑预警：距离下次探索窗口不足 15 秒，推演已自动停靠。');
      }
    }
  }

  if (state.phaseTimer <= 0) {
    if (state.phase === 'prep') {
      startWindowPhase(state);
    } else if (state.phase === 'window') {
      if (state.player.x >= 0) {
        enterClosedPhase(state);
      } else {
        state.phase = 'locked_out';
        state.phaseTimer = 0;
        state.shelter.outerGateOpen = false;
        state.audioQueue.push('gate_slam');
        state.audioQueue.push('alarm');
        pushLog(state, 'alert', '探索窗口超时！防爆闸门已强制锁死，狂暴尸潮正在合围！');
      }
    } else if (state.phase === 'closed') {
      const afterMetrics = computeShelterMetrics(state);
      if (!state.victory.achieved && checkVictoryConditions(state, afterMetrics)) {
        const grade =
          state.shelter.outerGateHp >= state.shelter.outerGateMaxHp * 0.75 && state.tech.modules.turret_isolation
            ? 'S'
            : state.shelter.outerGateHp >= state.shelter.outerGateMaxHp * 0.4
              ? 'A'
              : 'B';
        state.victory = {
          achieved: true,
          continuingEndless: false,
          daysSurvived: state.day,
          selfSufficient: true,
          securityGrade: grade,
        };
        state.activeModal = 'victory';
        pushLog(state, 'info', '深山堡垒雏形已成！水粮电实现自给自足，岩脉勘探完成！');
      } else {
        startWindowPhase(state);
      }
    }
  }
}

function moveBotToward(
  bot: ShelterBot,
  targetFloor: FloorId,
  targetX: number,
  dt: number,
  speedMult: number,
): boolean {
  const horizSpeed = 220 * speedMult;
  const vertSpeed = 280 * speedMult;

  if (bot.floor !== targetFloor) {
    const dxShaft = WORLD.ELEVATOR_CENTER_X - bot.x;
    if (Math.abs(dxShaft) > 8) {
      bot.x += Math.sign(dxShaft) * Math.min(Math.abs(dxShaft), horizSpeed * dt);
      bot.targetFloor = targetFloor;
      bot.targetX = WORLD.ELEVATOR_CENTER_X;
      return false;
    }
    bot.x = WORLD.ELEVATOR_CENTER_X;
    const targetY = WORLD.FLOOR_Y[targetFloor];
    const dy = targetY - bot.y;
    if (Math.abs(dy) > 6) {
      bot.y += Math.sign(dy) * Math.min(Math.abs(dy), vertSpeed * dt);
      bot.targetFloor = targetFloor;
      bot.targetX = targetX;
      return false;
    }
    bot.floor = targetFloor;
    bot.y = targetY;
  }

  bot.y = WORLD.FLOOR_Y[targetFloor];
  bot.targetFloor = targetFloor;
  bot.targetX = targetX;
  const dx = targetX - bot.x;
  if (Math.abs(dx) > 8) {
    bot.x += Math.sign(dx) * Math.min(Math.abs(dx), horizSpeed * dt);
    return false;
  }
  bot.x = targetX;
  return true;
}

const FLOOR_RANK: Record<UndergroundFloorId, number> = {
  B1: 1,
  B2: 2,
  B3: 3,
  B4: 4,
  B5: 5,
  B6: 6,
  B7: 7,
};

/** Advances autonomous engineering bots: rock excavation (Priority 1), mountain tunnels & maintenance. */
export function stepShelterBots(state: GameState, dt: number): void {
  if (!state.shelter.rockGrid) state.shelter.rockGrid = createDefaultRockGrid();
  if (!state.shelter.bots) state.shelter.bots = createDefaultBots();
  if (typeof state.shelter.botHubLevel !== 'number') state.shelter.botHubLevel = 1;
  if (!state.shelter.plannedZones) state.shelter.plannedZones = [];
  if (!state.shelter.mountains) state.shelter.mountains = createDefaultMountains();

  const mtBonus = getMountainBonusState(state);
  const speedMult =
    (BOT_HUB_TIERS.speedMult[Math.max(1, Math.min(4, state.shelter.botHubLevel))] ?? 1.0) *
    (1 + mtBonus.botSpeedBonus);
  const claimedCells = new Set<string>();
  const claimedMaint = new Set<string>();

  for (const m of state.shelter.mountains) {
    if (m.status === 'tunneling') {
      const rate = (8 + state.shelter.bots.length * 4) * speedMult;
      m.tunnelProgress = Math.min(100, m.tunnelProgress + rate * dt);
      if (m.tunnelProgress >= 100) {
        m.status = 'connected';
        m.tunnelProgress = 100;
        state.audioQueue.push('gate_lock_safe');
        pushLog(
          state,
          'info',
          `🚇 跨山隧道贯通！【${MOUNTAIN_RANGES[m.id].name}】已正式接入山系通道网络，跨山补给与加成生效！`,
        );
        computeShelterMetrics(state);
      }
    }
  }

  for (const bot of state.shelter.bots) {
    bot.animPhase = (bot.animPhase ?? 0) + dt * 6.5 * speedMult;

    // Priority 1: Drill marked rock tiles
    if (bot.mode !== 'maintain') {
      const marked = state.shelter.rockGrid
        .filter((c) => c.state === 'marked' && !claimedCells.has(`${c.floor}:${c.col}`))
        .sort((a, b) => {
          const df = FLOOR_RANK[a.floor] - FLOOR_RANK[b.floor];
          if (df !== 0) return df;
          const aElev = a.col === WORLD.ELEVATOR_COL ? 0 : 1;
          const bElev = b.col === WORLD.ELEVATOR_COL ? 0 : 1;
          if (aElev !== bElev) return aElev - bElev;
          const da = Math.abs(a.col * WORLD.ROCK_CELL_W + 40 - bot.x);
          const db = Math.abs(b.col * WORLD.ROCK_CELL_W + 40 - bot.x);
          return da - db;
        });

      const cell: RockCell | undefined = marked[0];
      if (cell) {
        claimedCells.add(`${cell.floor}:${cell.col}`);
        const cellX = cell.col * WORLD.ROCK_CELL_W + WORLD.ROCK_CELL_W * 0.5;
        const arrived = moveBotToward(bot, cell.floor, cellX, dt, speedMult);
        if (!arrived) {
          bot.activity = 'moving';
          bot.taskText = `前往掘进 ${cell.floor}-${cell.col + 1}`;
          continue;
        }
        bot.activity = 'digging';
        cell.hp = Math.max(0, cell.hp - 42 * speedMult * dt);
        const pct = Math.round(((cell.maxHp - cell.hp) / Math.max(1, cell.maxHp)) * 100);
        bot.taskText = `⛏ 掘进 ${cell.floor}-${cell.col + 1} (${pct}%)`;

        if (cell.hp <= 0) {
          cell.state = 'dug';
          cell.hp = 0;
          if (!state.stats) state.stats = createDefaultStats();
          state.stats.totalRockDug += 1;
          const firstBreach = !state.shelter.unlockedFloors[cell.floor];
          state.shelter.unlockedFloors[cell.floor] = true;
          const elevCell = state.shelter.rockGrid.find(
            (rc) => rc.floor === cell.floor && rc.col === WORLD.ELEVATOR_COL,
          );
          if (elevCell && elevCell.state !== 'dug') {
            elevCell.state = 'dug';
            elevCell.hp = 0;
          }

          const m = computeShelterMetrics(state);
          const addRes = (key: ResourceKey, amount: number) => {
            const cap = Math.round(BASE_STORAGE_CAPS[key] * m.storageCapMultiplier);
            state.resources[key] = Math.min(cap, state.resources[key] + amount);
          };
          addRes('scrap', cell.yieldScrap);

          let popText = `⛏ +${cell.yieldScrap}废料`;
          if (cell.oreType === 'scrap_vein') {
            addRes('scrap', 8);
            addRes('electronics', 2);
            popText = `⚙ 富矿 +${cell.yieldScrap + 8}废 +2电`;
            pushLog(state, 'info', `${bot.name} 在 ${cell.floor}-${cell.col + 1} 挖出废铁富矿脉（额外 +8废料、+2电子）！`);
          } else if (cell.oreType === 'crystal_vein') {
            addRes('core', 1);
            addRes('gold', 15);
            popText = `💎 晶核矿 +1晶 +15金`;
            pushLog(state, 'info', `${bot.name} 在 ${cell.floor}-${cell.col + 1} 发掘出罕见晶核矿脉（+1晶核、+15金币）！`);
          } else if (cell.oreType === 'rare_vein') {
            addRes('rarePart', 2);
            addRes('scrap', 15);
            popText = `💠 珍稀残骸 +2残 +15废`;
            pushLog(state, 'info', `${bot.name} 在 ${cell.floor}-${cell.col + 1} 深层岩脉采出稀缺高阶残骸（+2高阶残骸、+15废料）！`);
          }
          if (firstBreach) {
            pushLog(state, 'info', `${bot.name} 已率先掘通地下 ${cell.floor} 层并贯通电梯井！`);
          }
          state.floatingTexts.push({
            x: cellX,
            y: WORLD.FLOOR_Y[cell.floor] - 72,
            text: popText,
            color: cell.oreType === 'crystal_vein' ? '#38bdf8' : '#fbbf24',
            ttl: 1.3,
          });
          tryAutoBuildPlannedZones(state, cell.floor);
        }
        continue;
      }
    }

    // Priority 2: Automatic equipment & defense maintenance (fatigue >= 15%)
    if (bot.mode !== 'dig' && !state.shelter.blackout) {
      type MaintTarget = {
        key: string;
        floor: FloorId;
        x: number;
        label: string;
        fatigue: number;
        apply: (heal: number) => number;
      };
      const candidates: MaintTarget[] = [];

      for (const slot of state.shelter.slots) {
        if (!slot.room || (slot.fatigue ?? 0) < 15) continue;
        const key = `slot:${slot.id}`;
        if (claimedMaint.has(key)) continue;
        candidates.push({
          key,
          floor: slot.floor,
          x: slot.x,
          label: ROOMS[slot.room].name,
          fatigue: slot.fatigue ?? 0,
          apply: (heal) => {
            slot.fatigue = Math.max(0, (slot.fatigue ?? 0) - heal);
            return slot.fatigue;
          },
        });
      }
      for (const dk of getBuiltDefenseKeys(state)) {
        const val = state.shelter.defenseFatigue?.[dk] ?? 0;
        if (val < 15) continue;
        const key = `def:${dk}`;
        if (claimedMaint.has(key)) continue;
        candidates.push({
          key,
          floor: '0F',
          x: 120,
          label: DEFENSE_LABEL_MAP[dk],
          fatigue: val,
          apply: (heal) => {
            state.shelter.defenseFatigue![dk] = Math.max(0, (state.shelter.defenseFatigue![dk] ?? 0) - heal);
            return state.shelter.defenseFatigue![dk];
          },
        });
      }
      for (const idef of state.shelter.interiorDefenses ?? []) {
        if (!idef.kind || idef.hp <= 0 || idef.fatigue < 15) continue;
        const key = `int:${idef.id}`;
        if (claimedMaint.has(key)) continue;
        const name = INTERIOR_DEFENSES[idef.kind].name;
        candidates.push({
          key,
          floor: '0F',
          x: idef.x,
          label: name,
          fatigue: idef.fatigue,
          apply: (heal) => {
            idef.fatigue = Math.max(0, idef.fatigue - heal);
            return idef.fatigue;
          },
        });
      }

      candidates.sort((a, b) => b.fatigue - a.fatigue);
      const mt = candidates[0];
      if (mt) {
        claimedMaint.add(mt.key);
        const arrived = moveBotToward(bot, mt.floor, mt.x, dt, speedMult);
        if (!arrived) {
          bot.activity = 'moving';
          bot.taskText = `前往维护 ${mt.label}`;
          continue;
        }
        bot.activity = 'maintaining';
        const rem = mt.apply(9.5 * speedMult * dt);
        bot.taskText = `🔧 维护 ${mt.label} (${Math.round(rem)}%)`;
        continue;
      }
    }

    // Idle return near 0F Brain Console
    const atDock = moveBotToward(bot, '0F', WORLD.BRAIN_X - 60, dt, speedMult);
    bot.activity = atDock ? 'idle' : 'moving';
    bot.taskText = atDock ? '待命中（框选岩层可掘进）' : '返回智脑工位';
  }
}
