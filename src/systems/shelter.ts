import {
  BASE_STORAGE_CAPS,
  ALL_UNDERGROUND_FLOORS,
  BLUEPRINTS,
  BOT_HUB_TIERS,
  DECOR_ITEMS,
  DEEP_STRATA_TIERS,
  DEFENSE_TIERS,
  FLOOR_EXCAVATE_COST,
  FLOOR_TEMPLATES,
  INTERIOR_DEFENSES,
  INTERIOR_DEFENSE_LEVEL_MULTS,
  MANUAL_MAINTAIN_STAMINA,
  MODULES,
  MOUNTAIN_MIGRATION_COST,
  MOUNTAIN_RANGES,
  MOUNTAIN_WIDTH_TIERS,
  OUTPOST_BUILD_COSTS,
  ROOMS,
  ROOM_LEVEL_MULTS,
  SKILLS,
  SUPERWEAPONS,
  TIMING,
  TRAIN_DISPATCH_CD,
  TUNNEL_UPGRADE_COSTS,
  TUNNEL_LEVEL_MULTS,
  WEATHER_META,
  WEAPONS,
  WORLD,
  ZOMBIE_INTEL_INFO,
  ZOMBIE_TYPES,
  getClosedDuration,
} from '../core/constants';
import {
  applyLightningStrike,
  bankBagLoot,
  computeShelterMetrics,
  ejectInteriorZombiesOnGateClose,
  enterClosedPhase,
  getActiveRockCols,
  getActiveUndergroundFloors,
  getSlotColRange,
  pushLog,
  spawnCrossMountainEvent,
  toggleFastForward,
  tryAutoBuildPlannedZones,
} from '../core/simulation';
import {
  createDefaultBots,
  createDefaultDecor,
  createDefaultDefenseFatigue,
  createDefaultInteriorDefenses,
  createDefaultMountains,
  createDefaultRockGrid,
  createDefaultStats,
  createDefaultSuperweapons,
  createDefaultWeather,
  createRockCell,
} from '../core/state';
import type {
  ActionResult,
  BlueprintId,
  BotMode,
  DecorItemId,
  DefenseFatigueKey,
  DefenseUpgradeId,
  FloorId,
  GameState,
  InputState,
  InteriorDefenseKind,
  LightingTheme,
  ModuleId,
  MountainId,
  ResourceKey,
  Resources,
  RoomType,
  SkillId,
  SurvivorRole,
  WeatherKind,
  UndergroundFloorId,
  ZombieTier,
} from '../core/types';

function canAfford(res: Resources, cost: Partial<Resources>, mult = 1): boolean {
  for (const [k, v] of Object.entries(cost) as [ResourceKey, number][]) {
    const need = Math.ceil(v * mult);
    if ((res[k] ?? 0) < need) return false;
  }
  return true;
}

function spendCost(res: Resources, cost: Partial<Resources>, mult = 1): void {
  for (const [k, v] of Object.entries(cost) as [ResourceKey, number][]) {
    const need = Math.ceil(v * mult);
    res[k] = Math.max(0, (res[k] ?? 0) - need);
  }
}

function hasActiveRoom(state: GameState, room: RoomType): boolean {
  return state.shelter.slots.some((s) => s.room === room && s.enabled);
}

function syncBlackoutFromLoad(state: GameState): void {
  const m = computeShelterMetrics(state);
  if (m.powerLoad <= m.powerCapacity) {
    state.shelter.blackout = false;
  } else if (state.shelter.batteryWh <= 0) {
    state.shelter.blackout = true;
  }
}

export function unlockSkill(state: GameState, id: SkillId): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须回到避难所内才能操作智脑' };
  if (state.tech.skills[id]) return { ok: false, reason: '该技能已解析' };
  const def = SKILLS[id];
  if (!canAfford(state.resources, def.cost)) return { ok: false, reason: '废料或晶核不足' };

  spendCost(state.resources, def.cost);
  state.tech.skills[id] = true;
  if (id === 'stamina') {
    state.player.maxStamina = 140;
    state.player.stamina = 140;
  }
  if (id === 'smoke') {
    state.player.smokeCount += 2;
  }
  pushLog(state, 'info', `智脑解析完成：掌握战斗技能【${def.name}】`);
  return { ok: true };
}

export function unlockBlueprint(state: GameState, id: BlueprintId): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须回到避难所内才能操作智脑' };
  if (state.tech.blueprints[id]) return { ok: false, reason: '该蓝图已解析' };
  const def = BLUEPRINTS[id];
  if (!canAfford(state.resources, def.unlockCost)) return { ok: false, reason: '高阶残骸或金币不足' };

  spendCost(state.resources, def.unlockCost);
  state.tech.blueprints[id] = true;
  pushLog(state, 'info', `智脑解析完成：获取图纸【${def.name}】，可在 B1 武器工坊制造`);
  return { ok: true };
}

export function unlockModule(state: GameState, id: ModuleId): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须回到避难所内才能操作智脑' };
  if (state.tech.modules[id]) return { ok: false, reason: '该权限模块已解锁' };
  const def = MODULES[id];
  if (!canAfford(state.resources, def.cost)) return { ok: false, reason: '所需废料或材料不足' };

  spendCost(state.resources, def.cost);
  state.tech.modules[id] = true;
  pushLog(state, 'info', `智脑权限解锁：【${def.name}】`);
  return { ok: true };
}

const FLOOR_EXCAVATE_META: Record<
  UndergroundFloorId,
  { reqModule: ModuleId; prevFloor: UndergroundFloorId | null; minDeepTier?: number }
> = {
  B1: { reqModule: 'b1_excavation', prevFloor: null },
  B2: { reqModule: 'b2_excavation', prevFloor: 'B1' },
  B3: { reqModule: 'b3_excavation', prevFloor: 'B2' },
  B4: { reqModule: 'b4_excavation', prevFloor: 'B3' },
  B5: { reqModule: 'b5_excavation', prevFloor: 'B4' },
  B6: { reqModule: 'b5_excavation', prevFloor: 'B5', minDeepTier: 1 },
  B7: { reqModule: 'b5_excavation', prevFloor: 'B6', minDeepTier: 2 },
};

const FLOOR_ORDER: readonly FloorId[] = ['0F', ...ALL_UNDERGROUND_FLOORS];

export function isRoomAllowedOnFloor(room: RoomType, floor: UndergroundFloorId): boolean {
  const def = ROOMS[room];
  if (floor === 'B6') return def.floor === 'B4' || def.floor === 'B2';
  if (floor === 'B7') return def.floor === 'B5' || def.floor === 'B4';
  return def.floor === floor;
}

export function getRoomUpgradeCost(room: RoomType, nextLevel: number): Partial<Resources> {
  const base = ROOMS[room].cost;
  const mult = nextLevel <= 2 ? 0.85 : 1.35;
  const out: Partial<Resources> = {};
  for (const [k, v] of Object.entries(base) as [ResourceKey, number][]) {
    out[k] = Math.max(1, Math.ceil(v * mult));
  }
  out.electronics = (out.electronics ?? 0) + (nextLevel <= 2 ? 3 : 6);
  out.gold = (out.gold ?? 0) + (nextLevel <= 2 ? 15 : 35);
  if (nextLevel >= 3) {
    out.core = (out.core ?? 0) + 2;
  }
  return out;
}

export function getInteriorDefenseUpgradeCost(
  kind: InteriorDefenseKind,
  nextLevel: number,
): Partial<Resources> {
  const base = INTERIOR_DEFENSES[kind].cost;
  const mult = nextLevel <= 2 ? 1.1 : 1.75;
  const out: Partial<Resources> = {};
  for (const [k, v] of Object.entries(base) as [ResourceKey, number][]) {
    out[k] = Math.max(1, Math.ceil(v * mult));
  }
  out.electronics = (out.electronics ?? 0) + (nextLevel <= 2 ? 2 : 4);
  out.gold = (out.gold ?? 0) + (nextLevel <= 2 ? 15 : 30);
  if (nextLevel >= 3) {
    out.core = (out.core ?? 0) + 2;
  }
  return out;
}

export function grantTestResources(state: GameState): ActionResult {
  const target: Resources = {
    food: 80,
    water: 80,
    scrap: 1800,
    electronics: 500,
    core: 150,
    rarePart: 100,
    gold: 1500,
    ammo: 500,
  };
  for (const key of Object.keys(target) as ResourceKey[]) {
    state.resources[key] = Math.max(state.resources[key], target[key]);
  }
  pushLog(state, 'info', '🧪 测试补给协议已注入：全品类生存与建造物资已补足！');
  return { ok: true };
}

export function analyzeMonsterIntel(state: GameState, tier: ZombieTier): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须回到避难所内操作智脑情报库' };
  const entry = state.intel[tier];
  if (entry.analyzed) return { ok: false, reason: '该丧尸弱点模型已解析完成' };
  const info = ZOMBIE_INTEL_INFO[tier];
  if (!canAfford(state.resources, info.cost)) return { ok: false, reason: '解析所需丧尸晶核不足' };

  spendCost(state.resources, info.cost);
  entry.analyzed = true;
  pushLog(state, 'info', `智脑解析【${ZOMBIE_TYPES[tier].label}】弱点成功：全火力对该目标伤害 +18%！`);
  return { ok: true };
}

export function rescueSurvivor(state: GameState, survivorId: string): ActionResult {
  const npc = state.survivors.find((s) => s.id === survivorId);
  if (!npc) return { ok: false, reason: '未找到该幸存者目标' };
  if (npc.rescued) return { ok: false, reason: `${npc.name} 已在避难所内` };

  npc.rescued = true;
  const defaultRole: SurvivorRole =
    npc.id === 'surv-lin'
      ? 'farming'
      : npc.id === 'surv-zhou'
        ? 'power'
        : npc.id === 'surv-chen'
          ? 'engineering'
          : 'security';
  npc.role = defaultRole;
  npc.floor =
    defaultRole === 'farming' && state.shelter.unlockedFloors.B2
      ? 'B2'
      : defaultRole === 'power'
        ? state.shelter.unlockedFloors.B4
          ? 'B4'
          : state.shelter.unlockedFloors.B2
            ? 'B2'
            : '0F'
        : defaultRole === 'engineering' && state.shelter.unlockedFloors.B1
          ? 'B1'
          : '0F';
  npc.x = defaultRole === 'engineering' ? 240 : defaultRole === 'security' ? 140 : 650;
  npc.taskText =
    defaultRole === 'farming'
      ? '接管菜园/水培生产'
      : defaultRole === 'power'
        ? '接管电厂/能源维护'
        : defaultRole === 'engineering'
          ? '接管工程维修'
          : '接管防线协防';
  state.audioQueue.push('gate_lock_safe');
  pushLog(state, 'info', `🏥 成功营救幸存者【${npc.name}（${npc.title}）】！现已进驻避难所分担生产与维护。`);
  return { ok: true };
}

export function rescueNearestTestSurvivor(state: GameState): ActionResult {
  const remaining = (state.survivors ?? [])
    .filter((s) => !s.rescued)
    .sort((a, b) => Math.abs(a.fieldX) - Math.abs(b.fieldX));
  if (remaining.length === 0) {
    return { ok: false, reason: '全部遇难者均已安全接引至避难所' };
  }
  return rescueSurvivor(state, remaining[0].id);
}

