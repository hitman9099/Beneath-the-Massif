import * as THREE from 'three';
import { WORLD } from '../../core/constants';
import {
  computeIntruderAlert,
  getActiveRockCols,
  getActiveUndergroundFloors,
} from '../../core/simulation';
import type { GameState, MountainId, RockCell, UndergroundFloorId } from '../../core/types';
import { BUNKER_Z, worldLen } from './coords';
import {
  GlbOverrideCache,
  PROP_MODEL_URLS,
  fitPropGlbToBox,
  prepareGlbMeshes,
} from './glbLoader';
import type { PbrMaterialLibrary } from './pbrMaterials';

const MAX_ROCK_CELLS = 25 * 7;

interface TunnelVisual {
  id: MountainId;
  group: THREE.Group;
  drillHead?: THREE.Mesh;
  trainPod?: THREE.Mesh;
  statusKey: string;
}

/**
 * 3D cutaway bunker shell, armored blast/isolation gates, vertical freight elevator shaft,
 * instanced excavatable rock strata with mineral veins, cross-mountain tunnel portals,
 * and dynamic interior lighting + intrusion strobes.
 */
export class BunkerScene3D {
  readonly root = new THREE.Group();
  private mats: PbrMaterialLibrary;
  private glbCache?: GlbOverrideCache;

  private structureGroup = new THREE.Group();
  private structureHash = '';

  private rockGroup = new THREE.Group();
  private solidGraniteInst: THREE.InstancedMesh;
  private solidBasaltInst: THREE.InstancedMesh;
  private markedInst: THREE.InstancedMesh;
  private oreVeinInst: THREE.InstancedMesh;
  private dugArchInst: THREE.InstancedMesh;
  private dugBackInst: THREE.InstancedMesh;
  private zonePlanGroup = new THREE.Group();
  private zonePlanHash = '';
  private rockHash = '';

  private outerGateGroup = new THREE.Group();
  private outerGateLeaf = new THREE.Group();
  private outerGateFallback = new THREE.Group();
  private outerGateGlbMounted = false;
  private outerGateRamL: THREE.Mesh;
  private outerGateRamR: THREE.Mesh;
  private outerGateLed: THREE.Mesh;
  private outerGateArmor2: THREE.Mesh;
  private outerGateArmor3: THREE.Mesh;

  private isoGateGroup = new THREE.Group();
  private isoGateLeaf = new THREE.Group();
  private isoGateFallback = new THREE.Group();
  private isoGateGlbMounted = false;
  private isoGateLed: THREE.Mesh;

  private elevatorShaftGroup = new THREE.Group();
  private elevatorShaftMaxFloorY = -1;
  private elevatorCab = new THREE.Group();
  private elevatorFallback = new THREE.Group();
  private elevatorGlbMounted = false;
  private elevatorCabLight: THREE.PointLight;

  private carapaceGroup = new THREE.Group();
  private tunnelsGroup = new THREE.Group();
  private tunnelVisuals = new Map<MountainId, TunnelVisual>();

  private zeroCeilingLights: THREE.Mesh[] = [];
  private zeroFloorLights: THREE.PointLight[] = [];
  private undergroundLights: THREE.PointLight[] = [];
  private alarmDomes: THREE.Mesh[] = [];
  private alarmPointLight: THREE.PointLight;

  private dummy = new THREE.Object3D();
  private tmpColor = new THREE.Color();

