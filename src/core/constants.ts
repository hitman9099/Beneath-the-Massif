import type {
  AchievementId,
  BlueprintId,
  DecorItemId,
  DefenseFatigueKey,
  FloorId,
  InteriorDefenseKind,
  ModuleId,
  MountainId,
  Resources,
  RoomType,
  SkillId,
  UndergroundFloorId,
  WeaponId,
  WeatherKind,
  ZombieTier,
} from './types';

export const UNDERGROUND_FLOORS: readonly UndergroundFloorId[] = ['B1', 'B2', 'B3', 'B4', 'B5'] as const;
export const ALL_UNDERGROUND_FLOORS: readonly UndergroundFloorId[] = [
  'B1',
  'B2',
  'B3',
  'B4',
  'B5',
  'B6',
  'B7',
] as const;

export const SAVE_VERSION = 1;
export const STORAGE_KEY = 'mountain_fortress_save_v1';

export const WORLD = {
  EXTERIOR_MIN_X: -2400,
  SHELTER_MAX_X: 1200,
  OUTER_GATE_X: 0,
  LASER_X: 68,
  LASER_Y: -206,
  TURRET_X: 90,
  AIRLOCK_X: 180,
  DRONE_BAY_X: 240,
  DRONE_BAY_Y: -202,
  ISOLATION_GATE_X: 360,
  ELEVATOR_MIN_X: 420,
  ELEVATOR_MAX_X: 500,
  ELEVATOR_CENTER_X: 460,
  MONITOR_X: 620,
  BRAIN_X: 800,
  COT_X: 980,
  TRAP_XS: [-120, -60] as const,
  INTERIOR_DEFENSE_XS: [140, 290, 560, 740] as const,
  SLOT_XS: [150, 310, 650, 890] as const,
  ROCK_COLS: 15,
  ROCK_CELL_W: 80,
  ELEVATOR_COL: 5,
  FLOOR_Y: {
    '0F': 0,
    B1: 200,
    B2: 400,
    B3: 600,
    B4: 800,
    B5: 1000,
    B6: 1200,
    B7: 1400,
  } satisfies Record<FloorId, number>,
  FLOOR_HEIGHT: 180,
  ZOOM_MIN: 0.42,
  ZOOM_MAX: 1.35,
  ZOOM_DEFAULT: 1.0,
} as const;

export const TIMING = {
  PREP_DURATION: 60,
  CLOSED_DEFAULT: 120,
  CLOSED_DAY3: 135,
  CLOSED_DAY5: 150,
  FAST_FORWARD_SCALE: 8,
  FAST_FORWARD_INTERRUPT_SEC: 15,
  WINDOW_WARN_SEC: 15,
  MAX_DT: 0.05,
  ELEVATOR_TRAVEL_SEC: 1.0,
  LOOT_CHANNEL_SEC: 1.5,
  AIRLOCK_DURATION_SEC: 1.2,
} as const;

export function getWindowDuration(day: number): number {
  if (day <= 1) return 210;
  if (day <= 4) return 180;
  return 150;
}

export function getClosedDuration(day: number): number {
  if (day === 3) return TIMING.CLOSED_DAY3;
  if (day >= 5) return TIMING.CLOSED_DAY5;
  return TIMING.CLOSED_DEFAULT;
}

export const BASE_SHELTER_POWER_W = 30;
export const BASE_SHELTER_VENT = 30;
export const SURVIVOR_DAILY_FOOD = 2;
export const SURVIVOR_DAILY_WATER = 2;
export const SURVIVOR_EXTRA_FOOD = 1;
export const SURVIVOR_EXTRA_WATER = 1;
export const TURRET_POWER_W = 10;

export const ROOM_FATIGUE_CLOSED_PER_SEC = 0.38;
export const ROOM_FATIGUE_WINDOW_PER_SEC = 0.06;
export const DEFENSE_FATIGUE_PASSIVE_PER_SEC = 0.08;
export const DEFENSE_FATIGUE_PER_SHOT: Record<DefenseFatigueKey, number> = {
  turret: 1.4,
  shock_grid: 2.2,
  rooftop_laser: 3.4,
  drone: 1.6,
};
export const MANUAL_MAINTAIN_STAMINA = 8;

export const ROOM_DOMAIN: Record<RoomType, 'farming' | 'power' | 'engineering'> = {
  hydroponics: 'farming',
  mushroom: 'farming',
  aquaculture: 'farming',
  water_purifier: 'farming',
  generator: 'power',
  geothermal_reactor: 'power',
  battery: 'power',
  super_capacitor: 'power',
  air_filter: 'power',
  rad_scrubber: 'power',
  warehouse: 'engineering',
  scrap_sorter: 'engineering',
  workshop: 'engineering',
  living_pod: 'engineering',
  lounge: 'engineering',
  med_bay: 'engineering',
  brain_cluster: 'engineering',
  armory_vault: 'engineering',
};

export const MOUNTAIN_MIGRATION_COST: Partial<Resources> = {
  scrap: 150,
  electronics: 30,
  core: 10,
  rarePart: 5,
};

export const BASE_STORAGE_CAPS: Resources = {
  food: 120,
  water: 120,
  scrap: 2400,
  electronics: 800,
  core: 300,
  rarePart: 200,
  gold: 9999,
  ammo: 800,
};

