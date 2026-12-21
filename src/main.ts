import './style.css';
import { AssetRegistry } from './assets/manifest';
import { SoundEngine } from './audio/soundEngine';
import { WORLD } from './core/constants';
import {
  clampDt,
  getActiveRockCols,
  getActiveUndergroundFloors,
  pushLog,
  startWindowPhase,
  toggleFastForward,
  triggerDeathRewind,
} from './core/simulation';
import { stepWorld } from './core/gameLoop';
import {
  createInitialState,
  deserializeState,
  loadOrCreateState,
  saveState,
  serializeState,
} from './core/state';
import type { GameState, PlannerTool, UndergroundFloorId, WeaponId } from './core/types';
import { InputController } from './input/inputController';
import { HudManager } from './render/hud';
import { type PlannerOverlayState, WorldRenderer } from './render/worldRenderer';
import { hitTestWorldTarget, isCombatHoverTarget, type WorldHitResult } from './systems/worldInteract';
import {
  analyzeMonsterIntel,
  applyFloorTemplate,
  assignSurvivorRole,
  buildMountainOutpost,
  buildRoom,
  buildTurret,
  buyShelterBot,
  commitWindowEarly,
  craftSupplies,
  craftWeapon,
  createCustomRoomZone,
  demolishRoom,
  deployInteriorDefense,
  dispatchMountainTrain,
  dismantleInteriorDefense,
  excavateFloor,
  expandDeepStrata,
  expandMountainWidth,
  grantTestResources,
  maintainAllManual,
  maintainDefense,
  maintainRoom,
  markRockCells,
  migrateMountainFortress,
  repairInteriorDefense,
  repairStructure,
  rescueNearestTestSurvivor,
  rescueSurvivor,
  resolveMountainEvent,
  restAtCot,
  rideElevatorToFloor,
  setBotMode,
  setLightingTheme,
  setWeatherTest,
  spawnBossWaveTest,
  spawnRaiderRaidTest,
  startMountainTunnel,
  toggleIsolationGate,
  toggleOuterGate,
  toggleRoomEnabled,
  triggerEmpPulse,
  triggerLightningNow,
  triggerMountainEventTest,
  triggerOrbitalStrike,
  unlockBlueprint,
  unlockDecor,
  unlockModule,
  unlockSkill,
  upgradeBotHub,
  upgradeDefense,
  upgradeInteriorDefense,
  upgradeMountainTunnel,
  upgradeRoom,
  useAirlockDisinfect,
} from './systems/shelter';

declare global {
  interface Window {
    __stepFrame?: (dt: number) => void;
    __getState?: () => GameState;
  }
}

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const params = new URLSearchParams(window.location.search);
const isCaptureMode = params.has('capture');

function getSafeStorage(): Storage {
  try {
    return window.localStorage;
  } catch {
    const mem = new Map<string, string>();
    return {
      get length() {
        return mem.size;
      },
      clear: () => mem.clear(),
      getItem: (k: string) => mem.get(k) ?? null,
      key: (i: number) => Array.from(mem.keys())[i] ?? null,
      removeItem: (k: string) => {
        mem.delete(k);
      },
      setItem: (k: string, v: string) => {
        mem.set(k, v);
      },
    };
  }
}

let plannerTool: PlannerTool = 'none';
let plannerDragStart: { x: number; y: number } | null = null;
let plannerDragCur: { x: number; y: number } | null = null;
let plannerHoverWorld: { x: number; y: number } | null = null;
let plannerPanX = 0;
let plannerPanY = 0;
let pendingZone: { floor: UndergroundFloorId; colStart: number; colEnd: number } | null = null;
let hoverTarget: WorldHitResult | null = null;

function setPlannerToolMode(tool: PlannerTool): void {
  if (tool !== 'none' && state.player.x < 0) {
    pushLog(state, 'warn', '请先回到避难所内再使用掘进规划');
    return;
  }
  if (tool !== 'none' && plannerTool === 'none') {
    plannerPanX = 0;
    plannerPanY = 0;
  }
  plannerTool = tool;
  plannerDragStart = null;
  plannerDragCur = null;
  if (tool !== 'none') {
    state.activeModal = null;
    state.activeBuildSlotId = null;
    state.activeInspectTarget = null;
    hoverTarget = null;
    canvas.style.cursor = 'crosshair';
  }
  inputController.setPlannerMode(tool !== 'none');
}

