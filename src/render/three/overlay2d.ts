import type * as THREE from 'three';
import { MOUNTAIN_RANGES, ROOMS, WORLD, ZOMBIE_TYPES } from '../../core/constants';
import { getActiveRockCols, getActiveUndergroundFloors, getSlotColRange } from '../../core/simulation';
import type { GameState, MountainId } from '../../core/types';
import type { WorldHitResult } from '../../systems/worldInteract';
import type { PlannerOverlayState } from '../worldRenderer';
import { projectWorldBoxToScreen, projectWorldToScreen } from './coords';

/**
 * Renders crisp Chinese UI annotations, projected hover highlights, planner grids,
 * enemy HP bars, floating combat text, and reload indicator onto `#overlay-canvas`
 * above WebGL so text is never blurred by HDR Bloom.
 */
export class Overlay2D {
  private canvas: HTMLCanvasElement | null;
  private ctx: CanvasRenderingContext2D | null;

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

  render(
    state: GameState,
    camera: THREE.Camera,
    viewW: number,
    viewH: number,
    zoom: number,
    plannerOverlay?: PlannerOverlayState,
    hoverTarget?: WorldHitResult | null,
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.clearRect(0, 0, viewW, viewH);

    // 1. Subtle 0F key station tags (clean pill labels positioned cleanly above devices)
    if (zoom >= 0.56) {
      const tags: { wx: number; wy: number; text: string; color: string }[] = [
        { wx: WORLD.AIRLOCK_X, wy: -158, text: '消毒舱', color: '#94a3b8' },
        { wx: WORLD.MONITOR_X, wy: -146, text: '战术监控墙', color: '#bae6fd' },
        { wx: WORLD.BRAIN_X, wy: -132, text: '[E] 废料解析智脑', color: '#7dd3fc' },
        { wx: WORLD.COT_X, wy: -72, text: '[E] 休息床', color: '#fed7aa' },
      ];
      ctx.font = '11px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      for (const t of tags) {
        const pt = projectWorldToScreen(t.wx, t.wy, -0.35, camera, viewW, viewH);
        if (!pt.visible) continue;
        ctx.fillStyle = 'rgba(7, 11, 18, 0.72)';
        const w = Math.max(54, t.text.length * 10 + 12);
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
        ctx.fillStyle = 'rgba(15, 23, 42, 0.75)';
        ctx.fillRect(pt.x - 44, pt.y - 11, 88, 16);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
        ctx.lineWidth = 1;
        ctx.strokeRect(pt.x - 44, pt.y - 11, 88, 16);
        ctx.fillStyle = '#cbd5e1';
        ctx.fillText(`${slot.id} [E建造]`, pt.x, pt.y + 1);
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

    // 4. Exterior loot labels & interact prompt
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

    // 5. Zombie / Raider overhead HP bars
    for (const z of state.zombies) {
      if (z.hp <= 0) continue;
      if (z.hp >= z.maxHp && z.tier !== 'boss') continue;
      const hOff = z.tier === 'boss' ? -145 : -98;
      const pt = projectWorldToScreen(z.x, z.y + hOff, 0.12, camera, viewW, viewH);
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
      ctx.fillStyle = 'rgba(0, 0, 0, 0.75)';
      ctx.fillText(ft.text, pt.x + 1, pt.y + 1);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, pt.x, pt.y);
      ctx.globalAlpha = 1;
    }

    // 7. Player reload arc / bar above head when reloading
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

    // 8. Planner grid overlay & marquee drag box
    if (plannerOverlay && plannerOverlay.tool !== 'none') {
      this.drawPlannerOverlay(ctx, state, camera, viewW, viewH, plannerOverlay);
    } else if (hoverTarget && state.activeModal === null) {
      this.drawHoverHighlight(ctx, camera, viewW, viewH, hoverTarget);
    }

    // 9. Atmospheric stress / low-HP / blackout perimeter vignette
    const hpRatio = state.player.hp / Math.max(1, state.player.maxHp);
    if (hpRatio < 0.35 || state.player.stress > 78 || state.shelter.blackout) {
      const grad = ctx.createRadialGradient(
        viewW * 0.5,
        viewH * 0.5,
        viewH * 0.32,
        viewW * 0.5,
        viewH * 0.5,
        viewW * 0.72,
      );
      const isCrit = hpRatio < 0.35 || state.shelter.blackout;
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, isCrit ? 'rgba(185, 28, 28, 0.32)' : 'rgba(245, 158, 11, 0.2)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, viewW, viewH);
    }
    ctx.textAlign = 'left';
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
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.fillRect(r.left, r.top, r.width, r.height);
    ctx.strokeRect(r.left, r.top, r.width, r.height);

    // Corner L-brackets
    const b = Math.min(12, r.width * 0.25, r.height * 0.25);
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(r.left, r.top + b);
    ctx.lineTo(r.left, r.top);
    ctx.lineTo(r.left + b, r.top);
    ctx.moveTo(r.left + r.width - b, r.top);
    ctx.lineTo(r.left + r.width, r.top);
    ctx.lineTo(r.left + r.width, r.top + b);
    ctx.stroke();

    // Label pill above box
    const txt = hit.label;
    ctx.font = 'bold 12px "Segoe UI", "Microsoft YaHei", sans-serif';
    const tw = Math.max(84, txt.length * 11 + 18);
    const px = Math.max(10, Math.min(viewW - tw - 10, r.left + r.width * 0.5 - tw * 0.5));
    const py = Math.max(60, r.top - 24);
    ctx.fillStyle = 'rgba(8, 13, 24, 0.9)';
    ctx.fillRect(px, py, tw, 20);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.2;
    ctx.strokeRect(px, py, tw, 20);
    ctx.fillStyle = '#e0f2fe';
    ctx.textAlign = 'center';
    ctx.fillText(txt, px + tw * 0.5, py + 14);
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
