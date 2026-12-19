import { WORLD } from '../core/constants';
import type { GameState, Zombie, ZombieTier } from '../core/types';
import {
  computeWalkCyclePose,
  computeZombieAttackPose,
  drawWeaponModel,
  solveTwoBoneIK,
  type FallingCorpse,
  type PlayerRenderResult,
} from './characterRig';

export type PuppetSpriteId =
  | 'sprite_player'
  | 'sprite_zombie_white'
  | 'sprite_zombie_green'
  | 'sprite_zombie_runner'
  | 'sprite_zombie_heavy';

export interface RectSpec {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CropBounds {
  minX?: number;
  maxX?: number;
  minY?: number;
  maxY?: number;
}

export interface BoneSliceSpec {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  width: number;
  padStart: number;
  padEnd: number;
  widthShift?: number; // shift lateral crop window along perpendicular (+right/-left of bone axis)
  srcCrop?: CropBounds;
}

export interface PuppetAtlasSpec {
  tierScale: number;
  bootSoleExtraPx: number;
  head: {
    rect: RectSpec;
    neckX: number;
    neckY: number;
  };
  torso: {
    rect: RectSpec;
    hipX: number;
    hipY: number;
    shoulderDx: number;
    shoulderDy: number;
    neckDx: number;
    neckDy: number;
    armEraseRect?: RectSpec;
  };
  upperArm: BoneSliceSpec;
  forearm: BoneSliceSpec;
  thigh: BoneSliceSpec;
  shinBoot: BoneSliceSpec;
}

export const PUPPET_SPECS: Record<PuppetSpriteId, PuppetAtlasSpec> = {
  sprite_player: {
    tierScale: 1.0,
    bootSoleExtraPx: 14,
    head: {
      rect: { x: 204, y: 14, w: 112, h: 98 },
      neckX: 262,
      neckY: 100,
    },
    torso: {
      rect: { x: 176, y: 84, w: 138, h: 202 },
      hipX: 256,
      hipY: 272,
      shoulderDx: 2,
      shoulderDy: -144,
      neckDx: 6,
      neckDy: -172,
      armEraseRect: { x: 230, y: 124, w: 56, h: 158 },
    },
    upperArm: {
      ax: 258,
      ay: 128,
      bx: 258,
      by: 206,
      width: 58,
      padStart: 16,
      padEnd: 14,
    },
    forearm: {
      ax: 258,
      ay: 204,
      bx: 272,
      by: 282,
      width: 52,
      padStart: 14,
      padEnd: 16,
    },
    thigh: {
      ax: 258,
      ay: 272,
      bx: 254,
      by: 384,
      width: 72,
      padStart: 18,
      padEnd: 16,
    },
    shinBoot: {
      ax: 252,
      ay: 382,
      bx: 254,
      by: 486,
      width: 122,
      widthShift: 16,
      padStart: 16,
      padEnd: 18,
    },
  },

  sprite_zombie_white: {
    tierScale: 1.0,
    bootSoleExtraPx: 14,
    head: {
      rect: { x: 210, y: 12, w: 72, h: 90 },
      neckX: 244,
      neckY: 92,
    },
    torso: {
      rect: { x: 176, y: 78, w: 104, h: 192 },
      hipX: 234,
      hipY: 256,
      shoulderDx: 16,
      shoulderDy: -124,
      neckDx: 10,
      neckDy: -164,
    },
    upperArm: {
      ax: 254,
      ay: 134,
      bx: 312,
      by: 164,
      width: 54,
      padStart: 16,
      padEnd: 14,
      srcCrop: { minX: 242, minY: 110, maxY: 208 },
    },
    forearm: {
      ax: 310,
      ay: 164,
      bx: 380,
      by: 174,
      width: 48,
      padStart: 14,
      padEnd: 14,
      srcCrop: { minX: 296, minY: 136, maxY: 212 },
    },
    thigh: {
      ax: 258,
      ay: 256,
      bx: 260,
      by: 366,
      width: 62,
      padStart: 16,
      padEnd: 14,
      srcCrop: { minX: 236, maxX: 294 },
    },
    shinBoot: {
      ax: 256,
      ay: 364,
      bx: 256,
      by: 472,
      width: 118,
      widthShift: 14,
      padStart: 14,
      padEnd: 18,
      srcCrop: { minX: 234, maxX: 308 },
    },
  },

  sprite_zombie_green: {
    tierScale: 1.06,
    bootSoleExtraPx: 14,
    head: {
      rect: { x: 232, y: 10, w: 94, h: 96 },
      neckX: 274,
      neckY: 94,
    },
    torso: {
      rect: { x: 220, y: 76, w: 108, h: 208 },
      hipX: 268,
      hipY: 270,
      shoulderDx: -16,
      shoulderDy: -148,
      neckDx: 6,
      neckDy: -176,
      armEraseRect: { x: 220, y: 102, w: 36, h: 174 },
    },
    upperArm: {
      ax: 212,
      ay: 104,
      bx: 210,
      by: 210,
      width: 82,
      padStart: 18,
      padEnd: 14,
      srcCrop: { maxX: 254 },
    },
    forearm: {
      ax: 210,
      ay: 208,
      bx: 222,
      by: 320,
      width: 78,
      padStart: 14,
      padEnd: 16,
      srcCrop: { maxX: 258 },
    },
    thigh: {
      ax: 252,
      ay: 270,
      bx: 246,
      by: 388,
      width: 84,
      padStart: 18,
      padEnd: 16,
      srcCrop: { minX: 204, maxX: 294 },
    },
    shinBoot: {
      ax: 238,
      ay: 386,
      bx: 242,
      by: 492,
      width: 120,
      widthShift: 14,
      padStart: 16,
      padEnd: 20,
      srcCrop: { minX: 194, maxX: 294 },
    },
  },

  sprite_zombie_runner: {
    tierScale: 0.94,
    bootSoleExtraPx: 14,
    head: {
      rect: { x: 264, y: 6, w: 90, h: 98 },
      neckX: 296,
      neckY: 88,
    },
    torso: {
      rect: { x: 178, y: 58, w: 120, h: 194 },
      hipX: 236,
      hipY: 236,
      shoulderDx: 28,
      shoulderDy: -136,
      neckDx: 58,
      neckDy: -150,
      armEraseRect: { x: 254, y: 96, w: 40, h: 100 },
    },
    upperArm: {
      ax: 264,
      ay: 98,
      bx: 272,
      by: 186,
      width: 52,
      padStart: 16,
      padEnd: 14,
      srcCrop: { minX: 238, maxX: 306 },
    },
    forearm: {
      ax: 272,
      ay: 184,
      bx: 294,
      by: 270,
      width: 48,
      padStart: 14,
      padEnd: 16,
      srcCrop: { minX: 248, maxX: 312 },
    },
    thigh: {
      ax: 244,
      ay: 236,
      bx: 254,
      by: 358,
      width: 78,
      padStart: 18,
      padEnd: 16,
      srcCrop: { minX: 206, maxX: 298 },
    },
    shinBoot: {
      ax: 244,
      ay: 356,
      bx: 240,
      by: 484,
      width: 124,
      widthShift: 14,
      padStart: 16,
      padEnd: 20,
      srcCrop: { minX: 188, maxX: 304 },
    },
  },

  sprite_zombie_heavy: {
    tierScale: 1.22,
    bootSoleExtraPx: 14,
    head: {
      rect: { x: 204, y: 8, w: 118, h: 88 },
      neckX: 262,
      neckY: 82,
    },
    torso: {
      rect: { x: 188, y: 54, w: 164, h: 216 },
      hipX: 268,
      hipY: 260,
      shoulderDx: -24,
      shoulderDy: -158,
      neckDx: -6,
      neckDy: -178,
      armEraseRect: { x: 188, y: 88, w: 66, h: 174 },
    },
    upperArm: {
      ax: 210,
      ay: 94,
      bx: 214,
      by: 202,
      width: 102,
      padStart: 20,
      padEnd: 16,
      srcCrop: { maxX: 258 },
    },
    forearm: {
      ax: 214,
      ay: 200,
      bx: 230,
      by: 322,
      width: 88,
      padStart: 16,
      padEnd: 18,
      srcCrop: { maxX: 264 },
    },
    thigh: {
      ax: 262,
      ay: 260,
      bx: 256,
      by: 378,
      width: 96,
      padStart: 18,
      padEnd: 16,
      srcCrop: { minX: 204, maxX: 312 },
    },
    shinBoot: {
      ax: 246,
      ay: 376,
      bx: 252,
      by: 488,
      width: 124,
      widthShift: 14,
      padStart: 16,
      padEnd: 18,
      srcCrop: { minX: 194, maxX: 312 },
    },
  },
};

export function computeBoneAlignAngle(ax: number, ay: number, bx: number, by: number): number {
  return Math.atan2(by - ay, bx - ax);
}

/**
 * Ensures impact slash arcs when slamming closed gates stay visually outside the blast door
 * instead of clipping into the shelter interior.
 */
export function clampGateSlashX(rawX: number, isAtOuterGate: boolean, isAtIsoGate: boolean): number {
  if (isAtOuterGate) return Math.min(-8, rawX);
  if (isAtIsoGate) return Math.min(WORLD.ISOLATION_GATE_X - 8, rawX);
  return rawX;
}

interface AlignedBonePart {
  canvas: HTMLCanvasElement;
  anchorX: number;
  anchorY: number;
  boneLen: number;
}

interface AnchoredPart {
  canvas: HTMLCanvasElement;
  anchorX: number;
  anchorY: number;
}

interface CachedPuppetParts {
  head: AnchoredPart;
  torso: AnchoredPart;
  upperArm: AlignedBonePart;
  forearm: AlignedBonePart;
  thigh: AlignedBonePart;
  shinBoot: AlignedBonePart;
  backUpperArm: AlignedBonePart;
  backForearm: AlignedBonePart;
  backThigh: AlignedBonePart;
  backShinBoot: AlignedBonePart;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function sliceHead(img: HTMLImageElement, spec: PuppetAtlasSpec['head']): AnchoredPart {
  const { x, y, w, h } = spec.rect;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.drawImage(img, x, y, w, h, 0, 0, w, h);
  return {
    canvas: c,
    anchorX: spec.neckX - x,
    anchorY: spec.neckY - y,
  };
}

function sliceTorso(img: HTMLImageElement, spec: PuppetAtlasSpec['torso']): AnchoredPart {
  const { x, y, w, h } = spec.rect;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.drawImage(img, x, y, w, h, 0, 0, w, h);

  // Seamlessly paint over hanging foreground arm strip while preserving original torso alpha contour
  if (spec.armEraseRect) {
    const imgData = g.getImageData(0, 0, w, h);
    const data = imgData.data;
    const ex0 = Math.max(0, spec.armEraseRect.x - x);
    const ex1 = Math.min(w - 1, ex0 + spec.armEraseRect.w);
    const ey0 = Math.max(0, spec.armEraseRect.y - y);
    const ey1 = Math.min(h - 1, ey0 + spec.armEraseRect.h);

    for (let ry = ey0; ry <= ey1; ry++) {
      // Find valid reference columns on left & right of the erased arm zone
      let leftCol = -1;
      for (let lx = ex0 - 1; lx >= 0; lx--) {
        if (data[(ry * w + lx) * 4 + 3] > 60) {
          leftCol = lx;
          break;
        }
      }
      let rightCol = -1;
      for (let rx = ex1 + 1; rx < w; rx++) {
        if (data[(ry * w + rx) * 4 + 3] > 60) {
          rightCol = rx;
          break;
        }
      }
      if (leftCol < 0 && rightCol < 0) continue;

      for (let cx = ex0; cx <= ex1; cx++) {
        const idx = (ry * w + cx) * 4;
        if (data[idx + 3] < 25) continue;

        let sr: number;
        let sg: number;
        let sb: number;
        if (leftCol >= 0 && rightCol >= 0) {
          const t = (cx - leftCol) / Math.max(1, rightCol - leftCol);
          const lIdx = (ry * w + leftCol) * 4;
          const rIdx = (ry * w + rightCol) * 4;
          sr = Math.round(data[lIdx] * (1 - t) + data[rIdx] * t);
          sg = Math.round(data[lIdx + 1] * (1 - t) + data[rIdx + 1] * t);
          sb = Math.round(data[lIdx + 2] * (1 - t) + data[rIdx + 2] * t);
        } else {
          const refCol = rightCol >= 0 ? rightCol : leftCol;
          const rIdx = (ry * w + refCol) * 4;
          sr = Math.max(16, data[rIdx] - 8);
          sg = Math.max(16, data[rIdx + 1] - 8);
          sb = Math.max(18, data[rIdx + 2] - 8);
        }
        data[idx] = sr;
        data[idx + 1] = sg;
        data[idx + 2] = sb;
      }
    }
    g.putImageData(imgData, 0, 0);
  }

  return {
    canvas: c,
    anchorX: spec.hipX - x,
    anchorY: spec.hipY - y,
  };
}

function sliceBoneSegment(img: HTMLImageElement, bone: BoneSliceSpec): AlignedBonePart {
  const boneLen = Math.hypot(bone.bx - bone.ax, bone.by - bone.ay);
  const angle = computeBoneAlignAngle(bone.ax, bone.ay, bone.bx, bone.by);

  // Optionally isolate single limb from source sprite before rotating into bone frame
  let srcCanvas: HTMLCanvasElement | HTMLImageElement = img;
  if (bone.srcCrop) {
    const sc = document.createElement('canvas');
    sc.width = img.width || 512;
    sc.height = img.height || 512;
    const sg = sc.getContext('2d')!;
    const minX = bone.srcCrop.minX ?? 0;
    const maxX = bone.srcCrop.maxX ?? sc.width;
    const minY = bone.srcCrop.minY ?? 0;
    const maxY = bone.srcCrop.maxY ?? sc.height;
    sg.drawImage(img, minX, minY, maxX - minX, maxY - minY, minX, minY, maxX - minX, maxY - minY);
    srcCanvas = sc;
  }

  const outW = Math.ceil(bone.padStart + boneLen + bone.padEnd);
  const outH = Math.ceil(bone.width);
  const c = document.createElement('canvas');
  c.width = outW;
  c.height = outH;
  const g = c.getContext('2d')!;

  const anchorX = bone.padStart;
  const anchorY = outH * 0.5 + (bone.widthShift ?? 0);

  g.save();
  // Clip with smooth rounded bone capsule so joint overlap stays soft and clean
  g.beginPath();
  g.roundRect(0, 0, outW, outH, Math.min(outH * 0.45, Math.max(12, bone.padStart)));
  g.clip();

  // Transform source sprite so (ax, ay) sits at (anchorX, anchorY) and (bx, by) sits at (anchorX + boneLen, anchorY)
  g.translate(anchorX, anchorY);
  g.rotate(-angle);
  g.translate(-bone.ax, -bone.ay);
  g.drawImage(srcCanvas, 0, 0);
  g.restore();

  return {
    canvas: c,
    anchorX,
    anchorY,
    boneLen,
  };
}

function darkenBonePart(part: AlignedBonePart, shadeAlpha = 0.34): AlignedBonePart {
  const c = document.createElement('canvas');
  c.width = part.canvas.width;
  c.height = part.canvas.height;
  const g = c.getContext('2d')!;
  g.drawImage(part.canvas, 0, 0);
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = `rgba(6, 10, 18, ${shadeAlpha})`;
  g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = 'source-over';
  return {
    canvas: c,
    anchorX: part.anchorX,
    anchorY: part.anchorY,
    boneLen: part.boneLen,
  };
}

export class SpritePuppetCache {
  private cache = new Map<string, CachedPuppetParts>();

