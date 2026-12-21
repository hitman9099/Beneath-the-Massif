import type * as THREE from 'three';
import { MOUNTAIN_RANGES, ROOMS, WEAPONS, WORLD, ZOMBIE_TYPES } from '../../core/constants';
import { getActiveRockCols, getActiveUndergroundFloors, getSlotColRange } from '../../core/simulation';
import type { GameState, MountainId } from '../../core/types';
import type { WorldHitResult } from '../../systems/worldInteract';
import type { MouseScreenState, PlannerOverlayState } from '../worldRenderer';
import { projectWorldBoxToScreen, projectWorldToScreen } from './coords';

/**
 * Renders crisp Chinese UI annotations, dynamic tactical crosshair + hitmarker + reload ring,
 * subtle right-click hover brackets, planner grids, enemy HP bars, and floating combat text
 * onto `#overlay-canvas` above WebGL so text and reticles stay razor-sharp.
 */
export class Overlay2D {
  private canvas: HTMLCanvasElement | null;
  private ctx: CanvasRenderingContext2D | null;

  private hitmarkerTimer = 0;
  private hitmarkerCrit = false;
  private hitmarkerKill = false;
  private prevZombieHurts = new Map<number, number>();
  private prevRaiderHurts = new Map<number, number>();
  private prevTotalKills = 0;
  private prevFloatingCount = 0;

  constructor(overlayCanvas: HTMLCanvasElement | null) {
    this.canvas = overlayCanvas;
    this.ctx = overlayCanvas ? overlayCanvas.getContext('2d') : null;
  }

