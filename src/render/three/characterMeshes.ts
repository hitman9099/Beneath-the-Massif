import * as THREE from 'three';
import {
  CHARACTER_MODEL_URLS,
  type CharacterModelKey,
  GlbOverrideCache,
  PROP_MODEL_URLS,
  fitPropGlbToBox,
  prepareGlbMeshes,
} from './glbLoader';
import { SkinnedCharacterInstance } from './skinnedCharacter';
import { WEAPONS } from '../../core/constants';
import { getPlayerMuzzleWorldPos } from '../../systems/combat';
import type {
  GameState,
  SurvivorNpc,
  WeaponId,
  ZombieTier,
} from '../../core/types';
import { worldLen } from './coords';
import type { PbrMaterialLibrary } from './pbrMaterials';

export interface HumanoidRig {
  root: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  head: THREE.Group;
  thighL: THREE.Group;
  shinL: THREE.Group;
  thighR: THREE.Group;
  shinR: THREE.Group;
  armL: THREE.Group;
  forearmL: THREE.Group;
  armR: THREE.Group;
  forearmR: THREE.Group;
  weaponSocket: THREE.Group;
  bodyMeshes: THREE.Mesh[];
}

/**
 * Pure exported factory helper so tests can construct all 5 player/enemy weapons.
 * Origin sits at the right-hand grip (`weaponSocket`); barrel points along +X matching `WORLD_SCALE = 0.02`.
 */
export function buildWeaponMesh(weapon: WeaponId, mats: PbrMaterialLibrary): {
  group: THREE.Group;
  muzzleLocalX: number;
} {
  const group = new THREE.Group();
  let muzzleLocalX = 0.32;

  switch (weapon) {
    case 'pistol': {
      const slide = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.085, 0.06), mats.gunmetal);
      slide.position.set(0.14, 0.04, 0);
      group.add(slide);
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.05), mats.cutawayFrame);
      grip.position.set(0.02, -0.04, 0);
      grip.rotation.z = -0.22;
      group.add(grip);
      muzzleLocalX = 0.32;
      break;
    }

    case 'crossbow': {
      const stock = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.075, 0.07), mats.woodCrate);
      stock.position.set(0.2, 0.02, 0);
      group.add(stock);
      const prod = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.56), mats.rivetedSteel);
      prod.position.set(0.4, 0.03, 0);
      group.add(prod);
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.03, 0.04), mats.amberEmissive);
      tip.position.set(0.45, 0.03, 0);
      group.add(tip);
      muzzleLocalX = 0.46;
      break;
    }

    case 'shotgun': {
      const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.095, 0.075), mats.gunmetal);
      receiver.position.set(0.22, 0.03, 0);
      group.add(receiver);
      const pump = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.07, 0.085), mats.woodCrate);
      pump.position.set(0.31, -0.015, 0);
      group.add(pump);
      muzzleLocalX = 0.48;
      break;
    }

    case 'pulse': {
      const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.12, 0.085), mats.rivetedSteel);
      chassis.position.set(0.24, 0.03, 0);
      group.add(chassis);
      const coil = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.05, 0.095), mats.cyanHolo);
      coil.position.set(0.34, 0.06, 0);
      group.add(coil);
      muzzleLocalX = 0.54;
      break;
    }

    case 'railgun': {
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.145, 0.11), mats.gunmetal);
      housing.position.set(0.28, 0.03, 0);
      group.add(housing);
      for (const ry of [-0.03, 0.07]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.035, 0.12), mats.cyanHolo);
        rail.position.set(0.33, ry, 0);
        group.add(rail);
      }
      muzzleLocalX = 0.62;
      break;
    }
  }

  return { group, muzzleLocalX };
}