export interface WeaponDef {
  id: WeaponId;
  name: string;
  damage: number;
  pellets: number;
  spreadRad: number;
  fireInterval: number;
  reloadTime: number;
  magSize: number;
  ammoPerShot: number;
  projectileSpeed: number;
  knockback: number;
  pierceArmor: boolean;
  pierceIsolation: boolean;
  noiseRadius: number;
  headshotMult: number;
  color: string;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  pistol: {
    id: 'pistol',
    name: '旧式手枪',
    damage: 26,
    pellets: 1,
    spreadRad: 0.04,
    fireInterval: 0.34,
    reloadTime: 1.35,
    magSize: 12,
    ammoPerShot: 1,
    projectileSpeed: 980,
    knockback: 28,
    pierceArmor: false,
    pierceIsolation: false,
    noiseRadius: 560,
    headshotMult: 1.6,
    color: '#fbbf24',
  },
  crossbow: {
    id: 'crossbow',
    name: '静音连发弩',
    damage: 42,
    pellets: 1,
    spreadRad: 0.015,
    fireInterval: 0.42,
    reloadTime: 1.5,
    magSize: 8,
    ammoPerShot: 1,
    projectileSpeed: 1080,
    knockback: 22,
    pierceArmor: false,
    pierceIsolation: false,
    noiseRadius: 110,
    headshotMult: 2.3,
    color: '#34d399',
  },
  shotgun: {
    id: 'shotgun',
    name: '泵动霰弹枪',
    damage: 18,
    pellets: 5,
    spreadRad: 0.22,
    fireInterval: 0.72,
    reloadTime: 1.9,
    magSize: 6,
    ammoPerShot: 2,
    projectileSpeed: 880,
    knockback: 95,
    pierceArmor: false,
    pierceIsolation: false,
    noiseRadius: 850,
    headshotMult: 1.4,
    color: '#fb923c',
  },
  pulse: {
    id: 'pulse',
    name: '穿甲脉冲步枪',
    damage: 38,
    pellets: 1,
    spreadRad: 0.02,
    fireInterval: 0.16,
    reloadTime: 1.4,
    magSize: 24,
    ammoPerShot: 1,
    projectileSpeed: 1380,
    knockback: 36,
    pierceArmor: true,
    pierceIsolation: true,
    noiseRadius: 480,
    headshotMult: 1.8,
    color: '#38bdf8',
  },
  railgun: {
    id: 'railgun',
    name: '电磁穿透轨道炮',
    damage: 145,
    pellets: 1,
    spreadRad: 0.008,
    fireInterval: 0.95,
    reloadTime: 2.1,
    magSize: 5,
    ammoPerShot: 3,
    projectileSpeed: 2100,
    knockback: 110,
    pierceArmor: true,
    pierceIsolation: true,
    noiseRadius: 720,
    headshotMult: 2.0,
    color: '#e879f9',
  },
};

export const SKILLS: Record<
  SkillId,
  { id: SkillId; name: string; desc: string; cost: Partial<Resources> }
> = {
  stamina: {
    id: 'stamina',
    name: '耐力强化',
    desc: '体力上限 +40%，冲刺恢复加快',
    cost: { scrap: 12, core: 2 },
  },
  regen: {
    id: 'regen',
    name: '伤口自愈',
    desc: '安全封闭期内缓慢恢复生命值',
    cost: { scrap: 16, core: 3 },
  },
  fast_reload: {
    id: 'fast_reload',
    name: '快速换弹',
    desc: '所有武器换弹耗时减少 35%',
    cost: { scrap: 18, core: 3 },
  },
  heavy_shove: {
    id: 'heavy_shove',
    name: '重击退精通',
    desc: 'Space 近战击退距离 +50% 并附带短暂眩晕',
    cost: { scrap: 20, core: 4 },
  },
  smoke: {
    id: 'smoke',
    name: '应急烟雾战术',
    desc: '解锁 Q 键烟雾弹掩护，大幅削弱周围丧尸追击',
    cost: { scrap: 22, core: 4 },
  },
  weak_point: {
    id: 'weak_point',
    name: '高阶弱点解析',
    desc: '显示高阶丧尸头部弱点框，弱点伤害 +45%',
    cost: { scrap: 28, core: 6 },
  },
};

export const BLUEPRINTS: Record<
  BlueprintId,
  {
    id: BlueprintId;
    name: string;
    desc: string;
    unlockCost: Partial<Resources>;
    craftCost: Partial<Resources>;
  }
> = {
  crossbow: {
    id: 'crossbow',
    name: '连发弩蓝图',
    desc: '静音高爆头率，40% 概率击杀回收弹药',
    unlockCost: { rarePart: 1, gold: 20 },
    craftCost: { scrap: 18, electronics: 2 },
  },
  shotgun: {
    id: 'shotgun',
    name: '泵动霰弹枪蓝图',
    desc: '5 弹丸扇形破冲锋，极强近距离击退',
    unlockCost: { rarePart: 2, gold: 35 },
    craftCost: { scrap: 28, electronics: 4 },
  },
  pulse: {
    id: 'pulse',
    name: '穿甲脉冲步枪蓝图',
    desc: '无视重甲减伤，唯一可穿透闭合隔离闸射击孔的武器',
    unlockCost: { rarePart: 4, gold: 60 },
    craftCost: { scrap: 40, electronics: 10, core: 4 },
  },
  railgun: {
    id: 'railgun',
    name: '电磁穿透轨道炮蓝图',
    desc: '发射贯穿整条防线的超高能电磁弹丸，穿透多名重甲丧尸与掠夺者并可隔隔离闸射击',
    unlockCost: { rarePart: 6, core: 8, gold: 180 },
    craftCost: { scrap: 65, electronics: 16, rarePart: 4, core: 4 },
  },
};

export const MODULES: Record<
  ModuleId,
  { id: ModuleId; name: string; desc: string; cost: Partial<Resources> }