  getParts(id: PuppetSpriteId, img: HTMLImageElement): CachedPuppetParts | null {
    if (typeof document === 'undefined' || !img.complete || img.naturalWidth === 0) {
      return null;
    }
    const existing = this.cache.get(id);
    if (existing) return existing;

    const spec = PUPPET_SPECS[id];
    const upperArm = sliceBoneSegment(img, spec.upperArm);
    const forearm = sliceBoneSegment(img, spec.forearm);
    const thigh = sliceBoneSegment(img, spec.thigh);
    const shinBoot = sliceBoneSegment(img, spec.shinBoot);

    const built: CachedPuppetParts = {
      head: sliceHead(img, spec.head),
      torso: sliceTorso(img, spec.torso),
      upperArm,
      forearm,
      thigh,
      shinBoot,
      backUpperArm: darkenBonePart(upperArm, 0.38),
      backForearm: darkenBonePart(forearm, 0.38),
      backThigh: darkenBonePart(thigh, 0.34),
      backShinBoot: darkenBonePart(shinBoot, 0.34),
    };
    this.cache.set(id, built);
    return built;
  }
}

function drawBonePart(
  ctx: CanvasRenderingContext2D,
  part: AlignedBonePart,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  displayScale: number,
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const dist = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx);
  const lenScale = clamp(dist / Math.max(4, part.boneLen * displayScale), 0.72, 1.28);