  constructor(mats: PbrMaterialLibrary, glbCache?: GlbOverrideCache) {
    this.mats = mats;
    this.glbCache = glbCache;

    this.root.add(this.structureGroup);
    this.root.add(this.rockGroup);
    this.root.add(this.zonePlanGroup);
    this.root.add(this.carapaceGroup);
    this.root.add(this.tunnelsGroup);
    this.root.add(this.elevatorShaftGroup);

    // Instanced rock grid pools (renders up to 175 cells in ~6 DrawCalls; disable frustumCulled because instances span 0..40m)
    const solidGeo = new THREE.BoxGeometry(1.56, 3.56, 4.15);
    this.solidGraniteInst = new THREE.InstancedMesh(solidGeo, mats.graniteRock, MAX_ROCK_CELLS);
    this.solidGraniteInst.castShadow = true;
    this.solidGraniteInst.receiveShadow = true;
    this.solidGraniteInst.frustumCulled = false;
    this.rockGroup.add(this.solidGraniteInst);

    this.solidBasaltInst = new THREE.InstancedMesh(solidGeo, mats.deepBasalt, MAX_ROCK_CELLS);
    this.solidBasaltInst.castShadow = true;
    this.solidBasaltInst.receiveShadow = true;
    this.solidBasaltInst.frustumCulled = false;
    this.rockGroup.add(this.solidBasaltInst);

    const oreGeo = new THREE.OctahedronGeometry(0.14, 0);
    const oreMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.34,
      metalness: 0.85,
    });
    this.oreVeinInst = new THREE.InstancedMesh(oreGeo, oreMat, MAX_ROCK_CELLS * 2);
    this.oreVeinInst.frustumCulled = false;
    this.rockGroup.add(this.oreVeinInst);

    const markedGeo = new THREE.BoxGeometry(1.54, 3.52, 4.28);
    const markedMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    this.markedInst = new THREE.InstancedMesh(markedGeo, markedMat, MAX_ROCK_CELLS);
    this.markedInst.frustumCulled = false;
    this.rockGroup.add(this.markedInst);

    const dugArchGeo = new THREE.BoxGeometry(1.58, 0.26, 4.4);
    this.dugArchInst = new THREE.InstancedMesh(dugArchGeo, mats.rivetedSteel, MAX_ROCK_CELLS);
    this.dugArchInst.receiveShadow = true;
    this.dugArchInst.frustumCulled = false;
    this.rockGroup.add(this.dugArchInst);

    const dugBackGeo = new THREE.BoxGeometry(1.6, 3.56, 0.28);
    this.dugBackInst = new THREE.InstancedMesh(dugBackGeo, mats.bunkerConcrete, MAX_ROCK_CELLS);
    this.dugBackInst.receiveShadow = true;
    this.dugBackInst.frustumCulled = false;
    this.rockGroup.add(this.dugBackInst);

    // Build Outer Blast Gate
    const { ramL, ramR, led, armor2, armor3 } = this.buildOuterGate();
    this.outerGateRamL = ramL;
    this.outerGateRamR = ramR;
    this.outerGateLed = led;
    this.outerGateArmor2 = armor2;
    this.outerGateArmor3 = armor3;
    this.root.add(this.outerGateGroup);

    // Build Isolation Gate
    const iso = this.buildIsolationGate();
    this.isoGateLed = iso.led;
    this.root.add(this.isoGateGroup);

    // Build Freight Elevator Cab
    this.elevatorCabLight = new THREE.PointLight(0xfef3c7, 7, 7.5, 2);
    this.buildElevatorCab();
    this.root.add(this.elevatorCab);

    // Deep Mountain Fortress protective granite carapace (hidden until migrated)
    this.buildMountainCarapace();

    // 0F Lighting fixtures & wall alarm strobes
    this.alarmPointLight = new THREE.PointLight(0xef4444, 0, 14, 2);
    this.alarmPointLight.position.set(worldLen(320), 3.1, 0.2);
    this.root.add(this.alarmPointLight);

    this.buildZeroFloorLighting();
    this.buildUndergroundLights();
  }

  private buildZeroFloorLighting(): void {
    // Overhead coolant & power conduits along 0F ceiling
    const pipeCyan = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.04, 23.6, 8),
      this.mats.cyanHolo,
    );
    pipeCyan.rotation.z = Math.PI * 0.5;
    pipeCyan.position.set(12, 3.44, -2.95);
    this.root.add(pipeCyan);

    const pipeAmber = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.035, 23.6, 8),
      this.mats.copperCoil,
    );
    pipeAmber.rotation.z = Math.PI * 0.5;
    pipeAmber.position.set(12, 3.31, -2.95);
    this.root.add(pipeAmber);

    // Ceiling fluorescent strips + physical PointLights (decay = 2)
    const lightXs = [140, 380, 640, 920];
    for (const wx of lightXs) {
      const tx = worldLen(wx);
      const housing = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.12, 0.35), this.mats.gunmetal);
      housing.position.set(tx, 3.52, -0.9);
      this.root.add(housing);

      const stripMat = new THREE.MeshStandardMaterial({
        color: 0xe0f2fe,
        emissive: 0xbae6fd,
        emissiveIntensity: 1.5,
      });
      const strip = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.05, 0.24), stripMat);
      strip.position.set(tx, 3.45, -0.9);
      this.zeroCeilingLights.push(strip);
      this.root.add(strip);

      const pl = new THREE.PointLight(0xdbeafe, 16, 15, 2);
      pl.position.set(tx, 3.15, -0.2);
      this.zeroFloorLights.push(pl);
      this.root.add(pl);
    }

    // Wall-mounted siren beacons along 0F
    for (const sx of [52, 270, 520, 780, 1080]) {
      const tx = worldLen(sx);
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.22), this.mats.gunmetal);
      base.position.set(tx, 3.22, -3.05);
      this.root.add(base);

      const domeMat = new THREE.MeshStandardMaterial({
        color: 0x7f1d1d,
        emissive: 0x7f1d1d,
        emissiveIntensity: 0.4,
      });
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), domeMat);
      dome.position.set(tx, 3.09, -3.05);
      this.alarmDomes.push(dome);
      this.root.add(dome);
    }
  }

  private buildUndergroundLights(): void {
    const floorCols: Record<UndergroundFloorId, number> = {
      B1: 0xbae6fd,
      B2: 0xbbf7d0,
      B3: 0xfde68a,
      B4: 0xc7d2fe,
      B5: 0xa5f3fc,
      B6: 0xfdba74,
      B7: 0xd8b4fe,
    };
    const floors: UndergroundFloorId[] = ['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7'];
    floors.forEach((f, idx) => {
      const pl = new THREE.PointLight(floorCols[f], 0, 24, 2);
      pl.position.set(12, -worldLen(WORLD.FLOOR_Y[f]) + 2.95, 0.45);
      this.undergroundLights[idx] = pl;
      this.root.add(pl);
    });
  }

  private buildOuterGate(): {
    ramL: THREE.Mesh;
    ramR: THREE.Mesh;
    led: THREE.Mesh;
    armor2: THREE.Mesh;
    armor3: THREE.Mesh;
  } {
    this.outerGateGroup.position.set(worldLen(WORLD.OUTER_GATE_X), 0, -0.15);

    // Armored steel frame & header housing
    const leftPost = new THREE.Mesh(new THREE.BoxGeometry(0.45, 3.9, 2.2), this.mats.rivetedSteel);
    leftPost.position.set(-0.26, 1.95, 0);
    leftPost.castShadow = true;
    leftPost.receiveShadow = true;
    this.outerGateGroup.add(leftPost);

    const header = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.65, 2.35), this.mats.hazardYellow);
    header.position.set(0, 3.88, 0);
    header.castShadow = true;
    this.outerGateGroup.add(header);

    // Door leaf
    const slab = new THREE.Mesh(new THREE.BoxGeometry(0.56, 3.52, 1.88), this.mats.rivetedSteel);
    slab.position.set(0, 1.76, 0);
    slab.castShadow = true;
    slab.receiveShadow = true;
    this.outerGateFallback.add(slab);

    // Heavy horizontal reinforcement ribs
    for (const ry of [0.55, 1.45, 2.35, 3.1]) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.16, 1.92), this.mats.gunmetal);
      rib.position.set(0, ry, 0);
      this.outerGateFallback.add(rib);
    }

    const armor2 = new THREE.Mesh(new THREE.BoxGeometry(0.74, 2.1, 1.56), this.mats.gunmetal);
    armor2.position.set(-0.04, 1.65, 0);
    armor2.visible = false;
    this.outerGateFallback.add(armor2);

    const armor3 = new THREE.Mesh(new THREE.BoxGeometry(0.84, 2.4, 1.7), this.mats.hazardYellow);
    armor3.position.set(0, 1.75, 0);
    armor3.scale.set(1, 0.12, 1);
    armor3.visible = false;
    this.outerGateFallback.add(armor3);
    this.outerGateLeaf.add(this.outerGateFallback);

    const ramL = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3.1, 10), this.mats.chromePiston);
    ramL.position.set(0, 2.9, -0.58);
    this.outerGateGroup.add(ramL);

    const ramR = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3.1, 10), this.mats.chromePiston);
    ramR.position.set(0, 2.9, 0.58);
    this.outerGateGroup.add(ramR);

    const ledMat = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x22c55e,
      emissiveIntensity: 2.0,
    });
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.16, 0.55), ledMat);
    led.position.set(0, 3.68, 0.72);
    this.outerGateGroup.add(led);

    this.outerGateGroup.add(this.outerGateLeaf);
    return { ramL, ramR, led, armor2, armor3 };
  }

  private buildIsolationGate(): { led: THREE.Mesh } {
    this.isoGateGroup.position.set(worldLen(WORLD.ISOLATION_GATE_X), 0, -0.15);

    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.42, 3.6, 1.9), this.mats.gunmetal);
    frame.position.set(0, 1.8, -0.85);
    this.isoGateGroup.add(frame);

    const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.32, 3.45, 1.75), this.mats.rivetedSteel);
    leaf.position.set(0, 1.72, 0);
    leaf.castShadow = true;
    this.isoGateFallback.add(leaf);

    const viewport = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.48, 0.62), this.mats.cyanHolo);
    viewport.position.set(0, 2.35, 0.25);
    this.isoGateFallback.add(viewport);
    this.isoGateLeaf.add(this.isoGateFallback);

    const ledMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.8,
    });
    const led = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 0.42), ledMat);
    led.position.set(0, 3.5, 0.58);
    this.isoGateGroup.add(led);

    this.isoGateGroup.add(this.isoGateLeaf);
    return { led };
  }

  private buildElevatorCab(): void {
    const cx = worldLen(WORLD.ELEVATOR_CENTER_X);
    this.elevatorCab.position.set(cx, 0, -0.65);

    const floorPlate = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.12, 1.48), this.mats.hazardYellow);
    floorPlate.position.set(0, 0.06, 0);
    floorPlate.castShadow = true;
    this.elevatorFallback.add(floorPlate);

    const roofPlate = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.12, 1.48), this.mats.rivetedSteel);
    roofPlate.position.set(0, 2.04, 0);
    roofPlate.castShadow = true;
    this.elevatorFallback.add(roofPlate);

    const backGrille = new THREE.Mesh(new THREE.BoxGeometry(1.44, 1.92, 0.08), this.mats.gunmetal);
    backGrille.position.set(0, 1.05, -0.7);
    this.elevatorFallback.add(backGrille);

    for (const px of [-0.7, 0.7]) {
      for (const pz of [-0.68, 0.68]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.94, 0.08), this.mats.gunmetal);
        post.position.set(px, 1.05, pz);
        this.elevatorFallback.add(post);
      }
    }
    this.elevatorCab.add(this.elevatorFallback);

    const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.06, 0.25), this.mats.amberEmissive);
    lantern.position.set(0, 1.95, 0);
    this.elevatorCab.add(lantern);
    this.elevatorCabLight.position.set(0, 1.78, 0.1);
    this.elevatorCab.add(this.elevatorCabLight);
  }

  private buildMountainCarapace(): void {
    // Sculpted faceted granite carapace arching above 0F once Fortress Migration is completed
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(16, 20, 4.6, 8, 1, false, 0, Math.PI), this.mats.graniteRock);
    shell.rotation.z = Math.PI * 0.5;
    shell.rotation.y = Math.PI * 0.5;
    shell.scale.set(0.32, 1.0, 1.42);
    shell.position.set(13.5, 3.85, -2.1);
    shell.castShadow = true;
    shell.receiveShadow = true;
    this.carapaceGroup.add(shell);

    const beaconRing = new THREE.Mesh(new THREE.BoxGeometry(22, 0.1, 0.12), this.mats.cyanHolo);
    beaconRing.position.set(12.2, 4.02, 1.32);
    this.carapaceGroup.add(beaconRing);

    this.carapaceGroup.visible = false;
  }

  private syncStructureShell(state: GameState): void {
    const activeCols = getActiveRockCols(state);
    const activeFloors = getActiveUndergroundFloors(state);
    const hash = `${activeCols}:${activeFloors.join(',')}:${state.shelter.mountainWidthTier ?? 1}:${state.shelter.deepStrataTier ?? 0}`;
    if (hash === this.structureHash) return;
    this.structureHash = hash;

    while (this.structureGroup.children.length > 0) {
      this.structureGroup.remove(this.structureGroup.children[0]);
    }

    const shelterW = Math.max(24, worldLen(activeCols * WORLD.ROCK_CELL_W));
    const deepestY = worldLen(WORLD.FLOOR_Y[activeFloors[activeFloors.length - 1]]);

    // 0F Roof slab (24m wide covering base command level)
    const roofW = 24.4;
    const roofSlab = new THREE.Mesh(
      new THREE.BoxGeometry(roofW, 0.36, 4.95),
      this.mats.rivetedSteel,
    );
    roofSlab.position.set(12.0, 3.78, -0.92);
    roofSlab.castShadow = true;
    roofSlab.receiveShadow = true;
    this.structureGroup.add(roofSlab);

    // Front cutaway concrete bevel on 0F roof
    const roofCut = new THREE.Mesh(
      new THREE.BoxGeometry(roofW + 0.1, 0.38, 0.28),
      this.mats.cutawayFrame,
    );
    roofCut.position.set(12.0, 3.78, BUNKER_Z.CUT_FRONT);
    this.structureGroup.add(roofCut);

    // 0F Back concrete wall & right armored bulkhead
    const zeroBack = new THREE.Mesh(
      new THREE.BoxGeometry(24.2, 3.6, 0.32),
      this.mats.bunkerConcrete,
    );
    zeroBack.position.set(12.0, 1.8, BUNKER_Z.BACK_WALL - 0.16);
    zeroBack.receiveShadow = true;
    this.structureGroup.add(zeroBack);

    const zeroRightWall = new THREE.Mesh(
      new THREE.BoxGeometry(0.45, 3.9, 4.95),
      this.mats.rivetedSteel,
    );
    zeroRightWall.position.set(24.22, 1.8, -0.92);
    zeroRightWall.castShadow = true;
    zeroRightWall.receiveShadow = true;
    this.structureGroup.add(zeroRightWall);

    // 0F floor slab (spans across entire mountain width so excavated B1 connects cleanly)
    const zeroFloor = new THREE.Mesh(
      new THREE.BoxGeometry(shelterW + 0.6, 0.4, 4.95),
      this.mats.bunkerFloor,
    );
    zeroFloor.position.set(shelterW * 0.5, -0.2, -0.92);
    zeroFloor.castShadow = true;
    zeroFloor.receiveShadow = true;
    this.structureGroup.add(zeroFloor);

    const zeroCut = new THREE.Mesh(
      new THREE.BoxGeometry(shelterW + 0.6, 0.42, 0.3),
      this.mats.cutawayFrame,
    );
    zeroCut.position.set(shelterW * 0.5, -0.2, BUNKER_Z.CUT_FRONT);
    this.structureGroup.add(zeroCut);

    // Structural steel vertical cutaway mullions along 0F
    for (let cx = 0; cx <= 24; cx += 6) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.22, 3.6, 0.24), this.mats.cutawayFrame);
      pillar.position.set(cx, 1.8, BUNKER_Z.CUT_FRONT);
      this.structureGroup.add(pillar);
    }

    // Underground floor slabs B1..B7
    activeFloors.forEach((f) => {
      const fy = -worldLen(WORLD.FLOOR_Y[f]);
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(shelterW + 0.6, 0.4, 4.95),
        this.mats.bunkerFloor,
      );
      slab.position.set(shelterW * 0.5, fy - 0.2, -0.92);
      slab.receiveShadow = true;
      this.structureGroup.add(slab);

      const cut = new THREE.Mesh(
        new THREE.BoxGeometry(shelterW + 0.6, 0.42, 0.3),
        this.mats.cutawayFrame,
      );
      cut.position.set(shelterW * 0.5, fy - 0.2, BUNKER_Z.CUT_FRONT);
      this.structureGroup.add(cut);
    });

    // Flanking mountain bedrock mass below floor slabs & beyond right wall
    const bedrockBase = new THREE.Mesh(
      new THREE.BoxGeometry(shelterW + 50, 22, 10),
      this.mats.deepBasalt,
    );
    bedrockBase.position.set(shelterW * 0.5 - 6, -deepestY - 11.4, -2.6);
    bedrockBase.receiveShadow = true;
    this.structureGroup.add(bedrockBase);

    const rightBedrockH = deepestY + 8;
    const rightBedrock = new THREE.Mesh(
      new THREE.BoxGeometry(36, rightBedrockH, 10),
      this.mats.graniteRock,
    );
    rightBedrock.position.set(shelterW + 18.4, -rightBedrockH * 0.5, -2.6);
    rightBedrock.receiveShadow = true;
    this.structureGroup.add(rightBedrock);

    const leftWall = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, deepestY + 0.4, 4.95),
      this.mats.cutawayFrame,
    );
    leftWall.position.set(-0.25, -deepestY * 0.5, -0.92);
    this.structureGroup.add(leftWall);
  }

  private syncElevatorShaft(state: GameState): void {
    const activeFloors = getActiveUndergroundFloors(state);
    let maxY = 0;
    for (const f of activeFloors) {
      if (
        state.shelter.unlockedFloors[f] ||
        (state.shelter.rockGrid ?? []).some((c) => c.floor === f && c.state !== 'solid')
      ) {
        maxY = Math.max(maxY, WORLD.FLOOR_Y[f]);
      }
    }
    if (maxY === this.elevatorShaftMaxFloorY) return;
    this.elevatorShaftMaxFloorY = maxY;

    while (this.elevatorShaftGroup.children.length > 0) {
      this.elevatorShaftGroup.remove(this.elevatorShaftGroup.children[0]);
    }

    const cx = worldLen(WORLD.ELEVATOR_CENTER_X);
    const topY = 3.65;
    const botY = -worldLen(maxY) - 0.1;
    const h = Math.max(3.8, topY - botY);
    const midY = (topY + botY) * 0.5;

    // Two polished steel guide rails + central hoist cable
    for (const rx of [-0.78, 0.78]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, h, 0.12), this.mats.chromePiston);
      rail.position.set(cx + rx, midY, -0.65);
      this.elevatorShaftGroup.add(rail);
    }
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, h, 6), this.mats.gunmetal);
    cable.position.set(cx, midY, -0.65);
    this.elevatorShaftGroup.add(cable);

    // Recessed back structural shaft frame
    const shaftBack = new THREE.Mesh(new THREE.BoxGeometry(1.72, h, 0.16), this.mats.cutawayFrame);
    shaftBack.position.set(cx, midY, -1.48);
    this.elevatorShaftGroup.add(shaftBack);
  }

  private syncRockGrid(state: GameState): void {
    const rockGrid = state.shelter.rockGrid ?? [];
    const activeCols = getActiveRockCols(state);
    const activeFloors = getActiveUndergroundFloors(state);
    const stateDigest = rockGrid.map((c) => c.state[0]).join('');
    const hash = `${activeCols}:${activeFloors.join(',')}:${stateDigest}`;
    if (hash === this.rockHash) return;
    this.rockHash = hash;

    let granCount = 0;
    let basCount = 0;
    let oreCount = 0;
    let markCount = 0;
    let dugCount = 0;

    for (const floor of activeFloors) {
      const yBottom = WORLD.FLOOR_Y[floor];
      const yCenterThree = -worldLen(yBottom - WORLD.FLOOR_HEIGHT * 0.5);
      const isDeep = floor === 'B4' || floor === 'B5' || floor === 'B6' || floor === 'B7';
      const unlocked = state.shelter.unlockedFloors[floor];

      for (let col = 0; col < activeCols; col++) {
        const cell: RockCell | undefined = rockGrid.find((c) => c.floor === floor && c.col === col);
        const cellState = cell?.state ?? (unlocked ? 'dug' : 'solid');
        const cxThree = worldLen((col + 0.5) * WORLD.ROCK_CELL_W);

        if (cellState === 'dug') {
          if (dugCount < MAX_ROCK_CELLS) {
            this.dummy.position.set(cxThree, -worldLen(yBottom - 167), -0.95);
            this.dummy.rotation.set(0, 0, 0);
            this.dummy.scale.set(1, 1, 1);
            this.dummy.updateMatrix();
            this.dugArchInst.setMatrixAt(dugCount, this.dummy.matrix);

            this.dummy.position.set(cxThree, yCenterThree, BUNKER_Z.BACK_WALL - 0.14);
            this.dummy.updateMatrix();
            this.dugBackInst.setMatrixAt(dugCount, this.dummy.matrix);
            dugCount++;
          }
          continue;
        }

        // Solid or marked rock block with subtle deterministic craggy Z relief
        const cragSeed = ((col * 17 + yBottom) % 11) - 5;
        this.dummy.position.set(cxThree, yCenterThree, -0.78 + cragSeed * 0.025);
        this.dummy.rotation.set(cragSeed * 0.008, cragSeed * 0.012, 0);
        this.dummy.scale.set(1, 1, 1);
        this.dummy.updateMatrix();

        if (isDeep && basCount < MAX_ROCK_CELLS) {
          this.solidBasaltInst.setMatrixAt(basCount++, this.dummy.matrix);
        } else if (granCount < MAX_ROCK_CELLS) {
          this.solidGraniteInst.setMatrixAt(granCount++, this.dummy.matrix);
        }

        // Embedded metallic/crystalline ore seams flush on rock face (no bloom blow-out)
        if (cell && cell.oreType !== 'stone' && oreCount < MAX_ROCK_CELLS * 2) {
          this.dummy.position.set(cxThree + (cragSeed % 3) * 0.18, yCenterThree + 0.25, 1.21);
          this.dummy.rotation.set(cragSeed * 0.4, cragSeed * 0.3, 0);
          this.dummy.scale.set(1.1, 0.72, 0.45);
          this.dummy.updateMatrix();
          this.oreVeinInst.setMatrixAt(oreCount, this.dummy.matrix);
          const hex =
            cell.oreType === 'crystal_vein'
              ? 0x0284c7
              : cell.oreType === 'rare_vein'
                ? 0x7e22ce
                : 0xb45309;
          this.oreVeinInst.setColorAt(oreCount, this.tmpColor.setHex(hex));
          oreCount++;
        }

        if (cellState === 'marked' && markCount < MAX_ROCK_CELLS) {
          this.dummy.position.set(cxThree, yCenterThree, -0.7);
          this.dummy.rotation.set(0, 0, 0);
          this.dummy.scale.set(1, 1, 1);
          this.dummy.updateMatrix();
          this.markedInst.setMatrixAt(markCount++, this.dummy.matrix);
        }
      }
    }

    this.solidGraniteInst.count = granCount;
    this.solidGraniteInst.instanceMatrix.needsUpdate = true;
    this.solidBasaltInst.count = basCount;
    this.solidBasaltInst.instanceMatrix.needsUpdate = true;
    this.oreVeinInst.count = oreCount;
    this.oreVeinInst.instanceMatrix.needsUpdate = true;
    if (this.oreVeinInst.instanceColor) this.oreVeinInst.instanceColor.needsUpdate = true;
    this.markedInst.count = markCount;
    this.markedInst.instanceMatrix.needsUpdate = true;
    this.dugArchInst.count = dugCount;
    this.dugArchInst.instanceMatrix.needsUpdate = true;
    this.dugBackInst.count = dugCount;
    this.dugBackInst.instanceMatrix.needsUpdate = true;
  }

  private syncPlannedZones(state: GameState): void {
    const zones = state.shelter.plannedZones ?? [];
    const hash = zones.map((z) => `${z.id}:${z.floor}:${z.colStart}:${z.colSpan}:${z.room}`).join('|');
    if (hash === this.zonePlanHash) return;
    this.zonePlanHash = hash;

    while (this.zonePlanGroup.children.length > 0) {
      this.zonePlanGroup.remove(this.zonePlanGroup.children[0]);
    }

    const planMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    for (const z of zones) {
      const yBottom = WORLD.FLOOR_Y[z.floor];
      const w = worldLen(z.colSpan * WORLD.ROCK_CELL_W - 12);
      const cx = worldLen((z.colStart + z.colSpan * 0.5) * WORLD.ROCK_CELL_W);
      const cy = -worldLen(yBottom - 76);
      const box = new THREE.Mesh(new THREE.BoxGeometry(w, 2.8, 2.2), planMat);
      box.position.set(cx, cy, -0.8);
      this.zonePlanGroup.add(box);
    }
  }

  private syncMountainTunnels(state: GameState, dt: number): void {
    const activeCols = getActiveRockCols(state);
    const rightWallTX = worldLen(activeCols * WORLD.ROCK_CELL_W) + 0.52;
    const anchors: { id: MountainId; yTop: number; accent: number }[] = [
      { id: 'mt_iron', yTop: 220, accent: 0xf59e0b },
      { id: 'mt_glacier', yTop: 420, accent: 0x38bdf8 },
      { id: 'mt_geo', yTop: 620, accent: 0xf97316 },
    ];

    for (const a of anchors) {
      const node = (state.shelter.mountains ?? []).find((m) => m.id === a.id);
      const status = node?.status ?? 'undiscovered';
      const lvl = node?.tunnelLevel ?? 1;
      const key = `${rightWallTX.toFixed(1)}:${status}:${lvl}:${node?.outpostBuilt ? 1 : 0}`;
      let vis = this.tunnelVisuals.get(a.id);

      if (!vis || vis.statusKey !== key) {
        if (vis) this.tunnelsGroup.remove(vis.group);
        const group = new THREE.Group();
        const centerY = -worldLen(a.yTop + 80);
        group.position.set(rightWallTX, centerY, -0.75);

        // Portal arch housing
        const archFrame = new THREE.Mesh(new THREE.BoxGeometry(0.42, 3.1, 2.9), this.mats.rivetedSteel);
        archFrame.position.set(0.2, 0, 0);
        group.add(archFrame);

        let drillHead: THREE.Mesh | undefined;
        let trainPod: THREE.Mesh | undefined;

        if (status === 'undiscovered') {
          const seal = new THREE.Mesh(new THREE.BoxGeometry(0.55, 2.5, 2.4), this.mats.graniteRock);
          seal.position.set(0.45, -0.1, 0);
          group.add(seal);
        } else if (status === 'tunneling') {
          const cavity = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.6, 2.4), this.mats.cutawayFrame);
          cavity.position.set(2.1, -0.1, 0);
          group.add(cavity);

          drillHead = new THREE.Mesh(new THREE.ConeGeometry(0.75, 1.5, 8), this.mats.amberEmissive);
          drillHead.rotation.z = -Math.PI * 0.5;
          drillHead.position.set(2.6, -0.1, 0);
          group.add(drillHead);
        } else {
          // Connected steel-ribbed tunnel + animated rail transport pod
          const tunnelLen = 6.2;
          const bore = new THREE.Mesh(new THREE.BoxGeometry(tunnelLen, 2.75, 2.45), this.mats.cutawayFrame);
          bore.position.set(tunnelLen * 0.5 + 0.25, -0.1, -0.1);
          group.add(bore);

          for (let r = 0; r < 5; r++) {
            const rib = new THREE.Mesh(
              new THREE.BoxGeometry(0.16, 2.7, 2.38),
              lvl >= 3 ? this.mats.cyanHolo : this.mats.rivetedSteel,
            );
            rib.position.set(0.8 + r * 1.15, -0.1, -0.1);
            group.add(rib);
          }

          const rail = new THREE.Mesh(
            new THREE.BoxGeometry(tunnelLen, 0.12, 0.8),
            lvl >= 3 ? this.mats.cyanHolo : this.mats.chromePiston,
          );
          rail.position.set(tunnelLen * 0.5 + 0.25, -1.25, 0.1);
          group.add(rail);

          trainPod = new THREE.Mesh(
            new THREE.BoxGeometry(1.1, 0.55, 0.72),
            new THREE.MeshStandardMaterial({
              color: a.accent,
              emissive: a.accent,
              emissiveIntensity: lvl >= 3 ? 0.85 : 0.35,
              roughness: 0.35,
              metalness: 0.65,
            }),
          );
          trainPod.position.set(2.0, -0.92, 0.18);
          group.add(trainPod);
        }

        this.tunnelsGroup.add(group);
        vis = { id: a.id, group, drillHead, trainPod, statusKey: key };
        this.tunnelVisuals.set(a.id, vis);
      }

      if (vis.drillHead) {
        vis.drillHead.rotation.x += dt * 10;
        const pct = Math.min(99, node?.tunnelProgress ?? 0) / 100;
        vis.drillHead.position.x = 1.2 + pct * 2.2 + Math.sin(state.elapsedTime * 25) * 0.06;
      }
      if (vis.trainPod) {
        const speed = (node?.tunnelLevel ?? 1) >= 3 ? 1.5 : (node?.tunnelLevel ?? 1) === 2 ? 0.9 : 0.45;
        const phase = (state.elapsedTime * speed + a.yTop * 0.01) % 2;
        const t = phase <= 1 ? phase : 2 - phase;
        vis.trainPod.position.x = 0.9 + t * 4.5;
      }
    }
  }

  private syncStructuralGlbs(): void {
    if (!this.glbCache) return;
    if (!this.outerGateGlbMounted) {
      const asset = this.glbCache.getLoaded(PROP_MODEL_URLS.blast_gate);
      if (asset) {
        const clone = this.glbCache.instantiateClone(asset);
        prepareGlbMeshes(clone, { castShadow: true, receiveShadow: true, envMapIntensity: 0.78 });
        // Turn hazard-striped hydraulic outer face toward -X (wasteland side)
        clone.rotation.y = Math.PI * 0.5;
        const fitted = fitPropGlbToBox(clone, 0.78, 3.52, 1.98, 0);
        this.outerGateLeaf.add(fitted);
        this.outerGateFallback.visible = false;
        this.outerGateGlbMounted = true;
      }
    }
    if (!this.isoGateGlbMounted) {
      const asset = this.glbCache.getLoaded(PROP_MODEL_URLS.isolation_gate);
      if (asset) {
        const clone = this.glbCache.instantiateClone(asset);
        prepareGlbMeshes(clone, { castShadow: true, receiveShadow: true, envMapIntensity: 0.78 });
        clone.rotation.y = -Math.PI * 0.5;
        const fitted = fitPropGlbToBox(clone, 0.52, 3.45, 1.85, 0);
        this.isoGateLeaf.add(fitted);
        this.isoGateFallback.visible = false;
        this.isoGateGlbMounted = true;
      }
    }
    if (!this.elevatorGlbMounted) {
      const asset = this.glbCache.getLoaded(PROP_MODEL_URLS.elevator_cab);
      if (asset) {
        const clone = this.glbCache.instantiateClone(asset);
        prepareGlbMeshes(clone, { castShadow: true, receiveShadow: true, envMapIntensity: 0.8 });
        // Flip -Z doorway opening toward +Z cutaway camera so interior & passenger remain visible
        clone.rotation.y = Math.PI;
        const fitted = fitPropGlbToBox(clone, 1.65, 2.15, 1.55, 0);
        this.elevatorCab.add(fitted);
        this.elevatorFallback.visible = false;
        this.elevatorGlbMounted = true;
      }
    }
  }

  update(state: GameState, dt: number, outerGateAnim: number, isoGateAnim: number): void {
    this.syncStructuralGlbs();
    this.syncStructureShell(state);
    this.syncElevatorShaft(state);
    this.syncRockGrid(state);
    this.syncPlannedZones(state);
    this.syncMountainTunnels(state, dt);

    // Mountain Fortress carapace visibility
    this.carapaceGroup.visible = Boolean(state.shelter.mountainFortressMigrated);

    // Outer Blast Gate vertical actuation & upgrade armor
    const ogLvl = state.shelter.outerGateLevel ?? 1;
    const breached = state.shelter.outerGateBreached;
    this.outerGateArmor2.visible = ogLvl >= 2;
    this.outerGateArmor3.visible = ogLvl >= 3;
    const gateClosedRatio = breached ? 0.18 : outerGateAnim;
    const gateLeafH = Math.max(0.08, gateClosedRatio);
    this.outerGateLeaf.scale.y = gateLeafH;
    this.outerGateLeaf.position.y = 3.52 * (1 - gateLeafH);
    this.outerGateLeaf.rotation.z = breached ? 0.06 : 0;

    // Hydraulic piston extensions track door position
    const ramScaleY = Math.max(0.15, outerGateAnim);
    this.outerGateRamL.scale.y = ramScaleY;
    this.outerGateRamL.position.y = 3.55 - ramScaleY * 1.45;
    this.outerGateRamR.scale.y = ramScaleY;
    this.outerGateRamR.position.y = 3.55 - ramScaleY * 1.45;

    const ogLedMat = this.outerGateLed.material as THREE.MeshStandardMaterial;
    if (breached) {
      ogLedMat.color.setHex(0xef4444);
      ogLedMat.emissive.setHex(0xef4444);
    } else if (state.shelter.outerGateOpen) {
      ogLedMat.color.setHex(0xf59e0b);
      ogLedMat.emissive.setHex(0xf59e0b);
    } else {
      ogLedMat.color.setHex(0x34d399);
      ogLedMat.emissive.setHex(0x22c55e);
    }

    // Isolation Gate
    const isoUnlocked = Boolean(state.tech.modules.turret_isolation);
    this.isoGateGroup.visible = isoUnlocked;
    if (isoUnlocked) {
      const isoLeafH = Math.max(0.08, isoGateAnim);
      this.isoGateLeaf.scale.y = isoLeafH;
      this.isoGateLeaf.position.y = 3.45 * (1 - isoLeafH);
      const isoMat = this.isoGateLed.material as THREE.MeshStandardMaterial;
      isoMat.color.setHex(state.shelter.isolationGateOpen ? 0xf59e0b : 0x38bdf8);
      isoMat.emissive.setHex(state.shelter.isolationGateOpen ? 0xf59e0b : 0x0ea5e9);
    }

    // Elevator Cab tracks player Y elevation smoothly
    this.elevatorCab.position.y = -worldLen(state.player.y);
    this.elevatorCabLight.intensity = state.shelter.blackout ? 1.5 : 8.5;

    // Interior lighting & alert strobes
    const blackout = state.shelter.blackout;
    const theme = state.shelter.decor?.lightingTheme ?? 'tactical';
    const alert = computeIntruderAlert(state);
    const strobeFreq = alert.level === 'intruder' ? 14 : 7;
    const strobeOn = alert.wallStrobe && Math.sin(state.elapsedTime * strobeFreq) > 0;
    const isRedAlert = alert.level === 'intruder' || breached || blackout;

    const zeroColor = blackout
      ? 0xef4444
      : theme === 'warm_home'
        ? 0xfdba74
        : theme === 'emerald_bio'
          ? 0x6ee7b7
          : 0xdbeafe;

    this.zeroFloorLights.forEach((pl, idx) => {
      pl.color.setHex(zeroColor);
      if (blackout) {
        pl.intensity = idx === 1 && Math.sin(state.elapsedTime * 8) > 0 ? 7.5 : 1.8;
      } else {
        pl.intensity = 17;
      }
    });

    this.zeroCeilingLights.forEach((mesh) => {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      mat.emissive.setHex(zeroColor);
      mat.emissiveIntensity = blackout ? 0.25 : 1.55;
    });

    this.alarmDomes.forEach((dome) => {
      const mat = dome.material as THREE.MeshStandardMaterial;
      if (alert.wallStrobe) {
        const hex = isRedAlert ? 0xef4444 : 0xf59e0b;
        mat.color.setHex(hex);
        mat.emissive.setHex(hex);
        mat.emissiveIntensity = strobeOn ? 3.2 : 0.35;
      } else {
        mat.color.setHex(0x1e293b);
        mat.emissive.setHex(0x22c55e);
        mat.emissiveIntensity = blackout ? 0 : 0.45;
      }
    });

    if (alert.wallStrobe && strobeOn) {
      this.alarmPointLight.color.setHex(isRedAlert ? 0xef4444 : 0xf59e0b);
      this.alarmPointLight.intensity = isRedAlert ? 22 : 12;
      this.alarmPointLight.position.x = worldLen(
        state.player.x >= 0 ? Math.min(1100, Math.max(80, state.player.x)) : 280,
      );
    } else {
      this.alarmPointLight.intensity = 0;
    }

    // Active underground floor area lights
    const activeFloors = getActiveUndergroundFloors(state);
    const allFloors: UndergroundFloorId[] = ['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7'];
    allFloors.forEach((f, idx) => {
      const pl = this.undergroundLights[idx];
      if (!pl) return;
      const isActive = activeFloors.includes(f);
      if (!isActive) {
        pl.intensity = 0;
        return;
      }
      const hasDug =
        state.shelter.unlockedFloors[f] ||
        (state.shelter.rockGrid ?? []).some((c) => c.floor === f && c.state === 'dug');
      pl.intensity = !hasDug ? 2.5 : blackout ? 3.5 : 15;
    });
  }
}