> = {
  b1_excavation: {
    id: 'b1_excavation',
    name: 'B1 生产层掘进权限',
    desc: '解锁向下挖掘 B1 层（仓储/净水/分拣/工坊）',
    cost: { scrap: 18, electronics: 2 },
  },
  turret_isolation: {
    id: 'turret_isolation',
    name: '自动炮塔与隔离闸权限',
    desc: '解锁 0F 自动机枪炮塔与 0F 内部密封隔离闸',
    cost: { scrap: 28, electronics: 5 },
  },
  b2_excavation: {
    id: 'b2_excavation',
    name: 'B2 生存能源层权限',
    desc: '解锁挖掘 B2 生存层（水培/发电/储能/空气过滤）',
    cost: { scrap: 34, electronics: 6 },
  },
  b3_excavation: {
    id: 'b3_excavation',
    name: 'B3 生活休息层掘进权限',
    desc: '解锁挖掘 B3 生活休息层（休眠舱/休闲室/生态养殖，需先掘进 B2）',
    cost: { scrap: 46, electronics: 10, core: 2 },
  },
  b4_excavation: {
    id: 'b4_excavation',
    name: 'B4 核心能源机房权限',
    desc: '解锁挖掘 B4 核心机房（地热反应堆/超容阵列/防辐射新风，需先掘进 B3）',
    cost: { scrap: 64, electronics: 14, core: 3 },
  },
  b5_excavation: {
    id: 'b5_excavation',
    name: 'B5 深层医疗科研权限',
    desc: '解锁挖掘 B5 最深层堡垒（医疗隔离舱/智脑阵列/战备军械库，需先掘进 B4）',
    cost: { scrap: 84, electronics: 18, core: 4, rarePart: 2 },
  },
  aerial_defense: {
    id: 'aerial_defense',
    name: '房顶激光炮与无人机中枢',
    desc: '解锁房顶高能激光炮与自主侦察攻击无人机（消耗电力，无需弹药）',
    cost: { scrap: 34, electronics: 8, core: 2 },
  },
  mountain_vein: {
    id: 'mountain_vein',
    name: '深山岩脉勘探模块',
    desc: '打通向深山花岗岩主堡垒迁移的横向勘探通道',
    cost: { scrap: 60, electronics: 14, rarePart: 3 },
  },
  quantum_shield: {
    id: 'quantum_shield',
    name: '量子力场护盾发生器',
    desc: '全门防御受击减伤 -25%，封闭期内缓慢自动恢复外闸与隔离闸护盾耐久（+4 HP/s）',
    cost: { scrap: 75, electronics: 18, core: 6, rarePart: 4 },
  },
  orbital_relay: {
    id: 'orbital_relay',
    name: '轨道微脉冲火力中继',
    desc: '全基地自动化炮塔、房顶激光炮、无人机与室内哨塔火力伤害 +35%',
    cost: { scrap: 85, electronics: 22, core: 8, rarePart: 5 },
  },
};

export interface InteriorDefenseDef {
  id: InteriorDefenseKind;
  name: string;
  desc: string;
  cost: Partial<Resources>;
  powerW: number;
  maxHp: number;
  range: number;
  cd: number;
  dmg: number;
}

export const INTERIOR_DEFENSES: Record<InteriorDefenseKind, InteriorDefenseDef> = {
  auto_sentry: {
    id: 'auto_sentry',
    name: '室内脉冲自动哨塔',
    desc: '自动点射闯入 0F 室内的丧尸与掠夺者（射程 320px，耗电 8W）',
    cost: { scrap: 24, electronics: 6 },
    powerW: 8,
    maxHp: 220,
    range: 320,
    cd: 0.45,
    dmg: 26,
  },
  laser_tripwire: {
    id: 'laser_tripwire',
    name: '室内高能激光绊雷',
    desc: '高伤灼烧并定身越过点位的入侵目标（耗电 4W）',
    cost: { scrap: 18, electronics: 5 },
    powerW: 4,
    maxHp: 180,
    range: 36,
    cd: 1.4,
    dmg: 48,
  },
  tesla_coil: {
    id: 'tesla_coil',
    name: '室内高压电弧塔',
    desc: '同时电击附近至多 3 名室内入侵者（范围 155px，耗电 10W）',
    cost: { scrap: 28, electronics: 8, core: 1 },
    powerW: 10,
    maxHp: 240,
    range: 155,
    cd: 0.9,
    dmg: 22,
  },
  steel_barricade: {
    id: 'steel_barricade',
    name: '室内液压防暴拒马',
    desc: '零功耗硬阻隔室内通道，强行挡住入侵敌人推进（耐久 420）',
    cost: { scrap: 20 },
    powerW: 0,
    maxHp: 420,
    range: 28,
    cd: 0,
    dmg: 0,
  },
};

export const DECOR_ITEMS: Record<
  DecorItemId,
  { id: DecorItemId; name: string; desc: string; cost: Partial<Resources> }
> = {
  warm_rugs: {
    id: 'warm_rugs',
    name: '双层防潮暖绒地毯',
    desc: '铺设于生活与指挥通道，室内精神压力恢复速度 +25%',
    cost: { scrap: 16, gold: 40 },
  },
  aquarium_wall: {
    id: 'aquarium_wall',
    name: '恒温微光生态鱼缸墙',
    desc: '观赏鱼群与柔和蓝绿光景，室内精神压力恢复速度 +35%',
    cost: { scrap: 26, electronics: 6, gold: 60 },
  },
  coffee_bar: {
    id: 'coffee_bar',
    name: '热饮补给咖啡吧台',
    desc: '提供热饮提神，亲自检修维护设备所需体力消耗 -3',
    cost: { scrap: 20, electronics: 4, gold: 50 },
  },
  bookshelf_lounge: {
    id: 'bookshelf_lounge',
    name: '实木书柜与黑胶留声机',
    desc: '室内精神压力恢复 +30%，且已救遇难者自动维护效率 +15%',
    cost: { scrap: 22, gold: 70 },
  },
};

export interface WeatherMetaDef {
  id: WeatherKind;
  label: string;
  icon: string;
  desc: string;
  exteriorMoveMult: number;
  exteriorStressMult: number;
  indoorComfortMult: number;
}