const safeStorage = getSafeStorage();
let state = loadOrCreateState(safeStorage, window.location.search);
const assets = new AssetRegistry();
const sound = new SoundEngine(assets);
const renderer = new WorldRenderer(canvas, assets);

if (!isCaptureMode) {
  void assets.preloadAll();
}

const hud = new HudManager({
  onSkipPrep: () => {
    if (state.phase === 'prep') {
      startWindowPhase(state);
      saveNow();
    }
  },
  onCommitWindow: () => {
    const res = commitWindowEarly(state);
    if (!res.ok && res.reason) pushLog(state, 'warn', res.reason);
    saveNow();
  },
  onToggleFastForward: () => {
    toggleFastForward(state);
  },
  onToggleBgm: () => {
    sound.unlock();
    state.bgmMuted = !Boolean(state.bgmMuted);
    sound.updateMix(state);
    saveNow();
  },
  onToggleMute: () => {
    sound.unlock();
    state.muted = !state.muted;
    sound.setMuted(state.muted);
    saveNow();
  },
  onOpenModal: (modal, slotId = null) => {
    if (state.victory.achieved && !state.victory.continuingEndless) return;
    if (modal && modal !== 'victory' && modal !== 'inspect' && state.player.x < 0) {
      pushLog(state, 'warn', '请先回到避难所内再操作终端');
      return;
    }
    if (modal) {
      setPlannerToolMode('none');
      if (slotId) pendingZone = null;
    } else {
      pendingZone = null;
    }
    if (modal !== 'inspect') {
      state.activeInspectTarget = null;
    }
    state.activeModal = modal;
    state.activeBuildSlotId = slotId ?? null;
  },
  onUnlockSkill: (id) => {
    const r = unlockSkill(state, id);
    saveNow();
    return r;
  },
  onUnlockBlueprint: (id) => {
    const r = unlockBlueprint(state, id);
    saveNow();
    return r;
  },
  onUnlockModule: (id) => {
    const r = unlockModule(state, id);
    saveNow();
    return r;
  },
  onExcavateFloor: (floor) => {
    const r = excavateFloor(state, floor);
    saveNow();
    return r;
  },
  onGrantTestResources: () => {
    const r = grantTestResources(state);
    saveNow();
    return r;
  },
  onAnalyzeIntel: (tier) => {
    const r = analyzeMonsterIntel(state, tier);
    saveNow();
    return r;
  },
  onAssignSurvivor: (survivorId, role) => {
    const r = assignSurvivorRole(state, survivorId, role);
    saveNow();
    return r;
  },
  onMigrateMountain: () => {
    const r = migrateMountainFortress(state);
    saveNow();
    return r;
  },
  onSpawnBossTest: () => {
    const r = spawnBossWaveTest(state);
    saveNow();
    return r;
  },
  onSpawnRaiderTest: () => {
    const r = spawnRaiderRaidTest(state);
    saveNow();
    return r;
  },
  onBuildRoom: (slotId, room) => {
    const r = buildRoom(state, slotId, room);
    saveNow();
    return r;
  },
  onDemolishRoom: (slotId) => {
    const r = demolishRoom(state, slotId);
    saveNow();
    return r;
  },
  onToggleRoom: (slotId) => {
    const r = toggleRoomEnabled(state, slotId);
    saveNow();
    return r;
  },
  onMaintainRoom: (slotId) => {
    const r = maintainRoom(state, slotId);
    saveNow();
    return r;
  },
  onMaintainDefense: (key) => {
    const r = maintainDefense(state, key);
    saveNow();
    return r;
  },
  onMaintainAll: () => {
    const r = maintainAllManual(state);
    saveNow();
    return r;
  },
  onDeployInteriorDefense: (slotId, kind) => {
    const r = deployInteriorDefense(state, slotId, kind);
    saveNow();
    return r;
  },
  onRepairInteriorDefense: (slotId) => {
    const r = repairInteriorDefense(state, slotId);
    saveNow();
    return r;
  },
  onDismantleInteriorDefense: (slotId) => {
    const r = dismantleInteriorDefense(state, slotId);
    saveNow();
    return r;
  },
  onUnlockDecor: (id) => {
    const r = unlockDecor(state, id);
    saveNow();
    return r;
  },
  onSetLightingTheme: (theme) => {
    const r = setLightingTheme(state, theme);
    saveNow();
    return r;
  },
  onSetWeatherTest: (kind) => {
    const r = setWeatherTest(state, kind);
    saveNow();
    return r;
  },
  onTriggerLightning: () => {
    const r = triggerLightningNow(state);
    saveNow();
    return r;
  },
  onTogglePlanner: () => {
    setPlannerToolMode(plannerTool === 'none' ? 'dig' : 'none');
  },
  onSetPlannerTool: (tool) => {
    setPlannerToolMode(tool);
  },
  onApplyFloorTemplate: (floor) => {
    const r = applyFloorTemplate(state, floor);
    if (!r.ok && r.reason) pushLog(state, 'warn', r.reason);
    saveNow();
    return r;
  },
  onUpgradeBotHub: () => {
    const r = upgradeBotHub(state);
    saveNow();
    return r;
  },
  onBuyBot: () => {
    const r = buyShelterBot(state);
    saveNow();
    return r;
  },
  onSetBotMode: (botId, mode) => {
    const r = setBotMode(state, botId, mode);
    saveNow();
    return r;
  },
  onBuildCustomZone: (floor, colStart, colEnd, room) => {
    const r = createCustomRoomZone(state, floor, colStart, colEnd, room);
    if (r.ok) pendingZone = null;
    saveNow();
    return r;
  },
  onUpgradeRoom: (slotId) => {
    const r = upgradeRoom(state, slotId);
    saveNow();
    return r;
  },
  onUpgradeInteriorDefense: (slotId) => {
    const r = upgradeInteriorDefense(state, slotId);
    saveNow();
    return r;
  },
  onExpandMountainWidth: () => {
    const r = expandMountainWidth(state);
    saveNow();
    return r;
  },
  onExpandDeepStrata: () => {
    const r = expandDeepStrata(state);
    saveNow();
    return r;
  },
  onStartMountainTunnel: (targetId) => {
    const r = startMountainTunnel(state, targetId);
    saveNow();
    return r;
  },
  onUpgradeMountainTunnel: (targetId) => {
    const r = upgradeMountainTunnel(state, targetId);
    saveNow();
    return r;
  },
  onTriggerOrbitalStrike: () => {
    const r = triggerOrbitalStrike(state);
    if (!r.ok && r.reason) pushLog(state, 'warn', r.reason);
    saveNow();
    return r;
  },
  onTriggerEmpPulse: () => {
    const r = triggerEmpPulse(state);
    if (!r.ok && r.reason) pushLog(state, 'warn', r.reason);
    saveNow();
    return r;
  },
  onBuildMountainOutpost: (targetId) => {
    const r = buildMountainOutpost(state, targetId);
    saveNow();
    return r;
  },
  onDispatchMountainTrain: (targetId) => {
    const r = dispatchMountainTrain(state, targetId);
    saveNow();
    return r;
  },
  onTriggerMountainEventTest: () => {
    const r = triggerMountainEventTest(state);
    saveNow();
    return r;
  },
  onResolveMountainEvent: (choice) => {
    const r = resolveMountainEvent(state, choice);
    saveNow();
    return r;
  },
  onExportSave: () => serializeState(state),
  onImportSave: (raw) => {
    const loaded = deserializeState(raw.trim());
    if (!loaded) return { ok: false, reason: '无效存档 JSON 或版本不匹配' };
    state = loaded;
    lastPhase = state.phase;
    hud.resetLogs();
    pushLog(state, 'info', '💾 已成功读取并导入外部备份存档！');
    saveNow();
    return { ok: true };
  },
  getPlannerState: () => ({
    tool: plannerTool,
    pendingZone,
  }),
  onRescueTestSurvivor: () => {
    const r = rescueNearestTestSurvivor(state);
    saveNow();
    return r;
  },
  onCraftWeapon: (id) => {
    const r = craftWeapon(state, id);
    saveNow();
    return r;
  },
  onCraftSupplies: (kind) => {
    const r = craftSupplies(state, kind);
    saveNow();
    return r;
  },
  onBuildTurret: () => {
    const r = buildTurret(state);
    saveNow();
    return r;
  },
  onUpgradeDefense: (id) => {
    const r = upgradeDefense(state, id);
    saveNow();
    return r;
  },
  onRepair: (target) => {
    const r = repairStructure(state, target);
    saveNow();
    return r;
  },
  onToggleOuterGate: () => {
    const r = toggleOuterGate(state);
    saveNow();
    return r;
  },
  onToggleIsolationGate: () => {
    const r = toggleIsolationGate(state);
    saveNow();
    return r;
  },
  onRideElevator: (floor) => {
    const r = rideElevatorToFloor(state, floor);
    saveNow();
    return r;
  },
  onUseAirlock: () => {
    const r = useAirlockDisinfect(state);
    saveNow();
    return r;
  },
  onRestAtCot: (fastForward) => {
    const r = restAtCot(state, fastForward);
    saveNow();
    return r;
  },
  onMarkRockCell: (floor, col, mark) => {
    const r = markRockCells(state, floor, col, col, mark);
    saveNow();
    return r;
  },
  onContinueEndless: () => {
    state.victory.continuingEndless = true;
    state.activeModal = null;
    startWindowPhase(state);
    saveNow();
  },
  onContinueRebirth: () => {
    triggerDeathRewind(state, state.gameOverReason || '被丧尸撕咬重伤阵亡');
    saveNow();
  },
  onRestartNew: () => {
    state = createInitialState(state.seed + 1);
    lastPhase = state.phase;
    hud.resetLogs();
    saveNow();
  },
  onSelectWeapon: (w: WeaponId) => {
    if (state.tech.craftedWeapons[w]) {
      state.player.weapon = w;
      state.player.reloadTimer = 0;
    }
  },
  getZoom: () => renderer.getZoom(),
});