export function assignSurvivorRole(
  state: GameState,
  survivorId: string,
  role: SurvivorRole,
): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内调度人员岗位' };
  const npc = state.survivors.find((s) => s.id === survivorId);
  if (!npc || !npc.rescued) return { ok: false, reason: '该幸存者尚未入驻避难所' };

  npc.role = role;
  if (role === 'farming') {
    npc.floor = state.shelter.unlockedFloors.B3
      ? 'B3'
      : state.shelter.unlockedFloors.B2
        ? 'B2'
        : '0F';
    npc.x = 650;
  } else if (role === 'power') {
    npc.floor = state.shelter.unlockedFloors.B4
      ? 'B4'
      : state.shelter.unlockedFloors.B2
        ? 'B2'
        : '0F';
    npc.x = 310;
  } else if (role === 'engineering') {
    npc.floor = state.shelter.unlockedFloors.B1 ? 'B1' : '0F';
    npc.x = 310;
  } else {
    npc.floor = '0F';
    npc.x = role === 'security' ? 150 : 900;
  }
  const roleLabel: Record<SurvivorRole, string> = {
    idle: '休整待命',
    farming: '菜园与供水托管',
    power: '电厂与通风维护',
    engineering: '工程结构维修',
    security: '防线与自动武器维护',
  };
  npc.taskText = roleLabel[role];
  pushLog(state, 'info', `调度【${npc.name}】前往 ${npc.floor} 担任：${roleLabel[role]}`);
  return { ok: true };
}

export function migrateMountainFortress(state: GameState): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内启动深山堡垒迁移' };
  if (state.shelter.mountainFortressMigrated) return { ok: false, reason: '已完成深山主堡垒迁移' };
  if (!state.tech.modules.mountain_vein) {
    return { ok: false, reason: '请先在智脑解锁【深山岩脉勘探模块】' };
  }
  if (!state.shelter.unlockedFloors.B3) {
    return { ok: false, reason: '需先掘进至地下 B3 深层作为岩体基座' };
  }
  if (!canAfford(state.resources, MOUNTAIN_MIGRATION_COST)) {
    return { ok: false, reason: '迁移深山堡垒所需高阶材料不足' };
  }

  spendCost(state.resources, MOUNTAIN_MIGRATION_COST);
  state.shelter.mountainFortressMigrated = true;
  state.shelter.outerGateMaxHp += 1000;
  state.shelter.outerGateHp = state.shelter.outerGateMaxHp;
  state.shelter.outerGateBreached = false;
  state.shelter.isolationGateMaxHp += 1000;
  state.shelter.isolationGateHp = state.shelter.isolationGateMaxHp;
  state.audioQueue.push('gate_lock_safe');
  pushLog(
    state,
    'info',
    '🏔 基地深山主堡垒迁移完工！厚重花岗岩洞穴与复合岩闸已全面合拢，受击伤害 -45%，常规尸潮发现率大幅降低！',
  );
  return { ok: true };
}

export function spawnBossWaveTest(state: GameState): ActionResult {
  state.phase = 'closed';
  state.phaseDuration = getClosedDuration(state.day);
  state.phaseTimer = state.phaseDuration;
  state.hordeWarning = true;
  state.bossSpawnedDay = state.day;
  state.activeModal = null;
  if (!state.shelter.outerGateBreached) {
    state.shelter.outerGateOpen = false;
  }
  const makeAdhoc = (tier: ZombieTier, x: number) => {
    const def = ZOMBIE_TYPES[tier];
    return {
      id: state.nextEntityId++,
      tier,
      x,
      y: 0,
      vx: 0,
      hp: def.hp,
      maxHp: def.hp,
      speed: def.speed,
      damage: def.damage,
      attackCd: 0,
      corroding: tier === 'acid',
      stunnedUntil: 0,
      aiState: 'chase' as const,
      howlCd: tier === 'howler' ? 1.5 : undefined,
    };
  };
  if (!state.zombies.some((z) => z.tier === 'boss' && z.hp > 0)) {
    state.zombies.push(makeAdhoc('boss', -520));
  }
  state.zombies.push(makeAdhoc('howler', -620));
  state.zombies.push(makeAdhoc('runner', -420));
  state.zombies.push(makeAdhoc('runner', -480));
  state.audioQueue.push('alarm');
  pushLog(state, 'alert', '⚔ 已触发测试领主尸潮：【深渊领主】与【嘶吼者】正在冲击防线！');
  return { ok: true };
}

export function excavateFloor(state: GameState, floor: UndergroundFloorId): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内操作' };
  if (state.shelter.unlockedFloors[floor]) return { ok: false, reason: `${floor} 层已掘进完成` };
  const meta = FLOOR_EXCAVATE_META[floor];
  if (!state.tech.modules[meta.reqModule]) {
    return { ok: false, reason: `请先在智脑解析【${MODULES[meta.reqModule].name}】` };
  }
  if (meta.minDeepTier && (state.shelter.deepStrataTier ?? 0) < meta.minDeepTier) {
    return {
      ok: false,
      reason: `请先在智脑勘探解锁【${DEEP_STRATA_TIERS.names[meta.minDeepTier]}】后再掘进 ${floor} 层`,
    };
  }
  if (meta.prevFloor && !state.shelter.unlockedFloors[meta.prevFloor]) {
    return { ok: false, reason: `需先打通 ${meta.prevFloor} 层再向下掘进 ${floor} 层` };
  }
  const cost = FLOOR_EXCAVATE_COST[floor];
  if (!canAfford(state.resources, cost)) return { ok: false, reason: '掘进所需废料或材料不足' };

  spendCost(state.resources, cost);
  state.shelter.unlockedFloors[floor] = true;
  if (!state.shelter.rockGrid) state.shelter.rockGrid = createDefaultRockGrid();
  for (const cell of state.shelter.rockGrid) {
    if (cell.floor === floor) {
      cell.state = 'dug';
      cell.hp = 0;
    }
  }
  tryAutoBuildPlannedZones(state, floor);
  pushLog(state, 'info', `地下 ${floor} 层掘进贯通，现可乘电梯井前往并划分功能房间！`);
  return { ok: true };
}

export function markRockCells(
  state: GameState,
  floor: UndergroundFloorId,
  colStart: number,
  colEnd: number,
  mark = true,
): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内框选规划岩层' };
  const meta = FLOOR_EXCAVATE_META[floor];
  if (floor !== 'B1') {
    if (!state.tech.modules[meta.reqModule]) {
      return { ok: false, reason: `请先在智脑解锁【${MODULES[meta.reqModule].name}】后再掘进 ${floor}` };
    }
    if (meta.minDeepTier && (state.shelter.deepStrataTier ?? 0) < meta.minDeepTier) {
      return {
        ok: false,
        reason: `需先在智脑解锁【${DEEP_STRATA_TIERS.names[meta.minDeepTier]}】再规划 ${floor} 岩层`,
      };
    }
    if (meta.prevFloor && !state.shelter.unlockedFloors[meta.prevFloor]) {
      return { ok: false, reason: `需先掘通 ${meta.prevFloor} 层并贯通电梯井` };
    }
  }
  if (!state.shelter.rockGrid) state.shelter.rockGrid = createDefaultRockGrid();

  const maxCol = getActiveRockCols(state) - 1;
  const c1 = Math.max(0, Math.min(maxCol, Math.min(colStart, colEnd)));
  const c2 = Math.max(0, Math.min(maxCol, Math.max(colStart, colEnd)));
  let changed = 0;
  for (const cell of state.shelter.rockGrid) {
    if (cell.floor === floor && cell.col >= c1 && cell.col <= c2) {
      if (mark && cell.state === 'solid') {
        cell.state = 'marked';
        changed += 1;
      } else if (!mark && cell.state === 'marked') {
        cell.state = 'solid';
        changed += 1;
      }
    }
  }
  if (mark && !state.shelter.unlockedFloors[floor]) {
    const elev = state.shelter.rockGrid.find(
      (rc) => rc.floor === floor && rc.col === WORLD.ELEVATOR_COL,
    );
    if (elev && elev.state === 'solid') {
      elev.state = 'marked';
      changed += 1;
    }
  }
  if (changed === 0) {
    return { ok: false, reason: mark ? '所选区域没有可标记的未掘岩层' : '所选区域没有待撤销标记' };
  }
  pushLog(
    state,
    'info',
    mark
      ? `⛏ 已标记 ${floor} 第 ${c1 + 1}–${c2 + 1} 格岩层（共 ${changed} 块），工程机器人将自动前往挖掘。`
      : `已取消 ${floor} 第 ${c1 + 1}–${c2 + 1} 格掘进标记。`,
  );
  return { ok: true };
}

export function createCustomRoomZone(
  state: GameState,
  floor: UndergroundFloorId,
  colStart: number,
  colEnd: number,
  room: RoomType,
): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内划定房间区域' };
  const def = ROOMS[room];
  if (!isRoomAllowedOnFloor(room, floor)) {
    return { ok: false, reason: `【${def.name}】不支持建造在 ${floor} 层` };
  }
  const meta = FLOOR_EXCAVATE_META[floor];
  if (meta.minDeepTier && (state.shelter.deepStrataTier ?? 0) < meta.minDeepTier) {
    return { ok: false, reason: `需先在智脑解锁【${DEEP_STRATA_TIERS.names[meta.minDeepTier]}】` };
  }
  if (!state.shelter.rockGrid) state.shelter.rockGrid = createDefaultRockGrid();

  const maxCol = getActiveRockCols(state) - 1;
  const c1 = Math.max(0, Math.min(maxCol, Math.min(colStart, colEnd)));
  const c2 = Math.max(0, Math.min(maxCol, Math.max(colStart, colEnd)));
  const span = c2 - c1 + 1;
  if (span < 1 || span > 4) {
    return { ok: false, reason: '单间房间面积需为 1–4 格（80–320㎡）' };
  }
  if (c1 <= WORLD.ELEVATOR_COL && c2 >= WORLD.ELEVATOR_COL) {
    return { ok: false, reason: '房间区域不能覆盖第 6 格电梯井通道' };
  }

  for (let c = c1; c <= c2; c++) {
    const cell = state.shelter.rockGrid.find((rc) => rc.floor === floor && rc.col === c);
    if (!cell || cell.state !== 'dug') {
      return { ok: false, reason: `${floor} 第 ${c + 1} 格尚未挖掘完工，请先框选岩层等待机器人掘通` };
    }
  }

  const conflict = state.shelter.slots.find((s) => {
    if (s.floor !== floor || !s.room) return false;
    const r = getSlotColRange(s);
    return !(c2 < r.start || c1 > r.end);
  });
  if (conflict) {
    return { ok: false, reason: `所选区域与已有设施【${ROOMS[conflict.room!].name}】重叠，请先拆除或避开` };
  }

  if (!canAfford(state.resources, def.cost)) return { ok: false, reason: '建造该设施所需材料不足' };

  spendCost(state.resources, def.cost);
  state.shelter.unlockedFloors[floor] = true;
  state.shelter.slots = state.shelter.slots.filter((s) => {
    if (s.floor !== floor || s.room !== null) return true;
    const r = getSlotColRange(s);
    return c2 < r.start || c1 > r.end;
  });
  state.shelter.slots.push({
    id: `${floor}-z${c1 + 1}`,
    floor,
    x: (c1 + span / 2) * WORLD.ROCK_CELL_W,
    colStart: c1,
    colSpan: span,
    room,
    level: 1,
    enabled: true,
    fatigue: 0,
  });
  syncBlackoutFromLoad(state);
  pushLog(state, 'info', `📐 已在 ${floor} 第 ${c1 + 1}–${c2 + 1} 格（${span * 80}㎡）建成【${def.name}】！`);
  return { ok: true };
}

