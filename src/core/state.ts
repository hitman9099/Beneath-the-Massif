import {
  ACHIEVEMENT_IDS,
  BASE_SHELTER_POWER_W,
  BASE_SHELTER_VENT,
  ISOLATION_GATE_MAX_HP,
  OUTER_GATE_MAX_HP,
  ROCK_FLOOR_HP,
  ROCK_FLOOR_SCRAP,
  SAVE_VERSION,
  STORAGE_KEY,
  TIMING,
  UNDERGROUND_FLOORS,
  WEAPONS,
  WORLD,
  ZOMBIE_TIERS,
} from './constants';
import type {
  AchievementId,
  CareerStats,
  DefenseFatigueKey,
  GameState,
  InteriorDefenseSlot,
  LootNode,
  MonsterIntelEntry,
  MountainNodeState,
  Resources,
  RockCell,
  RockOreType,
  RoomSlot,
  ShelterBot,
  ShelterDecorState,
  SuperweaponState,
  SurvivorNpc,
  UndergroundFloorId,
  WeatherKind,
  WeatherState,
  ZombieTier,
} from './types';

export function createRockCell(
  floor: UndergroundFloorId,
  col: number,
  fIdx: number,
): RockCell {
  const maxHp = ROCK_FLOOR_HP[floor];
  const baseScrap = ROCK_FLOOR_SCRAP[floor];
  let oreType: RockOreType = 'stone';
  if (col !== WORLD.ELEVATOR_COL) {
    if ((col >= 16 || floor === 'B6' || floor === 'B7') && (fIdx * 11 + col * 3) % 7 === 0) {
      oreType = 'rare_vein';
    } else if ((fIdx * 17 + col * 7) % 11 === 0) {
      oreType = 'crystal_vein';
    } else if ((fIdx * 13 + col * 5) % 6 === 0) {
      oreType = 'scrap_vein';
    }
  }
  return {
    floor,
    col,
    state: 'solid',
    hp: maxHp,
    maxHp,
    yieldScrap: baseScrap,
    oreType,
  };
}

export function createDefaultRockGrid(): RockCell[] {
  const cells: RockCell[] = [];
  UNDERGROUND_FLOORS.forEach((floor, fIdx) => {
    for (let col = 0; col < WORLD.ROCK_COLS; col++) {
      cells.push(createRockCell(floor, col, fIdx));
    }
  });
  return cells;
}

export function createDefaultMountains(): MountainNodeState[] {
  return [
    { id: 'mt_main', status: 'connected', tunnelProgress: 100, tunnelLevel: 1, outpostBuilt: true, dispatchCd: 0 },
    { id: 'mt_iron', status: 'undiscovered', tunnelProgress: 0, tunnelLevel: 1, outpostBuilt: false, dispatchCd: 0 },
    { id: 'mt_geo', status: 'undiscovered', tunnelProgress: 0, tunnelLevel: 1, outpostBuilt: false, dispatchCd: 0 },
    { id: 'mt_glacier', status: 'undiscovered', tunnelProgress: 0, tunnelLevel: 1, outpostBuilt: false, dispatchCd: 0 },
  ];
}

export function createDefaultSuperweapons(): SuperweaponState {
  return { orbitalCd: 0, empCd: 0, orbitalFlashTimer: 0 };
}

export function createDefaultStats(): CareerStats {
  return {
    totalZombiesKilled: 0,
    totalRaidersKilled: 0,
    totalRockDug: 0,
    trainsDispatched: 0,
    superweaponsFired: 0,
  };
}

export function createDefaultAchievements(): Record<AchievementId, boolean> {
  const out = {} as Record<AchievementId, boolean>;
  for (const id of ACHIEVEMENT_IDS) {
    out[id] = false;
  }
  return out;
}

export function createDefaultBots(): ShelterBot[] {
  return [
    {
      id: 'bot-1',
      name: '掘进维护机 MK-1',
      mode: 'auto',
      floor: '0F',
      x: 740,
      y: 0,
      targetFloor: '0F',
      targetX: 740,
      activity: 'idle',
      taskText: '待命中（框选岩层即可掘进）',
      animPhase: 0,
    },
  ];
}