export const WEATHER_META: Record<WeatherKind, WeatherMetaDef> = {
  clear: {
    id: 'clear',
    label: '晴朗',
    icon: '☀',
    desc: '能见度稳定，室外行动无减速影响',
    exteriorMoveMult: 1.0,
    exteriorStressMult: 1.0,
    indoorComfortMult: 1.0,
  },
  storm: {
    id: 'storm',
    label: '暴雨雷电',
    icon: '⛈',
    desc: '外围暴雨交加并伴随闪电落雷（室外移速 -8%），关门居家更显温暖安稳（+20% 舒缓）',
    exteriorMoveMult: 0.92,
    exteriorStressMult: 1.15,
    indoorComfortMult: 1.2,
  },
  blizzard: {
    id: 'blizzard',
    label: '极寒暴雪',
    icon: '❄',
    desc: '屋外暴风雪与积雪蔓延（室外移速 -18%、压力增长 +25%），恒温安全屋内减压 +25%',
    exteriorMoveMult: 0.82,
    exteriorStressMult: 1.25,
    indoorComfortMult: 1.25,
  },
};

export interface RoomDef {
  id: RoomType;
  floor: UndergroundFloorId;
  name: string;
  desc: string;
  cost: Partial<Resources>;
  powerW: number; // positive = consumes, negative = generates
  vent: number;   // positive = consumes, negative = provides
  waterPerDay: number;
  foodPerDay: number;
  batteryWh: number;
}

export const ROOMS: Record<RoomType, RoomDef> = {
  warehouse: {
    id: 'warehouse',
    floor: 'B1',
    name: '分类大仓库',
    desc: '全物资上限 +60%，可视化精细库存预警',
    cost: { scrap: 16 },
    powerW: 5,
    vent: 2,
    waterPerDay: 0,
    foodPerDay: 0,
    batteryWh: 0,
  },
  water_purifier: {
    id: 'water_purifier',
    floor: 'B1',
    name: '净水循环室',
    desc: '每封闭周期产出 +3 净水，耗电 15W',
    cost: { scrap: 22, electronics: 4 },
    powerW: 15,
    vent: 4,
    waterPerDay: 3,
    foodPerDay: 0,
    batteryWh: 0,
  },
  scrap_sorter: {
    id: 'scrap_sorter',
    floor: 'B1',
    name: '废料分拣台',
    desc: '拆解效率 +25%，可将废料转化为电子残骸或弹药',
    cost: { scrap: 18, electronics: 3 },
    powerW: 10,
    vent: 4,
    waterPerDay: 0,
    foodPerDay: 0,
    batteryWh: 0,
  },
  workshop: {
    id: 'workshop',
    floor: 'B1',
    name: '武器工坊与维修台',
    desc: '制造蓝图武器/弹药/陷阱，修墙材料消耗 -30%',
    cost: { scrap: 20, electronics: 4 },
    powerW: 12,
    vent: 6,
    waterPerDay: 0,
    foodPerDay: 0,
    batteryWh: 0,
  },
  hydroponics: {
    id: 'hydroponics',
    floor: 'B2',
    name: '水培种植舱',
    desc: '每周期产出 +4 食物，消耗 1 净水与 25W 电力，缓解压力',
    cost: { scrap: 24, electronics: 5 },
    powerW: 25,
    vent: 8,
    waterPerDay: -1,
    foodPerDay: 4,
    batteryWh: 0,
  },
  mushroom: {
    id: 'mushroom',
    floor: 'B2',
    name: '食用菌培育室',
    desc: '无需净水稳定产出 +2 食物，仅耗 10W 电力',
    cost: { scrap: 16, electronics: 2 },
    powerW: 10,
    vent: 4,
    waterPerDay: 0,
    foodPerDay: 2,
    batteryWh: 0,
  },
  generator: {
    id: 'generator',
    floor: 'B2',
    name: '发电机组',
    desc: '建成后持续提供 +60W 电力上限（无需持续燃料）',
    cost: { scrap: 28, electronics: 6 },
    powerW: -60,
    vent: 12,
    waterPerDay: 0,
    foodPerDay: 0,
    batteryWh: 0,
  },
  battery: {
    id: 'battery',
    floor: 'B2',
    name: '储能电池组',
    desc: '增加 +120 Wh 储能缓冲，过载时防止瞬间停电',
    cost: { scrap: 18, electronics: 6 },
    powerW: 2,
    vent: 2,
    waterPerDay: 0,
    foodPerDay: 0,
    batteryWh: 120,
  },
  air_filter: {
    id: 'air_filter',
    floor: 'B2',
    name: '空气过滤核心',
    desc: '提供 +60 通风容量，维持地下高含氧环境',
    cost: { scrap: 20, electronics: 5 },
    powerW: 12,
    vent: -60,
    waterPerDay: 0,
    foodPerDay: 0,
    batteryWh: 0,
  },
  living_pod: {
    id: 'living_pod',
    floor: 'B3',
    name: '独立休眠舱',
    desc: '每周期稳定恢复精神压力，生命上限 +15',
    cost: { scrap: 26, electronics: 6 },
    powerW: 8,
    vent: 4,
    waterPerDay: 0,
    foodPerDay: 0,
    batteryWh: 0,
  },
  lounge: {
    id: 'lounge',
    floor: 'B3',
    name: '恒温休闲室',
    desc: '柔光恒温生活空间，持续舒缓高压紧张情绪',
    cost: { scrap: 24, electronics: 5 },
    powerW: 6,
    vent: 4,
    waterPerDay: 0,
    foodPerDay: 0,
    batteryWh: 0,
  },
  aquaculture: {
    id: 'aquaculture',
    floor: 'B3',
    name: '生态循环养殖箱',
    desc: '封闭鱼菜共生系统，每周期产出 +3 食物 与 +1 净水',
    cost: { scrap: 32, electronics: 8, rarePart: 1 },
    powerW: 14,
    vent: 6,
    waterPerDay: 1,
    foodPerDay: 3,
    batteryWh: 0,
  },
  geothermal_reactor: {
    id: 'geothermal_reactor',
    floor: 'B4',
    name: '地热核心机组',
    desc: '深层地热涡轮持续供给 +140W 超充电力',
    cost: { scrap: 48, electronics: 12, core: 2 },
    powerW: -140,
    vent: 10,
    waterPerDay: 0,
    foodPerDay: 0,
    batteryWh: 0,
  },
  super_capacitor: {
    id: 'super_capacitor',
    floor: 'B4',
    name: '超容能源阵列',
    desc: '扩充 +360 Wh 高密储能电容，极大提升供电冗余',
    cost: { scrap: 36, electronics: 12, core: 1 },
    powerW: 4,
    vent: 4,
    waterPerDay: 0,
    foodPerDay: 0,
    batteryWh: 360,
  },
  rad_scrubber: {
    id: 'rad_scrubber',
    floor: 'B4',
    name: '防辐射空气净化塔',
    desc: '深层正压滤清塔，提供 +120 通风容量',
    cost: { scrap: 34, electronics: 10 },
    powerW: 16,
    vent: -120,
    waterPerDay: 0,
    foodPerDay: 0,
    batteryWh: 0,
  },
  med_bay: {
    id: 'med_bay',
    floor: 'B5',
    name: '深层医疗隔离舱',
    desc: '封闭期自动治疗伤势（+5 HP/s）并清除神经震荡状态',
    cost: { scrap: 42, electronics: 14, core: 2 },
    powerW: 16,
    vent: 6,
    waterPerDay: 0,
    foodPerDay: 0,
    batteryWh: 0,
  },
  brain_cluster: {
    id: 'brain_cluster',
    floor: 'B5',
    name: '高级智脑算力阵列',
    desc: '自动剖析残骸数据流，每日析出 +12 废料、+3 电子、+1 晶核',
    cost: { scrap: 50, electronics: 16, core: 3, rarePart: 1 },
    powerW: 22,
    vent: 10,
    waterPerDay: 0,
    foodPerDay: 0,
    batteryWh: 0,
  },
  armory_vault: {
    id: 'armory_vault',
    floor: 'B5',
    name: '战备重型军械库',
    desc: '全物资上限 +80%，每日自动压装 +18 发战备弹药',
    cost: { scrap: 44, electronics: 10, rarePart: 1 },
    powerW: 12,
    vent: 4,
    waterPerDay: 0,
    foodPerDay: 0,
    batteryWh: 0,
  },
};

