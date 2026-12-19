export type UndergroundFloorId = 'B1' | 'B2' | 'B3' | 'B4' | 'B5' | 'B6' | 'B7';
export type FloorId = '0F' | UndergroundFloorId;

export type Phase = 'prep' | 'window' | 'closed' | 'locked_out';

export type ModalId =
  | 'brain'
  | 'build'
  | 'workshop'
  | 'mountains'
  | 'inspect'
  | 'victory'
  | 'gameover'
  | null;

export type InspectTarget =
  | { kind: 'outer_gate' }
  | { kind: 'isolation_gate' }
  | { kind: 'turret' }
  | { kind: 'shock_grid' }
  | { kind: 'rooftop_laser' }
  | { kind: 'drone' }
  | { kind: 'trap'; id: string }
  | { kind: 'interior_def'; id: string }
  | { kind: 'airlock' }
  | { kind: 'elevator' }
  | { kind: 'monitor' }
  | { kind: 'cot' }
  | { kind: 'decor'; id: DecorItemId }
  | { kind: 'rock_cell'; floor: UndergroundFloorId; col: number }
  | { kind: 'mountain_tunnel'; id: MountainId }
  | { kind: 'loot_node'; id: string }
  | { kind: 'exterior_zone'; zone: 'near' | 'blocks' | 'hazard' };

export type ResourceKey =
  | 'food'
  | 'water'
  | 'scrap'
  | 'electronics'
  | 'core'
  | 'rarePart'
  | 'gold'
  | 'ammo';

export type Resources = Record<ResourceKey, number>;

export type WeaponId = 'pistol' | 'crossbow' | 'shotgun' | 'pulse' | 'railgun';

export type SkillId =
  | 'stamina'
  | 'regen'
  | 'fast_reload'
  | 'heavy_shove'
  | 'smoke'
  | 'weak_point';

export type BlueprintId = 'crossbow' | 'shotgun' | 'pulse' | 'railgun';

export type ModuleId =
  | 'b1_excavation'
  | 'turret_isolation'
  | 'b2_excavation'
  | 'b3_excavation'
  | 'b4_excavation'
  | 'b5_excavation'
  | 'aerial_defense'
  | 'mountain_vein'
  | 'quantum_shield'
  | 'orbital_relay';

export type DefenseUpgradeId =
  | 'outer_gate'
  | 'isolation_gate'
  | 'turret'
  | 'shock_grid'
  | 'rooftop_laser'
  | 'drone';

export interface DroneState {
  x: number;
  y: number;
  vx: number;
  targetX: number;
  fireCd: number;
  scannedIds: number[];
  active: boolean;
}

export interface LaserBeamEffect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  ttl: number;
  width: number;
}

export interface SonicPulseEffect {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  ttl: number;
}

export type B1RoomType = 'warehouse' | 'water_purifier' | 'scrap_sorter' | 'workshop';
export type B2RoomType = 'hydroponics' | 'mushroom' | 'generator' | 'battery' | 'air_filter';
export type B3RoomType = 'living_pod' | 'lounge' | 'aquaculture';
export type B4RoomType = 'geothermal_reactor' | 'super_capacitor' | 'rad_scrubber';
export type B5RoomType = 'med_bay' | 'brain_cluster' | 'armory_vault';
export type RoomType = B1RoomType | B2RoomType | B3RoomType | B4RoomType | B5RoomType;

export type RockCellState = 'solid' | 'marked' | 'dug';
export type RockOreType = 'stone' | 'scrap_vein' | 'crystal_vein' | 'rare_vein';

export interface RockCell {
  floor: UndergroundFloorId;
  col: number;
  state: RockCellState;
  hp: number;
  maxHp: number;
  yieldScrap: number;
  oreType: RockOreType;
}

export type BotMode = 'auto' | 'dig' | 'maintain';
export type BotActivity = 'idle' | 'moving' | 'digging' | 'maintaining';

export interface ShelterBot {
  id: string;
  name: string;
  mode: BotMode;
  floor: FloorId;
  x: number;
  y: number;
  targetFloor: FloorId;
  targetX: number;
  activity: BotActivity;
  taskText: string;
  animPhase: number;
}

export interface PlannedZone {
  id: string;
  floor: UndergroundFloorId;
  colStart: number;
  colSpan: number;
  room: RoomType;
}

export type PlannerTool = 'none' | 'dig' | 'zone';

export interface RoomSlot {
  id: string;
  floor: UndergroundFloorId;
  x: number;
  colStart?: number;
  colSpan?: number;
  room: RoomType | null;
  enabled: boolean;
  level?: number;
  fatigue?: number;
}

export type DefenseFatigueKey = 'turret' | 'shock_grid' | 'rooftop_laser' | 'drone';

export type ZombieTier = 'white' | 'green' | 'runner' | 'armored' | 'acid' | 'howler' | 'boss';

export interface MonsterIntelEntry {
  kills: number;
  analyzed: boolean;
}

