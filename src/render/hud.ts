import {
  ACHIEVEMENTS,
  ACHIEVEMENT_IDS,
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
  MODULES,
  MOUNTAIN_MIGRATION_COST,
  MOUNTAIN_RANGES,
  MOUNTAIN_WIDTH_TIERS,
  OUTPOST_BUILD_COSTS,
  ROOMS,
  ROOM_LEVEL_MULTS,
  SKILLS,
  TUNNEL_LEVEL_MULTS,
  TUNNEL_UPGRADE_COSTS,
  WEATHER_META,
  WEAPONS,
  WORLD,
  ZOMBIE_INTEL_INFO,
  ZOMBIE_TIERS,
  ZOMBIE_TYPES,
} from '../core/constants';
import {
  computeDaylightState,
  computeIntruderAlert,
  computeShelterMetrics,
  getActiveRockCols,
  getActiveUndergroundFloors,
  getFacilityEfficiency,
  getMountainBonusState,
  getSlotAreaMult,
} from '../core/simulation';
import {
  getInteriorDefenseUpgradeCost,
  getRoomUpgradeCost,
  isRoomAllowedOnFloor,
} from '../systems/shelter';
import type {
  ActionResult,
  BlueprintId,
  BotMode,
  DecorItemId,
  DefenseFatigueKey,
  DefenseUpgradeId,
  FloorId,
  GameState,
  InspectTarget,
  InteriorDefenseKind,
  LightingTheme,
  ModuleId,
  MountainId,
  PlannerTool,
  Resources,
  RoomType,
  SkillId,
  SurvivorRole,
  UndergroundFloorId,
  WeaponId,
  WeatherKind,
  ZombieTier,
} from '../core/types';

export interface HudCallbacks {
  onSkipPrep: () => void;
  onCommitWindow: () => void;
  onToggleFastForward: () => void;
  onToggleBgm: () => void;
  onToggleMute: () => void;
  onOpenModal: (modal: GameState['activeModal'], slotId?: string | null) => void;
  onUnlockSkill: (id: SkillId) => ActionResult;
  onUnlockBlueprint: (id: BlueprintId) => ActionResult;
  onUnlockModule: (id: ModuleId) => ActionResult;
  onExcavateFloor: (floor: UndergroundFloorId) => ActionResult;
  onGrantTestResources: () => ActionResult;
  onAnalyzeIntel: (tier: ZombieTier) => ActionResult;
  onAssignSurvivor: (survivorId: string, role: SurvivorRole) => ActionResult;
  onMigrateMountain: () => ActionResult;
  onSpawnBossTest: () => ActionResult;
  onSpawnRaiderTest: () => ActionResult;
  onBuildRoom: (slotId: string, room: RoomType) => ActionResult;
  onDemolishRoom: (slotId: string) => ActionResult;
  onToggleRoom: (slotId: string) => ActionResult;
  onMaintainRoom: (slotId: string) => ActionResult;
  onMaintainDefense: (key: DefenseFatigueKey) => ActionResult;
  onMaintainAll: () => ActionResult;
  onDeployInteriorDefense: (slotId: string, kind: InteriorDefenseKind) => ActionResult;
  onRepairInteriorDefense: (slotId: string) => ActionResult;
  onDismantleInteriorDefense: (slotId: string) => ActionResult;
  onUnlockDecor: (id: DecorItemId) => ActionResult;
  onSetLightingTheme: (theme: LightingTheme) => ActionResult;
  onSetWeatherTest: (kind: WeatherKind) => ActionResult;
  onTriggerLightning: () => ActionResult;
  onTogglePlanner: () => void;
  onSetPlannerTool: (tool: PlannerTool) => void;
  onApplyFloorTemplate: (floor: UndergroundFloorId) => ActionResult;
  onUpgradeBotHub: () => ActionResult;
  onBuyBot: () => ActionResult;
  onSetBotMode: (botId: string, mode: BotMode) => ActionResult;
  onBuildCustomZone: (
    floor: UndergroundFloorId,
    colStart: number,
    colEnd: number,
    room: RoomType,
  ) => ActionResult;
  onUpgradeRoom: (slotId: string) => ActionResult;
  onUpgradeInteriorDefense: (slotId: string) => ActionResult;
  onExpandMountainWidth: () => ActionResult;
  onExpandDeepStrata: () => ActionResult;
  onStartMountainTunnel: (targetId: MountainId) => ActionResult;
  onUpgradeMountainTunnel: (targetId: MountainId) => ActionResult;
  onTriggerOrbitalStrike: () => ActionResult;
  onTriggerEmpPulse: () => ActionResult;
  onBuildMountainOutpost: (targetId: MountainId) => ActionResult;
  onDispatchMountainTrain: (targetId: MountainId) => ActionResult;
  onTriggerMountainEventTest: () => ActionResult;
  onResolveMountainEvent: (choice: 'mitigate' | 'harvest') => ActionResult;
  onExportSave: () => string;
  onImportSave: (raw: string) => ActionResult;
  getPlannerState: () => {
    tool: PlannerTool;
    pendingZone: { floor: UndergroundFloorId; colStart: number; colEnd: number } | null;
  };
  onRescueTestSurvivor: () => ActionResult;
  onCraftWeapon: (id: BlueprintId) => ActionResult;
  onCraftSupplies: (kind: 'ammo' | 'smoke' | 'barricade' | 'wire_trap' | 'electronics') => ActionResult;
  onBuildTurret: () => ActionResult;
  onUpgradeDefense: (id: DefenseUpgradeId) => ActionResult;
  onRepair: (target: 'outer' | 'isolation' | string) => ActionResult;
  onToggleOuterGate: () => ActionResult;
  onToggleIsolationGate: () => ActionResult;
  onRideElevator: (floor: FloorId) => ActionResult;
  onUseAirlock: () => ActionResult;
  onRestAtCot: (fastForward: boolean) => ActionResult;
  onMarkRockCell: (floor: UndergroundFloorId, col: number, mark: boolean) => ActionResult;
  onContinueEndless: () => void;
  onContinueRebirth: () => void;
  onRestartNew: () => void;
  onSelectWeapon: (w: WeaponId) => void;
  getZoom: () => number;
}

export interface GuidanceObjective {
  text: string;
  urgency: 'normal' | 'warn' | 'danger';
}

/**
 * Pure contextual guidance helper giving the player one clear next action
 * so they never feel lost among mechanics or modals.
 */
export function computeGuidanceObjective(state: GameState): GuidanceObjective {
  const alert = computeIntruderAlert(state);
  if (alert.level === 'intruder') {
    return {
      text: `🚨 室内入侵 (${alert.insideCount})！左键瞄准射击清除，或按 [E] 闭合隔离闸`,
      urgency: 'danger',
    };
  }
  if (state.shelter.blackout) {
    return {
      text: '⚡ 基地断电！按 [B]→地下基建 扩建发电机，或右键高耗电设施暂时断电',
      urgency: 'danger',
    };
  }
  if (state.phase === 'locked_out') {
    return {
      text: '☠ 闸门超时锁死！利用走位与射击坚持求生，阵亡后将保留科技重生',
      urgency: 'danger',
    };
  }
  if (state.shelter.outerGateBreached) {
    return {
      text: '🚨 防爆外闸已击穿！先清怪并打开「工坊/防线」立即抢修外闸',
      urgency: 'danger',
    };
  }
  if (state.phase === 'prep') {
    return {
      text: '🎯 醒来初检：点右上「立即开门探索」外出搜刮，或按 [B] 先在智脑解析科技',
      urgency: 'normal',
    };
  }
  if (state.phase === 'window') {
    if (state.player.x >= 0) {
      return {
        text: '🚪 探索窗口开启：按 [A] 向左出门搜刮废料/救人，倒计时归零前务必返回！',
        urgency: 'warn',
      };
    }
    if (state.phaseTimer <= 25) {
      return {
        text: `⏱ 窗口仅剩 ${Math.ceil(state.phaseTimer)}s！立刻按 [D] 冲回右侧防爆门！`,
        urgency: 'danger',
      };
    }
    return {
      text: '🔫 废土探索中：左键射击清怪，靠近物资点按住 [E] 搜刮（满载随时按 [D] 撤回）',
      urgency: 'normal',
    };
  }

  // Closed safe phase guidance
  const hasFatigued =
    state.shelter.slots.some((s) => s.room && (s.fatigue ?? 0) >= 85) ||
    Object.values(state.shelter.defenseFatigue ?? {}).some((v) => v >= 85);
  if (hasFatigued) {
    return {
      text: '🔧 有设施严重过劳：按 [B]→基建 一键维护，或派遣幸存者/工程机器人自动保养',
      urgency: 'warn',
    };
  }
  if (!state.shelter.unlockedFloors.B1) {
    return {
      text: '⛏ 安全封闭期：按 [B] 解锁并掘进 B1 地下层，或点击 [8x] 快进至下次探索窗口',
      urgency: 'normal',
    };
  }
  const hasSelfSustainedRoom = state.shelter.slots.some(
    (s) => s.room === 'water_purifier' || s.room === 'hydroponics' || s.room === 'workshop',
  );
  if (!hasSelfSustainedRoom) {
    return {
      text: '🏗 已打通地下层：按 [W/S] 乘电梯下楼或按 [B]→基建 建造工坊/水培舱/净水室',
      urgency: 'normal',
    };
  }
  if (state.day >= 5 && !state.shelter.mountainFortressMigrated) {
    return {
      text: '👑 终局临近：加固外闸与炮塔，在智脑解锁「深山岩脉」完成主堡垒迁移',
      urgency: 'warn',
    };
  }
  return {
    text: '🛡 安全封闭期：按 [B] 发展科技基建、右键任意设备管理，或点 [8x] 加速守夜',
    urgency: 'normal',
  };
}

