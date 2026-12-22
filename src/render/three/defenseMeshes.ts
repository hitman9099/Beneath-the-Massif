import * as THREE from 'three';
import { WORLD } from '../../core/constants';
import type { GameState, InteriorDefenseKind, InteriorDefenseSlot } from '../../core/types';
import { worldLen } from './coords';
import {
  GlbOverrideCache,
  PROP_MODEL_URLS,
  fitPropGlbToBox,
  prepareGlbMeshes,
} from './glbLoader';
import type { PbrMaterialLibrary } from './pbrMaterials';
import { createPlasmaBeamMaterial } from './vfxShaders';

interface InteriorDefVisual {
  key: string;
  group: THREE.Group;
  rotor?: THREE.Object3D;
}

/**
 * Pure exported factory helper so tests can instantiate and validate all 4 interior defense types.
 */
export function buildInteriorDefenseMesh(
  kind: InteriorDefenseKind | null,
  level: number,
  mats: PbrMaterialLibrary,
): { group: THREE.Group; rotor?: THREE.Object3D } {
  const group = new THREE.Group();
  const basePad = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.1, 0.85), mats.gunmetal);
  basePad.position.set(0, 0.05, 0);
  basePad.receiveShadow = true;
  group.add(basePad);

  if (!kind) {
    const marker = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.04, 0.55), mats.hazardYellow);
    marker.position.set(0, 0.11, 0);
    group.add(marker);
    return { group };
  }

  let rotor: THREE.Object3D | undefined;
  switch (kind) {
    case 'auto_sentry': {
      const tripod = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.34, 0.85, 8), mats.gunmetal);
      tripod.position.set(0, 0.48, 0);
      tripod.castShadow = true;
      group.add(tripod);

      const pod = new THREE.Group();
      pod.position.set(0, 0.98, 0);
      const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.28, 0.34), mats.rivetedSteel);
      pod.add(receiver);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.65, 8), mats.chromePiston);
      barrel.rotation.z = Math.PI * 0.5;
      barrel.position.set(-0.48, 0.02, 0);
      pod.add(barrel);
      const sensor = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.12), mats.amberEmissive);
      sensor.position.set(-0.22, 0.18, 0.1);
      pod.add(sensor);
      rotor = pod;
      group.add(pod);
      break;
    }

    case 'laser_tripwire': {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.45, 0.48), mats.gunmetal);
      post.position.set(0, 0.78, 0);
      post.castShadow = true;
      group.add(post);

      for (const ly of [0.45, 0.88, 1.32]) {
        const beam = new THREE.Mesh(
          new THREE.CylinderGeometry(0.025, 0.025, 1.15, 6),
          mats.dangerRedEmissive,
        );
        beam.rotation.x = Math.PI * 0.5;
        beam.position.set(0, ly, 0);
        group.add(beam);
      }
      break;
    }

    case 'tesla_coil': {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.4, 0.75, 12), mats.rivetedSteel);
      base.position.set(0, 0.42, 0);
      base.castShadow = true;
      group.add(base);

      const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.85, 12), mats.copperCoil);
      coil.position.set(0, 1.15, 0);
      group.add(coil);

      const torus = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.08, 8, 16), mats.cyanHolo);
      torus.rotation.x = Math.PI * 0.5;
      torus.position.set(0, 1.62, 0);
      rotor = torus;
      group.add(torus);
      break;
    }

    case 'steel_barricade': {
      const shield = new THREE.Mesh(new THREE.BoxGeometry(0.26, 1.42, 1.18), mats.rivetedSteel);
      shield.position.set(-0.08, 0.74, 0);
      shield.rotation.z = 0.18;
      shield.castShadow = true;
      group.add(shield);

      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.14, 0.85), mats.hazardYellow);
      brace.position.set(0.18, 0.45, 0);
      brace.rotation.z = -0.65;
      group.add(brace);
      break;
    }
  }

  if (level >= 2) {
    const badge = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.08, 0.5),
      level >= 3 ? mats.cyanHolo : mats.amberEmissive,
    );
    badge.position.set(0, 0.13, 0.2);
    group.add(badge);
  }

  return { group, rotor };
}

/**
 * 3D active defense weapons: 0F ceiling MG turret, rooftop gimbal laser cannon + beams,
 * 4-rotor patrolling armed drone with searchlight cone, and interior depth defense slots.
 */
export class DefenseScene3D {
  readonly root = new THREE.Group();
  private mats: PbrMaterialLibrary;
  private glbCache?: GlbOverrideCache;

  private turretGroup = new THREE.Group();
  private turretPod = new THREE.Group();
  private turretFallback = new THREE.Group();
  private turretArmor2: THREE.Mesh;
  private turretBarrel2: THREE.Mesh;
  private turretGlbMounted = false;