export const ZOMBIE_TYPES: Record<
  ZombieTier,
  {
    tier: ZombieTier;
    label: string;
    hp: number;
    speed: number;
    damage: number;
    armor: number;
    corrodeMult: number;
    color: string;
  }
> = {
  white: {
    tier: 'white',
    label: '普通丧尸',
    hp: 46,
    speed: 58,
    damage: 8,
    armor: 0,
    corrodeMult: 1,
    color: '#cbd5e1',
  },
  green: {
    tier: 'green',
    label: '强化丧尸',
    hp: 105,
    speed: 62,
    damage: 14,
    armor: 0.15,
    corrodeMult: 1.25,
    color: '#4ade80',
  },
  runner: {
    tier: 'runner',
    label: '变异疾跑者',
    hp: 58,
    speed: 146,
    damage: 13,
    armor: 0,
    corrodeMult: 0.9,
    color: '#facc15',
  },
  armored: {
    tier: 'armored',
    label: '重甲丧尸',
    hp: 260,
    speed: 44,
    damage: 24,
    armor: 0.6,
    corrodeMult: 1.6,
    color: '#94a3b8',
  },
  acid: {
    tier: 'acid',
    label: '喷酸丧尸',
    hp: 125,
    speed: 72,
    damage: 18,
    armor: 0.1,
    corrodeMult: 2.8,
    color: '#a3e635',
  },
  howler: {
    tier: 'howler',
    label: '嘶吼者',
    hp: 115,
    speed: 68,
    damage: 14,
    armor: 0.08,
    corrodeMult: 1.0,
    color: '#c084fc',
  },
  boss: {
    tier: 'boss',
    label: '深渊领主',
    hp: 950,
    speed: 44,
    damage: 34,
    armor: 0.35,
    corrodeMult: 2.2,
    color: '#ef4444',
  },
};

export const ZOMBIE_TIERS: readonly ZombieTier[] = [
  'white',
  'green',
  'runner',
  'armored',
  'acid',
  'howler',
  'boss',
] as const;

export const ZOMBIE_INTEL_INFO: Record<
  ZombieTier,
  { weakness: string; cost: Partial<Resources> }
> = {
  white: { weakness: '颅骨脆弱，常规点射即可快速清除', cost: { core: 2 } },
  green: { weakness: '胸腔角质增厚，集中打击可打断撞门', cost: { core: 2 } },
  runner: { weakness: '膝关节脆弱，震荡网与击退可瞬间截停', cost: { core: 2 } },
  armored: { weakness: '关节缝隙怕脉冲穿甲与激光直射', cost: { core: 2 } },
  acid: { weakness: '胃囊强酸最怕优先点杀与隔离门阻断', cost: { core: 2 } },
  howler: { weakness: '声带共鸣囊暴露，必须优先击杀以防唤潮', cost: { core: 2 } },
  boss: { weakness: '脊背核心节点过载时易伤，解析后火力增伤 +18%', cost: { core: 4 } },
};

export const OUTER_GATE_MAX_HP = 1000;
export const ISOLATION_GATE_MAX_HP = 1400;

export const GATE_ARMOR_MULT: Record<ZombieTier, number> = {
  white: 0.05,
  runner: 0.04,
  green: 0.08,
  armored: 0.25,
  acid: 0.32,
  howler: 0.08,
  boss: 0.42,
};