function saveNow(): void {
  if (!isCaptureMode) {
    saveState(safeStorage, state);
  }
}

function handleQuickKey(code: string): void {
  if (state.victory.achieved && !state.victory.continuingEndless) return;
  if (state.activeModal === 'gameover') return;

  if (code === 'Escape') {
    if (plannerTool !== 'none') {
      setPlannerToolMode('none');
      return;
    }
    if (state.activeModal !== null && state.activeModal !== 'victory') {
      state.activeModal = null;
      state.activeBuildSlotId = null;
      state.activeInspectTarget = null;
      pendingZone = null;
    }
    return;
  }

  if (code === 'Tab') {
    hud.toggleMonitor();
    return;
  }

  if (code === 'KeyT') {
    if (state.activeModal === null && state.player.floor === '0F') {
      if (state.phase === 'window') {
        const res = toggleOuterGate(state);
        if (!res.ok && res.reason) pushLog(state, 'warn', res.reason);
        saveNow();
      } else {
        pushLog(state, 'info', '仅限时探索窗口期可手动开关防爆外闸');
      }
    }
    return;
  }

  if (code === 'KeyG') {
    if (state.activeModal === null && state.player.x >= 0) {
      setPlannerToolMode(plannerTool === 'none' ? 'dig' : 'none');
    }
    return;
  }

  if (code === 'KeyB') {
    if (state.player.x >= 0) {
      if (state.activeModal !== 'brain') setPlannerToolMode('none');
      state.activeModal = state.activeModal === 'brain' ? null : 'brain';
      state.activeBuildSlotId = null;
      state.activeInspectTarget = null;
      pendingZone = null;
    }
    return;
  }

  if (code === 'KeyM') {
    if (state.player.x >= 0) {
      if (state.activeModal !== 'mountains') setPlannerToolMode('none');
      state.activeModal = state.activeModal === 'mountains' ? null : 'mountains';
      state.activeBuildSlotId = null;
      state.activeInspectTarget = null;
      pendingZone = null;
    }
    return;
  }

  if (code === 'KeyO') {
    const r = triggerOrbitalStrike(state);
    if (!r.ok && r.reason) pushLog(state, 'warn', r.reason);
    saveNow();
    return;
  }

  if (code === 'KeyP') {
    const r = triggerEmpPulse(state);
    if (!r.ok && r.reason) pushLog(state, 'warn', r.reason);
    saveNow();
    return;
  }

  const weaponMap: Record<string, WeaponId> = {
    Digit1: 'pistol',
    Digit2: 'crossbow',
    Digit3: 'shotgun',
    Digit4: 'pulse',
    Digit5: 'railgun',
  };
  if (weaponMap[code]) {
    const w = weaponMap[code];
    if (state.tech.craftedWeapons[w]) {
      state.player.weapon = w;
      state.player.reloadTimer = 0;
    }
    return;
  }

  if (code === 'KeyE') {
    if (state.activeModal !== null) return;
    const x = state.player.x;
    if (state.player.floor === '0F') {
      if (x < 0 && state.phase === 'window') {
        const surv = (state.survivors ?? []).find(
          (s) => !s.rescued && Math.abs(s.fieldX - x) <= 72,
        );
        if (surv) {
          const res = rescueSurvivor(state, surv.id);
          if (!res.ok && res.reason) pushLog(state, 'warn', res.reason);
          saveNow();
          return;
        }
      }
      if (Math.abs(x - WORLD.OUTER_GATE_X) <= 55 && state.phase === 'window') {
        const res = toggleOuterGate(state);
        if (!res.ok && res.reason) pushLog(state, 'warn', res.reason);
        saveNow();
      } else if (
        state.tech.modules.turret_isolation &&
        Math.abs(x - WORLD.ISOLATION_GATE_X) <= 55
      ) {
        const res = toggleIsolationGate(state);
        if (!res.ok && res.reason) pushLog(state, 'warn', res.reason);
        saveNow();
      } else if (Math.abs(x - WORLD.BRAIN_X) <= 60) {
        state.activeModal = 'brain';
      } else if (Math.abs(x - WORLD.COT_X) <= 60) {
        restAtCot(state, state.phase === 'closed' || state.phase === 'prep');
      } else if (Math.abs(x - WORLD.MONITOR_X) <= 50) {
        state.activeModal = 'workshop';
      }
    } else {
      const slot = state.shelter.slots.find(
        (s) => s.floor === state.player.floor && Math.abs(s.x - x) <= 68,
      );
      if (slot) {
        state.activeBuildSlotId = slot.id;
        state.activeModal = 'build';
      }
    }
  }
}

