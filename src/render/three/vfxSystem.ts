import * as THREE from 'three';
import { WORLD } from '../../core/constants';
import type { GameState, WeaponId, ZombieTier } from '../../core/types';
import { worldLen } from './coords';
import type { PbrMaterialLibrary } from './pbrMaterials';

interface SparkParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  colorHex: number;
  floorY: number;
  gravity: number;
}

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

interface SteamPuff {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
  colorHex: number;
}

interface LocalRing {
  x: number;
  y: number;
  z: number;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  colorHex: number;
  quat: THREE.Quaternion;
}

interface DustMote {
  x: number;
  y: number;
  z: number;
  phase: number;
  speed: number;
  size: number;
}

const WEAPON_MUZZLE_STYLE: Record<
  WeaponId,
  { color: number; lightIntensity: number; scale: number; sparks: number; shellColor: number | null }
> = {
  pistol: { color: 0xfef08a, lightIntensity: 34, scale: 1.0, sparks: 8, shellColor: 0xeab308 },
  crossbow: { color: 0x6ee7b7, lightIntensity: 14, scale: 0.65, sparks: 4, shellColor: null },
  shotgun: { color: 0xfb923c, lightIntensity: 54, scale: 1.75, sparks: 15, shellColor: 0xdc2626 },
  pulse: { color: 0x38bdf8, lightIntensity: 48, scale: 1.38, sparks: 10, shellColor: 0x38bdf8 },
  railgun: { color: 0xf0abfc, lightIntensity: 74, scale: 2.15, sparks: 18, shellColor: null },
};

/**
 * 3D Combat & Sanctuary VFX Engine:
 * - Weapon-specific volumetric cross-flare muzzle flashes + dynamic PointLight
 * - 3D gravity-bounced ejected brass/shell casings (InstancedMesh)
 * - Bold additive-blended weapon tracer ribbons & bright glowing projectiles
 * - Directional blood/acid/armor hit sparks & enemy kill shockwave bursts
 * - Blast-gate hydraulic steam clouds, airlock mist, smoke clouds, bot mining sparks,
 *   high-voltage shock-grid arcs, and warm indoor floating dust motes.
 */
export class VfxSystem3D {
  readonly root = new THREE.Group();

  private muzzleFlashLight: THREE.PointLight;
  private muzzleGroup = new THREE.Group();
  private muzzleCoreMat: THREE.MeshBasicMaterial;
  private muzzleFlareMat: THREE.MeshBasicMaterial;
  private prevRecoilTimer = 0;

  private tracerPool: THREE.Mesh[] = [];
  private tracerGroup = new THREE.Group();

  private projectilePool: THREE.Mesh[] = [];
  private projectileGroup = new THREE.Group();

  private pulsePool: THREE.Mesh[] = [];
  private pulseGroup = new THREE.Group();

  private localRings: LocalRing[] = [];
  private localRingPool: THREE.Mesh[] = [];
  private localRingGroup = new THREE.Group();

  private orbitalBeam: THREE.Mesh;

  private sparks: SparkParticle[] = [];
  private sparkInstanced: THREE.InstancedMesh;

  private shells: ShellCasing[] = [];
  private shellInstanced: THREE.InstancedMesh;

  private steamPuffs: SteamPuff[] = [];
  private steamInstanced: THREE.InstancedMesh;

  private dustMotes: DustMote[] = [];
  private dustInstanced: THREE.InstancedMesh;

  private dummy = new THREE.Object3D();
  private tmpColor = new THREE.Color();
  private upAxis = new THREE.Vector3(0, 1, 0);

  private prevZombieMap = new Map<number, { x: number; y: number; tier: ZombieTier; hurt: number }>();
  private prevRaiderHurt = new Map<number, number>();
  private prevGateImpact = 0;
  private prevOuterGateOpen: boolean | null = null;
  private envSparkAcc = 0;

