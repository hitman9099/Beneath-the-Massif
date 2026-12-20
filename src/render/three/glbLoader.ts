import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

export interface LoadedGlbAsset {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

export type CharacterModelKey =
  | 'player'
  | 'survivor'
  | 'raider'
  | 'zombie_white'
  | 'zombie_green'
  | 'zombie_runner'
  | 'zombie_heavy'
  | 'zombie_boss';

export type PropModelKey =
  | 'brain_console'
  | 'monitor_wall'
  | 'airlock'
  | 'rest_cot'
  | 'blast_gate'
  | 'isolation_gate'
  | 'elevator_cab'
  | 'turret'
  | 'rooftop_laser'
  | 'drone'
  | 'shock_pylon'
  | 'bot'
  | 'warehouse'
  | 'water_purifier'
  | 'workshop'
  | 'hydroponics'
  | 'generator'
  | 'med_bay'
  | 'server_cluster'
  | 'supply_truck'
  | 'tactical_rifle';

export const CHARACTER_MODEL_URLS: Record<CharacterModelKey, string> = {
  player: '/assets/models/characters/player_rigged.glb',
  survivor: '/assets/models/characters/survivor_rigged.glb',
  raider: '/assets/models/characters/raider_rigged.glb',
  zombie_white: '/assets/models/characters/zombie_white_rigged.glb',
  zombie_green: '/assets/models/characters/zombie_green_rigged.glb',
  zombie_runner: '/assets/models/characters/zombie_runner_rigged.glb',
  zombie_heavy: '/assets/models/characters/zombie_heavy_rigged.glb',
  zombie_boss: '/assets/models/characters/zombie_boss_rigged.glb',
};

export const PROP_MODEL_URLS: Record<PropModelKey, string> = {
  brain_console: '/assets/models/props/brain_console.glb',
  monitor_wall: '/assets/models/props/monitor_wall.glb',
  airlock: '/assets/models/props/airlock.glb',
  rest_cot: '/assets/models/props/rest_cot.glb',
  blast_gate: '/assets/models/props/blast_gate.glb',
  isolation_gate: '/assets/models/props/isolation_gate.glb',
  elevator_cab: '/assets/models/props/elevator_cab.glb',
  turret: '/assets/models/props/turret.glb',
  rooftop_laser: '/assets/models/props/rooftop_laser.glb',
  drone: '/assets/models/props/drone.glb',
  shock_pylon: '/assets/models/props/shock_pylon.glb',
  bot: '/assets/models/props/bot.glb',
  warehouse: '/assets/models/props/warehouse.glb',
  water_purifier: '/assets/models/props/water_purifier.glb',
  workshop: '/assets/models/props/workshop.glb',
  hydroponics: '/assets/models/props/hydroponics.glb',
  generator: '/assets/models/props/generator.glb',
  med_bay: '/assets/models/props/med_bay.glb',
  server_cluster: '/assets/models/props/server_cluster.glb',
  supply_truck: '/assets/models/props/supply_truck.glb',
  tactical_rifle: '/assets/models/props/tactical_rifle.glb',
};

/**
 * Normalizes Mixamo bone names across Blender FBX/GLB naming conventions
 * (`mixamorig:LeftArm`, `mixamorigLeftArm`, `mixamorig_Left_Arm` -> `leftarm`).
 */
export function normalizeBoneName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/^mixamorig[:_.]?/i, '')
    .replace(/[:_.\-\s]+/g, '');
}

export interface PrepareGlbMeshOptions {
  castShadow?: boolean;
  receiveShadow?: boolean;
  frustumCulled?: boolean;
  envMapIntensity?: number;
  cloneMaterials?: boolean;
}

/**
 * Configures shadow casting/receiving, SkinnedMesh frustum culling, per-instance
 * material cloning (optional), and balanced PBR envMapIntensity on a loaded GLB hierarchy.
 */
