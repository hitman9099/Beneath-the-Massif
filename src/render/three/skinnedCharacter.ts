import * as THREE from 'three';
import {
  type LoadedGlbAsset,
  normalizeBoneName,
  prepareGlbMeshes,
} from './glbLoader';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

export type CharacterPoseMode =
  | 'hero'
  | 'raider'
  | 'survivor_indoor'
  | 'survivor_field'
  | 'zombie';

export interface SkinnedPoseOptions {
  mode: CharacterPoseMode;
  walkPhase: number;
  moveRatio: number;
  localAim?: number;
  recoilKick?: number;
  shoveThrust?: number;
  attackAnimTimer?: number;
  reach?: number;
  lean?: number;
  baseEmissiveHex?: number;
  baseEmissiveIntensity?: number;
  hurt?: boolean;
  elapsedTime?: number;
}

interface BoneRecord {
  bone: THREE.Bone;
  restLocalQuat: THREE.Quaternion;
  parentRestModelQuat: THREE.Quaternion;
  parentRestModelQuatInv: THREE.Quaternion;
}

const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);

const TRACKED_BONE_KEYS = [
  'hips',
  'spine',
  'spine1',
  'spine2',
  'neck',
  'head',
  'leftshoulder',
  'leftarm',
  'leftforearm',
  'lefthand',
  'rightshoulder',
  'rightarm',
  'rightforearm',
  'righthand',
  'leftupleg',
  'leftleg',
  'leftfoot',
  'rightupleg',
  'rightleg',
  'rightfoot',
] as const;

/**
 * Runtime wrapper around a Mixamo-rigged character/zombie GLB cloned via `SkeletonUtils`.
 * Normalizes bind-pose height & grounding (`y = 0`, facing `+Z`), caches rest orientations
 * in model space so FK limb deltas apply cleanly regardless of bone roll, and exposes a
 * `weaponSocket` attached to `RightHand`.
 */
export class SkinnedCharacterInstance {
  readonly root = new THREE.Group();
  readonly modelPivot = new THREE.Group();
  readonly weaponSocket = new THREE.Group();

  private meshes: THREE.Mesh[] = [];
  private bones = new Map<string, BoneRecord>();

  private tmpAxis = new THREE.Vector3();
  private tmpQuatA = new THREE.Quaternion();
  private tmpQuatB = new THREE.Quaternion();
  private tmpDelta = new THREE.Quaternion();

  constructor(
    asset: LoadedGlbAsset,
    targetHeight: number,
    opts?: { envMapIntensity?: number },
  ) {
    const cloned = SkeletonUtils.clone(asset.scene);
    this.meshes = prepareGlbMeshes(cloned, {
      castShadow: true,
      receiveShadow: true,
      frustumCulled: false,
      envMapIntensity: opts?.envMapIntensity ?? 0.78,
      cloneMaterials: true,
    });

    // Keep glTF bind transforms intact (do NOT call skeleton.pose(), which ignores Armature's 0.01/+90X transform)
    cloned.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(cloned);
    if (!box.isEmpty()) {
      const size = new THREE.Vector3();
      box.getSize(size);
      const scale = targetHeight / Math.max(0.1, size.y);
      cloned.scale.multiplyScalar(scale);
      cloned.updateMatrixWorld(true);

      const scaledBox = new THREE.Box3().setFromObject(cloned);
      const center = new THREE.Vector3();
      scaledBox.getCenter(center);
      cloned.position.x -= center.x;
      cloned.position.z -= center.z;
      cloned.position.y += -scaledBox.min.y;
    }

    this.modelPivot.add(cloned);
    this.root.add(this.modelPivot);
    this.modelPivot.updateMatrixWorld(true);

    // Record bind-pose rest transforms relative to `modelPivot` (identity at construction)
    this.modelPivot.traverse((o) => {
      const bone = o as THREE.Bone;
      if (!bone.isBone) return;
      const key = normalizeBoneName(bone.name);
      if (this.bones.has(key)) return;
      const parentRestModelQuat = new THREE.Quaternion();
      if (bone.parent) {
        bone.parent.getWorldQuaternion(parentRestModelQuat);
      }
      this.bones.set(key, {
        bone,
        restLocalQuat: bone.quaternion.clone(),
        parentRestModelQuat: parentRestModelQuat.clone(),
        parentRestModelQuatInv: parentRestModelQuat.clone().invert(),
      });
    });

    // Attach weaponSocket to righthand pointing down the T-pose right-arm axis (-X in model space),
    // with +Y up, and compensate inherited Armature scale (0.01 * model normalize scale) so attached
    // prop weapons keep exact 1:1 world meters.
    const rightHand = this.bones.get('righthand');
    if (rightHand) {
      const handWorldQuat = new THREE.Quaternion();
      const handWorldScale = new THREE.Vector3();
      rightHand.bone.getWorldQuaternion(handWorldQuat);
      rightHand.bone.getWorldScale(handWorldScale);
      rightHand.bone.add(this.weaponSocket);
      const modelForwardToArmNegX = new THREE.Quaternion().setFromAxisAngle(
        AXIS_Y,
        -Math.PI * 0.5,
      );
      this.weaponSocket.quaternion
        .copy(handWorldQuat)
        .invert()
        .multiply(modelForwardToArmNegX);
      this.weaponSocket.scale.set(
        1 / Math.max(1e-4, handWorldScale.x),
        1 / Math.max(1e-4, handWorldScale.y),
        1 / Math.max(1e-4, handWorldScale.z),
      );
    } else {
      this.modelPivot.add(this.weaponSocket);
    }
  }