  ctx.save();
  ctx.translate(x1, y1);
  ctx.rotate(angle);
  ctx.scale(displayScale * lenScale, displayScale);
  ctx.drawImage(part.canvas, -part.anchorX, -part.anchorY);
  ctx.restore();
}

function drawAnchoredPart(
  ctx: CanvasRenderingContext2D,
  part: AnchoredPart,
  worldX: number,
  worldY: number,
  angle: number,
  displayScale: number,
): void {
  ctx.save();
  ctx.translate(worldX, worldY);
  ctx.rotate(angle);
  ctx.scale(displayScale, displayScale);
  ctx.drawImage(part.canvas, -part.anchorX, -part.anchorY);
  ctx.restore();
}

export function drawPuppetPlayer(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  img: HTMLImageElement,
  cache: SpritePuppetCache,
): PlayerRenderResult | null {
  const parts = cache.getParts('sprite_player', img);
  if (!parts) return null;

  const spec = PUPPET_SPECS.sprite_player;
  const displayScale = (90 * spec.tierScale) / 512;
  const p = state.player;
  const speed = Math.abs(p.vx);
  const speedRatio = clamp(speed / 230, 0, 1.25);
  const phase = p.animPhase ?? state.elapsedTime * 2.2;
  const recoilRatio = clamp((p.recoilTimer ?? 0) / 0.14, 0, 1);
  const shoveRatio = clamp((p.shoveAnimTimer ?? 0) / 0.25, 0, 1);
  const hurtRatio = clamp((p.hurtTimer ?? 0) / 0.35, 0, 1);
  const isLooting = state.lootNodes.some((n) => n.progress > 0 && !n.lootedThisWindow);
  const isBackward = speed > 15 && Math.sign(p.vx) !== p.facing;

  const walk = computeWalkCyclePose(phase, speedRatio, isBackward, isLooting);
  const shoveLunge = Math.sin(shoveRatio * Math.PI) * 12;
  const hurtKnock = hurtRatio * 6;
  const lungeOffset = p.facing * (shoveLunge - hurtKnock);

  const torsoLean =
    walk.torsoLean +
    Math.sin(shoveRatio * Math.PI) * 0.22 -
    recoilRatio * 0.08 -
    hurtRatio * 0.18;

  const px = p.x + lungeOffset;
  const py = p.y;
  const soleLift = spec.bootSoleExtraPx * displayScale;

  // Ground shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
  ctx.beginPath();
  ctx.ellipse(px, py + 1.5, 20, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();

  const localAim = Math.atan2(Math.sin(p.aimAngle), Math.cos(p.aimAngle) * p.facing);
  const kickAngle = localAim - recoilRatio * 0.14;

  const hipX = walk.pelvisX;
  const hipY = walk.pelvisY;
  const cosL = Math.cos(torsoLean);
  const sinL = Math.sin(torsoLean);
  const rotTorso = (dx: number, dy: number) => ({
    x: hipX + dx * cosL - dy * sinL,
    y: hipY + dx * sinL + dy * cosL,
  });

  const shoulderPos = rotTorso(spec.torso.shoulderDx * displayScale, spec.torso.shoulderDy * displayScale);
  const neckPos = rotTorso(spec.torso.neckDx * displayScale, spec.torso.neckDy * displayScale);

  const thighLen = parts.thigh.boneLen * displayScale;
  const shinLen = parts.shinBoot.boneLen * displayScale;
  const leftLeg = solveTwoBoneIK(
    hipX - 1.5,
    hipY,
    walk.leftFoot.x,
    walk.leftFoot.y - soleLift,
    thighLen,
    shinLen,
    1,
  );
  const rightLeg = solveTwoBoneIK(
    hipX + 1.5,
    hipY,
    walk.rightFoot.x,
    walk.rightFoot.y - soleLift,
    thighLen,
    shinLen,
    1,
  );

  // Weapon pivot & 2-bone IK hand positions
  const gunPivotX =
    shoulderPos.x +
    (shoveRatio > 0.1 ? shoveRatio * 13 : 5) -
    Math.cos(kickAngle) * recoilRatio * 5;
  const gunPivotY =
    shoulderPos.y +
    2 +
    (isLooting ? 6 : 0) -
    Math.sin(kickAngle) * recoilRatio * 5;
  const effectiveGunAngle =
    p.reloadTimer > 0
      ? -0.35
      : shoveRatio > 0.1
        ? -0.15
        : isLooting
          ? 0.42
          : kickAngle;

  const gunSpec =
    p.weapon === 'pistol'
      ? { gripX: 0, gripY: 3, foreX: 3.5, foreY: 2.5, barrelLen: 16 }
      : p.weapon === 'crossbow'
        ? { gripX: -1, gripY: 2.5, foreX: 11, foreY: 1.5, barrelLen: 23 }
        : p.weapon === 'shotgun'
          ? { gripX: -2, gripY: 2, foreX: 13, foreY: 2, barrelLen: 24 }
          : { gripX: -1, gripY: 2.5, foreX: 14, foreY: 2, barrelLen: 27 };

  const cosG = Math.cos(effectiveGunAngle);
  const sinG = Math.sin(effectiveGunAngle);
  const gripTargetX = gunPivotX + gunSpec.gripX * cosG - gunSpec.gripY * sinG;
  const gripTargetY = gunPivotY + gunSpec.gripX * sinG + gunSpec.gripY * cosG;

  let foreTargetX = gunPivotX + gunSpec.foreX * cosG - gunSpec.foreY * sinG;
  let foreTargetY = gunPivotY + gunSpec.foreX * sinG + gunSpec.foreY * cosG;
  if (p.reloadTimer > 0) {
    const reloadWave = Math.sin(p.reloadTimer * 7);
    foreTargetX = hipX + 6 + Math.max(0, reloadWave) * 4;
    foreTargetY = shoulderPos.y + 12 - Math.max(0, reloadWave) * 8;
  } else if (shoveRatio > 0.15) {
    foreTargetX = shoulderPos.x + 20 + shoveRatio * 6;
    foreTargetY = shoulderPos.y + 2;
  }

  const upperLen = parts.upperArm.boneLen * displayScale;
  const foreLen = parts.forearm.boneLen * displayScale;
  const backArm = solveTwoBoneIK(
    shoulderPos.x + 2,
    shoulderPos.y,
    foreTargetX,
    foreTargetY,
    upperLen,
    foreLen,
    -1,
  );
  const frontArm = solveTwoBoneIK(
    shoulderPos.x,
    shoulderPos.y,
    gripTargetX,
    gripTargetY,
    upperLen,
    foreLen,
    -1,
  );

  const localMuzzleX = gunPivotX + cosG * gunSpec.barrelLen;
  const localMuzzleY = gunPivotY + sinG * gunSpec.barrelLen - 1.5 * cosG;
  const muzzleX = px + localMuzzleX * p.facing;
  const muzzleY = py + localMuzzleY;

  ctx.save();
  ctx.translate(px, py);
  ctx.scale(p.facing, 1);

  // 1. Far-side arm & leg (painted back sprites darkened)
  drawBonePart(ctx, parts.backUpperArm, shoulderPos.x + 2, shoulderPos.y, backArm.midX, backArm.midY, displayScale);
  drawBonePart(ctx, parts.backForearm, backArm.midX, backArm.midY, backArm.endX, backArm.endY, displayScale);
  drawBonePart(ctx, parts.backThigh, hipX - 1.5, hipY, leftLeg.midX, leftLeg.midY, displayScale);
  drawBonePart(ctx, parts.backShinBoot, leftLeg.midX, leftLeg.midY, leftLeg.endX, leftLeg.endY, displayScale);

  // 2. Original painted torso + tactical backpack
  drawAnchoredPart(ctx, parts.torso, hipX, hipY, torsoLean, displayScale);

  // 3. Original painted helmeted head + NVG visor
  drawAnchoredPart(
    ctx,
    parts.head,
    neckPos.x,
    neckPos.y + walk.headBob * 0.35,
    torsoLean * 0.55 + clamp(localAim * 0.3, -0.32, 0.32),
    displayScale,
  );

  // 4. Front painted leg + combat boot planted flat on ground
  drawBonePart(ctx, parts.thigh, hipX + 1.5, hipY, rightLeg.midX, rightLeg.midY, displayScale);
  drawBonePart(ctx, parts.shinBoot, rightLeg.midX, rightLeg.midY, rightLeg.endX, rightLeg.endY, displayScale);

  // 5. Equipped weapon
  ctx.save();
  ctx.translate(gunPivotX, gunPivotY);
  ctx.rotate(effectiveGunAngle);
  drawWeaponModel(ctx, p.weapon, recoilRatio);
  ctx.restore();

  // 6. Front painted trigger arm
  drawBonePart(ctx, parts.upperArm, shoulderPos.x, shoulderPos.y, frontArm.midX, frontArm.midY, displayScale);
  drawBonePart(ctx, parts.forearm, frontArm.midX, frontArm.midY, frontArm.endX, frontArm.endY, displayScale);

  if (hurtRatio > 0.05) {
    ctx.strokeStyle = `rgba(239, 68, 68, ${hurtRatio * 0.85})`;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.ellipse(0, -42, 24, 42, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  // Melee shove arc
  if (shoveRatio > 0.15) {
    ctx.save();
    ctx.strokeStyle = `rgba(186, 230, 253, ${shoveRatio * 0.92})`;
    ctx.lineWidth = 4;
    const arcAngle = p.facing > 0 ? 0 : Math.PI;
    ctx.beginPath();
    ctx.arc(px + p.facing * 22, py - 42, 28 + (1 - shoveRatio) * 18, arcAngle - 0.8, arcAngle + 0.8);
    ctx.stroke();
    ctx.restore();
  }

  // Muzzle flash
  if (recoilRatio > 0.5) {
    ctx.save();
    ctx.translate(muzzleX, muzzleY);
    ctx.rotate(p.aimAngle);
    ctx.fillStyle =
      p.weapon === 'railgun' ? '#e879f9' : p.weapon === 'pulse' ? '#38bdf8' : '#fef08a';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(15 * recoilRatio, -5);
    ctx.lineTo(10 * recoilRatio, 0);
    ctx.lineTo(15 * recoilRatio, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  if (p.reloadTimer > 0) {
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(px, py - 94, 9, -Math.PI * 0.5, -Math.PI * 0.5 + (1 - Math.min(1, p.reloadTimer / 1.5)) * Math.PI * 2);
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

  return { muzzleX, muzzleY, barrelAngle: p.aimAngle };
}

export function getZombieSpriteId(tier: ZombieTier): PuppetSpriteId {
  if (tier === 'white') return 'sprite_zombie_white';
  if (tier === 'green') return 'sprite_zombie_green';
  if (tier === 'runner' || tier === 'howler') return 'sprite_zombie_runner';
  return 'sprite_zombie_heavy';
}

export function drawPuppetZombie(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  z: Zombie,
  img: HTMLImageElement,
  cache: SpritePuppetCache,
): boolean {
  const spriteId = getZombieSpriteId(z.tier);
  const parts = cache.getParts(spriteId, img);
  if (!parts) return false;

  const spec = PUPPET_SPECS[spriteId];
  const tierScale = spec.tierScale * (z.tier === 'boss' ? 1.48 : z.tier === 'howler' ? 1.04 : 1.0);
  const displayScale = (90 * tierScale) / 512;
  const face: 1 | -1 = z.vx !== 0 ? (z.vx >= 0 ? 1 : -1) : (z.x <= 0 ? 1 : -1);
  const stunned = state.elapsedTime < z.stunnedUntil;
  const isMoving = Math.abs(z.vx) > 2 && !stunned;
  const phase = z.animPhase ?? z.id * 1.37 + state.elapsedTime * 3.0;
  const atkDuration = z.attackKind === 'slam' ? 0.62 : 0.56;
  const atkTimer = z.attackAnimTimer ?? 0;
  const atkProgress = atkTimer > 0 ? clamp(1 - atkTimer / atkDuration, 0, 1) : 0;
  const hurtRatio = clamp((z.hurtTimer ?? 0) / 0.16, 0, 1);

  const outerClosed = !state.shelter.outerGateOpen && !state.shelter.outerGateBreached;
  const isoClosed = !state.shelter.isolationGateOpen;
  const atOuterGate = !isMoving && outerClosed && z.x >= -52 && z.x <= 0;
  const atIsoGate = !isMoving && isoClosed && z.x >= 308 && z.x <= 360;
  const isAtGate = atOuterGate || atIsoGate;

  const speedNorm = isMoving ? clamp(Math.abs(z.vx) / 110, 0.35, 1.25) : 0;
  const walk = computeWalkCyclePose(phase, speedNorm, false, false, z.tier);
  const atk = computeZombieAttackPose(
    z.attackKind ?? 'slam',
    atkProgress,
    face,
    isAtGate,
    state.elapsedTime,
    phase,
  );

  const torsoLean = stunned
    ? -0.22 + Math.sin(state.elapsedTime * 19) * 0.1
    : isMoving
      ? walk.torsoLean * 0.5 + atk.torsoLean * 0.55
      : atk.torsoLean;
  const leanFinal = torsoLean - hurtRatio * 0.22;

  const hipX = walk.pelvisX;
  const hipY = walk.pelvisY * tierScale;
  const cosL = Math.cos(leanFinal);
  const sinL = Math.sin(leanFinal);
  const rotTorso = (dx: number, dy: number) => ({
    x: hipX + dx * cosL - dy * sinL,
    y: hipY + dx * sinL + dy * cosL,
  });

  const shoulderPos = rotTorso(spec.torso.shoulderDx * displayScale, spec.torso.shoulderDy * displayScale);
  const neckPos = rotTorso(spec.torso.neckDx * displayScale, spec.torso.neckDy * displayScale);

  const soleLift = spec.bootSoleExtraPx * displayScale;
  const thighLen = parts.thigh.boneLen * displayScale;
  const shinLen = parts.shinBoot.boneLen * displayScale;
  const leftLeg = solveTwoBoneIK(
    hipX - 1.5,
    hipY,
    walk.leftFoot.x * tierScale,
    walk.leftFoot.y * tierScale - soleLift,
    thighLen,
    shinLen,
    1,
  );
  const rightLeg = solveTwoBoneIK(
    hipX + 1.5,
    hipY,
    walk.rightFoot.x * tierScale,
    walk.rightFoot.y * tierScale - soleLift,
    thighLen,
    shinLen,
    1,
  );

  const upperLen = parts.upperArm.boneLen * displayScale;
  const foreLen = parts.forearm.boneLen * displayScale;
  const backTargetX = shoulderPos.x + (stunned ? -7 : atk.backWristX) * tierScale;
  const backTargetY = shoulderPos.y + (stunned ? -11 : atk.backWristY) * tierScale;
  const frontTargetX = shoulderPos.x + (stunned ? -4 : atk.frontWristX) * tierScale;
  const frontTargetY = shoulderPos.y + (stunned ? -14 : atk.frontWristY) * tierScale;

  const backArm = solveTwoBoneIK(
    shoulderPos.x + 2,
    shoulderPos.y,
    backTargetX,
    backTargetY,
    upperLen,
    foreLen,
    -1,
  );
  const frontArm = solveTwoBoneIK(
    shoulderPos.x,
    shoulderPos.y,
    frontTargetX,
    frontTargetY,
    upperLen,
    foreLen,
    -1,
  );

  const zx = z.x - face * hurtRatio * 4;

  // Ground shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
  ctx.beginPath();
  ctx.ellipse(zx, z.y + 1.5, 19 * tierScale, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(zx, z.y);
  ctx.scale(face, 1);

  // 1. Far-side painted arm & leg
  drawBonePart(ctx, parts.backUpperArm, shoulderPos.x + 2, shoulderPos.y, backArm.midX, backArm.midY, displayScale);
  drawBonePart(ctx, parts.backForearm, backArm.midX, backArm.midY, backArm.endX, backArm.endY, displayScale);
  drawBonePart(ctx, parts.backThigh, hipX - 1.5, hipY, leftLeg.midX, leftLeg.midY, displayScale);
  drawBonePart(ctx, parts.backShinBoot, leftLeg.midX, leftLeg.midY, leftLeg.endX, leftLeg.endY, displayScale);

  // 2. Original painted zombie torso
  drawAnchoredPart(ctx, parts.torso, hipX, hipY, leanFinal, displayScale);

  // 3. Original painted zombie head (pitches back on roar / lunges on bite)
  drawAnchoredPart(
    ctx,
    parts.head,
    neckPos.x,
    neckPos.y,
    leanFinal * 0.6 + atk.headPitch,
    displayScale,
  );

  // 4. Front painted leg + boot planted on ground
  drawBonePart(ctx, parts.thigh, hipX + 1.5, hipY, rightLeg.midX, rightLeg.midY, displayScale);
  drawBonePart(ctx, parts.shinBoot, rightLeg.midX, rightLeg.midY, rightLeg.endX, rightLeg.endY, displayScale);

  // 5. Front painted arm lifting high & slamming forward
  drawBonePart(ctx, parts.upperArm, shoulderPos.x, shoulderPos.y, frontArm.midX, frontArm.midY, displayScale);
  drawBonePart(ctx, parts.forearm, frontArm.midX, frontArm.midY, frontArm.endX, frontArm.endY, displayScale);

  if (z.tier === 'acid') {
    ctx.fillStyle = 'rgba(190, 242, 100, 0.72)';
    const drip = (state.elapsedTime * 18) % 14;
    ctx.beginPath();
    ctx.arc(shoulderPos.x + 8, shoulderPos.y + 10 + drip, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  if (hurtRatio > 0.05) {
    ctx.fillStyle = `rgba(255, 255, 255, ${hurtRatio * 0.42})`;
    ctx.beginPath();
    ctx.ellipse(0, -42 * tierScale, 20 * tierScale, 38 * tierScale, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Impact wave (strictly clamped outside closed doors so arc never clips inside!)
  if (atkProgress > 0.3 && atkProgress < 0.72) {
    const slashAlpha = 1 - Math.abs(atkProgress - 0.5) / 0.22;
    const rawSlashX = zx + face * 18 * tierScale;
    const slashX = clampGateSlashX(rawSlashX, atOuterGate, atIsoGate);
    ctx.save();
    ctx.strokeStyle =
      z.tier === 'acid'
        ? `rgba(190, 242, 100, ${0.88 * slashAlpha})`
        : z.attackKind === 'slam'
          ? `rgba(251, 191, 36, ${0.85 * slashAlpha})`
          : `rgba(248, 113, 113, ${0.9 * slashAlpha})`;
    ctx.lineWidth = 3.2;
    const slashBase = face > 0 ? 0 : Math.PI;
    ctx.beginPath();
    ctx.arc(slashX, z.y - 44 * tierScale, 14 * tierScale, slashBase - 0.72, slashBase + 0.72);
    ctx.stroke();
    ctx.restore();
  }

  if (stunned) {
    ctx.fillStyle = '#facc15';
    for (let i = 0; i < 3; i++) {
      const a = state.elapsedTime * 7 + (i * Math.PI * 2) / 3;
      ctx.fillRect(zx + Math.cos(a) * 14 - 1.5, z.y - 84 * tierScale + Math.sin(a) * 4, 3, 3);
    }
  }

  if (state.tech.skills.weak_point && z.tier !== 'white') {
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(zx, z.y - 72 * tierScale, 11, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (z.hp < z.maxHp) {
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(zx - 18, z.y - 90 * tierScale, 36, 5);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(zx - 18, z.y - 90 * tierScale, 36 * Math.max(0, z.hp / z.maxHp), 5);
  }

  return true;
}

export function drawPuppetCollapsingZombie(
  ctx: CanvasRenderingContext2D,
  c: FallingCorpse,
  img: HTMLImageElement,
  cache: SpritePuppetCache,
): boolean {
  const spriteId = getZombieSpriteId(c.tier);
  const parts = cache.getParts(spriteId, img);
  if (!parts) return false;

  const spec = PUPPET_SPECS[spriteId];
  const scale = spec.tierScale;
  const displayScale = (90 * scale) / 512;
  const p = clamp(c.age / c.duration, 0, 1);
  const alpha = p > 0.72 ? 1 - (p - 0.72) / 0.28 : 1;
  const fallT = 1 - Math.pow(1 - clamp(p / 0.36, 0, 1), 3);
  const rot = c.fallDir * fallT * (Math.PI * 0.46);
  const sinkY = fallT * 8;

  ctx.save();
  ctx.globalAlpha = alpha;

  if (fallT > 0.4) {
    const poolRadius = 10 + (fallT - 0.4) * 28 * scale;
    ctx.fillStyle =
      c.tier === 'acid' || c.tier === 'green'
        ? 'rgba(132, 204, 22, 0.38)'
        : 'rgba(127, 29, 29, 0.5)';
    ctx.beginPath();
    ctx.ellipse(c.x + c.fallDir * 24 * scale, c.y + 1, poolRadius, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.translate(c.x, c.y - 5 + sinkY);
  ctx.rotate(rot);
  ctx.scale(c.facing, 1);

  const hipX = 0;
  const hipY = -34 * scale;
  drawBonePart(ctx, parts.thigh, hipX, hipY, -4 * scale, -16 * scale, displayScale);
  drawBonePart(ctx, parts.shinBoot, -4 * scale, -16 * scale, -6 * scale, 0, displayScale);
  drawAnchoredPart(ctx, parts.torso, hipX, hipY, 0.1, displayScale);
  drawAnchoredPart(
    ctx,
    parts.head,
    spec.torso.neckDx * displayScale,
    hipY + spec.torso.neckDy * displayScale,
    0.2,
    displayScale,
  );
  drawBonePart(ctx, parts.upperArm, spec.torso.shoulderDx * displayScale, hipY + spec.torso.shoulderDy * displayScale, 10 * scale, hipY + 2, displayScale);
  drawBonePart(ctx, parts.forearm, 10 * scale, hipY + 2, 18 * scale, hipY + 14, displayScale);

  ctx.restore();
  return true;
}