  resize(viewW: number, viewH: number, dpr: number): void {
    if (!this.canvas || !this.ctx) return;
    this.canvas.width = Math.floor(viewW * dpr);
    this.canvas.height = Math.floor(viewH * dpr);
    this.canvas.style.width = `${viewW}px`;
    this.canvas.style.height = `${viewH}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private updateHitmarkerSignals(state: GameState, dt: number): void {
    this.hitmarkerTimer = Math.max(0, this.hitmarkerTimer - dt);

    const curKills =
      (state.stats?.totalZombiesKilled ?? 0) + (state.stats?.totalRaidersKilled ?? 0);
    if (curKills > this.prevTotalKills && this.prevTotalKills >= 0) {
      this.hitmarkerTimer = 0.24;
      this.hitmarkerKill = true;
      this.hitmarkerCrit = true;
    }
    this.prevTotalKills = curKills;

    // Detect weakpoint/crit hits from newly added floating texts
    if (state.floatingTexts.length > this.prevFloatingCount) {
      for (let i = this.prevFloatingCount; i < state.floatingTexts.length; i++) {
        const ft = state.floatingTexts[i];
        if (ft.text.includes('弱点') || ft.text.includes('暴击') || ft.text.includes('贯穿')) {
          this.hitmarkerTimer = Math.max(this.hitmarkerTimer, 0.2);
          this.hitmarkerCrit = true;
          this.hitmarkerKill = false;
        }
      }
    }
    this.prevFloatingCount = state.floatingTexts.length;

    for (const z of state.zombies) {
      const prev = this.prevZombieHurts.get(z.id) ?? 0;
      const cur = z.hurtTimer ?? 0;
      if (cur > prev + 0.04) {
        if (this.hitmarkerTimer <= 0.06) {
          this.hitmarkerCrit = false;
          this.hitmarkerKill = false;
        }
        this.hitmarkerTimer = Math.max(this.hitmarkerTimer, 0.16);
      }
      this.prevZombieHurts.set(z.id, cur);
    }
    for (const r of state.raiders ?? []) {
      const prev = this.prevRaiderHurts.get(r.id) ?? 0;
      const cur = r.hurtTimer ?? 0;
      if (cur > prev + 0.04) {
        if (this.hitmarkerTimer <= 0.06) {
          this.hitmarkerCrit = false;
          this.hitmarkerKill = false;
        }
        this.hitmarkerTimer = Math.max(this.hitmarkerTimer, 0.16);
      }
      this.prevRaiderHurts.set(r.id, cur);
    }
  }

  render(
    state: GameState,
    dt: number,
    camera: THREE.Camera,
    viewW: number,
    viewH: number,
    zoom: number,
    plannerOverlay?: PlannerOverlayState,
    hoverTarget?: WorldHitResult | null,
    mouseScreen?: MouseScreenState,
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.clearRect(0, 0, viewW, viewH);

    this.updateHitmarkerSignals(state, dt);

    // 1. Subtle 0F key station tags
    if (zoom >= 0.56) {
      const tags: { wx: number; wy: number; text: string; color: string }[] = [
        { wx: WORLD.AIRLOCK_X, wy: -158, text: '消毒舱', color: '#94a3b8' },
        { wx: WORLD.MONITOR_X, wy: -146, text: '监控墙', color: '#bae6fd' },
        { wx: WORLD.BRAIN_X, wy: -132, text: '[E] 智脑台', color: '#7dd3fc' },
        { wx: WORLD.COT_X, wy: -72, text: '[E] 休息床', color: '#fed7aa' },
      ];
      ctx.font = '11px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      for (const t of tags) {
        const pt = projectWorldToScreen(t.wx, t.wy, -0.35, camera, viewW, viewH);
        if (!pt.visible) continue;
        ctx.fillStyle = 'rgba(7, 11, 18, 0.65)';
        const w = Math.max(48, t.text.length * 10 + 10);
        ctx.fillRect(pt.x - w * 0.5, pt.y - 12, w, 16);
        ctx.fillStyle = t.color;
        ctx.fillText(t.text, pt.x, pt.y);
      }
    }

    // 2. Underground B1-B7 compact room status & fatigue bars
    const activeFloors = getActiveUndergroundFloors(state);
    const rockGrid = state.shelter.rockGrid ?? [];
    for (const slot of state.shelter.slots) {
      if (!activeFloors.includes(slot.floor)) continue;
      const yBottom = WORLD.FLOOR_Y[slot.floor];
      if (!slot.room) {
        const range = getSlotColRange(slot);
        const allDug = Array.from({ length: range.end - range.start + 1 }, (_, i) => range.start + i).every((c) => {
          const cell = rockGrid.find((rc) => rc.floor === slot.floor && rc.col === c);
          return cell ? cell.state === 'dug' : state.shelter.unlockedFloors[slot.floor];
        });
        if (!allDug) continue;
        const pt = projectWorldToScreen(slot.x, yBottom - 74, 0, camera, viewW, viewH);
        if (!pt.visible) continue;
        ctx.font = '11px "Segoe UI", "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
        ctx.fillRect(pt.x - 44, pt.y - 11, 88, 16);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.42)';
        ctx.lineWidth = 1;
        ctx.strokeRect(pt.x - 44, pt.y - 11, 88, 16);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillText(`${slot.id} [右键/E]`, pt.x, pt.y + 1);
        continue;
      }

      if (zoom < 0.5) continue;
      const def = ROOMS[slot.room];
      const lvl = Math.max(1, Math.min(3, slot.level ?? 1));
      const fatigue = Math.max(0, Math.min(100, slot.fatigue ?? 0));
      const ptTop = projectWorldToScreen(slot.x, yBottom - 156, -0.35, camera, viewW, viewH);
      const ptBot = projectWorldToScreen(slot.x, yBottom - 10, 0.1, camera, viewW, viewH);
      if (ptTop.visible) {
        const lbl = `${def.name} Lv.${lvl}`;
        ctx.font = 'bold 11px "Segoe UI", "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(7, 11, 18, 0.78)';
        const bw = Math.max(66, lbl.length * 10 + 12);
        ctx.fillRect(ptTop.x - bw * 0.5, ptTop.y - 11, bw, 15);
        ctx.fillStyle = lvl >= 3 ? '#facc15' : lvl === 2 ? '#7dd3fc' : '#e2e8f0';
        ctx.fillText(lbl, ptTop.x, ptTop.y);
      }
      if (ptBot.visible) {
        const barW = Math.max(36, 72 * zoom);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.fillRect(ptBot.x - barW * 0.5, ptBot.y - 4, barW, 4);
        ctx.fillStyle = fatigue >= 100 ? '#ef4444' : fatigue >= 70 ? '#f59e0b' : '#22c55e';
        ctx.fillRect(ptBot.x - barW * 0.5, ptBot.y - 4, (barW * fatigue) / 100, 4);
      }
    }

    // 3. Cross-mountain tunnel progress badges
    const activeCols = getActiveRockCols(state);
    const rightWallX = activeCols * WORLD.ROCK_CELL_W;
    const tunnelAnchors: { id: MountainId; yTop: number }[] = [
      { id: 'mt_iron', yTop: 220 },
      { id: 'mt_glacier', yTop: 420 },
      { id: 'mt_geo', yTop: 620 },
    ];
    for (const a of tunnelAnchors) {
      const node = (state.shelter.mountains ?? []).find((m) => m.id === a.id);
      if (!node) continue;
      const pt = projectWorldToScreen(rightWallX + 120, a.yTop + 34, 0, camera, viewW, viewH);
      if (!pt.visible) continue;
      const def = MOUNTAIN_RANGES[a.id];
      const txt =
        node.status === 'connected'
          ? `🚇 ${def.name} Lv.${node.tunnelLevel}`
          : node.status === 'tunneling'
            ? `⛏ ${def.name} ${Math.round(node.tunnelProgress)}%`
            : `? ${def.name}`;
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(7, 11, 18, 0.78)';
      ctx.fillRect(pt.x - 74, pt.y - 12, 148, 16);
      ctx.fillStyle = node.status === 'connected' ? '#7dd3fc' : node.status === 'tunneling' ? '#fbbf24' : '#94a3b8';
      ctx.fillText(txt, pt.x, pt.y);
    }

    // 4. Exterior loot labels
    for (const node of state.lootNodes) {
      if (node.lootedThisWindow) continue;
      const pt = projectWorldToScreen(node.x, -110, 0, camera, viewW, viewH);
      if (!pt.visible || pt.x < -80 || pt.x > viewW + 80) continue;
      ctx.font = 'bold 11px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(7, 11, 18, 0.8)';
      ctx.fillRect(pt.x - 48, pt.y - 12, 96, 16);
      ctx.fillStyle = node.isExpedition ? '#f59e0b' : '#7dd3fc';
      ctx.fillText(node.label, pt.x, pt.y);
    }

    // 5. Zombie / Raider overhead HP bars + enemy cursor-proximity check for red crosshair
    let hoveringEnemy = false;
    const mx = mouseScreen?.x ?? -9999;
    const my = mouseScreen?.y ?? -9999;

    for (const z of state.zombies) {
      if (z.hp <= 0) continue;
      const hOff = z.tier === 'boss' ? -145 : -98;
      const pt = projectWorldToScreen(z.x, z.y + hOff, 0.12, camera, viewW, viewH);
      if (mouseScreen?.inside && pt.visible) {
        const bodyCenter = projectWorldToScreen(z.x, z.y - 48, 0.12, camera, viewW, viewH);
        const rad = z.tier === 'boss' ? 56 : 36;
        if (Math.hypot(mx - bodyCenter.x, my - bodyCenter.y) <= rad) {
          hoveringEnemy = true;
        }
      }
      if (z.hp >= z.maxHp && z.tier !== 'boss') continue;
      if (!pt.visible || pt.x < -60 || pt.x > viewW + 60) continue;
      const bw = z.tier === 'boss' ? 76 : 42;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
      ctx.fillRect(pt.x - bw * 0.5, pt.y - 4, bw, 5);
      ctx.fillStyle = z.tier === 'boss' ? '#ef4444' : '#fb7185';
      ctx.fillRect(pt.x - bw * 0.5, pt.y - 4, (bw * Math.max(0, z.hp)) / Math.max(1, z.maxHp), 5);
      if (z.tier === 'boss') {
        ctx.font = 'bold 11px "Segoe UI", "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fecaca';
        ctx.fillText(ZOMBIE_TYPES.boss.label, pt.x, pt.y - 8);
      }
    }

    for (const r of state.raiders ?? []) {
      if (r.hp <= 0) continue;
      const pt = projectWorldToScreen(r.x, r.y - 100, 0.12, camera, viewW, viewH);
      if (mouseScreen?.inside && pt.visible) {
        const bodyCenter = projectWorldToScreen(r.x, r.y - 46, 0.12, camera, viewW, viewH);
        if (Math.hypot(mx - bodyCenter.x, my - bodyCenter.y) <= 36) {
          hoveringEnemy = true;
        }
      }
      if (!pt.visible) continue;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
      ctx.fillRect(pt.x - 21, pt.y - 4, 42, 5);
      ctx.fillStyle = '#f97316';
      ctx.fillRect(pt.x - 21, pt.y - 4, (42 * Math.max(0, r.hp)) / Math.max(1, r.maxHp), 5);
    }

    // 6. Floating combat texts
    ctx.font = 'bold 12px "Segoe UI", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center';
    for (const ft of state.floatingTexts) {
      if (ft.ttl <= 0) continue;
      const pt = projectWorldToScreen(ft.x, ft.y, 0.25, camera, viewW, viewH);
      if (!pt.visible) continue;
      ctx.globalAlpha = Math.min(1, ft.ttl * 1.6);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.78)';
      ctx.fillText(ft.text, pt.x + 1, pt.y + 1);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, pt.x, pt.y);
      ctx.globalAlpha = 1;
    }

    // 7. Player overhead reload bar
    if (state.player.reloadTimer > 0) {
      const pt = projectWorldToScreen(state.player.x, state.player.y - 104, 0.2, camera, viewW, viewH);
      if (pt.visible) {
        ctx.fillStyle = 'rgba(7, 11, 18, 0.85)';
        ctx.fillRect(pt.x - 28, pt.y - 10, 56, 12);
        ctx.fillStyle = '#f59e0b';
        ctx.font = 'bold 10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`换弹 ${state.player.reloadTimer.toFixed(1)}s`, pt.x, pt.y - 1);
      }
    }

    // 8. Planner grid overlay OR subtle right-click inspect brackets
    const isPlanning = Boolean(plannerOverlay && plannerOverlay.tool !== 'none');
    if (isPlanning && plannerOverlay) {
      this.drawPlannerOverlay(ctx, state, camera, viewW, viewH, plannerOverlay);
    } else if (hoverTarget && state.activeModal === null) {
      this.drawHoverHighlight(ctx, camera, viewW, viewH, hoverTarget);
    }

    // 9. Atmospheric stress / low-HP / blackout / hurt-flash vignette
    const hpRatio = state.player.hp / Math.max(1, state.player.maxHp);
    const hurtFlash = Math.min(1, (state.player.hurtTimer ?? 0) * 3.5);
    if (hpRatio < 0.35 || state.player.stress > 78 || state.shelter.blackout || hurtFlash > 0.02) {
      const grad = ctx.createRadialGradient(
        viewW * 0.5,
        viewH * 0.5,
        viewH * 0.3,
        viewW * 0.5,
        viewH * 0.5,
        viewW * 0.72,
      );
      const isCrit = hpRatio < 0.35 || state.shelter.blackout || hurtFlash > 0.02;
      const alpha = hurtFlash > 0.02 ? 0.22 + hurtFlash * 0.32 : isCrit ? 0.32 : 0.2;
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, isCrit ? `rgba(220, 38, 38, ${alpha.toFixed(2)})` : 'rgba(245, 158, 11, 0.2)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, viewW, viewH);
    }

    // 10. Dynamic Tactical Crosshair, Reload Arc & Hitmarker (rendered topmost over world)
    if (!isPlanning && state.activeModal === null && mouseScreen?.inside) {
      this.drawTacticalCrosshair(ctx, state, mouseScreen.x, mouseScreen.y, hoveringEnemy);
    }

    ctx.textAlign = 'left';
  }

  private drawTacticalCrosshair(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    cx: number,
    cy: number,
    hoveringEnemy: boolean,
  ): void {
    const rec = state.player.recoilTimer ?? 0;
    const stressRatio = Math.max(0, (state.player.stress - 50) / 50);
    const gap = 7 + rec * 52 + stressRatio * 7;
    const tickLen = 7;

    ctx.save();
    const reticleColor = hoveringEnemy ? '#f87171' : '#e0f2fe';
    ctx.lineCap = 'round';

    // Dark backdrop shadow lines for crisp contrast over bright snow/flash or dark rock
    ctx.strokeStyle = 'rgba(7, 11, 18, 0.85)';
    ctx.lineWidth = 3.5;
    this.strokeReticleTicks(ctx, cx, cy, gap, tickLen);

    ctx.strokeStyle = reticleColor;
    ctx.lineWidth = 1.75;
    this.strokeReticleTicks(ctx, cx, cy, gap, tickLen);

    // Center micro-dot
    ctx.fillStyle = hoveringEnemy ? '#ef4444' : '#38bdf8';
    ctx.beginPath();
    ctx.arc(cx, cy, 1.8, 0, Math.PI * 2);
    ctx.fill();

    // Circular amber reload progress ring right around cursor
    if (state.player.reloadTimer > 0) {
      const def = WEAPONS[state.player.weapon];
      const total = def.reloadTime * (state.tech.skills.fast_reload ? 0.65 : 1);
      const prog = Math.max(0, Math.min(1, 1 - state.player.reloadTimer / Math.max(0.1, total)));
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.75)';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 17, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(cx, cy, 17, -Math.PI * 0.5, -Math.PI * 0.5 + prog * Math.PI * 2);
      ctx.stroke();
    }

    // Crisp X Hitmarker on damage / weakpoint / kill
    if (this.hitmarkerTimer > 0) {
      const alpha = Math.min(1, this.hitmarkerTimer / 0.16);
      const inner = 5;
      const outer = this.hitmarkerKill ? 15 : this.hitmarkerCrit ? 13 : 11;
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = this.hitmarkerKill
        ? '#ef4444'
        : this.hitmarkerCrit
          ? '#fde047'
          : '#ffffff';
      ctx.lineWidth = this.hitmarkerKill ? 2.8 : 2.1;
      ctx.beginPath();
      ctx.moveTo(cx - outer, cy - outer);
      ctx.lineTo(cx - inner, cy - inner);
      ctx.moveTo(cx + outer, cy - outer);
      ctx.lineTo(cx + inner, cy - inner);
      ctx.moveTo(cx - outer, cy + outer);
      ctx.lineTo(cx - inner, cy + inner);
      ctx.moveTo(cx + outer, cy + outer);
      ctx.lineTo(cx + inner, cy + inner);
      ctx.stroke();
    }

    ctx.restore();
  }

  private strokeReticleTicks(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    gap: number,
    len: number,
  ): void {
    ctx.beginPath();
    ctx.moveTo(cx, cy - gap - len);
    ctx.lineTo(cx, cy - gap);
    ctx.moveTo(cx, cy + gap);
    ctx.lineTo(cx, cy + gap + len);
    ctx.moveTo(cx - gap - len, cy);
    ctx.lineTo(cx - gap, cy);
    ctx.moveTo(cx + gap, cy);
    ctx.lineTo(cx + gap + len, cy);
    ctx.stroke();
  }

  private drawHoverHighlight(
    ctx: CanvasRenderingContext2D,
    camera: THREE.Camera,
    viewW: number,
    viewH: number,
    hit: WorldHitResult,
  ): void {
    const r = projectWorldBoxToScreen(hit.box, camera, viewW, viewH, 0.1);
    if (!r.visible) return;
    ctx.save();
    // Subtle corner brackets only — never obscure aiming with a glaring solid box
    ctx.fillStyle = 'rgba(56, 189, 248, 0.035)';
    ctx.fillRect(r.left, r.top, r.width, r.height);

    const b = Math.min(11, r.width * 0.22, r.height * 0.22);
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.78)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    // Top-left
    ctx.moveTo(r.left, r.top + b);
    ctx.lineTo(r.left, r.top);
    ctx.lineTo(r.left + b, r.top);
    // Top-right
    ctx.moveTo(r.left + r.width - b, r.top);
    ctx.lineTo(r.left + r.width, r.top);
    ctx.lineTo(r.left + r.width, r.top + b);
    // Bottom-left
    ctx.moveTo(r.left, r.top + r.height - b);
    ctx.lineTo(r.left, r.top + r.height);
    ctx.lineTo(r.left + b, r.top + r.height);
    // Bottom-right
    ctx.moveTo(r.left + r.width - b, r.top + r.height);
    ctx.lineTo(r.left + r.width, r.top + r.height);
    ctx.lineTo(r.left + r.width, r.top + r.height - b);
    ctx.stroke();

    // Compact non-intrusive right-click inspect tag
    const txt = `[右键] ${hit.label}`;
    ctx.font = '600 11px "Segoe UI", "Microsoft YaHei", sans-serif';
    const tw = Math.max(88, txt.length * 9.5 + 16);
    const px = Math.max(10, Math.min(viewW - tw - 10, r.left + r.width * 0.5 - tw * 0.5));
    const py = Math.max(66, r.top - 22);
    ctx.fillStyle = 'rgba(8, 13, 24, 0.84)';
    ctx.fillRect(px, py, tw, 18);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(px, py, tw, 18);
    ctx.fillStyle = '#bae6fd';
    ctx.textAlign = 'center';
    ctx.fillText(txt, px + tw * 0.5, py + 13);
    ctx.restore();
  }

  private drawPlannerOverlay(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    camera: THREE.Camera,
    viewW: number,
    viewH: number,
    planner: PlannerOverlayState,
  ): void {
    const activeCols = getActiveRockCols(state);
    const activeFloors = getActiveUndergroundFloors(state);
    const yMax = WORLD.FLOOR_Y[activeFloors[activeFloors.length - 1]];
    const fullRect = projectWorldBoxToScreen(
      { x: 0, y: 20, w: activeCols * WORLD.ROCK_CELL_W, h: yMax - 20 },
      camera,
      viewW,
      viewH,
      0,
    );
    if (fullRect.visible) {
      ctx.save();
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
      ctx.lineWidth = 1;
      for (let c = 0; c <= activeCols; c++) {
        const pTop = projectWorldToScreen(c * WORLD.ROCK_CELL_W, 20, 0, camera, viewW, viewH);
        const pBot = projectWorldToScreen(c * WORLD.ROCK_CELL_W, yMax, 0, camera, viewW, viewH);
        ctx.beginPath();
        ctx.moveTo(pTop.x, pTop.y);
        ctx.lineTo(pBot.x, pBot.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (planner.dragStart && planner.dragCur) {
      const box = {
        x: Math.min(planner.dragStart.x, planner.dragCur.x),
        y: Math.min(planner.dragStart.y, planner.dragCur.y),
        w: Math.max(10, Math.abs(planner.dragCur.x - planner.dragStart.x)),
        h: Math.max(10, Math.abs(planner.dragCur.y - planner.dragStart.y)),
      };
      const sr = projectWorldBoxToScreen(box, camera, viewW, viewH, 0.1);
      ctx.save();
      ctx.fillStyle =
        planner.tool === 'dig' ? 'rgba(245, 158, 11, 0.22)' : 'rgba(56, 189, 248, 0.22)';
      ctx.fillRect(sr.left, sr.top, sr.width, sr.height);
      ctx.strokeStyle = planner.tool === 'dig' ? '#f59e0b' : '#38bdf8';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(sr.left, sr.top, sr.width, sr.height);
      ctx.restore();
    }
  }
}