  /**
   * Resets all tracked bones to bind pose before applying an explicit pose.
   */
  resetPose(): void {
    for (const key of TRACKED_BONE_KEYS) {
      const rec = this.bones.get(key);
      if (rec) {
        rec.bone.quaternion.copy(rec.restLocalQuat);
      }
    }
    this.modelPivot.position.y = 0;
  }

  /**
   * Applies a single model-space rotation `(axisModel, angleRad)` relative to the bone's rest
   * orientation inside its parent frame.
   */
  private setBoneModelDelta(
    key: string,
    axisModel: THREE.Vector3,
    angleRad: number,
  ): void {
    const rec = this.bones.get(key);
    if (!rec || Math.abs(angleRad) < 1e-5) return;
    this.tmpAxis.copy(axisModel).applyQuaternion(rec.parentRestModelQuatInv).normalize();
    this.tmpDelta.setFromAxisAngle(this.tmpAxis, angleRad);
    rec.bone.quaternion.copy(this.tmpDelta).multiply(rec.restLocalQuat);
  }

  /**
   * Composes two sequential model-space rotations `(axis1, angle1)` followed by `(axis2, angle2)`
   * relative to the bone's bind pose.
   */
  private setBoneModelDeltaPair(
    key: string,
    axis1: THREE.Vector3,
    angle1: number,
    axis2: THREE.Vector3,
    angle2: number,
  ): void {
    const rec = this.bones.get(key);
    if (!rec) return;
    this.tmpQuatA.setFromAxisAngle(axis1, angle1);
    this.tmpQuatB.setFromAxisAngle(axis2, angle2);
    // qTotal = q2 * q1 in model rest frame -> transform into parent local space
    this.tmpQuatB.multiply(this.tmpQuatA);
    this.tmpDelta
      .copy(rec.parentRestModelQuatInv)
      .multiply(this.tmpQuatB)
      .multiply(rec.parentRestModelQuat);
    rec.bone.quaternion.copy(this.tmpDelta).multiply(rec.restLocalQuat);
  }