function createArticulatedBiped(options: {
  scale: number;
  torsoColor: number;
  limbColor: number;
  skinColor: number;
  eyeColor: number;
  bulkX?: number;
  bulkZ?: number;
  helmet?: boolean;
  bossCrown?: boolean;
  acidSacs?: boolean;
  armoredPlates?: boolean;
  mats: PbrMaterialLibrary;
}): HumanoidRig {
  const s = options.scale;
  const bx = options.bulkX ?? 1;
  const bz = options.bulkZ ?? 1;

  const root = new THREE.Group();
  root.scale.setScalar(s);

  const hips = new THREE.Group();
  hips.position.set(0, 0.88, 0);
  root.add(hips);

  const torsoMat = new THREE.MeshStandardMaterial({
    color: options.torsoColor,
    roughness: 0.72,
    metalness: options.armoredPlates ? 0.65 : 0.14,
  });
  const limbMat = new THREE.MeshStandardMaterial({
    color: options.limbColor,
    roughness: 0.78,
    metalness: 0.12,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: options.skinColor,
    roughness: 0.82,
    metalness: 0.04,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: options.eyeColor,
    emissive: options.eyeColor,
    emissiveIntensity: 2.1,
  });

  const bodyMeshes: THREE.Mesh[] = [];
  const addPart = (parent: THREE.Object3D, mesh: THREE.Mesh): THREE.Mesh => {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    bodyMeshes.push(mesh);
    parent.add(mesh);
    return mesh;
  };

  // Pelvis block
  addPart(hips, new THREE.Mesh(new THREE.BoxGeometry(0.28 * bx, 0.18, 0.24 * bz), limbMat));

  // Torso + Head
  const torso = new THREE.Group();
  torso.position.set(0, 0.1, 0);
  hips.add(torso);

  const chest = addPart(torso, new THREE.Mesh(new THREE.BoxGeometry(0.32 * bx, 0.52, 0.28 * bz), torsoMat));
  chest.position.set(0, 0.28, 0);

  if (options.armoredPlates) {
    const vest = addPart(
      torso,
      new THREE.Mesh(new THREE.BoxGeometry(0.36 * bx, 0.36, 0.33 * bz), options.mats.rivetedSteel),
    );
    vest.position.set(0, 0.33, 0);
  }

  if (options.acidSacs) {
    const sac = addPart(torso, new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 8), options.mats.hydroGlow));
    sac.position.set(-0.16, 0.38, 0);
  }

  if (options.bossCrown) {
    const vein = addPart(torso, new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.14, 0.34), options.mats.dangerRedEmissive));
    vein.position.set(0, 0.34, 0);
  }

  const head = new THREE.Group();
  head.position.set(0, 0.62, 0);
  torso.add(head);

  const cranium = addPart(head, new THREE.Mesh(new THREE.BoxGeometry(0.23 * bx, 0.24, 0.23), skinMat));
  cranium.position.set(0, 0.12, 0);

  if (options.helmet) {
    const helm = addPart(
      head,
      new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.14, 0.27), options.mats.gunmetal),
    );
    helm.position.set(0, 0.19, 0);
  }

  // Visor / glowing eyes facing +X
  const eyes = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.055, 0.18), eyeMat);
  eyes.position.set(0.12 * bx, 0.13, 0);
  head.add(eyes);

  // Legs (left Z = +0.09, right Z = -0.09)
  const makeLeg = (zOff: number): { thigh: THREE.Group; shin: THREE.Group } => {
    const thigh = new THREE.Group();
    thigh.position.set(0, -0.06, zOff * bz);
    hips.add(thigh);
    const upper = addPart(thigh, new THREE.Mesh(new THREE.BoxGeometry(0.14 * bx, 0.44, 0.14), limbMat));
    upper.position.set(0, -0.22, 0);

    const shin = new THREE.Group();
    shin.position.set(0, -0.44, 0);
    thigh.add(shin);
    const lower = addPart(shin, new THREE.Mesh(new THREE.BoxGeometry(0.12 * bx, 0.4, 0.12), limbMat));
    lower.position.set(0, -0.2, 0);
    const boot = addPart(shin, new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.09, 0.14), options.mats.gunmetal));
    boot.position.set(0.04, -0.38, 0);
    return { thigh, shin };
  };
  const legL = makeLeg(0.09);
  const legR = makeLeg(-0.09);

  // Arms (left Z = +0.20, right Z = -0.20)
  const makeArm = (zOff: number): { arm: THREE.Group; forearm: THREE.Group; sock: THREE.Group } => {
    const arm = new THREE.Group();
    arm.position.set(0, 0.48, zOff * bz);
    torso.add(arm);
    const u = addPart(arm, new THREE.Mesh(new THREE.BoxGeometry(0.11 * bx, 0.34, 0.11), torsoMat));
    u.position.set(0, -0.15, 0);

    const forearm = new THREE.Group();
    forearm.position.set(0, -0.32, 0);
    arm.add(forearm);
    const f = addPart(forearm, new THREE.Mesh(new THREE.BoxGeometry(0.1 * bx, 0.3, 0.1), skinMat));
    f.position.set(0, -0.14, 0);

    const sock = new THREE.Group();
    sock.position.set(0.04, -0.28, 0);
    forearm.add(sock);
    return { arm, forearm, sock };
  };
  const armL = makeArm(0.21);
  const armR = makeArm(-0.21);

  return {
    root,
    hips,
    torso,
    head,
    thighL: legL.thigh,
    shinL: legL.shin,
    thighR: legR.thigh,
    shinR: legR.shin,
    armL: armL.arm,
    forearmL: armL.forearm,
    armR: armR.arm,
    forearmR: armR.forearm,
    weaponSocket: armR.sock,
    bodyMeshes,
  };
}

/**
 * Pure exported factory helper so tests can instantiate and validate all 7 zombie tier 3D rigs.
 */