export const DEFENSE_TIERS = {
  outer_gate: {
    maxLevel: 4,
    names: [
      '基础防爆钢门',
      '防爆钢甲门 Lv.1',
      '重铆复合防爆门 Lv.2',
      '钛肋强化抗爆闸 Lv.3',
      '深山堡垒复合巨闸 Lv.4',
    ],
    maxHp: [0, 1000, 1500, 2200, 3200] as readonly number[],
    armorFactor: [1.0, 1.0, 0.78, 0.58, 0.4] as readonly number[],
    costs: [
      {},
      {},
      { scrap: 26, electronics: 3 },
      { scrap: 44, electronics: 8, core: 2 },
      { scrap: 68, electronics: 14, rarePart: 2 },
    ] as readonly Partial<Resources>[],
  },
  isolation_gate: {
    maxLevel: 3,
    names: [
      '内部隔离闸',
      '密封隔离闸 Lv.1',
      '双层液压隔离闸 Lv.2',
      '重型装甲防辐射隔离闸 Lv.3',
    ],
    maxHp: [0, 1400, 2000, 2800] as readonly number[],
    armorFactor: [0.65, 0.65, 0.5, 0.35] as readonly number[],
    costs: [
      {},
      {},
      { scrap: 28, electronics: 5 },
      { scrap: 48, electronics: 10, core: 2 },
    ] as readonly Partial<Resources>[],
  },
  turret: {
    maxLevel: 3,
    names: [
      '0F 自动炮塔',
      '0F 自动机枪炮塔 Lv.1',
      '0F 双联速射炮塔 Lv.2',
      '0F 穿甲重型火神炮塔 Lv.3',
    ],
    powerW: [0, 10, 14, 18] as readonly number[],
    range: [0, 480, 620, 760] as readonly number[],
    cd: [0, 0.42, 0.28, 0.18] as readonly number[],
    dmg: [0, 24, 32, 38] as readonly number[],
    pierceArmor: [false, false, false, true] as readonly boolean[],
    costs: [
      {},
      { scrap: 24, electronics: 6 },
      { scrap: 30, electronics: 8, core: 1 },
      { scrap: 48, electronics: 12, rarePart: 2 },
    ] as readonly Partial<Resources>[],
  },
  shock_grid: {
    maxLevel: 3,
    names: [
      '门外高压电网',
      '门外高压电网 Lv.1',
      '强化电弧阻滞网 Lv.2',
      '脉冲声波高压阻离阵 Lv.3',
    ],
    powerW: [0, 8, 12, 16] as readonly number[],
    dmg: [0, 14, 24, 34] as readonly number[],
    cd: [0, 0.85, 0.72, 0.62] as readonly number[],
    knockback: [0, 0, 0, 48] as readonly number[],
    costs: [
      {},
      { scrap: 22, electronics: 5 },
      { scrap: 32, electronics: 8, core: 1 },
      { scrap: 46, electronics: 12, rarePart: 1 },
    ] as readonly Partial<Resources>[],
  },
  rooftop_laser: {
    maxLevel: 3,
    names: [
      '房顶高能激光炮',
      '房顶聚能激光炮 Lv.1',
      '房顶双频穿甲激光炮 Lv.2',
      '房顶天基折射歼灭光炮 Lv.3',
    ],
    powerW: [0, 18, 24, 30] as readonly number[],
    range: [0, 820, 1050, 1350] as readonly number[],
    cd: [0, 1.45, 1.08, 0.82] as readonly number[],
    dmg: [0, 58, 92, 138] as readonly number[],
    pierceCount: [0, 1, 2, 3] as readonly number[],
    costs: [
      {},
      { scrap: 34, electronics: 10, core: 2 },
      { scrap: 46, electronics: 14, core: 3 },
      { scrap: 64, electronics: 18, rarePart: 2 },
    ] as readonly Partial<Resources>[],
  },
  drone: {
    maxLevel: 3,
    names: [
      '巡逻侦察攻击无人机',
      '自主侦察攻击无人机 Lv.1',
      '广域双控武装无人机 Lv.2',
      '护航猎杀重型无人机 Lv.3',
    ],
    powerW: [0, 12, 16, 22] as readonly number[],
    patrolRange: [0, 900, 1450, 2200] as readonly number[],
    cd: [0, 0.65, 0.45, 0.32] as readonly number[],
    dmg: [0, 22, 34, 48] as readonly number[],
    scanBonus: [0, 0.2, 0.28, 0.35] as readonly number[],
    escortPlayer: [false, false, false, true] as readonly boolean[],
    costs: [
      {},
      { scrap: 30, electronics: 10, core: 2 },
      { scrap: 44, electronics: 14, core: 3 },
      { scrap: 60, electronics: 18, rarePart: 2 },
    ] as readonly Partial<Resources>[],
  },
} as const;

export const FLOOR_EXCAVATE_COST: Record<UndergroundFloorId, Partial<Resources>> = {
  B1: { scrap: 15 },
  B2: { scrap: 24 },
  B3: { scrap: 36, electronics: 4 },
  B4: { scrap: 52, electronics: 8, core: 1 },
  B5: { scrap: 72, electronics: 12, core: 2 },
  B6: { scrap: 95, electronics: 16, core: 3, rarePart: 2 },
  B7: { scrap: 130, electronics: 22, core: 5, rarePart: 4 },
};

export const ROCK_FLOOR_HP: Record<UndergroundFloorId, number> = {
  B1: 90,
  B2: 120,
  B3: 155,
  B4: 195,
  B5: 240,
  B6: 300,
  B7: 380,
};

export const ROCK_FLOOR_SCRAP: Record<UndergroundFloorId, number> = {
  B1: 4,
  B2: 6,
  B3: 8,
  B4: 10,
  B5: 12,
  B6: 16,
  B7: 22,
};

export const ROOM_LEVEL_MULTS = [0, 1.0, 1.45, 2.0] as const;
export const INTERIOR_DEFENSE_LEVEL_MULTS = [0, 1.0, 1.45, 2.0] as const;

export const MOUNTAIN_WIDTH_TIERS = {
  maxTier: 4,
  cols: [0, 15, 20, 25, 30] as readonly number[],
  names: [
    '',
    '山脚初始岩体 (15格)',
    '山腹花岗岩区 (20格)',
    '主峰矿脉核心 (25格)',
    '全山脉完整岩体 (30格)',
  ] as readonly string[],
  costs: [
    {},
    {},
    { scrap: 60, electronics: 12, core: 2 },
    { scrap: 95, electronics: 18, core: 4, rarePart: 2 },
    { scrap: 140, electronics: 26, core: 6, rarePart: 4 },
  ] as readonly Partial<Resources>[],
} as const;