export type SurvivorRole = 'idle' | 'farming' | 'power' | 'engineering' | 'security';

export interface SurvivorNpc {
  id: string;
  name: string;
  title: string;
  role: SurvivorRole;
  rescued: boolean;
  fieldX: number;
  floor: FloorId;
  x: number;
  taskText?: string;
}

export interface Zombie {
  id: number;
  tier: ZombieTier;
  x: number;
  y: number;
  vx: number;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  attackCd: number;
  corroding: boolean;
  stunnedUntil: number;
  attackAnimTimer?: number;
  attackKind?: 'slam' | 'claw' | 'bite';
  hurtTimer?: number;
  animPhase?: number;
  aiState?: 'chase' | 'siege_gate' | 'wander';
  gateHitsDone?: number;
  wanderTargetX?: number;
  wanderTimer?: number;
  howlCd?: number;
}

export type InteriorDefenseKind =
  | 'auto_sentry'
  | 'laser_tripwire'
  | 'tesla_coil'
  | 'steel_barricade';

export interface InteriorDefenseSlot {
  id: string;
  x: number;
  kind: InteriorDefenseKind | null;
  hp: number;
  maxHp: number;
  cooldown: number;
  level?: number;
  fatigue: number;
}

export type MountainId = 'mt_main' | 'mt_iron' | 'mt_geo' | 'mt_glacier';
export type MountainLinkStatus = 'undiscovered' | 'tunneling' | 'connected';

export interface MountainNodeState {
  id: MountainId;
  status: MountainLinkStatus;
  tunnelProgress: number;
  tunnelLevel: number;
  outpostBuilt?: boolean;
  dispatchCd?: number;
}

export interface MountainEventState {
  id: number;
  mountainId: MountainId;
  kind: 'rich_vein' | 'thermal_surge' | 'tunnel_breach';
  title: string;
  desc: string;
  expiresIn: number;
}

export interface SuperweaponState {
  orbitalCd: number;
  empCd: number;
  orbitalFlashTimer: number;
}

export type AchievementId =
  | 'first_seal'
  | 'self_sufficient'
  | 'boss_slayer'
  | 'raider_bane'
  | 'full_rescue'
  | 'deep_strata'
  | 'full_mountain'
  | 'mountain_federation'
  | 'apex_arsenal'
  | 'superweapon_cmd';

export interface CareerStats {
  totalZombiesKilled: number;
  totalRaidersKilled: number;
  totalRockDug: number;
  trainsDispatched: number;
  superweaponsFired: number;
}

export interface AchievementToast {
  title: string;
  desc: string;
  ttl: number;
}

export type RaiderKind = 'rifleman' | 'breacher';

export interface Raider {
  id: number;
  kind: RaiderKind;
  x: number;
  y: number;
  vx: number;
  hp: number;
  maxHp: number;
  fireCd: number;
  hurtTimer?: number;
  animPhase?: number;
  facing?: 1 | -1;
  lastHitBy?: 'player' | 'defense' | 'zombie';
}

export type LightingTheme = 'tactical' | 'warm_home' | 'emerald_bio';
export type DecorItemId = 'warm_rugs' | 'aquarium_wall' | 'coffee_bar' | 'bookshelf_lounge';

export type WeatherKind = 'clear' | 'storm' | 'blizzard';

export interface WeatherState {
  kind: WeatherKind;
  intensity: number;
  lightningFlash: number;
  lightningCooldown: number;
  lightningX: number;
  thunderDelay: number;
  snowAccum: number;
}

export interface ShelterDecorState {
  lightingTheme: LightingTheme;
  unlocked: Record<DecorItemId, boolean>;
}

export interface Projectile {
  id: number;
  owner: 'player' | 'turret' | 'enemy';
  weapon: WeaponId;
  floor?: FloorId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  damage: number;
  pierceArmor: boolean;
  pierceIsolation: boolean;
  piercing?: boolean;
  hitIds?: number[];
  knockback: number;
  life: number;
}

export interface LootNode {
  id: string;
  zone: 'near' | 'blocks' | 'hazard';
  x: number;
  label: string;
  lootedThisWindow: boolean;
  progress: number;
  table: Partial<Resources>;
  isExpedition?: boolean;
}

export interface TrapSlot {
  id: string;
  x: number;
  hp: number;
  maxHp: number;
  kind: 'barricade' | 'wire_trap' | null;
}

export interface SmokeCloud {
  id: number;
  x: number;
  remaining: number;
  radius: number;
}

export interface TracerEffect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  ttl: number;
}

export interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  ttl: number;
}

export interface LogEntry {
  id: number;
  time: string;
  level: 'info' | 'warn' | 'alert';
  text: string;
}

