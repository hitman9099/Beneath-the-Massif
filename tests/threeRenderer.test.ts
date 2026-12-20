import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ROOMS } from '../src/core/constants';
import type {
  InteriorDefenseKind,
  RoomType,
  WeaponId,
  ZombieTier,
} from '../src/core/types';
import {
  CAMERA_FOV_DEG,
  WORLD_SCALE,
  projectWorldToScreen,
  raycastScreenToWorld,
  threeToWorld,
  worldToThree,
  zoomToCameraDistance,
} from '../src/render/three/coords';
import { buildZombieMesh, buildWeaponMesh } from '../src/render/three/characterMeshes';
import { buildInteriorDefenseMesh } from '../src/render/three/defenseMeshes';
import { buildUndergroundRoomMesh } from '../src/render/three/facilityMeshes';
import {
  PbrMaterialLibrary,
  computeSobelNormalAndRoughnessBuffers,
} from '../src/render/three/pbrMaterials';

describe('Three.js 3D Cutaway Renderer Modules', () => {
  it('converts between 2D gameplay coordinates and Three.js world space accurately', () => {
    const samples = [
      { wx: 0, wy: 0 },
      { wx: 800, wy: -90 },
      { wx: -1680, wy: -45 },
      { wx: 640, wy: 200 },
      { wx: 1440, wy: 1400 },
    ];
    for (const s of samples) {
      const v = worldToThree(s.wx, s.wy, 0);
      expect(v.x).toBeCloseTo(s.wx * WORLD_SCALE, 6);
      expect(v.y).toBeCloseTo(-s.wy * WORLD_SCALE, 6);
      const back = threeToWorld(v);
      expect(back.x).toBeCloseTo(s.wx, 4);
      expect(back.y).toBeCloseTo(s.wy, 4);
    }
  });

  it('raycasts screen coordinates accurately onto the Z=0 gameplay plane (round-tripping projection)', () => {
    const viewW = 1280;
    const viewH = 720;
    const cam = new THREE.PerspectiveCamera(CAMERA_FOV_DEG, viewW / viewH, 0.5, 280);
    const camX = 800;
    const camY = -40;
    const dist = zoomToCameraDistance(1.0, viewH, CAMERA_FOV_DEG);
    cam.position.set(camX * WORLD_SCALE, -camY * WORLD_SCALE + 1.25, dist);
    cam.lookAt(camX * WORLD_SCALE, -camY * WORLD_SCALE - 0.15, 0);
    cam.updateMatrixWorld();

    const targets = [
      { x: 800, y: -60 }, // Brain console 0F
      { x: 0, y: 0 }, // Outer gate base
      { x: 150, y: 200 }, // B1-1 underground room floor
      { x: 890, y: 400 }, // B2-4 underground room floor
    ];
    const rect = { left: 0, top: 0, width: viewW, height: viewH };

    for (const t of targets) {
      const screen = projectWorldToScreen(t.x, t.y, 0, cam, viewW, viewH);
      expect(screen.visible).toBe(true);
      const ray = raycastScreenToWorld(screen.x, screen.y, rect, cam);
      expect(ray.x).toBeCloseTo(t.x, 1);
      expect(ray.y).toBeCloseTo(t.y, 1);
    }
  });

  it('synthesizes valid tangent-space normal and roughness maps via Sobel height filter', () => {
    const w = 16;
    const h = 16;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const val = Math.round(((x + y) / (w + h - 2)) * 255);
        const o = (y * w + x) * 4;
        rgba[o] = val;
        rgba[o + 1] = val;
        rgba[o + 2] = val;
        rgba[o + 3] = 255;
      }
    }

    const { normalData, roughnessData } = computeSobelNormalAndRoughnessBuffers(rgba, w, h, {
      bumpStrength: 2.5,
      baseRoughness: 0.7,
      roughnessVariance: 0.2,
    });
    expect(normalData.length).toBe(w * h * 4);
    expect(roughnessData.length).toBe(w * h * 4);

    // Check interior texel normal points outward (+Z) and is normalized
    const idx = (8 * w + 8) * 4;
    const nx = (normalData[idx] / 255) * 2 - 1;
    const ny = (normalData[idx + 1] / 255) * 2 - 1;
    const nz = (normalData[idx + 2] / 255) * 2 - 1;
    expect(nz).toBeGreaterThan(0.2);
    expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 1);
    const rough = roughnessData[idx] / 255;
    expect(rough).toBeGreaterThanOrEqual(0.08);
    expect(rough).toBeLessThanOrEqual(0.98);
  });

  it('builds valid 3D assemblies for all 18 room types, 7 zombie tiers, 5 weapons, and 4 interior defenses', () => {
    const mats = new PbrMaterialLibrary();

    const roomTypes = Object.keys(ROOMS) as RoomType[];
    expect(roomTypes.length).toBe(18);
    for (const rt of roomTypes) {
      const built = buildUndergroundRoomMesh(rt, 3, mats, 2);
      expect(built.group.children.length).toBeGreaterThanOrEqual(4);
    }

    const tiers: ZombieTier[] = ['white', 'green', 'runner', 'armored', 'acid', 'howler', 'boss'];
    for (const tier of tiers) {
      const zRig = buildZombieMesh(tier, mats);
      expect(zRig.bodyMeshes.length).toBeGreaterThanOrEqual(8);
    }

    const weapons: WeaponId[] = ['pistol', 'crossbow', 'shotgun', 'pulse', 'railgun'];
    for (const wid of weapons) {
      const wMesh = buildWeaponMesh(wid, mats);
      expect(wMesh.group.children.length).toBeGreaterThanOrEqual(2);
      expect(wMesh.muzzleLocalX).toBeGreaterThan(0.25);
    }

    const defs: InteriorDefenseKind[] = [
      'auto_sentry',
      'laser_tripwire',
      'tesla_coil',
      'steel_barricade',
    ];
    for (const d of defs) {
      const dm = buildInteriorDefenseMesh(d, 2, mats);
      expect(dm.group.children.length).toBeGreaterThanOrEqual(2);
    }

    mats.dispose();
  });
});