const inputController = new InputController(
  canvas,
  renderer,
  () => sound.unlock(),
  handleQuickKey,
);

inputController.setWorldInteractHandlers({
  onWorldHover: (w) => {
    if (state.activeModal !== null || plannerTool !== 'none' || !w) {
      hoverTarget = null;
      canvas.style.cursor = plannerTool !== 'none' ? 'crosshair' : 'default';
      return;
    }
    const raw = hitTestWorldTarget(state, w.x, w.y);
    hoverTarget = isCombatHoverTarget(raw) ? raw : null;
    canvas.style.cursor = 'none';
  },
  onWorldClick: (w, button) => {
    // Left-click is exclusively for firing; only right-click (button === 2) inspects world objects.
    if (button !== 2 || state.activeModal !== null || plannerTool !== 'none') return false;
    const hit = hitTestWorldTarget(state, w.x, w.y);
    if (!hit) return false;
    // Ignore giant empty exterior wasteland backdrop on right-click so mis-clicks never pop useless modals.
    if (hit.kind === 'inspect' && hit.target.kind === 'exterior_zone') return false;
    if (hit.kind === 'modal') {
      state.activeModal = hit.modal;
      state.activeInspectTarget = null;
      state.activeBuildSlotId = null;
    } else if (hit.kind === 'build_slot') {
      state.activeBuildSlotId = hit.slotId;
      state.activeModal = 'build';
      state.activeInspectTarget = null;
    } else {
      state.activeInspectTarget = hit.target;
      state.activeModal = 'inspect';
      state.activeBuildSlotId = null;
    }
    hoverTarget = null;
    canvas.style.cursor = 'default';
    return true;
  },
});

