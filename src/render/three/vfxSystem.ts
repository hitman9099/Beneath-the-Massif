import * as THREE from 'three';
import {
  ApplyForce,
  BatchedRenderer,
  Bezier,
  ColorOverLife,
  ColorRange,
  ConeEmitter,
  ConstantColor,
  ConstantValue,
  Gradient,
  IntervalValue,
  Matrix4 as QMatrix4,
  ParticleSystem,
  PiecewiseBezier,
  PointEmitter,
  RenderMode,
  RotationOverLife,
  SizeOverLife,
  SpeedOverLife,
  SphereEmitter,
  Vector3 as QVec3,
  Vector4 as QVec4,
  type EmissionState,
} from 'three.quarks';
import { WORLD } from '../../core/constants';
import type { GameState, WeaponId, ZombieTier } from '../../core/types';
import { worldLen } from './coords';
import type { PbrMaterialLibrary } from './pbrMaterials';
import {
  createGroundScorchMaterial,
  createPlasmaBeamMaterial,
  createShockwaveRingMaterial,
  createVfxTexturePack,
  type VfxTexturePack,
} from './vfxShaders';

interface ShellCasing {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  life: number;
  floorY: number;
  colorHex: number;
}

interface ShockwaveInstance {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  life: number;
  maxLife: number;
  maxScale: number;
}

interface ScorchDecalInstance {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  life: number;
  maxLife: number;
}

const WEAPON_MUZZLE_STYLE: Record<
  WeaponId,
  {
    color: number;
    lightIntensity: number;
    scale: number;
    sparks: number;
    smokeCount: number;
    shellColor: number | null;
    useElectric: boolean;
  }
> = {
  pistol: {
    color: 0xfef08a,
    lightIntensity: 36,
    scale: 1.0,
    sparks: 10,
    smokeCount: 3,
    shellColor: 0xeab308,
    useElectric: false,
  },
  crossbow: {
    color: 0x6ee7b7,
    lightIntensity: 14,
    scale: 0.62,
    sparks: 5,
    smokeCount: 1,
    shellColor: null,
    useElectric: true,
  },
  shotgun: {
    color: 0xfb923c,
    lightIntensity: 58,
    scale: 1.85,
    sparks: 20,
    smokeCount: 7,
    shellColor: 0xdc2626,
    useElectric: false,
  },
  pulse: {
    color: 0x38bdf8,
    lightIntensity: 50,
    scale: 1.4,
    sparks: 14,
    smokeCount: 2,
    shellColor: 0x38bdf8,
    useElectric: true,
  },
  railgun: {
    color: 0xf0abfc,
    lightIntensity: 78,
    scale: 2.25,
    sparks: 24,
    smokeCount: 5,
    shellColor: null,
    useElectric: true,
  },
};

function makeLinearSizeCurve(start: number, end: number): PiecewiseBezier {
  return new PiecewiseBezier([
    [new Bezier(start, start + (end - start) * 0.33, start + (end - start) * 0.66, end), 0],
  ]);
}

function makeBurstEmissionState(count: number): EmissionState {
  return {
    isBursting: false,
    burstParticleIndex: 0,
    burstParticleCount: 0,
    burstIndex: 0,
    burstWaveIndex: 0,
    time: 0,
    waitEmiting: count,
    travelDistance: 0,
  };
}

/**
 * Next-Gen 3D VFX Engine powered by `three.quarks` GPU BatchedRenderer + Custom GLSL Shaders:
 * - GPU-batched soft smoke/steam/mist clouds, stretched ballistic sparks, blood/acid splatters,
 *   electric plasma arcs, weapon muzzle bursts, and warm sanctuary dust motes (`three.quarks`)
 * - Custom GLSL Helical Plasma Orbital Strike pillar, Turbulent Plasma Shockwave Rings,
 *   and Glowing Ground Scorch / Blast Crater Decals
 * - 3D gravity-bounced metallic shell casings (`InstancedMesh`)
 */
export class VfxSystem3D {
  readonly root = new THREE.Group();

  private textures: VfxTexturePack;
  private batchRenderer: BatchedRenderer;
  private managedSystems: ParticleSystem[] = [];

  // Specialized `three.quarks` ParticleSystems (driven via world-space burst matrix)
  private psHotSparks: ParticleSystem;
  private psElectricSparks: ParticleSystem;
  private psBloodSplatter: ParticleSystem;
  private psAcidSplatter: ParticleSystem;
  private psSoftSmoke: ParticleSystem;
  private psHydraulicSteam: ParticleSystem;
  private psMuzzleBurst: ParticleSystem;
  private psSanctuaryDust: ParticleSystem;

  private muzzleFlashLight: THREE.PointLight;
  private muzzleGroup = new THREE.Group();
  private muzzleCoreMat: THREE.MeshBasicMaterial;
  private muzzleFlareMat: THREE.MeshBasicMaterial;
  private prevRecoilTimer = 0;

  private tracerPool: THREE.Mesh[] = [];
  private tracerGroup = new THREE.Group();

  private projectilePool: THREE.Mesh[] = [];
  private projectileGroup = new THREE.Group();

  // GLSL Shockwave Rings (both synced from state.sonicPulses & transient local bursts)
  private pulsePool: Array<{ mesh: THREE.Mesh; mat: THREE.ShaderMaterial }> = [];
  private pulseGroup = new THREE.Group();
  private shockwaves: ShockwaveInstance[] = [];
  private shockwaveGroup = new THREE.Group();
  private shockwaveGeo = new THREE.PlaneGeometry(2, 2);

  // GLSL Ground Scorch / Blast Crater Decals
  private scorches: ScorchDecalInstance[] = [];
  private scorchGroup = new THREE.Group();
  private scorchGeo = new THREE.PlaneGeometry(1, 1);

