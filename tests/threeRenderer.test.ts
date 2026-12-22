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
  CHARACTER_MODEL_URLS,
  PROP_MODEL_URLS,
  fitPropGlbToBox,
  normalizeBoneName,
} from '../src/render/three/glbLoader';
import { SkinnedCharacterInstance } from '../src/render/three/skinnedCharacter';
import {
  PbrMaterialLibrary,
  computeSobelNormalAndRoughnessBuffers,
} from '../src/render/three/pbrMaterials';
import { VfxSystem3D } from '../src/render/three/vfxSystem';
import {
  createElectricArcMaterial,
  createGroundScorchMaterial,
  createPlasmaBeamMaterial,
  createShockwaveRingMaterial,
  createVfxTexturePack,
} from '../src/render/three/vfxShaders';
import { createInitialState } from '../src/core/state';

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

  it('normalizes Mixamo bone names, defines all 29 GLB URLs, and fits prop bounding boxes onto groundY', () => {
    expect(Object.keys(CHARACTER_MODEL_URLS).length).toBe(8);
    expect(Object.keys(PROP_MODEL_URLS).length).toBe(21);

    expect(normalizeBoneName('mixamorig:LeftArm')).toBe('leftarm');
    expect(normalizeBoneName('mixamorigLeftArm')).toBe('leftarm');
    expect(normalizeBoneName('mixamorig_RightUpLeg')).toBe('rightupleg');
    expect(normalizeBoneName('mixamorig:Hips')).toBe('hips');

    const rawMesh = new THREE.Mesh(
      new THREE.BoxGeometry(4, 2, 1),
      new THREE.MeshStandardMaterial(),
    );
    rawMesh.position.set(5, 3, -4);
    const fitted = fitPropGlbToBox(rawMesh, 2, 1.5, 1, 0);
    const box = new THREE.Box3().setFromObject(fitted);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    expect(center.x).toBeCloseTo(0, 3);
    expect(center.z).toBeCloseTo(0, 3);
    expect(box.min.y).toBeCloseTo(0, 3);
    expect(size.x).toBeCloseTo(2, 3);
    expect(size.y).toBeLessThanOrEqual(1.501);
    expect(size.z).toBeLessThanOrEqual(1.001);
  });

  it('keeps Mixamo Armature rig upright (~1.74m) with 1:1 weaponSocket scale facing +X after hero pose', () => {
    // Replicate mia-rig Mixamo export hierarchy: Armature (scale=0.01, +90° X) -> Bones + SkinnedMesh
    const rootScene = new THREE.Group();
    const armature = new THREE.Group();
    armature.name = 'Armature';
    armature.scale.setScalar(0.01);
    armature.rotation.x = Math.PI * 0.5;
    rootScene.add(armature);

    const hips = new THREE.Bone();
    hips.name = 'mixamorig:Hips';
    hips.position.set(0, 0, -101);
    hips.rotation.x = -Math.PI * 0.5;
    armature.add(hips);

    const spine = new THREE.Bone();
    spine.name = 'mixamorig:Spine';
    spine.position.set(0, 20, 0);
    hips.add(spine);

    const head = new THREE.Bone();
    head.name = 'mixamorig:Head';
    head.position.set(0, 45, 0);
    spine.add(head);

    const legL = new THREE.Bone();
    legL.name = 'mixamorig:LeftUpLeg';
    legL.position.set(10, 0, 0);
    legL.rotation.z = Math.PI;
    hips.add(legL);

    const shinL = new THREE.Bone();
    shinL.name = 'mixamorig:LeftLeg';
    shinL.position.set(0, 45, 0);
    legL.add(shinL);

    const footL = new THREE.Bone();
    footL.name = 'mixamorig:LeftFoot';
    footL.position.set(0, 45, 0);
    shinL.add(footL);

    const shL = new THREE.Bone();
    shL.name = 'mixamorig:LeftShoulder';
    shL.position.set(10, 35, 0);
    spine.add(shL);
    const armL = new THREE.Bone();
    armL.name = 'mixamorig:LeftArm';
    armL.position.set(12, 0, 0);
    shL.add(armL);
    const foreL = new THREE.Bone();
    foreL.name = 'mixamorig:LeftForeArm';
    foreL.position.set(28, 0, 0);
    armL.add(foreL);
    const handL = new THREE.Bone();
    handL.name = 'mixamorig:LeftHand';
    handL.position.set(26, 0, 0);
    foreL.add(handL);

    const shR = new THREE.Bone();
    shR.name = 'mixamorig:RightShoulder';
    shR.position.set(-10, 35, 0);
    spine.add(shR);
    const armR = new THREE.Bone();
    armR.name = 'mixamorig:RightArm';
    armR.position.set(-12, 0, 0);
    shR.add(armR);
    const foreR = new THREE.Bone();
    foreR.name = 'mixamorig:RightForeArm';
    foreR.position.set(-28, 0, 0);
    armR.add(foreR);
    const handR = new THREE.Bone();
    handR.name = 'mixamorig:RightHand';
    handR.position.set(-26, 0, 0);
    foreR.add(handR);

    const meshGeo = new THREE.BoxGeometry(1.8, 1.86, 0.4);
    meshGeo.translate(0, 0.93, 0);
    const nVerts = meshGeo.attributes.position.count;
    meshGeo.setAttribute(
      'skinIndex',
      new THREE.Uint16BufferAttribute(new Uint16Array(nVerts * 4), 4),
    );
    const wArr = new Float32Array(nVerts * 4);
    for (let i = 0; i < nVerts; i++) wArr[i * 4] = 1;
    meshGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(wArr, 4));
    const skMesh = new THREE.SkinnedMesh(meshGeo, new THREE.MeshStandardMaterial());
    armature.add(skMesh);
    const bones = [hips, spine, head, legL, shinL, footL, shL, armL, foreL, handL, shR, armR, foreR, handR];
    const skeleton = new THREE.Skeleton(bones);
    skMesh.bind(skeleton, new THREE.Matrix4());
    rootScene.updateMatrixWorld(true);
    skeleton.calculateInverses();

    const inst = new SkinnedCharacterInstance({ scene: rootScene, animations: [] }, 1.74);
    inst.root.rotation.y = Math.PI * 0.5;
    inst.applyPose({ mode: 'hero', walkPhase: 0.7, moveRatio: 0.8, localAim: 0 });
    inst.root.updateMatrixWorld(true);

    const boneWorld = new Map<string, THREE.Vector3>();
    inst.root.traverse((o) => {
      const b = o as THREE.Bone;
      if (b.isBone) {
        const p = new THREE.Vector3();
        b.getWorldPosition(p);
        boneWorld.set(normalizeBoneName(b.name), p);
      }
    });

    const headP = boneWorld.get('head')!;
    const hipsP = boneWorld.get('hips')!;
    const leftFootP = boneWorld.get('leftfoot')!;
    const rightHandP = boneWorld.get('righthand')!;
    const leftHandP = boneWorld.get('lefthand')!;
    expect(headP.y).toBeGreaterThan(1.3);
    expect(headP.y).toBeLessThan(1.7);
    expect(hipsP.y).toBeGreaterThan(0.75);
    expect(hipsP.y).toBeLessThan(1.15);
    expect(leftFootP.y).toBeGreaterThan(0);
    expect(leftFootP.y).toBeLessThan(0.35);
    expect(rightHandP.x).toBeGreaterThan(hipsP.x + 0.15);
    expect(leftHandP.x).toBeGreaterThan(hipsP.x + 0.1);

    const wScale = new THREE.Vector3();
    const wQuat = new THREE.Quaternion();
    inst.weaponSocket.getWorldScale(wScale);
    inst.weaponSocket.getWorldQuaternion(wQuat);
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(wQuat);

    expect(wScale.x).toBeCloseTo(1, 1);
    expect(wScale.y).toBeCloseTo(1, 1);
    expect(wScale.z).toBeCloseTo(1, 1);
    expect(fwd.x).toBeGreaterThan(0.7);
  });

  it('runs three.quarks BatchedRenderer + custom GLSL shaders cleanly across gunfire, kills, lightning, orbital strike, and steam', () => {
    const texPack = createVfxTexturePack();
    expect(texPack.smokeCloud.image.width).toBe(128);
    expect(texPack.muzzleStar.image.width).toBe(128);
    expect(texPack.hotSpark.image.width).toBe(64);
    texPack.dispose();

    const arcMat = createElectricArcMaterial();
    const beamMat = createPlasmaBeamMaterial();
    const waveMat = createShockwaveRingMaterial();
    const scorchMat = createGroundScorchMaterial();
    expect(arcMat.uniforms.uTime).toBeDefined();
    expect(beamMat.uniforms.uColorOuter).toBeDefined();
    expect(waveMat.uniforms.uProgress).toBeDefined();
    expect(scorchMat.uniforms.uLifeRatio).toBeDefined();
    arcMat.dispose();
    beamMat.dispose();
    waveMat.dispose();
    scorchMat.dispose();

    const scene = new THREE.Scene();
    const mats = new PbrMaterialLibrary();
    const vfx = new VfxSystem3D(mats);
    scene.add(vfx.root);
    const s = createInitialState(121);
    const muzzle = new THREE.Vector3(2.0, 1.3, 0.12);

    // Baseline frame (gate open)
    s.shelter.outerGateOpen = true;
    s.zombies.push({
      id: 77,
      tier: 'acid',
      x: -140,
      y: 0,
      vx: 0,
      hp: 40,
      maxHp: 40,
      speed: 25,
      damage: 10,
      attackCd: 0,
      corroding: true,
      stunnedUntil: 0,
      hurtTimer: 0,
    });
    vfx.update(s, 0.016, muzzle);

    // Fire shotgun + hurt zombie + slam gate closed (hydraulic steam) + lightning strike (scorch crater)
    s.player.weapon = 'shotgun';
    s.player.recoilTimer = 0.16;
    s.zombies[0].hurtTimer = 0.16;
    s.shelter.outerGateOpen = false;
    if (s.weather) {
      s.weather.kind = 'storm';
      s.weather.intensity = 1;
      s.weather.lightningFlash = 0.9;
      s.weather.lightningX = -260;
    }
    vfx.update(s, 0.016, muzzle);

    // Kill zombie + fire railgun + trigger orbital plasma strike
    s.zombies.length = 0;
    s.player.weapon = 'railgun';
    s.player.recoilTimer = 0.0;
    vfx.update(s, 0.016, muzzle);
    s.player.recoilTimer = 0.16;
    if (s.shelter.superweapons) {
      s.shelter.superweapons.orbitalFlashTimer = 1.4;
    }
    vfx.update(s, 0.016, muzzle);

    expect(vfx.root.children.length).toBeGreaterThanOrEqual(8);
    vfx.dispose();
    mats.dispose();
  });
});
