import type { AssetRegistry } from '../assets/manifest';
import { ROOMS, WEAPONS, WORLD, ZOMBIE_TYPES } from '../core/constants';
import type { GameState, RoomSlot, Zombie } from '../core/types';

export class WorldRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private assets: AssetRegistry;
  private zoom: number = WORLD.ZOOM_DEFAULT;
  private targetZoom: number = WORLD.ZOOM_DEFAULT;
  private camX = WORLD.BRAIN_X;
  private camY = -40;
  private outerGateAnim = 1; // 1 = closed, 0 = open
  private isoGateAnim = 0;   // 1 = closed, 0 = open
  private viewW = 1280;
  private viewH = 720;

  constructor(canvas: HTMLCanvasElement, assets: AssetRegistry) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D context unavailable');
    this.ctx = context;
    this.assets = assets;
    this.resize();
  }

  resize(): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.viewW = window.innerWidth || 1280;
    this.viewH = window.innerHeight || 720;
    this.canvas.width = Math.floor(this.viewW * dpr);
    this.canvas.height = Math.floor(this.viewH * dpr);
    this.canvas.style.width = `${this.viewW}px`;
    this.canvas.style.height = `${this.viewH}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  adjustZoom(delta: number): void {
    this.targetZoom = Math.max(
      WORLD.ZOOM_MIN,
      Math.min(WORLD.ZOOM_MAX, this.targetZoom + delta),
    );
  }

  getZoom(): number {
    return this.zoom;
  }

  screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    return {
      x: (sx - this.viewW * 0.5) / this.zoom + this.camX,
      y: (sy - this.viewH * 0.52) / this.zoom + this.camY,
    };
  }

  render(state: GameState, dt: number): void {
    const ctx = this.ctx;
    const smooth = Math.min(1, dt * 8);
    this.zoom += (this.targetZoom - this.zoom) * smooth;

    const overviewBlend = Math.max(0, Math.min(1, (0.85 - this.zoom) / 0.3));
    const goalCamX =
      state.player.x * (1 - overviewBlend) + 320 * overviewBlend;
    const goalCamY =
      (state.player.y - 55) * (1 - overviewBlend) + 95 * overviewBlend;
    this.camX += (goalCamX - this.camX) * Math.min(1, dt * 6.5);
    this.camY += (goalCamY - this.camY) * Math.min(1, dt * 6.5);

    const targetOuter = state.shelter.outerGateOpen || state.shelter.outerGateBreached ? 0 : 1;
    const targetIso = state.shelter.isolationGateOpen ? 0 : 1;
    this.outerGateAnim += (targetOuter - this.outerGateAnim) * Math.min(1, dt * 7);
    this.isoGateAnim += (targetIso - this.isoGateAnim) * Math.min(1, dt * 8);

    // Clear backdrop
    ctx.fillStyle = '#070b12';
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    // World space transform
    ctx.save();
    ctx.translate(this.viewW * 0.5, this.viewH * 0.52);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-this.camX, -this.camY);

    this.drawSkyAndParallax(ctx, state);
    this.drawEarthAndRockStrata(ctx, state);
    this.drawExteriorRuins(ctx, state);
    this.drawShelterFloors(ctx, state);
    this.drawGatesAndShaft(ctx, state);
    this.drawCombatEntities(ctx, state);

    ctx.restore();

    // Screen-space atmospheric stress/blackout overlays
    this.drawScreenOverlays(ctx, state);
  }

  private drawSkyAndParallax(ctx: CanvasRenderingContext2D, state: GameState): void {
    const isWindow = state.phase === 'window';
    const skyGrad = ctx.createLinearGradient(0, -680, 0, 20);
    if (isWindow) {
      skyGrad.addColorStop(0, '#0f172a');
      skyGrad.addColorStop(0.65, '#1e293b');
      skyGrad.addColorStop(1, '#334155');
    } else {
      skyGrad.addColorStop(0, '#05070c');
      skyGrad.addColorStop(0.65, '#111827');
      skyGrad.addColorStop(1, '#1f2430');
    }
    ctx.fillStyle = skyGrad;
    ctx.fillRect(-2900, -700, 4600, 720);

    const bgImg = this.assets.getImage('bg_ruins_parallax');
    if (bgImg) {
      ctx.save();
      ctx.globalAlpha = 0.72;
      const tileW = 1024;
      const tileH = 384;
      const parallaxX = this.camX * 0.22;
      for (let i = -3; i <= 1; i++) {
        const tx = i * tileW + parallaxX;
        ctx.save();
        if (Math.abs(i) % 2 === 1) {
          ctx.translate(tx + tileW, -tileH);
          ctx.scale(-1, 1);
          ctx.drawImage(bgImg, 0, 0, tileW, tileH);
        } else {
          ctx.drawImage(bgImg, tx, -tileH, tileW, tileH);
        }
        ctx.restore();
      }
      ctx.restore();
    } else {
      // Silhouette skyline ruins
      ctx.fillStyle = '#0c1322';
      const towers = [-2350, -2100, -1820, -1550, -1310, -1040, -760, -490, -250];
      towers.forEach((tx, i) => {
        const h = 150 + ((i * 67) % 140);
        const w = 120 + ((i * 29) % 70);
        ctx.fillRect(tx, -h, w, h);
        ctx.fillStyle = '#172033';
        ctx.fillRect(tx + 12, -h + 18, 16, 12);
        ctx.fillRect(tx + w - 34, -h + 42, 16, 12);
        ctx.fillStyle = '#0c1322';
      });
    }

    // Subtle falling ash / mist particles
    ctx.fillStyle = isWindow ? 'rgba(203,213,225,0.16)' : 'rgba(248,113,113,0.12)';
    for (let i = 0; i < 36; i++) {
      const px = -2450 + ((i * 193 + Math.floor(state.elapsedTime * 22)) % 2500);
      const py = -360 + ((i * 89 + Math.floor(state.elapsedTime * 34)) % 360);
      ctx.fillRect(px, py, 2.5, 2.5);
    }
  }

  private drawEarthAndRockStrata(ctx: CanvasRenderingContext2D, state: GameState): void {
    // Ground & deep mountain granite mass
    const earthGrad = ctx.createLinearGradient(0, 0, 0, 520);
    earthGrad.addColorStop(0, '#1e1b18');
    earthGrad.addColorStop(0.35, '#191614');
    earthGrad.addColorStop(1, '#0c0d10');
    ctx.fillStyle = earthGrad;
    ctx.fillRect(-2900, 0, 4600, 620);

    // Asphalt exterior road
    ctx.fillStyle = '#272b33';
    ctx.fillRect(-2600, -4, 2600, 14);
    ctx.fillStyle = '#475569';
    for (let rx = -2380; rx < -40; rx += 90) {
      ctx.fillRect(rx, 1, 38, 3);
    }

    // Mountain hillside behind right side of shelter
    ctx.fillStyle = '#141923';
    ctx.beginPath();
    ctx.moveTo(0, -190);
    ctx.lineTo(1230, -190);
    ctx.lineTo(1480, -420);
    ctx.lineTo(1750, -480);
    ctx.lineTo(1750, 0);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fill();

    // Thick concrete outer shell around shelter
    ctx.fillStyle = '#334155';
    ctx.fillRect(-6, -194, 1226, 14); // 0F roof
    ctx.fillRect(1200, -194, 22, 620); // right wall
    ctx.fillRect(-6, 0, 1226, 20); // 0F/B1 slab
    ctx.fillRect(-6, 200, 1226, 20); // B1/B2 slab
    ctx.fillRect(-6, 400, 1226, 28); // B2 foundation

    if (state.tech.modules.mountain_vein) {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.2)';
      ctx.fillRect(1200, 230, 260, 160);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.strokeRect(1202, 232, 256, 156);
      ctx.fillStyle = '#bae6fd';
      ctx.font = 'bold 14px monospace';
      ctx.fillText('▶ 深山花岗岩脉通道已勘探', 1220, 315);
    }
  }

  private drawExteriorRuins(ctx: CanvasRenderingContext2D, state: GameState): void {
    // Zone signposts
    const zones = [
      { x: -30, text: '◀ 近郊废墟 (-800m)' },
      { x: -820, text: '◀ 废墟街区 (-1600m)' },
      { x: -1620, text: '◀ 高危污染区 (-2400m)' },
    ];
    ctx.font = '12px monospace';
    zones.forEach((z) => {
      ctx.fillStyle = '#94a3b8';
      ctx.fillText(z.text, z.x - 150, -210);
      ctx.strokeStyle = 'rgba(148,163,184,0.22)';
      ctx.beginPath();
      ctx.moveTo(z.x, -220);
      ctx.lineTo(z.x, 0);
      ctx.stroke();
    });

    // Flickering streetlamps
    [-320, -960, -1760].forEach((lx, idx) => {
      ctx.fillStyle = '#475569';
      ctx.fillRect(lx - 3, -155, 6, 155);
      ctx.fillRect(lx - 3, -155, 28, 5);
      const flicker = Math.sin(state.elapsedTime * 7 + idx * 2.1) > -0.65;
      if (flicker) {
        const g = ctx.createRadialGradient(lx + 20, -148, 4, lx + 20, -50, 125);
        g.addColorStop(0, 'rgba(251, 191, 36, 0.28)');
        g.addColorStop(1, 'rgba(251, 191, 36, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(lx + 15, -150);
        ctx.lineTo(lx - 75, 0);
        ctx.lineTo(lx + 115, 0);
        ctx.closePath();
        ctx.fill();
      }
    });

    // Loot nodes (storefronts & supply crates)
    for (const node of state.lootNodes) {
      ctx.fillStyle = node.lootedThisWindow ? '#1e293b' : '#293548';
      ctx.fillRect(node.x - 42, -96, 84, 96);
      ctx.strokeStyle = node.lootedThisWindow ? '#334155' : '#f59e0b';
      ctx.lineWidth = 2;
      ctx.strokeRect(node.x - 42, -96, 84, 96);

      ctx.fillStyle = node.lootedThisWindow ? '#64748b' : '#fef3c7';
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(node.label, node.x, -106);

      if (!node.lootedThisWindow) {
        ctx.fillStyle = '#f59e0b';
        ctx.fillText('[E] 搜刮', node.x, -44);
        if (node.progress > 0) {
          ctx.fillStyle = 'rgba(15,23,42,0.85)';
          ctx.fillRect(node.x - 32, -32, 64, 8);
          ctx.fillStyle = '#34d399';
          ctx.fillRect(node.x - 31, -31, 62 * node.progress, 6);
        }
      } else {
        ctx.fillStyle = '#64748b';
        ctx.fillText('本轮已搜空', node.x, -44);
      }
      ctx.textAlign = 'left';
    }

    // Exterior traps at -120, -60
    for (const trap of state.shelter.traps) {
      if (!trap.kind || trap.hp <= 0) {
        ctx.strokeStyle = 'rgba(148,163,184,0.28)';
        ctx.setLineDash([4, 4]);
        ctx.strokeRect(trap.x - 20, -34, 40, 34);
        ctx.setLineDash([]);
        continue;
      }
      if (trap.kind === 'barricade') {
        ctx.strokeStyle = '#d97706';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(trap.x - 16, 0);
        ctx.lineTo(trap.x + 14, -44);
        ctx.moveTo(trap.x + 16, 0);
        ctx.lineTo(trap.x - 14, -44);
        ctx.stroke();
      } else {
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 2;
        for (let r = 0; r < 3; r++) {
          ctx.beginPath();
          ctx.arc(trap.x - 10 + r * 10, -14, 12, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      // Trap HP bar
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(trap.x - 18, -54, 36, 5);
      ctx.fillStyle = '#22c55e';
      ctx.fillRect(trap.x - 18, -54, 36 * (trap.hp / trap.maxHp), 5);
    }
  }

  private drawShelterFloors(ctx: CanvasRenderingContext2D, state: GameState): void {
    const blackout = state.shelter.blackout;
    const emergencyFlicker = blackout && Math.sin(state.elapsedTime * 8) > 0;

    // 0F interior wall
    ctx.fillStyle = blackout ? '#1b0d12' : '#131d29';
    ctx.fillRect(0, -180, 1200, 180);

    // Subtle interior light pools
    if (!blackout) {
      const zeroGlow = ctx.createRadialGradient(780, -110, 20, 780, -80, 420);
      zeroGlow.addColorStop(0, 'rgba(56, 189, 248, 0.14)');
      zeroGlow.addColorStop(1, 'rgba(19, 29, 41, 0)');
      ctx.fillStyle = zeroGlow;
      ctx.fillRect(0, -180, 1200, 180);
    } else if (emergencyFlicker) {
      ctx.fillStyle = 'rgba(220, 38, 38, 0.14)';
      ctx.fillRect(0, -180, 1200, 180);
    }

    // 0F Stations
    // Turret at x = 90
    if (state.shelter.turretBuilt) {
      ctx.fillStyle = '#475569';
      ctx.fillRect(WORLD.TURRET_X - 18, -114, 36, 16);
      ctx.fillStyle = blackout ? '#64748b' : '#f97316';
      ctx.fillRect(WORLD.TURRET_X - 38, -106, 26, 6);
    } else {
      ctx.strokeStyle = 'rgba(148,163,184,0.25)';
      ctx.strokeRect(WORLD.TURRET_X - 16, -114, 32, 16);
    }

    // Disinfection Airlock at x = 180
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(WORLD.AIRLOCK_X - 36, -148, 72, 148);
    ctx.strokeStyle = state.player.airlockTimer > 0 ? '#34d399' : '#334155';
    ctx.lineWidth = 2;
    ctx.strokeRect(WORLD.AIRLOCK_X - 36, -148, 72, 148);
    if (state.player.airlockTimer > 0) {
      ctx.fillStyle = 'rgba(52, 211, 153, 0.25)';
      ctx.fillRect(WORLD.AIRLOCK_X - 32, -142, 64, 142);
    }
    ctx.fillStyle = '#94a3b8';
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('消毒缓冲舱', WORLD.AIRLOCK_X, -154);

    // Monitor wall at x = 620
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(WORLD.MONITOR_X - 50, -134, 100, 74);
    ctx.strokeStyle = blackout ? '#ef4444' : '#38bdf8';
    ctx.strokeRect(WORLD.MONITOR_X - 50, -134, 100, 74);
    ctx.fillStyle = blackout ? '#ef4444' : '#38bdf8';
    for (let i = 0; i < 4; i++) {
      const bar = 12 + ((i * 17 + Math.floor(state.elapsedTime * 6)) % 28);
      ctx.fillRect(WORLD.MONITOR_X - 38 + i * 22, -74 - bar, 12, bar);
    }
    ctx.fillStyle = '#bae6fd';
    ctx.fillText('战术监控墙', WORLD.MONITOR_X, -142);

    // Brain Console at x = 800
    const brainImg = this.assets.getImage('sprite_brain_console');
    if (brainImg) {
      ctx.drawImage(brainImg, WORLD.BRAIN_X - 56, -108, 112, 112);
    } else {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(WORLD.BRAIN_X - 42, -92, 84, 92);
      ctx.fillStyle = blackout ? '#7f1d1d' : '#0ea5e9';
      ctx.beginPath();
      ctx.arc(WORLD.BRAIN_X, -108, 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#7dd3fc';
      ctx.beginPath();
      ctx.arc(WORLD.BRAIN_X, -108, 22 + Math.sin(state.elapsedTime * 3) * 3, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText('[E] 废料解析智脑', WORLD.BRAIN_X, -124);

    // Cot at x = 980
    ctx.fillStyle = '#475569';
    ctx.fillRect(WORLD.COT_X - 44, -26, 88, 12);
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(WORLD.COT_X - 40, -34, 24, 10);
    ctx.fillStyle = '#fed7aa';
    ctx.fillText('[E] 休息 / 推演快进', WORLD.COT_X, -52);

    // B1 and B2 floors
    (['B1', 'B2'] as const).forEach((floor) => {
      const yBottom = WORLD.FLOOR_Y[floor];
      const yTop = yBottom - WORLD.FLOOR_HEIGHT;
      const unlocked = state.shelter.unlockedFloors[floor];

      if (!unlocked) {
        ctx.fillStyle = '#111318';
        ctx.fillRect(0, yTop, 1200, WORLD.FLOOR_HEIGHT);
        ctx.strokeStyle = 'rgba(148,163,184,0.2)';
        ctx.strokeRect(12, yTop + 10, 1176, WORLD.FLOOR_HEIGHT - 20);
        ctx.fillStyle = '#64748b';
        ctx.font = 'bold 15px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(
          `${floor} 未掘进岩层（智脑解锁后于智脑台掘进）`,
          850,
          yTop + 95,
        );
        return;
      }

      // Cozy warm underground interior
      ctx.fillStyle = blackout ? '#180c10' : floor === 'B2' ? '#1c1814' : '#161b24';
      ctx.fillRect(0, yTop, 1200, WORLD.FLOOR_HEIGHT);

      if (!blackout) {
        const warmGlow = ctx.createLinearGradient(0, yTop, 0, yBottom);
        warmGlow.addColorStop(0, floor === 'B2' ? 'rgba(251,191,36,0.12)' : 'rgba(56,189,248,0.08)');
        warmGlow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = warmGlow;
        ctx.fillRect(0, yTop, 1200, WORLD.FLOOR_HEIGHT);
      }

      state.shelter.slots
        .filter((s) => s.floor === floor)
        .forEach((slot) => this.drawRoomSlot(ctx, slot, yBottom, blackout));
    });
    ctx.textAlign = 'left';
  }

  private drawRoomSlot(
    ctx: CanvasRenderingContext2D,
    slot: RoomSlot,
    yBottom: number,
    blackout: boolean,
  ): void {
    const x = slot.x;
    const yTop = yBottom - 150;
    ctx.strokeStyle = slot.room
      ? slot.enabled && !blackout
        ? '#475569'
        : '#7f1d1d'
      : 'rgba(148,163,184,0.3)';
    ctx.lineWidth = 2;
    ctx.strokeRect(x - 68, yTop, 136, 150);

    if (!slot.room) {
      ctx.fillStyle = '#94a3b8';
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${slot.id} 空槽位 [E建造]`, x, yBottom - 70);
      return;
    }

    const def = ROOMS[slot.room];
    const active = slot.enabled && !blackout;
    ctx.fillStyle = active ? 'rgba(30, 41, 59, 0.85)' : 'rgba(15, 23, 42, 0.9)';
    ctx.fillRect(x - 66, yTop + 2, 132, 146);

    // Distinct room visual motif
    if (slot.room === 'hydroponics') {
      ctx.fillStyle = active ? 'rgba(74, 222, 128, 0.22)' : 'rgba(74, 222, 128, 0.05)';
      ctx.fillRect(x - 56, yBottom - 115, 112, 95);
      ctx.fillStyle = active ? '#4ade80' : '#334155';
      for (let i = -1; i <= 1; i++) {
        ctx.fillRect(x + i * 32 - 8, yBottom - 56, 16, 36);
      }
    } else if (slot.room === 'water_purifier') {
      ctx.fillStyle = active ? '#0ea5e9' : '#334155';
      ctx.fillRect(x - 36, yBottom - 110, 32, 90);
      ctx.fillRect(x + 8, yBottom - 85, 30, 65);
    } else if (slot.room === 'generator') {
      ctx.fillStyle = active ? '#f59e0b' : '#475569';
      ctx.fillRect(x - 42, yBottom - 92, 84, 72);
      if (active) {
        ctx.fillStyle = '#fef08a';
        ctx.fillRect(x - 12, yBottom - 74, 24, 18);
      }
    } else if (slot.room === 'workshop') {
      ctx.fillStyle = '#64748b';
      ctx.fillRect(x - 48, yBottom - 44, 96, 24);
      ctx.fillStyle = active ? '#fb923c' : '#475569';
      ctx.fillRect(x - 30, yBottom - 96, 60, 26);
    } else {
      ctx.fillStyle = active ? '#38bdf8' : '#334155';
      ctx.fillRect(x - 38, yBottom - 80, 76, 60);
    }

    ctx.fillStyle = active ? '#f8fafc' : '#fca5a5';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(def.name, x, yTop + 20);
    ctx.font = '11px monospace';
    ctx.fillStyle = active ? '#86efac' : '#f87171';
    ctx.fillText(active ? '[运行中 · E管理]' : '[停机/断电]', x, yBottom - 8);
  }

  private drawGatesAndShaft(ctx: CanvasRenderingContext2D, state: GameState): void {
    // Elevator Shaft x in [420, 500] drawn to lowest unlocked floor
    const maxShaftBottom = state.shelter.unlockedFloors.B2
      ? 400
      : state.shelter.unlockedFloors.B1
        ? 200
        : 0;
    const shaftHeight = maxShaftBottom + 180;
    ctx.fillStyle = '#090d14';
    ctx.fillRect(WORLD.ELEVATOR_MIN_X, -180, 80, shaftHeight);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.strokeRect(WORLD.ELEVATOR_MIN_X, -180, 80, shaftHeight);

    // Cable & Cab
    ctx.strokeStyle = '#64748b';
    ctx.beginPath();
    ctx.moveTo(WORLD.ELEVATOR_CENTER_X, -180);
    ctx.lineTo(WORLD.ELEVATOR_CENTER_X, state.player.y - 84);
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.fillRect(WORLD.ELEVATOR_MIN_X + 6, state.player.y - 90, 68, 90);
    ctx.strokeStyle = '#38bdf8';
    ctx.strokeRect(WORLD.ELEVATOR_MIN_X + 6, state.player.y - 90, 68, 90);

    // Outer Blast Gate at x = 0
    const gateClosedPx = 152 * this.outerGateAnim;
    ctx.fillStyle = state.shelter.outerGateBreached ? '#7f1d1d' : '#475569';
    ctx.fillRect(-10, -180, 20, gateClosedPx);
    if (gateClosedPx > 20) {
      ctx.fillStyle = '#f59e0b';
      for (let sy = -170; sy < -180 + gateClosedPx - 12; sy += 24) {
        ctx.fillRect(-8, sy, 16, 6);
      }
    }
    // Outer Gate Status Light
    ctx.fillStyle = state.shelter.outerGateBreached
      ? '#ef4444'
      : state.shelter.outerGateOpen
        ? '#f59e0b'
        : '#22c55e';
    ctx.beginPath();
    ctx.arc(0, -190, 7, 0, Math.PI * 2);
    ctx.fill();

    // Isolation Gate at x = 360
    if (state.tech.modules.turret_isolation) {
      const isoPx = 160 * this.isoGateAnim;
      ctx.fillStyle = '#334155';
      ctx.fillRect(WORLD.ISOLATION_GATE_X - 8, -180, 16, isoPx);
      if (isoPx > 60) {
        // Armor-piercing viewport slit
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(WORLD.ISOLATION_GATE_X - 8, -54, 16, 10);
      }
    }
  }

  private drawCombatEntities(ctx: CanvasRenderingContext2D, state: GameState): void {
    // Smoke clouds
    for (const c of state.smokeClouds) {
      const grad = ctx.createRadialGradient(c.x, -45, 10, c.x, -45, c.radius);
      grad.addColorStop(0, 'rgba(203, 213, 225, 0.55)');
      grad.addColorStop(1, 'rgba(148, 163, 184, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(c.x, -45, c.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Zombies
    for (const z of state.zombies) {
      this.drawZombie(ctx, state, z);
    }

    // Player
    this.drawPlayer(ctx, state);

    // Projectiles & Tracers
    for (const p of state.projectiles) {
      ctx.fillStyle = WEAPONS[p.weapon].color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.weapon === 'pulse' ? 4 : 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const t of state.tracers) {
      ctx.strokeStyle = t.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(t.x1, t.y1);
      ctx.lineTo(t.x2, t.y2);
      ctx.stroke();
    }

    // Floating combat/loot text
    ctx.font = 'bold 13px monospace';
    ctx.textAlign = 'center';
    for (const ft of state.floatingTexts) {
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
    }
    ctx.textAlign = 'left';
  }

  private drawPlayer(ctx: CanvasRenderingContext2D, state: GameState): void {
    const p = state.player;
    // Flashlight beam when outside or blackout
    if (p.x < 0 || state.shelter.blackout) {
      const cone = ctx.createRadialGradient(p.x, p.y - 44, 8, p.x + Math.cos(p.aimAngle) * 190, p.y - 44 + Math.sin(p.aimAngle) * 190, 240);
      cone.addColorStop(0, 'rgba(254, 249, 195, 0.30)');
      cone.addColorStop(1, 'rgba(254, 249, 195, 0)');
      ctx.fillStyle = cone;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - 44);
      ctx.arc(p.x, p.y - 44, 280, p.aimAngle - 0.32, p.aimAngle + 0.32);
      ctx.closePath();
      ctx.fill();
    }

    const img = this.assets.getImage('sprite_player');
    if (img) {
      const size = 90;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.scale(p.facing, 1);
      ctx.drawImage(img, -size * 0.5, -size + 4, size, size);
      ctx.restore();
    } else {
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(p.x - 12, p.y - 58, 24, 38);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(p.x - 10, p.y - 22, 9, 22);
      ctx.fillRect(p.x + 1, p.y - 22, 9, 22);
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.arc(p.x, p.y - 68, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(p.x - 11, p.y - 78, 22, 7);
    }

    // Gun barrel + subtle tactical aim guide along aimAngle
    ctx.strokeStyle = WEAPONS[p.weapon].color;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(p.x + p.facing * 4, p.y - 44);
    ctx.lineTo(
      p.x + Math.cos(p.aimAngle) * 26,
      p.y - 44 + Math.sin(p.aimAngle) * 26,
    );
    ctx.stroke();

    if (p.x < 0 || state.shelter.outerGateBreached) {
      ctx.save();
      ctx.strokeStyle = 'rgba(248, 113, 113, 0.22)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(p.x + Math.cos(p.aimAngle) * 26, p.y - 44 + Math.sin(p.aimAngle) * 26);
      ctx.lineTo(p.x + Math.cos(p.aimAngle) * 180, p.y - 44 + Math.sin(p.aimAngle) * 180);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawZombie(ctx: CanvasRenderingContext2D, state: GameState, z: Zombie): void {
    const def = ZOMBIE_TYPES[z.tier];
    const spriteId =
      z.tier === 'white'
        ? 'sprite_zombie_white'
        : z.tier === 'green'
          ? 'sprite_zombie_green'
          : z.tier === 'runner'
            ? 'sprite_zombie_runner'
            : 'sprite_zombie_heavy';
    const img = this.assets.getImage(spriteId);
    const scale = z.tier === 'armored' ? 1.2 : z.tier === 'runner' ? 0.94 : 1.0;

    if (img) {
      const size = 90 * scale;
      const face = z.vx !== 0 ? (z.vx >= 0 ? 1 : -1) : (z.x <= 0 ? 1 : -1);
      ctx.save();
      ctx.translate(z.x, z.y);
      ctx.scale(face, 1);
      ctx.drawImage(img, -size * 0.5, -size + 4, size, size);
      ctx.restore();
    } else {
      ctx.fillStyle = def.color;
      ctx.fillRect(z.x - 13 * scale, z.y - 56 * scale, 26 * scale, 56 * scale);
      ctx.beginPath();
      ctx.arc(z.x, z.y - 66 * scale, 10 * scale, 0, Math.PI * 2);
      ctx.fill();
      if (z.tier === 'armored') {
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 3;
        ctx.strokeRect(z.x - 15 * scale, z.y - 58 * scale, 30 * scale, 36 * scale);
      }
      if (z.tier === 'acid') {
        ctx.fillStyle = '#bef264';
        ctx.beginPath();
        ctx.arc(z.x + 4, z.y - 42, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (state.tech.skills.weak_point && z.tier !== 'white') {
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(z.x, z.y - 64 * scale, 12, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (z.hp < z.maxHp) {
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(z.x - 18, z.y - 90 * scale, 36, 5);
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(z.x - 18, z.y - 90 * scale, 36 * Math.max(0, z.hp / z.maxHp), 5);
    }
  }

  private drawScreenOverlays(ctx: CanvasRenderingContext2D, state: GameState): void {
    if (state.player.stress > 60) {
      const intensity = ((state.player.stress - 60) / 40) * (0.28 + Math.sin(state.elapsedTime * 6) * 0.08);
      const vig = ctx.createRadialGradient(
        this.viewW * 0.5,
        this.viewH * 0.5,
        this.viewW * 0.25,
        this.viewW * 0.5,
        this.viewH * 0.5,
        this.viewW * 0.65,
      );
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, `rgba(185, 28, 28, ${Math.max(0, intensity).toFixed(3)})`);
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, this.viewW, this.viewH);
    }
  }
}