function worldToGridCell(w: { x: number; y: number }): { fIdx: number; col: number } | null {
  const activeCols = getActiveRockCols(state);
  const activeFloors = getActiveUndergroundFloors(state);
  const col = Math.floor(w.x / WORLD.ROCK_CELL_W);
  if (col < 0 || col >= activeCols) return null;
  const fIdx = activeFloors.findIndex((f) => {
    const yB = WORLD.FLOOR_Y[f];
    return w.y >= yB - WORLD.FLOOR_HEIGHT && w.y <= yB;
  });
  if (fIdx < 0) return null;
  return { fIdx, col };
}

inputController.setPlannerMode(false, {
  onDragStart: (w) => {
    plannerDragStart = w;
    plannerDragCur = w;
  },
  onDragMove: (w) => {
    plannerHoverWorld = w;
    if (plannerDragStart) plannerDragCur = w;
  },
  onDragEnd: (w) => {
    const start = plannerDragStart;
    plannerDragStart = null;
    plannerDragCur = null;
    if (!start || plannerTool === 'none') return;
    const cA = worldToGridCell(start);
    const cB = worldToGridCell(w);
    if (!cA || !cB) return;

    const activeFloors = getActiveUndergroundFloors(state);
    const cMin = Math.min(cA.col, cB.col);
    const cMax = Math.max(cA.col, cB.col);
    if (plannerTool === 'dig') {
      const fMin = Math.min(cA.fIdx, cB.fIdx);
      const fMax = Math.max(cA.fIdx, cB.fIdx);
      let anyOk = false;
      let errMsg = '';
      for (let fi = fMin; fi <= fMax; fi++) {
        const res = markRockCells(state, activeFloors[fi], cMin, cMax, true);
        if (res.ok) anyOk = true;
        else if (!errMsg && res.reason) errMsg = res.reason;
      }
      if (!anyOk && errMsg) pushLog(state, 'warn', errMsg);
      saveNow();
    } else if (plannerTool === 'zone') {
      const floor = activeFloors[cA.fIdx];
      pendingZone = { floor, colStart: cMin, colEnd: cMax };
      state.activeBuildSlotId = null;
      state.activeModal = 'build';
    }
  },
  onRightClick: (w) => {
    if (plannerTool === 'none') return;
    const cell = worldToGridCell(w);
    if (!cell) return;
    const activeFloors = getActiveUndergroundFloors(state);
    markRockCells(state, activeFloors[cell.fIdx], cell.col, cell.col, false);
    saveNow();
  },
});

