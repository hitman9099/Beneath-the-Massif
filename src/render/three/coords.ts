import * as THREE from 'three';
import type { WorldHitBox } from '../../systems/worldInteract';

/**
 * Physical scale factor: 50 world units (px) = 1.0 meter in Three.js space.
 * Standard floor height (180 px) = 3.6 m, rock cell width (80 px) = 1.6 m, survivor height (~90 px) = 1.8 m.
 */
export const WORLD_SCALE = 0.02;

/**
 * Perspective vertical FOV in degrees — cinematic telephoto 2.5D cutaway framing
 * that exposes real ceiling/floor depth without fisheye distortion at screen edges.
 */
export const CAMERA_FOV_DEG = 34;

/**
 * Z depth bounds of the bunker cutaway shell (in meters).
 * Front concrete cutaway slice sits at Z_CUT_FRONT, gameplay plane at Z = 0, back wall at Z_BACK_WALL.
 */
export const BUNKER_Z = {
  CUT_FRONT: 1.48,
  RAIL: 1.15,
  PLAY_PLANE: 0,
  PROP_FRONT: -0.45,
  PROP_MID: -1.15,
  PROP_BACK: -2.05,
  BACK_WALL: -3.25,
} as const;

const Z_ZERO_PLANE = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
const _raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
const _hit = new THREE.Vector3();

/** Convert 2D gameplay coordinates (x right, y down) to Three.js world coordinates (X right, Y up, Z forward). */
export function worldToThree(wx: number, wy: number, z = 0): THREE.Vector3 {
  return new THREE.Vector3(wx * WORLD_SCALE, -wy * WORLD_SCALE, z);
}

/** Convert Three.js world coordinates back to 2D gameplay coordinates (x right, y down). */
export function threeToWorld(vec: THREE.Vector3): { x: number; y: number } {
  return {
    x: vec.x / WORLD_SCALE,
    y: -vec.y / WORLD_SCALE,
  };
}

/** Convert a gameplay length/extent (world px) to meters. */
export function worldLen(px: number): number {
  return px * WORLD_SCALE;
}

/**
 * Compute perspective camera Z distance so the visible vertical height on the Z = 0 plane
 * matches `viewH / zoom` in legacy 2D world pixels.
 */
export function zoomToCameraDistance(zoom: number, viewH = 720, fovDeg = CAMERA_FOV_DEG): number {
  const safeZoom = Math.max(0.25, zoom);
  const visibleMetersH = (Math.max(360, viewH) / safeZoom) * WORLD_SCALE;
  const halfFovRad = THREE.MathUtils.degToRad(fovDeg * 0.5);
  return visibleMetersH / (2 * Math.tan(halfFovRad));
}

/**
 * Intersect a screen pointer coordinate against the Z = 0 gameplay plane using the active Three.js camera.
 * Ensures 3D clicks, hover hit-testing, projectile aiming, and underground box selection remain pixel-accurate.
 */
export function raycastScreenToWorld(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
  camera: THREE.Camera,
): { x: number; y: number } {
  const w = Math.max(1, rect.width);
  const h = Math.max(1, rect.height);
  _ndc.x = ((clientX - rect.left) / w) * 2 - 1;
  _ndc.y = -((clientY - rect.top) / h) * 2 + 1;
  _raycaster.setFromCamera(_ndc, camera);
  const intersected = _raycaster.ray.intersectPlane(Z_ZERO_PLANE, _hit);
  if (!intersected) {
    return {
      x: camera.position.x / WORLD_SCALE,
      y: -camera.position.y / WORLD_SCALE,
    };
  }
  return threeToWorld(_hit);
}

/** Project a gameplay world coordinate (at optional Z depth) into CSS pixel screen coordinates. */
export function projectWorldToScreen(
  wx: number,
  wy: number,
  z: number,
  camera: THREE.Camera,
  viewW: number,
  viewH: number,
): { x: number; y: number; visible: boolean } {
  const v = worldToThree(wx, wy, z);
  v.project(camera);
  return {
    x: (v.x * 0.5 + 0.5) * viewW,
    y: (-v.y * 0.5 + 0.5) * viewH,
    visible: v.z >= -1 && v.z <= 1,
  };
}

/** Project an axis-aligned 2D gameplay hitbox (lying on Z = z) into a screen-space rectangle. */
export function projectWorldBoxToScreen(
  box: WorldHitBox,
  camera: THREE.Camera,
  viewW: number,
  viewH: number,
  z = 0,
): { left: number; top: number; width: number; height: number; visible: boolean } {
  const tl = projectWorldToScreen(box.x, box.y, z, camera, viewW, viewH);
  const br = projectWorldToScreen(box.x + box.w, box.y + box.h, z, camera, viewW, viewH);
  const left = Math.min(tl.x, br.x);
  const right = Math.max(tl.x, br.x);
  const top = Math.min(tl.y, br.y);
  const bottom = Math.max(tl.y, br.y);
  return {
    left,
    top,
    width: Math.max(1, right - left),
    height: Math.max(1, bottom - top),
    visible: tl.visible || br.visible,
  };
}