export function buildZombieMesh(tier: ZombieTier, mats: PbrMaterialLibrary): HumanoidRig {
  const specs: Record<
    ZombieTier,
    { scale: number; torso: number; limb: number; skin: number; eye: number; bx?: number; bz?: number; armor?: boolean; acid?: boolean; boss?: boolean }
  > = {
    white: { scale: 0.96, torso: 0x4b5563, limb: 0x374151, skin: 0x94a3b8, eye: 0xfef08a },
    green: { scale: 1.04, torso: 0x365314, limb: 0x1e293b, skin: 0x65a30d, eye: 0x84cc16, bx: 1.12 },
    runner: { scale: 0.94, torso: 0x7f1d1d, limb: 0x450a0a, skin: 0xb91c1c, eye: 0xef4444, bx: 0.85 },
    armored: { scale: 1.16, torso: 0x334155, limb: 0x1e293b, skin: 0x64748b, eye: 0xf59e0b, bx: 1.32, bz: 1.25, armor: true },
    acid: { scale: 1.02, torso: 0x14532d, limb: 0x1e293b, skin: 0x4ade80, eye: 0x22c55e, acid: true },
    howler: { scale: 1.02, torso: 0x312e81, limb: 0x1e1b4b, skin: 0xc7d2fe, eye: 0x38bdf8, bx: 0.9 },
    boss: { scale: 1.52, torso: 0x18181b, limb: 0x09090b, skin: 0x3f3f46, eye: 0xef4444, bx: 1.38, bz: 1.32, armor: true, boss: true },
  };
  const sp = specs[tier];
  return createArticulatedBiped({
    scale: sp.scale,
    torsoColor: sp.torso,
    limbColor: sp.limb,
    skinColor: sp.skin,
    eyeColor: sp.eye,
    bulkX: sp.bx,
    bulkZ: sp.bz,
    armoredPlates: sp.armor,
    acidSacs: sp.acid,
    bossCrown: sp.boss,
    mats,
  });
}

function animateWalkPose(rig: HumanoidRig, phase: number, speedNorm: number): void {
  const amp = Math.min(1, speedNorm) * 0.62;
  const s = Math.sin(phase);
  const c = Math.cos(phase);
  rig.thighL.rotation.z = s * amp;
  rig.thighR.rotation.z = -s * amp;
  rig.shinL.rotation.z = Math.max(0, -c) * amp * 0.85;
  rig.shinR.rotation.z = Math.max(0, c) * amp * 0.85;
  rig.hips.position.y = 0.88 - Math.abs(c) * 0.04 * Math.min(1, speedNorm);
}

const ZOMBIE_MODEL_SPEC: Record<
  ZombieTier,
  {
    key: CharacterModelKey;
    height: number;
    reach: number;
    lean: number;
    emissiveHex?: number;
    emissiveIntensity?: number;
  }
> = {
  white: { key: 'zombie_white', height: 1.66, reach: 0.52, lean: 0.2 },
  green: { key: 'zombie_green', height: 1.82, reach: 0.55, lean: 0.22 },
  runner: { key: 'zombie_runner', height: 1.62, reach: 0.42, lean: 0.34 },
  armored: { key: 'zombie_heavy', height: 1.98, reach: 0.52, lean: 0.18 },
  acid: {
    key: 'zombie_green',
    height: 1.72,
    reach: 0.56,
    lean: 0.24,
    emissiveHex: 0x22c55e,
    emissiveIntensity: 0.35,
  },
  howler: {
    key: 'zombie_runner',
    height: 1.68,
    reach: 0.62,
    lean: 0.26,
    emissiveHex: 0x818cf8,
    emissiveIntensity: 0.38,
  },
  boss: { key: 'zombie_boss', height: 2.38, reach: 0.6, lean: 0.16 },
};

const WEAPON_GLB_SCALE: Record<WeaponId, number> = {
  pistol: 0.44,
  crossbow: 0.84,
  shotgun: 0.88,
  pulse: 0.94,
  railgun: 1.08,
};

function hideProceduralMeshes(rootObj: THREE.Object3D): void {
  rootObj.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.visible = false;
    }
  });
}

function buildFittedRifleMesh(
  cache: GlbOverrideCache,
  scaleMult: number,
  isPistol = false,
): THREE.Group | null {
  const asset = cache.getLoaded(PROP_MODEL_URLS.tactical_rifle);
  if (!asset) return null;
  const clone = cache.instantiateClone(asset);
  prepareGlbMeshes(clone, {
    castShadow: true,
    receiveShadow: true,
    envMapIntensity: 0.82,
  });
  clone.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(clone);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);
  // Orient longest barrel axis along +Z in weaponSocket space
  if (rawSize.x >= rawSize.z && rawSize.x >= rawSize.y) {
    clone.rotation.y = -Math.PI * 0.5;
  }
  const fitted = fitPropGlbToBox(clone, 0.14 * scaleMult, 0.22 * scaleMult, 0.72 * scaleMult, -0.06);
  // Seat trigger grip at hand origin so rifle buttstock tucks cleanly into the right shoulder pocket
  fitted.position.set(0.01, -0.02, isPistol ? 0.13 * scaleMult : 0.08 * scaleMult);
  return fitted;
}