export function applyFloorTemplate(state: GameState, floor: UndergroundFloorId): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内套用楼层规划模板' };
  const meta = FLOOR_EXCAVATE_META[floor];
  if (floor !== 'B1') {
    if (!state.tech.modules[meta.reqModule]) {
      return { ok: false, reason: `请先在智脑解锁【${MODULES[meta.reqModule].name}】` };
    }
    if (meta.minDeepTier && (state.shelter.deepStrataTier ?? 0) < meta.minDeepTier) {
      return { ok: false, reason: `请先在智脑解锁【${DEEP_STRATA_TIERS.names[meta.minDeepTier]}】` };
    }
    if (meta.prevFloor && !state.shelter.unlockedFloors[meta.prevFloor]) {
      return { ok: false, reason: `需先掘通 ${meta.prevFloor} 层后再套用 ${floor} 模板` };
    }
  }
  if (!state.shelter.rockGrid) state.shelter.rockGrid = createDefaultRockGrid();
  if (!state.shelter.plannedZones) state.shelter.plannedZones = [];

  const tpl = FLOOR_TEMPLATES[floor];
  state.shelter.plannedZones = state.shelter.plannedZones.filter((z) => z.floor !== floor);

  const elev = state.shelter.rockGrid.find(
    (rc) => rc.floor === floor && rc.col === WORLD.ELEVATOR_COL,
  );
  if (elev && elev.state === 'solid') elev.state = 'marked';

  tpl.zones.forEach((z, idx) => {
    state.shelter.plannedZones!.push({
      id: `tpl-${floor}-${idx + 1}`,
      floor,
      colStart: z.colStart,
      colSpan: z.colSpan,
      room: z.room,
    });
    for (let c = z.colStart; c < z.colStart + z.colSpan; c++) {
      const cell = state.shelter.rockGrid!.find((rc) => rc.floor === floor && rc.col === c);
      if (cell && cell.state === 'solid') cell.state = 'marked';
    }
  });

  const built = tryAutoBuildPlannedZones(state, floor);
  pushLog(
    state,
    'info',
    `📋 已套用【${tpl.name}】：机器人将自动挖开岩层并落位设备${built > 0 ? `（已立即施工 ${built} 座）` : ''}！`,
  );
  return { ok: true };
}

export function upgradeBotHub(state: GameState): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内升级工程中枢' };
  const cur = state.shelter.botHubLevel ?? 1;
  if (cur >= BOT_HUB_TIERS.maxLevel) return { ok: false, reason: '工程机器人中枢已升至满级' };
  const next = cur + 1;
  const cost = BOT_HUB_TIERS.upgradeCosts[next];
  if (!canAfford(state.resources, cost)) return { ok: false, reason: '升级机器人中枢所需材料不足' };

  spendCost(state.resources, cost);
  state.shelter.botHubLevel = next;
  pushLog(
    state,
    'info',
    `🤖 智脑已升级至【${BOT_HUB_TIERS.names[next]}】（机器人上限 ${BOT_HUB_TIERS.maxBots[next]} 台 · 作业速度 ${BOT_HUB_TIERS.speedMult[next]}x）！`,
  );
  return { ok: true };
}

export function buyShelterBot(state: GameState): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内购买工程机器人' };
  if (!state.shelter.bots) state.shelter.bots = createDefaultBots();
  const hubLvl = Math.max(1, Math.min(BOT_HUB_TIERS.maxLevel, state.shelter.botHubLevel ?? 1));
  const cap = BOT_HUB_TIERS.maxBots[hubLvl] ?? 1;
  if (state.shelter.bots.length >= cap) {
    return { ok: false, reason: `当前机器人上限为 ${cap} 台，请先升级智脑工程中枢扩容` };
  }
  if (!canAfford(state.resources, BOT_HUB_TIERS.buyBotCost)) {
    return { ok: false, reason: '购买工程机器人所需废料/电子/金币不足' };
  }

  spendCost(state.resources, BOT_HUB_TIERS.buyBotCost);
  const num = state.shelter.bots.length + 1;
  state.shelter.bots.push({
    id: `bot-${num}`,
    name: `掘进维护机 MK-${num}`,
    mode: 'auto',
    floor: '0F',
    x: WORLD.BRAIN_X - 60,
    y: 0,
    targetFloor: '0F',
    targetX: WORLD.BRAIN_X - 60,
    activity: 'idle',
    taskText: '待命中（框选岩层即可掘进）',
    animPhase: 0,
  });
  pushLog(state, 'info', `🤖 购置并激活新助手：【掘进维护机 MK-${num}】加入自动掘进与设备维护队列！`);
  return { ok: true };
}

export function setBotMode(state: GameState, botId: string, mode: BotMode): ActionResult {
  const bot = (state.shelter.bots ?? []).find((b) => b.id === botId);
  if (!bot) return { ok: false, reason: '未找到指定工程机器人' };
  bot.mode = mode;
  const label: Record<BotMode, string> = {
    auto: '全能自动（优先掘进，空闲维护）',
    dig: '专注掘进模式',
    maintain: '专注设备维护模式',
  };
  pushLog(state, 'info', `🤖 【${bot.name}】切换为：${label[mode]}`);
  return { ok: true };
}

export function buildRoom(state: GameState, slotId: string, room: RoomType): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内建造' };
  const slot = state.shelter.slots.find((s) => s.id === slotId);
  if (!slot) return { ok: false, reason: '无效槽位' };
  if (!state.shelter.unlockedFloors[slot.floor]) return { ok: false, reason: `${slot.floor} 层尚未掘进` };
  if (slot.room !== null) return { ok: false, reason: '该槽位已有设施，请先拆除' };
  const def = ROOMS[room];
  if (!isRoomAllowedOnFloor(room, slot.floor)) return { ok: false, reason: `该模块仅可建于 ${def.floor} 层` };
  if (!canAfford(state.resources, def.cost)) return { ok: false, reason: '建造材料不足' };

  spendCost(state.resources, def.cost);
  slot.room = room;
  slot.level = 1;
  slot.enabled = true;
  slot.fatigue = 0;
  syncBlackoutFromLoad(state);
  pushLog(state, 'info', `在 ${slot.id} 建成【${def.name}】`);
  return { ok: true };
}

export function upgradeRoom(state: GameState, slotId: string): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内升级设施' };
  const slot = state.shelter.slots.find((s) => s.id === slotId);
  if (!slot || !slot.room) return { ok: false, reason: '该槽位尚未建造设施' };
  const cur = slot.level ?? 1;
  if (cur >= 3) return { ok: false, reason: '该设施已升至满级 Lv.3' };
  const next = cur + 1;
  const def = ROOMS[slot.room];
  const cost = getRoomUpgradeCost(slot.room, next);
  if (!canAfford(state.resources, cost)) return { ok: false, reason: `升级 ${def.name} Lv.${next} 材料不足` };

  spendCost(state.resources, cost);
  slot.level = next;
  syncBlackoutFromLoad(state);
  const multPct = Math.round((ROOM_LEVEL_MULTS[next] ?? 1) * 100);
  pushLog(state, 'info', `⚙ ${slot.id}【${def.name}】升级至 Lv.${next}（效能提升至 ${multPct}%）！`);
  return { ok: true };
}

export function expandMountainWidth(state: GameState): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内扩建山体区域' };
  const cur = state.shelter.mountainWidthTier ?? 1;
  if (cur >= MOUNTAIN_WIDTH_TIERS.maxTier) {
    return { ok: false, reason: '当前山系横向可掘进区域已扩展至最大范围（30 格）' };
  }
  const next = cur + 1;
  const cols = MOUNTAIN_WIDTH_TIERS.cols[next];
  const label = MOUNTAIN_WIDTH_TIERS.names[next];
  const cost = MOUNTAIN_WIDTH_TIERS.costs[next];
  if (!cols || !cost) return { ok: false, reason: '无效山体扩建等级' };
  if (!canAfford(state.resources, cost)) return { ok: false, reason: '扩展山脉岩区所需材料不足' };

  spendCost(state.resources, cost);
  state.shelter.mountainWidthTier = next;
  if (!state.shelter.rockGrid) state.shelter.rockGrid = createDefaultRockGrid();

  const activeFloors = getActiveUndergroundFloors(state);
  ALL_UNDERGROUND_FLOORS.forEach((fl, fIdx) => {
    if (!activeFloors.includes(fl)) return;
    for (let c = 0; c < cols; c++) {
      if (!state.shelter.rockGrid!.some((rc) => rc.floor === fl && rc.col === c)) {
        state.shelter.rockGrid!.push(createRockCell(fl, c, fIdx));
      }
    }
  });
  pushLog(
    state,
    'info',
    `⛰ 山体横向勘探完成：扩展至【${label}】，整座山系横向可掘岩层增至 ${cols} 格（${cols * 80}㎡）！`,
  );
  return { ok: true };
}

export function expandDeepStrata(state: GameState): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内勘探深层岩脉' };
  const cur = state.shelter.deepStrataTier ?? 0;
  if (cur >= DEEP_STRATA_TIERS.maxTier) {
    return { ok: false, reason: '深山远古地心岩层已全部探明开放（B1–B7）' };
  }
  const next = cur + 1;
  const targetFloor = DEEP_STRATA_TIERS.floors[next];
  const tierName = DEEP_STRATA_TIERS.names[next];
  const cost = DEEP_STRATA_TIERS.costs[next];
  if (!targetFloor || !cost) return { ok: false, reason: '无效深岩层级' };
  if (!state.tech.modules.b5_excavation) {
    return { ok: false, reason: '需先在智脑解锁【B5 深层掘进权限】才可向更深山脉延伸' };
  }
  if (next === 1 && !state.shelter.unlockedFloors.B5) {
    return { ok: false, reason: '请先掘通 B5 秘密科研层再向下探勘 B6 地幔裂谷层' };
  }
  if (next === 2 && !state.shelter.unlockedFloors.B6) {
    return { ok: false, reason: '请先掘通 B6 层再向下探勘 B7 远古地心晶层' };
  }
  if (!canAfford(state.resources, cost)) return { ok: false, reason: '深层钻探所需高阶材料不足' };

  spendCost(state.resources, cost);
  state.shelter.deepStrataTier = next;
  if (!state.shelter.rockGrid) state.shelter.rockGrid = createDefaultRockGrid();

  const cols = getActiveRockCols(state);
  const fIdx = ALL_UNDERGROUND_FLOORS.indexOf(targetFloor);
  for (let c = 0; c < cols; c++) {
    if (!state.shelter.rockGrid.some((rc) => rc.floor === targetFloor && rc.col === c)) {
      state.shelter.rockGrid.push(createRockCell(targetFloor, c, fIdx));
    }
  }
  pushLog(
    state,
    'info',
    `🕳 深岩探勘完工：已暴露【${tierName}】——可在 ${targetFloor} 框选掘进并享受 1.25x 高效深岩加成与稀有矿脉！`,
  );
  return { ok: true };
}