export function prepareGlbMeshes(
  root: THREE.Object3D,
  opts: PrepareGlbMeshOptions = {},
): THREE.Mesh[] {
  const {
    castShadow = true,
    receiveShadow = true,
    frustumCulled = false,
    envMapIntensity = 0.78,
    cloneMaterials = false,
  } = opts;

  const meshes: THREE.Mesh[] = [];
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
      mesh.frustumCulled = frustumCulled;
    }

    const tuneMat = (mat: THREE.Material): THREE.Material => {
      const m = cloneMaterials ? mat.clone() : mat;
      const std = m as THREE.MeshStandardMaterial;
      if (typeof std.envMapIntensity === 'number') {
        std.envMapIntensity = envMapIntensity;
      }
      return m;
    };

    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map(tuneMat);
    } else if (mesh.material) {
      mesh.material = tuneMat(mesh.material);
    }

    meshes.push(mesh);
  });
  return meshes;
}

/**
 * Uniformly scales an arbitrary GLB subtree to fit inside `(maxW, maxH, maxD)`,
 * centers it on X/Z around `(0, 0)`, and places its lowest vertex on `y = groundY`.
 */
export function fitPropGlbToBox(
  obj: THREE.Object3D,
  maxW: number,
  maxH: number,
  maxD: number,
  groundY = 0,
): THREE.Group {
  const pivot = new THREE.Group();
  obj.position.set(0, 0, 0);
  obj.scale.set(1, 1, 1);
  obj.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(obj);
  if (!box.isEmpty()) {
    const size = new THREE.Vector3();
    box.getSize(size);
    const scaleFactor = Math.min(
      maxW / Math.max(1e-4, size.x),
      maxH / Math.max(1e-4, size.y),
      maxD / Math.max(1e-4, size.z),
    );
    obj.scale.multiplyScalar(scaleFactor);
    obj.updateMatrixWorld(true);

    const scaledBox = new THREE.Box3().setFromObject(obj);
    const center = new THREE.Vector3();
    scaledBox.getCenter(center);
    obj.position.x -= center.x;
    obj.position.z -= center.z;
    obj.position.y += groundY - scaledBox.min.y;
  }

  pivot.add(obj);
  pivot.updateMatrixWorld(true);
  return pivot;
}

/**
 * Asynchronous `.glb` override loader & cache.
 * Safely degrades to `null` in headless/Node test environments or when an asset fails to fetch.
 */
export class GlbOverrideCache {
  private loader = new GLTFLoader();
  private cache = new Map<string, Promise<LoadedGlbAsset | null>>();
  private resolved = new Map<string, LoadedGlbAsset | null>();

  load(url: string): Promise<LoadedGlbAsset | null> {
    const hit = this.cache.get(url);
    if (hit) return hit;

    if (typeof window === 'undefined') {
      const nil = Promise.resolve(null);
      this.cache.set(url, nil);
      this.resolved.set(url, null);
      return nil;
    }

    const p = new Promise<LoadedGlbAsset | null>((resolve) => {
      this.loader.load(
        url,
        (gltf: GLTF) => {
          const asset: LoadedGlbAsset = {
            scene: gltf.scene,
            animations: gltf.animations ?? [],
          };
          this.resolved.set(url, asset);
          resolve(asset);
        },
        undefined,
        () => {
          this.resolved.set(url, null);
          resolve(null);
        },
      );
    });
    this.cache.set(url, p);
    return p;
  }

  getLoaded(url: string): LoadedGlbAsset | null {
    return this.resolved.get(url) ?? null;
  }

  instantiateClone(asset: LoadedGlbAsset): THREE.Object3D {
    return SkeletonUtils.clone(asset.scene);
  }
}

/**
 * Warms all 8 rigged character models and 21 scene prop models concurrently in browser sessions.
 */
export function preloadAllGameModels(cache: GlbOverrideCache): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.resolve();
  }
  const urls = [
    ...Object.values(CHARACTER_MODEL_URLS),
    ...Object.values(PROP_MODEL_URLS),
  ];
  return Promise.all(urls.map((url) => cache.load(url))).then(() => undefined);
}
