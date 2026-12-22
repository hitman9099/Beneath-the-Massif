import * as THREE from 'three';
import {
  type LoadedGlbAsset,
  normalizeBoneName,
  prepareGlbMeshes,
} from './glbLoader';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import type { WeaponId } from '../../core/types';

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
  reloadProgress?: number;
  weapon?: WeaponId;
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
 * in model space so FK limb deltas apply cleanly regardless of bone roll, and dynamically
 * aligns `weaponSocket` on `RightHand` so rifles/pistols stay shouldered & dead-on aim.
 */
export class SkinnedCharacterInstance {
  readonly root = new THREE.Group();
  readonly modelPivot = new THREE.Group();
  readonly weaponSocket = new THREE.Group();

  private meshes: THREE.Mesh[] = [];
  private bones = new Map<string, BoneRecord>();
  private hasRightHand = false;

  private tmpAxis = new THREE.Vector3();
  private tmpQuatA = new THREE.Quaternion();
  private tmpQuatB = new THREE.Quaternion();
  private tmpQuatC = new THREE.Quaternion();
  private tmpDelta = new THREE.Quaternion();
  private tmpPivotQuat = new THREE.Quaternion();
  private tmpHandQuat = new THREE.Quaternion();
  private tmpTargetGunQuat = new THREE.Quaternion();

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

    // Attach weaponSocket to righthand and compensate inherited Armature scale so attached
    // prop weapons keep exact 1:1 world meters. Orientation is aligned per-frame in applyPose.
    const rightHand = this.bones.get('righthand');
    if (rightHand) {
      this.hasRightHand = true;
      const handWorldQuat = new THREE.Quaternion();
      const handWorldScale = new THREE.Vector3();
      rightHand.bone.getWorldQuaternion(handWorldQuat);
      rightHand.bone.getWorldScale(handWorldScale);
      rightHand.bone.add(this.weaponSocket);
      this.weaponSocket.quaternion.copy(handWorldQuat).invert();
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
    this.tmpQuatB.multiply(this.tmpQuatA);
    this.tmpDelta
      .copy(rec.parentRestModelQuatInv)
      .multiply(this.tmpQuatB)
      .multiply(rec.parentRestModelQuat);
    rec.bone.quaternion.copy(this.tmpDelta).multiply(rec.restLocalQuat);
  }

  /**
   * Composes three sequential model-space rotations `(axis1, a1)` -> `(axis2, a2)` -> `(axis3, a3)`.
   */
  private setBoneModelDeltaTriple(
    key: string,
    axis1: THREE.Vector3,
    angle1: number,
    axis2: THREE.Vector3,
    angle2: number,
    axis3: THREE.Vector3,
    angle3: number,
  ): void {
    const rec = this.bones.get(key);
    if (!rec) return;
    this.tmpQuatA.setFromAxisAngle(axis1, angle1);
    this.tmpQuatB.setFromAxisAngle(axis2, angle2);
    this.tmpQuatC.setFromAxisAngle(axis3, angle3);
    this.tmpQuatC.multiply(this.tmpQuatB).multiply(this.tmpQuatA);
    this.tmpDelta
      .copy(rec.parentRestModelQuatInv)
      .multiply(this.tmpQuatC)
      .multiply(rec.parentRestModelQuat);
    rec.bone.quaternion.copy(this.tmpDelta).multiply(rec.restLocalQuat);
  }

  /**
   * Aligns `weaponSocket` cleanly in `modelPivot` space so the rifle barrel stays upright and
   * dead-on the aim ray regardless of bent-elbow / forearm bone roll.
   */
  private alignWeaponSocketInModelSpace(pitchX: number, yawY = 0, rollZ = 0): void {
    if (!this.hasRightHand) return;
    const rightHand = this.bones.get('righthand');
    if (!rightHand) return;

    this.modelPivot.updateMatrixWorld(true);
    this.modelPivot.getWorldQuaternion(this.tmpPivotQuat);
    rightHand.bone.getWorldQuaternion(this.tmpHandQuat);
    // handInModelQuat = inverse(pivotWorldQuat) * handWorldQuat
    this.tmpHandQuat.premultiply(this.tmpPivotQuat.invert());

    // Desired gun orientation in modelPivot space (+Z barrel forward, +Y up)
    this.tmpQuatA.setFromAxisAngle(AXIS_Z, rollZ);
    this.tmpQuatB.setFromAxisAngle(AXIS_X, pitchX);
    this.tmpQuatC.setFromAxisAngle(AXIS_Y, yawY);
    this.tmpTargetGunQuat.copy(this.tmpQuatC).multiply(this.tmpQuatB).multiply(this.tmpQuatA);

    this.weaponSocket.quaternion.copy(this.tmpHandQuat).invert().multiply(this.tmpTargetGunQuat);
  }

