import { WEAPONS } from '../core/constants';
import type { GameState, WeaponId, Zombie, ZombieTier } from '../core/types';

export interface TwoBoneIKResult {
  midX: number;
  midY: number;
  endX: number;
  endY: number;
}

export interface FootPose {
  x: number;
  y: number;
  angle: number;
}

export interface WalkCyclePose {
  pelvisX: number;
  pelvisY: number;
  torsoLean: number;
  headBob: number;
  leftFoot: FootPose;
  rightFoot: FootPose;
}

export interface ZombieAttackPose {
  torsoLean: number;
  headPitch: number;
  jawOpen: number;
  frontWristX: number;
  frontWristY: number;
  backWristX: number;
  backWristY: number;
}

export interface PlayerRenderResult {
  muzzleX: number;
  muzzleY: number;
  barrelAngle: number;
}

export interface FallingCorpse {
  x: number;
  y: number;
  facing: 1 | -1;
  tier: ZombieTier;
  age: number;
  duration: number;
  fallDir: 1 | -1;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

function easeOutCubic(t: number): number {
  const u = clamp(t, 0, 1);
  return 1 - Math.pow(1 - u, 3);
}

function easeInOutQuad(t: number): number {
  const u = clamp(t, 0, 1);
  return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
}

/**
 * Pure two-bone analytic IK solver in 2D character space.
 * `bendDir = 1` bends counter-clockwise relative to vector (root -> target) in canvas Y-down coords
 * (knees bend forward when stepping downward; use -1 for arms bending downward at elbow).
 */
export function solveTwoBoneIK(
  rootX: number,
  rootY: number,
  targetX: number,
  targetY: number,
  len1: number,
  len2: number,
  bendDir: 1 | -1,
): TwoBoneIKResult {
  const rawDx = targetX - rootX;
  const rawDy = targetY - rootY;
  const rawDist = Math.hypot(rawDx, rawDy);
  const minDist = Math.abs(len1 - len2) + 0.05;
  const maxDist = len1 + len2 - 0.05;

  if (rawDist < 0.0001) {
    const ux = 0;
    const uy = 1;
    const d = Math.max(minDist, 0.1);
    const cosA = clamp((len1 * len1 + d * d - len2 * len2) / (2 * len1 * d), -1, 1);
    const a = Math.acos(cosA);
    const ang = Math.atan2(uy, ux) - bendDir * a;
    return {
      midX: rootX + Math.cos(ang) * len1,
      midY: rootY + Math.sin(ang) * len1,
      endX: rootX + ux * d,
      endY: rootY + uy * d,
    };
  }

  const ux = rawDx / rawDist;
  const uy = rawDy / rawDist;
  const d = clamp(rawDist, minDist, maxDist);
  const baseAngle = Math.atan2(uy, ux);
  const cosAlpha = clamp((len1 * len1 + d * d - len2 * len2) / (2 * len1 * d), -1, 1);
  const alpha = Math.acos(cosAlpha);
  const jointAngle = baseAngle - bendDir * alpha;

  return {
    midX: rootX + Math.cos(jointAngle) * len1,
    midY: rootY + Math.sin(jointAngle) * len1,
    endX: rootX + ux * d,
    endY: rootY + uy * d,
  };
}

function evalFootPhase(
  tNorm: number,
  strideHalf: number,
  liftHeight: number,
  isBackward: boolean,
): FootPose {
  const duty = 0.56;
  const t = ((tNorm % 1) + 1) % 1;
  const dirSign = isBackward ? -1 : 1;

  if (t < duty) {
    // Stance phase: foot remains firmly planted on ground (y = 0) sweeping front -> back
    const u = t / duty;
    const x = dirSign * strideHalf * (1 - 2 * u);
    const toePush = u > 0.8 ? ((u - 0.8) / 0.2) * 0.2 * dirSign : 0;
    return { x, y: 0, angle: toePush };
  }

  // Swing phase: foot lifts off floor cleanly along arc back -> front
  const u = (t - duty) / (1 - duty);
  const smoothU = easeInOutQuad(u);
  const x = dirSign * strideHalf * (-1 + 2 * smoothU);
  const y = -liftHeight * Math.sin(u * Math.PI);
  const footAngle = dirSign * (-0.22 * (1 - u) + 0.14 * Math.sin(u * Math.PI));
  return { x, y, angle: footAngle };
}

/**
 * Computes grounded bipedal walk/run/idle/looting pose in character-facing local coordinates
 * (`+x` = forward, `y = 0` = floor plane).
 */
export function computeWalkCyclePose(
  phase: number,
  speedRatio: number,
  isBackward: boolean,
  isLooting: boolean,
  tier?: ZombieTier,
): WalkCyclePose {
  if (isLooting) {
    return {
      pelvisX: -2,
      pelvisY: -26,
      torsoLean: 0.34,
      headBob: Math.sin(phase) * 0.6,
      leftFoot: { x: -15, y: 0, angle: 0.35 },
      rightFoot: { x: 12, y: 0, angle: 0 },
    };
  }

  const spd = clamp(speedRatio, 0, 1.3);
  if (spd <= 0.04) {
    const idlePelvisY = tier === 'runner' ? -36 : tier === 'armored' ? -43 : -41;
    const leanBase =
      tier === 'runner'
        ? 0.24
        : tier === 'white' || tier === 'acid'
          ? 0.14
          : tier === 'armored'
            ? 0.08
            : 0.04;
    return {
      pelvisX: 0,
      pelvisY: idlePelvisY + Math.sin(phase) * 0.6,
      torsoLean: leanBase + Math.sin(phase) * 0.025,
      headBob: Math.sin(phase) * 0.8,
      leftFoot: { x: -7, y: 0, angle: -0.02 },
      rightFoot: { x: 8, y: 0, angle: 0.02 },
    };
  }

  const t = ((phase / (Math.PI * 2)) % 1 + 1) % 1;
  const isHeavy = tier === 'armored';
  const isRunner = tier === 'runner';
  const isShamble = tier === 'white' || tier === 'green' || tier === 'acid';

  const basePelvisY = isRunner ? -35 : isHeavy ? -43 : -41;
  const strideHalf = isRunner
    ? 9 + spd * 7
    : isHeavy
      ? 6 + spd * 4.5
      : 7 + spd * 6.5;
  const liftHeight = isRunner
    ? 6 + spd * 6
    : isHeavy
      ? 3.5 + spd * 3.5
      : 4 + spd * 5.2;

  const leftFoot = evalFootPhase(t, strideHalf, liftHeight, isBackward);
  const rightFoot = evalFootPhase(
    t + (isShamble ? 0.46 : 0.5),
    strideHalf,
    liftHeight * (isShamble ? 0.82 : 1),
    isBackward,
  );

  // Subtle double-frequency hip drop on weight transfer (realistic M-curve, no bouncing high)
  const doubleStepDrop = Math.abs(Math.sin(t * Math.PI * 2)) * (1.2 + spd * 1.4);
  const leanTarget = isRunner
    ? 0.28 + spd * 0.14
    : isShamble
      ? 0.14 + Math.sin(t * Math.PI * 2) * 0.06
      : isHeavy
        ? 0.08 + Math.sin(t * Math.PI * 2) * 0.03
        : (isBackward ? -0.06 : 0.08) * spd;

  return {
    pelvisX: Math.sin(t * Math.PI * 2) * 1.2,
    pelvisY: basePelvisY + doubleStepDrop,
    torsoLean: leanTarget,
    headBob: Math.cos(t * Math.PI * 4) * 0.8,
    leftFoot,
    rightFoot,
  };
}

/**
 * Computes shoulder-relative upper-body & two-arm attack articulation in facing space
 * (`+x` = toward door/target, `-y` = upward above shoulder).
 */
export function computeZombieAttackPose(
  kind: 'slam' | 'claw' | 'bite',
  progress: number,
  _facing: 1 | -1,
  isAtGate: boolean,
  elapsed: number,
  phase: number,
): ZombieAttackPose {
  const p = clamp(progress, 0, 1);

  // Active restless clawing/pounding against closed door between major slams
  if (p <= 0) {
    if (isAtGate) {
      const alt = Math.sin(elapsed * 5.2 + phase);
      return {
        torsoLean: 0.18 + Math.abs(alt) * 0.05,
        headPitch: -0.06 + Math.sin(elapsed * 3.8 + phase) * 0.08,
        jawOpen: 0.28 + Math.max(0, Math.sin(elapsed * 4.5 + phase)) * 0.28,
        frontWristX: 20 + Math.max(0, alt) * 7,
        frontWristY: -8 + alt * 9,
        backWristX: 18 + Math.max(0, -alt) * 7,
        backWristY: -6 - alt * 9,
      };
    }
    const sway = Math.sin(phase);
    return {
      torsoLean: 0.12 + sway * 0.04,
      headPitch: sway * 0.05,
      jawOpen: 0.15 + Math.max(0, sway) * 0.15,
      frontWristX: 16 + sway * 3,
      frontWristY: 4 + Math.cos(phase) * 3,
      backWristX: 13 - sway * 3,
      backWristY: 7 - Math.cos(phase) * 3,
    };
  }

  if (kind === 'slam') {
    if (p < 0.32) {
      const w = easeOutCubic(p / 0.32);
      return {
        torsoLean: lerp(0.14, -0.2, w),
        headPitch: lerp(0, -0.26, w),
        jawOpen: lerp(0.2, 0.78, w),
        frontWristX: lerp(18, 6, w),
        frontWristY: lerp(4, -27, w),
        backWristX: lerp(15, 2, w),
        backWristY: lerp(7, -25, w),
      };
    }
    if (p < 0.56) {
      const s = easeInOutQuad((p - 0.32) / 0.24);
      return {
        torsoLean: lerp(-0.2, 0.38, s),
        headPitch: lerp(-0.26, 0.18, s),
        jawOpen: lerp(0.78, 0.9, s),
        frontWristX: lerp(6, 33, s),
        frontWristY: lerp(-27, 4, s),
        backWristX: lerp(2, 30, s),
        backWristY: lerp(-25, 8, s),
      };
    }
    const r = easeOutCubic((p - 0.56) / 0.44);
    return {
      torsoLean: lerp(0.38, 0.14, r),
      headPitch: lerp(0.18, 0, r),
      jawOpen: lerp(0.9, 0.25, r),
      frontWristX: lerp(33, 19, r),
      frontWristY: lerp(4, 3, r),
      backWristX: lerp(30, 16, r),
      backWristY: lerp(8, 6, r),
    };
  }

  if (kind === 'claw') {
    if (p < 0.3) {
      const w = easeOutCubic(p / 0.3);
      return {
        torsoLean: lerp(0.14, -0.14, w),
        headPitch: lerp(0, -0.16, w),
        jawOpen: lerp(0.2, 0.65, w),
        frontWristX: lerp(16, -8, w),
        frontWristY: lerp(4, -20, w),
        backWristX: lerp(13, 19, w),
        backWristY: lerp(7, 2, w),
      };
    }
    if (p < 0.56) {
      const s = easeInOutQuad((p - 0.3) / 0.26);
      return {
        torsoLean: lerp(-0.14, 0.34, s),
        headPitch: lerp(-0.16, 0.12, s),
        jawOpen: lerp(0.65, 0.85, s),
        frontWristX: lerp(-8, 34, s),
        frontWristY: lerp(-20, 9, s),
        backWristX: lerp(19, 8, s),
        backWristY: lerp(2, 12, s),
      };
    }
    const r = easeOutCubic((p - 0.56) / 0.44);
    return {
      torsoLean: lerp(0.34, 0.14, r),
      headPitch: lerp(0.12, 0, r),
      jawOpen: lerp(0.85, 0.2, r),
      frontWristX: lerp(34, 16, r),
      frontWristY: lerp(9, 4, r),
      backWristX: lerp(8, 13, r),
      backWristY: lerp(12, 7, r),
    };
  }

  // 'bite' lunge + snap jaw
  if (p < 0.3) {
    const w = easeOutCubic(p / 0.3);
    return {
      torsoLean: lerp(0.14, 0.04, w),
      headPitch: lerp(0, -0.18, w),
      jawOpen: lerp(0.2, 0.96, w),
      frontWristX: lerp(16, 26, w),
      frontWristY: lerp(4, -7, w),
      backWristX: lerp(13, 22, w),
      backWristY: lerp(7, -3, w),
    };
  }
  if (p < 0.58) {
    const s = easeInOutQuad((p - 0.3) / 0.28);
    return {
      torsoLean: lerp(0.04, 0.36, s),
      headPitch: lerp(-0.18, 0.26, s),
      jawOpen: lerp(0.96, 0.42, s),
      frontWristX: lerp(26, 24, s),
      frontWristY: lerp(-7, 6, s),
      backWristX: lerp(22, 20, s),
      backWristY: lerp(-3, 9, s),
    };
  }
  const r = easeOutCubic((p - 0.58) / 0.42);
  return {
    torsoLean: lerp(0.36, 0.14, r),
    headPitch: lerp(0.26, 0, r),
    jawOpen: lerp(0.42, 0.18, r),
    frontWristX: lerp(24, 16, r),
    frontWristY: lerp(6, 4, r),
    backWristX: lerp(20, 13, r),
    backWristY: lerp(9, 7, r),
  };
}

function drawTaperedLimb(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  r1: number,
  r2: number,
  fill: string,
  outline = '#090d14',
  highlight?: string,
): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 0.5) return;
  const nx = -dy / len;
  const ny = dx / len;

  ctx.beginPath();
  ctx.moveTo(x1 + nx * r1, y1 + ny * r1);
  ctx.lineTo(x2 + nx * r2, y2 + ny * r2);
  ctx.arc(x2, y2, r2, Math.atan2(ny, nx), Math.atan2(-ny, -nx), false);
  ctx.lineTo(x1 - nx * r1, y1 - ny * r1);
  ctx.arc(x1, y1, r1, Math.atan2(-ny, -nx), Math.atan2(ny, nx), false);
  ctx.closePath();

  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 1.25;
  ctx.strokeStyle = outline;
  ctx.stroke();

  if (highlight) {
    ctx.beginPath();
    ctx.moveTo(x1 + nx * (r1 * 0.45), y1 + ny * (r1 * 0.45));
    ctx.lineTo(x2 + nx * (r2 * 0.45), y2 + ny * (r2 * 0.45));
    ctx.strokeStyle = highlight;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }
}

