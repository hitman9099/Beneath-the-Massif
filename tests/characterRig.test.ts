import { describe, expect, it } from 'vitest';
import {
  computeWalkCyclePose,
  computeZombieAttackPose,
  solveTwoBoneIK,
} from '../src/render/characterRig';

describe('articulated skeletal kinematics & attack poses', () => {
  it('solves two-bone IK accurately within reach and avoids NaN on out-of-range targets', () => {
    const ik = solveTwoBoneIK(0, -40, 12, 0, 22, 22, 1);
    const len1 = Math.hypot(ik.midX - 0, ik.midY - (-40));
    const len2 = Math.hypot(ik.endX - ik.midX, ik.endY - ik.midY);
    expect(len1).toBeCloseTo(22, 1);
    expect(len2).toBeCloseTo(22, 1);
    expect(ik.endX).toBeCloseTo(12, 1);
    expect(ik.endY).toBeCloseTo(0, 1);
    // Knee bends forward in +1 direction
    expect(ik.midX).toBeGreaterThan(0);

    // Over-extended target should clamp cleanly without NaN
    const far = solveTwoBoneIK(0, -40, 200, 50, 20, 20, -1);
    expect(Number.isFinite(far.midX)).toBe(true);
    expect(Number.isFinite(far.midY)).toBe(true);
    expect(Number.isFinite(far.endX)).toBe(true);
    expect(Number.isFinite(far.endY)).toBe(true);

    // Zero-distance degenerate target should remain finite
    const zero = solveTwoBoneIK(10, -20, 10, -20, 18, 18, 1);
    expect(Number.isFinite(zero.midX)).toBe(true);
    expect(Number.isFinite(zero.endY)).toBe(true);
  });

  it('keeps at least one foot planted on the floor throughout walk cycle (no stiff hopping)', () => {
    let minLeft = Infinity;
    let maxLeft = -Infinity;

    for (let i = 0; i < 16; i++) {
      const phase = (i / 16) * Math.PI * 2;
      const pose = computeWalkCyclePose(phase, 0.65, false, false);
      // Grounded bipedal stance guarantee: never both feet airborne while walking
      const planted = pose.leftFoot.y === 0 || pose.rightFoot.y === 0;
      expect(planted).toBe(true);
      minLeft = Math.min(minLeft, pose.leftFoot.x);
      maxLeft = Math.max(maxLeft, pose.leftFoot.x);
    }
    expect(maxLeft - minLeft).toBeGreaterThan(14);

    // Idle stance plants both feet firmly apart
    const idle = computeWalkCyclePose(0.8, 0, false, false);
    expect(idle.leftFoot.y).toBe(0);
    expect(idle.rightFoot.y).toBe(0);
    expect(Math.abs(idle.rightFoot.x - idle.leftFoot.x)).toBeGreaterThan(10);

    // Looting lowers pelvis cleanly into kneeling crouch
    const loot = computeWalkCyclePose(0, 0, false, true);
    expect(loot.pelvisY).toBeGreaterThan(idle.pelvisY + 8);
  });

  it('raises arms high during slam wind-up, smashes forward at impact, and opens jaw on bite', () => {
    const windup = computeZombieAttackPose('slam', 0.2, 1, true, 5.0, 0.4);
    expect(windup.frontWristY).toBeLessThan(-12);
    expect(windup.backWristY).toBeLessThan(-12);

    const impact = computeZombieAttackPose('slam', 0.48, 1, true, 5.3, 0.4);
    expect(impact.frontWristX).toBeGreaterThan(18);
    expect(impact.torsoLean).toBeGreaterThan(0.2);

    const bite = computeZombieAttackPose('bite', 0.45, 1, false, 6.1, 1.0);
    expect(bite.jawOpen).toBeGreaterThan(0.5);
    expect(bite.frontWristX).toBeGreaterThan(14);
  });
});
