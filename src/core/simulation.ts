import {
  BASE_SHELTER_POWER_W,
  BASE_SHELTER_VENT,
  BASE_STORAGE_CAPS,
  DEFENSE_TIERS,
  ROOMS,
  SURVIVOR_DAILY_FOOD,
  SURVIVOR_DAILY_WATER,
  SURVIVOR_EXTRA_FOOD,
  SURVIVOR_EXTRA_WATER,
  TIMING,
  TURRET_POWER_W,
  WORLD,
  getClosedDuration,
  getWindowDuration,
} from './constants';
import { captureWindowSnapshot, emptyResources } from './state';
import type {
  GameState,
  InputState,
  ResourceKey,
  ShelterMetrics,
} from './types';

export interface IntruderAlertState {
  level: 'none' | 'warn' | 'intruder';
  insideCount: number;
  gateOpen: boolean;
  wallStrobe: boolean;
  message: string;
}

export function computeIntruderAlert(state: GameState): IntruderAlertState {
  const insideCount = state.zombies.filter((z) => z.hp > 0 && z.x >= 0).length;
  const gateOpen = state.shelter.outerGateOpen || state.shelter.outerGateBreached;
  if (insideCount > 0) {
    return {
      level: 'intruder',
      insideCount,
      gateOpen,
      wallStrobe: true,
      message: `🚨 警报！已有 ${insideCount} 只丧尸侵入安全屋内，请立即清除！`,
    };
  }
  if (gateOpen) {
    const nearDoor = state.zombies.some((z) => z.hp > 0 && z.x >= -220 && z.x < 0);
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

  for (const slot of state.shelter.slots) {
    if (!slot.room || !slot.enabled) continue;
    const def = ROOMS[slot.room];
    if (def.powerW < 0) powerCapacity += -def.powerW;
    else powerLoad += def.powerW;

    if (def.vent < 0) ventCapacity += -def.vent;
    else ventLoad += def.vent;

    batteryMaxWh += def.batteryWh;
    roomWater += def.waterPerDay;
    roomFood += def.foodPerDay;

    if (slot.room === 'warehouse') warehouseCount += 1;
    if (slot.room === 'armory_vault') armoryVaultCount += 1;
    if (slot.room === 'living_pod') livingPodCount += 1;
    if (slot.room === 'scrap_sorter') scrapSorterCount += 1;
    if (slot.room === 'workshop') hasWorkshop = true;
  }

  state.player.maxHp = 100 + livingPodCount * 15;
  state.player.hp = Math.min(state.player.hp, state.player.maxHp);

  state.shelter.powerCapacity = powerCapacity;
  state.shelter.powerLoad = powerLoad;
  state.shelter.ventCapacity = ventCapacity;
  state.shelter.ventLoad = ventLoad;
  state.shelter.batteryMaxWh = batteryMaxWh;
  if (state.shelter.batteryWh > batteryMaxWh) {
    state.shelter.batteryWh = batteryMaxWh;
  }

  const rescuedSurvivors = (state.survivors ?? []).filter((s) => s.rescued);
  const farmingCount = rescuedSurvivors.filter((s) => s.role === 'farming').length;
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
    storageCapMultiplier: 1 + warehouseCount * 0.6 + armoryVaultCount * 0.8,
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
  state.player.lastAirlockWindow = 0;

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
  state.safeBannerTimer = Math.max(0, (state.safeBannerTimer ?? 0) - realDt);
  state.gateImpactTimer = Math.max(0, (state.gateImpactTimer ?? 0) - realDt);
  state.cameraShake = Math.max(0, (state.cameraShake ?? 0) - realDt * 18);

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
    }

    if (!state.shelter.blackout) {
      if (farmingCount > 0) {
        state.resources.food += farmingCount * 2.5 * dayFrac;
        state.resources.water += farmingCount * 1.5 * dayFrac;
      }
      for (const slot of state.shelter.slots) {
        if (!slot.room || !slot.enabled) continue;
        const def = ROOMS[slot.room];
        if (def.waterPerDay > 0) {
          state.resources.water += def.waterPerDay * dayFrac;
        } else if (def.waterPerDay < 0) {
          const needed = Math.abs(def.waterPerDay) * dayFrac;
          if (state.resources.water >= needed * 0.1) {
            state.resources.water = Math.max(0, state.resources.water - needed);
            state.resources.food += def.foodPerDay * dayFrac;
          }
          continue;
        }
        if (def.foodPerDay > 0) {
          state.resources.food += def.foodPerDay * dayFrac;
        }
        if (slot.room === 'brain_cluster') {
          state.resources.scrap = Math.min(
            Math.round(BASE_STORAGE_CAPS.scrap * metrics.storageCapMultiplier),
            state.resources.scrap + 12 * dayFrac,
          );
          state.resources.electronics = Math.min(
            Math.round(BASE_STORAGE_CAPS.electronics * metrics.storageCapMultiplier),
            state.resources.electronics + 3 * dayFrac,
          );
          state.resources.core = Math.min(
            Math.round(BASE_STORAGE_CAPS.core * metrics.storageCapMultiplier),
            state.resources.core + 1 * dayFrac,
          );
        } else if (slot.room === 'armory_vault') {
          state.resources.ammo = Math.min(
            Math.round(BASE_STORAGE_CAPS.ammo * metrics.storageCapMultiplier),
            state.resources.ammo + 18 * dayFrac,
          );
        }
      }

      const medBayCount = state.shelter.slots.filter((s) => s.enabled && s.room === 'med_bay').length;
      if (medBayCount > 0 && state.player.x >= 0) {
        state.player.hp = Math.min(state.player.maxHp, state.player.hp + 5 * medBayCount * simDt);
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
  if (state.player.x < 0) {
    const urgency = state.phaseTimer < 30 ? 2.2 : 1.0;
    const shock = state.player.neuralShockDays > 0 ? 1.4 : 1.0;
    state.player.stress = Math.min(100, state.player.stress + 1.5 * urgency * shock * simDt);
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
      const recovery = floorRecovery * comfortMult;
      const shockDiv = state.player.neuralShockDays > 0 ? 0.5 : 1.0;
      state.player.stress = Math.max(0, state.player.stress - recovery * shockDiv * simDt);
    }
  }

  // Phase countdown & fast-forward safety interrupts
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