  // GLSL Helical Plasma Orbital Strike Beam
  private orbitalBeam: THREE.Mesh;
  private orbitalMat: THREE.ShaderMaterial;
  private prevOrbitalFlash = 0;

  // 3D Floor-Bouncing Metallic Shell Casings
  private shells: ShellCasing[] = [];
  private shellInstanced: THREE.InstancedMesh;

  private dummy = new THREE.Object3D();
  private tmpColor = new THREE.Color();
  private tmpThreeMat4 = new THREE.Matrix4();
  private tmpQuarksMat4 = new QMatrix4();
  private tmpPos = new THREE.Vector3();
  private tmpQuat = new THREE.Quaternion();
  private tmpScale = new THREE.Vector3(1, 1, 1);
  private upAxis = new THREE.Vector3(0, 1, 0);
  private zAxis = new THREE.Vector3(0, 0, 1);

  private prevZombieMap = new Map<number, { x: number; y: number; tier: ZombieTier; hurt: number }>();
  private prevRaiderHurt = new Map<number, number>();
  private prevGateImpact = 0;
  private prevOuterGateOpen: boolean | null = null;
  private prevLightningFlash = 0;
  private envSparkAcc = 0;

  constructor(mats: PbrMaterialLibrary) {
    void mats;

    this.textures = createVfxTexturePack();
    this.batchRenderer = new BatchedRenderer();
    this.batchRenderer.frustumCulled = false;
    this.root.add(this.batchRenderer);

    // Build all GPU-batched `three.quarks` ParticleSystems
    this.psHotSparks = this.registerQuarksSystem(this.createHotSparksSystem());
    this.psElectricSparks = this.registerQuarksSystem(this.createElectricSparksSystem());
    this.psBloodSplatter = this.registerQuarksSystem(this.createBloodSplatterSystem());
    this.psAcidSplatter = this.registerQuarksSystem(this.createAcidSplatterSystem());
    this.psSoftSmoke = this.registerQuarksSystem(this.createSoftSmokeSystem());
    this.psHydraulicSteam = this.registerQuarksSystem(this.createHydraulicSteamSystem());
    this.psMuzzleBurst = this.registerQuarksSystem(this.createMuzzleBurstSystem());
    this.psSanctuaryDust = this.registerQuarksSystem(this.createSanctuaryDustSystem());
    this.psSanctuaryDust.emitter.position.set(worldLen(520), 1.85, -1.1);

    // Dynamic muzzle PointLight + immediate single-frame flash star anchored to 3D barrel
    this.muzzleFlashLight = new THREE.PointLight(0xfde047, 0, 16, 1.75);
    this.root.add(this.muzzleFlashLight);

    this.muzzleCoreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.muzzleFlareMat = new THREE.MeshBasicMaterial({
      map: this.textures.muzzleStar,
      color: 0xfef08a,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const core = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), this.muzzleCoreMat);
    core.position.y = 0.08;
    this.muzzleGroup.add(core);
    const finGeo = new THREE.PlaneGeometry(0.66, 0.54);
    for (let i = 0; i < 3; i++) {
      const fin = new THREE.Mesh(finGeo, this.muzzleFlareMat);
      fin.position.y = 0.22;
      fin.rotation.y = (i * Math.PI) / 3;
      this.muzzleGroup.add(fin);
    }
    this.muzzleGroup.visible = false;
    this.root.add(this.muzzleGroup);

    this.root.add(this.tracerGroup);
    this.root.add(this.projectileGroup);
    this.root.add(this.pulseGroup);
    this.root.add(this.shockwaveGroup);
    this.root.add(this.scorchGroup);

    // GLSL Volumetric Helical Plasma Orbital Strike Pillar
    this.orbitalMat = createPlasmaBeamMaterial({
      coreHex: 0xf0f9ff,
      outerHex: 0x0ea5e9,
      speed: 24.0,
      intensity: 2.35,
    });
    this.orbitalBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(1.35, 1.85, 44, 24, 1, true),
      this.orbitalMat,
    );
    this.orbitalBeam.position.set(worldLen(-580), 21, -0.35);
    this.orbitalBeam.visible = false;
    this.root.add(this.orbitalBeam);