  applyPose(opts: SkinnedPoseOptions): void {
    this.resetPose();

    const phase = opts.walkPhase;
    const move = THREE.MathUtils.clamp(opts.moveRatio, 0, 1);

    // 1. Bipedal Locomotion (thighs pitch around +X, knees flex backward around +X > 0)
    const swing = Math.sin(phase) * 0.56 * move;
    const kneeL = Math.max(0, Math.sin(phase + 0.55)) * 0.72 * move + (opts.mode === 'zombie' ? 0.14 : 0.05);
    const kneeR = Math.max(0, -Math.sin(phase + 0.55)) * 0.72 * move + (opts.mode === 'zombie' ? 0.14 : 0.05);

    this.setBoneModelDelta('leftupleg', AXIS_X, -swing - (opts.mode === 'zombie' ? 0.08 : 0));
    this.setBoneModelDelta('leftleg', AXIS_X, kneeL);
    this.setBoneModelDelta('rightupleg', AXIS_X, swing - (opts.mode === 'zombie' ? 0.08 : 0));
    this.setBoneModelDelta('rightleg', AXIS_X, kneeR);

    const bob = Math.abs(Math.sin(phase)) * 0.028 * move;
    this.modelPivot.position.y = -bob;

    // 2. Spine, Head, and Upper-Body Action
    if (opts.mode === 'hero' || opts.mode === 'raider') {
      const aim = opts.localAim ?? 0;
      const recoil = opts.recoilKick ?? 0;
      const shove = opts.shoveThrust ?? 0;

      this.setBoneModelDelta('spine', AXIS_X, 0.06 * move + shove * 0.24);
      this.setBoneModelDelta('head', AXIS_X, THREE.MathUtils.clamp(-aim * 0.35, -0.35, 0.35));

      // Right arm: bring from -X T-pose forward (+Z) via +PI/2 around +Y, then aim up/down around +X
      const aimPitchX = -aim - recoil * 0.22;
      this.setBoneModelDeltaPair('rightarm', AXIS_Y, Math.PI * 0.48, AXIS_X, aimPitchX + 0.08);
      this.setBoneModelDelta('rightforearm', AXIS_X, 0);

      // Left arm: two-handed barrel support grip or melee shove thrust
      if (shove > 0.05) {
        this.setBoneModelDeltaPair('leftarm', AXIS_Y, -Math.PI * 0.48, AXIS_X, -0.25 - shove * 0.5);
        this.setBoneModelDelta('leftforearm', AXIS_Y, -0.35);
      } else {
        this.setBoneModelDeltaPair(
          'leftarm',
          AXIS_Z,
          -1.05,
          AXIS_X,
          -0.68 - aim * 0.5,
        );
        this.setBoneModelDelta('leftforearm', AXIS_Y, -0.58);
      }
    } else if (opts.mode === 'zombie') {
      const atk = opts.attackAnimTimer ?? 0;
      const lean = opts.lean ?? 0.2;
      if (atk > 0) {
        const swipe = Math.sin((1 - atk / 0.45) * Math.PI);
        this.setBoneModelDelta('spine', AXIS_X, lean + swipe * 0.26);
        this.setBoneModelDelta('head', AXIS_X, -0.15 + swipe * 0.25);
        // Double-arm downward/forward claw slam
        this.setBoneModelDeltaPair('leftarm', AXIS_Z, -0.45, AXIS_X, -1.25 - swipe * 0.75);
        this.setBoneModelDeltaPair('rightarm', AXIS_Z, 0.45, AXIS_X, -1.25 - swipe * 0.75);
        this.setBoneModelDelta('leftforearm', AXIS_X, -0.38);
        this.setBoneModelDelta('rightforearm', AXIS_X, -0.38);
      } else {
        const swayL = Math.sin(phase) * 0.14;
        const swayR = -Math.sin(phase) * 0.14;
        const reachBias = opts.reach ?? 0.5;
        this.setBoneModelDelta('spine', AXIS_X, lean);
        this.setBoneModelDelta('head', AXIS_X, -lean * 0.45);
        this.setBoneModelDeltaPair(
          'leftarm',
          AXIS_Z,
          -1.05,
          AXIS_X,
          -0.75 - reachBias * 0.35 + swayL,
        );
        this.setBoneModelDeltaPair(
          'rightarm',
          AXIS_Z,
          1.05,
          AXIS_X,
          -0.75 - reachBias * 0.35 + swayR,
        );
        this.setBoneModelDelta('leftforearm', AXIS_X, -0.32);
        this.setBoneModelDelta('rightforearm', AXIS_X, -0.32);
      }
    } else if (opts.mode === 'survivor_field') {
      const wave = -2.35 + Math.sin((opts.elapsedTime ?? phase) * 5) * 0.28;
      this.setBoneModelDelta('leftarm', AXIS_Z, wave);
      this.setBoneModelDelta('rightarm', AXIS_Z, 1.24);
      this.setBoneModelDelta('rightforearm', AXIS_X, -0.18);
    } else {
      // survivor_indoor relaxed lowered arms with natural counter-swing
      const armSwing = Math.sin(phase) * 0.24 * move;
      this.setBoneModelDeltaPair('leftarm', AXIS_Z, -1.22, AXIS_X, armSwing);
      this.setBoneModelDeltaPair('rightarm', AXIS_Z, 1.22, AXIS_X, -armSwing);
      this.setBoneModelDelta('leftforearm', AXIS_X, -0.2);
      this.setBoneModelDelta('rightforearm', AXIS_X, -0.2);
    }

    // 3. Hurt / Variant Emissive Highlighting (per-instance cloned materials)
    const hurt = Boolean(opts.hurt);
    const hex = hurt ? 0xef4444 : opts.baseEmissiveHex ?? 0x000000;
    const intensity = hurt ? 0.65 : opts.baseEmissiveIntensity ?? 0;

    for (const mesh of this.meshes) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        const std = m as THREE.MeshStandardMaterial;
        if (std.emissive) {
          std.emissive.setHex(hex);
          std.emissiveIntensity = intensity;
        }
      }
    }
  }
}