interface ZombieEntityVis {
  tier: ZombieTier;
  rig: HumanoidRig;
  skinned?: SkinnedCharacterInstance;
}

interface DyingCorpseVis {
  rig: HumanoidRig;
  skinned?: SkinnedCharacterInstance;
  ttl: number;
  dir: number;
}

interface BotVisual {
  group: THREE.Group;
  fallbackGroup: THREE.Group;
  drill: THREE.Mesh;
  glbMounted?: boolean;
}

/**
 * 3D articulated characters: armored Player with swappable 3D weapons & dynamic tactical flashlight,
 * 7 tiered articulated Zombies + collapsing corpse animations, Raiders, Survivors, and Tracked Drill Bots.
 */
export class CharacterScene3D {
  readonly root = new THREE.Group();
  private mats: PbrMaterialLibrary;
  private glbCache?: GlbOverrideCache;

  private playerRig: HumanoidRig;
  private playerSkinned: SkinnedCharacterInstance | null = null;
  private playerGlbWeapon: THREE.Group | null = null;
  private playerGlbWeaponId: WeaponId | null = null;
  private currentWeapon: WeaponId = 'pistol';
  private weaponMeshes = new Map<WeaponId, { group: THREE.Group; muzzleLocalX: number }>();
  private muzzleMarker = new THREE.Object3D();
  private flashlight: THREE.SpotLight;

  private zombieGroup = new THREE.Group();
  private zombieVisuals = new Map<number, ZombieEntityVis>();
  private prevZombieSnap = new Map<number, { tier: ZombieTier; x: number; y: number; vx: number }>();
  private dyingCorpses: DyingCorpseVis[] = [];

  private raiderGroup = new THREE.Group();
  private raiderVisuals = new Map<
    number,
    { rig: HumanoidRig; skinned?: SkinnedCharacterInstance; glbGun?: boolean; isBreacher: boolean }
  >();

  private survivorGroup = new THREE.Group();
  private survivorVisuals = new Map<
    string,
    { rig: HumanoidRig; skinned?: SkinnedCharacterInstance; roleKey: string }
  >();

  private botGroup = new THREE.Group();
  private botVisuals = new Map<string, BotVisual>();

  private muzzleWorldPos = new THREE.Vector3();