    // 3D Floor-Bouncing Metallic Shell Casings
    const shellGeo = new THREE.CylinderGeometry(0.024, 0.024, 0.08, 6);
    const shellMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      metalness: 0.85,
      roughness: 0.24,
      emissive: 0x3f2e08,
      emissiveIntensity: 0.3,
    });
    this.shellInstanced = new THREE.InstancedMesh(shellGeo, shellMat, 80);
    this.shellInstanced.frustumCulled = false;
    this.root.add(this.shellInstanced);
  }

  private registerQuarksSystem(ps: ParticleSystem): ParticleSystem {
    this.managedSystems.push(ps);
    this.batchRenderer.addSystem(ps);
    this.root.add(ps.emitter);
    return ps;
  }

  private createHotSparksSystem(): ParticleSystem {
    const mat = new THREE.MeshBasicMaterial({
      map: this.textures.hotSpark,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    return new ParticleSystem({
      duration: 5,
      looping: true,
      autoDestroy: false,
      onlyUsedByOther: true,
      worldSpace: true,
      shape: new ConeEmitter({ radius: 0.04, angle: 0.65, thickness: 1 }),
      startLife: new IntervalValue(0.22, 0.56),
      startSpeed: new IntervalValue(4.2, 9.8),
      startSize: new IntervalValue(0.11, 0.24),
      startColor: new ColorRange(new QVec4(1, 0.96, 0.72, 1), new QVec4(1, 0.62, 0.16, 1)),
      emissionOverTime: new ConstantValue(0),
      renderMode: RenderMode.StretchedBillBoard,
      rendererEmitterSettings: { speedFactor: 0.22, lengthFactor: 1.5 },
      material: mat,
      behaviors: [
        new ApplyForce(new QVec3(0, -1, 0), new ConstantValue(14.5)),
        new ColorOverLife(
          new Gradient(
            [
              [new QVec3(1, 0.96, 0.8), 0],
              [new QVec3(1, 0.58, 0.12), 0.45],
              [new QVec3(0.85, 0.18, 0.04), 1],
            ],
            [
              [1, 0],
              [0.9, 0.65],
              [0, 1],
            ],
          ),
        ),
        new SizeOverLife(makeLinearSizeCurve(1.1, 0.25)),
      ],
    });
  }

  private createElectricSparksSystem(): ParticleSystem {
    const mat = new THREE.MeshBasicMaterial({
      map: this.textures.hotSpark,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    return new ParticleSystem({
      duration: 5,
      looping: true,
      autoDestroy: false,
      onlyUsedByOther: true,
      worldSpace: true,
      shape: new ConeEmitter({ radius: 0.06, angle: 0.95, thickness: 1 }),
      startLife: new IntervalValue(0.18, 0.44),
      startSpeed: new IntervalValue(3.4, 8.6),
      startSize: new IntervalValue(0.12, 0.26),
      startColor: new ColorRange(new QVec4(0.82, 0.96, 1, 1), new QVec4(0.28, 0.72, 1, 1)),
      emissionOverTime: new ConstantValue(0),
      renderMode: RenderMode.StretchedBillBoard,
      rendererEmitterSettings: { speedFactor: 0.2, lengthFactor: 1.65 },
      material: mat,
      behaviors: [
        new ApplyForce(new QVec3(0, -1, 0), new ConstantValue(7.0)),
        new ColorOverLife(
          new Gradient(
            [
              [new QVec3(0.95, 0.98, 1), 0],
              [new QVec3(0.25, 0.78, 1), 0.5],
              [new QVec3(0.65, 0.35, 1), 1],
            ],
            [
              [1, 0],
              [0.85, 0.6],
              [0, 1],
            ],
          ),
        ),
        new SizeOverLife(makeLinearSizeCurve(1.0, 0.2)),
      ],
    });
  }

  private createBloodSplatterSystem(): ParticleSystem {
    const mat = new THREE.MeshBasicMaterial({
      map: this.textures.bloodSplatter,
      blending: THREE.NormalBlending,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    return new ParticleSystem({
      duration: 5,
      looping: true,
      autoDestroy: false,
      onlyUsedByOther: true,
      worldSpace: true,
      shape: new ConeEmitter({ radius: 0.1, angle: 0.75, thickness: 1 }),
      startLife: new IntervalValue(0.28, 0.62),
      startSpeed: new IntervalValue(2.4, 6.2),
      startSize: new IntervalValue(0.24, 0.56),
      startRotation: new IntervalValue(0, Math.PI * 2),
      startColor: new ColorRange(new QVec4(0.88, 0.1, 0.12, 0.92), new QVec4(0.55, 0.04, 0.06, 0.85)),
      emissionOverTime: new ConstantValue(0),
      renderMode: RenderMode.BillBoard,
      material: mat,
      behaviors: [
        new ApplyForce(new QVec3(0, -1, 0), new ConstantValue(11.5)),
        new SizeOverLife(makeLinearSizeCurve(0.65, 1.55)),
        new RotationOverLife(new IntervalValue(-2.5, 2.5)),
        new ColorOverLife(
          new Gradient(
            [
              [new QVec3(0.92, 0.12, 0.14), 0],
              [new QVec3(0.42, 0.03, 0.05), 1],
            ],
            [
              [0.92, 0],
              [0.75, 0.55],
              [0, 1],
            ],
          ),
        ),
      ],
    });
  }

  private createAcidSplatterSystem(): ParticleSystem {
    const mat = new THREE.MeshBasicMaterial({
      map: this.textures.bloodSplatter,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    return new ParticleSystem({
      duration: 5,
      looping: true,
      autoDestroy: false,
      onlyUsedByOther: true,
      worldSpace: true,
      shape: new SphereEmitter({ radius: 0.14, thickness: 1 }),
      startLife: new IntervalValue(0.32, 0.68),
      startSpeed: new IntervalValue(2.2, 5.8),
      startSize: new IntervalValue(0.26, 0.62),
      startRotation: new IntervalValue(0, Math.PI * 2),
      startColor: new ColorRange(new QVec4(0.65, 1.0, 0.18, 0.95), new QVec4(0.35, 0.82, 0.1, 0.85)),
      emissionOverTime: new ConstantValue(0),
      renderMode: RenderMode.BillBoard,
      material: mat,
      behaviors: [
        new ApplyForce(new QVec3(0, -1, 0), new ConstantValue(9.0)),
        new SizeOverLife(makeLinearSizeCurve(0.6, 1.65)),
        new RotationOverLife(new IntervalValue(-3.0, 3.0)),
        new ColorOverLife(
          new Gradient(
            [
              [new QVec3(0.75, 1.0, 0.22), 0],
              [new QVec3(0.2, 0.65, 0.08), 1],
            ],
            [
              [0.9, 0],
              [0.7, 0.5],
              [0, 1],
            ],
          ),
        ),
      ],
    });
  }

  private createSoftSmokeSystem(): ParticleSystem {
    const mat = new THREE.MeshBasicMaterial({
      map: this.textures.smokeCloud,
      blending: THREE.NormalBlending,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    return new ParticleSystem({
      duration: 5,
      looping: true,
      autoDestroy: false,
      onlyUsedByOther: true,
      worldSpace: true,
      shape: new SphereEmitter({ radius: 0.14, thickness: 1 }),
      startLife: new IntervalValue(0.65, 1.45),
      startSpeed: new IntervalValue(0.6, 2.2),
      startSize: new IntervalValue(0.42, 0.92),
      startRotation: new IntervalValue(0, Math.PI * 2),
      startColor: new ColorRange(new QVec4(0.76, 0.8, 0.85, 0.42), new QVec4(0.45, 0.5, 0.56, 0.34)),
      emissionOverTime: new ConstantValue(0),
      renderMode: RenderMode.BillBoard,
      material: mat,
      behaviors: [
        new ApplyForce(new QVec3(0, 1, 0), new ConstantValue(1.4)),
        new SpeedOverLife(makeLinearSizeCurve(1.0, 0.18)),
        new SizeOverLife(makeLinearSizeCurve(0.65, 2.35)),
        new RotationOverLife(new IntervalValue(-1.1, 1.1)),
        new ColorOverLife(
          new Gradient(
            [
              [new QVec3(0.82, 0.86, 0.9), 0],
              [new QVec3(0.32, 0.36, 0.42), 1],
            ],
            [
              [0.0, 0],
              [0.44, 0.16],
              [0.24, 0.65],
              [0, 1],
            ],
          ),
        ),
      ],
    });
  }

  private createHydraulicSteamSystem(): ParticleSystem {
    const mat = new THREE.MeshBasicMaterial({
      map: this.textures.smokeCloud,
      blending: THREE.NormalBlending,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    return new ParticleSystem({
      duration: 5,
      looping: true,
      autoDestroy: false,
      onlyUsedByOther: true,
      worldSpace: true,
      shape: new ConeEmitter({ radius: 0.15, angle: 0.58, thickness: 1 }),
      startLife: new IntervalValue(0.85, 1.65),
      startSpeed: new IntervalValue(1.6, 3.8),
      startSize: new IntervalValue(0.55, 1.15),
      startRotation: new IntervalValue(0, Math.PI * 2),
      startColor: new ColorRange(new QVec4(0.86, 0.95, 1.0, 0.5), new QVec4(0.72, 0.86, 0.96, 0.38)),
      emissionOverTime: new ConstantValue(0),
      renderMode: RenderMode.BillBoard,
      material: mat,
      behaviors: [
        new ApplyForce(new QVec3(0, 1, 0), new ConstantValue(1.2)),
        new SpeedOverLife(makeLinearSizeCurve(1.0, 0.15)),
        new SizeOverLife(makeLinearSizeCurve(0.6, 2.65)),
        new RotationOverLife(new IntervalValue(-1.4, 1.4)),
        new ColorOverLife(
          new Gradient(
            [
              [new QVec3(0.92, 0.98, 1.0), 0],
              [new QVec3(0.76, 0.88, 0.96), 1],
            ],
            [
              [0.0, 0],
              [0.52, 0.15],
              [0.28, 0.65],
              [0, 1],
            ],
          ),
        ),
      ],
    });
  }

  private createMuzzleBurstSystem(): ParticleSystem {
    const mat = new THREE.MeshBasicMaterial({
      map: this.textures.muzzleStar,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    return new ParticleSystem({
      duration: 5,
      looping: true,
      autoDestroy: false,
      onlyUsedByOther: true,
      worldSpace: true,
      shape: new PointEmitter(),
      startLife: new IntervalValue(0.06, 0.11),
      startSpeed: new IntervalValue(0.8, 2.2),
      startSize: new IntervalValue(0.55, 1.05),
      startRotation: new IntervalValue(0, Math.PI * 2),
      startColor: new ColorRange(new QVec4(1, 0.96, 0.78, 1), new QVec4(1, 0.74, 0.25, 0.95)),
      emissionOverTime: new ConstantValue(0),
      renderMode: RenderMode.BillBoard,
      material: mat,
      behaviors: [
        new SizeOverLife(makeLinearSizeCurve(1.25, 0.15)),
        new ColorOverLife(
          new Gradient(
            [
              [new QVec3(1, 0.98, 0.9), 0],
              [new QVec3(1, 0.56, 0.12), 1],
            ],
            [
              [1, 0],
              [0, 1],
            ],
          ),
        ),
      ],
    });
  }

  private createSanctuaryDustSystem(): ParticleSystem {
    const mat = new THREE.MeshBasicMaterial({
      map: this.textures.softGlow,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    return new ParticleSystem({
      duration: 8,
      looping: true,
      prewarm: true,
      autoDestroy: false,
      worldSpace: true,
      shape: new SphereEmitter({ radius: 9.5, thickness: 1 }),
      startLife: new IntervalValue(4.5, 8.0),
      startSpeed: new IntervalValue(0.05, 0.18),
      startSize: new IntervalValue(0.055, 0.12),
      startColor: new ConstantColor(new QVec4(1.0, 0.94, 0.76, 0.36)),
      emissionOverTime: new ConstantValue(7.5),
      renderMode: RenderMode.BillBoard,
      material: mat,
      behaviors: [
        new ApplyForce(new QVec3(0, 1, 0), new ConstantValue(0.04)),
        new ColorOverLife(
          new Gradient(
            [
              [new QVec3(1.0, 0.95, 0.78), 0],
              [new QVec3(0.95, 0.85, 0.62), 1],
            ],
            [
              [0, 0],
              [0.42, 0.3],
              [0.36, 0.72],
              [0, 1],
            ],
          ),
        ),
      ],
    });
  }

  /**
   * Emits a world-space GPU particle burst via `three.quarks` oriented along `dir` (+Z local emitter axis).
   */
  private emitQuarksBurst(
    ps: ParticleSystem,
    count: number,
    tx: number,
    ty: number,
    tz: number,
    dirX = 0,
    dirY = 1,
    dirZ = 0,
    scale = 1,
  ): void {
    if (count <= 0) return;
    this.tmpPos.set(tx, ty, tz);
    const dLen = Math.hypot(dirX, dirY, dirZ);
    if (dLen > 0.001) {
      const dir = new THREE.Vector3(dirX / dLen, dirY / dLen, dirZ / dLen);
      this.tmpQuat.setFromUnitVectors(this.zAxis, dir);
    } else {
      this.tmpQuat.identity();
    }
    this.tmpScale.setScalar(scale);
    this.tmpThreeMat4.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
    const srcEl = this.tmpThreeMat4.elements;
    const dstEl = this.tmpQuarksMat4.elements;
    for (let i = 0; i < 16; i++) dstEl[i] = srcEl[i];
    ps.emit(0, makeBurstEmissionState(count), this.tmpQuarksMat4);
  }

  private emitShellCasing(
    tx: number,
    ty: number,
    tz: number,
    facing: 1 | -1,
    floorY: number,
    colorHex: number,
  ): void {
    if (this.shells.length >= 80) this.shells.shift();
    this.shells.push({
      x: tx - facing * 0.24,
      y: ty + 0.04,
      z: tz + 0.06,
      vx: -facing * (1.7 + Math.random() * 1.5),
      vy: 2.3 + Math.random() * 1.4,
      vz: 0.45 + Math.random() * 0.9,
      rx: Math.random() * 6,
      ry: Math.random() * 6,
      rz: Math.random() * 6,
      vrx: (Math.random() - 0.5) * 18,
      vry: (Math.random() - 0.5) * 18,
      vrz: (Math.random() - 0.5) * 20,
      life: 2.6 + Math.random() * 0.8,
      floorY,
      colorHex,
    });
  }

  private spawnShockwave(
    tx: number,
    ty: number,
    tz: number,
    maxScale: number,
    colorHex: number,
    life = 0.34,
    normal?: THREE.Vector3,
  ): void {
    if (this.shockwaves.length >= 20) {
      const old = this.shockwaves.shift()!;
      this.shockwaveGroup.remove(old.mesh);
      old.mat.dispose();
    }
    const mat = createShockwaveRingMaterial(colorHex);
    const mesh = new THREE.Mesh(this.shockwaveGeo, mat);
    mesh.position.set(tx, ty, tz);
    if (normal) {
      mesh.quaternion.setFromUnitVectors(this.zAxis, normal.clone().normalize());
    }
    mesh.scale.setScalar(maxScale);
    this.shockwaveGroup.add(mesh);
    this.shockwaves.push({ mesh, mat, life, maxLife: life, maxScale });
  }

  private spawnGroundScorch(wx: number, sizeMeters: number, emberHex: number, life = 4.6): void {
    if (this.scorches.length >= 14) {
      const old = this.scorches.shift()!;
      this.scorchGroup.remove(old.mesh);
      old.mat.dispose();
    }
    const mat = createGroundScorchMaterial(emberHex);
    const mesh = new THREE.Mesh(this.scorchGeo, mat);
    mesh.rotation.x = -Math.PI * 0.5;
    mesh.position.set(worldLen(wx), 0.035, -0.1 + (Math.random() - 0.5) * 0.6);
    mesh.scale.set(sizeMeters, sizeMeters * 0.72, 1);
    this.scorchGroup.add(mesh);
    this.scorches.push({ mesh, mat, life, maxLife: life });
  }

  private isMountedInScene(): boolean {
    let p: THREE.Object3D | null = this.root;
    while (p.parent) p = p.parent;
    return p.type === 'Scene';
  }

  update(state: GameState, dt: number, muzzleThreePos: THREE.Vector3): void {
    const weapon = state.player.weapon;
    const style = WEAPON_MUZZLE_STYLE[weapon] ?? WEAPON_MUZZLE_STYLE.pistol;
    const playerFloorThreeY = -worldLen(state.player.y);

    // 1. Weapon firing: `three.quarks` muzzle burst + directional stretched sparks + gunpowder smoke + shells
    const rec = state.player.recoilTimer ?? 0;
    if (rec > this.prevRecoilTimer + 0.03) {
      const aimX = Math.cos(state.player.aimAngle);
      const aimY = -Math.sin(state.player.aimAngle);
      const sparkSys = style.useElectric ? this.psElectricSparks : this.psHotSparks;

      this.emitQuarksBurst(
        sparkSys,
        style.sparks,
        muzzleThreePos.x,
        muzzleThreePos.y,
        muzzleThreePos.z,
        aimX,
        aimY,
        0,
        style.scale * 0.85,
      );
      this.emitQuarksBurst(
        this.psMuzzleBurst,
        weapon === 'shotgun' ? 4 : 2,
        muzzleThreePos.x + aimX * 0.14,
        muzzleThreePos.y + aimY * 0.14,
        muzzleThreePos.z,
        aimX,
        aimY,
        0,
        style.scale,
      );
      if (style.smokeCount > 0) {
        this.emitQuarksBurst(
          this.psSoftSmoke,
          style.smokeCount,
          muzzleThreePos.x + aimX * 0.25,
          muzzleThreePos.y + aimY * 0.25,
          muzzleThreePos.z,
          aimX,
          aimY + 0.4,
          0,
          weapon === 'shotgun' ? 0.9 : 0.48,
        );
      }
      if (style.shellColor !== null) {
        this.emitShellCasing(
          muzzleThreePos.x,
          muzzleThreePos.y,
          muzzleThreePos.z,
          state.player.facing,
          playerFloorThreeY,
          style.shellColor,
        );
      }
      if (weapon === 'railgun') {
        const dirVec = new THREE.Vector3(aimX, aimY, 0).normalize();
        for (let k = 1; k <= 3; k++) {
          this.spawnShockwave(
            muzzleThreePos.x + dirVec.x * k * 1.35,
            muzzleThreePos.y + dirVec.y * k * 1.35,
            muzzleThreePos.z,
            0.65 + k * 0.22,
            0xe879f9,
            0.26 + k * 0.05,
            dirVec,
          );
        }
      }
    }
    this.prevRecoilTimer = rec;

    if (rec > 0.075) {
      const k = (rec - 0.075) / 0.085;
      this.muzzleFlashLight.position.copy(muzzleThreePos);
      this.muzzleFlashLight.color.setHex(style.color);
      this.muzzleFlashLight.intensity = style.lightIntensity * k;
      this.muzzleFlareMat.color.setHex(style.color);
      this.muzzleFlareMat.opacity = Math.min(1, 0.55 + k * 0.5);
      this.muzzleGroup.visible = true;
      this.muzzleGroup.position.copy(muzzleThreePos);
      const aimX = Math.cos(state.player.aimAngle);
      const aimY = -Math.sin(state.player.aimAngle);
      const dir = new THREE.Vector3(aimX, aimY, 0).normalize();
      this.muzzleGroup.quaternion.setFromUnitVectors(this.upAxis, dir);
      const s = style.scale * (0.65 + k * 0.65);
      this.muzzleGroup.scale.set(s, s * 1.12, s);
    } else {
      this.muzzleFlashLight.intensity = 0;
      this.muzzleGroup.visible = false;
    }

    // 2. Zombie hits, kills, raider hits & blast-gate slams via `three.quarks`
    const aliveIds = new Set<number>();
    for (const z of state.zombies) {
      if (z.hp <= 0) continue;
      aliveIds.add(z.id);
      const prev = this.prevZombieMap.get(z.id);
      const curH = z.hurtTimer ?? 0;
      if (curH > (prev?.hurt ?? 0) + 0.04) {
        const hitDir = Math.sign(z.x - state.player.x) || 1;
        const zx = worldLen(z.x);
        const zy = -worldLen(z.y) + (z.tier === 'boss' ? 1.55 : 1.08);
        if (z.tier === 'acid') {
          this.emitQuarksBurst(this.psAcidSplatter, 9, zx, zy, 0.14, hitDir, 0.45, 0, 0.9);
        } else if (z.tier === 'armored' || z.tier === 'boss') {
          this.emitQuarksBurst(this.psHotSparks, 12, zx, zy, 0.14, -hitDir, 0.65, 0, 0.95);
          this.emitQuarksBurst(this.psBloodSplatter, 6, zx, zy, 0.14, hitDir, 0.3, 0, 0.85);
        } else {
          this.emitQuarksBurst(this.psBloodSplatter, 10, zx, zy, 0.14, hitDir, 0.35, 0, 0.95);
        }
      }
      this.prevZombieMap.set(z.id, { x: z.x, y: z.y, tier: z.tier, hurt: curH });
    }
    for (const [id, snap] of this.prevZombieMap.entries()) {
      if (!aliveIds.has(id)) {
        const zx = worldLen(snap.x);
        const zy = -worldLen(snap.y) + (snap.tier === 'boss' ? 1.45 : 0.98);
        const isBoss = snap.tier === 'boss';
        const isAcid = snap.tier === 'acid';
        if (isBoss) {
          this.emitQuarksBurst(this.psHotSparks, 34, zx, zy, 0.18, 0, 1, 0, 1.5);
          this.emitQuarksBurst(this.psSoftSmoke, 14, zx, zy, 0.18, 0, 1, 0, 1.6);
          this.spawnShockwave(zx, zy, 0.26, 3.6, 0xfde047, 0.62);
          this.spawnGroundScorch(snap.x, 4.4, 0xf97316, 6.0);
        } else if (isAcid) {
          this.emitQuarksBurst(this.psAcidSplatter, 16, zx, zy, 0.16, 0, 1, 0, 1.15);
          this.spawnShockwave(zx, zy, 0.22, 1.35, 0x84cc16, 0.32);
        } else {
          this.emitQuarksBurst(this.psBloodSplatter, 14, zx, zy, 0.16, 0, 1, 0, 1.05);
          this.emitQuarksBurst(this.psSoftSmoke, 5, zx, zy, 0.12, 0, 1, 0, 0.72);
          this.spawnShockwave(zx, zy, 0.22, 1.15, 0xef4444, 0.28);
        }
        this.prevZombieMap.delete(id);
      }
    }

    for (const r of state.raiders ?? []) {
      const prevH = this.prevRaiderHurt.get(r.id) ?? 0;
      const curH = r.hurtTimer ?? 0;
      if (curH > prevH + 0.04) {
        const hitDir = Math.sign(r.x - state.player.x) || 1;
        this.emitQuarksBurst(this.psHotSparks, 8, worldLen(r.x), -worldLen(r.y) + 1.05, 0.14, hitDir, 0.4, 0, 0.8);
        this.emitQuarksBurst(this.psBloodSplatter, 6, worldLen(r.x), -worldLen(r.y) + 1.05, 0.14, hitDir, 0.3, 0, 0.75);
      }
      this.prevRaiderHurt.set(r.id, curH);
    }

    const gImp = state.gateImpactTimer ?? 0;
    if (gImp > this.prevGateImpact + 0.05) {
      this.emitQuarksBurst(this.psHotSparks, 14, worldLen(0), 1.35, 0.16, -0.9, 0.55, 0, 0.95);
      this.emitQuarksBurst(this.psSoftSmoke, 4, worldLen(0) - 0.1, 1.25, 0.16, -0.7, 0.6, 0, 0.7);
    }
    this.prevGateImpact = gImp;

    // 3. Blast-gate hydraulic seal steam clouds (iconic sanctuary lock moment!)
    const curOuterOpen = Boolean(state.shelter.outerGateOpen);
    if (this.prevOuterGateOpen === true && !curOuterOpen) {
      for (let h = 0.45; h <= 3.15; h += 0.9) {
        this.emitQuarksBurst(this.psHydraulicSteam, 5, worldLen(WORLD.OUTER_GATE_X) - 0.14, h, 0.28, -1, 0.25, 0, 1.05);
        this.emitQuarksBurst(this.psHydraulicSteam, 5, worldLen(WORLD.OUTER_GATE_X) + 0.18, h, 0.28, 1, 0.25, 0, 1.05);
      }
      this.spawnShockwave(worldLen(WORLD.OUTER_GATE_X), 1.8, 0.32, 2.2, 0x38bdf8, 0.44);
    }
    this.prevOuterGateOpen = curOuterOpen;

    // 4. Lightning Strike Ground Scorch + Electric Fountain
    const lFlash = state.weather?.lightningFlash ?? 0;
    if (lFlash > this.prevLightningFlash + 0.35 && state.weather?.lightningX !== undefined) {
      const lx = state.weather.lightningX;
      this.emitQuarksBurst(this.psElectricSparks, 24, worldLen(lx), 0.25, -0.6, 0, 1, 0, 1.35);
      this.emitQuarksBurst(this.psSoftSmoke, 8, worldLen(lx), 0.35, -0.6, 0, 1, 0, 1.25);
      this.spawnShockwave(worldLen(lx), 0.4, -0.5, 2.8, 0x7dd3fc, 0.45);
      this.spawnGroundScorch(lx, 3.2, 0x38bdf8, 4.2);
    }
    this.prevLightningFlash = lFlash;

    // 5. Periodic ambient sanctuary & industrial bursts (airlock mist, smoke grenades, shock grid, bots)
    this.envSparkAcc += dt;
    if (this.envSparkAcc >= 0.16) {
      this.envSparkAcc = 0;

      if (state.player.airlockTimer > 0 && !state.shelter.blackout) {
        this.emitQuarksBurst(this.psHydraulicSteam, 4, worldLen(WORLD.AIRLOCK_X), 2.8, 0.12, 0, -1, 0, 0.72);
      }

      for (const sc of state.smokeClouds) {
        if (sc.remaining > 0) {
          this.emitQuarksBurst(
            this.psSoftSmoke,
            4,
            worldLen(sc.x + (Math.random() - 0.5) * sc.radius * 0.9),
            0.55 + Math.random() * 1.2,
            0.28,
            0,
            1,
            0,
            1.45,
          );
        }
      }

      if ((state.shelter.shockGridLevel ?? 0) > 0 && !state.shelter.blackout) {
        const sx = worldLen(-102 + Math.random() * 72);
        this.emitQuarksBurst(this.psElectricSparks, 4, sx, 0.7 + Math.random() * 1.1, -0.75, 0, 1, 0, 0.65);
      }

      for (const bot of state.shelter.bots ?? []) {
        if (bot.activity === 'digging' || bot.activity === 'maintaining') {
          const bx = worldLen(bot.x);
          const by = -worldLen(bot.y) + 0.74;
          const sys = bot.activity === 'digging' ? this.psHotSparks : this.psElectricSparks;
          this.emitQuarksBurst(sys, bot.activity === 'digging' ? 6 : 4, bx, by, 0.16, 0, 0.8, 0.2, 0.72);
        }
      }
    }

    // Toggle sanctuary dust motes on blackout
    this.psSanctuaryDust.paused = Boolean(state.shelter.blackout);
    this.psSanctuaryDust.emitter.visible = !state.shelter.blackout;

    // 6. Tracers (bold additive ribbons)
    while (this.tracerPool.length < state.tracers.length) {
      const m = new THREE.Mesh(
        new THREE.CylinderGeometry(0.044, 0.022, 1, 6),
        new THREE.MeshBasicMaterial({
          color: 0xfef08a,
          transparent: true,
          opacity: 0.96,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      this.tracerPool.push(m);
      this.tracerGroup.add(m);
    }
    this.tracerPool.forEach((m, idx) => {
      const t = state.tracers[idx];
      if (!t || t.ttl <= 0) {
        m.visible = false;
        return;
      }
      m.visible = true;
      const a = new THREE.Vector3(worldLen(t.x1), -worldLen(t.y1), 0.18);
      const b = new THREE.Vector3(worldLen(t.x2), -worldLen(t.y2), 0.18);
      const len = Math.max(0.08, a.distanceTo(b));
      m.position.copy(a).lerp(b, 0.5);
      m.scale.set(1, len, 1);
      m.quaternion.setFromUnitVectors(this.upAxis, b.sub(a).normalize());
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.color.set(t.color);
      mat.opacity = Math.min(1, t.ttl * 12);
    });

    // 7. Projectiles (elongated luminous bolts)
    while (this.projectilePool.length < state.projectiles.length) {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(0.48, 0.088, 0.088),
        new THREE.MeshBasicMaterial({
          color: 0x38bdf8,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      this.projectilePool.push(m);
      this.projectileGroup.add(m);
    }
    this.projectilePool.forEach((m, idx) => {
      const pr = state.projectiles[idx];
      if (!pr || pr.life <= 0) {
        m.visible = false;
        return;
      }
      m.visible = true;
      m.position.set(worldLen(pr.x), -worldLen(pr.y), 0.18);
      m.rotation.z = Math.atan2(-pr.vy, pr.vx);
      const mat = m.material as THREE.MeshBasicMaterial;
      if (pr.weapon === 'railgun') {
        m.scale.set(2.1, 1.38, 1.38);
        mat.color.setHex(0xf0abfc);
      } else if (pr.weapon === 'pulse') {
        m.scale.set(1.45, 1.15, 1.15);
        mat.color.setHex(0x38bdf8);
      } else if (pr.weapon === 'crossbow') {
        m.scale.set(1.3, 0.82, 0.82);
        mat.color.setHex(0x6ee7b7);
      } else if (pr.owner === 'enemy') {
        m.scale.set(1.0, 1.0, 1.0);
        mat.color.setHex(0xef4444);
      } else {
        m.scale.set(1.18, 0.95, 0.95);
        mat.color.setHex(0xfef08a);
      }
    });

    // 8. GLSL Sonic / EMP Shockwave Rings synced from `state.sonicPulses`
    const pulses = state.sonicPulses ?? [];
    while (this.pulsePool.length < pulses.length) {
      const mat = createShockwaveRingMaterial(0x38bdf8);
      const mesh = new THREE.Mesh(this.shockwaveGeo, mat);
      this.pulsePool.push({ mesh, mat });
      this.pulseGroup.add(mesh);
    }
    this.pulsePool.forEach((entry, idx) => {
      const p = pulses[idx];
      if (!p || p.ttl <= 0) {
        entry.mesh.visible = false;
        return;
      }
      entry.mesh.visible = true;
      const maxR = Math.max(0.5, worldLen(p.maxRadius));
      const prog = Math.max(0, Math.min(1, p.radius / Math.max(1, p.maxRadius)));
      entry.mesh.position.set(worldLen(p.x), -worldLen(p.y), 0.28);
      entry.mesh.scale.setScalar(maxR);
      entry.mat.uniforms.uTime.value = state.elapsedTime;
      entry.mat.uniforms.uProgress.value = prog;
      entry.mat.uniforms.uOpacity.value = Math.min(1, p.ttl * 2.4);
      entry.mat.uniforms.uColor.value.setHex(p.maxRadius > 320 ? 0x38bdf8 : 0xc084fc);
    });

    // 9. Local Transient GLSL Shockwave Rings
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.life -= dt;
      if (sw.life <= 0) {
        this.shockwaveGroup.remove(sw.mesh);
        sw.mat.dispose();
        this.shockwaves.splice(i, 1);
        continue;
      }
      const prog = 1 - sw.life / sw.maxLife;
      sw.mat.uniforms.uTime.value = state.elapsedTime;
      sw.mat.uniforms.uProgress.value = prog;
      sw.mat.uniforms.uOpacity.value = 1.0;
    }

    // 10. GLSL Ground Scorch / Blast Crater Decals
    for (let i = this.scorches.length - 1; i >= 0; i--) {
      const sc = this.scorches[i];
      sc.life -= dt;
      if (sc.life <= 0) {
        this.scorchGroup.remove(sc.mesh);
        sc.mat.dispose();
        this.scorches.splice(i, 1);
        continue;
      }
      sc.mat.uniforms.uTime.value = state.elapsedTime;
      sc.mat.uniforms.uLifeRatio.value = Math.max(0, sc.life / sc.maxLife);
    }

    // 11. GLSL Helical Plasma Orbital Fusion Sky Pillar + Ground Crater
    const orbFlash = state.shelter.superweapons?.orbitalFlashTimer ?? 0;
    if (orbFlash > this.prevOrbitalFlash + 0.35) {
      this.spawnGroundScorch(-580, 7.2, 0x38bdf8, 6.5);
      this.spawnShockwave(worldLen(-580), 0.45, 0.25, 6.8, 0x38bdf8, 0.85);
      this.emitQuarksBurst(this.psElectricSparks, 40, worldLen(-580), 0.4, 0.1, 0, 1, 0, 1.8);
      this.emitQuarksBurst(this.psSoftSmoke, 18, worldLen(-580), 0.6, 0.1, 0, 1, 0, 2.2);
    }
    this.prevOrbitalFlash = orbFlash;

    this.orbitalBeam.visible = orbFlash > 0.04;
    if (this.orbitalBeam.visible) {
      const s = 0.68 + Math.sin(state.elapsedTime * 30) * 0.22;
      this.orbitalBeam.scale.set(s, 1, s);
      this.orbitalMat.uniforms.uTime.value = state.elapsedTime;
      this.orbitalMat.uniforms.uOpacity.value = Math.min(1, orbFlash * 1.1);
    }

    // 12. 3D Floor-Bouncing Metallic Shell Casings
    let activeShells = 0;
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const sh = this.shells[i];
      sh.life -= dt;
      if (sh.life <= 0) {
        this.shells.splice(i, 1);
        continue;
      }
      sh.vy -= 14.5 * dt;
      sh.x += sh.vx * dt;
      sh.y += sh.vy * dt;
      sh.z += sh.vz * dt;
      sh.rx += sh.vrx * dt;
      sh.ry += sh.vry * dt;
      sh.rz += sh.vrz * dt;
      if (sh.y < sh.floorY + 0.025) {
        sh.y = sh.floorY + 0.025;
        sh.vy *= -0.38;
        sh.vx *= 0.65;
        sh.vz *= 0.65;
        sh.vrx *= 0.55;
        sh.vry *= 0.55;
        sh.vrz *= 0.55;
      }
      if (activeShells < 80) {
        const fadeScale = Math.min(1, sh.life * 2.2);
        this.dummy.position.set(sh.x, sh.y, sh.z);
        this.dummy.rotation.set(sh.rx, sh.ry, sh.rz);
        this.dummy.scale.setScalar(fadeScale);
        this.dummy.updateMatrix();
        this.shellInstanced.setMatrixAt(activeShells, this.dummy.matrix);
        this.shellInstanced.setColorAt(activeShells, this.tmpColor.setHex(sh.colorHex));
        activeShells++;
      }
    }
    this.shellInstanced.count = activeShells;
    this.shellInstanced.instanceMatrix.needsUpdate = true;
    if (this.shellInstanced.instanceColor) this.shellInstanced.instanceColor.needsUpdate = true;

    // 13. Advance `three.quarks` GPU BatchedRenderer simulation (only when mounted in a THREE.Scene)
    if (this.isMountedInScene()) {
      this.batchRenderer.update(Math.min(0.05, Math.max(0.001, dt)));
    }
  }

  dispose(): void {
    for (const ps of this.managedSystems) {
      ps.dispose();
    }
    this.managedSystems.length = 0;
    for (const sw of this.shockwaves) sw.mat.dispose();
    for (const sc of this.scorches) sc.mat.dispose();
    for (const p of this.pulsePool) p.mat.dispose();
    this.shockwaveGeo.dispose();
    this.scorchGeo.dispose();
    this.orbitalMat.dispose();
    this.muzzleCoreMat.dispose();
    this.muzzleFlareMat.dispose();
    this.textures.dispose();
  }
}