export function startMountainTunnel(state: GameState, targetId: MountainId): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内下达跨山隧道指令' };
  if (!state.shelter.mountains || state.shelter.mountains.length === 0) {
    state.shelter.mountains = createDefaultMountains();
  }
  const node = state.shelter.mountains.find((m) => m.id === targetId);
  const def = MOUNTAIN_RANGES[targetId];
  if (!node || !def) return { ok: false, reason: '未知山系节点' };
  if (node.id === 'mt_main' || node.status === 'connected') {
    return { ok: false, reason: `【${def.name}】已完成地下隧道连通` };
  }
  if (node.status === 'tunneling') {
    return { ok: false, reason: `工程机器人正在向【${def.name}】掘进山际隧道中` };
  }
  if (def.connectsFrom) {
    const pre = state.shelter.mountains.find((m) => m.id === def.connectsFrom);
    if (!pre || pre.status !== 'connected') {
      return {
        ok: false,
        reason: `需先贯通前置山系【${MOUNTAIN_RANGES[def.connectsFrom].name}】才能继续掘进`,
      };
    }
  }
  if (!canAfford(state.resources, def.tunnelCost)) {
    return { ok: false, reason: `开凿通往【${def.name}】的山际隧道材料不足` };
  }

  spendCost(state.resources, def.tunnelCost);
  node.status = 'tunneling';
  node.tunnelProgress = 0;
  pushLog(
    state,
    'info',
    `🚇 跨山隧道工程启动：机器人已携重型钻头沿花岗岩深处掘进通往【${def.name}】（${def.subtitle}）！`,
  );
  return { ok: true };
}

export function upgradeMountainTunnel(state: GameState, targetId: MountainId): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内升级山际隧道' };
  if (!state.shelter.mountains) state.shelter.mountains = createDefaultMountains();
  const node = state.shelter.mountains.find((m) => m.id === targetId);
  const def = MOUNTAIN_RANGES[targetId];
  if (!node || !def || node.status !== 'connected') {
    return { ok: false, reason: '需先打通该山系隧道后才可扩容升级' };
  }
  if (node.tunnelLevel >= 3) return { ok: false, reason: '该山际隧道已升至满级 Lv.3 磁浮运力网络' };
  const next = node.tunnelLevel + 1;
  const cost = TUNNEL_UPGRADE_COSTS[next];
  if (!canAfford(state.resources, cost)) return { ok: false, reason: `升级【${def.name}】隧道材料不足` };

  spendCost(state.resources, cost);
  node.tunnelLevel = next;
  const pct = Math.round((TUNNEL_LEVEL_MULTS[next] ?? 1) * 100);
  pushLog(
    state,
    'info',
    `🚇 【${def.name}】跨山通道升级至 Lv.${next}：地脉物流与加成提升至 ${pct}%！`,
  );
  return { ok: true };
}

export function triggerOrbitalStrike(state: GameState): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须回到避难所内呼叫天基打击' };
  if (!state.tech.modules.orbital_relay) {
    return { ok: false, reason: '需先在智脑解锁【轨道微脉冲火力中继】' };
  }
  if (state.shelter.blackout) return { ok: false, reason: '基地停电中，天基通信阵列离线' };
  if (!state.shelter.superweapons) state.shelter.superweapons = createDefaultSuperweapons();
  if (state.shelter.superweapons.orbitalCd > 0) {
    return {
      ok: false,
      reason: `轨道打击充能中（剩余 ${Math.ceil(state.shelter.superweapons.orbitalCd)} 秒）`,
    };
  }

  const dmg = SUPERWEAPONS.orbital.dmg;
  const targets = [
    ...state.zombies
      .filter((z) => z.hp > 0 && z.x >= -1400 && z.x < 0)
      .sort((a, b) => b.x - a.x)
      .map((z) => z.x),
    -180,
    -480,
    -820,
  ].slice(0, 3);

  if (!state.laserBeams) state.laserBeams = [];
  for (const tx of targets) {
    state.laserBeams.push({
      x1: tx,
      y1: -680,
      x2: tx,
      y2: 0,
      color: '#38bdf8',
      ttl: 0.68,
      width: 22,
    });
  }

  let hitCount = 0;
  for (const z of state.zombies) {
    if (z.hp > 0 && z.x >= -1400 && z.x < 0) {
      z.hp -= dmg;
      z.hurtTimer = 0.3;
      hitCount += 1;
      state.floatingTexts.push({ x: z.x, y: -92, text: `☄ -${dmg}`, color: '#38bdf8', ttl: 1.0 });
    }
  }
  for (const r of state.raiders ?? []) {
    if (r.hp > 0 && r.x >= -1400 && r.x < 0) {
      r.hp -= dmg;
      r.hurtTimer = 0.3;
      r.lastHitBy = 'defense';
      hitCount += 1;
      state.floatingTexts.push({ x: r.x, y: -92, text: `☄ -${dmg}`, color: '#38bdf8', ttl: 1.0 });
    }
  }

  state.shelter.superweapons.orbitalCd = SUPERWEAPONS.orbital.cd;
  state.shelter.superweapons.orbitalFlashTimer = 1.2;
  if (!state.stats) state.stats = createDefaultStats();
  state.stats.superweaponsFired += 1;
  state.cameraShake = Math.max(state.cameraShake ?? 0, 8.0);
  state.audioQueue.push('orbital_strike');
  pushLog(
    state,
    'info',
    `☄ 已发射【天基轨道聚变打击】覆盖门外 -1400m 防区（命中 ${hitCount} 个敌对目标，单发 ${dmg} 伤害）！`,
  );
  return { ok: true };
}

export function triggerEmpPulse(state: GameState): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内启动全频 EMP 矩阵' };
  if (!state.tech.modules.quantum_shield) {
    return { ok: false, reason: '需先在智脑解锁【量子力场护盾发生器】' };
  }
  if (state.shelter.blackout) return { ok: false, reason: '基地停电中，量子电容无法放电' };
  if (!state.shelter.superweapons) state.shelter.superweapons = createDefaultSuperweapons();
  if (state.shelter.superweapons.empCd > 0) {
    return {
      ok: false,
      reason: `EMP 电容充能中（剩余 ${Math.ceil(state.shelter.superweapons.empCd)} 秒）`,
    };
  }

  const dmg = SUPERWEAPONS.emp.dmg;
  const stunSec = SUPERWEAPONS.emp.stunSec;
  const knock = SUPERWEAPONS.emp.knockback;
  if (!state.sonicPulses) state.sonicPulses = [];
  state.sonicPulses.push(
    { x: -40, y: -48, radius: 36, maxRadius: 480, ttl: 0.42 },
    { x: 240, y: -48, radius: 30, maxRadius: 360, ttl: 0.42 },
  );

  let affected = 0;
  for (const z of state.zombies) {
    if (z.hp > 0 && z.x >= -560 && z.x <= 660) {
      z.hp -= dmg;
      z.hurtTimer = 0.25;
      z.stunnedUntil = state.elapsedTime + stunSec;
      if (z.x < 0) z.x -= knock;
      affected += 1;
      state.floatingTexts.push({ x: z.x, y: -82, text: `⚡EMP -${dmg}`, color: '#c084fc', ttl: 0.9 });
    }
  }
  for (const r of state.raiders ?? []) {
    if (r.hp > 0 && r.x >= -560 && r.x <= 660) {
      r.hp -= dmg;
      r.hurtTimer = 0.25;
      r.fireCd += stunSec;
      r.lastHitBy = 'defense';
      if (r.x < 0) r.x -= knock;
      affected += 1;
      state.floatingTexts.push({ x: r.x, y: -82, text: `⚡EMP -${dmg}`, color: '#c084fc', ttl: 0.9 });
    }
  }

  state.shelter.superweapons.empCd = SUPERWEAPONS.emp.cd;
  if (!state.stats) state.stats = createDefaultStats();
  state.stats.superweaponsFired += 1;
  state.cameraShake = Math.max(state.cameraShake ?? 0, 6.0);
  state.audioQueue.push('emp_pulse');
  pushLog(
    state,
    'info',
    `⚡ 已释放【全频 EMP 冲击波】席卷门闸内外 [-560, +660]（击退并瘫痪 ${affected} 个目标 ${stunSec}s）！`,
  );
  return { ok: true };
}

export function buildMountainOutpost(state: GameState, targetId: MountainId): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内调度前哨施工' };
  if (targetId === 'mt_main') return { ok: false, reason: '苍狼主峰已是核心主基地' };
  if (!state.shelter.mountains) state.shelter.mountains = createDefaultMountains();
  const node = state.shelter.mountains.find((m) => m.id === targetId);
  const def = MOUNTAIN_RANGES[targetId];
  if (!node || !def || node.status !== 'connected') {
    return { ok: false, reason: '需先打通通往该山系的隧道后才能建造前哨站' };
  }
  if (node.outpostBuilt) return { ok: false, reason: `【${def.name}】前哨采掘站已建成` };
  const cost = OUTPOST_BUILD_COSTS[targetId];
  if (!canAfford(state.resources, cost)) return { ok: false, reason: `建造【${def.name}】前哨材料不足` };

  spendCost(state.resources, cost);
  node.outpostBuilt = true;
  node.dispatchCd = 0;
  pushLog(
    state,
    'info',
    `🏗 【${def.name}】自动化前哨基地建成！该山系常驻加成提升至 1.5x，并开放磁浮专列应急调度！`,
  );
  return { ok: true };
}

export function dispatchMountainTrain(state: GameState, targetId: MountainId): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内调度跨山磁浮专列' };
  if (targetId === 'mt_main') return { ok: false, reason: '请选择外围附属山系调度专列' };
  if (!state.shelter.mountains) state.shelter.mountains = createDefaultMountains();
  const node = state.shelter.mountains.find((m) => m.id === targetId);
  const def = MOUNTAIN_RANGES[targetId];
  if (!node || !def || node.status !== 'connected') {
    return { ok: false, reason: '该山系隧道尚未贯通' };
  }
  if (!node.outpostBuilt) {
    return { ok: false, reason: `需先建造【${def.name}】自动化前哨才可编组专列` };
  }
  if ((node.dispatchCd ?? 0) > 0) {
    return { ok: false, reason: `专列返程整备中（剩余 ${Math.ceil(node.dispatchCd ?? 0)} 秒）` };
  }

  const mult = TUNNEL_LEVEL_MULTS[Math.max(1, Math.min(3, node.tunnelLevel ?? 1))] ?? 1.0;
  const metrics = computeShelterMetrics(state);
  const deliver = (key: ResourceKey, baseAmt: number) => {
    const cap = Math.round(BASE_STORAGE_CAPS[key] * metrics.storageCapMultiplier);
    state.resources[key] = Math.min(cap, state.resources[key] + Math.round(baseAmt * mult));
  };

  if (targetId === 'mt_iron') {
    deliver('scrap', 55);
    deliver('electronics', 12);
    deliver('rarePart', 2);
  } else if (targetId === 'mt_geo') {
    deliver('water', 10);
    deliver('gold', 40);
    state.shelter.batteryWh = Math.min(
      state.shelter.batteryMaxWh,
      state.shelter.batteryWh + Math.round(150 * mult),
    );
  } else if (targetId === 'mt_glacier') {
    deliver('core', 5);
    deliver('gold', 90);
    deliver('food', 8);
  }

  node.dispatchCd = TRAIN_DISPATCH_CD;
  if (!state.stats) state.stats = createDefaultStats();
  state.stats.trainsDispatched += 1;
  state.audioQueue.push('train_arrive');
  pushLog(
    state,
    'info',
    `🚄 【${def.name}】磁浮重型补给专列抵达（倍率 ${mult}x）！高额战略物资已直接入库。`,
  );
  return { ok: true };
}