  constructor(mats: PbrMaterialLibrary, glbCache?: GlbOverrideCache) {
    this.mats = mats;
    this.glbCache = glbCache;

    // 1. Hero Player Rig
    this.playerRig = createArticulatedBiped({
      scale: 1.0,
      torsoColor: 0x334155,
      limbColor: 0x1e293b,
      skinColor: 0xd6b59c,
      eyeColor: 0x38bdf8,
      helmet: true,
      armoredPlates: true,
      mats,
    });
    // Tactical backpack
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.36, 0.24), mats.gunmetal);
    pack.position.set(-0.24, 0.34, 0);
    pack.castShadow = true;
    this.playerRig.torso.add(pack);

    // Prebuild all 5 weapons onto weaponSocket
    (['pistol', 'crossbow', 'shotgun', 'pulse', 'railgun'] as WeaponId[]).forEach((wid) => {
      const built = buildWeaponMesh(wid, mats);
      built.group.visible = wid === 'pistol';
      this.playerRig.weaponSocket.add(built.group);
      this.weaponMeshes.set(wid, built);
    });
    this.playerRig.weaponSocket.add(this.muzzleMarker);
    this.muzzleMarker.position.set(0.32, 0.04, 0);

    // Player tactical weapon flashlight illuminating darkness ahead
    this.flashlight = new THREE.SpotLight(0xe0f2fe, 26, 18, 0.44, 0.65, 1.6);
    this.flashlight.position.set(0.2, 0.05, 0);
    this.flashlight.target.position.set(5.0, -0.35, 0);
    this.playerRig.weaponSocket.add(this.flashlight);
    this.playerRig.weaponSocket.add(this.flashlight.target);

    this.playerRig.root.position.set(worldLen(800), 0, 0.14);
    this.root.add(this.playerRig.root);

    this.root.add(this.zombieGroup);
    this.root.add(this.raiderGroup);
    this.root.add(this.survivorGroup);
    this.root.add(this.botGroup);
  }

  getPlayerMuzzleThreePos(state: GameState): THREE.Vector3 {
    const m = getPlayerMuzzleWorldPos(state);
    this.muzzleWorldPos.set(worldLen(m.x), -worldLen(m.y), 0.14);
    return this.muzzleWorldPos;
  }

  private buildTrackedBot(): BotVisual {
    const group = new THREE.Group();
    const fallbackGroup = new THREE.Group();
    const treads = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.28, 0.68), this.mats.cutawayFrame);
    treads.position.set(0, 0.14, 0);
    treads.castShadow = true;
    fallbackGroup.add(treads);

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.48, 0.56), this.mats.hazardYellow);
    chassis.position.set(-0.04, 0.5, 0);
    chassis.castShadow = true;
    fallbackGroup.add(chassis);

    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 0.3), this.mats.cyanHolo);
    eye.position.set(0.32, 0.6, 0);
    fallbackGroup.add(eye);
    group.add(fallbackGroup);

    const drill = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.52, 8), this.mats.chromePiston);
    drill.rotation.z = -Math.PI * 0.5;
    drill.position.set(0.62, 0.44, 0);
    drill.castShadow = true;
    group.add(drill);

    return { group, fallbackGroup, drill };
  }

  private tryUpgradePlayerSkinned(): void {
    if (!this.glbCache) return;
    if (!this.playerSkinned) {
      const heroAsset = this.glbCache.getLoaded(CHARACTER_MODEL_URLS.player);
      if (heroAsset) {
        const skinned = new SkinnedCharacterInstance(heroAsset, 1.74);
        skinned.root.rotation.y = Math.PI * 0.5;
        this.playerRig.root.add(skinned.root);
        hideProceduralMeshes(this.playerRig.hips);
        this.playerSkinned = skinned;
      }
    }

    if (this.playerSkinned && this.playerGlbWeaponId !== this.currentWeapon) {
      const nextGun = buildFittedRifleMesh(
        this.glbCache,
        WEAPON_GLB_SCALE[this.currentWeapon] ?? 0.9,
        this.currentWeapon === 'pistol',
      );
      if (nextGun) {
        if (this.playerGlbWeapon) {
          this.playerSkinned.weaponSocket.remove(this.playerGlbWeapon);
        }
        this.playerSkinned.weaponSocket.add(nextGun);
        this.playerGlbWeapon = nextGun;
        this.playerGlbWeaponId = this.currentWeapon;
        const oldFallback = this.weaponMeshes.get(this.currentWeapon);
        if (oldFallback) oldFallback.group.visible = false;
      }
    }
  }

  update(state: GameState, dt: number): void {
    const p = state.player;

    // 1. Player update
    this.playerRig.root.position.set(worldLen(p.x), -worldLen(p.y), 0.14);
    const facing: 1 | -1 = p.facing;
    this.playerRig.root.rotation.y = facing > 0 ? 0 : Math.PI;

    // Switch weapon model cleanly
    if (this.currentWeapon !== p.weapon) {
      const oldW = this.weaponMeshes.get(this.currentWeapon);
      if (oldW) oldW.group.visible = false;
      this.currentWeapon = p.weapon;
      const newW = this.weaponMeshes.get(this.currentWeapon);
      if (newW) {
        newW.group.visible = !this.playerSkinned;
        this.muzzleMarker.position.set(newW.muzzleLocalX, 0.04, 0);
      }
    }

    this.tryUpgradePlayerSkinned();

    // Leg locomotion + torso aim pitch + recoil kick
    const walkPhase = p.animPhase ?? state.elapsedTime * 7;
    const moveRatio = Math.min(1, Math.abs(p.vx) / 210);
    animateWalkPose(this.playerRig, walkPhase, moveRatio);

    const localAim = Math.atan2(Math.sin(p.aimAngle), Math.cos(p.aimAngle) * facing);
    const recoilKick = Math.max(0, (p.recoilTimer ?? 0) / 0.16) * 0.18;
    const shoveThrust = Math.max(0, (p.shoveAnimTimer ?? 0) / 0.25);

    this.playerRig.torso.rotation.z = -0.06 * moveRatio - shoveThrust * 0.28;
    // Aim weapon arm: arm hangs down (-PI/2) normally, so +PI/2 points straight forward (+X)
    this.playerRig.armR.rotation.z = Math.PI * 0.5 - localAim + recoilKick;
    this.playerRig.forearmR.rotation.z = 0;
    this.playerRig.weaponSocket.rotation.z = 0;
    // Offhand support grip or melee shove
    this.playerRig.armL.rotation.z = shoveThrust > 0 ? Math.PI * 0.65 : Math.PI * 0.36 - localAim * 0.6;
    this.playerRig.forearmL.rotation.z = 0.45;
    this.playerRig.head.rotation.z = THREE.MathUtils.clamp(-localAim * 0.35, -0.3, 0.3);

    // Stronger tactical beam outside or during blackout
    this.flashlight.intensity = p.x < 0 || state.shelter.blackout ? 34 : 12;

    const playerHurt = (p.hurtTimer ?? 0) > 0;
    const wDef = WEAPONS[p.weapon];
    const reloadTotal = wDef.reloadTime * (state.tech.skills.fast_reload ? 0.65 : 1);
    const reloadProgress =
      p.reloadTimer > 0 ? Math.max(0, Math.min(1, 1 - p.reloadTimer / Math.max(0.1, reloadTotal))) : 0;
    if (this.playerSkinned) {
      this.playerSkinned.applyPose({
        mode: 'hero',
        walkPhase,
        moveRatio,
        localAim,
        recoilKick,
        shoveThrust,
        reloadProgress,
        weapon: p.weapon,
        hurt: playerHurt,
        elapsedTime: state.elapsedTime,
      });
    } else {
      // Hurt red flash on procedural hero fallback
      this.playerRig.bodyMeshes.forEach((m) => {
        const mat = m.material as THREE.MeshStandardMaterial;
        if (mat.emissive && m !== this.playerRig.bodyMeshes[this.playerRig.bodyMeshes.length - 1]) {
          mat.emissive.setHex(playerHurt ? 0xef4444 : 0x000000);
          mat.emissiveIntensity = playerHurt ? 0.6 : 0;
        }
      });
    }

    // 2. Zombies + Collapsing Corpses
    const aliveIds = new Set<number>();
    for (const z of state.zombies) {
      if (z.hp <= 0) continue;
      aliveIds.add(z.id);

      let vis = this.zombieVisuals.get(z.id);
      if (!vis || vis.tier !== z.tier) {
        if (vis) this.zombieGroup.remove(vis.rig.root);
        vis = { tier: z.tier, rig: buildZombieMesh(z.tier, this.mats) };
        this.zombieGroup.add(vis.rig.root);
        this.zombieVisuals.set(z.id, vis);
      }

      const zSpec = ZOMBIE_MODEL_SPEC[z.tier];
      if (!vis.skinned && this.glbCache) {
        const zAsset = this.glbCache.getLoaded(CHARACTER_MODEL_URLS[zSpec.key]);
        if (zAsset) {
          const skinned = new SkinnedCharacterInstance(zAsset, zSpec.height);
          skinned.root.rotation.y = Math.PI * 0.5;
          vis.rig.root.add(skinned.root);
          hideProceduralMeshes(vis.rig.hips);
          vis.skinned = skinned;
        }
      }

      this.prevZombieSnap.set(z.id, { tier: z.tier, x: z.x, y: z.y, vx: z.vx });
      const rig = vis.rig;
      rig.root.position.set(worldLen(z.x), -worldLen(z.y), 0.08 + ((z.id % 5) - 2) * 0.05);
      const zFace = z.vx < -5 ? -1 : z.vx > 5 ? 1 : z.x < state.player.x ? 1 : -1;
      rig.root.rotation.y = zFace > 0 ? 0 : Math.PI;

      const phase = z.animPhase ?? state.elapsedTime * 5 + z.id;
      const spd = Math.min(1, Math.abs(z.vx) / Math.max(40, z.speed));
      const atk = z.attackAnimTimer ?? 0;
      const zHurt = (z.hurtTimer ?? 0) > 0;

      if (vis.skinned) {
        vis.skinned.applyPose({
          mode: 'zombie',
          walkPhase: phase,
          moveRatio: spd,
          attackAnimTimer: atk,
          reach: zSpec.reach,
          lean: zSpec.lean,
          baseEmissiveHex: zSpec.emissiveHex,
          baseEmissiveIntensity: zSpec.emissiveIntensity,
          hurt: zHurt,
          elapsedTime: state.elapsedTime,
        });
      } else {
        animateWalkPose(rig, phase, spd);
        if (atk > 0) {
          const swing = Math.sin((1 - atk / 0.45) * Math.PI);
          rig.torso.rotation.z = -0.25 * swing;
          rig.armL.rotation.z = Math.PI * 0.5 + swing * 0.95;
          rig.armR.rotation.z = Math.PI * 0.5 + swing * 0.95;
        } else {
          const reach = z.tier === 'runner' ? 0.35 : 0.55;
          rig.torso.rotation.z = z.tier === 'runner' ? -0.32 : -0.14;
          rig.armL.rotation.z = Math.PI * reach + Math.sin(phase) * 0.16;
          rig.armR.rotation.z = Math.PI * reach - Math.sin(phase) * 0.16;
        }

        for (const m of rig.bodyMeshes) {
          const mat = m.material as THREE.MeshStandardMaterial;
          if (mat !== this.mats.hydroGlow && mat !== this.mats.dangerRedEmissive && mat.emissive) {
            mat.emissive.setHex(zHurt ? 0xdc2626 : 0x000000);
            mat.emissiveIntensity = zHurt ? 0.75 : 0;
          }
        }
      }
    }

    for (const [id, vis] of this.zombieVisuals.entries()) {
      if (!aliveIds.has(id)) {
        this.zombieGroup.remove(vis.rig.root);
        this.zombieVisuals.delete(id);
        const snap = this.prevZombieSnap.get(id);
        if (snap) {
          this.prevZombieSnap.delete(id);
          const corpseRig = buildZombieMesh(snap.tier, this.mats);
          let corpseSkinned: SkinnedCharacterInstance | undefined;
          const zSpec = ZOMBIE_MODEL_SPEC[snap.tier];
          if (this.glbCache) {
            const zAsset = this.glbCache.getLoaded(CHARACTER_MODEL_URLS[zSpec.key]);
            if (zAsset) {
              corpseSkinned = new SkinnedCharacterInstance(zAsset, zSpec.height);
              corpseSkinned.root.rotation.y = snap.vx >= 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
              corpseSkinned.applyPose({
                mode: 'zombie',
                walkPhase: 0,
                moveRatio: 0,
                lean: 0.45,
                baseEmissiveHex: zSpec.emissiveHex,
                baseEmissiveIntensity: zSpec.emissiveIntensity,
              });
              corpseRig.root.add(corpseSkinned.root);
              hideProceduralMeshes(corpseRig.hips);
            }
          }
          corpseRig.root.position.set(worldLen(snap.x), -worldLen(snap.y), 0.1);
          this.zombieGroup.add(corpseRig.root);
          this.dyingCorpses.push({
            rig: corpseRig,
            skinned: corpseSkinned,
            ttl: 1.0,
            dir: snap.vx >= 0 ? -1 : 1,
          });
        }
      }
    }

    // Update dying corpses tipping over & sinking out cleanly
    for (let i = this.dyingCorpses.length - 1; i >= 0; i--) {
      const c = this.dyingCorpses[i];
      c.ttl -= dt;
      if (c.ttl <= 0) {
        this.zombieGroup.remove(c.rig.root);
        this.dyingCorpses.splice(i, 1);
        continue;
      }
      const pFall = Math.min(1, (1 - c.ttl) * 2.5);
      c.rig.root.rotation.z = c.dir * pFall * (Math.PI * 0.48);
      c.rig.root.position.y = -pFall * 0.14;
      if (c.ttl < 0.35) {
        c.rig.root.scale.setScalar(Math.max(0.05, c.ttl / 0.35));
      }
    }

    // 3. Raiders
    const raiderIds = new Set<number>();
    for (const r of state.raiders ?? []) {
      if (r.hp <= 0) continue;
      raiderIds.add(r.id);
      let entry = this.raiderVisuals.get(r.id);
      if (!entry) {
        const isBreacher = r.kind === 'breacher';
        const rig = createArticulatedBiped({
          scale: isBreacher ? 1.08 : 0.98,
          torsoColor: 0x7c2d12,
          limbColor: 0x27272a,
          skinColor: 0xb49680,
          eyeColor: 0xef4444,
          helmet: true,
          armoredPlates: isBreacher,
          mats: this.mats,
        });
        const gun = buildWeaponMesh(isBreacher ? 'shotgun' : 'pistol', this.mats);
        rig.weaponSocket.add(gun.group);
        this.raiderGroup.add(rig.root);
        entry = { rig, isBreacher };
        this.raiderVisuals.set(r.id, entry);
      }

      if (!entry.skinned && this.glbCache) {
        const rAsset = this.glbCache.getLoaded(CHARACTER_MODEL_URLS.raider);
        if (rAsset) {
          const skinned = new SkinnedCharacterInstance(rAsset, entry.isBreacher ? 1.84 : 1.72);
          skinned.root.rotation.y = Math.PI * 0.5;
          entry.rig.root.add(skinned.root);
          hideProceduralMeshes(entry.rig.hips);
          entry.skinned = skinned;
        }
      }
      if (entry.skinned && !entry.glbGun && this.glbCache) {
        const gun = buildFittedRifleMesh(this.glbCache, entry.isBreacher ? 0.92 : 0.72);
        if (gun) {
          entry.skinned.weaponSocket.add(gun);
          entry.glbGun = true;
        }
      }

      const rig = entry.rig;
      rig.root.position.set(worldLen(r.x), -worldLen(r.y), 0.12);
      const rFace = r.facing ?? (r.vx >= 0 ? 1 : -1);
      rig.root.rotation.y = rFace > 0 ? 0 : Math.PI;
      const rPhase = r.animPhase ?? state.elapsedTime * 6;
      const rSpd = Math.min(1, Math.abs(r.vx) / 140);
      if (entry.skinned) {
        entry.skinned.applyPose({
          mode: 'raider',
          walkPhase: rPhase,
          moveRatio: rSpd,
          localAim: 0,
          elapsedTime: state.elapsedTime,
        });
      } else {
        animateWalkPose(rig, rPhase, rSpd);
        rig.armR.rotation.z = Math.PI * 0.5;
      }
    }
    for (const [id, entry] of this.raiderVisuals.entries()) {
      if (!raiderIds.has(id)) {
        this.raiderGroup.remove(entry.rig.root);
        this.raiderVisuals.delete(id);
      }
    }

    // 4. Survivors (Field + Rescued in Bunker)
    const survIds = new Set<string>();
    const roleColors: Record<string, number> = {
      farming: 0x22c55e,
      power: 0xf59e0b,
      engineering: 0x38bdf8,
      security: 0x6366f1,
      idle: 0x94a3b8,
    };
    for (const s of state.survivors) {
      survIds.add(s.id);
      const roleKey = `${s.rescued ? s.role : 'field'}`;
      let entry = this.survivorVisuals.get(s.id);
      if (!entry || entry.roleKey !== roleKey) {
        if (entry) this.survivorGroup.remove(entry.rig.root);
        const rig = createArticulatedBiped({
          scale: 0.96,
          torsoColor: roleColors[s.role] ?? 0x64748b,
          limbColor: 0x334155,
          skinColor: 0xd6b59c,
          eyeColor: 0x7dd3fc,
          helmet: s.rescued,
          mats: this.mats,
        });
        this.survivorGroup.add(rig.root);
        entry = { rig, roleKey };
        this.survivorVisuals.set(s.id, entry);
      }

      if (!entry.skinned && this.glbCache) {
        const sAsset = this.glbCache.getLoaded(CHARACTER_MODEL_URLS.survivor);
        if (sAsset) {
          const skinned = new SkinnedCharacterInstance(sAsset, 1.66);
          skinned.root.rotation.y = Math.PI * 0.5;
          entry.rig.root.add(skinned.root);
          hideProceduralMeshes(entry.rig.hips);
          entry.skinned = skinned;
        }
      }

      const wx = s.rescued ? s.x : s.fieldX;
      const wy = s.rescued ? 0 : 0;
      const floorWy = s.rescued ? getSurvivorFloorY(s) : wy;
      entry.rig.root.position.set(worldLen(wx), -worldLen(floorWy), -0.18);
      if (entry.skinned) {
        entry.skinned.applyPose({
          mode: s.rescued ? 'survivor_indoor' : 'survivor_field',
          walkPhase: state.elapsedTime * 3.5 + wx * 0.05,
          moveRatio: s.rescued ? 0.35 : 0,
          elapsedTime: state.elapsedTime,
        });
      } else if (s.rescued) {
        animateWalkPose(entry.rig, state.elapsedTime * 3.5 + wx * 0.05, 0.35);
      } else {
        entry.rig.armL.rotation.z = Math.PI * 0.75 + Math.sin(state.elapsedTime * 5) * 0.25;
      }
    }
    for (const [id, entry] of this.survivorVisuals.entries()) {
      if (!survIds.has(id)) {
        this.survivorGroup.remove(entry.rig.root);
        this.survivorVisuals.delete(id);
      }
    }

    // 5. Shelter Engineering / Mining Bots
    const botIds = new Set<string>();
    for (const bot of state.shelter.bots ?? []) {
      botIds.add(bot.id);
      let vis = this.botVisuals.get(bot.id);
      if (!vis) {
        vis = this.buildTrackedBot();
        this.botGroup.add(vis.group);
        this.botVisuals.set(bot.id, vis);
      }
      if (!vis.glbMounted && this.glbCache) {
        const bAsset = this.glbCache.getLoaded(PROP_MODEL_URLS.bot);
        if (bAsset) {
          const clone = this.glbCache.instantiateClone(bAsset);
          prepareGlbMeshes(clone, { castShadow: true, receiveShadow: true, envMapIntensity: 0.8 });
          const fitted = fitPropGlbToBox(clone, 1.15, 0.92, 0.85, 0);
          vis.group.add(fitted);
          vis.fallbackGroup.visible = false;
          vis.drill.visible = false;
          vis.glbMounted = true;
        }
      }
      vis.group.position.set(worldLen(bot.x), -worldLen(bot.y), 0.22);
      vis.group.rotation.y = bot.targetX >= bot.x ? 0 : Math.PI;
      if (bot.activity === 'digging' || bot.activity === 'maintaining') {
        vis.drill.rotation.x += dt * 18;
        if (vis.glbMounted) {
          vis.group.position.y += Math.abs(Math.sin(state.elapsedTime * 22)) * 0.025;
        }
      }
    }
    for (const [id, vis] of this.botVisuals.entries()) {
      if (!botIds.has(id)) {
        this.botGroup.remove(vis.group);
        this.botVisuals.delete(id);
      }
    }
  }
}

function getSurvivorFloorY(s: SurvivorNpc): number {
  const map: Record<string, number> = {
    '0F': 0,
    B1: 200,
    B2: 400,
    B3: 600,
    B4: 800,
    B5: 1000,
    B6: 1200,
    B7: 1400,
  };
  return map[s.floor] ?? 0;
}
