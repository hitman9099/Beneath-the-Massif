import './style.css';
import { AssetRegistry } from './assets/manifest';
import { SoundEngine } from './audio/soundEngine';
import { WORLD } from './core/constants';
import {
  clampDt,
  pushLog,
  startWindowPhase,
  toggleFastForward,
  triggerDeathRewind,
} from './core/simulation';
import { stepWorld } from './core/gameLoop';
import { createInitialState, loadOrCreateState, saveState } from './core/state';
import type { GameState, WeaponId } from './core/types';
import { InputController } from './input/inputController';
import { HudManager } from './render/hud';
import { WorldRenderer } from './render/worldRenderer';
import {
  analyzeMonsterIntel,
  assignSurvivorRole,
  buildRoom,
  buildTurret,
  commitWindowEarly,
  craftSupplies,
  craftWeapon,
  demolishRoom,
  deployInteriorDefense,
  dismantleInteriorDefense,
  excavateFloor,
  grantTestResources,
  maintainAllManual,
  maintainDefense,
  maintainRoom,
  migrateMountainFortress,
  repairInteriorDefense,
  repairStructure,
  rescueNearestTestSurvivor,
  rescueSurvivor,
  restAtCot,
  setLightingTheme,
  setWeatherTest,
  spawnBossWaveTest,
  spawnRaiderRaidTest,
  toggleIsolationGate,
  toggleOuterGate,
  toggleRoomEnabled,
  triggerLightningNow,
  unlockBlueprint,
  unlockDecor,
  unlockModule,
  unlockSkill,
  upgradeDefense,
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
    if (modal && modal !== 'victory' && state.player.x < 0) {
      pushLog(state, 'warn', '请先回到避难所内再操作终端');
      return;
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
  onToggleIsolationGate: () => {
    const r = toggleIsolationGate(state);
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
    if (state.activeModal !== null && state.activeModal !== 'victory') {
      state.activeModal = null;
      state.activeBuildSlotId = null;
    }
    return;
  }

  if (code === 'KeyB') {
    if (state.player.x >= 0) {
      state.activeModal = state.activeModal === 'brain' ? null : 'brain';
      state.activeBuildSlotId = null;
    }
    return;
  }

  const weaponMap: Record<string, WeaponId> = {
    Digit1: 'pistol',
    Digit2: 'crossbow',
    Digit3: 'shotgun',
    Digit4: 'pulse',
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

window.addEventListener('pointerdown', () => sound.unlock(), { once: true });
window.addEventListener('resize', () => renderer.resize());
window.addEventListener('beforeunload', saveNow);

let autosaveAcc = 0;
let lastPhase = state.phase;

function tickFrame(rawDt: number): void {
  const dt = clampDt(rawDt);
  const input = inputController.readInput(state);
  stepWorld(state, dt, input);
  sound.updateMix(state);
  renderer.render(state, dt || 0.016);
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
