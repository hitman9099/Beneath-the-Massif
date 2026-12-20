import * as THREE from 'three';
import { WORLD } from '../../core/constants';
import { getActiveUndergroundFloors, getSlotColRange } from '../../core/simulation';
import type { GameState, RoomType } from '../../core/types';
import { worldLen } from './coords';
import {
  GlbOverrideCache,
  PROP_MODEL_URLS,
  type PropModelKey,
  fitPropGlbToBox,
  prepareGlbMeshes,
} from './glbLoader';
import type { PbrMaterialLibrary } from './pbrMaterials';

const ROOM_TO_PROP_MAP: Record<RoomType, PropModelKey> = {
  warehouse: 'warehouse',
  water_purifier: 'water_purifier',
  scrap_sorter: 'workshop',
  workshop: 'workshop',
  hydroponics: 'hydroponics',
  mushroom: 'hydroponics',
  generator: 'generator',
  battery: 'generator',
  air_filter: 'water_purifier',
  living_pod: 'rest_cot',
  lounge: 'rest_cot',
  aquaculture: 'hydroponics',
  geothermal_reactor: 'generator',
  super_capacitor: 'generator',
  rad_scrubber: 'water_purifier',
  med_bay: 'med_bay',
  brain_cluster: 'server_cluster',
  armory_vault: 'warehouse',
};

interface ZeroPropUpgrade {
  key: PropModelKey;
  host: THREE.Group;
  fallback: THREE.Group;
  bounds: [number, number, number];
  rotY?: number;
  done: boolean;
}

interface RoomVisualEntry {
  key: string;
  roomType: RoomType;
  span: number;
  group: THREE.Group;
  animatedParts: THREE.Object3D[];
  statusLed: THREE.Mesh;
  glbMounted?: boolean;
}

/**
 * Pure exported factory helper so tests can construct and verify any of the 18 underground
 * room industrial assemblies without requiring WebGL context.
 */