function formatSec(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function formatCost(cost: Partial<Resources>): string {
  const labels: Record<string, string> = {
    food: '食物',
    water: '净水',
    scrap: '废料',
    electronics: '电子',
    core: '晶核',
    rarePart: '高阶残骸',
    gold: '金币',
    ammo: '弹药',
  };
  return Object.entries(cost)
    .map(([k, v]) => `${labels[k] ?? k} ${v}`)
    .join(' · ');
}

export class HudManager {
  private cb: HudCallbacks;
  private renderedLogIds = new Set<number>();
  private modalMessage = '';
  private saveDraft = '';
  private lastModalKey = '';
  private lastRadarKey = '';
  private currentModal: GameState['activeModal'] = null;
  private brainTab: 'tech' | 'build' | 'crew' | 'records' = 'tech';
  private workshopTab: 'defenses' | 'weapons' | 'interior' = 'defenses';

  private elDay = document.getElementById('hud-day')!;
  private elPhase = document.getElementById('hud-phase')!;
  private elTimer = document.getElementById('hud-timer')!;
  private elWeatherPill = document.getElementById('hud-weather')!;
  private elSafePill = document.getElementById('hud-safe-pill')!;
  private elTopScrap = document.getElementById('top-scrap')!;
  private elTopWater = document.getElementById('top-water')!;
  private elTopFood = document.getElementById('top-food')!;
  private elTopPower = document.getElementById('top-power')!;
  private elObjectiveBanner = document.getElementById('objective-banner')!;
  private elObjectiveText = document.getElementById('objective-text')!;
  private elSecurityMonitor = document.getElementById('security-monitor')!;
  private elMonitorSummary = document.getElementById('monitor-summary')!;
  private elSafeBanner = document.getElementById('safe-banner')!;
  private elAchievementToast = document.getElementById('achievement-toast')!;
  private elIntruderBanner = document.getElementById('intruder-banner')!;
  private elHordeBadge = document.getElementById('hud-horde-badge')!;
  private btnSkipPrep = document.getElementById('btn-skip-prep') as HTMLButtonElement;
  private btnCommitWindow = document.getElementById('btn-commit-window') as HTMLButtonElement;
  private btnOrbitalStrike = document.getElementById('btn-orbital-strike') as HTMLButtonElement;
  private btnEmpPulse = document.getElementById('btn-emp-pulse') as HTMLButtonElement;
  private btnFf = document.getElementById('btn-ff') as HTMLButtonElement;
  private btnOpenBrain = document.getElementById('btn-open-brain') as HTMLButtonElement;
  private btnPlanner = document.getElementById('btn-planner') as HTMLButtonElement;
  private btnOpenMountains = document.getElementById('btn-open-mountains') as HTMLButtonElement;
  private elPlannerToolbar = document.getElementById('planner-toolbar')!;
  private btnToolDig = document.getElementById('btn-tool-dig') as HTMLButtonElement;
  private btnToolZone = document.getElementById('btn-tool-zone') as HTMLButtonElement;
  private elPlannerBotStatus = document.getElementById('planner-bot-status')!;
  private btnPlannerExit = document.getElementById('btn-planner-exit') as HTMLButtonElement;
  private btnOpenWorkshop = document.getElementById('btn-open-workshop') as HTMLButtonElement;
  private btnBgm = document.getElementById('btn-bgm') as HTMLButtonElement;
  private btnMute = document.getElementById('btn-mute') as HTMLButtonElement;
  private elZoom = document.getElementById('hud-zoom')!;

  private btnToggleMonitor = document.getElementById('btn-toggle-monitor') as HTMLButtonElement;
  private elMonitorBody = document.getElementById('monitor-body')!;
  private elOuterGate = document.getElementById('m-outer-gate')!;
  private elIsoGate = document.getElementById('m-iso-gate')!;
  private elTraps = document.getElementById('m-traps')!;
  private elDefenses = document.getElementById('m-defenses')!;
  private elFatigue = document.getElementById('m-fatigue')!;
  private elPower = document.getElementById('m-power')!;
  private elBattery = document.getElementById('m-battery')!;
  private elAir = document.getElementById('m-air')!;
  private elWater = document.getElementById('m-water')!;
  private elFood = document.getElementById('m-food')!;
  private elMonitorWeather = document.getElementById('m-weather')!;
  private elZombies = document.getElementById('m-zombies')!;
  private elScrap = document.getElementById('r-scrap')!;
  private elElec = document.getElementById('r-elec')!;
  private elCore = document.getElementById('r-core')!;
  private elRare = document.getElementById('r-rare')!;
  private elGold = document.getElementById('r-gold')!;
  private elGoalList = document.getElementById('m-goal-checklist')!;
  private elRadarStatus = document.getElementById('radar-status')!;
  private elReconRadar = document.getElementById('recon-radar')!;
  private elBossBar = document.getElementById('boss-bar')!;
  private elBossName = document.getElementById('boss-name')!;
  private elBossHpText = document.getElementById('boss-hp-text')!;
  private elBossHpFill = document.getElementById('boss-hp-fill') as HTMLElement;

  private elHpText = document.getElementById('s-hp')!;
  private elStamText = document.getElementById('s-stamina')!;
  private elStressText = document.getElementById('s-stress')!;
  private barHp = document.getElementById('bar-hp') as HTMLElement;
  private barStamina = document.getElementById('bar-stamina') as HTMLElement;
  private barStress = document.getElementById('bar-stress') as HTMLElement;
  private elMag = document.getElementById('s-mag')!;
  private elAmmo = document.getElementById('s-ammo')!;
  private elSmoke = document.getElementById('s-smoke')!;
  private elWeaponsStrip = document.getElementById('weapons-strip')!;
  private elBagStrip = document.getElementById('bag-strip')!;
  private elShockBadge = document.getElementById('shock-badge')!;
  private elLog = document.getElementById('event-log')!;
  private elPrompt = document.getElementById('interaction-prompt')!;
  private elModalOverlay = document.getElementById('modal-overlay')!;
  private elModalCard = document.getElementById('modal-card')!;

  constructor(callbacks: HudCallbacks) {
    this.cb = callbacks;
    this.bindStaticEvents();
  }

  private bindStaticEvents(): void {
    this.btnSkipPrep.addEventListener('click', () => this.cb.onSkipPrep());
    this.btnCommitWindow.addEventListener('click', () => this.cb.onCommitWindow());
    this.btnOrbitalStrike.addEventListener('click', () => this.cb.onTriggerOrbitalStrike());
    this.btnEmpPulse.addEventListener('click', () => this.cb.onTriggerEmpPulse());
    this.btnFf.addEventListener('click', () => this.cb.onToggleFastForward());
    this.btnBgm.addEventListener('click', () => this.cb.onToggleBgm());
    this.btnMute.addEventListener('click', () => this.cb.onToggleMute());
    this.btnOpenBrain.addEventListener('click', () => {
      this.modalMessage = '';
      this.cb.onOpenModal('brain', null);
    });
    this.btnOpenMountains.addEventListener('click', () => {
      this.modalMessage = '';
      this.cb.onOpenModal('mountains', null);
    });
    this.btnPlanner.addEventListener('click', () => this.cb.onTogglePlanner());
    this.btnToolDig.addEventListener('click', () => this.cb.onSetPlannerTool('dig'));
    this.btnToolZone.addEventListener('click', () => this.cb.onSetPlannerTool('zone'));
    this.btnPlannerExit.addEventListener('click', () => this.cb.onSetPlannerTool('none'));
    this.elPlannerToolbar.querySelectorAll<HTMLElement>('[data-tpl]').forEach((el) => {
      el.addEventListener('click', () => {
        const floor = el.dataset.tpl as UndergroundFloorId;
        this.cb.onApplyFloorTemplate(floor);
      });
    });
    this.btnOpenWorkshop.addEventListener('click', () => {
      this.modalMessage = '';
      this.cb.onOpenModal('workshop', null);
    });
    this.btnToggleMonitor.addEventListener('click', () => this.toggleMonitor());
    this.elWeaponsStrip.querySelectorAll<HTMLElement>('[data-w]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const w = chip.dataset.w as WeaponId;
        if (w) this.cb.onSelectWeapon(w);
      });
    });

    this.elModalOverlay.addEventListener('click', (e) => {
      if (e.target === this.elModalOverlay) {
        if (this.currentModal !== 'victory' && this.currentModal !== 'gameover') {
          this.cb.onOpenModal(null, null);
        }
        return;
      }
      const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
      if (!btn) return;
      const action = btn.dataset.action!;
      const arg = btn.dataset.arg ?? '';
      let res: ActionResult | null = null;

      if (action === 'close-modal') {
        this.cb.onOpenModal(null, null);
        return;
      } else if (action === 'switch-brain-tab') {
        if (arg === 'tech' || arg === 'build' || arg === 'crew' || arg === 'records') {
          this.brainTab = arg;
          this.modalMessage = '';
          this.lastModalKey = '';
        }
        return;
      } else if (action === 'switch-workshop-tab') {
        if (arg === 'defenses' || arg === 'weapons' || arg === 'interior') {
          this.workshopTab = arg;
          this.modalMessage = '';
          this.lastModalKey = '';
        }
        return;
      } else if (action === 'unlock-skill') res = this.cb.onUnlockSkill(arg as SkillId);
      else if (action === 'unlock-bp') res = this.cb.onUnlockBlueprint(arg as BlueprintId);
      else if (action === 'unlock-mod') res = this.cb.onUnlockModule(arg as ModuleId);
      else if (action === 'excavate') res = this.cb.onExcavateFloor(arg as UndergroundFloorId);
      else if (action === 'grant-test') res = this.cb.onGrantTestResources();
      else if (action === 'analyze-intel') res = this.cb.onAnalyzeIntel(arg as ZombieTier);
      else if (action === 'assign-role') {
        const [survivorId, role] = arg.split(':');
        res = this.cb.onAssignSurvivor(survivorId, role as SurvivorRole);
      } else if (action === 'migrate-mountain') res = this.cb.onMigrateMountain();
      else if (action === 'spawn-boss-test') {
        res = this.cb.onSpawnBossTest();
        if (res.ok) {
          this.lastModalKey = '';
          return;
        }
      } else if (action === 'spawn-raider-test') {
        res = this.cb.onSpawnRaiderTest();
        if (res.ok) {
          this.lastModalKey = '';
          return;
        }
      } else if (action === 'deploy-interior') {
        const [slotId, kind] = arg.split(':');
        res = this.cb.onDeployInteriorDefense(slotId, kind as InteriorDefenseKind);
      } else if (action === 'repair-interior') res = this.cb.onRepairInteriorDefense(arg);
      else if (action === 'dismantle-interior') res = this.cb.onDismantleInteriorDefense(arg);
      else if (action === 'unlock-decor') res = this.cb.onUnlockDecor(arg as DecorItemId);
      else if (action === 'set-lighting') res = this.cb.onSetLightingTheme(arg as LightingTheme);
      else if (action === 'set-weather') res = this.cb.onSetWeatherTest(arg as WeatherKind);
      else if (action === 'trigger-lightning') {
        res = this.cb.onTriggerLightning();
        if (res.ok) {
          this.lastModalKey = '';
          return;
        }
      } else if (action === 'apply-template') res = this.cb.onApplyFloorTemplate(arg as UndergroundFloorId);
      else if (action === 'upgrade-bot-hub') res = this.cb.onUpgradeBotHub();
      else if (action === 'buy-bot') res = this.cb.onBuyBot();
      else if (action === 'set-bot-mode') {
        const [botId, mode] = arg.split(':');
        res = this.cb.onSetBotMode(botId, mode as BotMode);
      } else if (action === 'build-custom-zone') {
        const [floor, c1, c2, room] = arg.split(':');
        res = this.cb.onBuildCustomZone(
          floor as UndergroundFloorId,
          Number(c1),
          Number(c2),
          room as RoomType,
        );
        if (res.ok) {
          this.cb.onOpenModal(null, null);
          return;
        }
      }
      else if (action === 'open-brain') {
        this.modalMessage = '';
        this.cb.onOpenModal('brain', null);
        return;
      } else if (action === 'open-workshop') {
        this.modalMessage = '';
        this.cb.onOpenModal('workshop', null);
        return;
      } else if (action === 'open-mountains') {
        this.modalMessage = '';
        this.cb.onOpenModal('mountains', null);
        return;
      } else if (action === 'open-planner-dig') {
        this.cb.onOpenModal(null, null);
        this.cb.onSetPlannerTool('dig');
        return;
      } else if (action === 'open-planner-zone') {
        this.cb.onOpenModal(null, null);
        this.cb.onSetPlannerTool('zone');
        return;
      } else if (action === 'upgrade-room') res = this.cb.onUpgradeRoom(arg);
      else if (action === 'upgrade-interior') res = this.cb.onUpgradeInteriorDefense(arg);
      else if (action === 'expand-width') res = this.cb.onExpandMountainWidth();
      else if (action === 'expand-depth') res = this.cb.onExpandDeepStrata();
      else if (action === 'start-tunnel') res = this.cb.onStartMountainTunnel(arg as MountainId);
      else if (action === 'upgrade-tunnel') res = this.cb.onUpgradeMountainTunnel(arg as MountainId);
      else if (action === 'build-outpost') res = this.cb.onBuildMountainOutpost(arg as MountainId);
      else if (action === 'dispatch-train') res = this.cb.onDispatchMountainTrain(arg as MountainId);
      else if (action === 'trigger-mt-event-test') res = this.cb.onTriggerMountainEventTest();
      else if (action === 'resolve-mt-event') {
        res = this.cb.onResolveMountainEvent(arg === 'harvest' ? 'harvest' : 'mitigate');
      } else if (action === 'export-save') {
        this.saveDraft = this.cb.onExportSave();
        this.modalMessage = '已生成当前完整存档 JSON，可直接复制备份';
        this.lastModalKey = '';
        return;
      } else if (action === 'import-save') {
        const ta = this.elModalCard.querySelector<HTMLTextAreaElement>('#save-json-input');
        res = this.cb.onImportSave(ta?.value ?? '');
        if (res.ok) this.saveDraft = '';
      }
      else if (action === 'open-slot') {
        this.modalMessage = '';
        this.cb.onOpenModal('build', arg);
        return;
      } else if (action === 'build-room') {
        const [slotId, room] = arg.split(':');
        res = this.cb.onBuildRoom(slotId, room as RoomType);
      } else if (action === 'demolish-room') res = this.cb.onDemolishRoom(arg);
      else if (action === 'toggle-room') res = this.cb.onToggleRoom(arg);
      else if (action === 'maintain-room') res = this.cb.onMaintainRoom(arg);
      else if (action === 'maintain-defense') res = this.cb.onMaintainDefense(arg as DefenseFatigueKey);
      else if (action === 'maintain-all') res = this.cb.onMaintainAll();
      else if (action === 'rescue-test') res = this.cb.onRescueTestSurvivor();
      else if (action === 'craft-weapon') res = this.cb.onCraftWeapon(arg as BlueprintId);
      else if (action === 'craft-supply') {
        res = this.cb.onCraftSupplies(arg as 'ammo' | 'smoke' | 'barricade' | 'wire_trap' | 'electronics');
      } else if (action === 'build-turret') res = this.cb.onBuildTurret();
      else if (action === 'upgrade-defense') res = this.cb.onUpgradeDefense(arg as DefenseUpgradeId);
      else if (action === 'repair') res = this.cb.onRepair(arg);
      else if (action === 'toggle-outer') res = this.cb.onToggleOuterGate();
      else if (action === 'toggle-iso') res = this.cb.onToggleIsolationGate();
      else if (action === 'ride-floor') {
        res = this.cb.onRideElevator(arg as FloorId);
        if (res.ok) {
          this.cb.onOpenModal(null, null);
          return;
        }
      } else if (action === 'use-airlock') res = this.cb.onUseAirlock();
      else if (action === 'rest-cot') res = this.cb.onRestAtCot(arg === 'ff');
      else if (action === 'mark-rock') {
        const [floor, colStr, flag] = arg.split(':');
        res = this.cb.onMarkRockCell(floor as UndergroundFloorId, Number(colStr), flag === '1');
      }
      else if (action === 'endless') {
        this.cb.onContinueEndless();
        return;
      } else if (action === 'continue-rebirth') {
        this.cb.onContinueRebirth();
        return;
      } else if (action === 'restart') {
        this.cb.onRestartNew();
        return;
      }

      if (res) {
        this.modalMessage = res.ok ? '操作完成' : (res.reason ?? '条件不足');
        this.lastModalKey = ''; // force modal refresh
      }
    });
  }

  toggleMonitor(): void {
    const collapsed = this.elMonitorBody.classList.toggle('hidden');
    this.elSecurityMonitor.classList.toggle('monitor-collapsed', collapsed);
    this.btnToggleMonitor.textContent = collapsed ? '详览 [Tab]' : '收起 [Tab]';
  }

  resetLogs(): void {
    this.renderedLogIds.clear();
    this.elLog.innerHTML = '';
    this.modalMessage = '';
    this.lastModalKey = '';
    this.currentModal = null;
  }

  render(state: GameState): void {
    this.currentModal = state.activeModal;
    const metrics = computeShelterMetrics(state);

    // Top Bar
    this.elDay.textContent = `第 ${state.day} 天`;
    const phaseMap: Record<GameState['phase'], string> = {
      prep: '醒来初检',
      window: '限时探索窗口',
      closed: '安全封闭期',
      locked_out: '超时封锁围杀',
    };
    this.elPhase.textContent = phaseMap[state.phase];
    this.elPhase.className = `badge phase-${state.phase}`;
    this.elTimer.textContent = formatSec(state.phaseTimer);

    const dl = computeDaylightState(state);
    const wKind = state.weather?.kind ?? 'clear';
    const wMeta = WEATHER_META[wKind];
    const weatherText = `${dl.icon} ${dl.label} · ${wMeta.icon}${wMeta.label}`;
    const weatherCls =
      wKind === 'blizzard'
        ? 'w-blizzard'
        : wKind === 'storm'
          ? 'w-storm'
          : dl.label === '黑夜'
            ? 'w-night'
            : dl.label === '黄昏' || dl.label === '破晓'
              ? 'w-dusk'
              : 'w-day';
    this.elWeatherPill.textContent = weatherText;
    this.elWeatherPill.className = `badge weather-pill ${weatherCls}`;
    this.elMonitorWeather.textContent = weatherText;

    const alert = computeIntruderAlert(state);
    const insideSealedPowered =
      state.player.x >= 0 &&
      !state.shelter.outerGateOpen &&
      !state.shelter.outerGateBreached &&
      !state.shelter.blackout &&
      alert.level !== 'intruder';
    if (alert.level === 'intruder') {
      this.elSafePill.textContent = `🚨 室内入侵 (${alert.insideCount})`;
      this.elSafePill.className = 'badge safe-pill safe-danger';
    } else if (insideSealedPowered) {
      if (state.resources.food <= 0 || state.resources.water <= 0) {
        this.elSafePill.textContent = '⚠ 补给耗尽 · 需外出';
        this.elSafePill.className = 'badge safe-pill safe-warn';
      } else {
        this.elSafePill.textContent = state.shelter.mountainFortressMigrated ? '🏔 深山主堡垒' : '🛡 安全域';
        this.elSafePill.className = 'badge safe-pill safe-ok';
      }
    } else if (state.shelter.blackout || state.shelter.outerGateBreached) {
      this.elSafePill.textContent = state.shelter.blackout ? '⚡ 基地断电' : '🚨 防线破损';
      this.elSafePill.className = 'badge safe-pill safe-danger';
    } else {
      this.elSafePill.textContent = state.player.x < 0 ? '☠ 危险废土' : '⚠ 闸门未闭';
      this.elSafePill.className = 'badge safe-pill safe-warn';
    }

    const showIntruder = alert.message !== '';
    this.elIntruderBanner.classList.toggle('hidden', !showIntruder);
    if (showIntruder) {
      this.elIntruderBanner.textContent = alert.message;
    }

    const bannerActive =
      !showIntruder &&
      (state.safeBannerTimer ?? 0) > 0 &&
      !state.shelter.outerGateOpen &&
      !state.shelter.outerGateBreached;
    this.elSafeBanner.classList.toggle('hidden', !bannerActive);
    if (bannerActive) {
      this.elSafeBanner.textContent =
        state.safeBannerText || '🛡 安全域已锁闭 · 外部威胁已隔绝';
    }

    const toast = state.achievementToast;
    const showToast = Boolean(toast && toast.ttl > 0);
    this.elAchievementToast.classList.toggle('hidden', !showToast);
    if (showToast && toast) {
      this.elAchievementToast.innerHTML = `<strong>${toast.title}</strong><div>${toast.desc}</div>`;
    }

    const boss = state.zombies.find((z) => z.tier === 'boss' && z.hp > 0);
    this.elBossBar.classList.toggle('hidden', !boss);
    if (boss) {
      this.elBossName.textContent = '👑 深渊领主（Boss 尸潮）';
      this.elBossHpText.textContent = `${Math.max(0, Math.round(boss.hp))} / ${boss.maxHp}`;
      this.elBossHpFill.style.width = `${Math.max(0, Math.min(100, (boss.hp / boss.maxHp) * 100))}%`;
    }

    this.elHordeBadge.classList.toggle('hidden', !state.hordeWarning);
    this.btnSkipPrep.classList.toggle('hidden', state.phase !== 'prep');
    this.btnCommitWindow.classList.toggle(
      'hidden',
      !(state.phase === 'window' && state.player.x >= 0),
    );
    const orbitalCd = state.shelter.superweapons?.orbitalCd ?? 0;
    const empCd = state.shelter.superweapons?.empCd ?? 0;
    this.btnOrbitalStrike.classList.toggle('hidden', !state.tech.modules.orbital_relay);
    this.btnOrbitalStrike.disabled = state.player.x < 0 || state.shelter.blackout || orbitalCd > 0;
    this.btnOrbitalStrike.textContent = orbitalCd > 0 ? `☄ 轨道打击 (${Math.ceil(orbitalCd)}s)` : '☄ 轨道打击 [O]';
    this.btnEmpPulse.classList.toggle('hidden', !state.tech.modules.quantum_shield);
    this.btnEmpPulse.disabled = state.player.x < 0 || state.shelter.blackout || empCd > 0;
    this.btnEmpPulse.textContent = empCd > 0 ? `⚡ EMP波 (${Math.ceil(empCd)}s)` : '⚡ EMP波 [P]';
    this.btnFf.classList.toggle('hidden', state.phase !== 'prep' && state.phase !== 'closed');
    this.btnFf.classList.toggle('active', state.fastForward);
    this.btnFf.textContent = state.fastForward ? '8x 中' : '8x';
    this.btnOpenBrain.disabled = state.player.x < 0;
    this.btnPlanner.disabled = state.player.x < 0;
    const showMountains =
      Boolean(state.shelter.unlockedFloors.B1) ||
      Boolean(state.tech.modules.mountain_vein) ||
      (state.shelter.mountains ?? []).some((m) => m.id !== 'mt_main' && m.status !== 'undiscovered');
    this.btnOpenMountains.classList.toggle('hidden', !showMountains);
    this.btnOpenMountains.disabled = state.player.x < 0;
    this.btnOpenWorkshop.disabled = state.player.x < 0;

    // Inline top-bar resource pills
    this.elTopScrap.textContent = String(Math.floor(state.resources.scrap));
    this.elTopWater.textContent = state.resources.water.toFixed(1).replace(/\.0$/, '');
    this.elTopFood.textContent = state.resources.food.toFixed(1).replace(/\.0$/, '');
    this.elTopPower.textContent = state.shelter.blackout
      ? '停电!'
      : `${metrics.powerLoad}/${metrics.powerCapacity}W`;

    // Live single-line objective banner
    const obj = computeGuidanceObjective(state);
    this.elObjectiveText.textContent = obj.text;
    this.elObjectiveBanner.className = `hud-panel objective-banner obj-${obj.urgency}`;

    // Compact collapsed monitor summary
    const gatePct = state.shelter.outerGateBreached
      ? 0
      : Math.round((state.shelter.outerGateHp / Math.max(1, state.shelter.outerGateMaxHp)) * 100);
    const totalThreat =
      state.zombies.filter((z) => z.hp > 0).length +
      (state.raiders ?? []).filter((r) => r.hp > 0).length;
    this.elMonitorSummary.textContent = `🛡 外闸 ${gatePct}% · 敌 ${totalThreat}`;

    const pState = this.cb.getPlannerState();
    const planning = pState.tool !== 'none' && state.player.x >= 0;
    this.btnPlanner.classList.toggle('active', planning);
    this.elPlannerToolbar.classList.toggle('hidden', !planning);
    if (planning) {
      this.btnToolDig.classList.toggle('active', pState.tool === 'dig');
      this.btnToolZone.classList.toggle('active', pState.tool === 'zone');
      const deepTier = state.shelter.deepStrataTier ?? 0;
      const b6Btn = this.elPlannerToolbar.querySelector<HTMLElement>('[data-tpl="B6"]');
      const b7Btn = this.elPlannerToolbar.querySelector<HTMLElement>('[data-tpl="B7"]');
      if (b6Btn) b6Btn.classList.toggle('hidden', deepTier < 1);
      if (b7Btn) b7Btn.classList.toggle('hidden', deepTier < 2);
      const bots = state.shelter.bots ?? [];
      const busy = bots.filter((b) => b.activity === 'digging' || b.activity === 'maintaining').length;
      this.elPlannerBotStatus.textContent = `🤖 ${bots.length}台 (${busy}作业中) · ${bots[0]?.taskText ?? '待命'}`;
    }
    this.btnBgm.textContent = state.bgmMuted ? '🔇' : '🎵';
    this.btnBgm.title = state.bgmMuted ? '背景音乐：已关闭（点击开启）' : '背景音乐：已开启（点击关闭）';
    this.btnMute.textContent = state.muted ? '🔕' : '🔊';
    this.btnMute.title = state.muted ? '音效：已静音（点击开启）' : '音效：已开启（点击静音）';
    this.elZoom.textContent = `${this.cb.getZoom().toFixed(2)}x`;

    // Security Monitor
    this.elOuterGate.textContent = state.shelter.outerGateBreached
      ? '已破损'
      : `${Math.round(state.shelter.outerGateHp)}/${state.shelter.outerGateMaxHp}`;
    this.elIsoGate.textContent = !state.tech.modules.turret_isolation
      ? '未解锁'
      : state.shelter.isolationGateOpen
        ? `开启 (${Math.round(state.shelter.isolationGateHp)})`
        : `已锁闭隔离 (${Math.round(state.shelter.isolationGateHp)})`;
    const activeTraps = state.shelter.traps.filter((t) => t.kind && t.hp > 0).length;
    this.elTraps.textContent = `${activeTraps} / 2`;
    const defTags = [`门Lv.${state.shelter.outerGateLevel ?? 1}`];
    if ((state.shelter.shockGridLevel ?? 0) > 0) defTags.push(`电Lv.${state.shelter.shockGridLevel}`);
    if ((state.shelter.rooftopLaserLevel ?? 0) > 0) defTags.push(`光Lv.${state.shelter.rooftopLaserLevel}`);
    if ((state.shelter.droneLevel ?? 0) > 0) {
      const scanCnt = state.shelter.drone?.scannedIds?.length ?? 0;
      defTags.push(scanCnt > 0 ? `机Lv.${state.shelter.droneLevel}(锁${scanCnt})` : `机Lv.${state.shelter.droneLevel}`);
    }
    this.elDefenses.textContent = defTags.join('·');
    const fatiguedRooms = state.shelter.slots.filter((s) => s.room && (s.fatigue ?? 0) >= 70).length;
    const shutdownRooms = state.shelter.slots.filter((s) => s.room && (s.fatigue ?? 0) >= 100).length;
    const defFatigueVals = Object.values(state.shelter.defenseFatigue ?? {});
    const intDefVals = (state.shelter.interiorDefenses ?? [])
      .filter((d) => d.kind !== null)
      .map((d) => d.fatigue ?? 0);
    const fatiguedDefs =
      defFatigueVals.filter((v) => v >= 70).length + intDefVals.filter((v) => v >= 70).length;
    const shutdownDefs =
      defFatigueVals.filter((v) => v >= 100).length + intDefVals.filter((v) => v >= 100).length;
    const totalDown = shutdownRooms + shutdownDefs;
    const totalWarn = fatiguedRooms + fatiguedDefs;
    this.elFatigue.textContent =
      totalDown > 0
        ? `❌ ${totalDown}台停机 (需维护)`
        : totalWarn > 0
          ? `⚠ ${totalWarn}台高疲劳`
          : '全部良好';
    this.elPower.textContent = state.shelter.blackout
      ? `停电! (${metrics.powerLoad}/${metrics.powerCapacity}W)`
      : `${metrics.powerLoad} / ${metrics.powerCapacity} W`;
    this.elBattery.textContent = `${Math.round(state.shelter.batteryWh)} / ${state.shelter.batteryMaxWh} Wh`;
    this.elAir.textContent = `${Math.round(state.shelter.airQuality)}%`;
    this.elWater.textContent = Number.isFinite(metrics.netDaysWater)
      ? `${state.resources.water.toFixed(1)} (${metrics.netDaysWater.toFixed(1)}天)`
      : `${state.resources.water.toFixed(1)} (自给自足)`;
    this.elFood.textContent = Number.isFinite(metrics.netDaysFood)
      ? `${state.resources.food.toFixed(1)} (${metrics.netDaysFood.toFixed(1)}天)`
      : `${state.resources.food.toFixed(1)} (自给自足)`;
    const extRaidersAll = (state.raiders ?? []).filter((r) => r.hp > 0);
    this.elZombies.textContent =
      extRaidersAll.length > 0
        ? `${state.zombies.length} 丧尸 / ${extRaidersAll.length} 掠夺`
        : String(state.zombies.length);

    this.elScrap.textContent = String(Math.floor(state.resources.scrap));
    this.elElec.textContent = String(Math.floor(state.resources.electronics));
    this.elCore.textContent = String(Math.floor(state.resources.core));
    this.elRare.textContent = String(Math.floor(state.resources.rarePart));
    this.elGold.textContent = String(Math.floor(state.resources.gold));

    const cDay5 = state.day >= 5 && state.victory.achieved ? '✓' : state.day >= 5 ? '●' : '○';
    const cVein = state.tech.modules.mountain_vein ? '✓' : '○';
    const cSelf =
      metrics.waterNetPerDay >= 0 && metrics.foodNetPerDay >= 0 && !state.shelter.blackout
        ? '✓'
        : '○';
    this.elGoalList.textContent = `目标进度：${cDay5} 第5天尸潮  ${cVein} 岩脉勘探  ${cSelf} 水粮电自洽`;

    const extZombies = state.zombies.filter((z) => z.hp > 0 && z.x < 0);
    const extRaiders = extRaidersAll.filter((r) => r.x < 0);
    const fieldSurvs =
      state.phase === 'window' ? (state.survivors ?? []).filter((s) => !s.rescued) : [];
    this.elRadarStatus.textContent = extZombies.some((z) => z.tier === 'boss')
      ? '👑 领主逼近!'
      : extRaiders.length > 0
        ? `🏴‍☠️ ${extRaiders.length} 掠夺者 / ${extZombies.length} 丧尸`
        : extZombies.length > 0
          ? `外围 ${extZombies.length} 目标`
          : '安全静默';
    const radarDots: string[] = [];
    for (const z of extZombies) {
      const pct = Math.max(2, Math.min(93, ((z.x - WORLD.EXTERIOR_MIN_X) / Math.abs(WORLD.EXTERIOR_MIN_X)) * 93));
      const cls =
        z.tier === 'boss'
          ? 'z-boss'
          : z.tier === 'howler'
            ? 'z-howler'
            : z.tier === 'armored' || z.tier === 'acid' || z.tier === 'runner'
              ? 'z-spec'
              : 'z-std';
      radarDots.push(`<span class="radar-dot ${cls}" style="left:${pct.toFixed(1)}%"></span>`);
    }
    for (const r of extRaiders) {
      const pct = Math.max(2, Math.min(93, ((r.x - WORLD.EXTERIOR_MIN_X) / Math.abs(WORLD.EXTERIOR_MIN_X)) * 93));
      radarDots.push(`<span class="radar-dot r-raider" style="left:${pct.toFixed(1)}%"></span>`);
    }
    for (const s of fieldSurvs) {
      const pct = Math.max(2, Math.min(93, ((s.fieldX - WORLD.EXTERIOR_MIN_X) / Math.abs(WORLD.EXTERIOR_MIN_X)) * 93));
      radarDots.push(`<span class="radar-dot surv-sos" style="left:${pct.toFixed(1)}%"></span>`);
    }
    const radarKey = radarDots.join('');
    if (radarKey !== this.lastRadarKey) {
      this.lastRadarKey = radarKey;
      this.elReconRadar.innerHTML = radarKey;
    }

    // Survivor Panel
    this.elHpText.textContent = `${Math.round(state.player.hp)}/${state.player.maxHp}`;
    this.elStamText.textContent = `${Math.round(state.player.stamina)}/${state.player.maxStamina}`;
    this.elStressText.textContent = `${Math.round(state.player.stress)}%`;
    this.barHp.style.width = `${(state.player.hp / state.player.maxHp) * 100}%`;
    this.barStamina.style.width = `${(state.player.stamina / state.player.maxStamina) * 100}%`;
    this.barStress.style.width = `${state.player.stress}%`;

    const wDef = WEAPONS[state.player.weapon];
    this.elMag.textContent =
      state.player.reloadTimer > 0
        ? '装弹中...'
        : `${state.player.mag[state.player.weapon]}/${wDef.magSize}`;
    this.elAmmo.textContent = String(Math.floor(state.resources.ammo));
    this.elSmoke.textContent = String(state.player.smokeCount);

    this.elWeaponsStrip.querySelectorAll<HTMLElement>('[data-w]').forEach((chip) => {
      const id = chip.dataset.w as WeaponId;
      chip.classList.toggle('active', state.player.weapon === id);
      chip.classList.toggle('locked', !state.tech.craftedWeapons[id]);
    });

    const bagEntries = Object.entries(state.bag).filter(([, v]) => v > 0);
    if (bagEntries.length > 0) {
      this.elBagStrip.classList.remove('hidden');
      this.elBagStrip.textContent = `背包待入库（进门自动结算）：${bagEntries.map(([k, v]) => `${k}+${v}`).join(' · ')}`;
    } else {
      this.elBagStrip.classList.add('hidden');
    }
    this.elShockBadge.classList.toggle('hidden', state.player.neuralShockDays <= 0);

    // Non-destructive Log Append
    for (const entry of state.logs) {
      if (this.renderedLogIds.has(entry.id)) continue;
      this.renderedLogIds.add(entry.id);
      const div = document.createElement('div');
      div.className = `log-item ${entry.level}`;
      div.textContent = `[${entry.time}] ${entry.text}`;
      this.elLog.appendChild(div);
      this.elLog.scrollTop = this.elLog.scrollHeight;
    }

    // Contextual Interaction Prompt
    const prompt = this.computePrompt(state);
    if (prompt) {
      this.elPrompt.textContent = prompt;
      this.elPrompt.classList.remove('hidden');
    } else {
      this.elPrompt.classList.add('hidden');
    }

    // Modal
    this.renderModal(state);
  }

  private computePrompt(state: GameState): string | null {
    if (state.activeModal !== null) return null;
    const x = state.player.x;
    if (state.player.floor === '0F') {
      if (x < 0) {
        if (state.phase === 'window') {
          const surv = (state.survivors ?? []).find(
            (s) => !s.rescued && Math.abs(s.fieldX - x) <= 72,
          );
          if (surv) return `按 [E] 救援幸存者：${surv.name}（${surv.title}）`;
        }
        const node = state.lootNodes.find((n) => !n.lootedThisWindow && Math.abs(n.x - x) <= 68);
        if (node) return `按住 [E] 搜刮：${node.label}`;
        return null;
      }
      if (Math.abs(x - WORLD.OUTER_GATE_X) <= 55 && state.phase === 'window') {
        return state.shelter.outerGateOpen
          ? '按 [E] 关闭防爆外闸'
          : '按 [E] 重开防爆外闸 · 或点击顶部结束窗口';
      }
      if (state.tech.modules.turret_isolation && Math.abs(x - WORLD.ISOLATION_GATE_X) <= 55) {
        return state.shelter.isolationGateOpen ? '按 [E] 闭合内部密封隔离闸' : '按 [E] 开启内部隔离闸';
      }
      if (x >= WORLD.ELEVATOR_MIN_X && x <= WORLD.ELEVATOR_MAX_X && ALL_UNDERGROUND_FLOORS.some((f) => state.shelter.unlockedFloors[f])) {
        return '在电梯井内：按 [W/S] 上下地下楼层';
      }
      if (Math.abs(x - WORLD.BRAIN_X) <= 60) return '按 [E] 或 [B] 打开废料解析智脑台';
      if (Math.abs(x - WORLD.COT_X) <= 60) return '按 [E] 在休息床回复体能 / 8x 推演';
    } else {
      if (x >= WORLD.ELEVATOR_MIN_X && x <= WORLD.ELEVATOR_MAX_X) {
        return '按 [W/S] 乘升降梯切换楼层';
      }
      const slot = state.shelter.slots.find(
        (s) => s.floor === state.player.floor && Math.abs(s.x - x) <= 68,
      );
      if (slot) {
        const fat = Math.round(slot.fatigue ?? 0);
        return slot.room
          ? `按 [E] 管理/维护 ${slot.id}（${ROOMS[slot.room].name}${fat >= 10 ? ` · 疲劳${fat}%` : ''}）`
          : `按 [E] 在空槽位 ${slot.id} 建造设施`;
      }
    }
    return null;
  }

  private renderModal(state: GameState): void {
    if (!state.activeModal) {
      this.elModalOverlay.classList.add('hidden');
      this.lastModalKey = '';
      return;
    }

    const floorsKey = ALL_UNDERGROUND_FLOORS.map((f) => (state.shelter.unlockedFloors[f] ? '1' : '0')).join('');
    const excModsKey = [
      state.tech.modules.b1_excavation,
      state.tech.modules.b2_excavation,
      state.tech.modules.b3_excavation,
      state.tech.modules.b4_excavation,
      state.tech.modules.b5_excavation,
    ].map((v) => (v ? '1' : '0')).join('');
    const slotsKey = state.shelter.slots.map((s) => `${s.room ?? '-'}:L${s.level ?? 1}:${s.enabled ? 1 : 0}:${Math.round(s.fatigue ?? 0)}`).join(',');
    const defFatKey = Object.values(state.shelter.defenseFatigue ?? {}).map((v) => Math.round(v)).join(',');
    const intDefKey = (state.shelter.interiorDefenses ?? [])
      .map((d) => `${d.kind ?? '-'}:L${d.level ?? 1}:${Math.round(d.hp)}:${Math.round(d.fatigue)}`)
      .join(',');
    const decorKey = `${state.shelter.decor?.lightingTheme ?? 'tactical'}:${(Object.keys(DECOR_ITEMS) as DecorItemId[])
      .filter((k) => state.shelter.decor?.unlocked?.[k])
      .join(',')}`;
    const intelKey = ZOMBIE_TIERS.map((t) => `${state.intel?.[t]?.kills ?? 0}:${state.intel?.[t]?.analyzed ? 1 : 0}`).join(',');
    const survKey = (state.survivors ?? []).map((s) => `${s.rescued ? 1 : 0}:${s.role}:${s.taskText ?? ''}`).join(',');
    const botsKey = (state.shelter.bots ?? [])
      .map((b) => `${b.id}:${b.mode}:${b.activity}:${b.floor}`)
      .join(',');
    const mtKey = (state.shelter.mountains ?? [])
      .map((m) => `${m.id}:${m.status}:${Math.floor(m.tunnelProgress)}:L${m.tunnelLevel}:${m.outpostBuilt ? 1 : 0}:CD${Math.ceil(m.dispatchCd ?? 0)}`)
      .join(',');
    const achCount = ACHIEVEMENT_IDS.filter((id) => state.achievements?.[id]).length;
    const mtEvKey = state.shelter.mountainEvent
      ? `${state.shelter.mountainEvent.id}:${state.shelter.mountainEvent.kind}:${Math.ceil(state.shelter.mountainEvent.expiresIn)}`
      : 'none';
    const pz = this.cb.getPlannerState().pendingZone;
    const pzKey = pz ? `${pz.floor}:${pz.colStart}:${pz.colEnd}` : '';
    const inspectKey = JSON.stringify(state.activeInspectTarget ?? null);
    const modalKey = `${state.activeModal}:${this.brainTab}:${this.workshopTab}:${inspectKey}:${state.gameOverReason ?? ''}:${state.activeBuildSlotId ?? ''}:${pzKey}:${this.modalMessage}:${this.saveDraft.length}:${achCount}:${mtEvKey}:${state.stats?.totalZombiesKilled ?? 0}:${state.stats?.trainsDispatched ?? 0}:${state.stats?.superweaponsFired ?? 0}:${Math.floor(state.resources.scrap)}:${Math.floor(state.resources.core)}:${Math.floor(state.resources.rarePart)}:${Math.floor(state.resources.electronics)}:${Math.floor(state.resources.gold)}:${Math.floor(state.resources.ammo)}:${Math.floor(state.player.stamina)}:${floorsKey}:${excModsKey}:${slotsKey}:${defFatKey}:${intDefKey}:${decorKey}:${intelKey}:${survKey}:${botsKey}:${mtKey}:${state.shelter.mountainWidthTier ?? 1}:${state.shelter.deepStrataTier ?? 0}:${state.shelter.botHubLevel ?? 1}:${(state.shelter.plannedZones ?? []).length}:${Boolean(state.shelter.mountainFortressMigrated)}:${state.shelter.turretBuilt}:${state.shelter.turretLevel}:${state.shelter.outerGateLevel}:${state.shelter.isolationGateLevel}:${state.shelter.shockGridLevel}:${state.shelter.rooftopLaserLevel}:${state.shelter.droneLevel}:${state.tech.modules.aerial_defense}:${state.tech.modules.turret_isolation}:${state.tech.modules.mountain_vein}:${Boolean(state.tech.modules.quantum_shield)}:${Boolean(state.tech.modules.orbital_relay)}:${state.shelter.isolationGateOpen}:${state.shelter.outerGateOpen}:${state.shelter.outerGateBreached}:${Math.round(state.shelter.outerGateHp)}:${Math.round(state.shelter.isolationGateHp)}:${state.weather?.kind ?? 'clear'}:${state.zombies.length}:${(state.raiders ?? []).length}`;
    if (modalKey === this.lastModalKey) return;
    this.lastModalKey = modalKey;

    this.elModalOverlay.classList.remove('hidden');

    if (state.activeModal === 'brain') {
      this.elModalCard.innerHTML = this.buildBrainHtml(state);
    } else if (state.activeModal === 'build') {
      this.elModalCard.innerHTML = this.buildSlotHtml(state);
    } else if (state.activeModal === 'workshop') {
      this.elModalCard.innerHTML = this.buildWorkshopHtml(state);
    } else if (state.activeModal === 'mountains') {
      this.elModalCard.innerHTML = this.buildMountainsHtml(state);
    } else if (state.activeModal === 'inspect') {
      this.elModalCard.innerHTML = this.buildInspectHtml(state);
    } else if (state.activeModal === 'victory') {
      this.elModalCard.innerHTML = this.buildVictoryHtml(state);
    } else if (state.activeModal === 'gameover') {
      this.elModalCard.innerHTML = this.buildGameOverHtml(state);
    }
  }

  private buildBrainHtml(state: GameState): string {
    const skillsHtml = (Object.values(SKILLS) as typeof SKILLS[SkillId][])
      .map((s) => {
        const done = state.tech.skills[s.id];
        return `<div class="card-item">
          <div><strong>${s.name}</strong><p>${s.desc}</p></div>
          <div class="card-cost">${done ? '已解析' : formatCost(s.cost)}</div>
          <button class="btn ${done ? 'btn-ghost' : 'btn-cyan'}" data-action="unlock-skill" data-arg="${s.id}" ${done ? 'disabled' : ''}>${done ? '已掌握' : '投入解析'}</button>
        </div>`;
      })
      .join('');

    const bpHtml = (Object.values(BLUEPRINTS) as typeof BLUEPRINTS[BlueprintId][])
      .map((b) => {
        const done = state.tech.blueprints[b.id];
        return `<div class="card-item">
          <div><strong>${b.name}</strong><p>${b.desc}</p></div>
          <div class="card-cost">${done ? '已获取图纸' : formatCost(b.unlockCost)}</div>
          <button class="btn ${done ? 'btn-ghost' : 'btn-amber'}" data-action="unlock-bp" data-arg="${b.id}" ${done ? 'disabled' : ''}>${done ? '已解锁' : '解析蓝图'}</button>
        </div>`;
      })
      .join('');

    const modHtml = (Object.values(MODULES) as typeof MODULES[ModuleId][])
      .map((m) => {
        const done = state.tech.modules[m.id];
        return `<div class="card-item">
          <div><strong>${m.name}</strong><p>${m.desc}</p></div>
          <div class="card-cost">${done ? '已解锁权限' : formatCost(m.cost)}</div>
          <button class="btn ${done ? 'btn-ghost' : 'btn-cyan'}" data-action="unlock-mod" data-arg="${m.id}" ${done ? 'disabled' : ''}>${done ? '已生效' : '解锁权限'}</button>
        </div>`;
      })
      .join('');

    const activeFloors = getActiveUndergroundFloors(state);
    const activeCols = getActiveRockCols(state);
    const floorLabels: Record<UndergroundFloorId, string> = {
      B1: 'B1 生产仓储',
      B2: 'B2 生存能源',
      B3: 'B3 生活休息',
      B4: 'B4 核心机房',
      B5: 'B5 医疗科研',
      B6: 'B6 地幔裂谷',
      B7: 'B7 地心晶层',
    };

    const excavateBtns = activeFloors.map((floor) => {
      if (state.shelter.unlockedFloors[floor]) {
        return `<button class="btn" disabled>${floorLabels[floor]} · 已贯通</button>`;
      }
      return `<button class="btn btn-amber" data-action="excavate" data-arg="${floor}">掘进 ${floorLabels[floor]} (${formatCost(FLOOR_EXCAVATE_COST[floor])})</button>`;
    }).join('');

    const slotsByFloorHtml = activeFloors.map((floor) => {
      const floorOpen = state.shelter.unlockedFloors[floor];
      const rowBtns = state.shelter.slots
        .filter((s) => s.floor === floor)
        .map((slot) => {
          const fat = Math.round(slot.fatigue ?? 0);
          const lvl = Math.max(1, Math.min(3, slot.level ?? 1));
          const lvlTag = slot.room ? ` Lv.${lvl}` : '';
          const fatTag = slot.room
            ? fat >= 100
              ? ' ❌停机'
              : fat >= 70
                ? ` ⚠${fat}%`
                : fat >= 10
                  ? ` (${fat}%)`
                  : ''
            : '';
          const label = slot.room ? `${slot.id} ${ROOMS[slot.room].name}${lvlTag}${fatTag}` : `${slot.id} 空槽`;
          const btnCls =
            slot.room && fat >= 100 ? 'btn-danger' : slot.room ? 'btn-cyan' : 'btn-ghost';
          return `<button class="btn ${btnCls}" data-action="open-slot" data-arg="${slot.id}" ${floorOpen ? '' : 'disabled'}>${label}</button>`;
        })
        .join('');
      return `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:5px;">
        <span style="min-width:96px;font-size:11px;color:${floorOpen ? '#38bdf8' : '#64748b'};font-weight:700;">${floorLabels[floor]}</span>
        ${rowBtns}
      </div>`;
    }).join('');

    const migrated = Boolean(state.shelter.mountainFortressMigrated);
    const migReady = state.tech.modules.mountain_vein && state.shelter.unlockedFloors.B3;
    const migrateCard = `
      <div class="card-item" style="margin-top:8px;border-color:${migrated ? '#34d399' : '#38bdf8'};">
        <div>
          <strong>🏔 深山主堡垒终极迁移 ${migrated ? '（已迁移完工）' : ''}</strong>
          <p>将核心设施迁入深山花岗岩洞穴：两道闸门耐久上限各 +1000 并满血，外部受击伤害 -45%，常规尸潮发现率大幅降低。</p>
        </div>
        <div class="card-cost">${migrated ? '已生效（永久安全掩体）' : migReady ? formatCost(MOUNTAIN_MIGRATION_COST) : '前置：需解锁【深山岩脉勘探】且打通 B3 层'}</div>
        <button class="btn ${migrated ? 'btn-ghost' : 'btn-amber'}" data-action="migrate-mountain" ${migrated ? 'disabled' : ''}>${migrated ? '已迁入深山堡垒' : '启动深山主堡垒迁移'}</button>
      </div>`;

    const intelHtml = ZOMBIE_TIERS.map((tier) => {
      const def = ZOMBIE_TYPES[tier];
      const info = ZOMBIE_INTEL_INFO[tier];
      const entry = state.intel?.[tier] ?? { kills: 0, analyzed: false };
      return `<div class="card-item">
        <div><strong>${def.label} <span style="color:#94a3b8;">(击杀 ${entry.kills})</span></strong><p>${info.weakness}</p></div>
        <div class="card-cost">${entry.analyzed ? '已解析 (+18% 伤害)' : formatCost(info.cost)}</div>
        <button class="btn ${entry.analyzed ? 'btn-ghost' : 'btn-cyan'}" data-action="analyze-intel" data-arg="${tier}" ${entry.analyzed ? 'disabled' : ''}>${entry.analyzed ? '弱点已掌控' : '投入晶核解析'}</button>
      </div>`;
    }).join('');

    const roleMeta: { role: SurvivorRole; label: string }[] = [
      { role: 'idle', label: '休整' },
      { role: 'farming', label: '菜园' },
      { role: 'power', label: '电厂' },
      { role: 'engineering', label: '维修' },
      { role: 'security', label: '协防' },
    ];
    const survivorsHtml = (state.survivors ?? [])
      .map((s) => {
        if (!s.rescued) {
          return `<div class="card-item">
            <div><strong>🆘 ${s.name}（${s.title}）</strong><p>迷失于废墟路边 ${Math.abs(s.fieldX)}m 处，可在窗口期外出按 [E] 救援或点上方接引。</p></div>
            <div class="card-cost">待救援 · 入驻后消耗 +1粮/+1水/天</div>
            <button class="btn btn-ghost" disabled>尚在废土等待救援</button>
          </div>`;
        }
        const roleBtns = roleMeta
          .map(
            (rm) => `<button class="btn ${s.role === rm.role ? 'btn-cyan' : 'btn-ghost'}" data-action="assign-role" data-arg="${s.id}:${rm.role}">${rm.label}</button>`,
          )
          .join('');
        return `<div class="card-item">
          <div><strong>${s.name}（${s.title} · ${s.floor}）</strong><p style="color:#a7f3d0;">当前作业：${s.taskText || '托管运行中'}</p><p>菜园:+25%产量 · 电厂:+15%供电 · 自动消除设施疲劳；若无人值守需玩家亲自检修。</p></div>
          <div style="display:flex;gap:5px;flex-wrap:wrap;">${roleBtns}</div>
        </div>`;
      })
      .join('');

    const templateBtns = activeFloors.map(
      (floor) =>
        `<button class="btn btn-cyan" data-action="apply-template" data-arg="${floor}">📋 套用 ${FLOOR_TEMPLATES[floor].name}</button>`,
    ).join('');

    const wTier = Math.max(1, Math.min(MOUNTAIN_WIDTH_TIERS.maxTier, state.shelter.mountainWidthTier ?? 1));
    const wMaxed = wTier >= MOUNTAIN_WIDTH_TIERS.maxTier;
    const dTier = Math.max(0, Math.min(DEEP_STRATA_TIERS.maxTier, state.shelter.deepStrataTier ?? 0));
    const dMaxed = dTier >= DEEP_STRATA_TIERS.maxTier;
    const expansionCardsHtml = `
      <div class="cards-grid" style="margin-bottom:10px;">
        <div class="card-item">
          <div>
            <strong>⛰ 山体横向全山系扩展 (${wTier}/${MOUNTAIN_WIDTH_TIERS.maxTier})</strong>
            <p>${MOUNTAIN_WIDTH_TIERS.names[wTier]} · 当前横向可掘进 ${activeCols} 格（${activeCols * 80}㎡）</p>
          </div>
          <div class="card-cost">${wMaxed ? '已包含整座主峰岩层' : `扩展至 ${MOUNTAIN_WIDTH_TIERS.cols[wTier + 1]} 格 · ${formatCost(MOUNTAIN_WIDTH_TIERS.costs[wTier + 1])}`}</div>
          <button class="btn ${wMaxed ? 'btn-ghost' : 'btn-amber'}" data-action="expand-width" ${wMaxed ? 'disabled' : ''}>${wMaxed ? '已扩展至最大宽度' : `向右扩建至 ${MOUNTAIN_WIDTH_TIERS.cols[wTier + 1]} 格`}</button>
        </div>
        <div class="card-item">
          <div>
            <strong>🕳 深层地幔与地心晶脉勘探 (${dTier}/${DEEP_STRATA_TIERS.maxTier})</strong>
            <p>${dTier === 0 ? '当前仅开放至 B5；解锁后向下深入 B6/B7 享受 1.25x 产能与稀有矿脉' : `已开放 ${DEEP_STRATA_TIERS.names[dTier]}`}</p>
          </div>
          <div class="card-cost">${dMaxed ? 'B6–B7 深层岩脉已全面探明' : `探明 ${DEEP_STRATA_TIERS.names[dTier + 1]} · ${formatCost(DEEP_STRATA_TIERS.costs[dTier + 1])}`}</div>
          <button class="btn ${dMaxed ? 'btn-ghost' : 'btn-cyan'}" data-action="expand-depth" ${dMaxed ? 'disabled' : ''}>${dMaxed ? '深层岩脉已满' : `向下勘探 ${DEEP_STRATA_TIERS.floors[dTier + 1]}`}</button>
        </div>
      </div>`;

    const hubLvl = Math.max(1, Math.min(BOT_HUB_TIERS.maxLevel, state.shelter.botHubLevel ?? 1));
    const bots = state.shelter.bots ?? [];
    const botCap = BOT_HUB_TIERS.maxBots[hubLvl] ?? 1;
    const botSpd = BOT_HUB_TIERS.speedMult[hubLvl] ?? 1;
    const botMaxed = hubLvl >= BOT_HUB_TIERS.maxLevel;
    const hubUpgradeCost = !botMaxed ? formatCost(BOT_HUB_TIERS.upgradeCosts[hubLvl + 1]) : '已满级';
    const buyCostText = formatCost(BOT_HUB_TIERS.buyBotCost);
    const botsListHtml = bots
      .map((b) => {
        const modes: Array<{ id: BotMode; label: string }> = [
          { id: 'auto', label: '自动(掘进+维护)' },
          { id: 'dig', label: '仅掘进' },
          { id: 'maintain', label: '仅维护' },
        ];
        const modeBtns = modes
          .map(
            (m) =>
              `<button class="btn ${b.mode === m.id ? 'btn-cyan' : 'btn-ghost'}" data-action="set-bot-mode" data-arg="${b.id}:${m.id}">${m.label}</button>`,
          )
          .join('');
        return `<div class="card-item">
          <div><strong>🤖 ${b.name} (${b.floor})</strong><p style="color:#fde68a;">状态：${b.taskText}</p></div>
          <div style="display:flex;gap:5px;flex-wrap:wrap;">${modeBtns}</div>
        </div>`;
      })
      .join('');
    const curTheme = state.shelter.decor?.lightingTheme ?? 'tactical';
    const curWeather = state.weather?.kind ?? 'clear';
    const weatherBtnsHtml = (['clear', 'storm', 'blizzard'] as WeatherKind[])
      .map(
        (wk) =>
          `<button class="btn ${curWeather === wk ? 'btn-cyan' : 'btn-ghost'}" data-action="set-weather" data-arg="${wk}">${WEATHER_META[wk].icon} ${WEATHER_META[wk].label}${curWeather === wk ? '（当前）' : ''}</button>`,
      )
      .join('') +
      `<button class="btn btn-amber" data-action="trigger-lightning">⚡ 立刻打闪</button>`;
    const themeOptions: Array<{ id: LightingTheme; label: string }> = [
      { id: 'tactical', label: '💡 冷青战术灯效' },
      { id: 'warm_home', label: '🧡 暖橘归家灯效' },
      { id: 'emerald_bio', label: '💚 柔绿生态微光' },
    ];
    const themeBtnsHtml = themeOptions
      .map(
        (t) => `<button class="btn ${curTheme === t.id ? 'btn-cyan' : 'btn-ghost'}" data-action="set-lighting" data-arg="${t.id}">${t.label}${curTheme === t.id ? '（当前）' : ''}</button>`,
      )
      .join('');
    const decorHtml = (Object.values(DECOR_ITEMS) as Array<(typeof DECOR_ITEMS)[DecorItemId]>)
      .map((item) => {
        const owned = Boolean(state.shelter.decor?.unlocked?.[item.id]);
        return `<div class="card-item">
          <div><strong>${item.name}</strong><p>${item.desc}</p></div>
          <div class="card-cost">${owned ? '已在避难所温馨落地' : formatCost(item.cost)}</div>
          <button class="btn ${owned ? 'btn-ghost' : 'btn-amber'}" data-action="unlock-decor" data-arg="${item.id}" ${owned ? 'disabled' : ''}>${owned ? '已布置' : '建造软装'}</button>
        </div>`;
      })
      .join('');

    const resSummary = `<div class="modal-res-bar">
      <span>废料 <b>${Math.floor(state.resources.scrap)}</b></span>
      <span>电子 <b>${Math.floor(state.resources.electronics)}</b></span>
      <span>晶核 <b>${Math.floor(state.resources.core)}</b></span>
      <span>高阶残骸 <b>${Math.floor(state.resources.rarePart)}</b></span>
      <span>金币 <b>${Math.floor(state.resources.gold)}</b></span>
      <span>弹药 <b>${Math.floor(state.resources.ammo)}</b></span>
    </div>`;

    const tabsHtml = `
      <div class="modal-tabs">
        <button class="modal-tab ${this.brainTab === 'tech' ? 'active' : ''}" data-action="switch-brain-tab" data-arg="tech">🧠 科技与蓝图</button>
        <button class="modal-tab ${this.brainTab === 'build' ? 'active' : ''}" data-action="switch-brain-tab" data-arg="build">⛏ 地下基建与机器人</button>
        <button class="modal-tab ${this.brainTab === 'crew' ? 'active' : ''}" data-action="switch-brain-tab" data-arg="crew">👥 人员、情报与软装</button>
        <button class="modal-tab ${this.brainTab === 'records' ? 'active' : ''}" data-action="switch-brain-tab" data-arg="records">🏆 战报、存档与调试</button>
      </div>`;

    let tabBodyHtml = '';
    if (this.brainTab === 'tech') {
      tabBodyHtml = `
        <div class="modal-section"><h3>一、战斗技能线（废料 + 晶核）</h3><div class="cards-grid">${skillsHtml}</div></div>
        <div class="modal-section"><h3>二、武器蓝图线（高阶残骸 + 金币）</h3><div class="cards-grid">${bpHtml}</div></div>
        <div class="modal-section"><h3>三、避难所权限模块与深山迁移</h3><div class="cards-grid">${modHtml}</div>${migrateCard}</div>
      `;
    } else if (this.brainTab === 'build') {
      tabBodyHtml = `
        <div class="modal-section">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
            <h3 style="margin:0;">地下层掘进与房间槽位（B1 – ${activeFloors[activeFloors.length - 1]} · 横向 ${activeCols} 格）</h3>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button class="btn btn-amber" data-action="open-planner-dig">⛏ 打开框选掘进 [G]</button>
              <button class="btn btn-cyan" data-action="open-mountains">🗺 跨山隧道网络</button>
              <button class="btn btn-cyan" data-action="maintain-all">🔧 维护全部疲劳设备</button>
            </div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;">${excavateBtns}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">${templateBtns}</div>
          <div>${slotsByFloorHtml}</div>
        </div>
        <div class="modal-section">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
            <h3 style="margin:0;">🤖 工程机器人中枢 · ${BOT_HUB_TIERS.names[hubLvl]}（${bots.length}/${botCap} 台 · 作业速度 ${botSpd}x）</h3>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">
              <button class="btn ${botMaxed ? 'btn-ghost' : 'btn-cyan'}" data-action="upgrade-bot-hub" ${botMaxed ? 'disabled' : ''}>${botMaxed ? '中枢已满级' : `升级机器人中枢 (${hubUpgradeCost})`}</button>
              <button class="btn ${bots.length >= botCap ? 'btn-ghost' : 'btn-amber'}" data-action="buy-bot" ${bots.length >= botCap ? 'disabled' : ''}>购买新机器人 (${buyCostText})</button>
            </div>
          </div>
          <div class="cards-grid">${botsListHtml}</div>
        </div>
        <div class="modal-section"><h3>⛰ 全山系与深层岩脉扩展</h3>${expansionCardsHtml}</div>
      `;
    } else if (this.brainTab === 'crew') {
      tabBodyHtml = `
        <div class="modal-section">
          <h3>👥 遇难者救援与设施托管（无人值守时需亲自维护设备）</h3>
          <div class="cards-grid">${survivorsHtml}</div>
        </div>
        <div class="modal-section"><h3>🧬 怪物情报数据库（全火力增伤 +18%）</h3><div class="cards-grid">${intelHtml}</div></div>
        <div class="modal-section">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
            <h3 style="margin:0;">🏡 避难所温馨软装与氛围灯光</h3>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">${themeBtnsHtml}</div>
          </div>
          <div class="cards-grid">${decorHtml}</div>
        </div>
      `;
    } else {
      tabBodyHtml = `
        <div class="modal-section">
          <h3>🏆 战略战报与成就勋章</h3>
          <p style="font-size:12px;color:#cbd5e1;margin:0 0 8px 0;">
            累计击杀丧尸 <strong>${state.stats?.totalZombiesKilled ?? 0}</strong> · 击杀掠夺者 <strong>${state.stats?.totalRaidersKilled ?? 0}</strong> ·
            累计掘进岩块 <strong>${state.stats?.totalRockDug ?? 0}</strong> · 磁浮专列 <strong>${state.stats?.trainsDispatched ?? 0}</strong> 班 ·
            超武打击 <strong>${state.stats?.superweaponsFired ?? 0}</strong> 次（已解锁 <strong>${ACHIEVEMENT_IDS.filter((id) => state.achievements?.[id]).length}/${ACHIEVEMENT_IDS.length}</strong> 勋章）
          </p>
          <div class="ach-grid">
            ${ACHIEVEMENT_IDS.map((id) => {
              const def = ACHIEVEMENTS[id];
              const got = Boolean(state.achievements?.[id]);
              return `<div class="ach-badge ${got ? 'ach-unlocked' : ''}">
                <strong>${def.icon} ${def.name} ${got ? '✓' : ''}</strong>
                <span>${def.desc}</span>
              </div>`;
            }).join('')}
          </div>
          <div class="save-io-box">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;">
              <strong style="font-size:12px;color:#bae6fd;">💾 存档导出与导入 (JSON)</strong>
              <div style="display:flex;gap:6px;">
                <button class="btn btn-cyan btn-mini" data-action="export-save">导出当前存档</button>
                <button class="btn btn-amber btn-mini" data-action="import-save">导入文本框存档</button>
              </div>
            </div>
            <textarea id="save-json-input" placeholder="点击「导出当前存档」获取备份字符串，或粘贴存档 JSON 后点击「导入文本框存档」">${this.saveDraft.replace(/</g, '&lt;')}</textarea>
          </div>
          <details class="sandbox-drawer">
            <summary>🧪 沙盒调试与测试工具（点击展开：补给 / 刷怪 / 气象模拟）</summary>
            <div class="sandbox-drawer-body">
              <div style="display:flex;gap:6px;flex-wrap:wrap;">
                <button class="btn btn-amber" data-action="grant-test">🧪 测试补给（补满全资源）</button>
                <button class="btn btn-danger" data-action="spawn-boss-test">⚔ 领主尸潮测试</button>
                <button class="btn btn-danger" data-action="spawn-raider-test">🏴‍☠️ 掠夺者突袭测试</button>
                <button class="btn btn-cyan" data-action="rescue-test">📡 搜救接引最近遇难者</button>
              </div>
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                <span style="font-size:12px;color:#94a3b8;">气象模拟：</span>
                ${weatherBtnsHtml}
              </div>
            </div>
          </details>
        </div>
      `;
    }

    return `
      <div class="modal-head">
        <h2>🧠 废料解析智脑台</h2>
        <button class="btn" data-action="close-modal">关闭 [Esc]</button>
      </div>
      ${resSummary}
      ${tabsHtml}
      <div class="modal-msg">${this.modalMessage}</div>
      ${tabBodyHtml}
    `;
  }

  private buildSlotHtml(state: GameState): string {
    const pendingZone = this.cb.getPlannerState().pendingZone;
    if (pendingZone && !state.activeBuildSlotId) {
      const c1 = Math.min(pendingZone.colStart, pendingZone.colEnd);
      const c2 = Math.max(pendingZone.colStart, pendingZone.colEnd);
      const span = c2 - c1 + 1;
      const mult = getSlotAreaMult({ colSpan: span });
      const availRooms = Object.values(ROOMS).filter((r) => isRoomAllowedOnFloor(r.id, pendingZone.floor));
      const cards = availRooms
        .map(
          (r) => `<div class="card-item">
            <div><strong>${r.name}</strong><p>${r.desc}</p></div>
            <div class="card-cost">${formatCost(r.cost)} · 面积 ${span * 80}㎡ (效率 ${Math.round(mult * 100)}%)</div>
            <button class="btn btn-amber" data-action="build-custom-zone" data-arg="${pendingZone.floor}:${c1}:${c2}:${r.id}">建造于框选区域</button>
          </div>`,
        )
        .join('');
      return `
        <div class="modal-head">
          <h2>📐 自定义区域规划建造 · ${pendingZone.floor} 第 ${c1 + 1}–${c2 + 1} 格 (${span * 80}㎡ · 效率 ${Math.round(mult * 100)}%)</h2>
          <button class="btn" data-action="close-modal">关闭 [Esc]</button>
        </div>
        <div class="modal-msg">${this.modalMessage}</div>
        <div class="cards-grid">${cards}</div>
      `;
    }

    const slot = state.shelter.slots.find((s) => s.id === state.activeBuildSlotId) ?? state.shelter.slots[0];
    const availRooms = Object.values(ROOMS).filter((r) => isRoomAllowedOnFloor(r.id, slot.floor));

    let body = '';
    if (slot.room) {
      const def = ROOMS[slot.room];
      const lvl = Math.max(1, Math.min(3, slot.level ?? 1));
      const lvlMult = ROOM_LEVEL_MULTS[lvl] ?? 1;
      const upCost = lvl < 3 ? formatCost(getRoomUpgradeCost(slot.room, lvl + 1)) : '已满级';
      const fat = Math.round(slot.fatigue ?? 0);
      const effPct = Math.round(getFacilityEfficiency(slot.fatigue ?? 0) * 100);
      body = `
        <div class="card-item">
          <div><strong>当前设施：${def.name} · <span style="color:#facc15;">Lv.${lvl}/3</span>（等级效能 ${Math.round(lvlMult * 100)}%）</strong><p>${def.desc}</p></div>
          <div class="card-cost">功耗 ${def.powerW}W · 通风 ${def.vent} · 疲劳 ${fat}% (当前效率 ${effPct}%) · 状态：${slot.enabled ? (effPct === 0 ? '过劳停机' : '运行中') : '已断电'}</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn ${lvl >= 3 ? 'btn-ghost' : 'btn-cyan'}" data-action="upgrade-room" data-arg="${slot.id}" ${lvl >= 3 ? 'disabled' : ''}>${lvl >= 3 ? '已升至满级 Lv.3' : `⬆ 升级至 Lv.${lvl + 1} (${upCost})`}</button>
            <button class="btn btn-amber" data-action="maintain-room" data-arg="${slot.id}" ${fat < 1 ? 'disabled' : ''}>🔧 亲自维护检修 (${fat}%→0% · 耗8体力)</button>
            <button class="btn btn-cyan" data-action="toggle-room" data-arg="${slot.id}">${slot.enabled ? '切断电源 (OFF)' : '恢复供电 (ON)'}</button>
            <button class="btn btn-danger" data-action="demolish-room" data-arg="${slot.id}">拆除房间 (返还50%材料)</button>
          </div>
        </div>`;
    } else {
      body = `<div class="cards-grid">${availRooms
        .map(
          (r) => `<div class="card-item">
            <div><strong>${r.name}</strong><p>${r.desc}</p></div>
            <div class="card-cost">${formatCost(r.cost)} · 功耗 ${r.powerW}W · 通风 ${r.vent}</div>
            <button class="btn btn-amber" data-action="build-room" data-arg="${slot.id}:${r.id}">建造于 ${slot.id}</button>
          </div>`,
        )
        .join('')}</div>`;
    }

    return `
      <div class="modal-head">
        <h2>地下设施建造 · ${slot.id} (${slot.floor})</h2>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-cyan" data-action="open-brain">返回智脑台</button>
          <button class="btn" data-action="close-modal">关闭 [Esc]</button>
        </div>
      </div>
      <div class="modal-msg">${this.modalMessage}</div>
      ${body}
    `;
  }

  private buildWorkshopHtml(state: GameState): string {
    const bpWeapons = (Object.values(BLUEPRINTS) as typeof BLUEPRINTS[BlueprintId][])
      .map((b) => {
        const owned = state.tech.craftedWeapons[b.id];
        return `<div class="card-item">
          <div><strong>${WEAPONS[b.id].name}</strong><p>${b.desc}</p></div>
          <div class="card-cost">${owned ? '已制造' : `需B1工坊 · ${formatCost(b.craftCost)}`}</div>
          <button class="btn ${owned ? 'btn-ghost' : 'btn-amber'}" data-action="craft-weapon" data-arg="${b.id}" ${owned ? 'disabled' : ''}>${owned ? '已拥有' : '制造武器'}</button>
        </div>`;
      })
      .join('');

    const turretLvl = Math.max(state.shelter.turretLevel ?? 0, state.shelter.turretBuilt ? 1 : 0);
    const shockLvl = state.shelter.shockGridLevel ?? 0;
    const laserLvl = state.shelter.rooftopLaserLevel ?? 0;
    const droneLvl = state.shelter.droneLevel ?? 0;
    const outerLvl = state.shelter.outerGateLevel ?? 1;
    const isoLvl = state.shelter.isolationGateLevel ?? 1;

    const upgradeCards: Array<{
      id: DefenseUpgradeId;
      title: string;
      cur: number;
      max: number;
      desc: string;
      costText: string;
      lockedMsg?: string;
    }> = [
      {
        id: 'outer_gate',
        title: DEFENSE_TIERS.outer_gate.names[outerLvl],
        cur: outerLvl,
        max: DEFENSE_TIERS.outer_gate.maxLevel,
        desc:
          outerLvl < DEFENSE_TIERS.outer_gate.maxLevel
            ? `下级耐久 ${DEFENSE_TIERS.outer_gate.maxHp[outerLvl + 1]} · 受伤减免提升`
            : '已达深山复合抗爆终极形态',
        costText:
          outerLvl < DEFENSE_TIERS.outer_gate.maxLevel
            ? formatCost(DEFENSE_TIERS.outer_gate.costs[outerLvl + 1])
            : '已满级',
      },
      {
        id: 'isolation_gate',
        title: DEFENSE_TIERS.isolation_gate.names[isoLvl],
        cur: isoLvl,
        max: DEFENSE_TIERS.isolation_gate.maxLevel,
        desc:
          isoLvl < DEFENSE_TIERS.isolation_gate.maxLevel
            ? `下级耐久 ${DEFENSE_TIERS.isolation_gate.maxHp[isoLvl + 1]} · 深层核密防护`
            : '已达隔离闸最高防护',
        costText:
          isoLvl < DEFENSE_TIERS.isolation_gate.maxLevel
            ? formatCost(DEFENSE_TIERS.isolation_gate.costs[isoLvl + 1])
            : '已满级',
        lockedMsg: !state.tech.modules.turret_isolation ? '需智脑解锁隔离闸模块' : undefined,
      },
      {
        id: 'turret',
        title: DEFENSE_TIERS.turret.names[turretLvl],
        cur: turretLvl,
        max: DEFENSE_TIERS.turret.maxLevel,
        desc:
          turretLvl < DEFENSE_TIERS.turret.maxLevel
            ? `射程 ${DEFENSE_TIERS.turret.range[turretLvl + 1]} · 伤害 ${DEFENSE_TIERS.turret.dmg[turretLvl + 1]} · 功耗 ${DEFENSE_TIERS.turret.powerW[turretLvl + 1]}W`
            : '火神穿甲炮塔已满级',
        costText:
          turretLvl < DEFENSE_TIERS.turret.maxLevel
            ? formatCost(DEFENSE_TIERS.turret.costs[turretLvl + 1])
            : '已满级',
        lockedMsg: !state.tech.modules.turret_isolation ? '需智脑解锁炮塔模块' : undefined,
      },
      {
        id: 'shock_grid',
        title: DEFENSE_TIERS.shock_grid.names[shockLvl],
        cur: shockLvl,
        max: DEFENSE_TIERS.shock_grid.maxLevel,
        desc:
          shockLvl < DEFENSE_TIERS.shock_grid.maxLevel
            ? `门外电击伤害 ${DEFENSE_TIERS.shock_grid.dmg[shockLvl + 1]} · Lv.3带声波击退 · 功耗 ${DEFENSE_TIERS.shock_grid.powerW[shockLvl + 1]}W`
            : '声波高压阻离阵已满级',
        costText:
          shockLvl < DEFENSE_TIERS.shock_grid.maxLevel
            ? formatCost(DEFENSE_TIERS.shock_grid.costs[shockLvl + 1])
            : '已满级',
      },
      {
        id: 'rooftop_laser',
        title: DEFENSE_TIERS.rooftop_laser.names[laserLvl],
        cur: laserLvl,
        max: DEFENSE_TIERS.rooftop_laser.maxLevel,
        desc:
          laserLvl < DEFENSE_TIERS.rooftop_laser.maxLevel
            ? `穿甲光束 ${DEFENSE_TIERS.rooftop_laser.dmg[laserLvl + 1]} 伤 · 射程 ${DEFENSE_TIERS.rooftop_laser.range[laserLvl + 1]} · 功耗 ${DEFENSE_TIERS.rooftop_laser.powerW[laserLvl + 1]}W`
            : '天基折射歼灭光炮已满级',
        costText:
          laserLvl < DEFENSE_TIERS.rooftop_laser.maxLevel
            ? formatCost(DEFENSE_TIERS.rooftop_laser.costs[laserLvl + 1])
            : '已满级',
        lockedMsg: !state.tech.modules.aerial_defense ? '需智脑解锁激光与无人机模块' : undefined,
      },
      {
        id: 'drone',
        title: DEFENSE_TIERS.drone.names[droneLvl],
        cur: droneLvl,
        max: DEFENSE_TIERS.drone.maxLevel,
        desc:
          droneLvl < DEFENSE_TIERS.drone.maxLevel
            ? `巡逻 ${DEFENSE_TIERS.drone.patrolRange[droneLvl + 1]} · 扫瞄易伤 +${Math.round(DEFENSE_TIERS.drone.scanBonus[droneLvl + 1] * 100)}% · 功耗 ${DEFENSE_TIERS.drone.powerW[droneLvl + 1]}W`
            : '护航猎杀重型无人机已满级',
        costText:
          droneLvl < DEFENSE_TIERS.drone.maxLevel
            ? formatCost(DEFENSE_TIERS.drone.costs[droneLvl + 1])
            : '已满级',
        lockedMsg: !state.tech.modules.aerial_defense ? '需智脑解锁激光与无人机模块' : undefined,
      },
    ];

    const defFatigueKeys = new Set<DefenseFatigueKey>(['turret', 'shock_grid', 'rooftop_laser', 'drone']);
    const upgradeGridHtml = upgradeCards
      .map((u) => {
        const maxed = u.cur >= u.max;
        const locked = Boolean(u.lockedMsg);
        const btnLabel = locked ? '未解锁前置' : maxed ? '已满级' : u.cur === 0 ? '建造部署' : '升级防线';
        const isFatiguedType = defFatigueKeys.has(u.id as DefenseFatigueKey) && u.cur > 0;
        const fat = isFatiguedType
          ? Math.round(state.shelter.defenseFatigue?.[u.id as DefenseFatigueKey] ?? 0)
          : 0;
        const maintBtn = isFatiguedType
          ? `<button class="btn btn-amber" data-action="maintain-defense" data-arg="${u.id}" ${fat < 1 ? 'disabled' : ''}>🔧 维护 (${fat}%)</button>`
          : '';
        return `<div class="card-item">
          <div><strong>${u.title} <span style="color:#38bdf8;">(${u.cur}/${u.max})</span></strong><p>${u.desc}${isFatiguedType ? ` · 疲劳 ${fat}% (效率${Math.round(getFacilityEfficiency(fat) * 100)}%)` : ''}</p></div>
          <div class="card-cost">${locked ? u.lockedMsg : u.costText}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn ${maxed || locked ? 'btn-ghost' : 'btn-cyan'}" data-action="upgrade-defense" data-arg="${u.id}" ${maxed || locked ? 'disabled' : ''}>${btnLabel}</button>
            ${maintBtn}
          </div>
        </div>`;
      })
      .join('');

    const interiorDefHtml = (state.shelter.interiorDefenses ?? [])
      .map((slot) => {
        const zone = slot.x < WORLD.ISOLATION_GATE_X ? '左侧缓冲区' : '右侧核心防区';
        if (!slot.kind) {
          const btns = (Object.values(INTERIOR_DEFENSES) as Array<(typeof INTERIOR_DEFENSES)[InteriorDefenseKind]>)
            .map(
              (def) => `<button class="btn btn-cyan" data-action="deploy-interior" data-arg="${slot.id}:${def.id}">${def.name} (${formatCost(def.cost)})</button>`,
            )
            .join('');
          return `<div class="card-item">
            <div><strong>${slot.id}（x=${slot.x} · ${zone}）</strong><p>空置室内纵深防线槽位，可选部署哨塔 / 绊雷 / 电弧塔 / 拒马。</p></div>
            <div style="display:flex;gap:6px;flex-wrap:wrap;">${btns}</div>
          </div>`;
        }
        const def = INTERIOR_DEFENSES[slot.kind];
        const lvl = Math.max(1, Math.min(3, slot.level ?? 1));
        const mult = INTERIOR_DEFENSE_LEVEL_MULTS[lvl] ?? 1;
        const upCost = lvl < 3 ? formatCost(getInteriorDefenseUpgradeCost(slot.kind, lvl + 1)) : '已满级';
        const fat = Math.round(slot.fatigue ?? 0);
        const effPct = Math.round(getFacilityEfficiency(fat) * 100);
        return `<div class="card-item">
          <div><strong>${slot.id} · ${def.name} <span style="color:#facc15;">Lv.${lvl}/3</span>（${zone}）</strong><p>${def.desc} · 战力/耐久加成 ${Math.round(mult * 100)}%</p></div>
          <div class="card-cost">耐久 ${Math.round(slot.hp)}/${slot.maxHp} · 疲劳 ${fat}% (效率 ${effPct}%) · 功耗 ${def.powerW}W</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn ${lvl >= 3 ? 'btn-ghost' : 'btn-cyan'}" data-action="upgrade-interior" data-arg="${slot.id}" ${lvl >= 3 ? 'disabled' : ''}>${lvl >= 3 ? '已满级 Lv.3' : `⬆ 升级 Lv.${lvl + 1} (${upCost})`}</button>
            <button class="btn btn-amber" data-action="repair-interior" data-arg="${slot.id}" ${slot.hp >= slot.maxHp && fat < 1 ? 'disabled' : ''}>🔧 修缮维护</button>
            <button class="btn btn-danger" data-action="dismantle-interior" data-arg="${slot.id}">拆除返50%</button>
          </div>
        </div>`;
      })
      .join('');

    const wsResBar = `<div class="modal-res-bar">
      <span>废料 <b>${Math.floor(state.resources.scrap)}</b></span>
      <span>电子 <b>${Math.floor(state.resources.electronics)}</b></span>
      <span>晶核 <b>${Math.floor(state.resources.core)}</b></span>
      <span>高阶残骸 <b>${Math.floor(state.resources.rarePart)}</b></span>
      <span>弹药 <b>${Math.floor(state.resources.ammo)}</b></span>
    </div>`;

    const wsTabs = `
      <div class="modal-tabs">
        <button class="modal-tab ${this.workshopTab === 'defenses' ? 'active' : ''}" data-action="switch-workshop-tab" data-arg="defenses">🛡 闸门与外围防线</button>
        <button class="modal-tab ${this.workshopTab === 'weapons' ? 'active' : ''}" data-action="switch-workshop-tab" data-arg="weapons">🔫 武器与弹药制造</button>
        <button class="modal-tab ${this.workshopTab === 'interior' ? 'active' : ''}" data-action="switch-workshop-tab" data-arg="interior">🎯 室内纵深防线</button>
      </div>`;

    let wsBody = '';
    if (this.workshopTab === 'defenses') {
      wsBody = `
        <div class="modal-section">
          <h3>避难所抢修与闸门控制</h3>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-amber" data-action="repair" data-arg="outer">🔧 抢修防爆外闸 (废料8 · 工坊7折)</button>
            <button class="btn btn-cyan" data-action="toggle-iso">${state.shelter.isolationGateOpen ? '🔒 落下内部隔离闸' : '🚪 开启内部隔离闸'}</button>
            <button class="btn btn-ghost" data-action="repair" data-arg="isolation">修缮隔离闸 (废料10)</button>
            <button class="btn btn-cyan" data-action="maintain-all">🔧 一键维护全部疲劳防线</button>
          </div>
        </div>
        <div class="modal-section">
          <h3>基地防线升级（闸门 / 炮塔 / 高压电网 / 房顶激光炮 / 无人机）</h3>
          <div class="cards-grid">${upgradeGridHtml}</div>
        </div>
      `;
    } else if (this.workshopTab === 'weapons') {
      wsBody = `
        <div class="modal-section">
          <h3>弹药与外围工事压制</h3>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-amber" data-action="craft-supply" data-arg="ammo">压制通用弹药 (废料6)</button>
            <button class="btn btn-ghost" data-action="craft-supply" data-arg="smoke">合成应急烟雾弹 (废料2)</button>
            <button class="btn btn-ghost" data-action="craft-supply" data-arg="barricade">门外加固拒马 (废料10)</button>
            <button class="btn btn-ghost" data-action="craft-supply" data-arg="wire_trap">门外铁丝捕兽陷阱 (废料12 电子1)</button>
            <button class="btn btn-cyan" data-action="craft-supply" data-arg="electronics">分拣提炼电子残骸 (废料12→电子2)</button>
          </div>
        </div>
        <div class="modal-section">
          <h3>蓝图武器实体制造</h3>
          <div class="cards-grid">${bpWeapons}</div>
        </div>
      `;
    } else {
      wsBody = `
        <div class="modal-section">
          <h3>避难所室内纵深防线（0F 内部 4 处布置点位）</h3>
          <div class="cards-grid">${interiorDefHtml}</div>
        </div>
      `;
    }

    return `
      <div class="modal-head">
        <h2>⚙ 工坊制造与防线总控</h2>
        <button class="btn" data-action="close-modal">关闭 [Esc]</button>
      </div>
      ${wsResBar}
      ${wsTabs}
      <div class="modal-msg">${this.modalMessage}</div>
      ${wsBody}
    `;
  }

  private buildMountainsHtml(state: GameState): string {
    const mountains = state.shelter.mountains ?? [];
    const connectedCount = mountains.filter((m) => m.status === 'connected').length;
    const bonus = getMountainBonusState(state);
    const activeCols = getActiveRockCols(state);
    const activeFloors = getActiveUndergroundFloors(state);

    const svgLines = (['mt_iron', 'mt_geo', 'mt_glacier'] as MountainId[])
      .map((id) => {
        const def = MOUNTAIN_RANGES[id];
        const parent = def.connectsFrom ? MOUNTAIN_RANGES[def.connectsFrom] : null;
        if (!parent) return '';
        const node = mountains.find((m) => m.id === id);
        const status = node?.status ?? 'undiscovered';
        const stroke =
          status === 'connected' ? '#38bdf8' : status === 'tunneling' ? '#f59e0b' : 'rgba(148,163,184,0.35)';
        const dash = status === 'connected' ? '' : 'stroke-dasharray="6 4"';
        const width = status === 'connected' ? 2 + (node?.tunnelLevel ?? 1) * 0.8 : 2;
        return `<line x1="${parent.mapX}%" y1="${parent.mapY}%" x2="${def.mapX}%" y2="${def.mapY}%" stroke="${stroke}" stroke-width="${width}" ${dash} />`;
      })
      .join('');

    const nodeBadges = (['mt_main', 'mt_iron', 'mt_geo', 'mt_glacier'] as MountainId[])
      .map((id) => {
        const def = MOUNTAIN_RANGES[id];
        const node = mountains.find((m) => m.id === id);
        const status = node?.status ?? (id === 'mt_main' ? 'connected' : 'undiscovered');
        const cls =
          status === 'connected'
            ? 'mt-connected'
            : status === 'tunneling'
              ? 'mt-tunneling'
              : 'mt-undiscovered';
        const sub =
          id === 'mt_main'
            ? `${activeCols}格×${activeFloors.length}层`
            : status === 'connected'
              ? `已连通 · 隧道 Lv.${node?.tunnelLevel ?? 1}`
              : status === 'tunneling'
                ? `掘进中 ${Math.round(node?.tunnelProgress ?? 0)}%`
                : '未打通';
        return `<div class="mt-node ${cls}" style="left:${def.mapX}%;top:${def.mapY}%;">
          <strong>${def.name}</strong>
          <span>${sub}</span>
        </div>`;
      })
      .join('');

    const cardsHtml = (['mt_main', 'mt_iron', 'mt_geo', 'mt_glacier'] as MountainId[])
      .map((id) => {
        const def = MOUNTAIN_RANGES[id];
        const node = mountains.find((m) => m.id === id);
        const status = node?.status ?? (id === 'mt_main' ? 'connected' : 'undiscovered');
        if (id === 'mt_main') {
          return `<div class="card-item" style="border-color:#38bdf8;">
            <div><strong>🏔 ${def.name}（${def.subtitle}）</strong><p>${def.desc}</p></div>
            <div class="card-cost">主岩体规模：横向 ${activeCols} 格（${activeCols * 80}㎡）· 已探层数 B1–${activeFloors[activeFloors.length - 1]}</div>
            <button class="btn btn-cyan" data-action="open-brain">前往智脑扩展山体与深岩</button>
          </div>`;
        }

        const tLvl = node?.tunnelLevel ?? 1;
        const pct = Math.round(node?.tunnelProgress ?? 0);
        const prereqOk =
          !def.connectsFrom ||
          mountains.find((m) => m.id === def.connectsFrom)?.status === 'connected';
        let btnHtml = '';
        let statusText = '';
        if (status === 'undiscovered') {
          statusText = prereqOk
            ? `打通隧道消耗：${formatCost(def.tunnelCost)}`
            : `前置条件：需先连通【${MOUNTAIN_RANGES[def.connectsFrom!].name}】`;
          btnHtml = `<button class="btn ${prereqOk ? 'btn-amber' : 'btn-ghost'}" data-action="start-tunnel" data-arg="${id}" ${prereqOk ? '' : 'disabled'}>⛏ 启动跨山隧道掘进</button>`;
        } else if (status === 'tunneling') {
          statusText = `工程机器人正在全速开凿隧道（已完成 ${pct}%）`;
          btnHtml = `<button class="btn btn-ghost" disabled>掘进施工中 ${pct}%</button>`;
        } else {
          const multPct = Math.round((TUNNEL_LEVEL_MULTS[tLvl] ?? 1) * (node?.outpostBuilt ? 1.5 : 1) * 100);
          statusText =
            tLvl >= 3
              ? `Lv.3 磁浮网络满级（总倍率 ${multPct}%）`
              : `当前 Lv.${tLvl}（总倍率 ${multPct}%）· 升级需：${formatCost(TUNNEL_UPGRADE_COSTS[tLvl + 1])}`;
          const upBtn = `<button class="btn ${tLvl >= 3 ? 'btn-ghost' : 'btn-cyan'}" data-action="upgrade-tunnel" data-arg="${id}" ${tLvl >= 3 ? 'disabled' : ''}>${tLvl >= 3 ? '隧道满级 Lv.3' : `⬆ 升级隧道 Lv.${tLvl + 1}`}</button>`;
          let outpostBtn = '';
          if (!node?.outpostBuilt) {
            outpostBtn = `<button class="btn btn-amber" data-action="build-outpost" data-arg="${id}">🏗 建跨山前哨 (${formatCost(OUTPOST_BUILD_COSTS[id])})</button>`;
          } else {
            const cd = Math.ceil(node.dispatchCd ?? 0);
            outpostBtn = `<button class="btn ${cd > 0 ? 'btn-ghost' : 'btn-amber'}" data-action="dispatch-train" data-arg="${id}" ${cd > 0 ? 'disabled' : ''}>${cd > 0 ? `🚄 专列整备 (${cd}s)` : '🚄 调度磁浮补给列车'}</button>`;
          }
          btnHtml = `<div style="display:flex;gap:6px;flex-wrap:wrap;">${upBtn}${outpostBtn}</div>`;
        }
        return `<div class="card-item">
          <div><strong>🚇 ${def.name} · ${def.subtitle}${node?.outpostBuilt ? ' · 🛰前哨在线' : ''}</strong><p>${def.desc}</p></div>
          <div class="card-cost">${statusText}</div>
          ${btnHtml}
        </div>`;
      })
      .join('');

    const mtEv = state.shelter.mountainEvent;
    const mtEventHtml = mtEv
      ? `<div class="mt-event-banner">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
            <strong>${mtEv.title}</strong>
            <span style="font-family:monospace;">剩余处置时间 ${Math.ceil(mtEv.expiresIn)}s</span>
          </div>
          <p style="margin:0 0 8px 0;">${mtEv.desc}</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-cyan" data-action="resolve-mt-event" data-arg="mitigate">🛡 稳妥机器人处置（低风险收益）</button>
            <button class="btn btn-amber" data-action="resolve-mt-event" data-arg="harvest">⚡ 高效强采/导流（高额战略回报）</button>
          </div>
        </div>`
      : '';

    return `
      <div class="modal-head">
        <h2>🗺 深山多山系互联网络 · 跨山地下隧道与前哨总控</h2>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-amber" data-action="trigger-mt-event-test">📡 勘测跨山奇遇事件</button>
          <button class="btn btn-cyan" data-action="open-brain">返回智脑台</button>
          <button class="btn" data-action="close-modal">关闭 [Esc]</button>
        </div>
      </div>
      <div class="modal-msg">${this.modalMessage}</div>
      <div class="modal-section">
        ${mtEventHtml}
        <p style="margin:0 0 8px 0;color:#cbd5e1;font-size:12px;">
          已连通山系：<strong>${connectedCount} / 4</strong> · 额外地热电力 <strong>+${Math.round(bonus.powerBonusW)}W</strong> ·
          机器人提速 <strong>+${Math.round(bonus.botSpeedBonus * 100)}%</strong> · 仓储扩展 <strong>+${Math.round(bonus.storageBonus * 100)}%</strong> ·
          外闸岩层抗暴 <strong>+${Math.round(bonus.gateArmorBonus * 100)}%</strong>
        </p>
        <div class="mountain-map">
          <svg class="mountain-lines">${svgLines}</svg>
          ${nodeBadges}
        </div>
        <div class="cards-grid">${cardsHtml}</div>
      </div>
    `;
  }

  private wrapInspectModal(title: string, bodyHtml: string, extraTopBtns = ''): string {
    return `
      <div class="modal-head">
        <h2>${title}</h2>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          ${extraTopBtns}
          <button class="btn" data-action="close-modal">关闭 [Esc]</button>
        </div>
      </div>
      <div class="modal-msg">${this.modalMessage}</div>
      <div class="modal-section">${bodyHtml}</div>
    `;
  }

  private buildInspectHtml(state: GameState): string {
    const t: InspectTarget | null | undefined = state.activeInspectTarget;
    if (!t) {
      return this.wrapInspectModal('设备检查', '<p style="color:#94a3b8;">未选中任何设备或区域。</p>');
    }

    if (t.kind === 'outer_gate') {
      const lvl = state.shelter.outerGateLevel ?? 1;
      const def = DEFENSE_TIERS.outer_gate;
      const maxed = lvl >= def.maxLevel;
      const nextCost = maxed ? '已满级' : formatCost(def.costs[lvl + 1]);
      const st = state.shelter.outerGateBreached ? '❌ 已击穿失守' : state.shelter.outerGateOpen ? '⚠ 开启通行中' : '🛡 已落锁密封';
      return this.wrapInspectModal(
        `🛡 防爆外闸 · ${def.names[lvl]} (Lv.${lvl}/${def.maxLevel})`,
        `<div class="card-item">
          <div><strong>状态：${st}</strong><p>当前耐久 ${Math.round(state.shelter.outerGateHp)} / ${state.shelter.outerGateMaxHp} · 下一级：${maxed ? '最高复合抗爆装甲' : `耐久 ${def.maxHp[lvl + 1]}`}</p></div>
          <div class="card-cost">升级需：${nextCost} · 抢修需：废料 ${state.shelter.outerGateBreached ? 14 : 8} (工坊7折)</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn ${maxed ? 'btn-ghost' : 'btn-cyan'}" data-action="upgrade-defense" data-arg="outer_gate" ${maxed ? 'disabled' : ''}>${maxed ? '已满级' : `⬆ 升级至 Lv.${lvl + 1}`}</button>
            <button class="btn btn-amber" data-action="repair" data-arg="outer">🔧 抢修外闸</button>
            <button class="btn btn-cyan" data-action="toggle-outer">${state.shelter.outerGateOpen ? '落下防爆外闸' : '开启防爆外闸（窗口期）'}</button>
          </div>
        </div>`,
        '<button class="btn btn-amber" data-action="open-workshop">打开工坊总控</button>',
      );
    }

    if (t.kind === 'isolation_gate') {
      const lvl = state.shelter.isolationGateLevel ?? 1;
      const def = DEFENSE_TIERS.isolation_gate;
      const maxed = lvl >= def.maxLevel;
      const nextCost = maxed ? '已满级' : formatCost(def.costs[lvl + 1]);
      return this.wrapInspectModal(
        `🚧 0F 内部密封隔离闸 · ${def.names[lvl]} (Lv.${lvl}/${def.maxLevel})`,
        `<div class="card-item">
          <div><strong>状态：${state.shelter.isolationGateOpen ? '开启通行中' : '🔒 已锁闭（左侧缓冲区独立封锁）'}</strong><p>耐久 ${Math.round(state.shelter.isolationGateHp)} / ${state.shelter.isolationGateMaxHp} · 突破外门后可将尸潮锁在门廊内消耗。</p></div>
          <div class="card-cost">升级需：${nextCost} · 修缮需：废料 10</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn ${maxed ? 'btn-ghost' : 'btn-cyan'}" data-action="upgrade-defense" data-arg="isolation_gate" ${maxed ? 'disabled' : ''}>${maxed ? '已满级' : `⬆ 升级至 Lv.${lvl + 1}`}</button>
            <button class="btn btn-cyan" data-action="toggle-iso">${state.shelter.isolationGateOpen ? '落下内部隔离闸' : '开启内部隔离闸'}</button>
            <button class="btn btn-amber" data-action="repair" data-arg="isolation">🔧 修缮隔离闸</button>
          </div>
        </div>`,
        '<button class="btn btn-amber" data-action="open-workshop">打开工坊总控</button>',
      );
    }

    if (t.kind === 'turret' || t.kind === 'shock_grid' || t.kind === 'rooftop_laser' || t.kind === 'drone') {
      const mapCfg = {
        turret: {
          lvl: Math.max(state.shelter.turretLevel ?? 0, state.shelter.turretBuilt ? 1 : 0),
          def: DEFENSE_TIERS.turret,
          req: state.tech.modules.turret_isolation,
          reqName: '自动炮塔与隔离闸权限',
          icon: '🔫',
          title: '0F 自动机枪炮塔',
          stat: (l: number) =>
            l > 0 ? `射程 ${DEFENSE_TIERS.turret.range[l]} · 伤害 ${DEFENSE_TIERS.turret.dmg[l]} · 功耗 ${DEFENSE_TIERS.turret.powerW[l]}W` : '尚未部署（消耗通用弹药自动截击外敌）',
        },
        shock_grid: {
          lvl: state.shelter.shockGridLevel ?? 0,
          def: DEFENSE_TIERS.shock_grid,
          req: true,
          reqName: '',
          icon: '⚡',
          title: '门外高压阻离电网',
          stat: (l: number) =>
            l > 0 ? `电击伤害 ${DEFENSE_TIERS.shock_grid.dmg[l]} · 功耗 ${DEFENSE_TIERS.shock_grid.powerW[l]}W${l >= 3 ? ' · 声波击退在线' : ''}` : '尚未部署（门外通电阻击与迟滞尸群）',
        },
        rooftop_laser: {
          lvl: state.shelter.rooftopLaserLevel ?? 0,
          def: DEFENSE_TIERS.rooftop_laser,
          req: state.tech.modules.aerial_defense,
          reqName: '房顶激光炮与无人机中枢',
          icon: '🔆',
          title: '房顶定向高能激光炮',
          stat: (l: number) =>
            l > 0 ? `穿甲伤害 ${DEFENSE_TIERS.rooftop_laser.dmg[l]} · 射程 ${DEFENSE_TIERS.rooftop_laser.range[l]} · 功耗 ${DEFENSE_TIERS.rooftop_laser.powerW[l]}W` : '尚未部署（无视护甲无需弹药）',
        },
        drone: {
          lvl: state.shelter.droneLevel ?? 0,
          def: DEFENSE_TIERS.drone,
          req: state.tech.modules.aerial_defense,
          reqName: '房顶激光炮与无人机中枢',
          icon: '🛸',
          title: '巡逻侦察攻击无人机',
          stat: (l: number) =>
            l > 0
              ? `巡逻 ${DEFENSE_TIERS.drone.patrolRange[l]} · 标记易伤 +${Math.round(DEFENSE_TIERS.drone.scanBonus[l] * 100)}% · 锁定 ${state.shelter.drone?.scannedIds?.length ?? 0} 目标`
              : '尚未部署（巡逻扫描易伤 + 自主点射）',
        },
      }[t.kind];
      const maxed = mapCfg.lvl >= mapCfg.def.maxLevel;
      const fat = Math.round(state.shelter.defenseFatigue?.[t.kind] ?? 0);
      const eff = Math.round(getFacilityEfficiency(fat) * 100);
      const costText = !mapCfg.req
        ? `需先在智脑解锁【${mapCfg.reqName}】`
        : maxed
          ? '已升至满级'
          : `下一级需：${formatCost(mapCfg.def.costs[mapCfg.lvl + 1])}`;
      return this.wrapInspectModal(
        `${mapCfg.icon} ${mapCfg.title} · ${mapCfg.def.names[mapCfg.lvl]} (Lv.${mapCfg.lvl}/${mapCfg.def.maxLevel})`,
        `<div class="card-item">
          <div><strong>${mapCfg.stat(mapCfg.lvl)}</strong><p>设备疲劳 ${fat}% · 当前战力效率 ${eff}%${t.kind === 'turret' ? ` · 库存弹药 ${Math.floor(state.resources.ammo)}` : ''}</p></div>
          <div class="card-cost">${costText}</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn ${maxed || !mapCfg.req ? 'btn-ghost' : 'btn-cyan'}" data-action="upgrade-defense" data-arg="${t.kind}" ${maxed || !mapCfg.req ? 'disabled' : ''}>${!mapCfg.req ? '未解锁前置' : maxed ? '已满级' : mapCfg.lvl === 0 ? '建造部署' : `⬆ 升级 Lv.${mapCfg.lvl + 1}`}</button>
            ${mapCfg.lvl > 0 ? `<button class="btn btn-amber" data-action="maintain-defense" data-arg="${t.kind}" ${fat < 1 ? 'disabled' : ''}>🔧 亲自维护 (${fat}%→0%)</button>` : ''}
            ${t.kind === 'turret' ? '<button class="btn btn-ghost" data-action="craft-supply" data-arg="ammo">压制通用弹药 (废料6)</button>' : ''}
          </div>
        </div>`,
        '<button class="btn btn-amber" data-action="open-workshop">打开工坊总控</button>',
      );
    }

    if (t.kind === 'trap') {
      const trap = state.shelter.traps.find((tr) => tr.id === t.id);
      if (!trap) return this.wrapInspectModal('外围陷阱位', '<p>未找到该防御点位。</p>');
      const isEmpty = !trap.kind || trap.hp <= 0;
      const name = trap.kind === 'barricade' ? '加固拒马' : trap.kind === 'wire_trap' ? '铁丝捕兽陷阱' : '空置外围工事位';
      return this.wrapInspectModal(
        `🪝 外围防御工事 · ${trap.id} (${name})`,
        `<div class="card-item">
          <div><strong>状态：${isEmpty ? '空置/已损毁' : `耐久 ${Math.round(trap.hp)} / ${trap.maxHp}`}</strong><p>拦截冲击防爆门的丧尸并造成反伤或减速，最多可同时部署 2 处外围工事。</p></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${!isEmpty && trap.hp < trap.maxHp ? `<button class="btn btn-amber" data-action="repair" data-arg="${trap.id}">🔧 修缮回满 (废料5)</button>` : ''}
            <button class="btn btn-cyan" data-action="craft-supply" data-arg="barricade">部署加固拒马 (废料10)</button>
            <button class="btn btn-cyan" data-action="craft-supply" data-arg="wire_trap">部署铁丝捕兽网 (废料12 电子1)</button>
          </div>
        </div>`,
        '<button class="btn btn-amber" data-action="open-workshop">打开工坊总控</button>',
      );
    }

    if (t.kind === 'interior_def') {
      const slot = (state.shelter.interiorDefenses ?? []).find((d) => d.id === t.id);
      if (!slot) return this.wrapInspectModal('室内防线点位', '<p>未找到该室内点位。</p>');
      const zone = slot.x < WORLD.ISOLATION_GATE_X ? '左侧缓冲区' : '右侧核心防区';
      if (!slot.kind) {
        const btns = (Object.values(INTERIOR_DEFENSES) as Array<(typeof INTERIOR_DEFENSES)[InteriorDefenseKind]>)
          .map((def) => `<button class="btn btn-cyan" data-action="deploy-interior" data-arg="${slot.id}:${def.id}">${def.name} (${formatCost(def.cost)})</button>`)
          .join('');
        return this.wrapInspectModal(
          `🎯 0F 室内纵深防线 · ${slot.id} (${zone})`,
          `<div class="card-item"><div><strong>当前空置槽位</strong><p>当外门突破时自动阻截或击退闯入避难所的丧尸与掠夺者。</p></div><div style="display:flex;gap:8px;flex-wrap:wrap;">${btns}</div></div>`,
        );
      }
      const def = INTERIOR_DEFENSES[slot.kind];
      const lvl = Math.max(1, Math.min(3, slot.level ?? 1));
      const mult = INTERIOR_DEFENSE_LEVEL_MULTS[lvl] ?? 1;
      const fat = Math.round(slot.fatigue ?? 0);
      const effPct = Math.round(getFacilityEfficiency(fat) * 100);
      const upCost = lvl < 3 ? formatCost(getInteriorDefenseUpgradeCost(slot.kind, lvl + 1)) : '已满级';
      return this.wrapInspectModal(
        `🎯 ${slot.id} · ${def.name} Lv.${lvl}/3（${zone}）`,
        `<div class="card-item">
          <div><strong>战力/耐久倍率 ${Math.round(mult * 100)}%</strong><p>${def.desc} · 功耗 ${def.powerW}W</p></div>
          <div class="card-cost">耐久 ${Math.round(slot.hp)}/${slot.maxHp} · 疲劳 ${fat}% (效率 ${effPct}%)</div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn ${lvl >= 3 ? 'btn-ghost' : 'btn-cyan'}" data-action="upgrade-interior" data-arg="${slot.id}" ${lvl >= 3 ? 'disabled' : ''}>${lvl >= 3 ? '已满级 Lv.3' : `⬆ 升级 Lv.${lvl + 1} (${upCost})`}</button>
            <button class="btn btn-amber" data-action="repair-interior" data-arg="${slot.id}" ${slot.hp >= slot.maxHp && fat < 1 ? 'disabled' : ''}>🔧 修缮维护</button>
            <button class="btn btn-danger" data-action="dismantle-interior" data-arg="${slot.id}">拆除返50%</button>
          </div>
        </div>`,
      );
    }

    if (t.kind === 'airlock') {
      const spraying = state.player.airlockTimer > 0;
      return this.wrapInspectModal(
        '💨 0F 负压消毒缓冲舱',
        `<div class="card-item">
          <div><strong>状态：${state.shelter.blackout ? '⚡ 断电离线' : spraying ? '正在喷淋消杀...' : '待命就绪'}</strong><p>角色当前压力值 ${Math.round(state.player.stress)}%，触发风淋可立即清除污染孢子与疲惫焦躁情绪（每日首次返回大幅降压）。</p></div>
          <button class="btn btn-cyan" data-action="use-airlock" ${state.shelter.blackout ? 'disabled' : ''}>💨 立刻启动高压消毒喷淋</button>
        </div>`,
      );
    }

    if (t.kind === 'elevator') {
      const floors: FloorId[] = ['0F', ...getActiveUndergroundFloors(state)];
      const floorBtns = floors
        .map((f) => {
          const cur = state.player.floor === f;
          const unlocked =
            f === '0F' ||
            state.shelter.unlockedFloors[f] ||
            (state.shelter.rockGrid ?? []).some((c) => c.floor === f && c.state === 'dug');
          const roomCount = state.shelter.slots.filter((s) => s.floor === f && s.room).length;
          return `<button class="btn ${cur ? 'btn-amber' : unlocked ? 'btn-cyan' : 'btn-ghost'}" data-action="ride-floor" data-arg="${f}" ${!unlocked || cur ? 'disabled' : ''}>${f}${cur ? '（当前）' : !unlocked ? '（未掘进）' : roomCount > 0 ? ` · ${roomCount}设施` : ' · 已连通'}</button>`;
        })
        .join('');
      return this.wrapInspectModal(
        `🛗 避难所垂直重型升降梯（当前：${state.player.floor} 层）`,
        `<div class="card-item"><div><strong>选择目标楼层直达</strong><p>点击楼层将自动乘梯垂直前往对应地下作业层（也可使用 [W/S] 手动升降）。</p></div><div style="display:flex;gap:8px;flex-wrap:wrap;">${floorBtns}</div></div>`,
      );
    }

    if (t.kind === 'monitor') {
      const m = computeShelterMetrics(state);
      const alert = computeIntruderAlert(state);
      const dl = computeDaylightState(state);
      const wMeta = WEATHER_META[state.weather?.kind ?? 'clear'];
      const extZombies = state.zombies.filter((z) => z.hp > 0 && z.x < 0).length;
      const inZombies = state.zombies.filter((z) => z.hp > 0 && z.x >= 0).length;
      const raiders = (state.raiders ?? []).filter((r) => r.hp > 0).length;
      const waterDays = Number.isFinite(m.netDaysWater) ? `${m.netDaysWater.toFixed(1)} 天` : '自给自足';
      const foodDays = Number.isFinite(m.netDaysFood) ? `${m.netDaysFood.toFixed(1)} 天` : '自给自足';
      return this.wrapInspectModal(
        '🖥 0F 战术安全监控墙总览',
        `<div class="cards-grid">
          <div class="card-item"><strong>⚡ 能源与循环指标</strong><p>供电负载 ${m.powerLoad} / ${m.powerCapacity} W${state.shelter.blackout ? '（已停电！）' : ''} · 电池 ${Math.round(state.shelter.batteryWh)}/${state.shelter.batteryMaxWh}Wh<br/>通风供给 ${m.ventLoad} / ${m.ventCapacity} · 空气质量 ${Math.round(state.shelter.airQuality)}%</p></div>
          <div class="card-item"><strong>🍞 生存储备推演</strong><p>净水 ${state.resources.water.toFixed(1)}（预计 ${waterDays}）<br/>食物 ${state.resources.food.toFixed(1)}（预计 ${foodDays}）</p></div>
          <div class="card-item"><strong>🚨 外围敌情与气象</strong><p>状态：${alert.message || '全避难所封闭安全'}<br/>${dl.icon} ${dl.label} · ${wMeta.icon}${wMeta.label} · 门外丧尸 ${extZombies} · 室内 ${inZombies} · 掠夺者 ${raiders}</p></div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;">
          <button class="btn btn-amber" data-action="open-workshop">⚙ 工坊与防线总控</button>
          <button class="btn btn-cyan" data-action="open-brain">🧠 打开智脑台</button>
          <button class="btn btn-cyan" data-action="open-mountains">🗺 跨山隧道网络</button>
          <button class="btn btn-amber" data-action="maintain-all">🔧 亲自维护全部疲劳设施</button>
        </div>`,
      );
    }

    if (t.kind === 'cot') {
      return this.wrapInspectModal(
        '🛏 0F 战备休息床',
        `<div class="card-item">
          <div><strong>体力 ${Math.round(state.player.stamina)}/${state.player.maxStamina} · 心理压力 ${Math.round(state.player.stress)}%</strong><p>小憩可立刻补满体力并降低 25% 心理压力；封闭/初检期间可直接开启 8x 时间推演。</p></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button class="btn btn-cyan" data-action="rest-cot" data-arg="rest">💤 立刻小憩恢复</button>
            <button class="btn btn-amber" data-action="rest-cot" data-arg="ff" ${state.phase !== 'closed' && state.phase !== 'prep' ? 'disabled' : ''}>⏩ 休息并开启 8x 推演</button>
          </div>
        </div>`,
      );
    }

    if (t.kind === 'decor') {
      const item = DECOR_ITEMS[t.id];
      const curTheme = state.shelter.decor?.lightingTheme ?? 'tactical';
      const themeBtns: Array<{ id: LightingTheme; label: string }> = [
        { id: 'tactical', label: '💡 冷青战术' },
        { id: 'warm_home', label: '🧡 暖橘归家' },
        { id: 'emerald_bio', label: '💚 柔绿微光' },
      ];
      return this.wrapInspectModal(
        `🏡 避难所软装 · ${item.name}`,
        `<div class="card-item">
          <div><strong>温馨生活设施已启用</strong><p>${item.desc}</p></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">${themeBtns.map((b) => `<button class="btn ${curTheme === b.id ? 'btn-cyan' : 'btn-ghost'}" data-action="set-lighting" data-arg="${b.id}">${b.label}</button>`).join('')}</div>
        </div>`,
      );
    }

    if (t.kind === 'rock_cell') {
      const cell = (state.shelter.rockGrid ?? []).find((c) => c.floor === t.floor && c.col === t.col);
      const stMap = { solid: '未掘进原生岩层', marked: '⛏ 已标记等待工程机器人掘进', dug: '已掘进巷道（可框选规划建房）' } as const;
      const oreMap = { stone: '普通花岗岩', scrap_vein: '金属废料矿脉 (+废料)', crystal_vein: '能量晶核矿脉 (+晶核)', rare_vein: '稀有战略晶脉 (+高阶残骸)' } as const;
      const st = cell?.state ?? 'solid';
      const ore = cell?.oreType ?? 'stone';
      return this.wrapInspectModal(
        `⛏ 地下岩层单元 · ${t.floor} 第 ${t.col + 1} 格`,
        `<div class="card-item">
          <div><strong>${stMap[st]} · 矿脉属性：${oreMap[ore]}</strong><p>岩层硬度耐久 ${Math.round(cell?.hp ?? 100)} / ${cell?.maxHp ?? 100} · 掘通产出：废料 ${cell?.yieldScrap ?? 8}</p></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${st === 'solid' ? `<button class="btn btn-amber" data-action="mark-rock" data-arg="${t.floor}:${t.col}:1">⛏ 标记此格挖掘</button>` : ''}
            ${st === 'marked' ? `<button class="btn btn-ghost" data-action="mark-rock" data-arg="${t.floor}:${t.col}:0">取消挖掘标记</button>` : ''}
            <button class="btn btn-cyan" data-action="open-planner-dig">进入批量框选掘进模式 [G]</button>
            ${st === 'dug' ? '<button class="btn btn-amber" data-action="open-planner-zone">进入区域建房模式</button>' : ''}
          </div>
        </div>`,
      );
    }

    if (t.kind === 'mountain_tunnel') {
      const def = MOUNTAIN_RANGES[t.id];
      const node = (state.shelter.mountains ?? []).find((m) => m.id === t.id);
      const status = node?.status ?? 'undiscovered';
      const tLvl = node?.tunnelLevel ?? 1;
      const cd = Math.ceil(node?.dispatchCd ?? 0);
      return this.wrapInspectModal(
        `🚇 跨山地下隧道 · ${def.name}`,
        `<div class="card-item">
          <div><strong>${def.subtitle}</strong><p>${def.desc}<br/>当前状态：${status === 'connected' ? `已连通（隧道 Lv.${tLvl}${node?.outpostBuilt ? ' · 前哨站在线' : ''}）` : status === 'tunneling' ? `正在向相邻山脉掘进（${Math.round(node?.tunnelProgress ?? 0)}%）` : `尚未勘探掘进（需：${formatCost(def.tunnelCost)}）`}</p></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            ${status === 'undiscovered' ? `<button class="btn btn-amber" data-action="start-tunnel" data-arg="${t.id}">⛏ 启动跨山隧道掘进</button>` : ''}
            ${status === 'connected' && tLvl < 3 ? `<button class="btn btn-cyan" data-action="upgrade-tunnel" data-arg="${t.id}">⬆ 升级隧道至 Lv.${tLvl + 1}</button>` : ''}
            ${status === 'connected' && !node?.outpostBuilt ? `<button class="btn btn-amber" data-action="build-outpost" data-arg="${t.id}">🏗 建造前哨站</button>` : ''}
            ${status === 'connected' && node?.outpostBuilt ? `<button class="btn ${cd > 0 ? 'btn-ghost' : 'btn-amber'}" data-action="dispatch-train" data-arg="${t.id}" ${cd > 0 ? 'disabled' : ''}>${cd > 0 ? `🚄 专列冷却中 (${cd}s)` : '🚄 调度磁浮补给专列'}</button>` : ''}
            <button class="btn btn-cyan" data-action="open-mountains">🗺 打开全山系战略总图 [M]</button>
          </div>
        </div>`,
      );
    }

    if (t.kind === 'loot_node') {
      const node = state.lootNodes.find((n) => n.id === t.id);
      if (!node) return this.wrapInspectModal('外部搜刮点', '<p>该探索点当前不可用。</p>');
      return this.wrapInspectModal(
        `📦 外部探索点 · ${node.label}`,
        `<div class="card-item"><div><strong>${node.lootedThisWindow ? '本轮窗口期已搜空' : '可探索物资储备完整'}（距离 ${Math.round(Math.abs(state.player.x - node.x))}m）</strong><p>${node.isExpedition ? '★ 支线高危据点：掉落稀有高阶残骸与大量晶核。' : '常规废墟搜刮点：外出探索时靠近按住 [E] 即可搜集。'}<br/>预期掉落：${formatCost(node.table)}</p></div></div>`,
      );
    }

    // exterior_zone
    const zoneInfo = {
      near: { name: '近郊废墟区 (0 ~ -820m)', risk: '低-中危', desc: '紧邻避难所门廊，主要出没白阶/绿阶游荡丧尸，适合初期补充净水与金属废料。' },
      blocks: { name: '废墟街区 (-820 ~ -1620m)', risk: '中-高危', desc: '废弃街道与商铺遗存区，伴随疾跑者与喷酸丧尸，掠夺者亦常在此处巡逻。' },
      hazard: { name: '高危污染区 (-1620 ~ -2400m)', risk: '极危核心', desc: '深处军事据点与生化研究所所在区域，重甲、嘶吼者与领主级威胁密集出没。' },
    }[t.zone];
    const zoneZombies = state.zombies.filter((z) => {
      if (z.hp <= 0 || z.x >= 0) return false;
      if (t.zone === 'near') return z.x >= -820;
      if (t.zone === 'blocks') return z.x < -820 && z.x >= -1620;
      return z.x < -1620;
    }).length;
    return this.wrapInspectModal(
      `🏚 外部废土区域 · ${zoneInfo.name}`,
      `<div class="card-item"><div><strong>危险等级：${zoneInfo.risk} · 当前探测活跃丧尸：${zoneZombies} 只</strong><p>${zoneInfo.desc}</p></div><button class="btn btn-amber" data-action="open-workshop">查看防线与装备准备</button></div>`,
    );
  }

  private buildVictoryHtml(state: GameState): string {
    return `
      <div class="modal-head">
        <h2>深山堡垒雏形已成 — MVP 阶段通关！</h2>
      </div>
      <div class="modal-section">
        <p style="line-height:1.8;color:#cbd5e1;">
          你成功顶过了第 ${state.victory.daysSurvived} 天大尸潮的轮番冲击，打通了通往深山花岗岩脉的地下通道，并实现了水、粮、电力的永久正向循环。<br/>
          外面的无序废土已再难动摇这座灯火安稳的地下堡垒。<br/>
          <strong>安全评级：${state.victory.securityGrade} 级</strong>
        </p>
        <div style="display:flex;gap:10px;margin-top:14px;">
          <button class="btn btn-cyan" data-action="endless">继续无尽守卫模式</button>
          <button class="btn btn-amber" data-action="restart">开启新档重生</button>
        </div>
      </div>
    `;
  }

  private buildGameOverHtml(state: GameState): string {
    return `
      <div class="gameover-box">
        <h2 class="gameover-title">GAME OVER</h2>
        <p style="font-size:15px;color:#fecaca;margin:0 0 8px 0;">
          <strong>死亡原因：${state.gameOverReason || '被丧尸撕咬重伤阵亡'}</strong>
        </p>
        <p style="font-size:13px;color:#94a3b8;line-height:1.7;margin:0 0 18px 0;">
          你已坚持至第 ${state.day} 天。<br/>
          选择「继续游戏」将触发智脑时间回溯，清空随身背包未入库物资但保留所有已解析科技、武器制造与避难所防线；或选择「重新开始」创建全新开局。
        </p>
        <div style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap;">
          <button class="btn btn-cyan" style="padding:9px 18px;font-size:14px;" data-action="continue-rebirth">继续游戏（智脑回溯重生）</button>
          <button class="btn btn-danger" style="padding:9px 18px;font-size:14px;" data-action="restart">重新开始（全新存档）</button>
        </div>
      </div>
    `;
  }
}