  constructor(mats: PbrMaterialLibrary) {
    void mats;

    this.muzzleFlashLight = new THREE.PointLight(0xfde047, 0, 15, 1.8);
    this.root.add(this.muzzleFlashLight);

    this.muzzleCoreMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.muzzleFlareMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    // Volumetric multi-plane star + cone muzzle flash pointing along +Y (rotated onto aim dir)
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.72, 7), this.muzzleFlareMat);
    cone.position.y = 0.32;
    this.muzzleGroup.add(cone);

    const core = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 8), this.muzzleCoreMat);
    core.position.y = 0.08;
    this.muzzleGroup.add(core);

    const finGeo = new THREE.PlaneGeometry(0.56, 0.24);
    for (let i = 0; i < 3; i++) {
      const fin = new THREE.Mesh(finGeo, this.muzzleFlareMat);
      fin.position.y = 0.14;
      fin.rotation.y = (i * Math.PI) / 3;
      this.muzzleGroup.add(fin);
    }
    this.muzzleGroup.visible = false;
    this.root.add(this.muzzleGroup);

    this.root.add(this.tracerGroup);
    this.root.add(this.projectileGroup);
    this.root.add(this.pulseGroup);
    this.root.add(this.localRingGroup);

    this.orbitalBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(1.15, 1.5, 42, 16),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.orbitalBeam.position.set(worldLen(-580), 18, -0.4);
    this.orbitalBeam.visible = false;
    this.root.add(this.orbitalBeam);

    // Sparks InstancedMesh (up to 320 high-energy sparks & blood/acid droplets)
    const sparkGeo = new THREE.BoxGeometry(0.085, 0.085, 0.085);
    const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.sparkInstanced = new THREE.InstancedMesh(sparkGeo, sparkMat, 320);
    this.sparkInstanced.frustumCulled = false;
    this.root.add(this.sparkInstanced);

    // 3D Shell Casings InstancedMesh (up to 80 brass casings / shotgun hulls)
    const shellGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.075, 6);
    const shellMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      metalness: 0.82,
      roughness: 0.26,
      emissive: 0x3f2e08,
      emissiveIntensity: 0.28,
    });
    this.shellInstanced = new THREE.InstancedMesh(shellGeo, shellMat, 80);
    this.shellInstanced.frustumCulled = false;
    this.root.add(this.shellInstanced);

    // Steam & Mist Puffs InstancedMesh (up to 80 volumetric puffs)
    const steamGeo = new THREE.IcosahedronGeometry(0.26, 1);
    const steamMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
    });
    this.steamInstanced = new THREE.InstancedMesh(steamGeo, steamMat, 80);
    this.steamInstanced.frustumCulled = false;
    this.root.add(this.steamInstanced);

    // Warm Indoor Floating Dust Motes (55 sanctuary ambience motes)
    const dustGeo = new THREE.SphereGeometry(0.028, 5, 5);
    const dustMat = new THREE.MeshBasicMaterial({
      color: 0xfef3c7,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.dustInstanced = new THREE.InstancedMesh(dustGeo, dustMat, 55);
    this.dustInstanced.frustumCulled = false;
    this.root.add(this.dustInstanced);

    for (let i = 0; i < 55; i++) {
      this.dustMotes.push({
        x: worldLen(40 + ((i * 97) % 1040)),
        y: 0.35 + ((i * 37) % 280) * 0.01,
        z: -2.2 + ((i * 23) % 30) * 0.1,
        phase: i * 1.13,
        speed: 0.22 + (i % 5) * 0.06,
        size: 0.65 + (i % 4) * 0.25,
      });
    }
  }

  private emitSparks(
    tx: number,
    ty: number,
    tz: number,
    count: number,
    colorHex: number,
    speed = 5.5,
    dirX = 0,
    floorY = 0,
  ): void {
    for (let i = 0; i < count; i++) {
      if (this.sparks.length >= 320) this.sparks.shift();
      this.sparks.push({
        x: tx,
        y: ty,
        z: tz,
        vx: dirX * speed * (0.4 + Math.random() * 0.7) + (Math.random() - 0.5) * speed * 1.4,
        vy: Math.random() * speed * 0.95 + 1.0,
        vz: (Math.random() - 0.5) * speed * 0.85,
        life: 0.28 + Math.random() * 0.32,
        maxLife: 0.6,
        size: 0.75 + Math.random() * 0.85,
        colorHex,
        floorY,
        gravity: 14.5,
      });
    }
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

  private emitSteam(
    tx: number,
    ty: number,
    tz: number,
    count: number,
    vxBias: number,
    vyBias: number,
    colorHex: number,
    startScale = 0.6,
    endScale = 2.4,
  ): void {
    for (let i = 0; i < count; i++) {
      if (this.steamPuffs.length >= 80) this.steamPuffs.shift();
      this.steamPuffs.push({
        x: tx + (Math.random() - 0.5) * 0.35,
        y: ty + (Math.random() - 0.5) * 0.4,
        z: tz + (Math.random() - 0.5) * 0.35,
        vx: vxBias + (Math.random() - 0.5) * 1.4,
        vy: vyBias + Math.random() * 0.9,
        vz: (Math.random() - 0.5) * 0.9,
        life: 0.65 + Math.random() * 0.55,
        maxLife: 1.2,
        startScale,
        endScale,
        colorHex,
      });
    }
  }

  private spawnLocalRing(
    tx: number,
    ty: number,
    tz: number,
    maxRadius: number,
    colorHex: number,
    life = 0.28,
    normal?: THREE.Vector3,
  ): void {
    if (this.localRings.length >= 24) this.localRings.shift();
    const quat = new THREE.Quaternion();
    if (normal) {
      quat.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal.clone().normalize());
    }
    this.localRings.push({
      x: tx,
      y: ty,
      z: tz,
      radius: 0.08,
      maxRadius,
      life,
      maxLife: life,
      colorHex,
      quat,
    });
  }

  update(state: GameState, dt: number, muzzleThreePos: THREE.Vector3): void {
    const weapon = state.player.weapon;
    const style = WEAPON_MUZZLE_STYLE[weapon] ?? WEAPON_MUZZLE_STYLE.pistol;
    const playerFloorThreeY = -worldLen(state.player.y);

    // 1. Muzzle flash + shell casings + railgun shock rings
    const rec = state.player.recoilTimer ?? 0;
    if (rec > this.prevRecoilTimer + 0.03) {
      const aimDirX = Math.cos(state.player.aimAngle);
      const aimDirY = -Math.sin(state.player.aimAngle);
      this.emitSparks(
        muzzleThreePos.x,
        muzzleThreePos.y,
        muzzleThreePos.z,
        style.sparks,
        style.color,
        weapon === 'shotgun' ? 7.2 : 5.0,
        aimDirX,
        playerFloorThreeY,
      );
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
        const dirVec = new THREE.Vector3(aimDirX, aimDirY, 0).normalize();
        for (let k = 1; k <= 3; k++) {
          this.spawnLocalRing(
            muzzleThreePos.x + dirVec.x * k * 1.15,
            muzzleThreePos.y + dirVec.y * k * 1.15,
            muzzleThreePos.z,
            0.48 + k * 0.14,
            0xf0abfc,
            0.24 + k * 0.04,
            dirVec,
          );
        }
      } else if (weapon === 'shotgun') {
        this.emitSteam(
          muzzleThreePos.x + aimDirX * 0.35,
          muzzleThreePos.y + aimDirY * 0.35,
          muzzleThreePos.z,
          3,
          aimDirX * 2.2,
          0.4,
          0xe2e8f0,
          0.35,
          1.25,
        );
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
      this.muzzleGroup.scale.set(s, s * 1.15, s);
    } else {
      this.muzzleFlashLight.intensity = 0;
      this.muzzleGroup.visible = false;
    }

    // 2. Detect zombie hits, zombie deaths, raider hits & outer gate slams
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
          this.emitSparks(zx, zy, 0.14, 11, 0x84cc16, 5.4, hitDir, 0);
        } else if (z.tier === 'armored' || z.tier === 'boss') {
          this.emitSparks(zx, zy, 0.14, 8, 0xfbbf24, 6.4, -hitDir, 0);
          this.emitSparks(zx, zy, 0.14, 6, 0xdc2626, 4.4, hitDir, 0);
        } else {
          this.emitSparks(zx, zy, 0.14, 11, 0xef4444, 5.2, hitDir, 0);
        }
      }
      this.prevZombieMap.set(z.id, { x: z.x, y: z.y, tier: z.tier, hurt: curH });
    }
    for (const [id, snap] of this.prevZombieMap.entries()) {
      if (!aliveIds.has(id)) {
        const zx = worldLen(snap.x);
        const zy = -worldLen(snap.y) + (snap.tier === 'boss' ? 1.45 : 0.98);
        const burstColor =
          snap.tier === 'boss' ? 0xfde047 : snap.tier === 'acid' ? 0x84cc16 : 0xef4444;
        const burstCount = snap.tier === 'boss' ? 32 : 16;
        this.emitSparks(zx, zy, 0.16, burstCount, burstColor, snap.tier === 'boss' ? 8.5 : 6.0, 0, 0);
        this.spawnLocalRing(
          zx,
          zy,
          0.22,
          snap.tier === 'boss' ? 2.8 : 0.95,
          burstColor,
          snap.tier === 'boss' ? 0.55 : 0.26,
        );
        this.prevZombieMap.delete(id);
      }
    }

    for (const r of state.raiders ?? []) {
      const prevH = this.prevRaiderHurt.get(r.id) ?? 0;
      const curH = r.hurtTimer ?? 0;
      if (curH > prevH + 0.04) {
        const hitDir = Math.sign(r.x - state.player.x) || 1;
        this.emitSparks(worldLen(r.x), -worldLen(r.y) + 1.05, 0.14, 9, 0xf97316, 5.4, hitDir, 0);
      }
      this.prevRaiderHurt.set(r.id, curH);
    }

    const gImp = state.gateImpactTimer ?? 0;
    if (gImp > this.prevGateImpact + 0.05) {
      this.emitSparks(worldLen(0), 1.35, 0.14, 12, 0xfbbf24, 6.8, -0.8, 0);
    }
    this.prevGateImpact = gImp;

    // 3. Blast-gate slam hydraulic steam clouds (iconic "回家封门" safety feedback!)
    const curOuterOpen = Boolean(state.shelter.outerGateOpen);
    if (this.prevOuterGateOpen === true && !curOuterOpen) {
      for (let h = 0.4; h <= 3.2; h += 0.7) {
        this.emitSteam(worldLen(WORLD.OUTER_GATE_X) - 0.12, h, 0.25, 3, -1.8, 0.45, 0xe0f2fe, 0.45, 1.9);
        this.emitSteam(worldLen(WORLD.OUTER_GATE_X) + 0.16, h, 0.25, 3, 1.8, 0.45, 0xe0f2fe, 0.45, 1.9);
      }
      this.spawnLocalRing(worldLen(WORLD.OUTER_GATE_X), 1.8, 0.28, 1.8, 0x38bdf8, 0.42);
    }
    this.prevOuterGateOpen = curOuterOpen;

    // 4. Periodic environmental sparks & mist (airlock, smoke clouds, shock grid, bots)
    this.envSparkAcc += dt;
    if (this.envSparkAcc >= 0.14) {
      this.envSparkAcc = 0;

      if (state.player.airlockTimer > 0 && !state.shelter.blackout) {
        this.emitSteam(worldLen(WORLD.AIRLOCK_X), 2.6, 0.1, 3, 0, -1.4, 0xbae6fd, 0.45, 1.5);
      }

      for (const sc of state.smokeClouds) {
        if (sc.remaining > 0) {
          this.emitSteam(
            worldLen(sc.x + (Math.random() - 0.5) * sc.radius * 1.1),
            0.6 + Math.random() * 1.4,
            0.25,
            2,
            0,
            0.6,
            0xcbd5e1,
            0.9,
            2.6,
          );
        }
      }

      if ((state.shelter.shockGridLevel ?? 0) > 0 && !state.shelter.blackout) {
        const sx = worldLen(-105 + Math.random() * 92);
        this.emitSparks(sx, 0.4 + Math.random() * 1.1, 0.18, 3, 0x38bdf8, 3.6, 0, 0);
      }

      for (const bot of state.shelter.bots ?? []) {
        if (bot.activity === 'digging' || bot.activity === 'maintaining') {
          const bx = worldLen(bot.x);
          const by = -worldLen(bot.y) + 0.72;
          this.emitSparks(
            bx,
            by,
            0.15,
            bot.activity === 'digging' ? 5 : 3,
            bot.activity === 'digging' ? 0xf59e0b : 0x38bdf8,
            4.2,
            0,
            -worldLen(bot.y),
          );
        }
      }
    }

    // 5. Tracers (bold additive ribbons)
    while (this.tracerPool.length < state.tracers.length) {
      const m = new THREE.Mesh(
        new THREE.CylinderGeometry(0.042, 0.022, 1, 6),
        new THREE.MeshBasicMaterial({
          color: 0xfef08a,
          transparent: true,
          opacity: 0.95,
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

    // 6. Projectiles (elongated luminous bolts)
    while (this.projectilePool.length < state.projectiles.length) {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(0.46, 0.085, 0.085),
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
        m.scale.set(2.0, 1.35, 1.35);
        mat.color.setHex(0xf0abfc);
      } else if (pr.weapon === 'pulse') {
        m.scale.set(1.4, 1.15, 1.15);
        mat.color.setHex(0x38bdf8);
      } else if (pr.weapon === 'crossbow') {
        m.scale.set(1.3, 0.8, 0.8);
        mat.color.setHex(0x6ee7b7);
      } else if (pr.owner === 'enemy') {
        m.scale.set(1.0, 1.0, 1.0);
        mat.color.setHex(0xef4444);
      } else {
        m.scale.set(1.15, 0.95, 0.95);
        mat.color.setHex(0xfef08a);
      }
    });

    // 7. Sonic / EMP / Lightning Shockwave Rings
    const pulses = state.sonicPulses ?? [];
    while (this.pulsePool.length < pulses.length) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(1, 0.055, 8, 32),
        new THREE.MeshBasicMaterial({
          color: 0x7dd3fc,
          transparent: true,
          opacity: 0.82,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      this.pulsePool.push(ring);
      this.pulseGroup.add(ring);
    }
    this.pulsePool.forEach((ring, idx) => {
      const p = pulses[idx];
      if (!p || p.ttl <= 0) {
        ring.visible = false;
        return;
      }
      ring.visible = true;
      const r = Math.max(0.2, worldLen(p.radius));
      ring.position.set(worldLen(p.x), -worldLen(p.y), 0.25);
      ring.scale.setScalar(r);
      (ring.material as THREE.MeshBasicMaterial).opacity = Math.min(0.88, p.ttl * 2.2);
    });

    // 8. Local transient rings (kill bursts, railgun shock rings, gate lock wave)
    while (this.localRingPool.length < this.localRings.length) {
      const rMesh = new THREE.Mesh(
        new THREE.TorusGeometry(1, 0.06, 6, 24),
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.85,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      this.localRingPool.push(rMesh);
      this.localRingGroup.add(rMesh);
    }
    for (let i = this.localRings.length - 1; i >= 0; i--) {
      const lr = this.localRings[i];
      lr.life -= dt;
      if (lr.life <= 0) {
        this.localRings.splice(i, 1);
        continue;
      }
      const prog = 1 - lr.life / lr.maxLife;
      lr.radius = 0.08 + (lr.maxRadius - 0.08) * prog;
    }
    this.localRingPool.forEach((mesh, idx) => {
      const lr = this.localRings[idx];
      if (!lr) {
        mesh.visible = false;
        return;
      }
      mesh.visible = true;
      mesh.position.set(lr.x, lr.y, lr.z);
      mesh.quaternion.copy(lr.quat);
      mesh.scale.setScalar(lr.radius);
      const mat = mesh.material as THREE.MeshBasicMaterial;
      mat.color.setHex(lr.colorHex);
      mat.opacity = Math.max(0, (lr.life / lr.maxLife) * 0.85);
    });

    // 9. Orbital Fusion Sky Beam
    const orbFlash = state.shelter.superweapons?.orbitalFlashTimer ?? 0;
    this.orbitalBeam.visible = orbFlash > 0.04;
    if (this.orbitalBeam.visible) {
      const s = 0.55 + Math.sin(state.elapsedTime * 28) * 0.25;
      this.orbitalBeam.scale.set(s, 1, s);
      (this.orbitalBeam.material as THREE.MeshBasicMaterial).opacity = Math.min(0.85, orbFlash * 0.95);
    }

    // 10. Spark & Debris Particles
    let activeSparks = 0;
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i];
      sp.life -= dt;
      if (sp.life <= 0) {
        this.sparks.splice(i, 1);
        continue;
      }
      sp.vy -= sp.gravity * dt;
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.z += sp.vz * dt;
      if (sp.y < sp.floorY + 0.03) {
        sp.y = sp.floorY + 0.03;
        sp.vy *= -0.35;
        sp.vx *= 0.72;
      }

      if (activeSparks < 320) {
        this.dummy.position.set(sp.x, sp.y, sp.z);
        this.dummy.rotation.set(sp.life * 8, sp.life * 5, 0);
        const sc = sp.size * (sp.life / sp.maxLife);
        this.dummy.scale.set(Math.max(0.1, sc * 1.4), Math.max(0.1, sc), Math.max(0.1, sc));
        this.dummy.updateMatrix();
        this.sparkInstanced.setMatrixAt(activeSparks, this.dummy.matrix);
        this.sparkInstanced.setColorAt(activeSparks, this.tmpColor.setHex(sp.colorHex));
        activeSparks++;
      }
    }
    this.sparkInstanced.count = activeSparks;
    this.sparkInstanced.instanceMatrix.needsUpdate = true;
    if (this.sparkInstanced.instanceColor) this.sparkInstanced.instanceColor.needsUpdate = true;

    // 11. 3D Brass Shell Casings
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

    // 12. Steam & Mist Puffs
    let activeSteam = 0;
    for (let i = this.steamPuffs.length - 1; i >= 0; i--) {
      const pf = this.steamPuffs[i];
      pf.life -= dt;
      if (pf.life <= 0) {
        this.steamPuffs.splice(i, 1);
        continue;
      }
      pf.vx *= 1 - Math.min(0.9, dt * 1.8);
      pf.x += pf.vx * dt;
      pf.y += pf.vy * dt;
      pf.z += pf.vz * dt;
      if (activeSteam < 80) {
        const prog = 1 - pf.life / pf.maxLife;
        const sc = (pf.startScale + (pf.endScale - pf.startScale) * prog) * Math.min(1, pf.life * 3);
        this.dummy.position.set(pf.x, pf.y, pf.z);
        this.dummy.rotation.set(prog * 2, prog * 3, 0);
        this.dummy.scale.setScalar(Math.max(0.05, sc));
        this.dummy.updateMatrix();
        this.steamInstanced.setMatrixAt(activeSteam, this.dummy.matrix);
        this.steamInstanced.setColorAt(activeSteam, this.tmpColor.setHex(pf.colorHex));
        activeSteam++;
      }
    }
    this.steamInstanced.count = activeSteam;
    this.steamInstanced.instanceMatrix.needsUpdate = true;
    if (this.steamInstanced.instanceColor) this.steamInstanced.instanceColor.needsUpdate = true;

    // 13. Warm Indoor Floating Dust Motes (sanctuary warmth contrast)
    const showDust = !state.shelter.blackout;
    this.dustInstanced.visible = showDust;
    if (showDust) {
      const t = state.elapsedTime;
      for (let i = 0; i < this.dustMotes.length; i++) {
        const dm = this.dustMotes[i];
        const mx = dm.x + Math.sin(t * dm.speed + dm.phase) * 0.32;
        const my = dm.y + Math.cos(t * dm.speed * 0.8 + dm.phase) * 0.22;
        this.dummy.position.set(mx, my, dm.z);
        this.dummy.rotation.set(0, 0, 0);
        this.dummy.scale.setScalar(dm.size * (0.75 + 0.25 * Math.sin(t * 1.5 + dm.phase)));
        this.dummy.updateMatrix();
        this.dustInstanced.setMatrixAt(i, this.dummy.matrix);
      }
      this.dustInstanced.count = this.dustMotes.length;
      this.dustInstanced.instanceMatrix.needsUpdate = true;
    }
  }
}
