import type { AssetRegistry } from '../assets/manifest';
import {
  MOUNTAIN_RANGES,
  ROOMS,
  WEAPONS,
  WORLD,
} from '../core/constants';
import type { WorldHitResult } from '../systems/worldInteract';
import {
  computeDaylightState,
  computeIntruderAlert,
  getActiveRockCols,
  getActiveUndergroundFloors,
  getSlotColRange,
} from '../core/simulation';
import type {
  DecorItemId,
  GameState,
  MountainId,
  PlannerTool,
  Raider,
  RockCell,
  RoomSlot,
  UndergroundFloorId,
  Zombie,
} from '../core/types';

export interface PlannerOverlayState {
  tool: PlannerTool;
  dragStart: { x: number; y: number } | null;
  dragCur: { x: number; y: number } | null;
  hoverWorld: { x: number; y: number } | null;
  panX?: number;
  panY?: number;
}

function mixRgb(a: [number, number, number], b: [number, number, number], t: number): string {
  const k = Math.max(0, Math.min(1, t));
  const r = Math.round(a[0] + (b[0] - a[0]) * k);
  const g = Math.round(a[1] + (b[1] - a[1]) * k);
  const bl = Math.round(a[2] + (b[2] - a[2]) * k);
  return `rgb(${r}, ${g}, ${bl})`;
}
import {
  drawArticulatedPlayer,
  drawArticulatedZombie,
  drawCollapsingZombie,
  type FallingCorpse,
} from './characterRig';
import {
  SpritePuppetCache,
  drawPuppetCollapsingZombie,
  drawPuppetPlayer,
  drawPuppetZombie,
  getZombieSpriteId,
} from './spritePuppet';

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
  bounceGround?: boolean;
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
  private corpses: FallingCorpse[] = [];
  private prevZombies = new Map<number, { x: number; y: number; vx: number; tier: Zombie['tier'] }>();
  private puppetCache = new SpritePuppetCache();
  private patternCache = new Map<string, CanvasPattern>();
  private lastMuzzleX = 0;
  private lastMuzzleY = -65;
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

  getCameraPos(): { x: number; y: number } {
    return { x: this.camX, y: this.camY };
  }

  private getPattern(ctx: CanvasRenderingContext2D, id: string): CanvasPattern | null {
    const cached = this.patternCache.get(id);
    if (cached) return cached;
    const img = this.assets.getImage(id);
    if (!img || typeof ctx.createPattern !== 'function') return null;
    const pat = ctx.createPattern(img, 'repeat');
    if (pat) this.patternCache.set(id, pat);
    return pat;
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

  private getDeepestFloorY(state: GameState): number {
    const floors = getActiveUndergroundFloors(state);
    for (let i = floors.length - 1; i >= 0; i--) {
      const f = floors[i];
      if (
        state.shelter.unlockedFloors[f] ||
        (state.shelter.rockGrid ?? []).some((c) => c.floor === f && c.state !== 'solid')
      ) {
        return WORLD.FLOOR_Y[f];
      }
    }
    return 0;
  }

  render(
    state: GameState,
    dt: number,
    plannerOverlay?: PlannerOverlayState,
    hoverTarget?: WorldHitResult | null,
  ): void {
    const ctx = this.ctx;
    const smooth = Math.min(1, dt * 8);
    const planning = Boolean(plannerOverlay && plannerOverlay.tool !== 'none');
    const activeCols = getActiveRockCols(state);
    const minPlanZoom = activeCols >= 25 ? 0.44 : activeCols >= 20 ? 0.5 : 0.58;
    const desiredZoom = planning ? Math.min(this.targetZoom, minPlanZoom) : this.targetZoom;
    this.zoom += (desiredZoom - this.zoom) * smooth;

    const deepestY = Math.max(this.getDeepestFloorY(state), (state.shelter.deepStrataTier ?? 0) >= 2 ? 1400 : (state.shelter.deepStrataTier ?? 0) >= 1 ? 1200 : 1000);
    const actualDeepest = this.getDeepestFloorY(state);
    const overviewCamY = actualDeepest <= 400 ? 95 : Math.min(620, actualDeepest * 0.44);
    const overviewBlend = planning ? 0.92 : Math.max(0, Math.min(1, (0.85 - this.zoom) / 0.35));
    const panX = planning ? plannerOverlay?.panX ?? 0 : 0;
    const panY = planning ? plannerOverlay?.panY ?? 0 : 0;
    const goalCamX = planning
      ? Math.max(200, Math.min(activeCols * WORLD.ROCK_CELL_W + 240, activeCols * WORLD.ROCK_CELL_W * 0.48 + panX))
      : state.player.x * (1 - overviewBlend) + 320 * overviewBlend;
    const goalCamY = planning
      ? Math.max(80, Math.min(deepestY, deepestY * 0.42 + panY))
      : (state.player.y - 55) * (1 - overviewBlend) + overviewCamY * overviewBlend;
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
    this.drawExteriorDefenses(ctx, state);
    this.drawShelterFloors(ctx, state);
    this.drawSafeHouseAtmosphere(ctx, state);
    this.drawGatesAndShaft(ctx, state);
    this.drawInteriorDefenses(ctx, state);
    this.drawRooftopDefenses(ctx, state);
    this.drawCombatEntities(ctx, state);
    this.drawWeatherForeground(ctx, state);
    this.drawParticles(ctx);
    if (plannerOverlay) {
      this.drawPlannerOverlay(ctx, state, plannerOverlay);
    } else if (hoverTarget && state.activeModal === null) {
      this.drawHoverHighlight(ctx, hoverTarget);
    }

    ctx.restore();

    // Screen-space atmospheric stress/blackout overlays
    this.drawScreenOverlays(ctx, state);
  }

  private drawSkyAndParallax(ctx: CanvasRenderingContext2D, state: GameState): void {
    const dl = computeDaylightState(state);
    const orbitalFlash = state.shelter.superweapons?.orbitalFlashTimer ?? 0;
    if (orbitalFlash > 0.02) {
      const oa = Math.min(0.32, orbitalFlash * 0.28);
      ctx.fillStyle = `rgba(56, 189, 248, ${oa.toFixed(3)})`;
      ctx.fillRect(0, 0, this.viewW, this.viewH);
    }
    const weather = state.weather;
    const wKind = weather?.kind ?? 'clear';
    const wInt = weather?.intensity ?? 0;
    const flash = Math.min(
      1,
      (weather?.lightningFlash ?? 0) * (0.72 + 0.28 * Math.sin(state.elapsedTime * 55)),
    );

    const nightTop: [number, number, number] = [3, 6, 14];
    const nightMid: [number, number, number] = [11, 18, 34];
    const nightHor: [number, number, number] = [23, 33, 52];

    const dayTop: [number, number, number] = [29, 78, 216];
    const dayMid: [number, number, number] = [96, 165, 250];
    const dayHor: [number, number, number] = [186, 230, 253];

    const duskTop: [number, number, number] = [30, 27, 75];
    const duskMid: [number, number, number] = [154, 52, 18];
    const duskHor: [number, number, number] = [251, 146, 60];

    const isDawnOrDusk = dl.label === '破晓' || dl.label === '黄昏';
    const duskBlend = isDawnOrDusk ? Math.sin(Math.min(1, dl.daylight) * Math.PI) * 0.78 : 0;
    const dayK = Math.max(0, Math.min(1, (dl.daylight - 0.06) / 0.88));

    let topRgb: [number, number, number] = [
      Math.round(nightTop[0] + (dayTop[0] - nightTop[0]) * dayK),
      Math.round(nightTop[1] + (dayTop[1] - nightTop[1]) * dayK),
      Math.round(nightTop[2] + (dayTop[2] - nightTop[2]) * dayK),
    ];
    let midRgb: [number, number, number] = [
      Math.round(nightMid[0] + (dayMid[0] - nightMid[0]) * dayK),
      Math.round(nightMid[1] + (dayMid[1] - nightMid[1]) * dayK),
      Math.round(nightMid[2] + (dayMid[2] - nightMid[2]) * dayK),
    ];
    let horRgb: [number, number, number] = [
      Math.round(nightHor[0] + (dayHor[0] - nightHor[0]) * dayK),
      Math.round(nightHor[1] + (dayHor[1] - nightHor[1]) * dayK),
      Math.round(nightHor[2] + (dayHor[2] - nightHor[2]) * dayK),
    ];

    if (duskBlend > 0.05) {
      topRgb = [
        Math.round(topRgb[0] + (duskTop[0] - topRgb[0]) * duskBlend),
        Math.round(topRgb[1] + (duskTop[1] - topRgb[1]) * duskBlend),
        Math.round(topRgb[2] + (duskTop[2] - topRgb[2]) * duskBlend),
      ];
      midRgb = [
        Math.round(midRgb[0] + (duskMid[0] - midRgb[0]) * duskBlend),
        Math.round(midRgb[1] + (duskMid[1] - midRgb[1]) * duskBlend),
        Math.round(midRgb[2] + (duskMid[2] - midRgb[2]) * duskBlend),
      ];
      horRgb = [
        Math.round(horRgb[0] + (duskHor[0] - horRgb[0]) * duskBlend),
        Math.round(horRgb[1] + (duskHor[1] - horRgb[1]) * duskBlend),
        Math.round(horRgb[2] + (duskHor[2] - horRgb[2]) * duskBlend),
      ];
    }

    const skyW = Math.max(4600, getActiveRockCols(state) * WORLD.ROCK_CELL_W + 4400);
    const skyGrad = ctx.createLinearGradient(0, -860, 0, 20);
    if (wKind === 'storm') {
      const overcast: [number, number, number] = [20 + 28 * dayK, 27 + 34 * dayK, 40 + 42 * dayK];
      skyGrad.addColorStop(0, mixRgb(topRgb, overcast, wInt * 0.8));
      skyGrad.addColorStop(0.65, mixRgb(midRgb, [overcast[0] + 12, overcast[1] + 15, overcast[2] + 18], wInt * 0.8));
      skyGrad.addColorStop(1, mixRgb(horRgb, [overcast[0] + 22, overcast[1] + 25, overcast[2] + 28], wInt * 0.75));
    } else if (wKind === 'blizzard') {
      const frostSky: [number, number, number] = [28 + 64 * dayK, 38 + 76 * dayK, 54 + 86 * dayK];
      skyGrad.addColorStop(0, mixRgb(topRgb, frostSky, wInt * 0.78));
      skyGrad.addColorStop(0.65, mixRgb(midRgb, [frostSky[0] + 18, frostSky[1] + 20, frostSky[2] + 24], wInt * 0.78));
      skyGrad.addColorStop(1, mixRgb(horRgb, [frostSky[0] + 32, frostSky[1] + 34, frostSky[2] + 38], wInt * 0.75));
    } else {
      skyGrad.addColorStop(0, `rgb(${topRgb[0]},${topRgb[1]},${topRgb[2]})`);
      skyGrad.addColorStop(0.65, `rgb(${midRgb[0]},${midRgb[1]},${midRgb[2]})`);
      skyGrad.addColorStop(1, `rgb(${horRgb[0]},${horRgb[1]},${horRgb[2]})`);
    }
    ctx.fillStyle = skyGrad;
    ctx.fillRect(-2900, -900, skyW, 920);

    // Stars at clear night
    if (dl.daylight <= 0.25 && wKind === 'clear') {
      ctx.save();
      for (let s = 0; s < 56; s++) {
        const sx = -2650 + ((s * 317) % (skyW - 300));
        const sy = -820 + ((s * 149) % 480);
        const twinkle = 0.35 + 0.55 * Math.abs(Math.sin(state.elapsedTime * 1.8 + s * 1.3));
        ctx.fillStyle = `rgba(226, 232, 240, ${twinkle.toFixed(2)})`;
        ctx.fillRect(sx, sy, s % 4 === 0 ? 3 : 2, s % 4 === 0 ? 3 : 2);
      }
      ctx.restore();
    }

    // Sun (daytime / dawn / dusk) or Moon (night)
    ctx.save();
    if (dl.daylight > 0.25) {
      const sp = Math.max(0, Math.min(1, dl.sunProgress));
      const sunX = -2150 + sp * 1900;
      const sunY = -200 - Math.sin(sp * Math.PI) * 290;
      const cloudFade = 1 - wInt * 0.7;
      const sunColor = isDawnOrDusk ? 'rgba(251, 146, 60,' : 'rgba(253, 224, 71,';
      const sunHalo = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 160);
      sunHalo.addColorStop(0, `${sunColor} ${(0.75 * cloudFade).toFixed(2)})`);
      sunHalo.addColorStop(0.35, `${sunColor} ${(0.25 * cloudFade).toFixed(2)})`);
      sunHalo.addColorStop(1, `${sunColor} 0)`);
      ctx.fillStyle = sunHalo;
      ctx.beginPath();
      ctx.arc(sunX, sunY, 160, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = `rgba(254, 249, 195, ${(0.9 * cloudFade).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(sunX, sunY, 24, 0, Math.PI * 2);
      ctx.fill();
    } else {
      const mp = Math.max(0, Math.min(1, dl.sunProgress));
      const moonX = -2050 + mp * 1800;
      const moonY = -260 - Math.sin(mp * Math.PI) * 220;
      const cloudFade = 1 - wInt * 0.65;
      const moonGlow = ctx.createRadialGradient(moonX, moonY, 6, moonX, moonY, 110);
      moonGlow.addColorStop(0, `rgba(186, 230, 253, ${(0.35 * cloudFade).toFixed(2)})`);
      moonGlow.addColorStop(1, 'rgba(186, 230, 253, 0)');
      ctx.fillStyle = moonGlow;
      ctx.beginPath();
      ctx.arc(moonX, moonY, 110, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = `rgba(226, 232, 240, ${(0.88 * cloudFade).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(moonX, moonY, 18, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Heavy drifting storm / blizzard cloud banks (prefers real cloud sprite layers)
    if (wKind !== 'clear' && wInt > 0.05) {
      const cloudRight = getActiveRockCols(state) * WORLD.ROCK_CELL_W + 1800;
      const cloudImg = this.assets.getImage('bg_storm_clouds');
      ctx.save();
      if (cloudImg) {
        const tileW = 1024;
        const tileH = 384;
        const drawDeck = (yPos: number, speed: number, baseAlpha: number, flipOdd: boolean) => {
          const drift = (state.elapsedTime * speed) % (tileW * 2);
          ctx.globalAlpha = Math.max(0.08, Math.min(0.95, baseAlpha * wInt));
          for (let x = -3072; x < cloudRight + tileW; x += tileW) {
            const drawX = x - drift;
            const tileIdx = Math.round(x / tileW);
            ctx.save();
            if (flipOdd && Math.abs(tileIdx) % 2 === 1) {
              ctx.translate(drawX + tileW, yPos);
              ctx.scale(-1, 1);
              ctx.drawImage(cloudImg, 0, 0, tileW, tileH);
            } else {
              ctx.drawImage(cloudImg, drawX, yPos, tileW, tileH);
            }
            ctx.restore();
          }
        };
        drawDeck(-700, 14, wKind === 'blizzard' ? 0.56 : 0.88, true);
        drawDeck(-570, 26, wKind === 'blizzard' ? 0.44 : 0.72, false);

        if (flash > 0.02) {
          const lx = weather?.lightningX ?? -480;
          const cloudFlash = ctx.createRadialGradient(lx, -410, 18, lx, -410, 280);
          cloudFlash.addColorStop(0, `rgba(224, 242, 254, ${(flash * 0.68).toFixed(2)})`);
          cloudFlash.addColorStop(0.5, `rgba(56, 189, 248, ${(flash * 0.28).toFixed(2)})`);
          cloudFlash.addColorStop(1, 'rgba(56, 189, 248, 0)');
          ctx.globalAlpha = 1;
          ctx.fillStyle = cloudFlash;
          ctx.beginPath();
          ctx.arc(lx, -410, 280, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        const cloudColor =
          wKind === 'blizzard'
            ? `rgba(148, 163, 184, ${(0.22 * wInt).toFixed(2)})`
            : `rgba(15, 23, 42, ${(0.36 * wInt).toFixed(2)})`;
        ctx.fillStyle = cloudColor;
        const drift = (state.elapsedTime * 18) % 360;
        for (let c = -2700; c < cloudRight; c += 300) {
          const cx = c - drift;
          ctx.beginPath();
          ctx.ellipse(cx, -505, 225, 68, 0, 0, Math.PI * 2);
          ctx.ellipse(cx + 140, -472, 200, 58, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    const bgImg = this.assets.getImage('bg_ruins_parallax');
    if (bgImg) {
      ctx.save();
      ctx.globalAlpha = dl.daylight > 0.55 ? 0.42 : 0.72;
      const tileW = 1024;
      const tileH = 384;
      const parallaxX = this.camX * 0.22;
      for (let i = -3; i <= 4; i++) {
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

    // Lightning flash wash & jagged branching bolt in storm sky
    if (flash > 0.02) {
      ctx.save();
      ctx.fillStyle = `rgba(219, 234, 254, ${(flash * 0.42).toFixed(3)})`;
      ctx.fillRect(-2900, -700, 4600, 720);

      const lx = weather?.lightningX ?? -480;
      const drawBoltPath = (startX: number, startY: number, endY: number, segs: number, amp: number) => {
        ctx.beginPath();
        ctx.moveTo(startX, startY);
        let curX = startX;
        const stepY = (endY - startY) / segs;
        for (let s = 1; s <= segs; s++) {
          const jitter = s === segs ? 0 : Math.sin(s * 9.7 + lx) * amp;
          curX += jitter;
          ctx.lineTo(curX, startY + s * stepY);
        }
      };

      drawBoltPath(lx, -660, 0, 9, 28);
      ctx.strokeStyle = `rgba(56, 189, 248, ${(flash * 0.85).toFixed(3)})`;
      ctx.lineWidth = 8;
      ctx.stroke();

      drawBoltPath(lx, -660, 0, 9, 28);
      ctx.strokeStyle = `rgba(255, 255, 255, ${flash.toFixed(3)})`;
      ctx.lineWidth = 2.8;
      ctx.stroke();

      // Secondary fork
      ctx.beginPath();
      ctx.moveTo(lx + 14, -390);
      ctx.lineTo(lx + 62, -260);
      ctx.lineTo(lx + 44, -130);
      ctx.strokeStyle = `rgba(224, 242, 254, ${(flash * 0.78).toFixed(3)})`;
      ctx.lineWidth = 1.8;
      ctx.stroke();

      const strikeGlow = ctx.createRadialGradient(lx, -8, 6, lx, -8, 120);
      strikeGlow.addColorStop(0, `rgba(186, 230, 253, ${(flash * 0.65).toFixed(3)})`);
      strikeGlow.addColorStop(1, 'rgba(186, 230, 253, 0)');
      ctx.fillStyle = strikeGlow;
      ctx.beginPath();
      ctx.arc(lx, -8, 120, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Subtle falling ash / clear mist particles
    if (wKind === 'clear') {
      ctx.fillStyle = dl.daylight > 0.45 ? 'rgba(203,213,225,0.16)' : 'rgba(248,113,113,0.12)';
      for (let i = 0; i < 30; i++) {
        const px = -2450 + ((i * 193 + Math.floor(state.elapsedTime * 22)) % 2500);
        const py = -360 + ((i * 89 + Math.floor(state.elapsedTime * 34)) % 360);
        ctx.fillRect(px, py, 2.5, 2.5);
      }
    }
  }

  private drawEarthAndRockStrata(ctx: CanvasRenderingContext2D, state: GameState): void {
    const activeCols = getActiveRockCols(state);
    const activeFloors = getActiveUndergroundFloors(state);
    const rightWallX = activeCols * WORLD.ROCK_CELL_W;
    const bottomRockY = WORLD.FLOOR_Y[activeFloors[activeFloors.length - 1]];

    // Ground & deep mountain granite mass (textured bedrock + depth vignette)
    const granitePat = this.getPattern(ctx, 'tex_rock_granite');
    const earthGrad = ctx.createLinearGradient(0, 0, 0, bottomRockY + 260);
    earthGrad.addColorStop(0, granitePat ? 'rgba(20, 18, 16, 0.72)' : '#1e1b18');
    earthGrad.addColorStop(0.25, granitePat ? 'rgba(17, 15, 14, 0.8)' : '#191614');
    earthGrad.addColorStop(0.75, granitePat ? 'rgba(10, 12, 18, 0.88)' : '#0d1017');
    earthGrad.addColorStop(1, granitePat ? 'rgba(6, 7, 12, 0.95)' : '#07080d');
    if (granitePat) {
      ctx.fillStyle = granitePat;
      ctx.fillRect(-2900, 0, rightWallX + 4100, bottomRockY + 340);
    }
    ctx.fillStyle = earthGrad;
    ctx.fillRect(-2900, 0, rightWallX + 4100, bottomRockY + 340);

    // Asphalt exterior road
    ctx.fillStyle = '#272b33';
    ctx.fillRect(-2600, -4, 2600, 14);
    ctx.fillStyle = '#475569';
    for (let rx = -2380; rx < -40; rx += 90) {
      ctx.fillRect(rx, 1, 38, 3);
    }

    // Expansible Mountain Massif (prefers real granite alpine massif image)
    const ridgeFarX = Math.max(1750, rightWallX + 620);
    const ridgeMidX = Math.max(1480, rightWallX + 180);
    const ridgePeakY = -480 - Math.max(0, activeCols - 15) * 10;
    const mountainImg = this.assets.getImage('bg_mountain_massif');
    if (mountainImg) {
      ctx.save();
      const spanW = ridgeFarX + 480;
      const mtTileW = 1024;
      const mtH = Math.max(512, Math.abs(ridgePeakY) + 40);
      ctx.beginPath();
      ctx.rect(-120, -mtH - 40, spanW + 120, mtH + 42);
      ctx.clip();
      for (let idx = 0, mx = -120; mx < ridgeFarX + 400; idx++, mx += mtTileW) {
        ctx.save();
        if (idx % 2 === 1) {
          ctx.translate(mx + mtTileW, -mtH);
          ctx.scale(-1, 1);
          ctx.drawImage(mountainImg, 0, 0, mtTileW, mtH);
        } else {
          ctx.drawImage(mountainImg, mx, -mtH, mtTileW, mtH);
        }
        ctx.restore();
      }
      ctx.fillStyle = 'rgba(11, 16, 26, 0.24)';
      ctx.fillRect(-120, -mtH, spanW + 120, mtH);
      ctx.restore();
    } else {
      ctx.fillStyle = '#141923';
      ctx.beginPath();
      ctx.moveTo(0, -190);
      ctx.lineTo(1230, -190);
      ctx.lineTo(ridgeMidX, -410);
      ctx.lineTo(ridgeFarX, ridgePeakY);
      ctx.lineTo(ridgeFarX + 350, 0);
      ctx.lineTo(0, 0);
      ctx.closePath();
      ctx.fill();
    }

    // Blizzard snowpack on exterior road, shelter roof, and expanded mountain ridge
    const snowAccum = state.weather?.snowAccum ?? 0;
    if (snowAccum > 0.04) {
      ctx.save();
      const sAlpha = Math.min(0.92, 0.25 + snowAccum * 0.67);
      ctx.fillStyle = `rgba(226, 232, 240, ${sAlpha.toFixed(2)})`;
      ctx.fillRect(-2600, -5 - snowAccum * 5, 2600, 3 + snowAccum * 5);
      ctx.fillRect(-10, -197 - snowAccum * 6, 1232, 2 + snowAccum * 5);
      ctx.beginPath();
      ctx.moveTo(1230, -196);
      ctx.lineTo(ridgeMidX, -410);
      ctx.lineTo(ridgeFarX, ridgePeakY);
      ctx.lineTo(ridgeFarX, ridgePeakY + 12);
      ctx.lineTo(ridgeMidX, -400);
      ctx.lineTo(1230, -190);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Thick armored metal & reinforced concrete slabs around shelter
    const metalPat = this.getPattern(ctx, 'tex_metal_bulkhead');
    const drawStructuralSlab = (rx: number, ry: number, rw: number, rh: number) => {
      ctx.fillStyle = '#263140';
      ctx.fillRect(rx, ry, rw, rh);
      if (metalPat) {
        ctx.save();
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = metalPat;
        ctx.fillRect(rx, ry, rw, rh);
        ctx.restore();
      }
      ctx.fillStyle = 'rgba(226, 232, 240, 0.16)';
      ctx.fillRect(rx, ry, rw, Math.min(2, rh));
      ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
      ctx.fillRect(rx, ry + rh - Math.min(3, rh), rw, Math.min(3, rh));
    };
    drawStructuralSlab(-10, -196, 1232, 16); // 0F roof
    drawStructuralSlab(1200, -196, 26, 200); // 0F right bulkhead
    drawStructuralSlab(rightWallX, 0, 26, bottomRockY + 28); // right mountain chamber bulkhead
    drawStructuralSlab(-10, 0, rightWallX + 36, 20);
    for (let i = 0; i < activeFloors.length - 1; i++) {
      drawStructuralSlab(-10, WORLD.FLOOR_Y[activeFloors[i]], rightWallX + 36, 20);
    }
    drawStructuralSlab(-10, bottomRockY, rightWallX + 36, 28); // Deep foundation slab

    // Structural reinforcement rivet plates & steel studs along expanded width
    ctx.fillStyle = '#64748b';
    for (let sx = 12; sx < rightWallX; sx += 72) {
      if (sx < 1200) {
        ctx.fillRect(sx, -192, 10, 8);
      }
      ctx.fillRect(sx, 4, 10, 8);
      for (const floor of activeFloors) {
        if (state.shelter.unlockedFloors[floor]) {
          ctx.fillRect(sx, WORLD.FLOOR_Y[floor] + 4, 10, 8);
        }
      }
    }

    if (state.tech.modules.mountain_vein) {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.2)';
      ctx.fillRect(1200, -170, 240, 148);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.strokeRect(1202, -168, 236, 144);
      ctx.fillStyle = '#bae6fd';
      ctx.font = 'bold 13px monospace';
      ctx.fillText('▶ 深山花岗岩主峰勘探区', 1214, -92);
    }

    // Inter-mountain underground connecting tunnel portals along right rock wall
    const tunnelAnchors: { id: MountainId; yTop: number; accent: string }[] = [
      { id: 'mt_iron', yTop: 220, accent: '#f59e0b' },
      { id: 'mt_glacier', yTop: 420, accent: '#38bdf8' },
      { id: 'mt_geo', yTop: 620, accent: '#f97316' },
    ];
    for (const anchor of tunnelAnchors) {
      const node = (state.shelter.mountains ?? []).find((m) => m.id === anchor.id);
      const def = MOUNTAIN_RANGES[anchor.id];
      const tx = rightWallX + 26;
      const ty = anchor.yTop;
      const tw = 340;
      const th = 160;
      if (!node || node.status === 'undiscovered') {
        ctx.save();
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
        ctx.setLineDash([6, 4]);
        ctx.lineWidth = 1.5;
        ctx.strokeRect(tx, ty + 18, 210, 124);
        ctx.setLineDash([]);
        ctx.fillStyle = '#64748b';
        ctx.font = '11px monospace';
        ctx.fillText(`? 通往【${def.name}】未勘探`, tx + 14, ty + 84);
        ctx.restore();
        continue;
      }

      if (node.status === 'tunneling') {
        const pct = Math.min(99, Math.round(node.tunnelProgress));
        ctx.save();
        ctx.fillStyle = '#18140d';
        ctx.fillRect(tx, ty + 12, 240, 136);
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 2;
        ctx.strokeRect(tx, ty + 12, 240, 136);
        // Active borehead drill biting rock
        const drillX = tx + 40 + (pct / 100) * 165;
        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        ctx.moveTo(drillX, ty + 48);
        ctx.lineTo(drillX + 30 + Math.sin(state.elapsedTime * 25) * 3, ty + 80);
        ctx.lineTo(drillX, ty + 112);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#fde68a';
        ctx.font = 'bold 12px monospace';
        ctx.fillText(`⛏ 掘进【${def.name}】 ${pct}%`, tx + 14, ty + 34);
        ctx.fillStyle = 'rgba(0,0,0,0.65)';
        ctx.fillRect(tx + 14, ty + 128, 200, 8);
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(tx + 14, ty + 128, (200 * pct) / 100, 8);
        ctx.restore();
        continue;
      }

      // Connected cross-mountain tunnel (steel archway ribs + maglev track)
      const tLvl = Math.max(1, Math.min(3, node.tunnelLevel ?? 1));
      ctx.save();
      ctx.fillStyle = tLvl >= 3 ? '#0c1829' : tLvl === 2 ? '#121c29' : '#17191f';
      ctx.fillRect(tx, ty + 8, tw, th - 16);
      if (metalPat) {
        ctx.save();
        ctx.globalAlpha = 0.28;
        ctx.fillStyle = metalPat;
        ctx.fillRect(tx, ty + 8, tw, th - 16);
        ctx.restore();
      }
      ctx.strokeStyle = tLvl >= 3 ? '#facc15' : tLvl === 2 ? anchor.accent : '#64748b';
      ctx.lineWidth = tLvl >= 2 ? 2.5 : 1.5;
      ctx.strokeRect(tx, ty + 8, tw, th - 16);

      // Tunnel structural ribs / magnetic rings
      const ribStep = tLvl >= 3 ? 42 : tLvl === 2 ? 54 : 68;
      for (let rx = tx + 24; rx < tx + tw - 20; rx += ribStep) {
        ctx.fillStyle = tLvl >= 3 ? 'rgba(56, 189, 248, 0.35)' : tLvl === 2 ? 'rgba(148, 163, 184, 0.3)' : '#334155';
        ctx.fillRect(rx, ty + 10, 6, th - 20);
      }

      // Rail or Maglev track + animated transport pod
      const trackY = ty + th - 36;
      ctx.fillStyle = tLvl >= 3 ? '#38bdf8' : '#475569';
      ctx.fillRect(tx + 6, trackY, tw - 12, tLvl >= 3 ? 4 : 6);
      const podPhase = (state.elapsedTime * (tLvl >= 3 ? 1.5 : tLvl === 2 ? 0.9 : 0.45) + ty * 0.01) % 2;
      const podNorm = podPhase <= 1 ? podPhase : 2 - podPhase;
      const podX = tx + 24 + podNorm * (tw - 88);
      ctx.fillStyle = tLvl >= 3 ? '#facc15' : anchor.accent;
      ctx.fillRect(podX, trackY - 24, 38, 18);
      if (tLvl >= 3) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.4)';
        ctx.fillRect(podX - 6, trackY - 26, 50, 22);
      }

      ctx.fillStyle = tLvl >= 3 ? '#fde68a' : '#bae6fd';
      ctx.font = 'bold 12px monospace';
      ctx.fillText(
        `🚇 ${def.name} · 隧道 Lv.${tLvl}${node.outpostBuilt ? ' · 🛰前哨' : ''} ▶`,
        tx + 14,
        ty + 32,
      );
      if (node.outpostBuilt) {
        ctx.fillStyle = '#34d399';
        ctx.beginPath();
        ctx.arc(tx + tw - 22, ty + 28, 6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#94a3b8';
      ctx.font = '10px monospace';
      ctx.fillText(def.subtitle, tx + 14, ty + 50);
      ctx.restore();
    }

    // Deep Mountain Fortress massive camouflaged granite carapace once migrated
    if (state.shelter.mountainFortressMigrated) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-48, 0);
      ctx.lineTo(-22, -236);
      ctx.lineTo(180, -296);
      ctx.lineTo(740, -328);
      ctx.lineTo(1360, -280);
      ctx.lineTo(1540, 0);
      ctx.lineTo(1228, 0);
      ctx.lineTo(1226, -198);
      ctx.lineTo(-10, -198);
      ctx.lineTo(-10, 0);
      ctx.closePath();
      ctx.fillStyle = '#1b222d';
      ctx.fill();
      if (granitePat) {
        ctx.save();
        ctx.clip();
        ctx.globalAlpha = 0.72;
        ctx.fillStyle = granitePat;
        ctx.fillRect(-50, -340, 1600, 350);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.42)';
        ctx.fillRect(-50, -340, 1600, 350);
        ctx.restore();
      }

      ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-22, -236);
      ctx.lineTo(180, -296);
      ctx.lineTo(740, -328);
      ctx.lineTo(1360, -280);
      ctx.stroke();

      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 13px monospace';
      ctx.fillText('🏔 深山花岗岩主堡垒（隐蔽岩层掩体 · 抗爆减伤 45%）', 420, -234);
      ctx.restore();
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

    // Expedition landmarks at -1680 (Military Bastion) and -2120 (Bio Research Dome)
    ctx.save();
    // Military Bastion at -1680
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(-1770, -138, 180, 138);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 2;
    ctx.strokeRect(-1770, -138, 180, 138);
    ctx.fillStyle = '#475569';
    ctx.fillRect(-1782, -148, 204, 12);
    ctx.fillStyle = '#334155';
    ctx.fillRect(-1628, -210, 6, 62); // Radio mast
    if (Math.sin(state.elapsedTime * 4) > 0) {
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.arc(-1625, -213, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#f59e0b';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('🎖 废弃军事前哨地标', -1680, -162);

    // Bio-Research Lab Dome at -2120
    ctx.fillStyle = '#172536';
    ctx.beginPath();
    ctx.arc(-2120, -16, 102, Math.PI, 0);
    ctx.lineTo(-2018, 0);
    ctx.lineTo(-2222, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = 'rgba(34, 211, 238, 0.25)';
    ctx.fillRect(-2168, -94, 26, 64);
    ctx.fillRect(-2102, -94, 26, 64);
    ctx.fillStyle = '#67e8f9';
    ctx.fillText('🧪 旧世生化研究所穹顶', -2120, -132);
    ctx.restore();

    // Loot nodes (storefronts & supply crates)
    for (const node of state.lootNodes) {
      const isExp = Boolean(node.isExpedition);
      ctx.fillStyle = node.lootedThisWindow ? '#1e293b' : isExp ? '#2a2240' : '#293548';
      ctx.fillRect(node.x - 42, -96, 84, 96);
      ctx.strokeStyle = node.lootedThisWindow ? '#334155' : isExp ? '#c084fc' : '#f59e0b';
      ctx.lineWidth = 2;
      ctx.strokeRect(node.x - 42, -96, 84, 96);

      ctx.fillStyle = node.lootedThisWindow ? '#64748b' : isExp ? '#e9d5ff' : '#fef3c7';
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(isExp ? `★ ${node.label}` : node.label, node.x, -106);

      if (!node.lootedThisWindow) {
        ctx.fillStyle = isExp ? '#c084fc' : '#f59e0b';
        ctx.fillText(isExp ? '[E] 支线探索' : '[E] 搜刮', node.x, -44);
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

    const lightingTheme = state.shelter.decor?.lightingTheme ?? 'tactical';
    const unlockedDecor: Partial<Record<DecorItemId, boolean>> = state.shelter.decor?.unlocked ?? {};

    // 0F interior wall (textured bunker concrete panels & conduits)
    const wallPat = this.getPattern(ctx, 'tex_bunker_wall');
    ctx.fillStyle = blackout
      ? '#1b0d12'
      : lightingTheme === 'warm_home'
        ? '#1f1916'
        : lightingTheme === 'emerald_bio'
          ? '#10201b'
          : '#131d29';
    ctx.fillRect(0, -180, 1200, 180);
    if (wallPat) {
      ctx.save();
      ctx.globalAlpha = blackout ? 0.2 : 0.42;
      ctx.fillStyle = wallPat;
      ctx.fillRect(0, -180, 1200, 180);
      ctx.restore();
    }

    // Subtle interior light pools
    if (!blackout) {
      const zeroGlow = ctx.createRadialGradient(640, -110, 24, 640, -80, 520);
      if (lightingTheme === 'warm_home') {
        zeroGlow.addColorStop(0, 'rgba(251, 146, 60, 0.22)');
        zeroGlow.addColorStop(1, 'rgba(31, 25, 22, 0)');
      } else if (lightingTheme === 'emerald_bio') {
        zeroGlow.addColorStop(0, 'rgba(52, 211, 153, 0.18)');
        zeroGlow.addColorStop(1, 'rgba(16, 32, 27, 0)');
      } else {
        zeroGlow.addColorStop(0, 'rgba(56, 189, 248, 0.14)');
        zeroGlow.addColorStop(1, 'rgba(19, 29, 41, 0)');
      }
      ctx.fillStyle = zeroGlow;
      ctx.fillRect(0, -180, 1200, 180);
    } else if (emergencyFlicker) {
      ctx.fillStyle = 'rgba(220, 38, 38, 0.14)';
      ctx.fillRect(0, -180, 1200, 180);
    }

    // Crafted interior shelter decor (behind stations & characters)
    if (unlockedDecor.warm_rugs) {
      ctx.save();
      ctx.fillStyle = '#7f1d1d';
      ctx.fillRect(720, -6, 360, 6);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(726, -5, 348, 2);
      ctx.restore();
    }
    if (unlockedDecor.aquarium_wall) {
      ctx.save();
      ctx.fillStyle = blackout ? '#0f172a' : '#0c4a6e';
      ctx.fillRect(390, -134, 128, 64);
      ctx.strokeStyle = blackout ? '#334155' : '#38bdf8';
      ctx.lineWidth = 2;
      ctx.strokeRect(390, -134, 128, 64);
      if (!blackout) {
        const tankGlow = ctx.createRadialGradient(454, -102, 6, 454, -102, 74);
        tankGlow.addColorStop(0, 'rgba(34, 211, 238, 0.25)');
        tankGlow.addColorStop(1, 'rgba(34, 211, 238, 0)');
        ctx.fillStyle = tankGlow;
        ctx.fillRect(380, -142, 148, 82);
        // Animated fish & rising bubbles
        for (let f = 0; f < 4; f++) {
          const fx = 406 + ((Math.sin(state.elapsedTime * (1.1 + f * 0.25) + f * 1.7) * 0.5 + 0.5) * 92);
          const fy = -120 + f * 11 + Math.sin(state.elapsedTime * 2.5 + f) * 2.5;
          ctx.fillStyle = f % 2 === 0 ? '#fb923c' : '#fde047';
          ctx.fillRect(fx, fy, 7, 3.5);
        }
        ctx.fillStyle = 'rgba(186, 230, 253, 0.65)';
        for (let b = 0; b < 5; b++) {
          const bx = 408 + b * 22;
          const by = -76 - ((state.elapsedTime * 16 + b * 13) % 52);
          ctx.fillRect(bx, by, 2, 2);
        }
      }
      ctx.fillStyle = '#bae6fd';
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🐠 生态水族壁', 454, -140);
      ctx.restore();
    }
    if (unlockedDecor.coffee_bar) {
      ctx.save();
      ctx.fillStyle = '#78350f';
      ctx.fillRect(884, -38, 60, 38);
      ctx.fillStyle = '#92400e';
      ctx.fillRect(880, -42, 68, 6);
      ctx.fillStyle = '#d97706';
      ctx.fillRect(896, -62, 26, 20);
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(928, -50, 8, 8);
      if (!blackout) {
        ctx.strokeStyle = 'rgba(254, 243, 199, 0.5)';
        ctx.lineWidth = 1.5;
        const sway = Math.sin(state.elapsedTime * 3.5) * 3;
        ctx.beginPath();
        ctx.moveTo(932, -52);
        ctx.quadraticCurveTo(932 + sway, -64, 932 - sway * 0.5, -76);
        ctx.stroke();
      }
      ctx.fillStyle = '#fed7aa';
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('☕ 研磨咖啡吧', 914, -70);
      ctx.restore();
    }
    if (unlockedDecor.bookshelf_lounge) {
      ctx.save();
      ctx.fillStyle = '#451a03';
      ctx.fillRect(1046, -104, 64, 104);
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 2;
      ctx.strokeRect(1046, -104, 64, 104);
      const spineColors = ['#ef4444', '#38bdf8', '#fbbf24', '#34d399', '#a78bfa', '#fb7185'];
      for (let row = 0; row < 3; row++) {
        const sy = -98 + row * 28;
        ctx.fillStyle = '#78350f';
        ctx.fillRect(1048, sy + 20, 60, 3);
        for (let b = 0; b < 6; b++) {
          ctx.fillStyle = spineColors[(row + b) % spineColors.length];
          ctx.fillRect(1052 + b * 9, sy + 4, 6, 16);
        }
      }
      ctx.fillStyle = '#fde68a';
      ctx.font = '10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('📚 书架阅览角', 1078, -110);
      ctx.restore();
    }

    // 0F Stations
    // Turret at x = 90 (prefers realistic sprite, preserves Lv.1-3 overlay & procedural fallback)
    const turretLvl = Math.max(state.shelter.turretLevel ?? 0, state.shelter.turretBuilt ? 1 : 0);
    if (turretLvl >= 1) {
      const turretImg = this.assets.getImage('sprite_turret');
      if (turretImg) {
        const tw = 56 + turretLvl * 6;
        const th = 46 + turretLvl * 4;
        ctx.drawImage(turretImg, WORLD.TURRET_X - tw * 0.52, -124 - turretLvl * 2, tw, th);
        if (turretLvl >= 2) {
          ctx.strokeStyle = turretLvl >= 3 ? '#38bdf8' : '#facc15';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(WORLD.TURRET_X - tw * 0.45, -120 - turretLvl * 2, tw * 0.9, th * 0.78);
        }
      } else {
        ctx.fillStyle = turretLvl >= 3 ? '#0f172a' : turretLvl === 2 ? '#1e293b' : '#475569';
        ctx.fillRect(WORLD.TURRET_X - 18 - turretLvl * 2, -114 - (turretLvl - 1) * 3, 36 + turretLvl * 4, 16 + (turretLvl - 1) * 3);
        ctx.fillStyle = blackout ? '#64748b' : turretLvl >= 3 ? '#38bdf8' : turretLvl === 2 ? '#facc15' : '#f97316';
        if (turretLvl === 1) {
          ctx.fillRect(WORLD.TURRET_X - 38, -106, 26, 6);
        } else if (turretLvl === 2) {
          ctx.fillRect(WORLD.TURRET_X - 44, -111, 28, 4);
          ctx.fillRect(WORLD.TURRET_X - 44, -103, 28, 4);
        } else {
          ctx.fillRect(WORLD.TURRET_X - 48, -114, 32, 3);
          ctx.fillRect(WORLD.TURRET_X - 50, -108, 34, 4);
          ctx.fillRect(WORLD.TURRET_X - 48, -101, 32, 3);
        }
        if (turretLvl >= 2) {
          ctx.strokeStyle = turretLvl >= 3 ? '#38bdf8' : '#facc15';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(WORLD.TURRET_X - 18 - turretLvl * 2, -114 - (turretLvl - 1) * 3, 36 + turretLvl * 4, 16 + (turretLvl - 1) * 3);
        }
      }
      ctx.fillStyle = turretLvl >= 3 ? '#7dd3fc' : '#fde68a';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`炮塔 Lv.${turretLvl}`, WORLD.TURRET_X, -126);
    } else {
      ctx.strokeStyle = 'rgba(148,163,184,0.25)';
      ctx.strokeRect(WORLD.TURRET_X - 16, -114, 32, 16);
    }

    // Disinfection Airlock at x = 180 (physical stainless airlock booth + mist sheen)
    const airlockImg = this.assets.getImage('sprite_airlock');
    if (airlockImg) {
      ctx.save();
      ctx.globalAlpha = blackout ? 0.65 : 0.96;
      ctx.drawImage(airlockImg, WORLD.AIRLOCK_X - 42, -152, 84, 152);
      ctx.restore();
      if (state.player.airlockTimer > 0) {
        ctx.fillStyle = 'rgba(52, 211, 153, 0.22)';
        ctx.fillRect(WORLD.AIRLOCK_X - 30, -138, 60, 134);
      }
    } else {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(WORLD.AIRLOCK_X - 36, -148, 72, 148);
      ctx.strokeStyle = state.player.airlockTimer > 0 ? '#34d399' : '#334155';
      ctx.lineWidth = 2;
      ctx.strokeRect(WORLD.AIRLOCK_X - 36, -148, 72, 148);
      if (state.player.airlockTimer > 0) {
        ctx.fillStyle = 'rgba(52, 211, 153, 0.25)';
        ctx.fillRect(WORLD.AIRLOCK_X - 32, -142, 64, 142);
      }
    }
    ctx.fillStyle = '#94a3b8';
    ctx.font = '11px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('消毒缓冲舱', WORLD.AIRLOCK_X, -154);

    // Monitor wall at x = 620 (multi-screen command console rack + live bars)
    const monImg = this.assets.getImage('sprite_monitor_wall');
    if (monImg) {
      ctx.save();
      ctx.globalAlpha = blackout ? 0.62 : 0.98;
      ctx.drawImage(monImg, WORLD.MONITOR_X - 58, -142, 116, 88);
      ctx.restore();
      ctx.fillStyle = blackout ? 'rgba(239, 68, 68, 0.72)' : 'rgba(56, 189, 248, 0.78)';
      for (let i = 0; i < 4; i++) {
        const bar = 6 + ((i * 11 + Math.floor(state.elapsedTime * 6)) % 14);
        ctx.fillRect(WORLD.MONITOR_X - 32 + i * 18, -96 - bar, 9, bar);
      }
    } else {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(WORLD.MONITOR_X - 50, -134, 100, 74);
      ctx.strokeStyle = blackout ? '#ef4444' : '#38bdf8';
      ctx.strokeRect(WORLD.MONITOR_X - 50, -134, 100, 74);
      ctx.fillStyle = blackout ? '#ef4444' : '#38bdf8';
      for (let i = 0; i < 4; i++) {
        const bar = 12 + ((i * 17 + Math.floor(state.elapsedTime * 6)) % 28);
        ctx.fillRect(WORLD.MONITOR_X - 38 + i * 22, -74 - bar, 12, bar);
      }
    }
    ctx.fillStyle = '#bae6fd';
    ctx.fillText('战术监控墙', WORLD.MONITOR_X, -146);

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

    // Cot at x = 980 (tactical steel bunker bunk + bedside light)
    const cotImg = this.assets.getImage('sprite_rest_cot');
    if (cotImg) {
      ctx.drawImage(cotImg, WORLD.COT_X - 50, -68, 100, 68);
      if (!blackout) {
        const lampGlow = ctx.createRadialGradient(WORLD.COT_X + 26, -48, 3, WORLD.COT_X + 26, -40, 42);
        lampGlow.addColorStop(0, 'rgba(251, 191, 36, 0.25)');
        lampGlow.addColorStop(1, 'rgba(251, 191, 36, 0)');
        ctx.fillStyle = lampGlow;
        ctx.fillRect(WORLD.COT_X - 20, -82, 92, 82);
      }
    } else {
      ctx.fillStyle = '#475569';
      ctx.fillRect(WORLD.COT_X - 44, -26, 88, 12);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(WORLD.COT_X - 40, -34, 24, 10);
    }
    ctx.fillStyle = '#fed7aa';
    ctx.fillText('[E] 休息 / 推演快进', WORLD.COT_X, -70);

    const floorThemes: Record<UndergroundFloorId, { bg: string; glow: string; title: string }> = {
      B1: { bg: '#161b24', glow: 'rgba(56,189,248,0.08)', title: 'B1 · 生产与仓储层' },
      B2: { bg: '#161e19', glow: 'rgba(74,222,128,0.1)', title: 'B2 · 生存供给层' },
      B3: { bg: '#1f1916', glow: 'rgba(251,191,36,0.14)', title: 'B3 · 生活休息层' },
      B4: { bg: '#181826', glow: 'rgba(99,102,241,0.11)', title: 'B4 · 核心能源机房' },
      B5: { bg: '#141e26', glow: 'rgba(56,189,248,0.11)', title: 'B5 · 深层医疗科研层' },
      B6: { bg: '#211418', glow: 'rgba(249,115,22,0.13)', title: 'B6 · 地幔裂谷岩层' },
      B7: { bg: '#13162a', glow: 'rgba(167,139,250,0.15)', title: 'B7 · 远古地心晶层' },
    };

    // B1 - B7 underground floors (expanded mountain rock grid + carved chambers + blueprints)
    const rockGrid = state.shelter.rockGrid ?? [];
    const activeCols = getActiveRockCols(state);
    const activeFloors = getActiveUndergroundFloors(state);
    activeFloors.forEach((floor) => {
      const yBottom = WORLD.FLOOR_Y[floor];
      const yTop = yBottom - WORLD.FLOOR_HEIGHT;
      const unlocked = state.shelter.unlockedFloors[floor];
      const floorCells = rockGrid.filter((c) => c.floor === floor);
      const dugCols = new Set(
        floorCells.length > 0
          ? floorCells.filter((c) => c.state === 'dug').map((c) => c.col)
          : unlocked
            ? Array.from({ length: activeCols }, (_, idx) => idx)
            : [],
      );

      // Base background behind floor
      ctx.fillStyle = '#0f1218';
      ctx.fillRect(0, yTop, activeCols * WORLD.ROCK_CELL_W, WORLD.FLOOR_HEIGHT);
      const shallowRockPat = this.getPattern(ctx, 'tex_rock_granite');
      const deepRockPat = this.getPattern(ctx, 'tex_rock_deep') ?? shallowRockPat;
      const layerRockPat = floor === 'B6' || floor === 'B7' ? deepRockPat : shallowRockPat;

      for (let col = 0; col < activeCols; col++) {
        const cx = col * WORLD.ROCK_CELL_W;
        const cell: RockCell | undefined = floorCells.find((c) => c.col === col);
        const isDug = dugCols.has(col);

        if (isDug) {
          ctx.fillStyle = blackout ? '#180c10' : floorThemes[floor].bg;
          ctx.fillRect(cx, yTop, WORLD.ROCK_CELL_W, WORLD.FLOOR_HEIGHT);
          if (wallPat) {
            ctx.save();
            ctx.globalAlpha = blackout ? 0.2 : 0.4;
            ctx.fillStyle = wallPat;
            ctx.fillRect(cx, yTop, WORLD.ROCK_CELL_W, WORLD.FLOOR_HEIGHT);
            ctx.restore();
          }
          if (!blackout) {
            const warmGlow = ctx.createLinearGradient(0, yTop, 0, yBottom);
            warmGlow.addColorStop(0, floorThemes[floor].glow);
            warmGlow.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = warmGlow;
            ctx.fillRect(cx, yTop, WORLD.ROCK_CELL_W, WORLD.FLOOR_HEIGHT);
            if (lightingTheme === 'warm_home') {
              ctx.fillStyle = 'rgba(251, 146, 60, 0.06)';
              ctx.fillRect(cx, yTop, WORLD.ROCK_CELL_W, WORLD.FLOOR_HEIGHT);
            } else if (lightingTheme === 'emerald_bio') {
              ctx.fillStyle = 'rgba(52, 211, 153, 0.06)';
              ctx.fillRect(cx, yTop, WORLD.ROCK_CELL_W, WORLD.FLOOR_HEIGHT);
            }
          }
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
          ctx.lineWidth = 1;
          ctx.strokeRect(cx, yTop, WORLD.ROCK_CELL_W, WORLD.FLOOR_HEIGHT);
        } else {
          // Real chiseled granite/basalt rock strata tile + natural fissures + glowing veins
          ctx.fillStyle = floor === 'B6' ? '#24181e' : floor === 'B7' ? '#171a2d' : '#181c26';
          ctx.fillRect(cx, yTop, WORLD.ROCK_CELL_W, WORLD.FLOOR_HEIGHT);
          if (layerRockPat) {
            ctx.save();
            ctx.globalAlpha = floor === 'B6' || floor === 'B7' ? 0.92 : 0.88;
            ctx.fillStyle = layerRockPat;
            ctx.fillRect(cx + 1, yTop + 1, WORLD.ROCK_CELL_W - 2, WORLD.FLOOR_HEIGHT - 2);
            ctx.restore();
          }
          // Subtle 3D rock edge bevel & strata shadow
          ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
          ctx.fillRect(cx + 1, yTop + 1, WORLD.ROCK_CELL_W - 2, 3);
          ctx.fillRect(cx + 1, yTop + 1, 2, WORLD.FLOOR_HEIGHT - 2);
          ctx.fillStyle = 'rgba(2, 6, 23, 0.44)';
          ctx.fillRect(cx + 1, yBottom - 4, WORLD.ROCK_CELL_W - 2, 3);
          ctx.fillRect(cx + WORLD.ROCK_CELL_W - 3, yTop + 1, 2, WORLD.FLOOR_HEIGHT - 2);

          if (cell?.oreType === 'scrap_vein') {
            ctx.fillStyle = 'rgba(245, 158, 11, 0.88)';
            ctx.fillRect(cx + 16, yTop + 46, 15, 7);
            ctx.fillRect(cx + 44, yTop + 92, 16, 8);
            ctx.fillStyle = 'rgba(254, 240, 138, 0.45)';
            ctx.fillRect(cx + 19, yTop + 47, 8, 3);
          } else if (cell?.oreType === 'crystal_vein') {
            const cGlow = ctx.createRadialGradient(cx + 39, yTop + 56, 3, cx + 39, yTop + 56, 24);
            cGlow.addColorStop(0, 'rgba(56, 189, 248, 0.35)');
            cGlow.addColorStop(1, 'rgba(56, 189, 248, 0)');
            ctx.fillStyle = cGlow;
            ctx.fillRect(cx + 12, yTop + 30, 56, 56);
            ctx.fillStyle = '#38bdf8';
            ctx.beginPath();
            ctx.moveTo(cx + 38, yTop + 40);
            ctx.lineTo(cx + 48, yTop + 64);
            ctx.lineTo(cx + 28, yTop + 64);
            ctx.closePath();
            ctx.fill();
          } else if (cell?.oreType === 'rare_vein') {
            const rGlow = ctx.createRadialGradient(cx + 37, yTop + 62, 4, cx + 37, yTop + 62, 28);
            rGlow.addColorStop(0, 'rgba(192, 132, 252, 0.38)');
            rGlow.addColorStop(1, 'rgba(192, 132, 252, 0)');
            ctx.fillStyle = rGlow;
            ctx.fillRect(cx + 8, yTop + 34, 58, 58);
            ctx.fillStyle = '#c084fc';
            ctx.beginPath();
            ctx.moveTo(cx + 36, yTop + 38);
            ctx.lineTo(cx + 50, yTop + 62);
            ctx.lineTo(cx + 38, yTop + 86);
            ctx.lineTo(cx + 24, yTop + 62);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = '#facc15';
            ctx.fillRect(cx + 52, yTop + 96, 10, 8);
          }

          if (cell?.state === 'marked') {
            const pulse = 0.55 + 0.35 * Math.sin(state.elapsedTime * 6 + col);
            ctx.fillStyle = `rgba(245, 158, 11, ${(0.16 * pulse).toFixed(2)})`;
            ctx.fillRect(cx + 2, yTop + 2, WORLD.ROCK_CELL_W - 4, WORLD.FLOOR_HEIGHT - 4);
            ctx.strokeStyle = `rgba(251, 191, 36, ${pulse.toFixed(2)})`;
            ctx.lineWidth = 2;
            ctx.strokeRect(cx + 3, yTop + 3, WORLD.ROCK_CELL_W - 6, WORLD.FLOOR_HEIGHT - 6);
            ctx.fillStyle = '#fde68a';
            ctx.font = 'bold 11px monospace';
            ctx.textAlign = 'center';
            ctx.fillText('⛏ 待掘', cx + 40, yTop + 88);
            if (cell.hp < cell.maxHp) {
              const frac = Math.max(0, 1 - cell.hp / Math.max(1, cell.maxHp));
              ctx.fillStyle = 'rgba(0,0,0,0.7)';
              ctx.fillRect(cx + 10, yTop + 100, 60, 6);
              ctx.fillStyle = '#f59e0b';
              ctx.fillRect(cx + 10, yTop + 100, 60 * frac, 6);
            }
          }
        }
      }

      if (floor === 'B3' && unlockedDecor.warm_rugs && dugCols.size > 0) {
        const rugW = Math.min(activeCols * WORLD.ROCK_CELL_W - 260, 820);
        ctx.fillStyle = '#7f1d1d';
        ctx.fillRect(220, yBottom - 6, rugW, 6);
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(230, yBottom - 5, Math.max(0, rugW - 20), 2);
      }

      ctx.fillStyle = blackout ? '#94a3b8' : dugCols.size > 0 ? '#cbd5e1' : '#64748b';
      ctx.font = 'bold 12px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(
        dugCols.size > 0
          ? `${floorThemes[floor].title}（已掘 ${dugCols.size}/${activeCols} 格）`
          : `${floorThemes[floor].title} · 未掘进岩层（按 [G] 开启掘进规划框选岩石）`,
        18,
        yTop + 18,
      );

      // Draw planned room blueprints from Floor Templates
      for (const zone of (state.shelter.plannedZones ?? []).filter((z) => z.floor === floor)) {
        const zx = zone.colStart * WORLD.ROCK_CELL_W + 4;
        const zw = zone.colSpan * WORLD.ROCK_CELL_W - 8;
        ctx.save();
        ctx.fillStyle = 'rgba(14, 165, 233, 0.14)';
        ctx.fillRect(zx, yBottom - 148, zw, 146);
        ctx.strokeStyle = '#38bdf8';
        ctx.setLineDash([6, 4]);
        ctx.lineWidth = 1.8;
        ctx.strokeRect(zx, yBottom - 148, zw, 146);
        ctx.setLineDash([]);
        ctx.fillStyle = '#7dd3fc';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`蓝图: ${ROOMS[zone.room].name}`, zx + zw * 0.5, yBottom - 76);
        ctx.restore();
      }

      state.shelter.slots
        .filter((s) => s.floor === floor)
        .forEach((slot) => {
          if (!slot.room) {
            const range = getSlotColRange(slot);
            for (let c = range.start; c <= range.end; c++) {
              if (!dugCols.has(c)) return;
            }
          }
          this.drawRoomSlot(ctx, slot, yBottom, blackout);
        });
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
    const span = slot.colSpan ?? 2;
    const halfW = Math.max(34, (span * WORLD.ROCK_CELL_W) * 0.5 - 6);
    const yTop = yBottom - 150;
    ctx.strokeStyle = slot.room
      ? slot.enabled && !blackout
        ? '#475569'
        : '#7f1d1d'
      : 'rgba(148,163,184,0.3)';
    ctx.lineWidth = 2;
    ctx.strokeRect(x - halfW, yTop, halfW * 2, 150);

    if (!slot.room) {
      ctx.fillStyle = '#94a3b8';
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${slot.id} 空槽位 [E建造]`, x, yBottom - 70);
      return;
    }

    const def = ROOMS[slot.room];
    const level = Math.max(1, Math.min(3, slot.level ?? 1));
    const active = slot.enabled && !blackout;
    ctx.fillStyle = active
      ? level >= 3
        ? 'rgba(30, 41, 59, 0.94)'
        : level === 2
          ? 'rgba(26, 38, 56, 0.9)'
          : 'rgba(30, 41, 59, 0.85)'
      : 'rgba(15, 23, 42, 0.9)';
    ctx.fillRect(x - halfW + 2, yTop + 2, halfW * 2 - 4, 146);

    // Upgraded border & corner brackets for Lv.2 / Lv.3 facilities
    if (level >= 2) {
      ctx.strokeStyle = level >= 3 ? '#facc15' : '#38bdf8';
      ctx.lineWidth = level >= 3 ? 2 : 1.5;
      ctx.strokeRect(x - halfW + 4, yTop + 4, halfW * 2 - 8, 142);
      ctx.fillStyle = level >= 3 ? '#facc15' : '#38bdf8';
      ctx.fillRect(x - halfW + 4, yTop + 4, 12, 4);
      ctx.fillRect(x + halfW - 16, yTop + 4, 12, 4);
    }

    // Distinct room visual motif scaling noticeably across Lv.1 -> Lv.2 -> Lv.3
    if (slot.room === 'hydroponics') {
      const hydroImg = this.assets.getImage('sprite_hydroponics');
      if (hydroImg) {
        ctx.save();
        ctx.globalAlpha = active ? 0.96 : 0.42;
        ctx.drawImage(hydroImg, x - 56, yBottom - 124, 112, 102);
        ctx.restore();
      } else {
        ctx.fillStyle = active ? 'rgba(74, 222, 128, 0.22)' : 'rgba(74, 222, 128, 0.05)';
        ctx.fillRect(x - 56, yBottom - 115, 112, 95);
        ctx.fillStyle = active ? '#4ade80' : '#334155';
        for (let i = -1; i <= 1; i++) {
          ctx.fillRect(x + i * 32 - 8, yBottom - 56, 16, 36);
          if (level >= 2) {
            ctx.fillStyle = active ? '#a855f7' : '#334155';
            ctx.fillRect(x + i * 32 - 12, yBottom - 108, 24, 5);
            ctx.fillStyle = active ? '#4ade80' : '#334155';
          }
          if (level >= 3) {
            ctx.fillRect(x + i * 32 - 9, yBottom - 90, 18, 26);
          }
        }
      }
    } else if (slot.room === 'water_purifier') {
      const waterImg = this.assets.getImage('sprite_water_purifier');
      if (waterImg) {
        ctx.save();
        ctx.globalAlpha = active ? 0.96 : 0.45;
        ctx.drawImage(waterImg, x - 52, yBottom - 124, 104, 102);
        ctx.restore();
      } else {
        ctx.fillStyle = active ? '#0ea5e9' : '#334155';
        ctx.fillRect(x - 38, yBottom - 110, 30, 90);
        ctx.fillRect(x + 8, yBottom - 88, 28, 68);
        if (level >= 2) {
          ctx.fillStyle = active ? '#38bdf8' : '#475569';
          ctx.fillRect(x - 10, yBottom - 74, 20, 6);
          ctx.fillRect(x + 22, yBottom - 104, 18, 18);
        }
        if (level >= 3) {
          ctx.fillStyle = '#facc15';
          ctx.fillRect(x - 42, yBottom - 116, 84, 6);
          ctx.fillRect(x - 6, yBottom - 108, 12, 86);
        }
      }
    } else if (slot.room === 'generator') {
      const genImg = this.assets.getImage('sprite_generator');
      if (genImg) {
        ctx.save();
        ctx.globalAlpha = active ? 0.96 : 0.48;
        ctx.drawImage(genImg, x - 54, yBottom - 120, 108, 98);
        ctx.restore();
        if (active) {
          ctx.fillStyle = 'rgba(250, 204, 21, 0.16)';
          ctx.fillRect(x - 42, yBottom - 98, 84, 68);
        }
      } else {
        ctx.fillStyle = active ? '#f59e0b' : '#475569';
        ctx.fillRect(x - 42, yBottom - 92, 84, 72);
        if (active) {
          ctx.fillStyle = '#fef08a';
          ctx.fillRect(x - 12, yBottom - 74, 24, 18);
        }
        if (level >= 2) {
          ctx.fillStyle = '#334155';
          ctx.fillRect(x - 48, yBottom - 114, 14, 24);
          ctx.fillRect(x + 34, yBottom - 114, 14, 24);
        }
        if (level >= 3 && active) {
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(x - 28, yBottom - 106, 56, 10);
        }
      }
    } else if (slot.room === 'workshop' || slot.room === 'scrap_sorter') {
      const wsImg = this.assets.getImage('sprite_workshop');
      if (wsImg) {
        ctx.save();
        ctx.globalAlpha = active ? 0.96 : 0.45;
        ctx.drawImage(wsImg, x - 56, yBottom - 122, 112, 100);
        ctx.restore();
        if (slot.room === 'scrap_sorter' && active) {
          ctx.fillStyle = 'rgba(245, 158, 11, 0.16)';
          ctx.fillRect(x - 48, yBottom - 100, 96, 68);
        }
      } else {
        ctx.fillStyle = '#64748b';
        ctx.fillRect(x - 48, yBottom - 44, 96, 24);
        ctx.fillStyle = active ? '#fb923c' : '#475569';
        ctx.fillRect(x - 30, yBottom - 96, 60, 26);
        if (level >= 2) {
          ctx.fillStyle = '#94a3b8';
          ctx.fillRect(x - 52, yBottom - 116, 104, 6);
          ctx.fillRect(x - 6, yBottom - 112, 12, 18);
        }
        if (level >= 3 && active) {
          ctx.fillStyle = '#38bdf8';
          ctx.fillRect(x + 18, yBottom - 74, 24, 22);
        }
      }
    } else if (slot.room === 'warehouse') {
      const whImg = this.assets.getImage('sprite_warehouse');
      if (whImg) {
        ctx.save();
        ctx.globalAlpha = active ? 0.96 : 0.45;
        ctx.drawImage(whImg, x - 56, yBottom - 124, 112, 102);
        ctx.restore();
      } else {
        ctx.fillStyle = active ? '#94a3b8' : '#334155';
        ctx.fillRect(x - 46, yBottom - 102, 92, 82);
      }
    } else if (slot.room === 'living_pod') {
      const cotImg = this.assets.getImage('sprite_rest_cot');
      if (cotImg) {
        ctx.save();
        ctx.globalAlpha = active ? 0.96 : 0.45;
        ctx.drawImage(cotImg, x - 54, yBottom - 116, 108, 94);
        ctx.restore();
      } else {
        ctx.fillStyle = '#334155';
        ctx.fillRect(x - 50, yBottom - 76, 100, 54);
        ctx.fillStyle = active ? '#fbbf24' : '#475569';
        ctx.fillRect(x - 42, yBottom - 68, 52, 22);
        ctx.fillStyle = active ? '#fef3c7' : '#64748b';
        ctx.fillRect(x - 42, yBottom - 40, 84, 10);
        if (level >= 2) {
          ctx.fillStyle = active ? '#38bdf8' : '#475569';
          ctx.fillRect(x + 16, yBottom - 68, 26, 20);
        }
        if (level >= 3) {
          ctx.fillStyle = '#475569';
          ctx.fillRect(x - 48, yBottom - 108, 96, 24);
        }
      }
    } else if (slot.room === 'lounge') {
      const cotImg = this.assets.getImage('sprite_rest_cot');
      if (cotImg) {
        ctx.save();
        ctx.globalAlpha = active ? 0.94 : 0.45;
        ctx.drawImage(cotImg, x - 52, yBottom - 114, 104, 92);
        ctx.restore();
        if (active) {
          ctx.fillStyle = 'rgba(251, 146, 60, 0.2)';
          ctx.fillRect(x - 52, yBottom - 106, 104, 82);
        }
      } else {
        ctx.fillStyle = active ? '#9a3412' : '#334155';
        ctx.fillRect(x - 48, yBottom - 54, 62, 32);
        ctx.fillStyle = active ? '#fdba74' : '#475569';
        ctx.fillRect(x + 20, yBottom - 84, 24, 62);
        if (active) {
          ctx.fillStyle = level >= 3 ? 'rgba(250, 204, 21, 0.28)' : 'rgba(251, 146, 60, 0.28)';
          ctx.fillRect(x - 54, yBottom - 102, 108, 80);
        }
        if (level >= 2) {
          ctx.fillStyle = active ? '#fde68a' : '#475569';
          ctx.fillRect(x - 40, yBottom - 110, 80, 6);
        }
      }
    } else if (slot.room === 'aquaculture') {
      const aqImg = this.assets.getImage('sprite_hydroponics');
      if (aqImg) {
        ctx.save();
        ctx.globalAlpha = active ? 0.94 : 0.42;
        ctx.drawImage(aqImg, x - 54, yBottom - 122, 108, 100);
        ctx.restore();
        ctx.fillStyle = active ? 'rgba(6, 182, 212, 0.25)' : 'rgba(51, 65, 85, 0.35)';
        ctx.fillRect(x - 50, yBottom - 116, 100, 92);
      } else {
        ctx.fillStyle = active ? 'rgba(6, 182, 212, 0.35)' : 'rgba(51, 65, 85, 0.45)';
        ctx.fillRect(x - 48, yBottom - 104, 96, 82);
        ctx.fillStyle = active ? '#22c55e' : '#334155';
        ctx.fillRect(x - 40, yBottom - 114, 80, 12);
        if (active) {
          ctx.fillStyle = '#a5f3fc';
          ctx.fillRect(x - 24, yBottom - 78, 8, 8);
          ctx.fillRect(x + 12, yBottom - 64, 10, 6);
          if (level >= 2) {
            ctx.fillRect(x - 6, yBottom - 92, 12, 7);
          }
          if (level >= 3) {
            ctx.fillStyle = '#facc15';
            ctx.fillRect(x - 46, yBottom - 118, 92, 4);
          }
        }
      }
    } else if (slot.room === 'geothermal_reactor') {
      const geoImg = this.assets.getImage('sprite_generator');
      if (geoImg) {
        ctx.save();
        ctx.globalAlpha = active ? 0.96 : 0.48;
        ctx.drawImage(geoImg, x - 56, yBottom - 124, 112, 102);
        ctx.restore();
        if (active) {
          ctx.fillStyle = level >= 3 ? 'rgba(56, 189, 248, 0.24)' : 'rgba(249, 115, 22, 0.22)';
          ctx.fillRect(x - 20, yBottom - 98, 40, 68);
        }
      } else {
        ctx.fillStyle = '#475569';
        ctx.fillRect(x - 48, yBottom - 112, 36, 90);
        ctx.fillRect(x + 12, yBottom - 112, 36, 90);
        ctx.fillStyle = active ? '#f97316' : '#334155';
        ctx.fillRect(x - 16, yBottom - 98, 32, 76);
        if (active) {
          ctx.fillStyle = level >= 3 ? '#38bdf8' : '#fef08a';
          ctx.fillRect(x - 8, yBottom - 84, 16, 48);
        }
        if (level >= 2) {
          ctx.fillStyle = '#facc15';
          ctx.fillRect(x - 50, yBottom - 118, 100, 6);
        }
      }
    } else if (slot.room === 'super_capacitor' || slot.room === 'brain_cluster') {
      const srvImg = this.assets.getImage('sprite_server_cluster');
      if (srvImg) {
        ctx.save();
        ctx.globalAlpha = active ? 0.96 : 0.45;
        ctx.drawImage(srvImg, x - 56, yBottom - 124, 112, 102);
        ctx.restore();
        if (active && slot.room === 'super_capacitor') {
          ctx.fillStyle = level >= 3 ? 'rgba(250, 204, 21, 0.16)' : 'rgba(6, 182, 212, 0.16)';
          ctx.fillRect(x - 44, yBottom - 112, 88, 80);
        }
      } else {
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(x - 48, yBottom - 112, 34, 90);
        ctx.fillRect(x + 14, yBottom - 112, 34, 90);
        ctx.fillStyle = active ? (level >= 3 ? '#facc15' : '#38bdf8') : '#334155';
        ctx.fillRect(x - 12, yBottom - 96, 24, 52);
      }
    } else if (slot.room === 'rad_scrubber') {
      const purImg = this.assets.getImage('sprite_water_purifier');
      if (purImg) {
        ctx.save();
        ctx.globalAlpha = active ? 0.95 : 0.45;
        ctx.drawImage(purImg, x - 52, yBottom - 122, 104, 100);
        ctx.restore();
        if (active) {
          ctx.fillStyle = 'rgba(52, 211, 153, 0.2)';
          ctx.fillRect(x - 44, yBottom - 106, 88, 76);
        }
      } else {
        ctx.fillStyle = '#334155';
        ctx.fillRect(x - 44, yBottom - 108, 88, 86);
        ctx.fillStyle = active ? '#34d399' : '#475569';
        ctx.beginPath();
        ctx.arc(x - 18, yBottom - 65, 14 + level * 2, 0, Math.PI * 2);
        ctx.arc(x + 18, yBottom - 65, 14 + level * 2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (slot.room === 'med_bay') {
      const medImg = this.assets.getImage('sprite_med_bay');
      if (medImg) {
        ctx.save();
        ctx.globalAlpha = active ? 0.96 : 0.45;
        ctx.drawImage(medImg, x - 56, yBottom - 122, 112, 100);
        ctx.restore();
      } else {
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(x - 46, yBottom - 50, 92, 26);
        ctx.fillStyle = active ? '#e2e8f0' : '#475569';
        ctx.fillRect(x - 30, yBottom - 104, 60, 44);
        ctx.fillStyle = active ? '#ef4444' : '#7f1d1d';
        ctx.fillRect(x - 4, yBottom - 96, 8, 28);
        ctx.fillRect(x - 14, yBottom - 86, 28, 8);
      }
    } else if (slot.room === 'armory_vault') {
      const whImg = this.assets.getImage('sprite_warehouse');
      if (whImg) {
        ctx.save();
        ctx.globalAlpha = active ? 0.95 : 0.45;
        ctx.drawImage(whImg, x - 56, yBottom - 122, 112, 100);
        ctx.restore();
        if (active) {
          ctx.strokeStyle = level >= 3 ? '#38bdf8' : '#eab308';
          ctx.lineWidth = 2;
          ctx.strokeRect(x - 50, yBottom - 114, 100, 88);
        }
      } else {
        ctx.fillStyle = '#334155';
        ctx.fillRect(x - 50, yBottom - 108, 100, 86);
        ctx.fillStyle = active ? (level >= 3 ? '#38bdf8' : '#eab308') : '#475569';
        ctx.fillRect(x - 40, yBottom - 54, 34, 30);
        ctx.fillRect(x + 6, yBottom - 54, 34, 30);
        ctx.fillStyle = '#94a3b8';
        ctx.fillRect(x - 36, yBottom - 98, 72, 12);
      }
    } else {
      ctx.fillStyle = active ? '#38bdf8' : '#334155';
      ctx.fillRect(x - 38, yBottom - 80, 76, 60);
    }

    const fatigue = Math.max(0, Math.min(100, slot.fatigue ?? 0));
    const burnedOut = fatigue >= 100;
    const statusText = burnedOut
      ? '[过劳停机 · E维护]'
      : !active
        ? '[停机/断电]'
        : fatigue >= 70
          ? `[疲劳 ${Math.round(fatigue)}% · 效率60%]`
          : '[运行中 · E管理]';

    const spanTag = (slot.colSpan ?? 2) !== 2 ? ` (${(slot.colSpan ?? 2) * 80}㎡)` : '';
    ctx.fillStyle = burnedOut
      ? '#fca5a5'
      : level >= 3
        ? '#facc15'
        : level === 2
          ? '#7dd3fc'
          : active
            ? '#f8fafc'
            : '#fca5a5';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${def.name} Lv.${level}${spanTag}`, x, yTop + 20);
    ctx.font = '11px monospace';
    ctx.fillStyle = burnedOut
      ? '#f87171'
      : fatigue >= 70
        ? '#fbbf24'
        : active
          ? '#86efac'
          : '#f87171';
    ctx.fillText(statusText, x, yBottom - 12);

    // Facility fatigue gauge bar along slot bottom
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fillRect(x - 52, yBottom - 7, 104, 4);
    ctx.fillStyle = burnedOut ? '#ef4444' : fatigue >= 70 ? '#f59e0b' : '#22c55e';
    ctx.fillRect(x - 52, yBottom - 7, (104 * fatigue) / 100, 4);
  }

  private drawSafeHouseAtmosphere(ctx: CanvasRenderingContext2D, state: GameState): void {
    const blackout = state.shelter.blackout;
    const alert = computeIntruderAlert(state);
    const sealedPowered =
      !state.shelter.outerGateOpen &&
      !state.shelter.outerGateBreached &&
      !blackout &&
      alert.level !== 'intruder';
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

    // 2. Ceiling security status LED strip & wall-mounted strobe alarm lights
    const strobeFreq = alert.level === 'intruder' ? 14 : 7;
    const strobeOn = alert.wallStrobe && Math.sin(state.elapsedTime * strobeFreq) > 0;
    const stripColor =
      alert.level === 'intruder' || breach || blackout
        ? (Math.sin(state.elapsedTime * 12) > 0 ? '#ef4444' : '#7f1d1d')
        : alert.level === 'warn'
          ? (strobeOn ? '#f59e0b' : '#78350f')
          : '#22c55e';
    ctx.fillStyle = stripColor;
    for (let lx = 48; lx < 1160; lx += 96) {
      ctx.fillRect(lx, -179, 26, 3);
    }

    // Wall-mounted siren beacons along 0F wall (always visible; strobe intensely on open gate / intruder!)
    const strobeXs = [52, 270, 520, 780, 1080];
    for (const sx of strobeXs) {
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(sx - 7, -162, 14, 9);
      if (alert.wallStrobe) {
        const isRed = alert.level === 'intruder' || state.shelter.outerGateBreached;
        const domeColor = strobeOn
          ? (isRed ? '#ef4444' : '#f59e0b')
          : (isRed ? '#7f1d1d' : '#78350f');
        ctx.fillStyle = domeColor;
        ctx.beginPath();
        ctx.arc(sx, -152, 5, 0, Math.PI, false);
        ctx.fill();

        if (strobeOn) {
          const wash = ctx.createRadialGradient(sx, -150, 4, sx, -85, 165);
          wash.addColorStop(
            0,
            isRed ? 'rgba(239, 68, 68, 0.34)' : 'rgba(245, 158, 11, 0.22)',
          );
          wash.addColorStop(1, 'rgba(239, 68, 68, 0)');
          ctx.fillStyle = wash;
          ctx.beginPath();
          ctx.arc(sx, -90, 165, 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        ctx.fillStyle = blackout ? '#475569' : '#166534';
        ctx.beginPath();
        ctx.arc(sx, -152, 3.5, 0, Math.PI, false);
        ctx.fill();
      }
    }

    // 3. Warm overhead shelter pendant light cones (cozy oasis vs cold apocalypse)
    if (!blackout) {
      const lightingTheme = state.shelter.decor?.lightingTheme ?? 'tactical';
      const lampXs = [190, 460, 720, WORLD.COT_X];
      for (const lx of lampXs) {
        const isCot = lx === WORLD.COT_X;
        const radius = isCot ? 210 : 175;
        const glow = ctx.createRadialGradient(lx, -165, 6, lx, -75, radius);
        if (sealedPowered) {
          if (lightingTheme === 'warm_home') {
            glow.addColorStop(0, 'rgba(251, 146, 60, 0.28)');
            glow.addColorStop(0.55, 'rgba(245, 158, 11, 0.11)');
            glow.addColorStop(1, 'rgba(245, 158, 11, 0)');
          } else if (lightingTheme === 'emerald_bio') {
            glow.addColorStop(0, 'rgba(52, 211, 153, 0.22)');
            glow.addColorStop(0.55, 'rgba(16, 185, 129, 0.08)');
            glow.addColorStop(1, 'rgba(16, 185, 129, 0)');
          } else {
            glow.addColorStop(0, isCot ? 'rgba(253, 186, 116, 0.24)' : 'rgba(251, 191, 36, 0.16)');
            glow.addColorStop(0.55, isCot ? 'rgba(245, 158, 11, 0.08)' : 'rgba(245, 158, 11, 0.04)');
            glow.addColorStop(1, 'rgba(245, 158, 11, 0)');
          }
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
      const muzzleX = this.lastMuzzleX || p.x + Math.cos(p.aimAngle) * 24;
      const muzzleY = this.lastMuzzleY || p.y - 65 + Math.sin(p.aimAngle) * 24;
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
      // Rising gunsmoke wisps
      for (let i = 0; i < 3; i++) {
        this.spawnParticle({
          x: muzzleX + (Math.random() - 0.5) * 4,
          y: muzzleY - 2,
          vx: Math.cos(p.aimAngle) * (25 + Math.random() * 25),
          vy: -22 - Math.random() * 24,
          life: 0.48 + Math.random() * 0.2,
          maxLife: 0.68,
          size: 4.5,
          color: 'rgba(203, 213, 225, 0.36)',
          gravity: -18,
        });
      }
      // Brass shell casing arcing down & bouncing once on asphalt
      this.spawnParticle({
        x: p.x + p.facing * 8,
        y: p.y - 46,
        vx: -p.facing * (35 + Math.random() * 35),
        vy: -78 - Math.random() * 32,
        life: 0.85,
        maxLife: 0.85,
        size: 2.4,
        color: '#facc15',
        gravity: 340,
        bounceGround: true,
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

    // Track zombie deaths to spawn realistic collapsing corpses
    const vanished: Array<{ x: number; y: number; vx: number; tier: Zombie['tier'] }> = [];
    for (const [id, prevZ] of this.prevZombies) {
      if (!activeIds.has(id)) vanished.push(prevZ);
    }
    if (vanished.length > 0 && vanished.length <= 4) {
      for (const vz of vanished) {
        if (this.corpses.length >= 16) this.corpses.shift();
        const face: 1 | -1 = vz.vx !== 0 ? (vz.vx >= 0 ? 1 : -1) : (vz.x <= 0 ? 1 : -1);
        this.corpses.push({
          x: vz.x,
          y: vz.y,
          facing: face,
          tier: vz.tier,
          age: 0,
          duration: 1.9,
          fallDir: face > 0 ? -1 : 1,
        });
      }
    } else if (vanished.length > 4) {
      // Scene reset or rewind
      this.corpses.length = 0;
    }
    this.prevZombies.clear();
    for (const z of state.zombies) {
      this.prevZombies.set(z.id, { x: z.x, y: z.y, vx: z.vx, tier: z.tier });
    }
    for (let i = this.corpses.length - 1; i >= 0; i--) {
      this.corpses[i].age += dt;
      if (this.corpses[i].age >= this.corpses[i].duration) {
        this.corpses.splice(i, 1);
      }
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
      if (pt.bounceGround && pt.y >= 0 && pt.vy > 0) {
        pt.y = 0;
        pt.vy = -pt.vy * 0.35;
        pt.vx *= 0.62;
      }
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
    // Elevator Shaft x in [420, 500] with metal structural guide rails
    const maxShaftBottom = this.getDeepestFloorY(state);
    const shaftHeight = maxShaftBottom + 180;
    const metalPat = this.getPattern(ctx, 'tex_metal_bulkhead');
    ctx.fillStyle = '#090d14';
    ctx.fillRect(WORLD.ELEVATOR_MIN_X, -180, 80, shaftHeight);
    if (metalPat) {
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = metalPat;
      ctx.fillRect(WORLD.ELEVATOR_MIN_X, -180, 80, shaftHeight);
      ctx.restore();
    }
    ctx.fillStyle = '#334155';
    ctx.fillRect(WORLD.ELEVATOR_MIN_X + 2, -180, 4, shaftHeight);
    ctx.fillRect(WORLD.ELEVATOR_MAX_X - 6, -180, 4, shaftHeight);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.strokeRect(WORLD.ELEVATOR_MIN_X, -180, 80, shaftHeight);

    // Dual Braided Cables & Physical Elevator Cab
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(WORLD.ELEVATOR_CENTER_X - 8, -180);
    ctx.lineTo(WORLD.ELEVATOR_CENTER_X - 8, state.player.y - 84);
    ctx.moveTo(WORLD.ELEVATOR_CENTER_X + 8, -180);
    ctx.lineTo(WORLD.ELEVATOR_CENTER_X + 8, state.player.y - 84);
    ctx.stroke();

    const cabImg = this.assets.getImage('sprite_elevator_cab');
    if (cabImg) {
      ctx.drawImage(cabImg, WORLD.ELEVATOR_MIN_X + 6, state.player.y - 92, 68, 92);
    } else {
      ctx.fillStyle = '#475569';
      ctx.fillRect(WORLD.ELEVATOR_MIN_X + 6, state.player.y - 90, 68, 90);
      ctx.strokeStyle = '#38bdf8';
      ctx.strokeRect(WORLD.ELEVATOR_MIN_X + 6, state.player.y - 90, 68, 90);
    }

    // Outer Blast Gate at x = 0 (real physical hydraulic blast door + Lv.1-4 reinforcement)
    const gateLvl = state.shelter.outerGateLevel ?? 1;
    const gateClosedPx = 152 * this.outerGateAnim;
    const impactFlash = !state.shelter.outerGateOpen && !state.shelter.outerGateBreached && (state.gateImpactTimer ?? 0) > 0;
    const impactRatio = impactFlash ? Math.min(1, (state.gateImpactTimer ?? 0) / 0.22) : 0;
    const gateShudderX = impactFlash ? Math.sin(state.elapsedTime * 95) * impactRatio * 2.5 : 0;
    const hpRatio = state.shelter.outerGateHp / Math.max(1, state.shelter.outerGateMaxHp);

    const gateColors = ['#475569', '#475569', '#334155', '#1e293b', '#0f172a'];
    const stripeColors = ['#f59e0b', '#f59e0b', '#fbbf24', '#38bdf8', '#facc15'];
    const gateW = 16 + gateLvl * 4;
    const halfGateW = gateW * 0.5;
    const blastGateImg = this.assets.getImage('sprite_blast_gate');
    if (blastGateImg && gateClosedPx > 6) {
      const spriteW = 32 + gateLvl * 3;
      ctx.save();
      ctx.beginPath();
      ctx.rect(-spriteW * 0.5 + gateShudderX, -180, spriteW, gateClosedPx);
      ctx.clip();
      ctx.drawImage(blastGateImg, -spriteW * 0.5 + gateShudderX, -180, spriteW, 156);
      if (state.shelter.outerGateBreached) {
        ctx.fillStyle = 'rgba(127, 29, 29, 0.55)';
        ctx.fillRect(-spriteW * 0.5 + gateShudderX, -180, spriteW, gateClosedPx);
      } else if (impactFlash) {
        ctx.fillStyle = 'rgba(254, 240, 138, 0.28)';
        ctx.fillRect(-spriteW * 0.5 + gateShudderX, -180, spriteW, gateClosedPx);
      }
      ctx.restore();
    } else {
      ctx.fillStyle = state.shelter.outerGateBreached
        ? '#7f1d1d'
        : impactFlash
          ? '#64748b'
          : gateColors[Math.min(4, gateLvl)] ?? '#475569';
      ctx.fillRect(-halfGateW + gateShudderX, -180, gateW, gateClosedPx);
    }
    if (gateClosedPx > 20) {
      if (!blastGateImg) {
        ctx.fillStyle = stripeColors[Math.min(4, gateLvl)] ?? '#f59e0b';
        for (let sy = -170; sy < -180 + gateClosedPx - 12; sy += 24) {
          ctx.fillRect(-halfGateW + 2 + gateShudderX, sy, gateW - 4, 6);
        }
      }
      if (gateLvl >= 2 && !state.shelter.outerGateBreached) {
        ctx.strokeStyle = gateLvl >= 4 ? '#facc15' : gateLvl === 3 ? '#38bdf8' : '#fbbf24';
        ctx.lineWidth = 1.6;
        ctx.strokeRect(-halfGateW + gateShudderX, -180, gateW, gateClosedPx);
      }
      if (gateLvl >= 4 && !state.shelter.outerGateBreached) {
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(-halfGateW + 3 + gateShudderX, -120, gateW - 6, 8);
        ctx.fillRect(-halfGateW + 3 + gateShudderX, -76, gateW - 6, 8);
      }
      // Progressive zombie claw gouges & steel dents when gate takes damage
      if (hpRatio < 0.72) {
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 1.6;
        for (let g = 0; g < 4; g++) {
          const gy = -95 + g * 18;
          ctx.beginPath();
          ctx.moveTo(-9 + gateShudderX, gy);
          ctx.lineTo(3 + gateShudderX, gy + 7);
          ctx.stroke();
        }
      }
      if (hpRatio < 0.38) {
        ctx.strokeStyle = 'rgba(248, 113, 113, 0.7)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(-8 + gateShudderX, -62);
        ctx.lineTo(4 + gateShudderX, -48);
        ctx.lineTo(-5 + gateShudderX, -35);
        ctx.stroke();
      }
      // Hydraulic seal pins locked visibly when door is seated
      if (this.outerGateAnim > 0.72 && !state.shelter.outerGateBreached) {
        ctx.fillStyle = '#22c55e';
        ctx.fillRect(halfGateW - 2 + gateShudderX, -130, 6, 12);
        ctx.fillRect(halfGateW - 2 + gateShudderX, -42, 6, 12);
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
    // Outer Gate Status Light + Tier label
    ctx.fillStyle = state.shelter.outerGateBreached
      ? '#ef4444'
      : state.shelter.outerGateOpen
        ? '#f59e0b'
        : '#22c55e';
    ctx.beginPath();
    ctx.arc(0, -190, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`外闸Lv.${gateLvl}`, 0, -203);

    // Isolation Gate at x = 360 (physical airtight bulkhead gate + Lv.1-3 frame)
    if (state.tech.modules.turret_isolation) {
      const isoLvl = state.shelter.isolationGateLevel ?? 1;
      const isoW = 14 + isoLvl * 4;
      const isoPx = 160 * this.isoGateAnim;
      const isoImg = this.assets.getImage('sprite_isolation_gate');
      if (isoImg && isoPx > 6) {
        const spriteW = 28 + isoLvl * 3;
        ctx.save();
        ctx.beginPath();
        ctx.rect(WORLD.ISOLATION_GATE_X - spriteW * 0.5, -180, spriteW, isoPx);
        ctx.clip();
        ctx.drawImage(isoImg, WORLD.ISOLATION_GATE_X - spriteW * 0.5, -180, spriteW, 162);
        ctx.restore();
      } else {
        ctx.fillStyle = isoLvl >= 3 ? '#0f172a' : isoLvl === 2 ? '#1e293b' : '#334155';
        ctx.fillRect(WORLD.ISOLATION_GATE_X - isoW * 0.5, -180, isoW, isoPx);
      }
      if (isoPx > 60) {
        if (isoLvl >= 2) {
          ctx.strokeStyle = isoLvl >= 3 ? '#facc15' : '#38bdf8';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(WORLD.ISOLATION_GATE_X - isoW * 0.5, -180, isoW, isoPx);
        }
        ctx.fillStyle = isoLvl >= 3 ? '#facc15' : '#38bdf8';
        ctx.fillRect(WORLD.ISOLATION_GATE_X - isoW * 0.5, -54, isoW, 10);
      }
      ctx.fillStyle = '#bae6fd';
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`隔闸Lv.${isoLvl}`, WORLD.ISOLATION_GATE_X, -186);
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

    // Falling zombie corpses behind live combatants (preserving original painted zombie parts)
    for (const c of this.corpses) {
      const cImg = this.assets.getImage(getZombieSpriteId(c.tier));
      if (!cImg || !drawPuppetCollapsingZombie(ctx, c, cImg, this.puppetCache)) {
        drawCollapsingZombie(ctx, c);
      }
    }

    // Survivors (field SOS or inside shelter stations)
    this.drawSurvivors(ctx, state);

    // Autonomous Engineering Bots (rock excavation & equipment maintenance)
    this.drawShelterBots(ctx, state);

    // Zombies
    for (const z of state.zombies) {
      this.drawZombie(ctx, state, z);
    }

    // Raiders (human marauders)
    for (const r of state.raiders ?? []) {
      this.drawRaider(ctx, state, r);
    }

    // Player
    this.drawPlayer(ctx, state);

    // Projectiles, Laser Beams & Tracers
    for (const p of state.projectiles) {
      ctx.fillStyle = p.owner === 'enemy' ? '#ef4444' : WEAPONS[p.weapon].color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.owner === 'enemy' ? 3 : p.weapon === 'pulse' ? 4 : 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const beam of state.laserBeams ?? []) {
      const alpha = Math.max(0, Math.min(1, beam.ttl / 0.18));
      ctx.save();
      ctx.globalAlpha = alpha * 0.45;
      ctx.strokeStyle = beam.color;
      ctx.lineWidth = beam.width * 2.6;
      ctx.beginPath();
      ctx.moveTo(beam.x1, beam.y1);
      ctx.lineTo(beam.x2, beam.y2);
      ctx.stroke();

      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1.5, beam.width * 0.65);
      ctx.beginPath();
      ctx.moveTo(beam.x1, beam.y1);
      ctx.lineTo(beam.x2, beam.y2);
      ctx.stroke();
      ctx.restore();
    }
    for (const t of state.tracers) {
      ctx.strokeStyle = t.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(t.x1, t.y1);
      ctx.lineTo(t.x2, t.y2);
      ctx.stroke();
    }

    // Autonomous Surveillance & Attack Drone overhead
    this.drawDrone(ctx, state);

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
    // Flashlight beam originating at gun-pivot height when outside or blackout
    if (p.x < 0 || state.shelter.blackout) {
      const cone = ctx.createRadialGradient(p.x, p.y - 64, 8, p.x + Math.cos(p.aimAngle) * 190, p.y - 64 + Math.sin(p.aimAngle) * 190, 240);
      cone.addColorStop(0, 'rgba(254, 249, 195, 0.30)');
      cone.addColorStop(1, 'rgba(254, 249, 195, 0)');
      ctx.fillStyle = cone;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - 64);
      ctx.arc(p.x, p.y - 64, 280, p.aimAngle - 0.32, p.aimAngle + 0.32);
      ctx.closePath();
      ctx.fill();
    }

    const playerImg = this.assets.getImage('sprite_player');
    const res =
      (playerImg && drawPuppetPlayer(ctx, state, playerImg, this.puppetCache)) ||
      drawArticulatedPlayer(ctx, state);
    this.lastMuzzleX = res.muzzleX;
    this.lastMuzzleY = res.muzzleY;

    // 1-frame dynamic muzzle-flash illumination glow
    if ((p.recoilTimer ?? 0) > 0.08) {
      const flashGlow = ctx.createRadialGradient(res.muzzleX, res.muzzleY, 4, res.muzzleX, res.muzzleY, 95);
      flashGlow.addColorStop(0, p.weapon === 'pulse' ? 'rgba(56, 189, 248, 0.36)' : 'rgba(254, 240, 138, 0.36)');
      flashGlow.addColorStop(1, 'rgba(254, 240, 138, 0)');
      ctx.fillStyle = flashGlow;
      ctx.beginPath();
      ctx.arc(res.muzzleX, res.muzzleY, 95, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private drawEntitySprite(
    ctx: CanvasRenderingContext2D,
    img: HTMLImageElement,
    x: number,
    footY: number,
    w: number,
    h: number,
    facing: 1 | -1,
    opts?: { bobY?: number; tiltRad?: number; hurt?: boolean; lungeX?: number },
  ): void {
    const bob = opts?.bobY ?? 0;
    const tilt = opts?.tiltRad ?? 0;
    const lunge = opts?.lungeX ?? 0;
    ctx.save();
    ctx.translate(x + facing * lunge, footY + bob);
    ctx.rotate(facing * tilt);
    ctx.scale(facing, 1);
    if (opts?.hurt) {
      ctx.shadowColor = 'rgba(239, 68, 68, 0.9)';
      ctx.shadowBlur = 12;
    }
    ctx.drawImage(img, -w * 0.5, -h, w, h);
    ctx.restore();
  }

  private drawSurvivors(ctx: CanvasRenderingContext2D, state: GameState): void {
    const survImg = this.assets.getImage('sprite_survivor');
    for (const s of state.survivors ?? []) {
      if (!s.rescued) {
        if (state.phase !== 'window') continue;
        const sx = s.fieldX;
        const pulse = 0.5 + 0.5 * Math.sin(state.elapsedTime * 5);
        ctx.save();
        ctx.strokeStyle = `rgba(52, 211, 153, ${0.4 + pulse * 0.5})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, -28, 22 + pulse * 8, 0, Math.PI * 2);
        ctx.stroke();

        if (survImg) {
          this.drawEntitySprite(ctx, survImg, sx, 0, 56, 72, state.player.x >= sx ? 1 : -1, {
            bobY: Math.sin(state.elapsedTime * 3) * 1.5,
          });
        } else {
          ctx.fillStyle = '#065f46';
          ctx.fillRect(sx - 9, -46, 18, 26);
          ctx.fillStyle = '#fde68a';
          ctx.beginPath();
          ctx.arc(sx, -54, 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#1e293b';
          ctx.fillRect(sx - 8, -20, 6, 20);
          ctx.fillRect(sx + 2, -20, 6, 20);
        }

        ctx.fillStyle = '#34d399';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`🆘 ${s.name} [按E救援]`, sx, -76);
        ctx.restore();
      } else {
        const sy = WORLD.FLOOR_Y[s.floor] ?? 0;
        const sx = s.x + Math.sin(state.elapsedTime * 1.4 + s.name.length) * 10;
        const roleColors = {
          farming: '#4ade80',
          power: '#f59e0b',
          engineering: '#fbbf24',
          security: '#38bdf8',
          idle: '#94a3b8',
        } as const;
        const roleTags = {
          farming: '菜园',
          power: '电厂',
          engineering: '维修',
          security: '警戒',
          idle: '休整',
        } as const;
        const maintaining = Boolean(s.taskText && s.taskText.startsWith('维护'));
        ctx.save();
        if (survImg) {
          const face: 1 | -1 = Math.cos(state.elapsedTime * 1.4 + s.name.length) >= 0 ? 1 : -1;
          this.drawEntitySprite(ctx, survImg, sx, sy, 50, 66, face, {
            bobY: Math.sin(state.elapsedTime * 2.4 + s.name.length) * 1.2,
          });
        } else {
          ctx.fillStyle = roleColors[s.role];
          ctx.fillRect(sx - 7, sy - 42, 14, 24);
          ctx.fillStyle = '#fde68a';
          ctx.beginPath();
          ctx.arc(sx, sy - 50, 6.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#334155';
          ctx.fillRect(sx - 6, sy - 18, 5, 18);
          ctx.fillRect(sx + 1, sy - 18, 5, 18);
        }
        ctx.fillStyle = roleColors[s.role];
        ctx.font = 'bold 10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(
          `${maintaining ? '🔧' : ''}${s.name}[${roleTags[s.role]}]`,
          sx,
          sy - 70,
        );
        ctx.restore();
      }
    }
  }

  private drawZombie(ctx: CanvasRenderingContext2D, state: GameState, z: Zombie): void {
    if (z.tier === 'boss') {
      const pulse = 0.5 + 0.5 * Math.sin(state.elapsedTime * 6);
      const g = ctx.createRadialGradient(z.x, -56, 12, z.x, -56, 78);
      g.addColorStop(0, `rgba(239, 68, 68, ${0.34 + pulse * 0.16})`);
      g.addColorStop(1, 'rgba(239, 68, 68, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(z.x, -56, 78, 0, Math.PI * 2);
      ctx.fill();
    } else if (z.tier === 'howler') {
      const g = ctx.createRadialGradient(z.x, -48, 4, z.x, -48, 42);
      g.addColorStop(0, 'rgba(192, 132, 252, 0.34)');
      g.addColorStop(1, 'rgba(192, 132, 252, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(z.x, -48, 42, 0, Math.PI * 2);
      ctx.fill();
    }

    const bossImg = z.tier === 'boss' ? this.assets.getImage('sprite_zombie_boss') : null;
    if (z.tier === 'boss' && bossImg) {
      const face: 1 | -1 = z.vx !== 0 ? (z.vx >= 0 ? 1 : -1) : z.x <= 0 ? 1 : -1;
      const stride = Math.sin(z.animPhase ?? state.elapsedTime * 3) * 2.2;
      const lunge = (z.attackAnimTimer ?? 0) > 0 ? Math.sin(Math.min(1, (z.attackAnimTimer ?? 0) / 0.5) * Math.PI) * 8 : 0;
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.42)';
      ctx.beginPath();
      ctx.ellipse(z.x, z.y, 26, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      this.drawEntitySprite(ctx, bossImg, z.x, z.y, 122, 136, face, {
        bobY: -Math.abs(stride),
        tiltRad: stride * 0.015,
        hurt: (z.hurtTimer ?? 0) > 0,
        lungeX: lunge,
      });
      // Boss HP bar
      const hpRatio = Math.max(0, Math.min(1, z.hp / Math.max(1, z.maxHp)));
      ctx.fillStyle = 'rgba(0,0,0,0.75)';
      ctx.fillRect(z.x - 32, z.y - 142, 64, 6);
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(z.x - 32, z.y - 142, 64 * hpRatio, 6);
    } else {
      const zImg = this.assets.getImage(getZombieSpriteId(z.tier));
      if (!zImg || !drawPuppetZombie(ctx, state, z, zImg, this.puppetCache)) {
        drawArticulatedZombie(ctx, state, z);
      }
    }

    if (z.tier === 'boss') {
      ctx.fillStyle = '#fef08a';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('👑 深渊领主', z.x, -150);
      ctx.textAlign = 'left';
    } else if (z.tier === 'howler') {
      ctx.fillStyle = '#e879f9';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('🔊 嘶吼者', z.x, -86);
      ctx.textAlign = 'left';
    }
  }

  private drawExteriorDefenses(ctx: CanvasRenderingContext2D, state: GameState): void {
    const shockLvl = state.shelter.shockGridLevel ?? 0;
    const powered = !state.shelter.blackout;
    const pylonImg = this.assets.getImage('sprite_shock_pylon');

    if (shockLvl > 0) {
      // Twin High-Voltage Defense Pylons at x = -108 and x = -14 (scales Lv.1-3)
      const pylons = [-108, -14];
      const pylonH = 42 + shockLvl * 9;
      for (const px of pylons) {
        if (pylonImg) {
          ctx.drawImage(pylonImg, px - 22, -pylonH - 10, 44, pylonH + 10);
          if (powered) {
            ctx.fillStyle = shockLvl >= 3 ? '#facc15' : '#22d3ee';
            ctx.beginPath();
            ctx.arc(px, -pylonH - 6, 4 + shockLvl, 0, Math.PI * 2);
            ctx.fill();
          }
        } else {
          ctx.fillStyle = shockLvl >= 3 ? '#1e293b' : '#334155';
          ctx.fillRect(px - (3 + shockLvl), -pylonH, 6 + shockLvl * 2, pylonH);
          ctx.fillStyle = powered ? (shockLvl >= 3 ? '#facc15' : '#22d3ee') : '#64748b';
          ctx.fillRect(px - 6, -pylonH - 6, 12, 8);
          if (shockLvl >= 2) {
            ctx.beginPath();
            ctx.arc(px, -pylonH - 8, 4 + shockLvl, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      if (powered) {
        ctx.save();
        ctx.strokeStyle = shockLvl >= 3 ? 'rgba(56, 189, 248, 0.88)' : 'rgba(34, 211, 238, 0.65)';
        ctx.lineWidth = 1.4 + shockLvl * 0.45;
        for (let row = 0; row < shockLvl; row++) {
          const baseY = -16 - row * 18;
          ctx.beginPath();
          ctx.moveTo(-104, baseY);
          for (let sx = -90; sx <= -18; sx += 14) {
            const jitter = Math.sin(state.elapsedTime * 32 + sx * 0.7 + row * 3) * 4.5;
            ctx.lineTo(sx, baseY + jitter);
          }
          ctx.lineTo(-14, baseY);
          ctx.stroke();
        }
        ctx.restore();
      }
      ctx.fillStyle = '#a5f3fc';
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`电网Lv.${shockLvl}`, -61, -pylonH - 14);
    }

    // Sonic knockback wave rings (Lv.3 shock grid)
    for (const pulse of state.sonicPulses ?? []) {
      const alpha = Math.max(0, Math.min(1, pulse.ttl / 0.34));
      ctx.save();
      ctx.strokeStyle = `rgba(56, 189, 248, ${0.75 * alpha})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(pulse.x, pulse.y, pulse.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawRooftopDefenses(ctx: CanvasRenderingContext2D, state: GameState): void {
    const laserLvl = state.shelter.rooftopLaserLevel ?? 0;
    const droneLvl = state.shelter.droneLevel ?? 0;
    const powered = !state.shelter.blackout;

    // 1. Rooftop Laser Cannon pedestal & tracking turret at (68, -196)
    if (laserLvl > 0 || state.tech.modules.aerial_defense) {
      const lx = WORLD.LASER_X;
      const ly = -196;
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(lx - 18, ly - 10, 36, 10);
      ctx.strokeStyle = laserLvl > 0 ? '#38bdf8' : 'rgba(148,163,184,0.35)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(lx - 18, ly - 10, 36, 10);

      if (laserLvl > 0) {
        const laserImg = this.assets.getImage('sprite_rooftop_laser');
        const angle = state.shelter.rooftopLaserAngle ?? Math.PI;
        ctx.save();
        ctx.translate(lx, WORLD.LASER_Y);
        ctx.rotate(angle);
        if (laserImg) {
          if (Math.cos(angle) < 0) ctx.scale(1, -1);
          const scale = 1 + (laserLvl - 1) * 0.1;
          ctx.drawImage(laserImg, -28 * scale, -24 * scale, 60 * scale, 48 * scale);
        } else {
          // Cannon barrel + glowing charge capacitor (scales Lv.1-3)
          ctx.fillStyle = laserLvl >= 3 ? '#0f172a' : '#334155';
          ctx.fillRect(-10 - laserLvl * 2, -6 - laserLvl, 34 + laserLvl * 5, 12 + laserLvl * 2);
          if (laserLvl >= 2) {
            ctx.fillStyle = '#475569';
            ctx.fillRect(-6, -12, 22, 4);
            ctx.fillRect(-6, 8, 22, 4);
          }
          ctx.fillStyle = powered ? (laserLvl >= 3 ? '#38bdf8' : laserLvl === 2 ? '#facc15' : '#ef4444') : '#64748b';
          ctx.fillRect(8, -4, 18 + laserLvl * 3, 8);
          ctx.fillStyle = '#f8fafc';
          ctx.beginPath();
          ctx.arc(0, 0, 4 + laserLvl, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
        ctx.fillStyle = '#7dd3fc';
        ctx.font = 'bold 9px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`激光Lv.${laserLvl}`, lx, ly - 20);
      }
    }

    // 2. Rooftop Drone Landing Pad at (240, -196)
    if (droneLvl > 0 || state.tech.modules.aerial_defense) {
      const dx = WORLD.DRONE_BAY_X;
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(dx - 24, -200, 48, 5);
      ctx.fillStyle = droneLvl > 0 && powered ? '#34d399' : '#64748b';
      ctx.fillRect(dx - 20, -202, 5, 3);
      ctx.fillRect(dx + 15, -202, 5, 3);
    }
  }

  private drawDrone(ctx: CanvasRenderingContext2D, state: GameState): void {
    const level = state.shelter.droneLevel ?? 0;
    const drone = state.shelter.drone;
    if (level <= 0 || !drone) return;

    const powered = !state.shelter.blackout && drone.active;
    const tilt = Math.max(-0.26, Math.min(0.26, drone.vx * 0.0008));

    // Surveillance radar scan cone illuminating exterior zombies
    if (powered) {
      const cone = ctx.createRadialGradient(drone.x, drone.y + 8, 6, drone.x, -20, 220);
      cone.addColorStop(0, 'rgba(52, 211, 153, 0.24)');
      cone.addColorStop(1, 'rgba(52, 211, 153, 0)');
      ctx.fillStyle = cone;
      ctx.beginPath();
      ctx.moveTo(drone.x, drone.y + 8);
      ctx.lineTo(drone.x - 155, 0);
      ctx.lineTo(drone.x + 155, 0);
      ctx.closePath();
      ctx.fill();

      // Target lock-on reticle over scanned zombies
      ctx.save();
      ctx.strokeStyle = 'rgba(248, 113, 113, 0.88)';
      ctx.lineWidth = 1.6;
      const scannedSet = new Set(drone.scannedIds);
      for (const z of state.zombies) {
        if (!scannedSet.has(z.id)) continue;
        const ry = z.y - 98;
        ctx.beginPath();
        ctx.moveTo(z.x, ry - 7);
        ctx.lineTo(z.x + 7, ry);
        ctx.lineTo(z.x, ry + 7);
        ctx.lineTo(z.x - 7, ry);
        ctx.closePath();
        ctx.stroke();
      }
      ctx.restore();
    }

    // Quad-rotor chassis + spinning props
    const droneImg = this.assets.getImage('sprite_drone');
    ctx.save();
    ctx.translate(drone.x, drone.y);
    ctx.rotate(tilt);

    if (droneImg) {
      const ds = 1 + (level - 1) * 0.12;
      ctx.drawImage(droneImg, -30 * ds, -22 * ds, 60 * ds, 44 * ds);
      if (powered) {
        ctx.fillStyle = 'rgba(239, 68, 68, 0.9)';
        ctx.beginPath();
        ctx.arc(0, 8 * ds, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      ctx.fillStyle = level >= 3 ? '#0f172a' : '#1e293b';
      ctx.strokeStyle = level >= 3 ? '#38bdf8' : level === 2 ? '#facc15' : '#34d399';
      ctx.lineWidth = level >= 2 ? 2 : 1.5;
      const bodyW = 28 + level * 5;
      ctx.fillRect(-bodyW * 0.5, -5, bodyW, 9 + (level >= 3 ? 2 : 0));
      ctx.strokeRect(-bodyW * 0.5, -5, bodyW, 9 + (level >= 3 ? 2 : 0));
      if (level >= 2) {
        ctx.fillStyle = level >= 3 ? '#38bdf8' : '#facc15';
        ctx.fillRect(-bodyW * 0.5 - 6, -3, 6, 4);
        ctx.fillRect(bodyW * 0.5, -3, 6, 4);
      }

      // Rotor arms + blur blades
      const rotorSpan = powered ? 10 + Math.sin(state.elapsedTime * 55) * 4 : 10;
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-20 - rotorSpan, -9);
      ctx.lineTo(-20 + rotorSpan, -9);
      ctx.moveTo(20 - rotorSpan, -9);
      ctx.lineTo(20 + rotorSpan, -9);
      ctx.stroke();

      // Camera sensor eye + gun pod
      ctx.fillStyle = powered ? '#ef4444' : '#64748b';
      ctx.beginPath();
      ctx.arc(0, 6, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawInteriorDefenses(ctx: CanvasRenderingContext2D, state: GameState): void {
    const slots = state.shelter.interiorDefenses ?? [];
    const powered = !state.shelter.blackout;
    const hasOrbital = Boolean(state.tech.modules.orbital_relay);

    for (const slot of slots) {
      if (!slot.kind || slot.hp <= 0) {
        ctx.save();
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(slot.x - 16, -6, 32, 6);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
        ctx.setLineDash([3, 3]);
        ctx.strokeRect(slot.x - 16, -34, 32, 28);
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
        ctx.font = '9px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(slot.id, slot.x, -12);
        ctx.restore();
        continue;
      }

      const lvl = Math.max(1, Math.min(3, slot.level ?? 1));
      ctx.save();
      if (slot.kind === 'auto_sentry') {
        ctx.fillStyle = lvl >= 3 ? '#0f172a' : '#334155';
        ctx.fillRect(slot.x - 10 - lvl, -28, 20 + lvl * 2, 28);
        ctx.fillStyle = lvl >= 3 ? '#1e293b' : '#475569';
        ctx.fillRect(slot.x - 14 - lvl * 2, -44 - lvl * 2, 28 + lvl * 4, 16 + lvl * 2);
        ctx.fillStyle = powered ? (lvl >= 3 ? '#facc15' : hasOrbital ? '#a855f7' : '#38bdf8') : '#64748b';
        if (lvl === 1) {
          ctx.fillRect(slot.x - 24, -40, 14, 5);
        } else {
          ctx.fillRect(slot.x - 28, -44, 16, 4);
          ctx.fillRect(slot.x - 28, -37, 16, 4);
          if (lvl >= 3) ctx.fillRect(slot.x - 30, -40, 18, 3);
        }
        if (powered) {
          ctx.beginPath();
          ctx.arc(slot.x, -36, 3 + lvl * 0.6, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (slot.kind === 'laser_tripwire') {
        ctx.fillStyle = lvl >= 3 ? '#1e293b' : '#334155';
        ctx.fillRect(slot.x - 14 - lvl, -26 - lvl * 4, 6 + lvl, 26 + lvl * 4);
        ctx.fillRect(slot.x + 8, -26 - lvl * 4, 6 + lvl, 26 + lvl * 4);
        if (powered) {
          ctx.strokeStyle = lvl >= 3 ? 'rgba(56, 189, 248, 0.95)' : 'rgba(244, 63, 94, 0.9)';
          ctx.lineWidth = 1.6 + lvl * 0.4;
          for (let b = 0; b < lvl; b++) {
            const by = -14 - b * 9;
            ctx.beginPath();
            ctx.moveTo(slot.x - 11, by);
            ctx.lineTo(slot.x + 11, by);
            ctx.stroke();
          }
        }
      } else if (slot.kind === 'tesla_coil') {
        const topY = -50 - lvl * 6;
        ctx.fillStyle = lvl >= 3 ? '#1e293b' : '#334155';
        ctx.fillRect(slot.x - 11 - lvl, -22, 22 + lvl * 2, 22);
        ctx.fillStyle = '#64748b';
        ctx.fillRect(slot.x - 5 - lvl * 0.5, topY + 4, 10 + lvl, -topY - 22);
        ctx.fillStyle = lvl >= 3 ? '#facc15' : '#b45309';
        for (let r = 0; r < lvl + 1; r++) {
          ctx.fillRect(slot.x - 10 - lvl, -30 - r * 9, 20 + lvl * 2, 4);
        }
        ctx.fillStyle = powered ? (lvl >= 3 ? '#facc15' : hasOrbital ? '#e879f9' : '#38bdf8') : '#475569';
        ctx.beginPath();
        ctx.arc(slot.x, topY, 6 + lvl * 1.4, 0, Math.PI * 2);
        ctx.fill();
        if (powered && Math.sin(state.elapsedTime * 19 + slot.x) > 0.1) {
          ctx.strokeStyle = lvl >= 3 ? '#fde047' : '#a5f3fc';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(slot.x, topY);
          ctx.lineTo(slot.x + Math.sin(state.elapsedTime * 37) * (16 + lvl * 4), topY - 12);
          ctx.stroke();
        }
      } else if (slot.kind === 'steel_barricade') {
        ctx.fillStyle = lvl >= 3 ? '#1e293b' : '#475569';
        ctx.fillRect(slot.x - 14 - lvl * 2, -56 - lvl * 3, 28 + lvl * 4, 56 + lvl * 3);
        ctx.strokeStyle = lvl >= 3 ? '#38bdf8' : lvl === 2 ? '#fbbf24' : '#f59e0b';
        ctx.lineWidth = 2.5 + lvl * 0.4;
        ctx.beginPath();
        ctx.moveTo(slot.x - 10, -8);
        ctx.lineTo(slot.x + 10, -24);
        ctx.moveTo(slot.x - 10, -26);
        ctx.lineTo(slot.x + 10, -42);
        ctx.stroke();
        if (lvl >= 2) {
          ctx.strokeRect(slot.x - 14 - lvl * 2, -56 - lvl * 3, 28 + lvl * 4, 56 + lvl * 3);
        }
      }
      ctx.fillStyle = lvl >= 3 ? '#facc15' : lvl === 2 ? '#7dd3fc' : '#cbd5e1';
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`Lv.${lvl}`, slot.x, -74);

      // Interior defense HP + Fatigue bars
      const hpRatio = Math.max(0, Math.min(1, slot.hp / Math.max(1, slot.maxHp)));
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(slot.x - 16, -68, 32, 4);
      ctx.fillStyle = '#34d399';
      ctx.fillRect(slot.x - 16, -68, 32 * hpRatio, 4);
      if (slot.kind !== 'steel_barricade') {
        const fatRatio = Math.max(0, Math.min(1, slot.fatigue / 100));
        ctx.fillStyle = 'rgba(0,0,0,0.65)';
        ctx.fillRect(slot.x - 16, -63, 32, 3);
        ctx.fillStyle = slot.fatigue > 70 ? '#ef4444' : '#facc15';
        ctx.fillRect(slot.x - 16, -63, 32 * fatRatio, 3);
      }
      ctx.restore();
    }
  }

  private drawRaider(ctx: CanvasRenderingContext2D, state: GameState, r: Raider): void {
    const stride = Math.sin(r.animPhase ?? 0) * (Math.abs(r.vx) > 5 ? 7 : 1);
    const facing: 1 | -1 = (r.facing ?? (state.player.x >= r.x ? 1 : -1)) >= 0 ? 1 : -1;
    const isBreacher = r.kind === 'breacher';
    const raiderImg = this.assets.getImage('sprite_raider');

    ctx.save();
    // Ground shadow
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(r.x, 0, 14, 4, 0, 0, Math.PI * 2);
    ctx.fill();

    if (raiderImg) {
      this.drawEntitySprite(ctx, raiderImg, r.x, 0, 64, 84, facing, {
        bobY: Math.abs(r.vx) > 5 ? -Math.abs(stride * 0.25) : Math.sin(state.elapsedTime * 2.5 + r.x) * 1.1,
        tiltRad: stride * 0.01,
        hurt: (r.hurtTimer ?? 0) > 0,
      });
      if (isBreacher) {
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(r.x - facing * 14 - 4, -56, 8, 16);
        if (Math.sin(state.elapsedTime * 10) > 0) {
          ctx.fillStyle = '#fde047';
          ctx.fillRect(r.x - facing * 14 - 2, -54, 4, 4);
        }
      }
    } else {
      // Articulated legs
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(r.x - 6 + stride * 0.5, -24, 5, 24);
      ctx.fillRect(r.x + 1 - stride * 0.5, -24, 5, 24);

      // Coat / armor torso
      ctx.fillStyle = (r.hurtTimer ?? 0) > 0 ? '#fca5a5' : isBreacher ? '#7c2d12' : '#334155';
      ctx.fillRect(r.x - 10, -56, 20, 34);
      ctx.strokeStyle = isBreacher ? '#fb923c' : '#94a3b8';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(r.x - 10, -56, 20, 34);

      // Explosive backpack for breacher
      if (isBreacher) {
        ctx.fillStyle = '#dc2626';
        ctx.fillRect(r.x - facing * 13 - 3, -52, 7, 18);
        if (Math.sin(state.elapsedTime * 10) > 0) {
          ctx.fillStyle = '#fde047';
          ctx.fillRect(r.x - facing * 13 - 1, -50, 3, 3);
        }
      }

      // Hooded head & red night-vision visor
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(r.x, -66, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ef4444';
      ctx.fillRect(r.x + facing * 2, -68, facing * 5, 3);

      // Held rifle / launcher
      ctx.fillStyle = '#111827';
      ctx.fillRect(r.x + facing * 4, -50, facing * 18, 4);
    }

    // HP bar + hostile tag
    const hpRatio = Math.max(0, Math.min(1, r.hp / Math.max(1, r.maxHp)));
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(r.x - 18, -86, 36, 4);
    ctx.fillStyle = '#fb923c';
    ctx.fillRect(r.x - 18, -86, 36 * hpRatio, 4);
    ctx.fillStyle = isBreacher ? '#fdba74' : '#fca5a5';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(isBreacher ? '💣 爆破掠夺者' : '🏴‍☠️ 枪手掠夺者', r.x, -92);
    ctx.restore();
  }

  /** Renders exterior day/night ambient tint plus rain/blizzard outside the bunker (never inside). */
  private drawWeatherForeground(ctx: CanvasRenderingContext2D, state: GameState): void {
    const dl = computeDaylightState(state);
    const orbitalFlash = state.shelter.superweapons?.orbitalFlashTimer ?? 0;
    if (orbitalFlash > 0.02) {
      const oa = Math.min(0.32, orbitalFlash * 0.28);
      ctx.fillStyle = `rgba(56, 189, 248, ${oa.toFixed(3)})`;
      ctx.fillRect(0, 0, this.viewW, this.viewH);
    }
    const weather = state.weather;
    const wKind = weather?.kind ?? 'clear';
    const wInt = weather?.intensity ?? 0;
    const flash = Math.min(1, weather?.lightningFlash ?? 0);

    ctx.save();
    // Clip strictly to exterior terrain/sky and sky above the shelter roof so interior stays dry
    ctx.beginPath();
    ctx.rect(-2900, -720, 2900, 760);
    ctx.rect(0, -720, 1750, 524);
    ctx.clip();

    // Exterior day/night lighting contrast against lit indoor shelter
    if (dl.daylight < 0.48) {
      const darkAlpha = Math.max(0, ((0.48 - dl.daylight) / 0.48) * 0.36 - flash * 0.3);
      if (darkAlpha > 0.01) {
        ctx.fillStyle = `rgba(2, 6, 23, ${darkAlpha.toFixed(3)})`;
        ctx.fillRect(-2900, -720, 4650, 760);
      }
    } else if (dl.daylight > 0.72 && wKind === 'clear') {
      ctx.fillStyle = 'rgba(254, 249, 195, 0.06)';
      ctx.fillRect(-2900, -720, 4650, 760);
    }

    if (wKind === 'storm' && wInt > 0.05) {
      ctx.strokeStyle = `rgba(147, 197, 253, ${(0.45 * wInt + flash * 0.25).toFixed(2)})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = 0; i < 130; i++) {
        const rx = -2550 + (((i * 211 - state.elapsedTime * 220) % 4150 + 4150) % 4150);
        const ry = -620 + ((i * 97 + state.elapsedTime * 920) % 625);
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx - 7, ry + 22);
      }
      ctx.stroke();

      // Ground rain splashes outside & on shelter roof
      ctx.strokeStyle = `rgba(186, 230, 253, ${(0.35 * wInt).toFixed(2)})`;
      ctx.lineWidth = 1;
      for (let i = 0; i < 24; i++) {
        const sx = -2200 + ((i * 157 + Math.floor(state.elapsedTime * 8) * 67) % 3300);
        const sy = sx < 0 ? -2 : -197;
        const rad = 3 + ((state.elapsedTime * 14 + i) % 5);
        ctx.beginPath();
        ctx.ellipse(sx, sy, rad, 1.5, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (wKind === 'blizzard' && wInt > 0.05) {
      // Drifting icy haze seamlessly across exterior and above-roof sky
      ctx.fillStyle = `rgba(226, 232, 240, ${(0.09 * wInt).toFixed(2)})`;
      ctx.fillRect(-2900, -720, 4650, 760);

      for (let i = 0; i < 155; i++) {
        const driftX = ((i * 179 - state.elapsedTime * (210 + (i % 4) * 35)) % 4200 + 4200) % 4200;
        const sx = -2550 + driftX;
        const sy = -620 + ((i * 83 + state.elapsedTime * (120 + (i % 5) * 18) + Math.sin(state.elapsedTime * 3 + i) * 14) % 620);
        const sz = 2 + (i % 3);
        ctx.fillStyle = `rgba(241, 245, 249, ${(0.45 + (i % 3) * 0.16) * wInt})`;
        ctx.beginPath();
        ctx.arc(sx, sy, sz * 0.65, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  private drawShelterBots(ctx: CanvasRenderingContext2D, state: GameState): void {
    const bots = state.shelter.bots ?? [];
    const hubLvl = Math.max(1, Math.min(4, state.shelter.botHubLevel ?? 1));
    const botImg = this.assets.getImage('sprite_bot');
    for (const bot of bots) {
      const bx = bot.x;
      const by = bot.y;
      const bob = Math.sin(bot.animPhase ?? 0) * 1.5;
      const bodyHalf = 9 + hubLvl * 1.5;
      const bodyH = 17 + hubLvl * 2;
      const facing: 1 | -1 = bot.targetX >= bx ? 1 : -1;

      ctx.save();
      if (botImg) {
        const bw = 38 + hubLvl * 3;
        const bh = 38 + hubLvl * 3;
        this.drawEntitySprite(ctx, botImg, bx, by, bw, bh, facing, { bobY: bob });
        if (hubLvl >= 4) {
          ctx.fillStyle = '#facc15';
          ctx.fillRect(bx - 2, by - bh - 6 + bob, 4, 7);
        }
      } else {
        // Tracked base (expands with botHubLevel 1..4)
        const trackHalf = 12 + hubLvl * 1.5;
        ctx.fillStyle = hubLvl >= 4 ? '#0f172a' : '#1e293b';
        ctx.fillRect(bx - trackHalf, by - 10, trackHalf * 2, 10);
        ctx.fillStyle = hubLvl >= 3 ? '#38bdf8' : '#475569';
        for (const wx of [-trackHalf + 4, 0, trackHalf - 4]) {
          ctx.beginPath();
          ctx.arc(bx + wx, by - 4, 3.5, 0, Math.PI * 2);
          ctx.fill();
        }

        // Armored bot body & dome visor evolving per botHubLevel
        ctx.fillStyle = hubLvl >= 4 ? '#1e293b' : hubLvl === 3 ? '#273549' : '#334155';
        ctx.fillRect(bx - bodyHalf, by - 10 - bodyH + bob, bodyHalf * 2, bodyH);
        ctx.strokeStyle =
          bot.activity === 'digging'
            ? '#f59e0b'
            : hubLvl >= 4
              ? '#facc15'
              : hubLvl >= 2
                ? '#38bdf8'
                : '#94a3b8';
        ctx.lineWidth = hubLvl >= 3 ? 2 : 1.5;
        ctx.strokeRect(bx - bodyHalf, by - 10 - bodyH + bob, bodyHalf * 2, bodyH);

        if (hubLvl >= 2) {
          ctx.fillStyle = hubLvl >= 4 ? '#facc15' : '#38bdf8';
          ctx.fillRect(bx - bodyHalf + 2, by - 14 + bob, bodyHalf * 2 - 4, 3);
        }
        if (hubLvl >= 4) {
          // Golden master antenna crown on Lv.4 apex bots
          ctx.fillStyle = '#facc15';
          ctx.fillRect(bx - 2, by - 18 - bodyH + bob, 4, 8);
        }

        // Headlight / Sensor eye
        ctx.fillStyle =
          bot.activity === 'digging'
            ? '#fbbf24'
            : bot.activity === 'maintaining'
              ? '#34d399'
              : hubLvl >= 4
                ? '#facc15'
                : '#38bdf8';
        ctx.beginPath();
        ctx.arc(bx, by - 21 + bob, 3.5 + hubLvl * 0.4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Working drill / welding spark effects
      if (bot.activity === 'digging') {
        const jiggle = Math.sin((bot.animPhase ?? 0) * 6) * 2.5;
        ctx.fillStyle = hubLvl >= 3 ? '#facc15' : '#94a3b8';
        ctx.beginPath();
        ctx.moveTo(bx + bodyHalf, by - 24 + bob);
        ctx.lineTo(bx + bodyHalf + 11 + hubLvl * 2 + jiggle, by - 18 + bob);
        ctx.lineTo(bx + bodyHalf, by - 12 + bob);
        ctx.closePath();
        ctx.fill();
        if (Math.sin(state.elapsedTime * 28) > 0) {
          ctx.fillStyle = '#fde047';
          ctx.fillRect(bx + bodyHalf + 12 + jiggle, by - 22 + bob, 4, 4);
          ctx.fillRect(bx + bodyHalf + 8 - jiggle, by - 14 + bob, 3, 3);
        }
      } else if (bot.activity === 'maintaining') {
        ctx.strokeStyle = '#34d399';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(bx + bodyHalf, by - 20 + bob);
        ctx.lineTo(bx + bodyHalf + 10, by - 32 + Math.sin(state.elapsedTime * 18) * 4);
        ctx.stroke();
      }

      // Label
      ctx.fillStyle = hubLvl >= 4 ? '#fef08a' : '#fde68a';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`[Lv.${hubLvl}] ${bot.taskText || bot.name}`, bx, by - 38 - hubLvl + bob);
      ctx.restore();
    }
  }

  private drawPlannerOverlay(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    overlay: PlannerOverlayState,
  ): void {
    if (overlay.tool === 'none') return;

    const activeCols = getActiveRockCols(state);
    const activeFloors = getActiveUndergroundFloors(state);
    const toCell = (w: { x: number; y: number }): { fIdx: number; col: number } | null => {
      const col = Math.floor(w.x / WORLD.ROCK_CELL_W);
      if (col < 0 || col >= activeCols) return null;
      const fIdx = activeFloors.findIndex((f) => {
        const yB = WORLD.FLOOR_Y[f];
        return w.y >= yB - WORLD.FLOOR_HEIGHT && w.y <= yB;
      });
      if (fIdx < 0) return null;
      return { fIdx, col };
    };

    ctx.save();
    if (overlay.hoverWorld) {
      const hc = toCell(overlay.hoverWorld);
      if (hc) {
        const floor = activeFloors[hc.fIdx];
        const yTop = WORLD.FLOOR_Y[floor] - WORLD.FLOOR_HEIGHT;
        ctx.strokeStyle = overlay.tool === 'dig' ? 'rgba(251, 191, 36, 0.85)' : 'rgba(52, 211, 153, 0.85)';
        ctx.lineWidth = 2;
        ctx.strokeRect(hc.col * WORLD.ROCK_CELL_W + 2, yTop + 2, WORLD.ROCK_CELL_W - 4, WORLD.FLOOR_HEIGHT - 4);
      }
    }

    if (overlay.dragStart && overlay.dragCur) {
      const cA = toCell(overlay.dragStart);
      const cB = toCell(overlay.dragCur);
      if (cA && cB) {
        const fMin = overlay.tool === 'zone' ? cA.fIdx : Math.min(cA.fIdx, cB.fIdx);
        const fMax = overlay.tool === 'zone' ? cA.fIdx : Math.max(cA.fIdx, cB.fIdx);
        const colMin = Math.min(cA.col, cB.col);
        const colMax = Math.max(cA.col, cB.col);
        const span = colMax - colMin + 1;
        const rx = colMin * WORLD.ROCK_CELL_W;
        const rw = span * WORLD.ROCK_CELL_W;
        const ryTop = WORLD.FLOOR_Y[activeFloors[fMin]] - WORLD.FLOOR_HEIGHT;
        const ryBot = WORLD.FLOOR_Y[activeFloors[fMax]];
        const rh = ryBot - ryTop;

        let color = '#f59e0b';
        let label = `⛏ 框选掘进 ${span * (fMax - fMin + 1)} 块岩层`;
        if (overlay.tool === 'zone') {
          const floor = activeFloors[fMin];
          const hitsElev = colMin <= WORLD.ELEVATOR_COL && colMax >= WORLD.ELEVATOR_COL;
          let allDug = true;
          for (let c = colMin; c <= colMax; c++) {
            const cell = (state.shelter.rockGrid ?? []).find((rc) => rc.floor === floor && rc.col === c);
            if (!cell || cell.state !== 'dug') {
              allDug = false;
              break;
            }
          }
          const overlapsBuilt = state.shelter.slots.some((s) => {
            if (s.floor !== floor || !s.room) return false;
            const r = getSlotColRange(s);
            return !(colMax < r.start || colMin > r.end);
          });
          const valid = allDug && span >= 1 && span <= 4 && !hitsElev && !overlapsBuilt;
          color = valid ? '#34d399' : '#ef4444';
          const effStr = span === 1 ? '-15%' : span === 2 ? '基准' : span === 3 ? '+20%' : span === 4 ? '+40%' : '超上限';
          label = valid
            ? `📐 ${floor} 第${colMin + 1}-${colMax + 1}格 · ${span * 80}㎡ (效率${effStr})`
            : hitsElev
              ? '❌ 不可覆盖电梯井'
              : span > 4
                ? '❌ 单房间最多 4 格'
                : '❌ 需先挖空岩层且不重叠已建房间';
        }

        ctx.fillStyle = color === '#ef4444' ? 'rgba(239, 68, 68, 0.2)' : color === '#34d399' ? 'rgba(52, 211, 153, 0.22)' : 'rgba(245, 158, 11, 0.24)';
        ctx.fillRect(rx, ryTop, rw, rh);
        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        ctx.strokeRect(rx, ryTop, rw, rh);

        ctx.fillStyle = color;
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(label, rx + rw * 0.5, ryTop - 8);
      }
    }
    ctx.restore();
  }

  private drawScreenOverlays(ctx: CanvasRenderingContext2D, state: GameState): void {
    const orbitalFlash = state.shelter.superweapons?.orbitalFlashTimer ?? 0;
    if (orbitalFlash > 0.02) {
      const oa = Math.min(0.32, orbitalFlash * 0.28);
      ctx.fillStyle = `rgba(56, 189, 248, ${oa.toFixed(3)})`;
      ctx.fillRect(0, 0, this.viewW, this.viewH);
    }
    const weather = state.weather;
    const flash = weather?.lightningFlash ?? 0;
    if (flash > 0.05) {
      const a = flash * (state.player.x < 0 ? 0.24 : 0.08);
      ctx.fillStyle = `rgba(224, 242, 254, ${a.toFixed(3)})`;
      ctx.fillRect(0, 0, this.viewW, this.viewH);
    }
    if (state.player.x < 0 && weather?.kind === 'blizzard' && weather.intensity > 0.2) {
      const frost = ctx.createRadialGradient(
        this.viewW * 0.5,
        this.viewH * 0.5,
        this.viewW * 0.3,
        this.viewW * 0.5,
        this.viewH * 0.5,
        this.viewW * 0.68,
      );
      frost.addColorStop(0, 'rgba(0,0,0,0)');
      frost.addColorStop(1, `rgba(186, 230, 253, ${(0.22 * weather.intensity).toFixed(2)})`);
      ctx.fillStyle = frost;
      ctx.fillRect(0, 0, this.viewW, this.viewH);
    }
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

  private drawHoverHighlight(ctx: CanvasRenderingContext2D, target: WorldHitResult): void {
    const { x, y, w, h } = target.box;
    ctx.save();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.92)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(x, y, w, h);
    ctx.setLineDash([]);

    const label = `🖱 点击查看/配置 · ${target.label}`;
    ctx.font = 'bold 11px sans-serif';
    const textW = Math.min(280, ctx.measureText(label).width + 16);
    const pillX = x + w * 0.5 - textW * 0.5;
    const pillY = y - 24;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.fillRect(pillX, pillY, textW, 20);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.78)';
    ctx.lineWidth = 1;
    ctx.strokeRect(pillX, pillY, textW, 20);
    ctx.fillStyle = '#e0f2fe';
    ctx.textAlign = 'center';
    ctx.fillText(label, x + w * 0.5, pillY + 14);
    ctx.restore();
  }
}
