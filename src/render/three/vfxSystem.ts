import * as THREE from 'three';
import type { GameState } from '../../core/types';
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
}

/**
 * 3D Combat VFX Engine: physical muzzle flash PointLight aligned to 3D barrel tip,
 * instanced 3D projectile/tracer streaks, expanding EMP/lightning/sonic shockwave rings,
 * orbital fusion strike sky pillar, and gravity-bounced metal/rock sparks.
 */
export class VfxSystem3D {
  readonly root = new THREE.Group();

  private muzzleFlashLight: THREE.PointLight;
  private muzzleStar: THREE.Mesh;
  private prevRecoilTimer = 0;

  private tracerPool: THREE.Mesh[] = [];
  private tracerGroup = new THREE.Group();

  private projectilePool: THREE.Mesh[] = [];
  private projectileGroup = new THREE.Group();

  private pulsePool: THREE.Mesh[] = [];
  private pulseGroup = new THREE.Group();

  private orbitalBeam: THREE.Mesh;

  private sparks: SparkParticle[] = [];
  private sparkInstanced: THREE.InstancedMesh;
  private dummy = new THREE.Object3D();
  private tmpColor = new THREE.Color();

  private prevZombieHurt = new Map<number, number>();
  private prevGateImpact = 0;

  constructor(mats: PbrMaterialLibrary) {
    void mats;

    this.muzzleFlashLight = new THREE.PointLight(0xfde047, 0, 12, 2);
    this.root.add(this.muzzleFlashLight);

    this.muzzleStar = new THREE.Mesh(
      new THREE.ConeGeometry(0.16, 0.52, 6),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.9 }),
    );
    this.muzzleStar.visible = false;
    this.root.add(this.muzzleStar);

    this.root.add(this.tracerGroup);
    this.root.add(this.projectileGroup);
    this.root.add(this.pulseGroup);

    this.orbitalBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(1.15, 1.5, 42, 16),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      }),
    );
    this.orbitalBeam.position.set(worldLen(-580), 18, -0.4);
    this.orbitalBeam.visible = false;
    this.root.add(this.orbitalBeam);

    const sparkGeo = new THREE.BoxGeometry(0.075, 0.075, 0.075);
    const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.sparkInstanced = new THREE.InstancedMesh(sparkGeo, sparkMat, 180);
    this.sparkInstanced.frustumCulled = false;
    this.root.add(this.sparkInstanced);
  }

  private emitSparks(
    tx: number,
    ty: number,
    tz: number,
    count: number,
    colorHex: number,
    speed = 5.5,
  ): void {
    for (let i = 0; i < count; i++) {
      if (this.sparks.length >= 180) this.sparks.shift();
      this.sparks.push({
        x: tx,
        y: ty,
        z: tz,
        vx: (Math.random() - 0.5) * speed * 1.6,
        vy: Math.random() * speed * 0.9 + 1.2,
        vz: (Math.random() - 0.5) * speed * 0.8,
        life: 0.3 + Math.random() * 0.25,
        maxLife: 0.55,
        size: 0.7 + Math.random() * 0.7,
        colorHex,
      });
    }
  }

  update(state: GameState, dt: number, muzzleThreePos: THREE.Vector3): void {
    // 1. Muzzle flash synced to true 3D weapon muzzle & aimAngle
    const rec = state.player.recoilTimer ?? 0;
    if (rec > this.prevRecoilTimer + 0.03) {
      this.emitSparks(muzzleThreePos.x, muzzleThreePos.y, muzzleThreePos.z, 6, 0xfef08a, 4.2);
    }
    this.prevRecoilTimer = rec;

    if (rec > 0.08) {
      const k = (rec - 0.08) / 0.08;
      this.muzzleFlashLight.position.copy(muzzleThreePos);
      this.muzzleFlashLight.intensity = 28 * k;
      this.muzzleStar.visible = true;
      this.muzzleStar.position.copy(muzzleThreePos);
      const aimX = Math.cos(state.player.aimAngle);
      const aimY = -Math.sin(state.player.aimAngle);
      const dir = new THREE.Vector3(aimX, aimY, 0).normalize();
      this.muzzleStar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      this.muzzleStar.scale.setScalar(0.6 + k * 0.7);
    } else {
      this.muzzleFlashLight.intensity = 0;
      this.muzzleStar.visible = false;
    }

    // Detect zombie hits & outer gate impacts for physical 3D sparks
    for (const z of state.zombies) {
      const prevH = this.prevZombieHurt.get(z.id) ?? 0;
      const curH = z.hurtTimer ?? 0;
      if (curH > prevH + 0.05) {
        this.emitSparks(worldLen(z.x), -worldLen(z.y) + 1.05, 0.14, 7, 0xef4444, 4.8);
      }
      this.prevZombieHurt.set(z.id, curH);
    }
    const gImp = state.gateImpactTimer ?? 0;
    if (gImp > this.prevGateImpact + 0.05) {
      this.emitSparks(worldLen(0), 1.35, 0.1, 8, 0xfbbf24, 6.2);
    }
    this.prevGateImpact = gImp;

    // 2. Tracers
    while (this.tracerPool.length < state.tracers.length) {
      const m = new THREE.Mesh(
        new THREE.CylinderGeometry(0.025, 0.025, 1, 5),
        new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.9 }),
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
      const a = new THREE.Vector3(worldLen(t.x1), -worldLen(t.y1), 0.14);
      const b = new THREE.Vector3(worldLen(t.x2), -worldLen(t.y2), 0.14);
      const len = Math.max(0.05, a.distanceTo(b));
      m.position.copy(a).lerp(b, 0.5);
      m.scale.set(1, len, 1);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize());
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.color.set(t.color);
      mat.opacity = Math.min(1, t.ttl * 7);
    });

    // 3. Projectiles
    while (this.projectilePool.length < state.projectiles.length) {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.06, 0.06),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8 }),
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
      m.position.set(worldLen(pr.x), -worldLen(pr.y), 0.14);
      m.rotation.z = Math.atan2(-pr.vy, pr.vx);
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.color.setHex(
        pr.weapon === 'railgun'
          ? 0xa855f7
          : pr.weapon === 'pulse'
            ? 0x38bdf8
            : pr.owner === 'enemy'
              ? 0xef4444
              : 0xfef08a,
      );
    });

    // 4. Sonic / EMP / Lightning Shockwave Rings
    const pulses = state.sonicPulses ?? [];
    while (this.pulsePool.length < pulses.length) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(1, 0.045, 6, 28),
        new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.75 }),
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
      (ring.material as THREE.MeshBasicMaterial).opacity = Math.min(0.85, p.ttl * 2.1);
    });

    // 5. Orbital Fusion Sky Beam
    const orbFlash = state.shelter.superweapons?.orbitalFlashTimer ?? 0;
    this.orbitalBeam.visible = orbFlash > 0.04;
    if (this.orbitalBeam.visible) {
      const s = 0.55 + Math.sin(state.elapsedTime * 28) * 0.25;
      this.orbitalBeam.scale.set(s, 1, s);
      (this.orbitalBeam.material as THREE.MeshBasicMaterial).opacity = Math.min(0.8, orbFlash * 0.9);
    }

    // 6. Spark Particles (gravity + Y=0 ground bounce)
    let activeSparks = 0;
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const sp = this.sparks[i];
      sp.life -= dt;
      if (sp.life <= 0) {
        this.sparks.splice(i, 1);
        continue;
      }
      sp.vy -= 14.5 * dt;
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.z += sp.vz * dt;
      if (sp.y < 0.03 && sp.x < 0) {
        sp.y = 0.03;
        sp.vy *= -0.35;
      }

      if (activeSparks < 180) {
        this.dummy.position.set(sp.x, sp.y, sp.z);
        this.dummy.rotation.set(sp.life * 6, sp.life * 4, 0);
        const sc = sp.size * (sp.life / sp.maxLife);
        this.dummy.scale.setScalar(Math.max(0.1, sc));
        this.dummy.updateMatrix();
        this.sparkInstanced.setMatrixAt(activeSparks, this.dummy.matrix);
        this.sparkInstanced.setColorAt(activeSparks, this.tmpColor.setHex(sp.colorHex));
        activeSparks++;
      }
    }
    this.sparkInstanced.count = activeSparks;
    this.sparkInstanced.instanceMatrix.needsUpdate = true;
    if (this.sparkInstanced.instanceColor) this.sparkInstanced.instanceColor.needsUpdate = true;
  }
}