export function buildUndergroundRoomMesh(
  roomType: RoomType,
  level: number,
  mats: PbrMaterialLibrary,
  span = 2,
): { group: THREE.Group; animatedParts: THREE.Object3D[]; statusLed: THREE.Mesh } {
  const group = new THREE.Group();
  const animatedParts: THREE.Object3D[] = [];
  const halfSpanW = Math.max(0.75, span * 0.8 - 0.14);

  // Subtle recessed mounting plinth on room floor
  const plinth = new THREE.Mesh(
    new THREE.BoxGeometry(halfSpanW * 1.9, 0.1, 2.05),
    mats.gunmetal,
  );
  plinth.position.set(0, 0.05, -1.35);
  plinth.receiveShadow = true;
  group.add(plinth);

  switch (roomType) {
    case 'warehouse':
    case 'armory_vault': {
      const rackMat = roomType === 'armory_vault' ? mats.gunmetal : mats.rivetedSteel;
      for (const sx of [-0.62, 0.62]) {
        for (const sz of [-1.95, -0.85]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.35, 0.08), rackMat);
          post.position.set(sx, 1.2, sz);
          post.castShadow = true;
          group.add(post);
        }
      }
      for (const sy of [0.65, 1.4, 2.15]) {
        const shelf = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.08, 1.25), rackMat);
        shelf.position.set(0, sy, -1.4);
        shelf.castShadow = true;
        group.add(shelf);
        for (let bx = -0.44; bx <= 0.44; bx += 0.44) {
          const crateMat =
            roomType === 'armory_vault'
              ? Math.abs(bx) < 0.1
                ? mats.amberEmissive
                : mats.gunmetal
              : Math.abs(bx) < 0.1
                ? mats.rivetedSteel
                : mats.woodCrate;
          const crate = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.42, 0.85), crateMat);
          crate.position.set(bx, sy + 0.25, -1.4);
          crate.castShadow = true;
          group.add(crate);
        }
      }
      if (roomType === 'armory_vault') {
        const vaultDoor = new THREE.Mesh(
          new THREE.CylinderGeometry(0.65, 0.65, 0.22, 16),
          mats.chromePiston,
        );
        vaultDoor.rotation.x = Math.PI * 0.5;
        vaultDoor.position.set(0, 1.25, -0.68);
        group.add(vaultDoor);
      }
      break;
    }

    case 'water_purifier':
    case 'rad_scrubber': {
      const tankMat = roomType === 'rad_scrubber' ? mats.hazardYellow : mats.chromePiston;
      for (const tx of [-0.48, 0.48]) {
        const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 2.05, 14), tankMat);
        tank.position.set(tx, 1.12, -1.38);
        tank.castShadow = true;
        group.add(tank);

        const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.14, 14), mats.gunmetal);
        collar.position.set(tx, 1.85, -1.38);
        group.add(collar);
      }
      const coreGlass = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.18, 1.5, 12),
        roomType === 'rad_scrubber' ? mats.amberEmissive : mats.cyanHolo,
      );
      coreGlass.position.set(0, 1.15, -1.15);
      group.add(coreGlass);
      const bridgePipe = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.1, 8), mats.copperCoil);
      bridgePipe.rotation.z = Math.PI * 0.5;
      bridgePipe.position.set(0, 2.0, -1.38);
      group.add(bridgePipe);
      break;
    }

    case 'scrap_sorter':
    case 'workshop': {
      const bench = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.78, 1.15), mats.rivetedSteel);
      bench.position.set(0, 0.46, -1.35);
      bench.castShadow = true;
      group.add(bench);

      const cncBody = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.15, 0.85), mats.gunmetal);
      cncBody.position.set(-0.22, 1.4, -1.45);
      cncBody.castShadow = true;
      group.add(cncBody);

      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.7, 0.22), mats.amberEmissive);
      arm.position.set(0.55, 1.32, -1.25);
      animatedParts.push(arm);
      group.add(arm);

      const lampBar = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.08, 0.24), mats.amberEmissive);
      lampBar.position.set(0, 2.38, -1.25);
      group.add(lampBar);
      break;
    }

    case 'hydroponics':
    case 'mushroom': {
      const leafMat = roomType === 'mushroom' ? mats.cyanHolo : mats.hydroGlow;
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.9, 2.2, 1.2), mats.gunmetal);
      frame.position.set(0, 1.15, -1.55);
      group.add(frame);
      for (const ty of [0.55, 1.22, 1.88]) {
        const tray = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.14, 1.05), mats.rivetedSteel);
        tray.position.set(0, ty, -1.32);
        tray.castShadow = true;
        group.add(tray);

        for (let px = -0.62; px <= 0.62; px += 0.31) {
          const flora = new THREE.Mesh(
            roomType === 'mushroom'
              ? new THREE.SphereGeometry(0.14, 8, 6)
              : new THREE.DodecahedronGeometry(0.15, 0),
            leafMat,
          );
          flora.position.set(px, ty + 0.19, -1.26);
          flora.scale.y = roomType === 'mushroom' ? 0.75 : 1.15;
          group.add(flora);
        }

        const ledTube = new THREE.Mesh(
          new THREE.BoxGeometry(1.58, 0.05, 0.12),
          roomType === 'mushroom' ? mats.cyanHolo : mats.hydroGlow,
        );
        ledTube.position.set(0, ty + 0.44, -1.25);
        group.add(ledTube);
      }
      break;
    }

    case 'generator':
    case 'geothermal_reactor': {
      const coreHex = roomType === 'geothermal_reactor' ? 0xea580c : 0xd97706;
      const coreMat = new THREE.MeshStandardMaterial({
        color: coreHex,
        emissive: coreHex,
        emissiveIntensity: 0.85,
        roughness: 0.35,
      });
      const block = new THREE.Mesh(new THREE.BoxGeometry(1.58, 1.32, 1.18), mats.rivetedSteel);
      block.position.set(0, 0.76, -1.35);
      block.castShadow = true;
      group.add(block);

      const coreGlow = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.5, 1.24), coreMat);
      coreGlow.position.set(0, 0.82, -1.35);
      group.add(coreGlow);

      for (const gx of [-0.26, 0, 0.26]) {
        const louver = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.56, 1.28), mats.gunmetal);
        louver.position.set(gx, 0.82, -1.35);
        group.add(louver);
      }

      const rotor = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.28, 12), mats.chromePiston);
      rotor.rotation.x = Math.PI * 0.5;
      rotor.position.set(-0.55, 1.48, -1.05);
      animatedParts.push(rotor);
      group.add(rotor);

      for (const px of [-0.45, 0.45]) {
        const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 1.0, 10), mats.gunmetal);
        stack.position.set(px, 1.88, -1.45);
        group.add(stack);
      }
      break;
    }

    case 'battery':
    case 'super_capacitor': {
      const cellMat = roomType === 'super_capacitor' ? mats.cyanHolo : mats.safeGreenEmissive;
      for (let i = -2; i <= 2; i++) {
        const cab = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.95, 0.95), mats.gunmetal);
        cab.position.set(i * 0.38, 1.06, -1.38);
        cab.castShadow = true;
        group.add(cab);

        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.35, 0.99), cellMat);
        strip.position.set(i * 0.38, 1.08, -1.38);
        group.add(strip);
      }
      break;
    }

    case 'air_filter': {
      const housing = new THREE.Mesh(new THREE.BoxGeometry(1.72, 1.85, 1.15), mats.rivetedSteel);
      housing.position.set(0, 1.02, -1.4);
      housing.castShadow = true;
      group.add(housing);

      const fan = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.14, 0.16), mats.chromePiston);
      fan.position.set(-0.3, 1.15, -0.78);
      animatedParts.push(fan);
      group.add(fan);

      const fan2 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.95, 0.16), mats.chromePiston);
      fan2.position.set(-0.3, 1.15, -0.78);
      animatedParts.push(fan2);
      group.add(fan2);

      const grill = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.4, 0.12), mats.cyanHolo);
      grill.position.set(0.48, 1.08, -0.79);
      group.add(grill);
      break;
    }

    case 'living_pod':
    case 'lounge': {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.82, 2.05, 1.2), mats.gunmetal);
      frame.position.set(0, 1.1, -1.48);
      group.add(frame);
      for (const by of [0.55, 1.42]) {
        const mattress = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.24, 0.95), mats.warmFabric);
        mattress.position.set(0, by, -1.35);
        group.add(mattress);

        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.2), mats.amberEmissive);
        lamp.position.set(-0.56, by + 0.36, -1.42);
        group.add(lamp);
      }
      break;
    }

    case 'aquaculture': {
      const tank = new THREE.Mesh(new THREE.BoxGeometry(1.78, 1.65, 1.15), mats.glassChamber);
      tank.position.set(0, 1.02, -1.35);
      group.add(tank);

      const water = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.42, 1.05), mats.cyanHolo);
      water.position.set(0, 0.94, -1.35);
      (water.material as THREE.MeshStandardMaterial).transparent = true;
      (water.material as THREE.MeshStandardMaterial).opacity = 0.28;
      group.add(water);

      for (let f = 0; f < 3; f++) {
        const fish = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.1, 0.08), mats.amberEmissive);
        fish.position.set((f - 1) * 0.45, 0.65 + f * 0.32, -1.25);
        animatedParts.push(fish);
        group.add(fish);
      }
      break;
    }

    case 'med_bay': {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(1.85, 2.0, 1.25), mats.bunkerConcrete);
      pod.position.set(0, 1.08, -1.45);
      group.add(pod);

      const bed = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.38, 0.78), mats.chromePiston);
      bed.position.set(-0.1, 0.48, -1.2);
      group.add(bed);

      const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.64, 0.1), mats.dangerRedEmissive);
      crossV.position.set(0.55, 1.55, -0.82);
      group.add(crossV);
      const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.16, 0.1), mats.dangerRedEmissive);
      crossH.position.set(0.55, 1.55, -0.82);
      group.add(crossH);
      break;
    }

    case 'brain_cluster': {
      for (let c = -1; c <= 1; c++) {
        const rack = new THREE.Mesh(new THREE.BoxGeometry(0.46, 2.25, 0.96), mats.gunmetal);
        rack.position.set(c * 0.62, 1.2, -1.4);
        rack.castShadow = true;
        group.add(rack);
        const ledCol = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.8, 0.99), mats.cyanHolo);
        ledCol.position.set(c * 0.62, 1.22, -1.4);
        group.add(ledCol);
      }
      const holoOrb = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), mats.cyanHolo);
      holoOrb.position.set(0, 1.4, -0.78);
      animatedParts.push(holoOrb);
      group.add(holoOrb);
      break;
    }
  }

  // Upgrade level visual additions: Lv.2 external steel gantry + Lv.3 gold/cyan energy crown
  if (level >= 2) {
    const gantry = new THREE.Mesh(new THREE.BoxGeometry(halfSpanW * 1.9, 0.12, 1.55), mats.chromePiston);
    gantry.position.set(0, 2.52, -1.35);
    group.add(gantry);
  }
  if (level >= 3) {
    const crown = new THREE.Mesh(new THREE.BoxGeometry(halfSpanW * 1.7, 0.1, 0.2), mats.cyanHolo);
    crown.position.set(0, 2.66, -0.68);
    group.add(crown);
  }

  // Front status beacon
  const ledMat = new THREE.MeshStandardMaterial({
    color: 0x34d399,
    emissive: 0x22c55e,
    emissiveIntensity: 1.6,
  });
  const statusLed = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.12), ledMat);
  statusLed.position.set(0, 2.75, -0.72);
  group.add(statusLed);

  return { group, animatedParts, statusLed };
}