export function triggerMountainEventTest(state: GameState): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内探测跨山事件' };
  const connected = (state.shelter.mountains ?? []).find(
    (m) => m.id !== 'mt_main' && m.status === 'connected',
  );
  const ev = spawnCrossMountainEvent(state, connected?.id ?? 'mt_main');
  return { ok: Boolean(ev) };
}

export function resolveMountainEvent(
  state: GameState,
  choice: 'mitigate' | 'harvest',
): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内处置跨山事件' };
  const ev = state.shelter.mountainEvent;
  if (!ev) return { ok: false, reason: '当前没有活跃的跨山奇遇事件' };

  const metrics = computeShelterMetrics(state);
  const addCapped = (key: ResourceKey, amount: number) => {
    const cap = Math.round(BASE_STORAGE_CAPS[key] * metrics.storageCapMultiplier);
    state.resources[key] = Math.min(cap, state.resources[key] + amount);
  };

  if (ev.kind === 'rich_vein') {
    if (choice === 'harvest') {
      const cost: Partial<Resources> = { electronics: 6 };
      if (!canAfford(state.resources, cost)) {
        return { ok: false, reason: '深孔加压开采需电子残骸 6，当前不足' };
      }
      spendCost(state.resources, cost);
      addCapped('scrap', 65);
      addCapped('rarePart', 4);
      addCapped('core', 4);
      pushLog(state, 'info', '💎 加压精准爆破完成：大丰收 废料+65、残骸+4、晶核+4！');
    } else {
      addCapped('scrap', 28);
      addCapped('rarePart', 1);
      pushLog(state, 'info', '💎 工程机器人安全回收露头矿石：废料+28、高阶残骸+1。');
    }
  } else if (ev.kind === 'thermal_surge') {
    if (choice === 'harvest') {
      const cost: Partial<Resources> = { scrap: 15 };
      if (!canAfford(state.resources, cost)) return { ok: false, reason: '导流需要废料 15' };
      spendCost(state.resources, cost);
      state.shelter.batteryWh = Math.min(
        state.shelter.batteryMaxWh,
        state.shelter.batteryWh + 180,
      );
      addCapped('core', 4);
      addCapped('gold', 50);
      pushLog(state, 'info', '🔥 成功导流地脉热涌为备用电容充能 +180Wh，并合成 晶核+4、金币+50！');
    } else {
      addCapped('scrap', 30);
      addCapped('gold', 40);
      pushLog(state, 'info', '🔥 地脉管道安全泄压完毕：回收 废料+30、金币+40。');
    }
  } else {
    if (choice === 'mitigate') {
      const cost: Partial<Resources> = { scrap: 20 };
      if (!canAfford(state.resources, cost)) return { ok: false, reason: '抢修加固需要废料 20' };
      spendCost(state.resources, cost);
      addCapped('rarePart', 2);
      addCapped('gold', 40);
      pushLog(state, 'info', '🚨 机器人成功加固支洞并清除残骸隐患：获得 高阶残骸+2、金币+40！');
    } else {
      addCapped('scrap', 40);
      addCapped('core', 3);
      addCapped('ammo', 10);
      state.shelter.outerGateHp = Math.max(50, state.shelter.outerGateHp - 40);
      pushLog(state, 'warn', '🚨 强行震爆清空支洞并夺回 废料+40、晶核+3、弹药+10（外闸承受震波 -40 耐久）。');
    }
  }

  state.shelter.mountainEvent = null;
  return { ok: true };
}

export function demolishRoom(state: GameState, slotId: string): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内操作' };
  const slot = state.shelter.slots.find((s) => s.id === slotId);
  if (!slot || !slot.room) return { ok: false, reason: '该槽位为空' };
  const def = ROOMS[slot.room];
  if (def.cost.scrap) state.resources.scrap += Math.floor(def.cost.scrap * 0.5);
  if (def.cost.electronics) state.resources.electronics += Math.floor(def.cost.electronics * 0.5);

  const oldName = def.name;
  slot.room = null;
  slot.level = 1;
  slot.enabled = true;
  slot.fatigue = 0;
  syncBlackoutFromLoad(state);
  pushLog(state, 'warn', `已拆除 ${slot.id}【${oldName}】，返还 50% 材料`);
  return { ok: true };
}

function getMaintainCost(state: GameState): number {
  const discount = state.shelter.decor?.unlocked?.coffee_bar ? 3 : 0;
  return Math.max(2, MANUAL_MAINTAIN_STAMINA - discount);
}

export function maintainRoom(state: GameState, slotId: string): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内亲自维护设施' };
  const slot = state.shelter.slots.find((s) => s.id === slotId);
  if (!slot || !slot.room) return { ok: false, reason: '该槽位尚未建造设施' };
  if ((slot.fatigue ?? 0) < 1) return { ok: false, reason: '该设施状态良好，暂无疲劳磨损' };
  const needStam = getMaintainCost(state);
  if (state.player.stamina < needStam) {
    return { ok: false, reason: `体力不足（需 ${needStam} 体力），请在床铺休息恢复` };
  }

  state.player.stamina = Math.max(0, state.player.stamina - needStam);
  slot.fatigue = 0;
  syncBlackoutFromLoad(state);
  pushLog(state, 'info', `🔧 已亲自完成 ${slot.id}【${ROOMS[slot.room].name}】检修维护，疲劳已清零！`);
  return { ok: true };
}

export function maintainDefense(state: GameState, key: DefenseFatigueKey): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内维护防线设备' };
  const built =
    (key === 'turret' && (state.shelter.turretBuilt || (state.shelter.turretLevel ?? 0) > 0)) ||
    (key === 'shock_grid' && (state.shelter.shockGridLevel ?? 0) > 0) ||
    (key === 'rooftop_laser' && (state.shelter.rooftopLaserLevel ?? 0) > 0) ||
    (key === 'drone' && (state.shelter.droneLevel ?? 0) > 0);
  if (!built) return { ok: false, reason: '该防御设备尚未部署' };
  if (!state.shelter.defenseFatigue) state.shelter.defenseFatigue = createDefaultDefenseFatigue();
  if ((state.shelter.defenseFatigue[key] ?? 0) < 1) {
    return { ok: false, reason: '该防御设备运转正常，暂无疲劳磨损' };
  }
  const needStam = getMaintainCost(state);
  if (state.player.stamina < needStam) {
    return { ok: false, reason: `体力不足（需 ${needStam} 体力），请在床铺休息恢复` };
  }

  const names: Record<DefenseFatigueKey, string> = {
    turret: '0F 自动炮塔',
    shock_grid: '门外高压电网',
    rooftop_laser: '房顶高能激光炮',
    drone: '侦察攻击无人机',
  };
  state.player.stamina = Math.max(0, state.player.stamina - needStam);
  state.shelter.defenseFatigue[key] = 0;
  pushLog(state, 'info', `🔧 已亲自完成【${names[key]}】检修校准，疲劳度清零！`);
  return { ok: true };
}

export function maintainAllManual(state: GameState): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内亲自维护设备' };
  if (!state.shelter.defenseFatigue) state.shelter.defenseFatigue = createDefaultDefenseFatigue();

  const dirtySlots = state.shelter.slots.filter((s) => s.room && (s.fatigue ?? 0) >= 1);
  const builtKeys: DefenseFatigueKey[] = [];
  if (state.shelter.turretBuilt || (state.shelter.turretLevel ?? 0) > 0) builtKeys.push('turret');
  if ((state.shelter.shockGridLevel ?? 0) > 0) builtKeys.push('shock_grid');
  if ((state.shelter.rooftopLaserLevel ?? 0) > 0) builtKeys.push('rooftop_laser');
  if ((state.shelter.droneLevel ?? 0) > 0) builtKeys.push('drone');
  const dirtyDefs = builtKeys.filter((k) => (state.shelter.defenseFatigue![k] ?? 0) >= 1);
  const dirtyInts = (state.shelter.interiorDefenses ?? []).filter((d) => d.kind && d.fatigue >= 1);

  const count = dirtySlots.length + dirtyDefs.length + dirtyInts.length;
  if (count === 0) return { ok: false, reason: '所有基地设备状态良好，无需维护' };
  const needStam = getMaintainCost(state);
  if (state.player.stamina < needStam) {
    return { ok: false, reason: `体力不足（至少需 ${needStam} 体力），请在床铺休息恢复` };
  }

  const staminaCost = Math.min(state.player.stamina, Math.max(needStam, count * Math.max(3, needStam - 2)));
  state.player.stamina = Math.max(0, state.player.stamina - staminaCost);
  for (const s of dirtySlots) s.fatigue = 0;
  for (const k of dirtyDefs) state.shelter.defenseFatigue[k] = 0;
  for (const d of dirtyInts) d.fatigue = 0;
  syncBlackoutFromLoad(state);
  pushLog(state, 'info', `🔧 亲自全面维护完工：共检修 ${count} 台设备（消耗体力 ${Math.round(staminaCost)}），全数恢复正常运转！`);
  return { ok: true };
}

export function deployInteriorDefense(
  state: GameState,
  slotId: string,
  kind: InteriorDefenseKind,
): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内布置室内防线' };
  if (!state.shelter.interiorDefenses) {
    state.shelter.interiorDefenses = createDefaultInteriorDefenses();
  }
  const slot = state.shelter.interiorDefenses.find((d) => d.id === slotId);
  if (!slot) return { ok: false, reason: '无效室内防线点位' };
  if (slot.kind !== null) return { ok: false, reason: '该点位已有室内防御，请先拆除或维护' };
  const def = INTERIOR_DEFENSES[kind];
  if (!canAfford(state.resources, def.cost)) return { ok: false, reason: '部署室内防线材料不足' };

  spendCost(state.resources, def.cost);
  slot.kind = kind;
  slot.level = 1;
  slot.hp = def.maxHp;
  slot.maxHp = def.maxHp;
  slot.cooldown = 0;
  slot.fatigue = 0;
  syncBlackoutFromLoad(state);
  pushLog(state, 'info', `在 0F 室内 ${slot.id} 部署完成：【${def.name}】`);
  return { ok: true };
}