window.addEventListener('pointerdown', () => sound.unlock(), { once: true });
window.addEventListener('resize', () => renderer.resize());
window.addEventListener('beforeunload', saveNow);

let autosaveAcc = 0;
let lastPhase = state.phase;

function tickFrame(rawDt: number): void {
  const dt = clampDt(rawDt);
  const input = inputController.readInput(state);
  if (plannerTool !== 'none' && state.activeModal === null) {
    const pan = inputController.readPlannerPan();
    plannerPanX = Math.max(-700, Math.min(1200, plannerPanX + pan.dx * 620 * dt));
    plannerPanY = Math.max(-400, Math.min(600, plannerPanY + pan.dy * 480 * dt));
  }
  stepWorld(state, dt, input);
  sound.updateMix(state, renderer.getCameraPos());
  const plannerOverlay: PlannerOverlayState | undefined =
    plannerTool !== 'none'
      ? {
          tool: plannerTool,
          dragStart: plannerDragStart,
          dragCur: plannerDragCur,
          hoverWorld: plannerHoverWorld,
          panX: plannerPanX,
          panY: plannerPanY,
        }
      : undefined;
  const mouseScreen = inputController.getMouseScreenPos();
  if (state.activeModal !== null) {
    canvas.style.cursor = 'default';
  } else if (plannerTool !== 'none') {
    canvas.style.cursor = 'crosshair';
  } else {
    canvas.style.cursor = mouseScreen.inside ? 'none' : 'crosshair';
  }
  renderer.render(state, dt || 0.016, plannerOverlay, hoverTarget, mouseScreen);
  hud.render(state);

  if (state.phase !== lastPhase) {
    lastPhase = state.phase;
    saveNow();
  }
  autosaveAcc += dt;
  if (autosaveAcc >= 5) {
    autosaveAcc = 0;
    saveNow();
  }
}

if (isCaptureMode) {
  window.__stepFrame = (dt: number) => tickFrame(dt);
  window.__getState = () => state;
  renderer.render(state, 0.016);
  hud.render(state);
} else {
  let prevTime = performance.now();
  const loop = (now: number) => {
    const rawDt = (now - prevTime) / 1000;
    prevTime = now;
    tickFrame(rawDt);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