export interface PlayerState {
  x: number;
  y: number;
  floor: FloorId;
  vx: number;
  facing: 1 | -1;
  aimAngle: number;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  stress: number;
  weapon: WeaponId;
  mag: Record<WeaponId, number>;
  reloadTimer: number;
  fireCd: number;
  shoveCd: number;
  smokeCount: number;
  elevatorTarget: FloorId | null;
  elevatorProgress: number;
  neuralShockDays: number;
  airlockTimer: number;
  lastAirlockWindow: number;
  animPhase?: number;
  recoilTimer?: number;
  shoveAnimTimer?: number;
  hurtTimer?: number;
}

export interface ShelterState {
  outerGateHp: number;
  outerGateMaxHp: number;
  outerGateLevel: number;
  outerGateOpen: boolean;
  outerGateBreached: boolean;
  isolationGateHp: number;
  isolationGateMaxHp: number;
  isolationGateLevel: number;
  isolationGateOpen: boolean;
  turretBuilt: boolean;
  turretLevel: number;
  turretCooldown: number;
  shockGridLevel: number;
  shockGridCooldown: number;
  rooftopLaserLevel: number;
  rooftopLaserCooldown: number;
  rooftopLaserAngle: number;
  droneLevel: number;
  drone: DroneState;
  defenseFatigue?: Record<DefenseFatigueKey, number>;
  unlockedFloors: Record<UndergroundFloorId, boolean>;
  mountainFortressMigrated?: boolean;
  slots: RoomSlot[];
  traps: TrapSlot[];
  interiorDefenses?: InteriorDefenseSlot[];
  decor?: ShelterDecorState;
  rockGrid?: RockCell[];
  bots?: ShelterBot[];
  botHubLevel?: number;
  plannedZones?: PlannedZone[];
  mountainWidthTier?: number;
  deepStrataTier?: number;
  mountains?: MountainNodeState[];
  superweapons?: SuperweaponState;
  mountainEvent?: MountainEventState | null;
  powerCapacity: number;
  powerLoad: number;
  batteryWh: number;
  batteryMaxWh: number;
  ventCapacity: number;
  ventLoad: number;
  airQuality: number;
  blackout: boolean;
}

export interface TechState {
  skills: Record<SkillId, boolean>;
  blueprints: Record<BlueprintId, boolean>;
  modules: Record<ModuleId, boolean>;
  craftedWeapons: Record<WeaponId, boolean>;
}

export interface VictoryStats {
  achieved: boolean;
  continuingEndless: boolean;
  daysSurvived: number;
  selfSufficient: boolean;
  securityGrade: 'S' | 'A' | 'B';
}

export interface ActionResult {
  ok: boolean;
  reason?: string;
}

export interface ShelterMetrics {
  powerCapacity: number;
  powerLoad: number;
  ventCapacity: number;
  ventLoad: number;
  waterNetPerDay: number;
  foodNetPerDay: number;
  storageCapMultiplier: number;
  scrapBonus: number;
  repairDiscount: number;
  netDaysWater: number;
  netDaysFood: number;
  airQualityTarget: number;
}

export interface CombatEvents {
  firedWeapon: WeaponId | null;
  gateBanged: boolean;
  gateBreached: boolean;
  turretFired: boolean;
  zombieKilled: boolean;
  hitPlayer: boolean;
}

export interface InputState {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  sprint: boolean;
  interact: boolean;
  fire: boolean;
  reload: boolean;
  shove: boolean;
  smoke: boolean;
  aimX: number;
  aimY: number;
}

export interface GameState {
  version: number;
  seed: number;
  rngState: number;
  day: number;
  phase: Phase;
  phaseTimer: number;
  phaseDuration: number;
  fastForward: boolean;
  hordeWarning: boolean;
  activeModal: ModalId;
  activeBuildSlotId: string | null;
  activeInspectTarget?: InspectTarget | null;
  resources: Resources;
  bag: Resources;
  player: PlayerState;
  shelter: ShelterState;
  tech: TechState;
  intel: Record<ZombieTier, MonsterIntelEntry>;
  survivors: SurvivorNpc[];
  bossSpawnedDay: number;
  raiderRaidDay?: number;
  zombies: Zombie[];
  raiders?: Raider[];
  projectiles: Projectile[];
  lootNodes: LootNode[];
  smokeClouds: SmokeCloud[];
  tracers: TracerEffect[];
  laserBeams?: LaserBeamEffect[];
  sonicPulses?: SonicPulseEffect[];
  floatingTexts: FloatingText[];
  audioQueue: string[];
  logs: LogEntry[];
  nextLogId: number;
  windowStartSnapshot: string;
  victory: VictoryStats;
  elapsedTime: number;
  spawnTimer: number;
  nextEntityId: number;
  muted: boolean;
  bgmMuted?: boolean;
  safeBannerTimer?: number;
  safeBannerText?: string;
  gateImpactTimer?: number;
  cameraShake?: number;
  gameOverReason?: string;
  intruderAlarmCooldown?: number;
  weather?: WeatherState;
  stats?: CareerStats;
  achievements?: Record<AchievementId, boolean>;
  achievementToast?: AchievementToast | null;
}