export function upgradeInteriorDefense(state: GameState, slotId: string): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内升级室内防线' };
  const slot = (state.shelter.interiorDefenses ?? []).find((d) => d.id === slotId);
  if (!slot || !slot.kind) return { ok: false, reason: '该点位尚未布置室内防线' };
  const cur = slot.level ?? 1;
  if (cur >= 3) return { ok: false, reason: '该室内防线已升至满级 Lv.3' };
  const next = cur + 1;
  const def = INTERIOR_DEFENSES[slot.kind];
  const cost = getInteriorDefenseUpgradeCost(slot.kind, next);
  if (!canAfford(state.resources, cost)) {
    return { ok: false, reason: `升级室内防线 ${slot.id} Lv.${next} 材料不足` };
  }

  spendCost(state.resources, cost);
  const oldMax = slot.maxHp;
  const mult = INTERIOR_DEFENSE_LEVEL_MULTS[next] ?? 1;
  const newMax = Math.round(def.maxHp * mult);
  slot.level = next;
  slot.maxHp = newMax;
  slot.hp = Math.min(newMax, slot.hp + Math.max(0, newMax - oldMax));
  slot.fatigue = 0;
  syncBlackoutFromLoad(state);
  pushLog(
    state,
    'info',
    `🛡 0F 室内防线 ${slot.id}【${def.name}】升级至 Lv.${next}（战力与耐久 ${Math.round(mult * 100)}%）！`,
  );
  return { ok: true };
}

export function repairInteriorDefense(state: GameState, slotId: string): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内修缮室内防线' };
  const slot = (state.shelter.interiorDefenses ?? []).find((d) => d.id === slotId);
  if (!slot || !slot.kind) return { ok: false, reason: '该点位尚未布置室内防御' };
  if (slot.hp >= slot.maxHp && slot.fatigue < 1) return { ok: false, reason: '该室内防线耐久与状态已满' };

  if (slot.hp < slot.maxHp) {
    const repairCost: Partial<Resources> = { scrap: 6 };
    if (!canAfford(state.resources, repairCost)) return { ok: false, reason: '废料不足以修复防线（需废料6）' };
    spendCost(state.resources, repairCost);
    slot.hp = slot.maxHp;
  }
  slot.fatigue = 0;
  syncBlackoutFromLoad(state);
  pushLog(state, 'info', `已修缮校准 0F 室内防线 ${slot.id}【${INTERIOR_DEFENSES[slot.kind].name}】！`);
  return { ok: true };
}

export function dismantleInteriorDefense(state: GameState, slotId: string): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内操作' };
  const slot = (state.shelter.interiorDefenses ?? []).find((d) => d.id === slotId);
  if (!slot || !slot.kind) return { ok: false, reason: '该点位为空' };
  const def = INTERIOR_DEFENSES[slot.kind];
  if (def.cost.scrap) state.resources.scrap += Math.floor(def.cost.scrap * 0.5);
  if (def.cost.electronics) state.resources.electronics += Math.floor(def.cost.electronics * 0.5);

  const oldName = def.name;
  slot.kind = null;
  slot.level = 1;
  slot.hp = 0;
  slot.maxHp = 0;
  slot.cooldown = 0;
  slot.fatigue = 0;
  syncBlackoutFromLoad(state);
  pushLog(state, 'warn', `已拆除室内防线 ${slot.id}【${oldName}】，返还 50% 材料`);
  return { ok: true };
}

export function unlockDecor(state: GameState, id: DecorItemId): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内布置软装家具' };
  if (!state.shelter.decor) state.shelter.decor = createDefaultDecor();
  if (state.shelter.decor.unlocked[id]) return { ok: false, reason: '已布置该软装设施' };
  const def = DECOR_ITEMS[id];
  if (!canAfford(state.resources, def.cost)) return { ok: false, reason: '材料或金币不足以布置该软装' };

  spendCost(state.resources, def.cost);
  state.shelter.decor.unlocked[id] = true;
  pushLog(state, 'info', `🛋 避难所软装完工：【${def.name}】让安全屋更有家的温暖！`);
  return { ok: true };
}

export function setLightingTheme(state: GameState, theme: LightingTheme): ActionResult {
  if (!state.shelter.decor) state.shelter.decor = createDefaultDecor();
  state.shelter.decor.lightingTheme = theme;
  const label: Record<LightingTheme, string> = {
    tactical: '冷青战术照明',
    warm_home: '暖橘归家灯效',
    emerald_bio: '柔绿生态微光',
  };
  pushLog(state, 'info', `💡 已切换避难所室内灯光主题：【${label[theme]}】`);
  return { ok: true };
}

export function spawnRaiderRaidTest(state: GameState): ActionResult {
  state.phase = 'closed';
  state.phaseDuration = getClosedDuration(state.day);
  state.phaseTimer = state.phaseDuration;
  state.raiderRaidDay = state.day;
  state.activeModal = null;
  if (!state.shelter.outerGateBreached) {
    state.shelter.outerGateOpen = false;
  }
  if (!state.raiders) state.raiders = [];
  const mk = (kind: 'breacher' | 'rifleman', x: number) => ({
    id: state.nextEntityId++,
    kind,
    x,
    y: 0,
    vx: 0,
    hp: kind === 'breacher' ? 150 : 105,
    maxHp: kind === 'breacher' ? 150 : 105,
    fireCd: 0.6,
    hurtTimer: 0,
    animPhase: 0,
  });
  state.raiders.push(
    mk('breacher', -340),
    mk('breacher', -410),
    mk('rifleman', -470),
    mk('rifleman', -540),
  );
  state.audioQueue.push('alarm');
  pushLog(state, 'alert', '🏴‍☠️ 已触发测试掠夺者突袭：2名爆破手与2名持枪掠夺者正在攻向闸门！');
  return { ok: true };
}

export function setWeatherTest(state: GameState, kind: WeatherKind): ActionResult {
  if (!state.weather) state.weather = createDefaultWeather('clear');
  state.weather.kind = kind;
  state.weather.intensity = kind === 'clear' ? 0 : 0.95;
  state.weather.snowAccum =
    kind === 'blizzard' ? 0.85 : kind === 'storm' ? 0 : state.weather.snowAccum;
  if (kind === 'storm') {
    state.weather.lightningCooldown = 0.8;
  }
  pushLog(
    state,
    kind === 'clear' ? 'info' : 'warn',
    `${WEATHER_META[kind].icon} 已切换气象模拟：【${WEATHER_META[kind].label}】 — ${WEATHER_META[kind].desc}`,
  );
  return { ok: true };
}

export function triggerLightningNow(state: GameState, forceHitZombie = false): ActionResult {
  if (!state.weather) state.weather = createDefaultWeather('storm');
  state.weather.kind = 'storm';
  state.weather.intensity = Math.max(0.85, state.weather.intensity);
  const struckZombie = applyLightningStrike(state, forceHitZombie);
  if (!struckZombie) {
    pushLog(state, 'warn', '⚡ 窗外一道炸裂闪电劈过废墟！紧随其后的雷鸣震彻外墙！');
  }
  return { ok: true };
}

export function toggleRoomEnabled(state: GameState, slotId: string): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内操作' };
  const slot = state.shelter.slots.find((s) => s.id === slotId);
  if (!slot || !slot.room) return { ok: false, reason: '该槽位为空' };
  slot.enabled = !slot.enabled;
  syncBlackoutFromLoad(state);
  pushLog(state, 'info', `${slot.id}【${ROOMS[slot.room].name}】已${slot.enabled ? '通电开启' : '切断电源'}`);
  return { ok: true };
}

export function craftWeapon(state: GameState, weapon: BlueprintId): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内制造' };
  if (!hasActiveRoom(state, 'workshop')) return { ok: false, reason: '需在 B1 建造并启用【武器工坊】' };
  if (state.shelter.blackout) return { ok: false, reason: '基地停电中，工坊设备无法运行' };
  if (!state.tech.blueprints[weapon]) return { ok: false, reason: '请先在智脑解析该武器蓝图' };
  if (state.tech.craftedWeapons[weapon]) return { ok: false, reason: '已拥有该武器' };
  const def = BLUEPRINTS[weapon];
  if (!canAfford(state.resources, def.craftCost)) return { ok: false, reason: '制造材料不足' };

  spendCost(state.resources, def.craftCost);
  state.tech.craftedWeapons[weapon] = true;
  state.player.mag[weapon] = WEAPONS[weapon].magSize;
  state.player.weapon = weapon;
  pushLog(state, 'info', `武器工坊制造完成：【${WEAPONS[weapon].name}】已装备！`);
  return { ok: true };
}

export function craftSupplies(
  state: GameState,
  kind: 'ammo' | 'smoke' | 'barricade' | 'wire_trap' | 'electronics',
  trapSlotId?: string,
): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内制造' };
  const hasWorkshop = hasActiveRoom(state, 'workshop') && !state.shelter.blackout;

  if (kind === 'ammo') {
    const cost: Partial<Resources> = { scrap: 6 };
    if (!canAfford(state.resources, cost)) return { ok: false, reason: '混合废料不足（需 6）' };
    spendCost(state.resources, cost);
    const amount = hasWorkshop ? 18 : 10;
    state.resources.ammo += amount;
    pushLog(state, 'info', `合成了 ${amount} 发通用弹药`);
    return { ok: true };
  }

  if (kind === 'smoke') {
    if (!state.tech.skills.smoke) return { ok: false, reason: '需先解析【应急烟雾战术】技能' };
    const cost: Partial<Resources> = { scrap: 2 };
    if (!canAfford(state.resources, cost)) return { ok: false, reason: '废料不足（需 2）' };
    spendCost(state.resources, cost);
    state.player.smokeCount += 1;
    pushLog(state, 'info', '合成 1 枚应急烟雾弹');
    return { ok: true };
  }

  if (kind === 'electronics') {
    if (!hasActiveRoom(state, 'scrap_sorter') || state.shelter.blackout) {
      return { ok: false, reason: '需在 B1 启用【废料分拣台】且有电' };
    }
    const cost: Partial<Resources> = { scrap: 12 };
    if (!canAfford(state.resources, cost)) return { ok: false, reason: '混合废料不足（需 12）' };
    spendCost(state.resources, cost);
    state.resources.electronics += 2;
    pushLog(state, 'info', '废料分拣台提取出 2 份电子残骸');
    return { ok: true };
  }

  const slot =
    (trapSlotId ? state.shelter.traps.find((t) => t.id === trapSlotId) : undefined) ??
    state.shelter.traps.find((t) => t.kind === null || t.hp <= 0) ??
    state.shelter.traps[0];
  if (!slot) return { ok: false, reason: '无可用外围防线槽' };

  const cost: Partial<Resources> =
    kind === 'barricade' ? { scrap: 10 } : { scrap: 12, electronics: 1 };
  if (!canAfford(state.resources, cost)) return { ok: false, reason: '防御工事材料不足' };
  spendCost(state.resources, cost);
  slot.kind = kind;
  slot.maxHp = kind === 'barricade' ? 140 : 120;
  slot.hp = slot.maxHp;
  pushLog(state, 'info', `已在门外布置${kind === 'barricade' ? '加固拒马' : '铁丝捕兽陷阱'}`);
  return { ok: true };
}

export function buildTurret(state: GameState): ActionResult {
  if (state.shelter.turretBuilt || (state.shelter.turretLevel ?? 0) >= 1) {
    return { ok: false, reason: '0F 自动炮塔已部署' };
  }
  return upgradeDefense(state, 'turret');
}