export function createDefaultWeather(kind: WeatherKind = 'clear'): WeatherState {
  return {
    kind,
    intensity: kind === 'clear' ? 0 : 0.85,
    lightningFlash: 0,
    lightningCooldown: 5.5,
    lightningX: -420,
    thunderDelay: 0,
    snowAccum: kind === 'blizzard' ? 0.65 : 0,
  };
}

export function createDefaultInteriorDefenses(): InteriorDefenseSlot[] {
  return WORLD.INTERIOR_DEFENSE_XS.map((x, idx) => ({
    id: `int-${idx + 1}`,
    x,
    kind: null,
    hp: 0,
    maxHp: 0,
    cooldown: 0,
    fatigue: 0,
  }));
}

export function createDefaultDecor(): ShelterDecorState {
  return {
    lightingTheme: 'tactical',
    unlocked: {
      warm_rugs: false,
      aquarium_wall: false,
      coffee_bar: false,
      bookshelf_lounge: false,
    },
  };
}

export function createDefaultDefenseFatigue(): Record<DefenseFatigueKey, number> {
  return {
    turret: 0,
    shock_grid: 0,
    rooftop_laser: 0,
    drone: 0,
  };
}

export function createDefaultIntel(): Record<ZombieTier, MonsterIntelEntry> {
  const intel = {} as Record<ZombieTier, MonsterIntelEntry>;
  for (const tier of ZOMBIE_TIERS) {
    intel[tier] = { kills: 0, analyzed: false };
  }
  return intel;
}

export function createDefaultSurvivors(): SurvivorNpc[] {
  return [
    {
      id: 'surv-lin',
      name: '林薇',
      title: '生物农艺师',
      role: 'idle',
      rescued: false,
      fieldX: -300,
      floor: '0F',
      x: 720,
      taskText: '等待救援',
    },
    {
      id: 'surv-zhou',
      name: '周明',
      title: '电力工程师',
      role: 'idle',
      rescued: false,
      fieldX: -640,
      floor: '0F',
      x: 520,
      taskText: '等待救援',
    },
    {
      id: 'surv-chen',
      name: '陈工',
      title: '机械工程师',
      role: 'idle',
      rescued: false,
      fieldX: -1180,
      floor: '0F',
      x: 280,
      taskText: '等待救援',
    },
    {
      id: 'surv-zhao',
      name: '赵队',
      title: '防卫侦察兵',
      role: 'idle',
      rescued: false,
      fieldX: -1780,
      floor: '0F',
      x: 130,
      taskText: '等待救援',
    },
  ];
}

export function emptyResources(): Resources {
  return {
    food: 0,
    water: 0,
    scrap: 0,
    electronics: 0,
    core: 0,
    rarePart: 0,
    gold: 0,
    ammo: 0,
  };
}

export function createDefaultLootNodes(): LootNode[] {
  return [
    {
      id: 'loot-near-van',
      zone: 'near',
      x: -360,
      label: '翻倒货车补给箱',
      lootedThisWindow: false,
      progress: 0,
      table: { food: 2, water: 2, scrap: 10, ammo: 10, gold: 8 },
    },
    {
      id: 'loot-near-shack',
      zone: 'near',
      x: -680,
      label: '路边岗亭工具箱',
      lootedThisWindow: false,
      progress: 0,
      table: { scrap: 14, electronics: 3, ammo: 12, gold: 10 },
    },
    {
      id: 'loot-block-mart',
      zone: 'blocks',
      x: -1080,
      label: '废弃便利店后仓',
      lootedThisWindow: false,
      progress: 0,
      table: { food: 4, water: 4, scrap: 16, electronics: 3, gold: 16 },
    },
    {
      id: 'loot-block-gas',
      zone: 'blocks',
      x: -1460,
      label: '加油站维修间',
      lootedThisWindow: false,
      progress: 0,
      table: { scrap: 20, electronics: 5, ammo: 18, core: 2, gold: 22 },
    },
    {
      id: 'loot-hazard-outpost',
      zone: 'hazard',
      x: -1920,
      label: '废弃警备哨所军械箱',
      lootedThisWindow: false,
      progress: 0,
      table: { ammo: 24, electronics: 7, rarePart: 2, core: 3, gold: 34 },
    },
    {
      id: 'loot-hazard-lab',
      zone: 'hazard',
      x: -2260,
      label: '高危生化采样点',
      lootedThisWindow: false,
      progress: 0,
      table: { rarePart: 3, core: 5, electronics: 8, gold: 45, water: 2 },
    },
    {
      id: 'loot-expedition-milbase',
      zone: 'hazard',
      x: -1680,
      label: '🏛 废弃军事据点军械库',
      lootedThisWindow: false,
      progress: 0,
      isExpedition: true,
      table: { ammo: 45, electronics: 12, core: 4, rarePart: 4, gold: 80, scrap: 30 },
    },
    {
      id: 'loot-expedition-biolab',
      zone: 'hazard',
      x: -2120,
      label: '🧬 深层生化研究所核心库',
      lootedThisWindow: false,
      progress: 0,
      isExpedition: true,
      table: { rarePart: 6, core: 8, electronics: 16, gold: 100, food: 4, water: 4 },
    },
  ];
}