  applyPose(opts: SkinnedPoseOptions): void {
    this.resetPose();

    const phase = opts.walkPhase;
    const move = THREE.MathUtils.clamp(opts.moveRatio, 0, 1);
    const t = opts.elapsedTime ?? phase;
    const isZombie = opts.mode === 'zombie';

    // 1. Anatomically Grounded Bipedal Locomotion
    //    - Thigh: negative X swings forward (+Z), positive X trails backward (-Z)
    //    - Knee: positive X bends backward cleanly during mid-swing (cos(p - 0.35) > 0) and softens at stance
    //    - Foot: negative X dorsiflexes toes up on heel-strike, positive X pushes off toes at trail
    const strideAmp = isZombie ? 0.48 : 0.54;
    const sinL = Math.sin(phase);
    const cosL = Math.cos(phase);
    const sinR = -sinL;
    const cosR = -cosL;

    const swingKneeL = Math.max(0, Math.cos(phase - 0.35)) * (isZombie ? 0.65 : 0.8) * move;
    const stanceKneeL = Math.max(0, -cosL) * 0.14 * move;
    const baseFlex = isZombie ? 0.16 : 0.08;
    const kneeL = swingKneeL + stanceKneeL + baseFlex;

    const swingKneeR = Math.max(0, Math.cos(phase + Math.PI - 0.35)) * (isZombie ? 0.65 : 0.8) * move;
    const stanceKneeR = Math.max(0, -cosR) * 0.14 * move;
    const kneeR = swingKneeR + stanceKneeR + baseFlex;

    const footL = -sinL * 0.22 * move + Math.max(0, Math.cos(phase - 0.35)) * 0.16 * move;
    const footR = -sinR * 0.22 * move + Math.max(0, Math.cos(phase + Math.PI - 0.35)) * 0.16 * move;

    // Slight combat-ready staggered stance when Hero/Raider stands idle
    const idleStagger = !isZombie && (opts.mode === 'hero' || opts.mode === 'raider') ? (1 - move) * 0.12 : 0;

    this.setBoneModelDelta('leftupleg', AXIS_X, -sinL * strideAmp * move - idleStagger - (isZombie ? 0.1 : 0.04));
    this.setBoneModelDelta('leftleg', AXIS_X, kneeL);
    this.setBoneModelDelta('leftfoot', AXIS_X, footL);

    this.setBoneModelDelta('rightupleg', AXIS_X, -sinR * strideAmp * move + idleStagger - (isZombie ? 0.1 : 0.04));
    this.setBoneModelDelta('rightleg', AXIS_X, kneeR);
    this.setBoneModelDelta('rightfoot', AXIS_X, footR);

    // Subtle pelvic counter-yaw & natural vertical hip bob (lowest at wide stride, highest at mid-stance)
    const hipYaw = -sinL * (isZombie ? 0.14 : 0.11) * move;
    const hipRoll = sinL * 0.035 * move;
    this.setBoneModelDeltaPair('hips', AXIS_Y, hipYaw, AXIS_Z, hipRoll);

    const walkBob = (0.006 - Math.abs(sinL) * 0.046) * move;
    const idleBreath = Math.sin(t * 2.2) * 0.004 * (1 - move);
    this.modelPivot.position.y = walkBob + idleBreath;

    // 2. Spine, Head, and Upper-Body Action
    if (opts.mode === 'hero' || opts.mode === 'raider') {
      const aim = THREE.MathUtils.clamp(opts.localAim ?? 0, -0.85, 0.85);
      const recoil = opts.recoilKick ?? 0;
      const shove = opts.shoveThrust ?? 0;
      const reload = THREE.MathUtils.clamp(opts.reloadProgress ?? 0, 0, 1);
      const isPistol = opts.weapon === 'pistol';
      const breath = Math.sin(t * 2.2) * 0.018 * (1 - move);

      // Bladed CQB shooting torso: turn chest ~16 deg so right shoulder pockets the stock & left shoulder leads
      const torsoYaw = -0.28 - hipYaw * 0.65;
      const torsoLean = 0.08 + 0.06 * move + shove * 0.22 - recoil * 0.08 + breath;
      this.setBoneModelDeltaPair('spine', AXIS_Y, torsoYaw, AXIS_X, torsoLean);
      this.setBoneModelDelta('spine1', AXIS_X, -aim * 0.2);
      this.setBoneModelDeltaPair('head', AXIS_Y, -torsoYaw * 0.9, AXIS_X, THREE.MathUtils.clamp(-aim * 0.42, -0.38, 0.38));

      // Right trigger arm: bent elbow tucked beside ribs with right hand raised to chest/shoulder sight line (y ~ 1.32m)
      const aimPitchR = -aim * 0.62 - recoil * 0.18 + (reload > 0 ? 0.22 * Math.sin(reload * Math.PI) : 0);
      this.setBoneModelDeltaPair('rightshoulder', AXIS_Y, 0.16, AXIS_Z, 0.05);
      if (isPistol) {
        // Two-handed Weaver pistol stance (slightly extended forward, elbows softly flexed at chest height)
        this.setBoneModelDeltaTriple('rightarm', AXIS_Z, 0.42, AXIS_Y, 1.05, AXIS_X, aimPitchR - 0.12);
        this.setBoneModelDeltaPair('rightforearm', AXIS_Y, 0.56, AXIS_Z, -0.45);
      } else {
        // Shouldered tactical rifle / shotgun / pulse / railgun CQB stance (hand at y~1.32m, z~0.35m, buttstock seated in shoulder)
        this.setBoneModelDeltaTriple('rightarm', AXIS_Z, 0.52, AXIS_Y, 0.72, AXIS_X, aimPitchR - 0.04);
        this.setBoneModelDeltaPair('rightforearm', AXIS_Y, 1.15, AXIS_Z, -0.92);
      }

      // Left support arm: cradles rifle handguard at (x~0, y~1.30m, z~0.52m), dips on reload, or thrusts on melee shove
      if (shove > 0.05) {
        this.setBoneModelDeltaPair('leftshoulder', AXIS_Y, -0.25, AXIS_Z, -0.05);
        this.setBoneModelDeltaTriple('leftarm', AXIS_Z, -0.34, AXIS_Y, -1.35, AXIS_X, -0.18 - shove * 0.45);
        this.setBoneModelDeltaPair('leftforearm', AXIS_Y, -0.32, AXIS_Z, 0.18);
      } else if (reload > 0.02) {
        const dip = Math.sin(reload * Math.PI);
        this.setBoneModelDeltaPair('leftshoulder', AXIS_Y, -0.18, AXIS_Z, -0.08);
        this.setBoneModelDeltaTriple('leftarm', AXIS_Z, -0.78 - dip * 0.25, AXIS_Y, -0.92, AXIS_X, -0.22 + dip * 0.48);
        this.setBoneModelDeltaPair('leftforearm', AXIS_Y, -0.95, AXIS_Z, 0.42 - dip * 0.4);
      } else if (isPistol) {
        this.setBoneModelDeltaPair('leftshoulder', AXIS_Y, -0.28, AXIS_Z, -0.05);
        this.setBoneModelDeltaTriple('leftarm', AXIS_Z, -0.44, AXIS_Y, -1.16, AXIS_X, -aim * 0.62 - 0.12);
        this.setBoneModelDeltaPair('leftforearm', AXIS_Y, -0.64, AXIS_Z, 0.48);
      } else {
        // Reaches cleanly across torso to cradle the rifle barrel handguard
        this.setBoneModelDeltaPair('leftshoulder', AXIS_Y, -0.32, AXIS_Z, -0.05);
        this.setBoneModelDeltaTriple('leftarm', AXIS_Z, -0.56, AXIS_Y, -1.22, AXIS_X, -aim * 0.68 - 0.12);
        this.setBoneModelDeltaPair('leftforearm', AXIS_Y, -1.08, AXIS_Z, 0.72);
      }

      // Lock weaponSocket cleanly onto the exact aim ray in model space (no crooked forearm roll!)
      const gunPitchX = -aim - recoil * 0.26 + (reload > 0 ? 0.32 * Math.sin(reload * Math.PI) : 0);
      const gunRollZ = reload > 0 ? 0.36 * Math.sin(reload * Math.PI) : 0;
      this.alignWeaponSocketInModelSpace(gunPitchX, 0, gunRollZ);
    } else if (opts.mode === 'zombie') {
      const atk = opts.attackAnimTimer ?? 0;
      const lean = opts.lean ?? 0.2;
      if (atk > 0) {
        const swipe = Math.sin((1 - atk / 0.45) * Math.PI);
        this.setBoneModelDelta('spine', AXIS_X, lean + swipe * 0.26);
        this.setBoneModelDelta('head', AXIS_X, -0.15 + swipe * 0.25);
        this.setBoneModelDeltaPair('leftarm', AXIS_Z, -0.45, AXIS_X, -1.25 - swipe * 0.75);
        this.setBoneModelDeltaPair('rightarm', AXIS_Z, 0.45, AXIS_X, -1.25 - swipe * 0.75);
        this.setBoneModelDelta('leftforearm', AXIS_X, -0.38);
        this.setBoneModelDelta('rightforearm', AXIS_X, -0.38);
      } else {
        const swayL = Math.sin(phase) * 0.16 * move;
        const swayR = -Math.sin(phase) * 0.16 * move;
        const reachBias = opts.reach ?? 0.5;
        this.setBoneModelDeltaPair('spine', AXIS_X, lean, AXIS_Y, -hipYaw * 0.5);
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
      const wave = -2.35 + Math.sin(t * 5) * 0.28;
      this.setBoneModelDelta('leftarm', AXIS_Z, wave);
      this.setBoneModelDelta('rightarm', AXIS_Z, 1.24);
      this.setBoneModelDelta('rightforearm', AXIS_X, -0.18);
    } else {
      // survivor_indoor relaxed lowered arms with natural counter-swing
      const armSwing = Math.sin(phase) * 0.26 * move;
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