export function upgradeDefense(state: GameState, id: DefenseUpgradeId): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内升级防线' };

  if (id === 'outer_gate') {
    const cur = state.shelter.outerGateLevel ?? 1;
    const def = DEFENSE_TIERS.outer_gate;
    if (cur >= def.maxLevel) return { ok: false, reason: '防爆外闸已升至满级' };
    const next = cur + 1;
    const cost = def.costs[next];
    if (!canAfford(state.resources, cost)) return { ok: false, reason: '升级防爆外闸所需材料不足' };
    spendCost(state.resources, cost);
    const oldMax = state.shelter.outerGateMaxHp;
    const newMax = def.maxHp[next];
    state.shelter.outerGateLevel = next;
    state.shelter.outerGateMaxHp = newMax;
    state.shelter.outerGateHp = Math.min(newMax, state.shelter.outerGateHp + Math.max(0, newMax - oldMax));
    state.shelter.outerGateBreached = false;
    pushLog(state, 'info', `防线升级完成：【${def.names[next]}】（耐久上限 ${newMax}）`);
    return { ok: true };
  }

  if (id === 'isolation_gate') {
    if (!state.tech.modules.turret_isolation) {
      return { ok: false, reason: '需先在智脑解锁【自动炮塔与隔离闸权限】' };
    }
    const cur = state.shelter.isolationGateLevel ?? 1;
    const def = DEFENSE_TIERS.isolation_gate;
    if (cur >= def.maxLevel) return { ok: false, reason: '内部隔离闸已升至满级' };
    const next = cur + 1;
    const cost = def.costs[next];
    if (!canAfford(state.resources, cost)) return { ok: false, reason: '升级隔离闸所需材料不足' };
    spendCost(state.resources, cost);
    const oldMax = state.shelter.isolationGateMaxHp;
    const newMax = def.maxHp[next];
    state.shelter.isolationGateLevel = next;
    state.shelter.isolationGateMaxHp = newMax;
    state.shelter.isolationGateHp = Math.min(newMax, state.shelter.isolationGateHp + Math.max(0, newMax - oldMax));
    pushLog(state, 'info', `防线升级完成：【${def.names[next]}】（耐久上限 ${newMax}）`);
    return { ok: true };
  }

  if (id === 'turret') {
    if (!state.tech.modules.turret_isolation) {
      return { ok: false, reason: '需先在智脑解锁炮塔权限模块' };
    }
    const cur = state.shelter.turretLevel ?? (state.shelter.turretBuilt ? 1 : 0);
    const def = DEFENSE_TIERS.turret;
    if (cur >= def.maxLevel) return { ok: false, reason: '0F 自动炮塔已升至满级' };
    const next = cur + 1;
    const cost = def.costs[next];
    if (!canAfford(state.resources, cost)) return { ok: false, reason: '材料不足（无法建造/升级 0F 自动炮塔）' };
    spendCost(state.resources, cost);
    state.shelter.turretLevel = next;
    state.shelter.turretBuilt = true;
    syncBlackoutFromLoad(state);
    pushLog(
      state,
      'info',
      next === 1
        ? '0F 自动机枪炮塔部署完毕，将消耗通用弹药自动截击外敌！'
        : `防线升级完成：【${def.names[next]}】（射程 ${def.range[next]} · 伤害 ${def.dmg[next]}）`,
    );
    return { ok: true };
  }

  if (id === 'shock_grid') {
    const cur = state.shelter.shockGridLevel ?? 0;
    const def = DEFENSE_TIERS.shock_grid;
    if (cur >= def.maxLevel) return { ok: false, reason: '门外高压电网已升至满级' };
    const next = cur + 1;
    const cost = def.costs[next];
    if (!canAfford(state.resources, cost)) return { ok: false, reason: '材料不足（无法部署/升级门外电网）' };
    spendCost(state.resources, cost);
    state.shelter.shockGridLevel = next;
    syncBlackoutFromLoad(state);
    pushLog(state, 'info', `外围防线部署完成：【${def.names[next]}】（通电自动电击门外丧尸）`);
    return { ok: true };
  }

  if (id === 'rooftop_laser') {
    if (!state.tech.modules.aerial_defense) {
      return { ok: false, reason: '需先在智脑解锁【房顶激光炮与无人机中枢】' };
    }
    const cur = state.shelter.rooftopLaserLevel ?? 0;
    const def = DEFENSE_TIERS.rooftop_laser;
    if (cur >= def.maxLevel) return { ok: false, reason: '房顶高能激光炮已升至满级' };
    const next = cur + 1;
    const cost = def.costs[next];
    if (!canAfford(state.resources, cost)) return { ok: false, reason: '材料不足（无法建造/升级房顶激光炮）' };
    spendCost(state.resources, cost);
    state.shelter.rooftopLaserLevel = next;
    syncBlackoutFromLoad(state);
    pushLog(state, 'info', `房顶火力上线：【${def.names[next]}】（无视护甲、无需弹药）`);
    return { ok: true };
  }

  // drone
  if (!state.tech.modules.aerial_defense) {
    return { ok: false, reason: '需先在智脑解锁【房顶激光炮与无人机中枢】' };
  }
  const cur = state.shelter.droneLevel ?? 0;
  const def = DEFENSE_TIERS.drone;
  if (cur >= def.maxLevel) return { ok: false, reason: '巡逻侦察攻击无人机已升至满级' };
  const next = cur + 1;
  const cost = def.costs[next];
  if (!canAfford(state.resources, cost)) return { ok: false, reason: '材料不足（无法建造/升级无人机）' };
  spendCost(state.resources, cost);
  state.shelter.droneLevel = next;
  if (next === 1) {
    state.shelter.drone = {
      x: WORLD.DRONE_BAY_X,
      y: WORLD.DRONE_BAY_Y,
      vx: 0,
      targetX: -240,
      fireCd: 0.2,
      scannedIds: [],
      active: true,
    };
  }
  syncBlackoutFromLoad(state);
  pushLog(state, 'info', `空中防线部署：【${def.names[next]}】（巡逻扫描标记 + 自主拦截）`);
  return { ok: true };
}

export function repairStructure(state: GameState, target: 'outer' | 'isolation' | string): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '请返回室内执行结构维修' };
  const m = computeShelterMetrics(state);
  const mult = 1 - m.repairDiscount;

  if (target === 'outer') {
    if (state.shelter.outerGateHp >= state.shelter.outerGateMaxHp && !state.shelter.outerGateBreached) {
      return { ok: false, reason: '防爆外闸耐久已满' };
    }
    const cost: Partial<Resources> = state.shelter.outerGateBreached ? { scrap: 14 } : { scrap: 8 };
    if (!canAfford(state.resources, cost, mult)) return { ok: false, reason: '废料不足以抢修外闸' };
    spendCost(state.resources, cost, mult);
    state.shelter.outerGateBreached = false;
    state.shelter.outerGateHp = Math.min(
      state.shelter.outerGateMaxHp,
      state.shelter.outerGateHp + 380,
    );
    pushLog(state, 'info', `抢修防爆外闸完成，当前耐久 ${Math.round(state.shelter.outerGateHp)}/${state.shelter.outerGateMaxHp}`);
    return { ok: true };
  }

  if (target === 'isolation') {
    if (!state.tech.modules.turret_isolation) return { ok: false, reason: '尚未安装内部隔离闸' };
    if (state.shelter.isolationGateHp >= state.shelter.isolationGateMaxHp) {
      return { ok: false, reason: '隔离闸耐久已满' };
    }
    const cost: Partial<Resources> = { scrap: 10 };
    if (!canAfford(state.resources, cost, mult)) return { ok: false, reason: '废料不足' };
    spendCost(state.resources, cost, mult);
    state.shelter.isolationGateHp = Math.min(
      state.shelter.isolationGateMaxHp,
      state.shelter.isolationGateHp + 480,
    );
    pushLog(state, 'info', `内部隔离闸修缮完成，耐久 ${Math.round(state.shelter.isolationGateHp)}/${state.shelter.isolationGateMaxHp}`);
    return { ok: true };
  }

  const trap = state.shelter.traps.find((t) => t.id === target);
  if (!trap || !trap.kind) return { ok: false, reason: '该位置尚未部署陷阱' };
  const cost: Partial<Resources> = { scrap: 5 };
  if (!canAfford(state.resources, cost, mult)) return { ok: false, reason: '废料不足' };
  spendCost(state.resources, cost, mult);
  trap.hp = trap.maxHp;
  pushLog(state, 'info', '外围防御工事已修复满血');
  return { ok: true };
}

export function toggleOuterGate(state: GameState): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '门外无法手动操作防爆门内部开关' };
  if (state.shelter.outerGateBreached) return { ok: false, reason: '外闸已破损卡死，请先抢修' };
  if (state.phase !== 'window') return { ok: false, reason: '当前为安全封闭期，外闸保持强制锁闭' };

  state.shelter.outerGateOpen = !state.shelter.outerGateOpen;
  if (!state.shelter.outerGateOpen) {
    ejectInteriorZombiesOnGateClose(state);
    const trappedInside = state.zombies.filter((z) => z.hp > 0 && z.x >= 0).length;
    state.audioQueue.push('gate_slam');
    if (trappedInside === 0) {
      state.audioQueue.push('gate_lock_safe');
      state.safeBannerTimer = 3.2;
      state.safeBannerText = '🛡 安全域已锁闭 · 外界威胁已隔绝（恒温供氧与防线在线）';
      pushLog(state, 'info', '防爆外闸已手动闭合，外部嘶吼瞬间被厚重金属门隔绝。');
    } else {
      state.audioQueue.push('alarm');
      state.safeBannerTimer = 0;
      pushLog(state, 'alert', `警告：防爆外闸已闭合，但仍有 ${trappedInside} 只丧尸被关在安全屋内！`);
    }
    state.cameraShake = Math.max(state.cameraShake ?? 0, 5.0);
    bankBagLoot(state);
  } else {
    state.audioQueue.push('window_open');
    pushLog(state, 'warn', '防爆外闸重新升起，注意探索窗口剩余时间！');
  }
  return { ok: true };
}

export function toggleIsolationGate(state: GameState): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在避难所内操作' };
  if (!state.tech.modules.turret_isolation) return { ok: false, reason: '需先在智脑解锁【自动炮塔与隔离闸权限】' };
  state.shelter.isolationGateOpen = !state.shelter.isolationGateOpen;
  if (!state.shelter.isolationGateOpen) {
    state.audioQueue.push('gate_slam');
    pushLog(state, 'warn', '0F 内部密封隔离闸已落下！左侧缓冲区已被完全隔离锁死。');
  } else {
    pushLog(state, 'info', '0F 内部密封隔离闸已开启。');
  }
  return { ok: true };
}

export function commitWindowEarly(state: GameState): ActionResult {
  if (state.phase !== 'window') return { ok: false, reason: '当前不在探索窗口期' };
  if (state.player.x < 0) return { ok: false, reason: '请先跑回避难所室内' };
  enterClosedPhase(state);
  return { ok: true };
}

export function restAtCot(state: GameState, startFastForward = false): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '必须在安全屋内休息' };
  state.player.stamina = state.player.maxStamina;
  state.player.stress = Math.max(0, state.player.stress - 25);
  if (startFastForward) {
    toggleFastForward(state, true);
  }
  pushLog(state, 'info', startFastForward ? '在休息床调整呼吸并开启 8x 时间推演。' : '小憩恢复体能与心理压力。');
  return { ok: true };
}

function isUndergroundFloorReachable(state: GameState, floor: UndergroundFloorId): boolean {
  if (state.shelter.unlockedFloors[floor]) return true;
  return (state.shelter.rockGrid ?? []).some((c) => c.floor === floor && c.state === 'dug');
}