function createRoomSlots(): RoomSlot[] {
  const slots: RoomSlot[] = [];
  UNDERGROUND_FLOORS.forEach((floor) => {
    WORLD.SLOT_XS.forEach((x, idx) => {
      slots.push({ id: `${floor}-${idx + 1}`, floor, x, room: null, enabled: true, fatigue: 0 });
    });
  });
  return slots;
}

export function createInitialState(seed = 20261219): GameState {
  const safeSeed = Number.isFinite(seed) ? Math.floor(Math.abs(seed)) || 1 : 20261219;
  const state: GameState = {
    version: SAVE_VERSION,
    seed: safeSeed,
    rngState: safeSeed >>> 0,
    day: 1,
    phase: 'prep',
    phaseTimer: TIMING.PREP_DURATION,
    phaseDuration: TIMING.PREP_DURATION,
    fastForward: false,
    hordeWarning: false,
    activeModal: null,
    activeBuildSlotId: null,
    activeInspectTarget: null,
    resources: {
      food: 40,
      water: 40,
      scrap: 1200,
      electronics: 320,
      core: 80,
      rarePart: 40,
      gold: 600,
      ammo: 300,
    },
    bag: emptyResources(),
    player: {
      x: WORLD.BRAIN_X,
      y: WORLD.FLOOR_Y['0F'],
      floor: '0F',
      vx: 0,
      facing: -1,
      aimAngle: Math.PI,
      hp: 100,
      maxHp: 100,
      stamina: 100,
      maxStamina: 100,
      stress: 12,
      weapon: 'pistol',
      mag: {
        pistol: WEAPONS.pistol.magSize,
        crossbow: WEAPONS.crossbow.magSize,
        shotgun: WEAPONS.shotgun.magSize,
        pulse: WEAPONS.pulse.magSize,
        railgun: 0,
      },
      reloadTimer: 0,
      fireCd: 0,
      shoveCd: 0,
      smokeCount: 0,
      elevatorTarget: null,
      elevatorProgress: 0,
      neuralShockDays: 0,
      airlockTimer: 0,
      lastAirlockWindow: 0,
      animPhase: 0,
      recoilTimer: 0,
      shoveAnimTimer: 0,
      hurtTimer: 0,
    },
    shelter: {
      outerGateHp: OUTER_GATE_MAX_HP,
      outerGateMaxHp: OUTER_GATE_MAX_HP,
      outerGateLevel: 1,
      outerGateOpen: false,
      outerGateBreached: false,
      isolationGateHp: ISOLATION_GATE_MAX_HP,
      isolationGateMaxHp: ISOLATION_GATE_MAX_HP,
      isolationGateLevel: 1,
      isolationGateOpen: true,
      turretBuilt: false,
      turretLevel: 0,
      turretCooldown: 0,
      shockGridLevel: 0,
      shockGridCooldown: 0,
      rooftopLaserLevel: 0,
      rooftopLaserCooldown: 0,
      rooftopLaserAngle: Math.PI,
      droneLevel: 0,
      drone: {
        x: WORLD.DRONE_BAY_X,
        y: WORLD.DRONE_BAY_Y,
        vx: 0,
        targetX: WORLD.DRONE_BAY_X,
        fireCd: 0,
        scannedIds: [],
        active: false,
      },
      defenseFatigue: createDefaultDefenseFatigue(),
      unlockedFloors: { B1: false, B2: false, B3: false, B4: false, B5: false, B6: false, B7: false },
      mountainFortressMigrated: false,
      slots: createRoomSlots(),
      traps: [
        { id: 'trap-1', x: WORLD.TRAP_XS[0], hp: 0, maxHp: 120, kind: null },
        { id: 'trap-2', x: WORLD.TRAP_XS[1], hp: 0, maxHp: 120, kind: null },
      ],
      interiorDefenses: createDefaultInteriorDefenses(),
      decor: createDefaultDecor(),
      rockGrid: createDefaultRockGrid(),
      bots: createDefaultBots(),
      botHubLevel: 1,
      plannedZones: [],
      mountainWidthTier: 1,
      deepStrataTier: 0,
      mountains: createDefaultMountains(),
      superweapons: createDefaultSuperweapons(),
      mountainEvent: null,
      powerCapacity: BASE_SHELTER_POWER_W,
      powerLoad: 0,
      batteryWh: 0,
      batteryMaxWh: 0,
      ventCapacity: BASE_SHELTER_VENT,
      ventLoad: 0,
      airQuality: 96,
      blackout: false,
    },
    tech: {
      skills: {
        stamina: false,
        regen: false,
        fast_reload: false,
        heavy_shove: false,
        smoke: false,
        weak_point: false,
      },
      blueprints: {
        crossbow: false,
        shotgun: false,
        pulse: false,
        railgun: false,
      },
      modules: {
        b1_excavation: false,
        turret_isolation: false,
        b2_excavation: false,
        b3_excavation: false,
        b4_excavation: false,
        b5_excavation: false,
        aerial_defense: false,
        mountain_vein: false,
        quantum_shield: false,
        orbital_relay: false,
      },
      craftedWeapons: {
        pistol: true,
        crossbow: false,
        shotgun: false,
        pulse: false,
        railgun: false,
      },
    },
    intel: createDefaultIntel(),
    survivors: createDefaultSurvivors(),
    bossSpawnedDay: 0,
    raiderRaidDay: 0,
    zombies: [],
    raiders: [],
    projectiles: [],
    lootNodes: createDefaultLootNodes(),
    smokeClouds: [],
    tracers: [],
    laserBeams: [],
    sonicPulses: [],
    floatingTexts: [],
    audioQueue: [],
    logs: [
      {
        id: 1,
        time: 'D1 醒来',
        level: 'info',
        text: '重生醒来，废料解析智脑已激活。先巡检地面安全屋或按 E 使用智脑台，随时可跳过准备开启第一次外出窗口。',
      },
    ],
    nextLogId: 2,
    windowStartSnapshot: '',
    victory: {
      achieved: false,
      continuingEndless: false,
      daysSurvived: 1,
      selfSufficient: false,
      securityGrade: 'B',
    },
    elapsedTime: 0,
    spawnTimer: 1.5,
    nextEntityId: 100,
    muted: false,
    bgmMuted: false,
    safeBannerTimer: 0,
    safeBannerText: '',
    gateImpactTimer: 0,
    cameraShake: 0,
    gameOverReason: '',
    intruderAlarmCooldown: 0,
    weather: createDefaultWeather('clear'),
    stats: createDefaultStats(),
    achievements: createDefaultAchievements(),
    achievementToast: null,
  };
  return state;
}