function drawBoot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  color: string,
  soleColor: string,
  scale = 1,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(-4 * scale, -6.5 * scale, 13 * scale, 6 * scale, 2 * scale);
  ctx.fill();
  ctx.strokeStyle = '#090d14';
  ctx.lineWidth = 1.1;
  ctx.stroke();
  ctx.fillStyle = soleColor;
  ctx.fillRect(-4 * scale, -1.5 * scale, 13 * scale, 1.8 * scale);
  ctx.restore();
}

export function drawWeaponModel(
  ctx: CanvasRenderingContext2D,
  weapon: WeaponId,
  recoilRatio: number,
): { gripX: number; gripY: number; foreX: number; foreY: number; barrelLen: number } {
  const accent = WEAPONS[weapon].color;
  if (weapon === 'pistol') {
    const slideKick = recoilRatio * 3.2;
    ctx.fillStyle = '#334155';
    ctx.fillRect(-1 - slideKick, -3.5, 16, 4.2); // barrel + slide
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-2, 0.5, 4.5, 7); // grip
    ctx.fillStyle = accent;
    ctx.fillRect(10 - slideKick, -4.2, 3, 1.4); // tritium sight
    return { gripX: 0, gripY: 3, foreX: 3.5, foreY: 2.5, barrelLen: 16 };
  }

  if (weapon === 'crossbow') {
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-7, -2.5, 28, 4.5); // stock + rail
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(18, -9);
    ctx.quadraticCurveTo(22, -0.5, 18, 8);
    ctx.stroke();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(18, -9);
    ctx.lineTo(4 + recoilRatio * 8, -0.5);
    ctx.lineTo(18, 8);
    ctx.stroke();
    return { gripX: -1, gripY: 2.5, foreX: 11, foreY: 1.5, barrelLen: 23 };
  }

  if (weapon === 'shotgun') {
    ctx.fillStyle = '#475569';
    ctx.fillRect(-8, -3, 30, 3.8); // barrel + receiver
    ctx.fillStyle = '#78350f';
    ctx.fillRect(-10, -1, 8, 5); // buttstock
    ctx.fillStyle = accent;
    ctx.fillRect(8, 0.5, 10, 3); // pump grip
    return { gripX: -2, gripY: 2, foreX: 13, foreY: 2, barrelLen: 24 };
  }

  if (weapon === 'railgun') {
    // Tier-5 Twin-Rail Electromagnetic Railgun
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-10, -4.5, 41, 8);
    ctx.fillStyle = '#475569';
    ctx.fillRect(6, -5, 25, 2.2); // top magnetic rail
    ctx.fillRect(6, 1.8, 25, 2.2); // bottom magnetic rail
    ctx.fillStyle = accent;
    ctx.fillRect(4, -2.2, 24, 3); // violet plasma accelerator core
    ctx.fillRect(16, -6.5, 6, 1.8); // rail optic
    ctx.fillStyle = '#fdf4ff';
    ctx.fillRect(28, -2, 3, 2.4);
    return { gripX: -1, gripY: 2.5, foreX: 14, foreY: 2, barrelLen: 31 };
  }

  // Tier-4 Pulse Rifle
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(-9, -3.5, 34, 6);
  ctx.fillStyle = accent;
  ctx.fillRect(4, -2, 16, 2.2); // plasma coil glow
  ctx.fillRect(19, -4.5, 5, 1.8); // holo optic
  ctx.fillStyle = '#e0f2fe';
  ctx.fillRect(23, -2, 3, 2.4);
  return { gripX: -1, gripY: 2.5, foreX: 14, foreY: 2, barrelLen: 27 };
}