function getNextFloor(
  state: GameState,
  current: FloorId,
  dir: 'up' | 'down',
): FloorId | null {
  const idx = FLOOR_ORDER.indexOf(current);
  if (idx < 0) return null;
  const nextIdx = dir === 'down' ? idx + 1 : idx - 1;
  if (nextIdx < 0 || nextIdx >= FLOOR_ORDER.length) return null;
  const target = FLOOR_ORDER[nextIdx];
  if (target !== '0F' && !isUndergroundFloorReachable(state, target)) return null;
  return target;
}

/**
 * Checks whether an underground rock column is physically walkable (excavated or elevator shaft).
 * Matches `bunkerScene.ts` rock rendering so the player can never clip through unexcavated granite/basalt.
 */
export function isRockColumnPassable(
  state: GameState,
  floor: UndergroundFloorId,
  col: number,
): boolean {
  const activeCols = getActiveRockCols(state);
  if (col < 0 || col >= activeCols) return false;
  if (col === WORLD.ELEVATOR_COL) return true;
  const rockGrid = state.shelter.rockGrid ?? [];
  const cell = rockGrid.find((c) => c.floor === floor && c.col === col);
  const cellState = cell?.state ?? (state.shelter.unlockedFloors[floor] ? 'dug' : 'solid');
  return cellState === 'dug';
}

/**
 * Computes the contiguous excavated horizontal walking range `[minX, maxX]` containing `curX`
 * on an underground floor, stopping flush against solid unexcavated mountain rock walls.
 */
export function computeWalkableUndergroundRange(
  state: GameState,
  floor: UndergroundFloorId,
  curX: number,
): { minX: number; maxX: number } {
  const activeCols = getActiveRockCols(state);
  const rawCol = Math.max(0, Math.min(activeCols - 1, Math.floor(curX / WORLD.ROCK_CELL_W)));
  const startCol = isRockColumnPassable(state, floor, rawCol) ? rawCol : WORLD.ELEVATOR_COL;

  let leftCol = startCol;
  while (leftCol > 0 && isRockColumnPassable(state, floor, leftCol - 1)) {
    leftCol--;
  }
  let rightCol = startCol;
  while (rightCol + 1 < activeCols && isRockColumnPassable(state, floor, rightCol + 1)) {
    rightCol++;
  }

  const margin = 22;
  const minX = Math.max(margin, leftCol * WORLD.ROCK_CELL_W + margin);
  const maxX = Math.min(
    activeCols * WORLD.ROCK_CELL_W - margin,
    (rightCol + 1) * WORLD.ROCK_CELL_W - margin,
  );
  return { minX, maxX: Math.max(minX, maxX) };
}

export function stepPlayerMovementAndLooting(
  state: GameState,
  dt: number,
  input: InputState,
): void {
  if (state.activeModal !== null || state.player.hp <= 0) {
    state.player.vx = 0;
    return;
  }
  if (state.victory.achieved && !state.victory.continuingEndless) {
    state.player.vx = 0;
    return;
  }

  // Smooth elevator vertical transit
  if (state.player.elevatorTarget !== null) {
    const startY = WORLD.FLOOR_Y[state.player.floor];
    const endY = WORLD.FLOOR_Y[state.player.elevatorTarget];
    state.player.elevatorProgress += dt / TIMING.ELEVATOR_TRAVEL_SEC;
    state.player.x += (WORLD.ELEVATOR_CENTER_X - state.player.x) * Math.min(1, dt * 12);
    state.player.vx = 0;
    const t = Math.min(1, state.player.elevatorProgress);
    state.player.y = startY + (endY - startY) * t;
    if (t >= 1) {
      state.player.floor = state.player.elevatorTarget;
      state.player.y = endY;
      state.player.elevatorTarget = null;
      state.player.elevatorProgress = 0;
    }
    return;
  }

  // Initiate elevator move if inside shaft
  if (
    state.player.x >= WORLD.ELEVATOR_MIN_X &&
    state.player.x <= WORLD.ELEVATOR_MAX_X &&
    (input.up || input.down)
  ) {
    const target = getNextFloor(state, state.player.floor, input.down ? 'down' : 'up');
    if (target) {
      state.player.elevatorTarget = target;
      state.player.elevatorProgress = 0;
      return;
    }
  }

  // Horizontal movement & stamina
  const moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const wKind = state.weather?.kind ?? 'clear';
  const extMoveMult = state.player.x < 0 ? WEATHER_META[wKind].exteriorMoveMult : 1.0;
  const sprinting = input.sprint && moveDir !== 0 && state.player.stamina > 5;
  const speed = (sprinting ? 355 : 230) * extMoveMult;
  const shockMult = state.player.neuralShockDays > 0 ? 1.25 : 1;
  const weatherStamMult = state.player.x < 0 && wKind !== 'clear' ? 1.15 : 1.0;

  if (sprinting) {
    state.player.stamina = Math.max(0, state.player.stamina - 22 * shockMult * weatherStamMult * dt);
  } else {
    const rec = state.tech.skills.stamina ? 26 : 18;
    state.player.stamina = Math.min(state.player.maxStamina, state.player.stamina + rec * dt);
  }

  if (moveDir !== 0) {
    state.player.facing = moveDir > 0 ? 1 : -1;
    state.player.vx = moveDir * speed;
  } else {
    state.player.vx *= Math.exp(-18 * dt);
    if (Math.abs(state.player.vx) < 2) state.player.vx = 0;
  }

  const rawNextX = state.player.x + state.player.vx * dt;
  let nextX = rawNextX;

  // Floor boundaries, physical door collisions & solid unexcavated mountain rock walls
  if (state.player.floor === '0F') {
    const gatePassable = state.shelter.outerGateOpen || state.shelter.outerGateBreached;
    if (!gatePassable) {
      if (state.player.x < WORLD.OUTER_GATE_X && nextX > WORLD.OUTER_GATE_X - 18) {
        nextX = WORLD.OUTER_GATE_X - 18;
      } else if (state.player.x >= WORLD.OUTER_GATE_X && nextX < WORLD.OUTER_GATE_X + 18) {
        nextX = WORLD.OUTER_GATE_X + 18;
      }
    }
    if (!state.shelter.isolationGateOpen) {
      if (state.player.x < WORLD.ISOLATION_GATE_X && nextX > WORLD.ISOLATION_GATE_X - 18) {
        nextX = WORLD.ISOLATION_GATE_X - 18;
      } else if (state.player.x >= WORLD.ISOLATION_GATE_X && nextX < WORLD.ISOLATION_GATE_X + 18) {
        nextX = WORLD.ISOLATION_GATE_X + 18;
      }
    }
    nextX = Math.max(WORLD.EXTERIOR_MIN_X + 24, Math.min(WORLD.SHELTER_MAX_X - 24, nextX));
  } else {
    const { minX, maxX } = computeWalkableUndergroundRange(state, state.player.floor, state.player.x);
    nextX = Math.max(minX, Math.min(maxX, nextX));
  }

  // Stop velocity cleanly if blocked by a closed gate, bulkhead, or unexcavated granite face
  if (Math.abs(nextX - rawNextX) > 0.01) {
    state.player.vx = 0;
  }

  state.player.x = nextX;
  state.player.y = WORLD.FLOOR_Y[state.player.floor];
  if (Math.abs(state.player.vx) > 10) {
    const strideDir = Math.sign(state.player.vx) === state.player.facing ? 1 : -1;
    const strideRate = (Math.abs(state.player.vx) / 230) * 8.4;
    state.player.animPhase = (state.player.animPhase ?? 0) + strideDir * strideRate * dt;
  }

  // Disinfection airlock & auto loot banking on entry
  if (state.player.floor === '0F' && state.player.x > 16) {
    bankBagLoot(state);
    if (
      Math.abs(state.player.x - WORLD.AIRLOCK_X) <= 35 &&
      state.phase === 'window' &&
      state.player.lastAirlockWindow !== state.day
    ) {
      state.player.lastAirlockWindow = state.day;
      state.player.airlockTimer = TIMING.AIRLOCK_DURATION_SEC;
      state.player.stress = Math.max(0, state.player.stress - 14);
      pushLog(state, 'info', '经过消毒缓冲舱：喷雾已清除外部污染，心率回落。');
    }
  }

  if (state.player.airlockTimer > 0) {
    state.player.airlockTimer = Math.max(0, state.player.airlockTimer - dt);
  }

  // Exterior loot node channeling with E
  const metrics = computeShelterMetrics(state);
  for (const node of state.lootNodes) {
    if (
      state.player.floor === '0F' &&
      input.interact &&
      !node.lootedThisWindow &&
      Math.abs(state.player.x - node.x) <= 68
    ) {
      node.progress += dt / TIMING.LOOT_CHANNEL_SEC;
      if (node.progress >= 1) {
        node.progress = 1;
        node.lootedThisWindow = true;
        const gains: string[] = [];
        for (const [k, v] of Object.entries(node.table) as [ResourceKey, number][]) {
          const amount = k === 'scrap' ? Math.round(v * metrics.scrapBonus) : v;
          state.bag[k] += amount;
          gains.push(`${k}+${amount}`);
        }
        state.floatingTexts.push({
          x: node.x,
          y: -75,
          text: `搜刮成功 (${gains.join(' ')})`,
          color: '#34d399',
          ttl: 1.8,
        });
        pushLog(state, 'info', `搜刮【${node.label}】装入背包：${gains.join('、')}`);
      }
    } else if (!node.lootedThisWindow) {
      node.progress = 0;
    }
  }
}

export function rideElevatorToFloor(state: GameState, targetFloor: FloorId): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '请先进入避难所后再操作电梯' };
  if (targetFloor !== '0F') {
    const floorDug = (state.shelter.rockGrid ?? []).some((c) => c.floor === targetFloor && c.state === 'dug');
    if (!state.shelter.unlockedFloors[targetFloor] && !floorDug) {
      return { ok: false, reason: `${targetFloor} 层尚未掘进解锁，无法直达` };
    }
  }
  if (state.player.floor === targetFloor && state.player.elevatorTarget === null) {
    return { ok: false, reason: `当前已在 ${targetFloor} 层` };
  }
  state.player.x = WORLD.ELEVATOR_CENTER_X;
  state.player.vx = 0;
  state.player.elevatorTarget = targetFloor;
  state.player.elevatorProgress = 0;
  pushLog(state, 'info', `升降梯已接管前往 ${targetFloor} 层。`);
  return { ok: true };
}

export function useAirlockDisinfect(state: GameState): ActionResult {
  if (state.player.x < 0) return { ok: false, reason: '请先进入避难所内再启动消毒缓冲舱' };
  if (state.shelter.blackout) return { ok: false, reason: '当前处于停电状态，消毒喷淋泵离线' };
  state.player.airlockTimer = TIMING.AIRLOCK_DURATION_SEC;
  if (state.player.lastAirlockWindow !== state.day) {
    state.player.lastAirlockWindow = state.day;
    state.player.stress = Math.max(0, state.player.stress - 18);
    pushLog(state, 'info', '手动开启消毒缓冲喷淋：外部尘埃与污染残留已清除，心率平稳回落。');
  } else {
    pushLog(state, 'info', '启动高压风淋二次消杀。');
  }
  return { ok: true };
}
