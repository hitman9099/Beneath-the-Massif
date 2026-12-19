import type { AssetRegistry } from '../assets/manifest';
import { ROOMS, WEAPONS, WORLD, ZOMBIE_TYPES } from '../core/constants';
import type { GameState, RoomSlot, Zombie } from '../core/types';

interface VisualParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  gravity: number;
}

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
  private particles: VisualParticle[] = [];
  private prevRecoilTimer = 0;
  private prevShoveTimer = 0;
  private prevGateImpactTimer = 0;
  private prevZombieHurt = new Map<number, number>();
  private stepDustAccum = 0;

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
    this.updateParticles(state, dt);

    // Clear backdrop
    ctx.fillStyle = '#070b12';
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    // Subtle combat/impact camera shake
    const shakeMag = Math.min(8, (state.cameraShake ?? 0) * 14);
    const shakeX = shakeMag > 0.08 ? Math.sin(state.elapsedTime * 71) * shakeMag : 0;
    const shakeY = shakeMag > 0.08 ? Math.cos(state.elapsedTime * 59) * shakeMag * 0.7 : 0;

    // World space transform
    ctx.save();
    ctx.translate(this.viewW * 0.5, this.viewH * 0.52);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-this.camX + shakeX, -this.camY + shakeY);

    this.drawSkyAndParallax(ctx, state);
    this.drawEarthAndRockStrata(ctx, state);
    this.drawExteriorRuins(ctx, state);
    this.drawShelterFloors(ctx, state);
    this.drawSafeHouseAtmosphere(ctx, state);
    this.drawGatesAndShaft(ctx, state);
    this.drawCombatEntities(ctx, state);
    this.drawParticles(ctx);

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

    // Thick concrete outer shell around shelter with steel armor ribs
    ctx.fillStyle = '#334155';
    ctx.fillRect(-10, -196, 1232, 16); // 0F roof
    ctx.fillRect(1200, -196, 26, 624); // right wall
    ctx.fillRect(-10, 0, 1232, 20); // 0F/B1 slab
    ctx.fillRect(-10, 200, 1232, 20); // B1/B2 slab
    ctx.fillRect(-10, 400, 1232, 28); // B2 foundation

    // Structural reinforcement plates & steel studs along bunker shell
    ctx.fillStyle = '#475569';
    for (let sx = 12; sx < 1200; sx += 72) {
      ctx.fillRect(sx, -192, 10, 8);
      ctx.fillRect(sx, 4, 10, 8);
      if (state.shelter.unlockedFloors.B1) ctx.fillRect(sx, 204, 10, 8);
    }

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

  private drawSafeHouseAtmosphere(ctx: CanvasRenderingContext2D, state: GameState): void {
    const blackout = state.shelter.blackout;
    const sealedPowered =
      !state.shelter.outerGateOpen && !state.shelter.outerGateBreached && !blackout;
    const breach = state.shelter.outerGateBreached;

    // 1. Armored airlock collar & heavy structural I-beam ribs
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, -180, 18, 180);
    ctx.fillStyle = '#334155';
    for (let by = -168; by < -12; by += 36) {
      ctx.fillRect(2, by, 14, 8);
    }

    // Conduit & coolant pipes running smoothly across 0F ceiling
    ctx.fillStyle = blackout ? '#334155' : '#0ea5e9';
    ctx.fillRect(20, -172, 1170, 3);
    ctx.fillStyle = blackout ? '#475569' : '#f59e0b';
    ctx.fillRect(20, -166, 1170, 3);

    // 2. Ceiling security status LED strip & sealed reassurance readout
    const stripColor = breach || blackout
      ? (Math.sin(state.elapsedTime * 10) > 0 ? '#ef4444' : '#7f1d1d')
      : sealedPowered
        ? '#22c55e'
        : '#f59e0b';
    ctx.fillStyle = stripColor;
    for (let lx = 48; lx < 1160; lx += 96) {
      ctx.fillRect(lx, -179, 26, 3);
    }

    // 3. Warm overhead shelter pendant light cones (cozy oasis vs cold apocalypse)
    if (!blackout) {
      const lampXs = [190, 460, 720, WORLD.COT_X];
      for (const lx of lampXs) {
        const isCot = lx === WORLD.COT_X;
        const radius = isCot ? 210 : 175;
        const glow = ctx.createRadialGradient(lx, -165, 6, lx, -75, radius);
        if (sealedPowered) {
          glow.addColorStop(0, isCot ? 'rgba(253, 186, 116, 0.24)' : 'rgba(251, 191, 36, 0.16)');
          glow.addColorStop(0.55, isCot ? 'rgba(245, 158, 11, 0.08)' : 'rgba(245, 158, 11, 0.04)');
          glow.addColorStop(1, 'rgba(245, 158, 11, 0)');
        } else {
          glow.addColorStop(0, 'rgba(248, 113, 113, 0.11)');
          glow.addColorStop(1, 'rgba(248, 113, 113, 0)');
        }
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.moveTo(lx - 14, -176);
        ctx.lineTo(lx - 120, 0);
        ctx.lineTo(lx + 120, 0);
        ctx.lineTo(lx + 14, -176);
        ctx.closePath();
        ctx.fill();

        // Fixture housing & warm bulb
        ctx.fillStyle = '#475569';
        ctx.fillRect(lx - 14, -179, 28, 7);
        ctx.fillStyle = sealedPowered ? '#fde68a' : '#fca5a5';
        ctx.fillRect(lx - 8, -172, 16, 4);
      }

      // 4. Cozy rest-corner details around the cot (warm hearth glow, shelf, radiator)
      const cotX = WORLD.COT_X;
      ctx.fillStyle = '#78350f';
      ctx.fillRect(cotX - 38, -108, 76, 6); // Wall shelf
      ctx.fillStyle = '#e2e8f0';
      ctx.fillRect(cotX - 24, -120, 12, 12); // Medkit box
      ctx.fillStyle = '#fb923c';
      ctx.fillRect(cotX + 12, -122, 10, 14); // Warm thermos mug

      // Beside bedside table + warm lamp
      ctx.fillStyle = '#475569';
      ctx.fillRect(cotX + 54, -28, 22, 28);
      ctx.fillStyle = sealedPowered ? '#fbbf24' : '#64748b';
      ctx.fillRect(cotX + 59, -40, 12, 10);
      if (sealedPowered) {
        const lampGlow = ctx.createRadialGradient(cotX + 65, -36, 3, cotX + 65, -36, 75);
        lampGlow.addColorStop(0, 'rgba(251, 146, 60, 0.28)');
        lampGlow.addColorStop(1, 'rgba(251, 146, 60, 0)');
        ctx.fillStyle = lampGlow;
        ctx.beginPath();
        ctx.arc(cotX + 65, -36, 75, 0, Math.PI * 2);
        ctx.fill();
      }

      // Warm wall radiator below shelf
      ctx.fillStyle = '#334155';
      ctx.fillRect(cotX - 30, -14, 60, 10);
      if (sealedPowered) {
        ctx.fillStyle = 'rgba(251, 146, 60, 0.55)';
        for (let rx = cotX - 24; rx < cotX + 26; rx += 10) {
          ctx.fillRect(rx, -12, 5, 6);
        }
      }
    }

    // 5. Calm airlock safety label when sealed
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'left';
    if (sealedPowered) {
      ctx.fillStyle = 'rgba(134, 239, 172, 0.85)';
      ctx.fillText('🛡 安全域已锁闭 · 正压过滤运行中', 28, -148);
    } else if (state.shelter.outerGateOpen && !breach) {
      ctx.fillStyle = 'rgba(253, 224, 71, 0.9)';
      ctx.fillText('⚠ 气闸敞开 · 请在倒计时结束前闭门', 28, -148);
    }

    // 6. Floating cozy dust motes in sealed sanctuary air
    if (sealedPowered) {
      ctx.fillStyle = 'rgba(254, 240, 138, 0.32)';
      for (let i = 0; i < 16; i++) {
        const mx = 120 + ((i * 173) % 1020) + Math.sin(state.elapsedTime * 0.7 + i) * 14;
        const my = -155 + ((i * 67 + Math.floor(state.elapsedTime * 6)) % 145);
        ctx.fillRect(mx, my, 2, 2);
      }
    }
  }

  private updateParticles(state: GameState, dt: number): void {
    const p = state.player;
    const recoilNow = p.recoilTimer ?? 0;
    if (recoilNow > this.prevRecoilTimer + 0.03) {
      const muzzleX = p.x + Math.cos(p.aimAngle) * 28;
      const muzzleY = p.y - 44 + Math.sin(p.aimAngle) * 28;
      for (let i = 0; i < 6; i++) {
        const spread = (Math.random() - 0.5) * 0.55;
        const spd = 90 + Math.random() * 140;
        this.spawnParticle({
          x: muzzleX,
          y: muzzleY,
          vx: Math.cos(p.aimAngle + spread) * spd,
          vy: Math.sin(p.aimAngle + spread) * spd,
          life: 0.16 + Math.random() * 0.12,
          maxLife: 0.28,
          size: 2.5,
          color: i % 2 === 0 ? '#fde047' : '#fb923c',
          gravity: 120,
        });
      }
      // Brass shell casing arcing down
      this.spawnParticle({
        x: p.x + p.facing * 8,
        y: p.y - 46,
        vx: -p.facing * (35 + Math.random() * 30),
        vy: -70 - Math.random() * 30,
        life: 0.45,
        maxLife: 0.45,
        size: 2.2,
        color: '#facc15',
        gravity: 340,
      });
    }
    this.prevRecoilTimer = recoilNow;

    const shoveNow = p.shoveAnimTimer ?? 0;
    if (shoveNow > this.prevShoveTimer + 0.05) {
      for (let i = 0; i < 7; i++) {
        this.spawnParticle({
          x: p.x + p.facing * 24,
          y: p.y - 38 + (Math.random() - 0.5) * 24,
          vx: p.facing * (120 + Math.random() * 80),
          vy: (Math.random() - 0.5) * 60,
          life: 0.22,
          maxLife: 0.22,
          size: 3,
          color: '#e0f2fe',
          gravity: 40,
        });
      }
    }
    this.prevShoveTimer = shoveNow;

    const impactNow = state.gateImpactTimer ?? 0;
    if (impactNow > this.prevGateImpactTimer + 0.03) {
      for (let i = 0; i < 8; i++) {
        this.spawnParticle({
          x: -10,
          y: -14 - Math.random() * 44,
          vx: -40 - Math.random() * 90,
          vy: -60 - Math.random() * 70,
          life: 0.3 + Math.random() * 0.15,
          maxLife: 0.45,
          size: 2.5,
          color: i % 2 === 0 ? '#fbbf24' : '#f87171',
          gravity: 280,
        });
      }
    }
    this.prevGateImpactTimer = impactNow;

    // Exterior sprint dust
    if (Math.abs(p.vx) > 70 && p.x < 20) {
      this.stepDustAccum += dt;
      if (this.stepDustAccum > 0.14) {
        this.stepDustAccum = 0;
        this.spawnParticle({
          x: p.x - p.facing * 8,
          y: p.y - 2,
          vx: -p.facing * (18 + Math.random() * 20),
          vy: -14 - Math.random() * 14,
          life: 0.32,
          maxLife: 0.32,
          size: 3.5,
          color: 'rgba(148, 163, 184, 0.45)',
          gravity: 25,
        });
      }
    }

    // Zombie hit splat particles on hurt edge
    const activeIds = new Set<number>();
    for (const z of state.zombies) {
      activeIds.add(z.id);
      const h = z.hurtTimer ?? 0;
      const prevH = this.prevZombieHurt.get(z.id) ?? 0;
      if (h > prevH + 0.03) {
        const hitColor = z.tier === 'acid' || z.tier === 'green' ? '#84cc16' : '#ef4444';
        for (let i = 0; i < 6; i++) {
          this.spawnParticle({
            x: z.x,
            y: z.y - 44,
            vx: (Math.random() - 0.5) * 140,
            vy: -40 - Math.random() * 80,
            life: 0.28 + Math.random() * 0.14,
            maxLife: 0.42,
            size: 2.8,
            color: hitColor,
            gravity: 260,
          });
        }
      }
      this.prevZombieHurt.set(z.id, h);
    }
    for (const id of this.prevZombieHurt.keys()) {
      if (!activeIds.has(id)) this.prevZombieHurt.delete(id);
    }

    // Step active particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      pt.vy += pt.gravity * dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
    }
  }

  private spawnParticle(p: VisualParticle): void {
    if (this.particles.length >= 120) this.particles.shift();
    this.particles.push(p);
  }

  private drawParticles(ctx: CanvasRenderingContext2D): void {
    for (const pt of this.particles) {
      const alpha = Math.max(0, Math.min(1, pt.life / pt.maxLife));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = pt.color;
      ctx.fillRect(pt.x - pt.size * 0.5, pt.y - pt.size * 0.5, pt.size, pt.size);
      ctx.restore();
    }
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
    const impactFlash = !state.shelter.outerGateOpen && !state.shelter.outerGateBreached && (state.gateImpactTimer ?? 0) > 0;
    ctx.fillStyle = state.shelter.outerGateBreached
      ? '#7f1d1d'
      : impactFlash
        ? '#64748b'
        : '#475569';
    ctx.fillRect(-10, -180, 20, gateClosedPx);
    if (gateClosedPx > 20) {
      ctx.fillStyle = '#f59e0b';
      for (let sy = -170; sy < -180 + gateClosedPx - 12; sy += 24) {
        ctx.fillRect(-8, sy, 16, 6);
      }
      // Hydraulic seal pins locked visibly when door is seated
      if (this.outerGateAnim > 0.72 && !state.shelter.outerGateBreached) {
        ctx.fillStyle = '#22c55e';
        ctx.fillRect(6, -130, 6, 12);
        ctx.fillRect(6, -42, 6, 12);
      }
    }
    if (impactFlash) {
      const imp = Math.min(1, (state.gateImpactTimer ?? 0) / 0.22);
      ctx.save();
      ctx.strokeStyle = `rgba(251, 191, 36, ${0.75 * imp})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(-10, -34, 18 + (1 - imp) * 20, Math.PI * 0.65, Math.PI * 1.35);
      ctx.stroke();
      ctx.restore();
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
    const speed = Math.abs(p.vx);
    const isMoving = speed > 12;
    const phase = p.animPhase ?? state.elapsedTime * 2.4;
    const recoilRatio = Math.max(0, Math.min(1, (p.recoilTimer ?? 0) / 0.14));
    const shoveRatio = Math.max(0, Math.min(1, (p.shoveAnimTimer ?? 0) / 0.25));
    const hurtRatio = Math.max(0, Math.min(1, (p.hurtTimer ?? 0) / 0.35));

    const bobY = isMoving
      ? -Math.abs(Math.sin(phase * 1.45)) * 5.2
      : Math.sin(state.elapsedTime * 2.6) * 0.9;
    const squashY = isMoving
      ? 1 + Math.cos(phase * 2.9) * 0.028
      : 1 + Math.sin(state.elapsedTime * 2.6) * 0.02;
    const squashX = 1 / squashY;
    const lungeX = p.facing * Math.sin(shoveRatio * Math.PI) * 14 - p.facing * hurtRatio * 6;
    const tilt =
      (isMoving ? p.facing * Math.min(0.1, speed / 2200) : 0) +
      p.facing * Math.sin(shoveRatio * Math.PI) * 0.18 -
      p.facing * recoilRatio * 0.07 -
      p.facing * hurtRatio * 0.16;

    const px = p.x + lungeX;

    // Ground contact shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
    ctx.beginPath();
    ctx.ellipse(px, p.y + 1, 20 + Math.max(-4, bobY * 0.4), 5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Flashlight beam when outside or blackout
    if (p.x < 0 || state.shelter.blackout) {
      const cone = ctx.createRadialGradient(px, p.y - 44 + bobY, 8, px + Math.cos(p.aimAngle) * 190, p.y - 44 + bobY + Math.sin(p.aimAngle) * 190, 240);
      cone.addColorStop(0, 'rgba(254, 249, 195, 0.30)');
      cone.addColorStop(1, 'rgba(254, 249, 195, 0)');
      ctx.fillStyle = cone;
      ctx.beginPath();
      ctx.moveTo(px, p.y - 44 + bobY);
      ctx.arc(px, p.y - 44 + bobY, 280, p.aimAngle - 0.32, p.aimAngle + 0.32);
      ctx.closePath();
      ctx.fill();
    }

    const img = this.assets.getImage('sprite_player');
    ctx.save();
    ctx.translate(px, p.y + bobY);
    ctx.rotate(tilt);
    ctx.scale(p.facing * squashX, squashY);

    if (img) {
      const size = 90;
      ctx.drawImage(img, -size * 0.5, -size + 4, size, size);
    } else {
      const legStride = isMoving ? Math.sin(phase * 1.45) * 6 : 0;
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(-12, -58, 24, 38);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-10 + legStride, -22, 9, 22);
      ctx.fillRect(1 - legStride, -22, 9, 22);
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.arc(0, -68, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0284c7';
      ctx.fillRect(-11, -78, 22, 7);
    }

    if (hurtRatio > 0.05) {
      ctx.strokeStyle = `rgba(239, 68, 68, ${hurtRatio * 0.85})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(0, -42, 26, 42, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    // Melee shove shockwave arc
    if (shoveRatio > 0.15) {
      ctx.save();
      ctx.strokeStyle = `rgba(186, 230, 253, ${shoveRatio * 0.9})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      const arcAngle = p.facing > 0 ? 0 : Math.PI;
      ctx.arc(px + p.facing * 20, p.y - 42, 28 + (1 - shoveRatio) * 18, arcAngle - 0.8, arcAngle + 0.8);
      ctx.stroke();
      ctx.restore();
    }

    // Gun barrel with kickback recoil & muzzle flash
    const kickBack = recoilRatio * 6;
    const gunBaseX = px + p.facing * 4 - Math.cos(p.aimAngle) * kickBack;
    const gunBaseY = p.y - 44 + bobY - Math.sin(p.aimAngle) * kickBack;
    const muzzleX = gunBaseX + Math.cos(p.aimAngle) * 24;
    const muzzleY = gunBaseY + Math.sin(p.aimAngle) * 24;

    ctx.strokeStyle = WEAPONS[p.weapon].color;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(gunBaseX, gunBaseY);
    ctx.lineTo(muzzleX, muzzleY);
    ctx.stroke();

    if (recoilRatio > 0.5) {
      ctx.save();
      ctx.translate(muzzleX, muzzleY);
      ctx.rotate(p.aimAngle);
      ctx.fillStyle = p.weapon === 'pulse' ? '#38bdf8' : '#fef08a';
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(14 * recoilRatio, -5);
      ctx.lineTo(10 * recoilRatio, 0);
      ctx.lineTo(14 * recoilRatio, 5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    if (p.reloadTimer > 0) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(px, p.y - 94 + bobY, 9, -Math.PI * 0.5, -Math.PI * 0.5 + (1 - Math.min(1, p.reloadTimer / 1.5)) * Math.PI * 2);
      ctx.stroke();
    }

    if (p.x < 0 || state.shelter.outerGateBreached) {
      ctx.save();
      ctx.strokeStyle = 'rgba(248, 113, 113, 0.22)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(muzzleX, muzzleY);
      ctx.lineTo(muzzleX + Math.cos(p.aimAngle) * 165, muzzleY + Math.sin(p.aimAngle) * 165);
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
    const face = z.vx !== 0 ? (z.vx >= 0 ? 1 : -1) : (z.x <= 0 ? 1 : -1);
    const stunned = state.elapsedTime < z.stunnedUntil;
    const isMoving = Math.abs(z.vx) > 2 && !stunned;
    const phase = z.animPhase ?? (z.id * 1.37 + state.elapsedTime * 3.0);
    const atkRatio = Math.max(0, Math.min(1, (z.attackAnimTimer ?? 0) / 0.34));
    const hurtRatio = Math.max(0, Math.min(1, (z.hurtTimer ?? 0) / 0.16));

    const freq = z.tier === 'runner' ? 3.5 : z.tier === 'armored' ? 1.2 : 1.9;
    const amp = z.tier === 'runner' ? 6.2 : z.tier === 'armored' ? 3.0 : 3.8;
    const bobY = isMoving ? -Math.abs(Math.sin(phase * freq)) * amp : Math.sin(phase) * 0.8;

    const gaitTilt = stunned
      ? -face * 0.14 + Math.sin(state.elapsedTime * 18) * 0.08
      : isMoving
        ? (z.tier === 'runner'
          ? face * 0.2 + Math.sin(phase * freq) * 0.05
          : face * 0.05 + Math.sin(phase * freq) * 0.08)
        : Math.sin(phase) * 0.04;
    const atkLungeX = face * Math.sin(atkRatio * Math.PI) * 15 - face * hurtRatio * 5;
    const tilt =
      gaitTilt +
      face * Math.sin(atkRatio * Math.PI) * 0.24 -
      face * hurtRatio * 0.18;
    const zx = z.x + atkLungeX;

    // Ground shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
    ctx.beginPath();
    ctx.ellipse(zx, z.y + 1, 18 * scale, 4.5, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(zx, z.y + bobY);
    ctx.rotate(tilt);
    ctx.scale(face, 1);

    if (img) {
      const size = 90 * scale;
      ctx.drawImage(img, -size * 0.5, -size + 4, size, size);
    } else {
      ctx.fillStyle = def.color;
      ctx.fillRect(-13 * scale, -56 * scale, 26 * scale, 56 * scale);
      ctx.beginPath();
      ctx.arc(0, -66 * scale, 10 * scale, 0, Math.PI * 2);
      ctx.fill();
      if (z.tier === 'armored') {
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 3;
        ctx.strokeRect(-15 * scale, -58 * scale, 30 * scale, 36 * scale);
      }
      if (z.tier === 'acid') {
        ctx.fillStyle = '#bef264';
        ctx.beginPath();
        ctx.arc(4, -42, 6, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (hurtRatio > 0.05) {
      ctx.fillStyle = `rgba(255, 255, 255, ${hurtRatio * 0.42})`;
      ctx.beginPath();
      ctx.ellipse(0, -42 * scale, 22 * scale, 38 * scale, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Attack claw/bite slash crescent
    if (atkRatio > 0.18) {
      ctx.save();
      ctx.strokeStyle = z.tier === 'acid' ? `rgba(190, 242, 100, ${atkRatio * 0.9})` : `rgba(248, 113, 113, ${atkRatio * 0.92})`;
      ctx.lineWidth = 3.5;
      const slashBase = face > 0 ? 0 : Math.PI;
      ctx.beginPath();
      ctx.arc(zx + face * 20 * scale, z.y - 44 * scale + bobY, 22 * scale, slashBase - 0.7, slashBase + 0.7);
      ctx.stroke();
      ctx.restore();
    }

    // Stunned dizzy orbit sparks
    if (stunned) {
      ctx.fillStyle = '#facc15';
      for (let i = 0; i < 3; i++) {
        const a = state.elapsedTime * 7 + (i * Math.PI * 2) / 3;
        ctx.fillRect(zx + Math.cos(a) * 14 - 1.5, z.y - 84 * scale + Math.sin(a) * 4, 3, 3);
      }
    }

    if (state.tech.skills.weak_point && z.tier !== 'white') {
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(zx, z.y - 64 * scale + bobY, 12, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (z.hp < z.maxHp) {
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(zx - 18, z.y - 90 * scale + bobY, 36, 5);
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(zx - 18, z.y - 90 * scale + bobY, 36 * Math.max(0, z.hp / z.maxHp), 5);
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