export function drawArticulatedPlayer(
  ctx: CanvasRenderingContext2D,
  state: GameState,
): PlayerRenderResult {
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
  const insideSealed =
    p.x >= 0 && !state.shelter.outerGateOpen && !state.shelter.outerGateBreached && !state.shelter.blackout;

  // Dual foot + body ground shadow at y = 0
  ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
  ctx.beginPath();
  ctx.ellipse(px, py + 1.5, 19, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Aim vector converted into facing-local space
  const localAim = Math.atan2(
    Math.sin(p.aimAngle),
    Math.cos(p.aimAngle) * p.facing,
  );
  const kickAngle = localAim - recoilRatio * 0.14;

  const hipX = walk.pelvisX;
  const hipY = walk.pelvisY;
  const shoulderX = hipX + Math.sin(torsoLean) * 24;
  const shoulderY = hipY - Math.cos(torsoLean) * 24;
  const neckX = shoulderX + Math.sin(torsoLean * 0.85) * 4;
  const neckY = shoulderY - Math.cos(torsoLean * 0.85) * 4;
  const headX = neckX + Math.sin(torsoLean * 0.6) * 6;
  const headY = neckY - Math.cos(torsoLean * 0.6) * 6 + walk.headBob * 0.4;

  // Leg IK (knees bend forward in +x direction)
  const leftLeg = solveTwoBoneIK(
    hipX - 2,
    hipY,
    walk.leftFoot.x,
    walk.leftFoot.y - 3,
    22,
    21,
    1,
  );
  const rightLeg = solveTwoBoneIK(
    hipX + 2,
    hipY,
    walk.rightFoot.x,
    walk.rightFoot.y - 3,
    22,
    21,
    1,
  );

  // Gun pivot & recoil offset in local space
  const gunPivotX =
    shoulderX +
    (shoveRatio > 0.1 ? shoveRatio * 14 : 5) -
    Math.cos(kickAngle) * recoilRatio * 5;
  const gunPivotY =
    shoulderY +
    3 +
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

  // Compute grip & forend anchor targets in local character space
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
    foreTargetY = shoulderY + 12 - Math.max(0, reloadWave) * 8;
  } else if (shoveRatio > 0.15) {
    foreTargetX = shoulderX + 20 + shoveRatio * 6;
    foreTargetY = shoulderY + 2;
  }

  const backArm = solveTwoBoneIK(
    shoulderX + 2,
    shoulderY + 2,
    foreTargetX,
    foreTargetY,
    13,
    13,
    -1,
  );
  const frontArm = solveTwoBoneIK(
    shoulderX - 1,
    shoulderY + 2,
    gripTargetX,
    gripTargetY,
    13,
    13,
    -1,
  );

  // World-space muzzle point synced precisely to gun barrel tip
  const localMuzzleX = gunPivotX + cosG * gunSpec.barrelLen;
  const localMuzzleY = gunPivotY + sinG * gunSpec.barrelLen - 1.5 * cosG;
  const muzzleX = px + localMuzzleX * p.facing;
  const muzzleY = py + localMuzzleY;

  ctx.save();
  ctx.translate(px, py);
  ctx.scale(p.facing, 1);

  // 1. Far-side support arm (darkened for depth)
  drawTaperedLimb(ctx, shoulderX + 2, shoulderY + 2, backArm.midX, backArm.midY, 4, 3.2, '#1e293b');
  drawTaperedLimb(ctx, backArm.midX, backArm.midY, backArm.endX, backArm.endY, 3.2, 2.6, '#334155');

  // 2. Back leg + boot
  drawTaperedLimb(ctx, hipX - 2, hipY, leftLeg.midX, leftLeg.midY, 5.2, 4, '#1e293b');
  drawTaperedLimb(ctx, leftLeg.midX, leftLeg.midY, leftLeg.endX, leftLeg.endY, 4, 3.1, '#0f172a');
  drawBoot(ctx, walk.leftFoot.x, walk.leftFoot.y, walk.leftFoot.angle, '#0f172a', '#334155');

  // 3. Tactical Backpack & Torso
  ctx.save();
  ctx.translate(hipX, hipY);
  ctx.rotate(torsoLean);
  // Backpack
  ctx.fillStyle = '#1f2937';
  ctx.strokeStyle = '#090d14';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(-13, -24, 9, 20, 2.5);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#334155';
  ctx.fillRect(-12, -16, 7, 4);

  // Chest / Armored Jacket
  ctx.fillStyle = '#263244';
  ctx.beginPath();
  ctx.moveTo(-6, 1);
  ctx.lineTo(7, 1);
  ctx.lineTo(8, -25);
  ctx.lineTo(-7, -25);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Chest plate & warm rim highlight inside shelter
  ctx.fillStyle = '#334155';
  ctx.fillRect(-2, -23, 8.5, 14);
  if (insideSealed) {
    ctx.strokeStyle = 'rgba(253, 186, 116, 0.35)';
    ctx.lineWidth = 1.3;
    ctx.strokeRect(4, -23, 3, 18);
  }
  ctx.restore();

  // 4. Front leg + tactical knee pad + boot
  drawTaperedLimb(
    ctx,
    hipX + 2,
    hipY,
    rightLeg.midX,
    rightLeg.midY,
    5.6,
    4.2,
    '#334155',
    '#090d14',
    insideSealed ? 'rgba(253,186,116,0.22)' : 'rgba(148,163,184,0.18)',
  );
  drawTaperedLimb(ctx, rightLeg.midX, rightLeg.midY, rightLeg.endX, rightLeg.endY, 4.2, 3.2, '#1e293b');
  // Knee pad
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(rightLeg.midX + 1.5, rightLeg.midY, 3.4, 0, Math.PI * 2);
  ctx.fill();
  drawBoot(ctx, walk.rightFoot.x, walk.rightFoot.y, walk.rightFoot.angle, '#1e293b', '#475569');

  // 5. Helmeted Head + Cyan NVG Visor + Comms Antenna
  ctx.save();
  ctx.translate(headX, headY);
  ctx.rotate(torsoLean * 0.45 + clamp(localAim * 0.35, -0.35, 0.35));
  // Antenna
  ctx.strokeStyle = '#64748b';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-6, -5);
  ctx.lineTo(-9, -17);
  ctx.stroke();
  // Head & ballistic helmet
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.arc(0, 0, 8.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#090d14';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  // Visor glow
  ctx.fillStyle = '#38bdf8';
  ctx.beginPath();
  ctx.roundRect(2, -4.5, 7.2, 4.6, 1.8);
  ctx.fill();
  ctx.fillStyle = '#bae6fd';
  ctx.fillRect(5.2, -3.6, 2.8, 1.4);
  // Respirator chin mask
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(2, 1.2, 6, 5);
  ctx.restore();

  // 6. Weapon model
  ctx.save();
  ctx.translate(gunPivotX, gunPivotY);
  ctx.rotate(effectiveGunAngle);
  drawWeaponModel(ctx, p.weapon, recoilRatio);
  ctx.restore();

  // 7. Front trigger arm + gloved hands
  drawTaperedLimb(
    ctx,
    shoulderX - 1,
    shoulderY + 2,
    frontArm.midX,
    frontArm.midY,
    4.5,
    3.6,
    '#334155',
    '#090d14',
    insideSealed ? 'rgba(253,186,116,0.25)' : 'rgba(148,163,184,0.2)',
  );
  drawTaperedLimb(ctx, frontArm.midX, frontArm.midY, frontArm.endX, frontArm.endY, 3.6, 2.8, '#475569');
  // Gloved hands at grips
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(backArm.endX, backArm.endY, 3.1, 0, Math.PI * 2);
  ctx.arc(frontArm.endX, frontArm.endY, 3.2, 0, Math.PI * 2);
  ctx.fill();

  // Hurt ring feedback
  if (hurtRatio > 0.05) {
    ctx.strokeStyle = `rgba(239, 68, 68, ${hurtRatio * 0.85})`;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.ellipse(0, -42, 24, 42, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  // Melee shove kinetic crescent in world coords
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

  // Muzzle star flash in world coords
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

interface ZombiePalette {
  skin: string;
  skinDark: string;
  clothes: string;
  clothesDark: string;
  pants: string;
  eye: string;
  scale: number;
  bulk: number;
}

function getZombiePalette(tier: ZombieTier): ZombiePalette {
  switch (tier) {
    case 'green':
      return {
        skin: '#3f6212',
        skinDark: '#1a2e05',
        clothes: '#1f2937',
        clothesDark: '#111827',
        pants: '#1e293b',
        eye: '#a3e635',
        scale: 1.06,
        bulk: 1.2,
      };
    case 'runner':
      return {
        skin: '#4b5563',
        skinDark: '#1f2937',
        clothes: '#ca8a04',
        clothesDark: '#854d0e',
        pants: '#111827',
        eye: '#fb7185',
        scale: 0.94,
        bulk: 0.85,
      };
    case 'armored':
      return {
        skin: '#334155',
        skinDark: '#0f172a',
        clothes: '#475569',
        clothesDark: '#334155',
        pants: '#1e293b',
        eye: '#fbbf24',
        scale: 1.22,
        bulk: 1.38,
      };
    case 'howler':
      return {
        skin: '#6b21a8',
        skinDark: '#3b0764',
        clothes: '#312e81',
        clothesDark: '#1e1b4b',
        pants: '#1e293b',
        eye: '#e879f9',
        scale: 1.02,
        bulk: 0.98,
      };
    case 'boss':
      return {
        skin: '#7f1d1d',
        skinDark: '#450a0a',
        clothes: '#1f2937',
        clothesDark: '#0f172a',
        pants: '#0f172a',
        eye: '#fbbf24',
        scale: 1.48,
        bulk: 1.55,
      };
    case 'acid':
      return {
        skin: '#4d7c0f',
        skinDark: '#365314',
        clothes: '#334155',
        clothesDark: '#1e293b',
        pants: '#1e293b',
        eye: '#bef264',
        scale: 1.05,
        bulk: 1.15,
      };
    default: // 'white'
      return {
        skin: '#94a3b8',
        skinDark: '#64748b',
        clothes: '#475569',
        clothesDark: '#334155',
        pants: '#334155',
        eye: '#f8fafc',
        scale: 1.0,
        bulk: 1.0,
      };
  }
}

export function drawArticulatedZombie(
  ctx: CanvasRenderingContext2D,
  state: GameState,
  z: Zombie,
): void {
  const pal = getZombiePalette(z.tier);
  const scale = pal.scale;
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
  const isAtGate =
    !isMoving &&
    ((outerClosed && z.x >= -52 && z.x <= 0) || (isoClosed && z.x >= 308 && z.x <= 360));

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
      ? walk.torsoLean * 0.6 + atk.torsoLean * 0.65
      : atk.torsoLean;
  const leanFinal = torsoLean - hurtRatio * 0.22;

  const hipX = walk.pelvisX;
  const hipY = walk.pelvisY * scale;
  const shoulderX = hipX + Math.sin(leanFinal) * 23 * scale;
  const shoulderY = hipY - Math.cos(leanFinal) * 23 * scale;
  const headX = shoulderX + Math.sin(leanFinal * 0.8 + atk.headPitch) * 10 * scale;
  const headY = shoulderY - Math.cos(leanFinal * 0.8 + atk.headPitch) * 10 * scale;

  const thighLen = 21 * scale;
  const shinLen = 20 * scale;
  const leftLeg = solveTwoBoneIK(
    hipX - 2,
    hipY,
    walk.leftFoot.x * scale,
    walk.leftFoot.y * scale - 2.5,
    thighLen,
    shinLen,
    1,
  );
  const rightLeg = solveTwoBoneIK(
    hipX + 2,
    hipY,
    walk.rightFoot.x * scale,
    walk.rightFoot.y * scale - 2.5,
    thighLen,
    shinLen,
    1,
  );

  const armLen = 14 * scale;
  const backTargetX = stunClamp(shoulderX + (stunned ? -8 : atk.backWristX) * scale, shoulderX, scale);
  const backTargetY = stunned ? shoulderY - 12 * scale : shoulderY + atk.backWristY * scale;
  const frontTargetX = stunClamp(shoulderX + (stunned ? -4 : atk.frontWristX) * scale, shoulderX, scale);
  const frontTargetY = stunned ? shoulderY - 15 * scale : shoulderY + atk.frontWristY * scale;

  const backArm = solveTwoBoneIK(shoulderX + 2, shoulderY + 2, backTargetX, backTargetY, armLen, armLen, -1);
  const frontArm = solveTwoBoneIK(shoulderX - 1, shoulderY + 2, frontTargetX, frontTargetY, armLen, armLen, -1);

  const zx = z.x - face * hurtRatio * 4;

  // Ground shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
  ctx.beginPath();
  ctx.ellipse(zx, z.y + 1.5, 19 * scale, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(zx, z.y);
  ctx.scale(face, 1);

  // 1. Back arm
  drawTaperedLimb(ctx, shoulderX + 2, shoulderY + 2, backArm.midX, backArm.midY, 4 * pal.bulk, 3 * pal.bulk, pal.clothesDark);
  drawTaperedLimb(ctx, backArm.midX, backArm.midY, backArm.endX, backArm.endY, 3 * pal.bulk, 2.5 * pal.bulk, pal.skinDark);

  // 2. Back leg
  drawTaperedLimb(ctx, hipX - 2, hipY, leftLeg.midX, leftLeg.midY, 4.8 * pal.bulk, 3.6 * pal.bulk, pal.clothesDark);
  drawTaperedLimb(ctx, leftLeg.midX, leftLeg.midY, leftLeg.endX, leftLeg.endY, 3.6 * pal.bulk, 2.8 * pal.bulk, pal.pants);
  drawBoot(ctx, walk.leftFoot.x * scale, walk.leftFoot.y * scale, walk.leftFoot.angle, '#111827', '#1f2937', scale * 0.9);

  // 3. Torso
  ctx.save();
  ctx.translate(hipX, hipY);
  ctx.rotate(leanFinal);
  const w = 13 * pal.bulk * scale;
  const h = 24 * scale;
  ctx.fillStyle = pal.clothes;
  ctx.strokeStyle = '#090d14';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(-w * 0.5, 1);
  ctx.lineTo(w * 0.5, 1);
  ctx.lineTo(w * 0.62, -h);
  ctx.lineTo(-w * 0.56, -h);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (z.tier === 'green') {
    // Neon green bio-veins
    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-3, -19);
    ctx.lineTo(2, -13);
    ctx.lineTo(4, -5);
    ctx.stroke();
  } else if (z.tier === 'runner') {
    // Torn yellow reflective hazard stripes
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(-w * 0.45, -15, w * 0.9, 2.5);
    ctx.fillRect(-w * 0.45, -8, w * 0.9, 2.5);
  } else if (z.tier === 'armored') {
    // Heavy steel chest plate & yellow acid shoulder decal
    ctx.fillStyle = '#64748b';
    ctx.fillRect(-w * 0.48, -h + 2, w * 0.98, 15);
    ctx.fillStyle = '#a3e635';
    ctx.beginPath();
    ctx.arc(0, -h + 6, 4.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (z.tier === 'acid') {
    ctx.fillStyle = '#bef264';
    ctx.beginPath();
    ctx.arc(3, -14, 4.5, 0, Math.PI * 2);
    ctx.arc(-3, -8, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // 4. Front leg
  drawTaperedLimb(ctx, hipX + 2, hipY, rightLeg.midX, rightLeg.midY, 5.1 * pal.bulk, 3.8 * pal.bulk, pal.pants);
  drawTaperedLimb(ctx, rightLeg.midX, rightLeg.midY, rightLeg.endX, rightLeg.endY, 3.8 * pal.bulk, 2.9 * pal.bulk, pal.pants);
  drawBoot(ctx, walk.rightFoot.x * scale, walk.rightFoot.y * scale, walk.rightFoot.angle, '#0f172a', '#334155', scale * 0.95);

  // 5. Skull / Mutant Head + Articulated Hinged Lower Jaw
  ctx.save();
  ctx.translate(headX, headY);
  ctx.rotate(leanFinal * 0.65 + atk.headPitch);
  const hr = 7.8 * scale * (z.tier === 'armored' ? 1.05 : 1);
  // Jaw
  ctx.save();
  ctx.translate(1 * scale, 3.5 * scale);
  ctx.rotate(atk.jawOpen * 0.52);
  ctx.fillStyle = z.tier === 'armored' ? '#334155' : pal.skinDark;
  ctx.beginPath();
  ctx.roundRect(-3 * scale, -1, 8.2 * scale, 4.2 * scale, 1.4);
  ctx.fill();
  if (atk.jawOpen > 0.25 && z.tier !== 'armored') {
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(2 * scale, -1.2, 4 * scale, 1.5);
  }
  ctx.restore();

  // Cranium / Helmet
  ctx.fillStyle = z.tier === 'armored' ? '#475569' : pal.skin;
  ctx.strokeStyle = '#090d14';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(0, -1 * scale, hr, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Glowing / Sunken Eye
  ctx.fillStyle = pal.eye;
  ctx.beginPath();
  ctx.arc(3.8 * scale, -2.2 * scale, 1.9 * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 6. Front attacking arm + claws
  drawTaperedLimb(ctx, shoulderX - 1, shoulderY + 2, frontArm.midX, frontArm.midY, 4.4 * pal.bulk, 3.4 * pal.bulk, pal.clothes);
  drawTaperedLimb(ctx, frontArm.midX, frontArm.midY, frontArm.endX, frontArm.endY, 3.4 * pal.bulk, 2.7 * pal.bulk, pal.skin);
  // Clawed hand
  ctx.fillStyle = pal.skinDark;
  ctx.beginPath();
  ctx.arc(frontArm.endX, frontArm.endY, 3 * pal.bulk, 0, Math.PI * 2);
  ctx.fill();

  // Hit flash silhouette pulse
  if (hurtRatio > 0.05) {
    ctx.fillStyle = `rgba(255, 255, 255, ${hurtRatio * 0.45})`;
    ctx.beginPath();
    ctx.ellipse(0, -42 * scale, 20 * scale, 38 * scale, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Impact slash / smash arc during the strike window (progress 0.3..0.68)
  if (atkProgress > 0.3 && atkProgress < 0.72) {
    const slashAlpha = 1 - Math.abs(atkProgress - 0.5) / 0.22;
    ctx.save();
    ctx.strokeStyle =
      z.tier === 'acid'
        ? `rgba(190, 242, 100, ${0.88 * slashAlpha})`
        : z.attackKind === 'slam'
          ? `rgba(251, 191, 36, ${0.85 * slashAlpha})`
          : `rgba(248, 113, 113, ${0.9 * slashAlpha})`;
    ctx.lineWidth = 3.5;
    const slashBase = face > 0 ? 0 : Math.PI;
    ctx.beginPath();
    ctx.arc(zx + face * 24 * scale, z.y - 44 * scale, 22 * scale, slashBase - 0.75, slashBase + 0.75);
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
    ctx.arc(zx, z.y - 72 * scale, 11, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (z.hp < z.maxHp) {
    ctx.fillStyle = 'rgba(0,0,0,0.65)';
    ctx.fillRect(zx - 18, z.y - 90 * scale, 36, 5);
    ctx.fillStyle = '#ef4444';
    ctx.fillRect(zx - 18, z.y - 90 * scale, 36 * Math.max(0, z.hp / z.maxHp), 5);
  }
}

function stunClamp(v: number, _shoulderX: number, _scale: number): number {
  return v;
}

export function drawCollapsingZombie(
  ctx: CanvasRenderingContext2D,
  c: FallingCorpse,
): void {
  const pal = getZombiePalette(c.tier);
  const scale = pal.scale;
  const p = clamp(c.age / c.duration, 0, 1);
  const alpha = p > 0.72 ? 1 - (p - 0.72) / 0.28 : 1;
  // Fall rapidly in first 0.35 of lifetime, rest flat afterwards
  const fallT = easeOutCubic(clamp(p / 0.36, 0, 1));
  const rot = c.fallDir * fallT * (Math.PI * 0.46);
  const sinkY = fallT * 8;

  ctx.save();
  ctx.globalAlpha = alpha;

  // Expanding pool on ground once collapsed
  if (fallT > 0.4) {
    const poolRadius = 10 + (fallT - 0.4) * 28 * scale;
    ctx.fillStyle = c.tier === 'acid' || c.tier === 'green' ? 'rgba(132, 204, 22, 0.38)' : 'rgba(127, 29, 29, 0.5)';
    ctx.beginPath();
    ctx.ellipse(c.x + c.fallDir * 24 * scale, c.y + 1, poolRadius, 3.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.translate(c.x, c.y - 5 + sinkY);
  ctx.rotate(rot);
  ctx.scale(c.facing, 1);

  // Collapsed torso + legs + limp arm
  drawTaperedLimb(ctx, 0, -28 * scale, -4 * scale, 0, 4.5, 3.2, pal.pants);
  drawTaperedLimb(ctx, 3, -28 * scale, 7 * scale, -3, 4.5, 3.2, pal.pants);
  ctx.fillStyle = pal.clothes;
  ctx.fillRect(-6 * scale, -54 * scale, 12 * scale, 26 * scale);
  ctx.fillStyle = pal.skin;
  ctx.beginPath();
  ctx.arc(0, -61 * scale, 7.2 * scale, 0, Math.PI * 2);
  ctx.fill();
  drawTaperedLimb(ctx, 2, -48 * scale, 18 * scale, -26 * scale, 3.5, 2.5, pal.skinDark);

  ctx.restore();
}
