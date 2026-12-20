import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

export interface LoadedGlbAsset {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

/**
 * Optional GLB override loader built to `godogen/threejs.md` conventions.
 * Caches loaded GLTF templates and instantiates skinned clones via `SkeletonUtils.clone()`
 * so multiple entities never share mutable bone matrices.
 */
export class GlbOverrideCache {
  private loader = new GLTFLoader();
  private cache = new Map<string, Promise<LoadedGlbAsset | null>>();

  load(url: string): Promise<LoadedGlbAsset | null> {
    const existing = this.cache.get(url);
    if (existing) return existing;

    const promise = new Promise<LoadedGlbAsset | null>((resolve) => {
      this.loader.load(
        url,
        (gltf: GLTF) => {
          gltf.scene.traverse((obj) => {
            if (obj instanceof THREE.Mesh) {
              obj.castShadow = true;
              obj.receiveShadow = true;
            }
          });
          resolve({ scene: gltf.scene, animations: gltf.animations ?? [] });
        },
        undefined,
        () => resolve(null),
      );
    });
    this.cache.set(url, promise);
    return promise;
  }

  instantiateClone(asset: LoadedGlbAsset): THREE.Object3D {
    return SkeletonUtils.clone(asset.scene);
  }
}