export const DEEP_STRATA_TIERS = {
  maxTier: 2,
  floors: [null, 'B6', 'B7'] as readonly (UndergroundFloorId | null)[],
  names: ['', 'B6 · 地幔裂谷岩层', 'B7 · 远古地心晶层'] as readonly string[],
  costs: [
    {},
    { scrap: 90, electronics: 18, core: 4, rarePart: 2 },
    { scrap: 135, electronics: 26, core: 7, rarePart: 4 },
  ] as readonly Partial<Resources>[],
} as const;

export interface MountainRangeDef {
  id: MountainId;
  name: string;
  subtitle: string;
  mapX: number;
  mapY: number;
  connectsFrom: MountainId | null;
  tunnelCost: Partial<Resources>;
  dailyResources: Partial<Resources>;
  powerBonusW: number;
  botSpeedBonus: number;
  storageBonus: number;
  gateArmorBonus: number;
  desc: string;
}

export const MOUNTAIN_RANGES: Record<MountainId, MountainRangeDef> = {
  mt_main: {
    id: 'mt_main',
    name: '苍狼主峰',
    subtitle: '主堡垒母山系',
    mapX: 18,
    mapY: 54,
    connectsFrom: null,
    tunnelCost: {},
    dailyResources: {},
    powerBonusW: 0,
    botSpeedBonus: 0,
    storageBonus: 0,
    gateArmorBonus: 0,
    desc: '主避难所所在花岗岩主峰，支持横向拓宽至 30 列与 B1–B7 纵深岩层掘进',
  },
  mt_iron: {
    id: 'mt_iron',
    name: '铁脊矿峰',
    subtitle: '重金属矿脉山系',
    mapX: 50,
    mapY: 32,
    connectsFrom: 'mt_main',
    tunnelCost: { scrap: 70, electronics: 14, core: 2 },
    dailyResources: { scrap: 35, electronics: 8, rarePart: 2 },
    powerBonusW: 0,
    botSpeedBonus: 0.2,
    storageBonus: 0,
    gateArmorBonus: 0,
    desc: '打通地下磁浮采矿通道后，每夜源源不断输送废料+35/电子+8/残骸+2，全基地机器人提速 +20%',
  },
  mt_geo: {
    id: 'mt_geo',
    name: '炽心火山系',
    subtitle: '地热能源山系',
    mapX: 52,
    mapY: 76,
    connectsFrom: 'mt_main',
    tunnelCost: { scrap: 85, electronics: 18, core: 4, rarePart: 2 },
    dailyResources: { water: 4 },
    powerBonusW: 120,
    botSpeedBonus: 0,
    storageBonus: 0,
    gateArmorBonus: 0,
    desc: '打通隔热地热输电通道后，永久提供 +120W 跨山电力与 +4 净水/天',
  },
  mt_glacier: {
    id: 'mt_glacier',
    name: '凛冬冰晶峰',
    subtitle: '极寒战略山系',
    mapX: 84,
    mapY: 50,
    connectsFrom: 'mt_iron',
    tunnelCost: { scrap: 110, electronics: 24, core: 6, rarePart: 4 },
    dailyResources: { core: 4, gold: 60, food: 4 },
    powerBonusW: 0,
    botSpeedBonus: 0,
    storageBonus: 0.5,
    gateArmorBonus: 0.15,
    desc: '连通深岩战略秘道后，每夜输送晶核+4/金币+60/食物+4，全基地仓储上限 +50%，外闸受击减伤 +15%',
  },
};

export const TUNNEL_LEVEL_MULTS = [0, 1.0, 1.5, 2.2] as const;
export const TUNNEL_UPGRADE_COSTS: readonly Partial<Resources>[] = [
  {},
  {},
  { scrap: 65, electronics: 15, core: 3 },
  { scrap: 110, electronics: 24, core: 6, rarePart: 3 },
];

export const LIGHTNING_ZOMBIE_STRIKE_CHANCE = 0.12;
export const LIGHTNING_ZOMBIE_DMG = 240;
export const LIGHTNING_SPLASH_DMG = 45;

export const BOT_HUB_TIERS = {
  maxLevel: 4,
  maxBots: [0, 1, 2, 3, 5] as readonly number[],
  speedMult: [0, 1.0, 1.3, 1.6, 2.0] as readonly number[],
  names: [
    '',
    '智脑初级工程中枢 Lv.1',
    '双机协同掘进中枢 Lv.2',
    '三联重型工程中枢 Lv.3',
    '深山全自动工程矩阵 Lv.4',
  ] as readonly string[],
  upgradeCosts: [
    {},
    {},
    { scrap: 40, electronics: 10, core: 1 },
    { scrap: 68, electronics: 16, core: 3 },
    { scrap: 95, electronics: 24, core: 5, rarePart: 2 },
  ] as readonly Partial<Resources>[],
  buyBotCost: { scrap: 36, electronics: 10, gold: 60 } as Partial<Resources>,
} as const;

export interface FloorTemplateDef {
  floor: UndergroundFloorId;
  name: string;
  desc: string;
  zones: Array<{ colStart: number; colSpan: number; room: RoomType }>;
}