/**
 * 3D command equipment on 0F (Brain Console, Live Monitor Wall, Airlock, Rest Cot, Decor)
 * plus dynamic 3D industrial equipment for all built B1-B7 room slots.
 */
export class FacilityScene3D {
  readonly root = new THREE.Group();
  private mats: PbrMaterialLibrary;
  private glbCache?: GlbOverrideCache;

  private zeroUpgrades: ZeroPropUpgrade[] = [];
  private brainCore: THREE.Mesh;
  private brainRing: THREE.Mesh;
  private airlockMist: THREE.Mesh;
  private monitorTex: THREE.CanvasTexture | null = null;
  private monitorCtx: CanvasRenderingContext2D | null = null;
  private lastMonitorRedraw = -1;

  private decorRugs: THREE.Mesh;
  private decorAquarium: THREE.Group;
  private decorFish: THREE.Mesh[] = [];
  private decorCoffee: THREE.Group;
  private decorBookshelf: THREE.Group;

  private roomsGroup = new THREE.Group();
  private roomEntries = new Map<string, RoomVisualEntry>();

  constructor(mats: PbrMaterialLibrary, glbCache?: GlbOverrideCache) {
    this.mats = mats;
    this.glbCache = glbCache;

    const { core, ring } = this.buildBrainConsole();
    this.brainCore = core;
    this.brainRing = ring;

    this.buildMonitorWall();
    this.airlockMist = this.buildAirlock();
    this.buildRestCot();

    this.decorRugs = this.buildWarmRugs();
    const aq = this.buildAquarium();
    this.decorAquarium = aq.group;
    this.decorFish = aq.fish;
    this.decorCoffee = this.buildCoffeeBar();
    this.decorBookshelf = this.buildBookshelf();

    this.root.add(this.roomsGroup);
  }