export function captureWindowSnapshot(state: GameState): string {
  const clone: GameState = JSON.parse(JSON.stringify(state));
  clone.windowStartSnapshot = '';
  clone.tracers = [];
  clone.laserBeams = [];
  clone.sonicPulses = [];
  clone.floatingTexts = [];
  clone.audioQueue = [];
  return JSON.stringify(clone);
}

export function serializeState(state: GameState): string {
  return JSON.stringify({
    ...state,
    tracers: [],
    laserBeams: [],
    sonicPulses: [],
    floatingTexts: [],
    audioQueue: [],
  });
}

export function deserializeState(raw: string): GameState | null {
  try {
    const parsed = JSON.parse(raw) as Partial<GameState>;
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.version !== SAVE_VERSION) return null;
    if (typeof parsed.phaseDuration !== 'number' || !Number.isFinite(parsed.phaseDuration) || parsed.phaseDuration <= 0) {
      return null;
    }
    if (typeof parsed.phaseTimer !== 'number' || !Number.isFinite(parsed.phaseTimer)) return null;
    if (!parsed.player || !parsed.player.mag || typeof parsed.player.x !== 'number') return null;
    if (!parsed.shelter || !Array.isArray(parsed.shelter.slots) || !Array.isArray(parsed.shelter.traps)) return null;
    if (!parsed.shelter.unlockedFloors || typeof parsed.shelter.unlockedFloors.B1 !== 'boolean') return null;
    if (!parsed.tech || !parsed.tech.skills || !parsed.tech.blueprints || !parsed.tech.modules || !parsed.tech.craftedWeapons) {
      return null;
    }
    if (!parsed.resources || !parsed.bag || !parsed.victory || typeof parsed.victory.achieved !== 'boolean') {
      return null;
    }
    if (!Array.isArray(parsed.lootNodes) || !Array.isArray(parsed.zombies) || !Array.isArray(parsed.projectiles) || !Array.isArray(parsed.smokeClouds) || !Array.isArray(parsed.logs)) {
      return null;
    }
    const shelter = parsed.shelter;
    if (typeof shelter.outerGateMaxHp === 'number' && shelter.outerGateMaxHp < OUTER_GATE_MAX_HP) {
      const ratio = Math.max(
        0,
        Math.min(1, (shelter.outerGateHp ?? shelter.outerGateMaxHp) / Math.max(1, shelter.outerGateMaxHp)),
      );
      shelter.outerGateMaxHp = OUTER_GATE_MAX_HP;
      shelter.outerGateHp = shelter.outerGateBreached ? 0 : Math.round(OUTER_GATE_MAX_HP * ratio);
    }
    if (typeof shelter.isolationGateMaxHp === 'number' && shelter.isolationGateMaxHp < ISOLATION_GATE_MAX_HP) {
      const isoRatio = Math.max(
        0,
        Math.min(1, (shelter.isolationGateHp ?? shelter.isolationGateMaxHp) / Math.max(1, shelter.isolationGateMaxHp)),
      );
      shelter.isolationGateMaxHp = ISOLATION_GATE_MAX_HP;
      shelter.isolationGateHp = Math.round(ISOLATION_GATE_MAX_HP * isoRatio);
    }
    if (typeof shelter.outerGateLevel !== 'number') shelter.outerGateLevel = 1;
    if (typeof shelter.isolationGateLevel !== 'number') shelter.isolationGateLevel = 1;
    if (typeof shelter.turretLevel !== 'number') {
      shelter.turretLevel = shelter.turretBuilt ? 1 : 0;
    }
    if (typeof shelter.shockGridLevel !== 'number') shelter.shockGridLevel = 0;
    if (typeof shelter.shockGridCooldown !== 'number') shelter.shockGridCooldown = 0;
    if (typeof shelter.rooftopLaserLevel !== 'number') shelter.rooftopLaserLevel = 0;
    if (typeof shelter.rooftopLaserCooldown !== 'number') shelter.rooftopLaserCooldown = 0;
    if (typeof shelter.rooftopLaserAngle !== 'number') shelter.rooftopLaserAngle = Math.PI;
    if (typeof shelter.droneLevel !== 'number') shelter.droneLevel = 0;
    if (!shelter.drone) {
      shelter.drone = {
        x: WORLD.DRONE_BAY_X,
        y: WORLD.DRONE_BAY_Y,
        vx: 0,
        targetX: WORLD.DRONE_BAY_X,
        fireCd: 0,
        scannedIds: [],
        active: false,
      };
    }
    if (parsed.tech?.modules && typeof parsed.tech.modules.aerial_defense !== 'boolean') {
      parsed.tech.modules.aerial_defense = false;
    }
    if (parsed.tech?.modules) {
      if (typeof parsed.tech.modules.b3_excavation !== 'boolean') parsed.tech.modules.b3_excavation = false;
      if (typeof parsed.tech.modules.b4_excavation !== 'boolean') parsed.tech.modules.b4_excavation = false;
      if (typeof parsed.tech.modules.b5_excavation !== 'boolean') parsed.tech.modules.b5_excavation = false;
      if (typeof parsed.tech.modules.quantum_shield !== 'boolean') parsed.tech.modules.quantum_shield = false;
      if (typeof parsed.tech.modules.orbital_relay !== 'boolean') parsed.tech.modules.orbital_relay = false;
    }
    if (!Array.isArray(shelter.interiorDefenses) || shelter.interiorDefenses.length === 0) {
      shelter.interiorDefenses = createDefaultInteriorDefenses();
    } else {
      const defInt = createDefaultInteriorDefenses();
      for (const d of defInt) {
        if (!shelter.interiorDefenses.some((x) => x.id === d.id)) {
          shelter.interiorDefenses.push(d);
        }
      }
    }
    if (!shelter.decor || typeof shelter.decor !== 'object') {
      shelter.decor = createDefaultDecor();
    } else {
      const defDecor = createDefaultDecor();
      shelter.decor = {
        lightingTheme: shelter.decor.lightingTheme ?? defDecor.lightingTheme,
        unlocked: { ...defDecor.unlocked, ...(shelter.decor.unlocked ?? {}) },
      };
    }
    const defaultNodes = createDefaultLootNodes();
    for (const node of defaultNodes) {
      if (node.isExpedition && !parsed.lootNodes.some((n) => n.id === node.id)) {
        parsed.lootNodes.push(node);
      }
    }
    for (const slot of shelter.slots) {
      if (typeof slot.fatigue !== 'number') {
        slot.fatigue = 0;
      }
    }
    const baseDefFatigue = createDefaultDefenseFatigue();
    if (shelter.defenseFatigue && typeof shelter.defenseFatigue === 'object') {
      for (const k of Object.keys(baseDefFatigue) as DefenseFatigueKey[]) {
        const val = shelter.defenseFatigue[k];
        if (typeof val === 'number') baseDefFatigue[k] = val;
      }
    }
    shelter.defenseFatigue = baseDefFatigue;
    for (const floor of UNDERGROUND_FLOORS) {
      if (typeof shelter.unlockedFloors[floor] !== 'boolean') {
        shelter.unlockedFloors[floor] = false;
      }
      WORLD.SLOT_XS.forEach((x, idx) => {
        const slotId = `${floor}-${idx + 1}`;
        if (!shelter.slots.some((s) => s.id === slotId)) {
          shelter.slots.push({ id: slotId, floor, x, room: null, enabled: true, fatigue: 0 });
        }
      });
    }
    if (typeof shelter.mountainFortressMigrated !== 'boolean') {
      shelter.mountainFortressMigrated = false;
    }
    if (!Array.isArray(shelter.rockGrid) || shelter.rockGrid.length === 0) {
      const grid = createDefaultRockGrid();
      for (const cell of grid) {
        if (shelter.unlockedFloors[cell.floor]) {
          cell.state = 'dug';
          cell.hp = 0;
        }
      }
      shelter.rockGrid = grid;
    }
    if (!Array.isArray(shelter.bots) || shelter.bots.length === 0) {
      shelter.bots = createDefaultBots();
    }
    if (typeof shelter.botHubLevel !== 'number') {
      shelter.botHubLevel = 1;
    }
    if (!Array.isArray(shelter.plannedZones)) {
      shelter.plannedZones = [];
    }
    if (typeof shelter.unlockedFloors.B6 !== 'boolean') shelter.unlockedFloors.B6 = false;
    if (typeof shelter.unlockedFloors.B7 !== 'boolean') shelter.unlockedFloors.B7 = false;
    if (typeof shelter.mountainWidthTier !== 'number') shelter.mountainWidthTier = 1;
    if (typeof shelter.deepStrataTier !== 'number') shelter.deepStrataTier = 0;
    if (!Array.isArray(shelter.mountains) || shelter.mountains.length === 0) {
      shelter.mountains = createDefaultMountains();
    } else {
      for (const m of shelter.mountains) {
        if (typeof m.outpostBuilt !== 'boolean') m.outpostBuilt = m.id === 'mt_main';
        if (typeof m.dispatchCd !== 'number') m.dispatchCd = 0;
      }
    }
    if (!shelter.superweapons || typeof shelter.superweapons !== 'object') {
      shelter.superweapons = createDefaultSuperweapons();
    }
    if (shelter.mountainEvent === undefined) {
      shelter.mountainEvent = null;
    }
    if (typeof parsed.player.mag.railgun !== 'number') parsed.player.mag.railgun = 0;
    if (typeof parsed.tech.blueprints.railgun !== 'boolean') parsed.tech.blueprints.railgun = false;
    if (typeof parsed.tech.craftedWeapons.railgun !== 'boolean') parsed.tech.craftedWeapons.railgun = false;
    const baseIntel = createDefaultIntel();
    if (parsed.intel && typeof parsed.intel === 'object') {
      for (const tier of ZOMBIE_TIERS) {
        const entry = parsed.intel[tier];
        if (entry) {
          baseIntel[tier] = {
            kills: typeof entry.kills === 'number' ? entry.kills : 0,
            analyzed: Boolean(entry.analyzed),
          };
        }
      }
    }
    const defaultSurvs = createDefaultSurvivors();
    const survivors: SurvivorNpc[] =
      Array.isArray(parsed.survivors) && parsed.survivors.length > 0
        ? parsed.survivors.map((s) => ({ ...s }))
        : defaultSurvs;
    for (const def of defaultSurvs) {
      if (!survivors.some((s) => s.id === def.id)) {
        survivors.push(def);
      }
    }
    return {
      ...parsed,
      intel: baseIntel,
      survivors,
      bossSpawnedDay: typeof parsed.bossSpawnedDay === 'number' ? parsed.bossSpawnedDay : 0,
      raiderRaidDay: typeof parsed.raiderRaidDay === 'number' ? parsed.raiderRaidDay : 0,
      raiders: Array.isArray(parsed.raiders) ? parsed.raiders : [],
      bgmMuted: Boolean(parsed.bgmMuted),
      gameOverReason: parsed.gameOverReason ?? '',
      intruderAlarmCooldown: parsed.intruderAlarmCooldown ?? 0,
      weather:
        parsed.weather && typeof parsed.weather === 'object'
          ? { ...createDefaultWeather(parsed.weather.kind ?? 'clear'), ...parsed.weather }
          : createDefaultWeather('clear'),
      stats: { ...createDefaultStats(), ...(parsed.stats ?? {}) },
      achievements: { ...createDefaultAchievements(), ...(parsed.achievements ?? {}) },
      achievementToast: parsed.achievementToast ?? null,
      activeInspectTarget: null,
      tracers: [],
      laserBeams: [],
      sonicPulses: [],
      floatingTexts: [],
      audioQueue: [],
    } as GameState;
  } catch {
    return null;
  }
}

export function loadOrCreateState(
  storage: Pick<Storage, 'getItem' | 'removeItem'>,
  search: string,
): GameState {
  const params = new URLSearchParams(search);
  const seedRaw = params.get('seed');
  const parsedSeed = seedRaw !== null && seedRaw.trim() !== '' ? Number(seedRaw) : undefined;
  const forceNew = params.has('new');

  if (forceNew) {
    try {
      storage.removeItem(STORAGE_KEY);
    } catch {
      // ignore storage errors in restricted environments
    }
    return createInitialState(parsedSeed);
  }

  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw) {
      const loaded = deserializeState(raw);
      if (loaded) {
        if (parsedSeed !== undefined && Number.isFinite(parsedSeed)) {
          loaded.seed = Math.floor(Math.abs(parsedSeed)) || 1;
          loaded.rngState = loaded.seed >>> 0;
        }
        return loaded;
      }
      storage.removeItem(STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }

  return createInitialState(parsedSeed);
}

export function saveState(storage: Pick<Storage, 'setItem'>, state: GameState): void {
  try {
    storage.setItem(STORAGE_KEY, serializeState(state));
  } catch {
    // ignore quota errors
  }
}