  private laserGroup = new THREE.Group();
  private laserTurret = new THREE.Group();
  private laserFallback = new THREE.Group();
  private laserTipMat: THREE.MeshStandardMaterial;
  private laserGlbMounted = false;

  private droneGroup = new THREE.Group();
  private droneFallback = new THREE.Group();
  private droneRotors: THREE.Mesh[] = [];
  private droneCone: THREE.Mesh;
  private droneSpot: THREE.SpotLight;
  private dronePadGroup = new THREE.Group();
  private droneGlbMounted = false;

  private interiorGroup = new THREE.Group();
  private interiorMap = new Map<string, InteriorDefVisual>();

  private laserBeamPool: Array<{ mesh: THREE.Mesh; mat: THREE.ShaderMaterial }> = [];
  private laserBeamGroup = new THREE.Group();
  private laserBeamGeo = new THREE.CylinderGeometry(0.11, 0.11, 1, 12, 1, true);

  constructor(mats: PbrMaterialLibrary, glbCache?: GlbOverrideCache) {
    this.mats = mats;
    this.glbCache = glbCache;

    // 1. 0F Automated MG Turret (mounted beneath 0F ceiling at X = 90)
    const { armor2, barrel2 } = this.buildZeroTurret();
    this.turretArmor2 = armor2;
    this.turretBarrel2 = barrel2;
    this.root.add(this.turretGroup);

    // 2. Rooftop High-Energy Laser Cannon
    this.laserTipMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 2.2,
    });
    this.buildRooftopLaser();
    this.root.add(this.laserGroup);

    // 3. Rooftop Drone Landing Pad + Quadrotor Armed Drone
    this.buildDronePad();
    this.root.add(this.dronePadGroup);
    const droneBuilt = this.buildDrone();
    this.droneCone = droneBuilt.cone;
    this.droneSpot = droneBuilt.spot;
    this.root.add(this.droneGroup);

    // 4. Interior Depth Defense Slots
    this.root.add(this.interiorGroup);

    // 5. Dynamic Laser Beams pool
    this.root.add(this.laserBeamGroup);
  }

  private buildZeroTurret(): { armor2: THREE.Mesh; barrel2: THREE.Mesh } {
    this.turretGroup.position.set(worldLen(WORLD.TURRET_X), 3.45, -0.55);

    const mount = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 0.45, 10), this.mats.gunmetal);
    mount.position.set(0, -0.22, 0);
    this.turretGroup.add(mount);

    this.turretPod.position.set(0, -0.68, 0);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.4, 0.55), this.mats.rivetedSteel);
    housing.castShadow = true;
    this.turretFallback.add(housing);

    const barrel1 = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.95, 8), this.mats.chromePiston);
    barrel1.rotation.z = Math.PI * 0.5;
    barrel1.position.set(-0.62, -0.04, 0.1);
    this.turretFallback.add(barrel1);

    const barrel2 = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.95, 8), this.mats.chromePiston);
    barrel2.rotation.z = Math.PI * 0.5;
    barrel2.position.set(-0.62, -0.04, -0.1);
    barrel2.visible = false;
    this.turretFallback.add(barrel2);

    const armor2 = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.48, 0.64), this.mats.hazardYellow);
    armor2.scale.y = 0.25;
    armor2.position.y = 0.24;
    armor2.visible = false;
    this.turretFallback.add(armor2);

    this.turretPod.add(this.turretFallback);
    this.turretGroup.add(this.turretPod);
    this.turretGroup.visible = false;
    return { armor2, barrel2 };
  }

  private buildRooftopLaser(): void {
    this.laserGroup.position.set(worldLen(WORLD.LASER_X), 3.98, -0.55);

    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.62, 0.55, 12), this.mats.gunmetal);
    pedestal.position.y = 0.28;
    pedestal.castShadow = true;
    this.laserGroup.add(pedestal);

    this.laserTurret.position.set(0, 0.72, 0);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.48, 0.64), this.mats.rivetedSteel);
    body.castShadow = true;
    this.laserFallback.add(body);

    const emitter = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 1.05, 10), this.mats.chromePiston);
    emitter.rotation.z = Math.PI * 0.5;
    emitter.position.set(-0.68, 0.04, 0);
    this.laserFallback.add(emitter);
    this.laserTurret.add(this.laserFallback);

    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 8), this.laserTipMat);
    tip.position.set(-1.22, 0.04, 0);
    this.laserTurret.add(tip);

    this.laserGroup.add(this.laserTurret);
    this.laserGroup.visible = false;
  }

  private buildDronePad(): void {
    this.dronePadGroup.position.set(worldLen(WORLD.DRONE_BAY_X), 3.98, -0.55);
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.82, 0.14, 16), this.mats.gunmetal);
    pad.position.y = 0.07;
    this.dronePadGroup.add(pad);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.04, 6, 20), this.mats.cyanHolo);
    ring.rotation.x = Math.PI * 0.5;
    ring.position.y = 0.15;
    this.dronePadGroup.add(ring);
    this.dronePadGroup.visible = false;
  }

  private buildDrone(): { cone: THREE.Mesh; spot: THREE.SpotLight } {
    const core = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.22, 0.42), this.mats.gunmetal);
    core.castShadow = true;
    this.droneFallback.add(core);

    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 8), this.mats.cyanHolo);
    eye.position.set(-0.24, -0.06, 0.08);
    this.droneFallback.add(eye);

    for (const [rx, rz] of [
      [-0.42, -0.34],
      [-0.42, 0.34],
      [0.42, -0.34],
      [0.42, 0.34],
    ]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.04, 0.05), this.mats.rivetedSteel);
      arm.position.set(rx * 0.55, 0.06, rz * 0.55);
      arm.rotation.y = Math.atan2(rz, rx);
      this.droneFallback.add(arm);

      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.02, 0.06), this.mats.chromePiston);
      blade.position.set(rx, 0.12, rz);
      this.droneRotors.push(blade);
      this.droneFallback.add(blade);
    }
    this.droneGroup.add(this.droneFallback);

    // Translucent volumetric searchlight cone
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(1.35, 3.8, 16, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    cone.position.set(0, -1.95, 0);
    this.droneGroup.add(cone);

    const spot = new THREE.SpotLight(0x7dd3fc, 22, 11, 0.45, 0.65, 1.5);
    spot.position.set(0, -0.1, 0);
    spot.target.position.set(0, -4, 0);
    this.droneGroup.add(spot);
    this.droneGroup.add(spot.target);

    this.droneGroup.visible = false;
    return { cone, spot };
  }

  private syncInteriorDefenses(slots: InteriorDefenseSlot[], dt: number, blackout: boolean): void {
    const seen = new Set<string>();
    for (const s of slots) {
      seen.add(s.id);
      const lvl = s.level ?? 1;
      const key = `${s.id}:${s.kind ?? 'empty'}:${lvl}:${s.hp > 0 ? 1 : 0}`;
      let vis = this.interiorMap.get(s.id);
      if (!vis || vis.key !== key) {
        if (vis) this.interiorGroup.remove(vis.group);
        const built = buildInteriorDefenseMesh(s.hp > 0 ? s.kind : null, lvl, this.mats);
        built.group.position.set(worldLen(s.x), 0, -0.45);
        this.interiorGroup.add(built.group);
        vis = { key, ...built };
        this.interiorMap.set(s.id, vis);
      }
      if (vis.rotor && !blackout) {
        vis.rotor.rotation.y += dt * 1.8;
      }
    }
    for (const [id, vis] of this.interiorMap.entries()) {
      if (!seen.has(id)) {
        this.interiorGroup.remove(vis.group);
        this.interiorMap.delete(id);
      }
    }
  }

  private syncDefenseGlbs(): void {
    if (!this.glbCache) return;
    if (!this.turretGlbMounted) {
      const tAsset = this.glbCache.getLoaded(PROP_MODEL_URLS.turret);
      if (tAsset) {
        const clone = this.glbCache.instantiateClone(tAsset);
        prepareGlbMeshes(clone, { castShadow: true, receiveShadow: true, envMapIntensity: 0.82 });
        // Barrels in turret.glb point along +Z -> rotate -PI/2 around Y to aim outward (-X)
        clone.rotation.y = -Math.PI * 0.5;
        const fitted = fitPropGlbToBox(clone, 1.25, 0.86, 0.76, -0.34);
        this.turretPod.add(fitted);
        this.turretFallback.visible = false;
        this.turretGlbMounted = true;
      }
    }
    if (!this.laserGlbMounted) {
      const lAsset = this.glbCache.getLoaded(PROP_MODEL_URLS.rooftop_laser);
      if (lAsset) {
        const clone = this.glbCache.instantiateClone(lAsset);
        prepareGlbMeshes(clone, { castShadow: true, receiveShadow: true, envMapIntensity: 0.85 });
        const fitted = fitPropGlbToBox(clone, 1.78, 1.12, 0.96, -0.38);
        fitted.position.x = -0.18;
        this.laserTurret.add(fitted);
        this.laserFallback.visible = false;
        this.laserGlbMounted = true;
      }
    }
    if (!this.droneGlbMounted) {
      const dAsset = this.glbCache.getLoaded(PROP_MODEL_URLS.drone);
      if (dAsset) {
        const clone = this.glbCache.instantiateClone(dAsset);
        prepareGlbMeshes(clone, { castShadow: true, receiveShadow: true, envMapIntensity: 0.82 });
        const fitted = fitPropGlbToBox(clone, 1.05, 0.42, 0.85, -0.16);
        this.droneGroup.add(fitted);
        this.droneFallback.visible = false;
        this.droneGlbMounted = true;
      }
    }
  }

  update(state: GameState, dt: number): void {
    this.syncDefenseGlbs();
    const blackout = state.shelter.blackout;

    // 0F Turret
    const tLvl = Math.max(state.shelter.turretLevel ?? 0, state.shelter.turretBuilt ? 1 : 0);
    this.turretGroup.visible = tLvl > 0;
    if (this.turretGroup.visible) {
      this.turretArmor2.visible = tLvl >= 2;
      this.turretBarrel2.visible = tLvl >= 2;
      // Aim smoothly toward nearest visible zombie near outer gate
      const targetZ = state.zombies.find((z) => z.hp > 0 && z.x > -720 && z.x < 350);
      if (targetZ && !blackout) {
        const dx = worldLen(targetZ.x - WORLD.TURRET_X);
        const dy = -1.75;
        const aimAngle = Math.atan2(dy, -dx);
        this.turretPod.rotation.z = THREE.MathUtils.clamp(-aimAngle * 0.45, -0.4, 0.4);
      }
    }

    // Rooftop Laser Cannon
    const laserLvl = state.shelter.rooftopLaserLevel ?? 0;
    this.laserGroup.visible = laserLvl > 0 || Boolean(state.tech.modules.aerial_defense);
    if (this.laserGroup.visible) {
      this.laserTurret.rotation.z = THREE.MathUtils.clamp(
        -(state.shelter.rooftopLaserAngle ?? 0) * 0.35,
        -0.55,
        0.55,
      );
      this.laserTipMat.emissiveIntensity = laserLvl > 0 && !blackout ? 2.4 : 0.25;
    }

    // Drone + Landing Pad
    const droneLvl = state.shelter.droneLevel ?? 0;
    this.dronePadGroup.visible = droneLvl > 0 || Boolean(state.tech.modules.aerial_defense);
    this.droneGroup.visible = droneLvl > 0 && Boolean(state.shelter.drone?.active);
    if (this.droneGroup.visible && state.shelter.drone) {
      const d = state.shelter.drone;
      this.droneGroup.position.set(
        worldLen(d.x),
        -worldLen(d.y) + Math.sin(state.elapsedTime * 4.5) * 0.14,
        -0.25,
      );
      this.droneGroup.rotation.z = THREE.MathUtils.clamp(-(d.vx ?? 0) * 0.0012, -0.22, 0.22);
      for (const blade of this.droneRotors) {
        blade.rotation.y += dt * 36;
      }
      this.droneCone.visible = !blackout;
      this.droneSpot.intensity = blackout ? 0 : 22;
    }

    // Interior Depth Defenses
    this.syncInteriorDefenses(state.shelter.interiorDefenses ?? [], dt, blackout);

    // Rooftop, Drone & Railgun Volumetric GLSL Helical Plasma Beams
    const beams = state.laserBeams ?? [];
    while (this.laserBeamPool.length < beams.length) {
      const mat = createPlasmaBeamMaterial({
        coreHex: 0xffffff,
        outerHex: 0x38bdf8,
        speed: 22.0,
        intensity: 2.1,
      });
      const cyl = new THREE.Mesh(this.laserBeamGeo, mat);
      this.laserBeamPool.push({ mesh: cyl, mat });
      this.laserBeamGroup.add(cyl);
    }
    this.laserBeamPool.forEach(({ mesh: cyl, mat }, idx) => {
      const b = beams[idx];
      if (!b || b.ttl <= 0) {
        cyl.visible = false;
        return;
      }
      cyl.visible = true;
      const start = new THREE.Vector3(worldLen(b.x1), -worldLen(b.y1), 0.12);
      const end = new THREE.Vector3(worldLen(b.x2), -worldLen(b.y2), 0.12);
      const dist = Math.max(0.05, start.distanceTo(end));
      cyl.position.copy(start).lerp(end, 0.5);
      const radScale = Math.max(0.55, b.width * 0.24);
      cyl.scale.set(radScale, dist, radScale);
      cyl.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        end.clone().sub(start).normalize(),
      );
      mat.uniforms.uTime.value = state.elapsedTime;
      mat.uniforms.uColorOuter.value.set(b.color);
      mat.uniforms.uOpacity.value = Math.min(1, b.ttl * 6.0);
    });
  }
}