  private buildBrainConsole(): { core: THREE.Mesh; ring: THREE.Mesh } {
    const g = new THREE.Group();
    g.position.set(worldLen(WORLD.BRAIN_X), 0, -1.05);

    const fallback = new THREE.Group();
    const desk = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.92, 1.05), this.mats.gunmetal);
    desk.position.set(0, 0.46, 0);
    desk.castShadow = true;
    desk.receiveShadow = true;
    fallback.add(desk);

    // Side supercomputer server racks
    for (const sx of [-1.25, 1.25]) {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(0.55, 2.25, 0.95), this.mats.rivetedSteel);
      tower.position.set(sx, 1.12, -0.35);
      tower.castShadow = true;
      fallback.add(tower);

      const ledCol = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.75, 0.98), this.mats.cyanHolo);
      ledCol.position.set(sx, 1.15, -0.35);
      fallback.add(ledCol);
    }
    g.add(fallback);
    this.zeroUpgrades.push({
      key: 'brain_console',
      host: g,
      fallback,
      bounds: [2.6, 2.25, 1.55],
      rotY: -Math.PI * 0.5,
      done: false,
    });

    // Floating holographic AI neural core
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 1), this.mats.cyanHolo);
    core.position.set(0, 1.72, 0.16);
    g.add(core);

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.03, 8, 28), this.mats.cyanHolo);
    ring.position.set(0, 1.72, 0.16);
    g.add(ring);

    const holoLight = new THREE.PointLight(0x38bdf8, 12, 7.5, 2);
    holoLight.position.set(0, 1.85, 0.55);
    g.add(holoLight);

    this.root.add(g);
    return { core, ring };
  }

  private buildMonitorWall(): void {
    const g = new THREE.Group();
    g.position.set(worldLen(WORLD.MONITOR_X), 0, -2.55);

    const fallback = new THREE.Group();
    const rack = new THREE.Mesh(new THREE.BoxGeometry(2.35, 2.5, 0.55), this.mats.gunmetal);
    rack.position.set(0, 1.25, 0);
    rack.castShadow = true;
    fallback.add(rack);
    g.add(fallback);
    this.zeroUpgrades.push({
      key: 'monitor_wall',
      host: g,
      fallback,
      bounds: [2.65, 2.55, 2.1],
      done: false,
    });

    let screenMat: THREE.MeshStandardMaterial;
    if (typeof document !== 'undefined') {
      const cvs = document.createElement('canvas');
      cvs.width = 512;
      cvs.height = 256;
      this.monitorCtx = cvs.getContext('2d');
      this.monitorTex = new THREE.CanvasTexture(cvs);
      this.monitorTex.colorSpace = THREE.SRGBColorSpace;
      screenMat = new THREE.MeshStandardMaterial({
        map: this.monitorTex,
        emissiveMap: this.monitorTex,
        emissive: 0xffffff,
        emissiveIntensity: 1.15,
        roughness: 0.25,
      });
    } else {
      screenMat = this.mats.cyanHolo;
    }

    const screen = new THREE.Mesh(new THREE.BoxGeometry(1.92, 1.38, 0.06), screenMat);
    screen.position.set(0, 1.38, 0.9);
    g.add(screen);

    this.root.add(g);
  }

  private redrawMonitorScreen(state: GameState): void {
    if (!this.monitorCtx || !this.monitorTex) return;
    if (Math.abs(state.elapsedTime - this.lastMonitorRedraw) < 0.2) return;
    this.lastMonitorRedraw = state.elapsedTime;

    const ctx = this.monitorCtx;
    ctx.fillStyle = '#06111e';
    ctx.fillRect(0, 0, 512, 256);

    if (state.shelter.blackout) {
      ctx.fillStyle = '#7f1d1d';
      ctx.fillRect(20, 20, 472, 216);
      ctx.fillStyle = '#fecaca';
      ctx.font = 'bold 28px monospace';
      ctx.fillText('POWER OFFLINE', 135, 138);
      this.monitorTex.needsUpdate = true;
      return;
    }

    // Telemetry grid & wave telemetry bars
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
    for (let x = 24; x < 500; x += 36) {
      ctx.beginPath();
      ctx.moveTo(x, 18);
      ctx.lineTo(x, 238);
      ctx.stroke();
    }
    const gatePct = Math.max(0, state.shelter.outerGateHp / Math.max(1, state.shelter.outerGateMaxHp));
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(24, 24, 220, 28);
    ctx.fillStyle = gatePct > 0.45 ? '#22c55e' : '#ef4444';
    ctx.fillRect(28, 28, Math.round(212 * gatePct), 20);

    // Live zombie radar blips
    ctx.fillStyle = '#38bdf8';
    for (let i = 0; i < 8; i++) {
      const bh = 18 + Math.round(45 * (0.5 + 0.5 * Math.sin(state.elapsedTime * 3.2 + i * 0.9)));
      ctx.fillRect(28 + i * 26, 228 - bh, 16, bh);
    }

    // Right tactical waveform
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let sx = 270; sx < 490; sx += 8) {
      const sy = 135 + Math.sin(state.elapsedTime * 6 + sx * 0.06) * 28;
      if (sx === 270) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    }
    ctx.stroke();

    // Red enemy dots on radar strip
    ctx.fillStyle = '#ef4444';
    for (const z of state.zombies.slice(0, 14)) {
      if (z.hp <= 0) continue;
      const rx = 270 + Math.max(0, Math.min(215, ((z.x + 2400) / 3000) * 215));
      ctx.fillRect(rx - 3, 64, 6, 10);
    }

    this.monitorTex.needsUpdate = true;
  }

  private buildAirlock(): THREE.Mesh {
    const g = new THREE.Group();
    g.position.set(worldLen(WORLD.AIRLOCK_X), 0, -0.5);

    const fallback = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.5, 3.05, 1.85), this.mats.rivetedSteel);
    frame.position.set(0, 1.52, -0.55);
    frame.castShadow = true;
    fallback.add(frame);

    const cavity = new THREE.Mesh(new THREE.BoxGeometry(1.25, 2.75, 1.55), this.mats.glassChamber);
    cavity.position.set(0, 1.42, 0.15);
    fallback.add(cavity);

    const uvStrip = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.12, 0.35), this.mats.safeGreenEmissive);
    uvStrip.position.set(0, 2.86, 0.15);
    fallback.add(uvStrip);
    g.add(fallback);
    this.zeroUpgrades.push({
      key: 'airlock',
      host: g,
      fallback,
      bounds: [2.15, 3.05, 1.5],
      done: false,
    });

    const mist = new THREE.Mesh(
      new THREE.BoxGeometry(1.15, 2.55, 1.4),
      new THREE.MeshBasicMaterial({
        color: 0x34d399,
        transparent: true,
        opacity: 0.25,
        depthWrite: false,
      }),
    );
    mist.position.set(0, 1.35, 0.15);
    mist.visible = false;
    g.add(mist);

    this.root.add(g);
    return mist;
  }

  private buildRestCot(): void {
    const g = new THREE.Group();
    g.position.set(worldLen(WORLD.COT_X), 0, -1.35);

    const fallback = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.42, 0.96), this.mats.gunmetal);
    frame.position.set(0, 0.26, 0);
    frame.castShadow = true;
    fallback.add(frame);

    const mattress = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.18, 0.88), this.mats.warmFabric);
    mattress.position.set(0, 0.56, 0);
    fallback.add(mattress);

    const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.65), this.mats.chromePiston);
    pillow.position.set(-0.62, 0.7, 0);
    fallback.add(pillow);
    g.add(fallback);
    this.zeroUpgrades.push({
      key: 'rest_cot',
      host: g,
      fallback,
      bounds: [2.35, 1.25, 1.45],
      rotY: -Math.PI * 0.5,
      done: false,
    });

    const lamp = new THREE.PointLight(0xfbbf24, 9, 6.5, 2);
    lamp.position.set(0.55, 1.15, 0.4);
    g.add(lamp);

    this.root.add(g);
  }

  private buildWarmRugs(): THREE.Mesh {
    const rug = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.04, 2.4), this.mats.warmFabric);
    rug.position.set(worldLen(900), 0.02, -0.65);
    rug.receiveShadow = true;
    rug.visible = false;
    this.root.add(rug);
    return rug;
  }

  private buildAquarium(): { group: THREE.Group; fish: THREE.Mesh[] } {
    const group = new THREE.Group();
    group.position.set(worldLen(454), 2.1, -2.92);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.32, 0.35), this.mats.gunmetal);
    group.add(frame);

    const glass = new THREE.Mesh(new THREE.BoxGeometry(2.42, 1.12, 0.28), this.mats.cyanHolo);
    (glass.material as THREE.MeshStandardMaterial).transparent = true;
    (glass.material as THREE.MeshStandardMaterial).opacity = 0.35;
    glass.position.z = 0.06;
    group.add(glass);

    const fish: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i++) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.07, 0.05), this.mats.amberEmissive);
      f.position.set((i - 1.5) * 0.45, (i % 2 === 0 ? 0.2 : -0.2), 0.14);
      fish.push(f);
      group.add(f);
    }
    group.visible = false;
    this.root.add(group);
    return { group, fish };
  }

  private buildCoffeeBar(): THREE.Group {
    const g = new THREE.Group();
    g.position.set(worldLen(914), 0, -1.75);
    const counter = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.85, 0.72), this.mats.woodCrate);
    counter.position.y = 0.42;
    g.add(counter);
    const machine = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.55, 0.42), this.mats.copperCoil);
    machine.position.set(-0.2, 1.12, 0);
    g.add(machine);
    g.visible = false;
    this.root.add(g);
    return g;
  }

  private buildBookshelf(): THREE.Group {
    const g = new THREE.Group();
    g.position.set(worldLen(1078), 0, -2.55);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.35, 2.25, 0.48), this.mats.woodCrate);
    frame.position.y = 1.12;
    g.add(frame);
    g.visible = false;
    this.root.add(g);
    return g;
  }

  private syncZeroPropsGlb(): void {
    if (!this.glbCache) return;
    for (const u of this.zeroUpgrades) {
      if (u.done) continue;
      const asset = this.glbCache.getLoaded(PROP_MODEL_URLS[u.key]);
      if (!asset) continue;
      const clone = this.glbCache.instantiateClone(asset);
      prepareGlbMeshes(clone, { castShadow: true, receiveShadow: true, envMapIntensity: 0.78 });
      if (u.rotY) {
        clone.rotation.y = u.rotY;
      }
      const fitted = fitPropGlbToBox(clone, u.bounds[0], u.bounds[1], u.bounds[2], 0);
      if (u.key === 'monitor_wall') {
        fitted.scale.y = 1.75;
      }
      u.host.add(fitted);
      u.fallback.visible = false;
      u.done = true;
    }
  }

  update(state: GameState, dt: number): void {
    this.syncZeroPropsGlb();
    this.redrawMonitorScreen(state);
    this.airlockMist.visible = state.player.airlockTimer > 0;

    // Animate 0F Brain Console floating holographic AI core & ring
    const brainPowered = !state.shelter.blackout;
    this.brainCore.visible = brainPowered;
    this.brainRing.visible = brainPowered;
    if (brainPowered) {
      this.brainCore.rotation.y += dt * 1.4;
      this.brainCore.rotation.x += dt * 0.6;
      this.brainCore.position.y = 1.72 + Math.sin(state.elapsedTime * 2.8) * 0.08;
      this.brainRing.rotation.x = Math.PI * 0.35 + Math.sin(state.elapsedTime * 1.5) * 0.25;
      this.brainRing.rotation.y -= dt * 1.1;
    }

    // 0F Decor visibility & animations
    const dec = state.shelter.decor?.unlocked ?? ({} as Record<string, boolean>);
    this.decorRugs.visible = Boolean(dec.warm_rugs);
    this.decorAquarium.visible = Boolean(dec.aquarium_wall);
    if (this.decorAquarium.visible) {
      this.decorFish.forEach((f, idx) => {
        f.position.x = Math.sin(state.elapsedTime * (1.1 + idx * 0.25) + idx * 1.7) * 0.92;
      });
    }
    this.decorCoffee.visible = Boolean(dec.coffee_bar);
    this.decorBookshelf.visible = Boolean(dec.bookshelf_lounge);

    // Sync built B1-B7 underground industrial rooms
    const activeFloors = getActiveUndergroundFloors(state);
    const rockGrid = state.shelter.rockGrid ?? [];
    const seenIds = new Set<string>();

    for (const slot of state.shelter.slots) {
      if (!activeFloors.includes(slot.floor)) continue;
      if (!slot.room) continue;
      seenIds.add(slot.id);

      const level = Math.max(1, Math.min(3, slot.level ?? 1));
      const span = slot.colSpan ?? 2;
      const key = `${slot.room}:${level}:${span}:${slot.floor}`;
      let entry = this.roomEntries.get(slot.id);
      if (!entry || entry.key !== key) {
        if (entry) this.roomsGroup.remove(entry.group);
        const built = buildUndergroundRoomMesh(slot.room, level, this.mats, span);
        built.group.position.set(worldLen(slot.x), -worldLen(WORLD.FLOOR_Y[slot.floor]), 0);
        this.roomsGroup.add(built.group);
        entry = { key, roomType: slot.room, span, ...built };
        this.roomEntries.set(slot.id, entry);
      }

      if (!entry.glbMounted && this.glbCache) {
        const propKey = ROOM_TO_PROP_MAP[entry.roomType];
        const rAsset = this.glbCache.getLoaded(PROP_MODEL_URLS[propKey]);
        if (rAsset) {
          const clone = this.glbCache.instantiateClone(rAsset);
          prepareGlbMeshes(clone, { castShadow: true, receiveShadow: true, envMapIntensity: 0.78 });
          if (propKey === 'rest_cot') {
            clone.rotation.y = -Math.PI * 0.5;
          } else if (propKey === 'workshop' || propKey === 'hydroponics' || propKey === 'med_bay') {
            clone.rotation.y = Math.PI * 0.5;
          }
          const fitted = fitPropGlbToBox(clone, entry.span * 1.42, 2.38, 1.85, 0);
          fitted.position.set(0, 0, -1.35);
          for (const ch of entry.group.children) {
            if (ch !== entry.statusLed) {
              ch.visible = false;
            }
          }
          entry.group.add(fitted);
          entry.glbMounted = true;
        }
      }

      const active = slot.enabled && !state.shelter.blackout && (slot.fatigue ?? 0) < 100;
      const ledMat = entry.statusLed.material as THREE.MeshStandardMaterial;
      if ((slot.fatigue ?? 0) >= 100) {
        ledMat.color.setHex(0xef4444);
        ledMat.emissive.setHex(0xef4444);
      } else if (!active) {
        ledMat.color.setHex(0x64748b);
        ledMat.emissive.setHex(0x334155);
      } else if ((slot.fatigue ?? 0) >= 70) {
        ledMat.color.setHex(0xf59e0b);
        ledMat.emissive.setHex(0xf59e0b);
      } else {
        ledMat.color.setHex(0x34d399);
        ledMat.emissive.setHex(0x22c55e);
      }

      if (active) {
        for (const p of entry.animatedParts) {
          p.rotation.z += dt * 3.4;
          p.rotation.y += dt * 1.4;
        }
      }
    }

    for (const [id, entry] of this.roomEntries.entries()) {
      if (!seenIds.has(id)) {
        this.roomsGroup.remove(entry.group);
        this.roomEntries.delete(id);
      }
    }

    // Keep parameters cleanly checked (unused check guard)
    void getSlotColRange;
    void rockGrid;
  }
}
