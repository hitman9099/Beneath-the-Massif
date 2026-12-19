import {
  BLUEPRINTS,
  FLOOR_EXCAVATE_COST,
  MODULES,
  ROOMS,
  SKILLS,
  WEAPONS,
  WORLD,
} from '../core/constants';
import { computeShelterMetrics } from '../core/simulation';
import type {
  ActionResult,
  BlueprintId,
  GameState,
  ModuleId,
  Resources,
  RoomType,
  SkillId,
  WeaponId,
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
  onExcavateFloor: (floor: 'B1' | 'B2') => ActionResult;
  onBuildRoom: (slotId: string, room: RoomType) => ActionResult;
  onDemolishRoom: (slotId: string) => ActionResult;
  onToggleRoom: (slotId: string) => ActionResult;
  onCraftWeapon: (id: BlueprintId) => ActionResult;
  onCraftSupplies: (kind: 'ammo' | 'smoke' | 'barricade' | 'wire_trap' | 'electronics') => ActionResult;
  onBuildTurret: () => ActionResult;
  onRepair: (target: 'outer' | 'isolation' | string) => ActionResult;
  onToggleIsolationGate: () => ActionResult;
  onContinueEndless: () => void;
  onRestartNew: () => void;
  getZoom: () => number;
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
  private lastModalKey = '';
  private currentModal: GameState['activeModal'] = null;

  private elDay = document.getElementById('hud-day')!;
  private elPhase = document.getElementById('hud-phase')!;
  private elTimer = document.getElementById('hud-timer')!;
  private elSafePill = document.getElementById('hud-safe-pill')!;
  private elSafeBanner = document.getElementById('safe-banner')!;
  private elHordeBadge = document.getElementById('hud-horde-badge')!;
  private btnSkipPrep = document.getElementById('btn-skip-prep') as HTMLButtonElement;
  private btnCommitWindow = document.getElementById('btn-commit-window') as HTMLButtonElement;
  private btnFf = document.getElementById('btn-ff') as HTMLButtonElement;
  private btnOpenBrain = document.getElementById('btn-open-brain') as HTMLButtonElement;
  private btnOpenWorkshop = document.getElementById('btn-open-workshop') as HTMLButtonElement;
  private btnBgm = document.getElementById('btn-bgm') as HTMLButtonElement;
  private btnMute = document.getElementById('btn-mute') as HTMLButtonElement;
  private elZoom = document.getElementById('hud-zoom')!;

  private btnToggleMonitor = document.getElementById('btn-toggle-monitor') as HTMLButtonElement;
  private elMonitorBody = document.getElementById('monitor-body')!;
  private elOuterGate = document.getElementById('m-outer-gate')!;
  private elIsoGate = document.getElementById('m-iso-gate')!;
  private elTraps = document.getElementById('m-traps')!;
  private elPower = document.getElementById('m-power')!;
  private elBattery = document.getElementById('m-battery')!;
  private elAir = document.getElementById('m-air')!;
  private elWater = document.getElementById('m-water')!;
  private elFood = document.getElementById('m-food')!;
  private elZombies = document.getElementById('m-zombies')!;
  private elScrap = document.getElementById('r-scrap')!;
  private elElec = document.getElementById('r-elec')!;
  private elCore = document.getElementById('r-core')!;
  private elRare = document.getElementById('r-rare')!;
  private elGold = document.getElementById('r-gold')!;
  private elGoalList = document.getElementById('m-goal-checklist')!;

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
    this.btnFf.addEventListener('click', () => this.cb.onToggleFastForward());
    this.btnBgm.addEventListener('click', () => this.cb.onToggleBgm());
    this.btnMute.addEventListener('click', () => this.cb.onToggleMute());
    this.btnOpenBrain.addEventListener('click', () => {
      this.modalMessage = '';
      this.cb.onOpenModal('brain', null);
    });
    this.btnOpenWorkshop.addEventListener('click', () => {
      this.modalMessage = '';
      this.cb.onOpenModal('workshop', null);
    });
    this.btnToggleMonitor.addEventListener('click', () => {
      const collapsed = this.elMonitorBody.classList.toggle('hidden');
      this.btnToggleMonitor.textContent = collapsed ? '展开' : '折叠';
    });

    this.elModalOverlay.addEventListener('click', (e) => {
      if (e.target === this.elModalOverlay) {
        if (this.currentModal !== 'victory') {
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
      } else if (action === 'unlock-skill') res = this.cb.onUnlockSkill(arg as SkillId);
      else if (action === 'unlock-bp') res = this.cb.onUnlockBlueprint(arg as BlueprintId);
      else if (action === 'unlock-mod') res = this.cb.onUnlockModule(arg as ModuleId);
      else if (action === 'excavate') res = this.cb.onExcavateFloor(arg as 'B1' | 'B2');
      else if (action === 'open-slot') {
        this.modalMessage = '';
        this.cb.onOpenModal('build', arg);
        return;
      } else if (action === 'build-room') {
        const [slotId, room] = arg.split(':');
        res = this.cb.onBuildRoom(slotId, room as RoomType);
      } else if (action === 'demolish-room') res = this.cb.onDemolishRoom(arg);
      else if (action === 'toggle-room') res = this.cb.onToggleRoom(arg);
      else if (action === 'craft-weapon') res = this.cb.onCraftWeapon(arg as BlueprintId);
      else if (action === 'craft-supply') {
        res = this.cb.onCraftSupplies(arg as 'ammo' | 'smoke' | 'barricade' | 'wire_trap' | 'electronics');
      } else if (action === 'build-turret') res = this.cb.onBuildTurret();
      else if (action === 'repair') res = this.cb.onRepair(arg);
      else if (action === 'toggle-iso') res = this.cb.onToggleIsolationGate();
      else if (action === 'endless') {
        this.cb.onContinueEndless();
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

    const insideSealedPowered =
      state.player.x >= 0 &&
      !state.shelter.outerGateOpen &&
      !state.shelter.outerGateBreached &&
      !state.shelter.blackout;
    if (insideSealedPowered) {
      this.elSafePill.textContent = '🛡 安全域';
      this.elSafePill.className = 'badge safe-pill safe-ok';
    } else if (state.shelter.blackout || state.shelter.outerGateBreached) {
      this.elSafePill.textContent = state.shelter.blackout ? '⚡ 基地断电' : '🚨 防线破损';
      this.elSafePill.className = 'badge safe-pill safe-danger';
    } else {
      this.elSafePill.textContent = state.player.x < 0 ? '☠ 危险废土' : '⚠ 闸门未闭';
      this.elSafePill.className = 'badge safe-pill safe-warn';
    }

    const bannerActive =
      (state.safeBannerTimer ?? 0) > 0 &&
      !state.shelter.outerGateOpen &&
      !state.shelter.outerGateBreached;
    this.elSafeBanner.classList.toggle('hidden', !bannerActive);
    if (bannerActive) {
      this.elSafeBanner.textContent =
        state.safeBannerText || '🛡 安全域已锁闭 · 外部威胁已隔绝';
    }

    this.elHordeBadge.classList.toggle('hidden', !state.hordeWarning);
    this.btnSkipPrep.classList.toggle('hidden', state.phase !== 'prep');
    this.btnCommitWindow.classList.toggle(
      'hidden',
      !(state.phase === 'window' && state.player.x >= 0),
    );
    this.btnFf.classList.toggle('hidden', state.phase !== 'prep' && state.phase !== 'closed');
    this.btnFf.classList.toggle('active', state.fastForward);
    this.btnFf.textContent = state.fastForward ? '推演中 8x' : '8x 推演';
    this.btnOpenBrain.disabled = state.player.x < 0;
    this.btnOpenWorkshop.disabled = state.player.x < 0;
    this.btnBgm.textContent = state.bgmMuted ? '音乐: 关' : '音乐: 开';
    this.btnMute.textContent = state.muted ? '音效: 关' : '音效: 开';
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
    this.elZombies.textContent = String(state.zombies.length);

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
      if (x >= WORLD.ELEVATOR_MIN_X && x <= WORLD.ELEVATOR_MAX_X && (state.shelter.unlockedFloors.B1 || state.shelter.unlockedFloors.B2)) {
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
        return slot.room
          ? `按 [E] 管理槽位 ${slot.id}（${ROOMS[slot.room].name}）`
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

    const modalKey = `${state.activeModal}:${state.activeBuildSlotId ?? ''}:${this.modalMessage}:${Math.floor(state.resources.scrap)}:${Math.floor(state.resources.core)}:${Math.floor(state.resources.rarePart)}:${Math.floor(state.resources.electronics)}:${state.shelter.unlockedFloors.B1}:${state.shelter.unlockedFloors.B2}:${state.shelter.turretBuilt}:${state.shelter.isolationGateOpen}`;
    if (modalKey === this.lastModalKey) return;
    this.lastModalKey = modalKey;

    this.elModalOverlay.classList.remove('hidden');

    if (state.activeModal === 'brain') {
      this.elModalCard.innerHTML = this.buildBrainHtml(state);
    } else if (state.activeModal === 'build') {
      this.elModalCard.innerHTML = this.buildSlotHtml(state);
    } else if (state.activeModal === 'workshop') {
      this.elModalCard.innerHTML = this.buildWorkshopHtml(state);
    } else if (state.activeModal === 'victory') {
      this.elModalCard.innerHTML = this.buildVictoryHtml(state);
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

    const b1Btn = state.shelter.unlockedFloors.B1
      ? `<button class="btn" disabled>B1 层已贯通</button>`
      : `<button class="btn btn-amber" data-action="excavate" data-arg="B1">掘进 B1 层 (${formatCost(FLOOR_EXCAVATE_COST.B1)})</button>`;
    const b2Btn = state.shelter.unlockedFloors.B2
      ? `<button class="btn" disabled>B2 层已贯通</button>`
      : `<button class="btn btn-amber" data-action="excavate" data-arg="B2">掘进 B2 层 (${formatCost(FLOOR_EXCAVATE_COST.B2)})</button>`;

    const slotsQuick = state.shelter.slots
      .map((slot) => {
        const floorOpen = state.shelter.unlockedFloors[slot.floor];
        const label = slot.room ? `${slot.id} ${ROOMS[slot.room].name}` : `${slot.id} 空槽`;
        return `<button class="btn ${slot.room ? 'btn-cyan' : 'btn-ghost'}" data-action="open-slot" data-arg="${slot.id}" ${floorOpen ? '' : 'disabled'}>${label}</button>`;
      })
      .join('');

    return `
      <div class="modal-head">
        <h2>废料解析智脑台</h2>
        <button class="btn" data-action="close-modal">关闭 [Esc]</button>
      </div>
      <div class="modal-msg">${this.modalMessage}</div>
      <div class="modal-section">
        <h3>地下层掘进与房间总览</h3>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px;">${b1Btn}${b2Btn}</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">${slotsQuick}</div>
      </div>
      <div class="modal-section"><h3>一、战斗技能线（废料 + 晶核）</h3><div class="cards-grid">${skillsHtml}</div></div>
      <div class="modal-section"><h3>二、武器蓝图线（高阶残骸 + 金币）</h3><div class="cards-grid">${bpHtml}</div></div>
      <div class="modal-section"><h3>三、避难所权限模块</h3><div class="cards-grid">${modHtml}</div></div>
    `;
  }

  private buildSlotHtml(state: GameState): string {
    const slot = state.shelter.slots.find((s) => s.id === state.activeBuildSlotId) ?? state.shelter.slots[0];
    const availRooms = Object.values(ROOMS).filter((r) => r.floor === slot.floor);

    let body = '';
    if (slot.room) {
      const def = ROOMS[slot.room];
      body = `
        <div class="card-item">
          <div><strong>当前设施：${def.name}</strong><p>${def.desc}</p></div>
          <div class="card-cost">功耗 ${def.powerW}W · 通风占用 ${def.vent} · 状态：${slot.enabled ? '运行中' : '已断电'}</div>
          <div style="display:flex;gap:8px;">
            <button class="btn btn-cyan" data-action="toggle-room" data-arg="${slot.id}">${slot.enabled ? '切断电源 (OFF)' : '恢复供电 (ON)'}</button>
            <button class="btn btn-danger" data-action="demolish-room" data-arg="${slot.id}">拆除房间 (返还50%材料)</button>
          </div>
        </div>`;
    } else {
      body = `<div class="cards-grid">${availRooms
        .map(
          (r) => `<div class="card-item">
            <div><strong>${r.name}</strong><p>${r.desc}</p></div>
            <div class="card-cost">${formatCost(r.cost)} · 功耗 ${r.powerW}W</div>
            <button class="btn btn-amber" data-action="build-room" data-arg="${slot.id}:${r.id}">建造于 ${slot.id}</button>
          </div>`,
        )
        .join('')}</div>`;
    }

    return `
      <div class="modal-head">
        <h2>地下设施建造 · ${slot.id} (${slot.floor})</h2>
        <div style="display:flex;gap:8px;">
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

    return `
      <div class="modal-head">
        <h2>防御部署 · 工坊制造与抢修</h2>
        <button class="btn" data-action="close-modal">关闭 [Esc]</button>
      </div>
      <div class="modal-msg">${this.modalMessage}</div>
      <div class="modal-section">
        <h3>避难所核心防线与抢修</h3>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button class="btn btn-amber" data-action="repair" data-arg="outer">抢修防爆外闸 (废料8 · 工坊7折)</button>
          <button class="btn btn-cyan" data-action="build-turret" ${state.shelter.turretBuilt ? 'disabled' : ''}>${state.shelter.turretBuilt ? '0F炮塔已部署' : '建造0F自动炮塔 (废料24 电子6)'}</button>
          <button class="btn btn-cyan" data-action="toggle-iso">${state.shelter.isolationGateOpen ? '落下内部隔离闸' : '开启内部隔离闸'}</button>
          <button class="btn btn-ghost" data-action="repair" data-arg="isolation">修缮隔离闸 (废料10)</button>
        </div>
      </div>
      <div class="modal-section">
        <h3>弹药与外围防御制造</h3>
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
}
