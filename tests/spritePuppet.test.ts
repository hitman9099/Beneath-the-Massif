import { describe, expect, it } from 'vitest';
import { WORLD } from '../src/core/constants';
import {
  PUPPET_SPECS,
  clampGateSlashX,
  computeBoneAlignAngle,
  type PuppetSpriteId,
} from '../src/render/spritePuppet';

const ALL_SPRITES: PuppetSpriteId[] = [
  'sprite_player',
  'sprite_zombie_white',
  'sprite_zombie_green',
  'sprite_zombie_runner',
  'sprite_zombie_heavy',
];

describe('original sprite puppet rigging specs & helpers', () => {
  it('defines complete in-bounds 512x512 anatomical slices for all 5 painted sprites', () => {
    for (const id of ALL_SPRITES) {
      const spec = PUPPET_SPECS[id];
      expect(spec).toBeDefined();

      // Head & Torso rects inside 512x512
      expect(spec.head.rect.x).toBeGreaterThanOrEqual(0);
      expect(spec.head.rect.y).toBeGreaterThanOrEqual(0);
      expect(spec.head.rect.x + spec.head.rect.w).toBeLessThanOrEqual(512);
      expect(spec.head.rect.y + spec.head.rect.h).toBeLessThanOrEqual(512);
      expect(spec.head.rect.w).toBeGreaterThan(30);
      expect(spec.head.rect.h).toBeGreaterThan(30);

      expect(spec.torso.rect.x).toBeGreaterThanOrEqual(0);
      expect(spec.torso.rect.y).toBeGreaterThanOrEqual(0);
      expect(spec.torso.rect.x + spec.torso.rect.w).toBeLessThanOrEqual(512);
      expect(spec.torso.rect.y + spec.torso.rect.h).toBeLessThanOrEqual(512);
      expect(spec.torso.rect.w).toBeGreaterThan(40);
      expect(spec.torso.rect.h).toBeGreaterThan(80);

      // Every bone segment must be in bounds and > 40px long
      for (const bone of [spec.upperArm, spec.forearm, spec.thigh, spec.shinBoot]) {
        expect(bone.ax).toBeGreaterThanOrEqual(0);
        expect(bone.ax).toBeLessThanOrEqual(512);
        expect(bone.ay).toBeGreaterThanOrEqual(0);
        expect(bone.ay).toBeLessThanOrEqual(512);
        expect(bone.bx).toBeGreaterThanOrEqual(0);
        expect(bone.bx).toBeLessThanOrEqual(512);
        expect(bone.by).toBeGreaterThanOrEqual(0);
        expect(bone.by).toBeLessThanOrEqual(512);
        expect(bone.width).toBeGreaterThan(20);
        const len = Math.hypot(bone.bx - bone.ax, bone.by - bone.ay);
        expect(len).toBeGreaterThan(40);
      }
    }
  });

  it('computes accurate pre-alignment angles for horizontal zombie_white arm vs vertical limbs', () => {
    const whiteArm = PUPPET_SPECS.sprite_zombie_white.forearm;
    const whiteAngle = computeBoneAlignAngle(whiteArm.ax, whiteArm.ay, whiteArm.bx, whiteArm.by);
    expect(Math.abs(whiteAngle)).toBeLessThan(0.3);

    const playerThigh = PUPPET_SPECS.sprite_player.thigh;
    const playerLegAngle = computeBoneAlignAngle(
      playerThigh.ax,
      playerThigh.ay,
      playerThigh.bx,
      playerThigh.by,
    );
    expect(playerLegAngle).toBeCloseTo(Math.PI / 2, 0);

    const greenArm = PUPPET_SPECS.sprite_zombie_green.upperArm;
    const greenArmAngle = computeBoneAlignAngle(greenArm.ax, greenArm.ay, greenArm.bx, greenArm.by);
    expect(greenArmAngle).toBeCloseTo(Math.PI / 2, 0);
  });

  it('clamps gate-slam impact arcs strictly outside closed blast & isolation gates', () => {
    expect(clampGateSlashX(12, true, false)).toBeLessThanOrEqual(-8);
    expect(clampGateSlashX(-4, true, false)).toBeLessThanOrEqual(-8);
    expect(clampGateSlashX(-30, true, false)).toBe(-30);

    expect(clampGateSlashX(WORLD.ISOLATION_GATE_X + 10, false, true)).toBeLessThanOrEqual(
      WORLD.ISOLATION_GATE_X - 8,
    );
    expect(clampGateSlashX(WORLD.ISOLATION_GATE_X - 24, false, true)).toBe(
      WORLD.ISOLATION_GATE_X - 24,
    );
    expect(clampGateSlashX(55, false, false)).toBe(55);
  });
});