export const FLOOR_TEMPLATES: Record<UndergroundFloorId, FloorTemplateDef> = {
  B1: {
    floor: 'B1',
    name: 'B1 标准工业物流模板',
    desc: '仓储 + 净水 + 分拣台 + 武器工坊均衡规划（自动标记挖掘与施工）',
    zones: [
      { colStart: 1, colSpan: 2, room: 'warehouse' },
      { colStart: 3, colSpan: 2, room: 'water_purifier' },
      { colStart: 7, colSpan: 2, room: 'scrap_sorter' },
      { colStart: 10, colSpan: 2, room: 'workshop' },
    ],
  },
  B2: {
    floor: 'B2',
    name: 'B2 生态自给自足模板',
    desc: '水培种植 + 发电机 + 空气过滤 + 储能电池标准化配置',
    zones: [
      { colStart: 1, colSpan: 2, room: 'hydroponics' },
      { colStart: 3, colSpan: 2, room: 'generator' },
      { colStart: 7, colSpan: 2, room: 'air_filter' },
      { colStart: 10, colSpan: 2, room: 'battery' },
    ],
  },
  B3: {
    floor: 'B3',
    name: 'B3 温馨生活疗养模板',
    desc: '3格大休眠舱 + 3格恒温休闲室 + 3格循环养殖（均享 +20% 面积效率加成）',
    zones: [
      { colStart: 1, colSpan: 3, room: 'living_pod' },
      { colStart: 7, colSpan: 3, room: 'lounge' },
      { colStart: 10, colSpan: 3, room: 'aquaculture' },
    ],
  },
  B4: {
    floor: 'B4',
    name: 'B4 地热核心机房模板',
    desc: '3格地热核心（+20%产能）+ 超容阵列 + 3格辐射过滤核心',
    zones: [
      { colStart: 1, colSpan: 3, room: 'geothermal_reactor' },
      { colStart: 7, colSpan: 2, room: 'super_capacitor' },
      { colStart: 10, colSpan: 3, room: 'rad_scrubber' },
    ],
  },
  B5: {
    floor: 'B5',
    name: 'B5 秘密科研战备模板',
    desc: '3格医疗隔离舱 + 3格智脑超算阵列 + 3格战备军火库',
    zones: [
      { colStart: 1, colSpan: 3, room: 'med_bay' },
      { colStart: 7, colSpan: 3, room: 'brain_cluster' },
      { colStart: 10, colSpan: 3, room: 'armory_vault' },
    ],
  },
  B6: {
    floor: 'B6',
    name: 'B6 深渊裂谷产能模板',
    desc: '地幔裂谷高能阵列：3格地热核心 + 3格辐射过滤 + 3格超级电容（享1.25x深层加成）',
    zones: [
      { colStart: 1, colSpan: 3, room: 'geothermal_reactor' },
      { colStart: 7, colSpan: 3, room: 'rad_scrubber' },
      { colStart: 10, colSpan: 3, room: 'super_capacitor' },
    ],
  },
  B7: {
    floor: 'B7',
    name: 'B7 地心超算终极模板',
    desc: '地心终极核心层：3格医疗隔离 + 3格智脑超算 + 3格战备军火库（享1.25x深层加成）',
    zones: [
      { colStart: 1, colSpan: 3, room: 'med_bay' },
      { colStart: 7, colSpan: 3, room: 'brain_cluster' },
      { colStart: 10, colSpan: 3, room: 'armory_vault' },
    ],
  },
};

export const SUPERWEAPONS = {
  orbital: { cd: 45, dmg: 380 },
  emp: { cd: 35, dmg: 75, stunSec: 3.5, knockback: 140 },
} as const;

export const OUTPOST_BUILD_COSTS: Record<MountainId, Partial<Resources>> = {
  mt_main: {},
  mt_iron: { scrap: 80, electronics: 16, gold: 100 },
  mt_geo: { scrap: 90, electronics: 20, core: 4 },
  mt_glacier: { scrap: 110, electronics: 24, core: 5, rarePart: 3 },
};

export const TRAIN_DISPATCH_CD = 45;

export const ACHIEVEMENT_IDS: readonly AchievementId[] = [
  'first_seal',
  'self_sufficient',
  'boss_slayer',
  'raider_bane',
  'full_rescue',
  'deep_strata',
  'full_mountain',
  'mountain_federation',
  'apex_arsenal',
  'superweapon_cmd',
] as const;

export const ACHIEVEMENTS: Record<
  AchievementId,
  { id: AchievementId; icon: string; name: string; desc: string }
> = {
  first_seal: {
    id: 'first_seal',
    icon: '🛡',
    name: '钢铁安全域',
    desc: '在安全封闭期锁闭防爆外闸，将废土彻底隔绝在门外',
  },
  self_sufficient: {
    id: 'self_sufficient',
    icon: '🌱',
    name: '生态自给闭环',
    desc: '净水、食物日净产出 >= 0 且发电容量完全覆盖基地负载',
  },
  boss_slayer: {
    id: 'boss_slayer',
    icon: '👑',
    name: '深渊斩首者',
    desc: '击杀至少 1 名尸潮领主【深渊领主】',
  },
  raider_bane: {
    id: 'raider_bane',
    icon: '🏴‍☠️',
    name: '废土清剿者',
    desc: '击退并击杀来犯的人类掠夺者',
  },
  full_rescue: {
    id: 'full_rescue',
    icon: '🏥',
    name: '方舟庇护所',
    desc: '将全部 3 名废土幸存者安全接引至避难所',
  },
  deep_strata: {
    id: 'deep_strata',
    icon: '🕳',
    name: '地心拓荒者',
    desc: '向下勘探开放至最深 B7 远古地心晶层',
  },
  full_mountain: {
    id: 'full_mountain',
    icon: '⛰',
    name: '穹顶山体工程师',
    desc: '横向扩展主峰可掘进区域至全山脉 30 格宽度',
  },
  mountain_federation: {
    id: 'mountain_federation',
    icon: '🚇',
    name: '群山互联帝国',
    desc: '通过地下隧道将 4 座山系全部连通为一个整体网络',
  },
  apex_arsenal: {
    id: 'apex_arsenal',
    icon: '⚡',
    name: '终极单兵武装',
    desc: '在武器工坊制造出【电磁穿透轨道炮】',
  },
  superweapon_cmd: {
    id: 'superweapon_cmd',
    icon: '☄',
    name: '天基指挥官',
    desc: '启用【天基轨道聚变打击】或【全频 EMP 冲击波】超武拦截',
  },
};
