import type {
  BlueprintId,
  FloorId,
  ModuleId,
  Resources,
  RoomType,
  SkillId,
  WeaponId,
  ZombieTier,
} from './types';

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
  SLOT_XS: [150, 310, 650, 890] as const,
  FLOOR_Y: {
    '0F': 0,
    B1: 200,
    B2: 400,
  } satisfies Record<FloorId, number>,
  FLOOR_HEIGHT: 180,
  ZOOM_MIN: 0.55,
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
export const TURRET_POWER_W = 10;

export const BASE_STORAGE_CAPS: Resources = {
  food: 30,
  water: 30,
  scrap: 240,
  electronics: 80,
  core: 99,
  rarePart: 99,
  gold: 9999,
  ammo: 240,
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
    desc: '解锁挖掘 B2 深层（水培/发电/储能/空气过滤）',
    cost: { scrap: 34, electronics: 6 },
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
};

export interface RoomDef {
  id: RoomType;
  floor: 'B1' | 'B2';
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
};

export const OUTER_GATE_MAX_HP = 1000;
export const ISOLATION_GATE_MAX_HP = 1400;

export const GATE_ARMOR_MULT: Record<ZombieTier, number> = {
  white: 0.05,
  runner: 0.04,
  green: 0.08,
  armored: 0.25,
  acid: 0.32,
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

export const FLOOR_EXCAVATE_COST: Record<'B1' | 'B2', Partial<Resources>> = {
  B1: { scrap: 15 },
  B2: { scrap: 24 },
};
