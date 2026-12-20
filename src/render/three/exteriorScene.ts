import * as THREE from 'three';
import { computeDaylightState } from '../../core/simulation';
import type { GameState, LootNode, TrapSlot } from '../../core/types';
import { worldLen, worldToThree } from './coords';
import {
  GlbOverrideCache,
  PROP_MODEL_URLS,
  fitPropGlbToBox,
  prepareGlbMeshes,
} from './glbLoader';
import type { PbrMaterialLibrary } from './pbrMaterials';

function hash2d(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function valueNoise(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2d(xi, yi);
  const b = hash2d(xi + 1, yi);
  const c = hash2d(xi, yi + 1);
  const d = hash2d(xi + 1, yi + 1);
  return (a + (b - a) * u) + (c - a) * v + (a - b - c + d) * u * v;
}

function ridgedFbm(x: number, y: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.55;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(valueNoise(x * freq, y * freq) * 2 - 1);
    sum += n * n * amp;
    freq *= 2.08;
    amp *= 0.48;
  }
  return sum;
}

const SKY_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SKY_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uTopColor;
uniform vec3 uMidColor;
uniform vec3 uHorColor;
uniform float uStorm;
uniform float uBlizzard;
uniform float uDaylight;
uniform float uFlash;
uniform float uFlashX;
uniform float uOrbital;
uniform sampler2D uCloudMap;
uniform float uHasCloudMap;
varying vec2 vUv;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p *= 2.05;
    a *= 0.5;
  }
  return v;
}

void main() {
  float h = clamp(vUv.y, 0.0, 1.0);
  vec3 col = mix(uHorColor, uMidColor, smoothstep(0.0, 0.42, h));
  col = mix(col, uTopColor, smoothstep(0.38, 0.96, h));

  // Faint stars at clear night
  float night = (1.0 - smoothstep(0.05, 0.35, uDaylight)) * (1.0 - clamp(uStorm + uBlizzard, 0.0, 1.0));
  if (night > 0.02 && h > 0.28) {
    vec2 starCell = floor(vUv * vec2(240.0, 120.0));
    float s = hash(starCell);
    if (s > 0.992) {
      float twinkle = 0.65 + 0.35 * sin(uTime * 2.5 + s * 60.0);
      col += vec3(0.75, 0.85, 1.0) * night * twinkle * 0.8;
    }
  }

  // Rolling volumetric cloud deck
  vec2 cloudUv = vec2(vUv.x * 3.8 + uTime * (0.008 + uStorm * 0.025), vUv.y * 2.4);
  float cNoise = fbm(cloudUv);
  float detail = fbm(cloudUv * 2.2 - vec2(uTime * 0.015, 0.0));
  float clouds = smoothstep(0.42 - uStorm * 0.22 - uBlizzard * 0.16, 0.85, cNoise * 0.72 + detail * 0.35);

  if (uHasCloudMap > 0.5) {
    vec4 texC = texture2D(uCloudMap, vec2(fract(vUv.x * 2.0 + uTime * 0.012), clamp((vUv.y - 0.15) * 1.2, 0.0, 1.0)));
    clouds = mix(clouds, clamp(clouds * 0.55 + texC.a * 0.65, 0.0, 1.0), 0.38 + uStorm * 0.35);
  }

  float cloudMask = clouds * smoothstep(0.05, 0.45, h);
  vec3 cloudDark = mix(vec3(0.08, 0.11, 0.16), vec3(0.35, 0.42, 0.52), uDaylight * (1.0 - 0.55 * uStorm));
  if (uBlizzard > 0.1) {
    cloudDark = mix(cloudDark, vec3(0.42, 0.49, 0.58), uBlizzard * 0.55);
  }
  col = mix(col, cloudDark, cloudMask * (0.45 + 0.5 * clamp(uStorm + uBlizzard, 0.0, 1.0)));

  // Sheet lightning glow inside clouds centered around strike U coordinate
  float distToStrike = abs(vUv.x - uFlashX);
  float boltGlow = exp(-distToStrike * 12.0) * (0.5 + 0.5 * cNoise);
  col += vec3(0.75, 0.90, 1.25) * uFlash * (0.35 + 1.15 * boltGlow);

  // Orbital strike atmospheric sky pulse
  col += vec3(0.22, 0.75, 1.15) * uOrbital * 0.45;

  // Horizon mist attenuation
  float fogBand = exp(-max(0.0, h - 0.02) * 8.5);
  vec3 mistCol = mix(uHorColor * 0.85, vec3(0.55, 0.65, 0.78), uBlizzard * 0.55);
  col = mix(col, mistCol, fogBand * (0.28 + 0.35 * clamp(uStorm + uBlizzard, 0.0, 1.0)));

  gl_FragColor = vec4(col, 1.0);
}
`;

interface ShockGridVisual {
  group: THREE.Group;
  fallbackPylons: THREE.Group;
  pylonsGlbMounted?: boolean;
  arcs: THREE.Line[];
  light: THREE.PointLight;
  levelBuilt: number;
}

interface LootVisual {
  id: string;
  group: THREE.Group;
  beacon: THREE.Mesh;
  truckFallback?: THREE.Group;
  truckGlbMounted?: boolean;
}

/**
 * 3D exterior scene: atmospheric storm sky dome, three displaced granite mountain tiers,
 * wasteland wet asphalt highway, ruined city silhouettes, traps, shock grid, loot vehicles,
 * 3D instanced rain/snow particles, and forked sky-to-ground lightning bolts.
 */
export class ExteriorScene3D {
  readonly root = new THREE.Group();
  private mats: PbrMaterialLibrary;
  private glbCache?: GlbOverrideCache;

  private skyUniforms: {
    uTime: { value: number };
    uTopColor: { value: THREE.Color };
    uMidColor: { value: THREE.Color };
    uHorColor: { value: THREE.Color };
    uStorm: { value: number };
    uBlizzard: { value: number };
    uDaylight: { value: number };
    uFlash: { value: number };
    uFlashX: { value: number };
    uOrbital: { value: number };
    uCloudMap: { value: THREE.Texture | null };
    uHasCloudMap: { value: number };
  };
  private skyMesh: THREE.Mesh;

  private mountainGeoNear: THREE.BufferGeometry;
  private mountainMat: THREE.MeshStandardMaterial;
  private lastSnowColorRatio = -1;

  private roadSnowMesh: THREE.Mesh;
  private trapsGroup = new THREE.Group();
  private trapHashes = '';
  private shockGrid: ShockGridVisual;

  private lootGroup = new THREE.Group();
  private lootVisuals = new Map<string, LootVisual>();

  private smokeGroup = new THREE.Group();
  private smokePool: THREE.Mesh[] = [];

  private rainInstanced: THREE.InstancedMesh;
  private rainSeeds: { x: number; y: number; z: number; speed: number; len: number }[] = [];
  private snowInstanced: THREE.InstancedMesh;
  private snowSeeds: { x: number; y: number; z: number; speed: number; sway: number; size: number }[] = [];

  private lightningGroup = new THREE.Group();
  private lightningLight: THREE.PointLight;
  private lightningMat: THREE.MeshBasicMaterial;
  private lastBoltSeed = -1;
  private streetLampLights: THREE.PointLight[] = [];

  private dummy = new THREE.Object3D();

  constructor(mats: PbrMaterialLibrary, glbCache?: GlbOverrideCache) {
    this.mats = mats;
    this.glbCache = glbCache;
    this.mountainMat = mats.mountainSurface;

    // 1. Sky cyclorama backdrop
    this.skyUniforms = {
      uTime: { value: 0 },
      uTopColor: { value: new THREE.Color(0x040814) },
      uMidColor: { value: new THREE.Color(0x0d172c) },
      uHorColor: { value: new THREE.Color(0x1f2d47) },
      uStorm: { value: 0 },
      uBlizzard: { value: 0 },
      uDaylight: { value: 0.5 },
      uFlash: { value: 0 },
      uFlashX: { value: 0.35 },
      uOrbital: { value: 0 },
      uCloudMap: { value: null },
      uHasCloudMap: { value: 0 },
    };
    const skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: this.skyUniforms,
      depthWrite: false,
    });
    this.skyMesh = new THREE.Mesh(new THREE.PlaneGeometry(340, 125), skyMat);
    this.skyMesh.position.set(0, 32, -108);
    this.root.add(this.skyMesh);

    // 2. Three layered 3D jagged mountain skylines anchored at Y = 0
    const farGeo = this.createMountainGeometry(280, 92, 20, 1.4, 3.8, 10.5, 14.5, 12.0, false);
    const farMat = new THREE.MeshStandardMaterial({
      color: 0x6b7f99,
      roughness: 0.94,
      metalness: 0.04,
      vertexColors: true,
    });
    const farMtn = new THREE.Mesh(farGeo, farMat);
    farMtn.position.set(8, 0, -74);
    this.root.add(farMtn);

    const midGeo = this.createMountainGeometry(230, 92, 22, 2.9, 4.6, 8.2, 11.8, 9.5, false);
    const midMat = new THREE.MeshStandardMaterial({
      color: 0x7c8a9b,
      roughness: 0.88,
      metalness: 0.05,
      vertexColors: true,
    });
    const midMtn = new THREE.Mesh(midGeo, midMat);
    midMtn.position.set(14, 0, -40);
    this.root.add(midMtn);

    // Main near massif rising directly behind & right of shelter
    this.mountainGeoNear = this.createMountainGeometry(168, 100, 24, 4.2, 5.4, 5.8, 10.8, 7.2, true);
    const nearMtn = new THREE.Mesh(this.mountainGeoNear, this.mountainMat);
    nearMtn.position.set(18, 0, -15.5);
    nearMtn.receiveShadow = true;
    nearMtn.castShadow = true;
    this.root.add(nearMtn);

    // 3. Distant ruined city skyline (Z = -26m on left wasteland side)
    this.buildRuinedSkyline();

    // 4. Exterior asphalt highway & wasteland shoulder (X: -56m..0m)
    this.buildWastelandRoad();

    // 5. Dynamic snow blanket strip on exterior road
    this.roadSnowMesh = new THREE.Mesh(
      new THREE.BoxGeometry(58, 0.08, 8.2),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.85, metalness: 0.02 }),
    );
    this.roadSnowMesh.position.set(-28.5, 0.01, -0.4);
    this.roadSnowMesh.receiveShadow = true;
    this.roadSnowMesh.visible = false;
    this.root.add(this.roadSnowMesh);

    // 6. Zone markers (-800px / -1600px highway barriers)
    this.buildZoneRoadblocks();

    // 7. Traps, Shock Grid, Loot Nodes, Smoke Clouds
    this.root.add(this.trapsGroup);
    this.shockGrid = this.createShockGrid();
    this.root.add(this.shockGrid.group);
    this.root.add(this.lootGroup);
    this.root.add(this.smokeGroup);

    // 8. Rain & Snow InstancedMeshes
    const rainGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.62, 4);
    const rainMat = new THREE.MeshBasicMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    this.rainInstanced = new THREE.InstancedMesh(rainGeo, rainMat, 520);
    this.rainInstanced.frustumCulled = false;
    this.rainInstanced.visible = false;
    for (let i = 0; i < 520; i++) {
      this.rainSeeds.push({
        x: (Math.random() - 0.5) * 64,
        y: Math.random() * 24 - 2,
        z: (Math.random() - 0.5) * 10 - 1.5,
        speed: 22 + Math.random() * 10,
        len: 0.75 + Math.random() * 0.65,
      });
    }
    this.root.add(this.rainInstanced);

    const snowGeo = new THREE.IcosahedronGeometry(0.065, 0);
    const snowMat = new THREE.MeshBasicMaterial({
      color: 0xf1f5f9,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    });
    this.snowInstanced = new THREE.InstancedMesh(snowGeo, snowMat, 420);
    this.snowInstanced.frustumCulled = false;
    this.snowInstanced.visible = false;
    for (let i = 0; i < 420; i++) {
      this.snowSeeds.push({
        x: (Math.random() - 0.5) * 64,
        y: Math.random() * 24 - 2,
        z: (Math.random() - 0.5) * 10 - 1.2,
        speed: 2.6 + Math.random() * 2.2,
        sway: Math.random() * Math.PI * 2,
        size: 0.6 + Math.random() * 0.9,
      });
    }
    this.root.add(this.snowInstanced);

    // 9. Forked Lightning Bolt + Flash Light
    this.lightningMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(1.8, 2.2, 2.8),
      transparent: true,
      opacity: 1,
    });
    this.lightningLight = new THREE.PointLight(0xcbe9ff, 0, 95, 1.4);
    this.lightningLight.position.set(-14, 18, 2);
    this.root.add(this.lightningLight);
    this.root.add(this.lightningGroup);
  }

  private createMountainGeometry(
    width: number,
    segX: number,
    segY: number,
    seed: number,
    freq: number,
    baseHeight: number,
    ridgeAmp: number,
    zSlope: number,
    biasRightPeak = false,
  ): THREE.BufferGeometry {
    const geo = new THREE.PlaneGeometry(width, 1, segX, segY);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const count = pos.count;
    const colors = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const nx = vx / width + 0.5;
      const ny = vy + 0.5; // 0 mountain foot -> 1 jagged ridge crest

      const peakEnvelope = biasRightPeak
        ? 0.58 + 0.65 * Math.exp(-Math.pow((nx - 0.56) * 2.4, 2))
        : 0.68 + 0.42 * Math.sin(nx * Math.PI);
      const ridge1d = ridgedFbm(nx * freq + seed, seed * 0.43, 4);
      const micro = ridgedFbm(nx * freq * 2.4 + seed, ny * 2.0, 3);
      const skylineH = (baseHeight + ridge1d * ridgeAmp) * peakEnvelope;

      const yWorld = -2.2 + ny * skylineH + micro * 0.45 * ny;
      const zWorld = (1 - ny) * zSlope + (micro - 0.5) * 1.8;

      pos.setY(i, yWorld);
      pos.setZ(i, zWorld);

      const snowMix = Math.max(0, Math.min(1, (ny + ridge1d * 0.25 - 0.72) * 3.2));
      const baseC = 0.42 + ridge1d * 0.22;
      colors[i * 3] = baseC * (1 - snowMix) + 0.88 * snowMix;
      colors[i * 3 + 1] = (baseC + 0.03) * (1 - snowMix) + 0.92 * snowMix;
      colors[i * 3 + 2] = (baseC + 0.08) * (1 - snowMix) + 0.98 * snowMix;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  }

  private updateMountainSnowColors(snowAccum: number): void {
    if (Math.abs(snowAccum - this.lastSnowColorRatio) < 0.06) return;
    this.lastSnowColorRatio = snowAccum;
    const pos = this.mountainGeoNear.attributes.position as THREE.BufferAttribute;
    const col = this.mountainGeoNear.attributes.color as THREE.BufferAttribute;
    const snowLine = 0.72 - snowAccum * 0.45;
    for (let i = 0; i < pos.count; i++) {
      const yNorm = Math.max(0, Math.min(1, (pos.getY(i) + 2.2) / 16.5));
      const snowMix = Math.max(0, Math.min(1, (yNorm - snowLine) * 3.4));
      const base = 0.48;
      col.setXYZ(
        i,
        base * (1 - snowMix) + 0.88 * snowMix,
        (base + 0.03) * (1 - snowMix) + 0.92 * snowMix,
        (base + 0.06) * (1 - snowMix) + 0.98 * snowMix,
      );
    }
    col.needsUpdate = true;
  }

  private buildRuinedSkyline(): void {
    const ruinMat = new THREE.MeshStandardMaterial({
      color: 0x3b485b,
      roughness: 0.92,
      metalness: 0.08,
    });
    const heights = [4.6, 6.8, 4.1, 7.6, 5.2, 6.1, 4.3, 6.9, 4.8];
    heights.forEach((h, i) => {
      const x = -52 + i * 5.2;
      const w = 2.6 + (i % 3) * 0.9;
      const d = 2.4 + (i % 2) * 1.1;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), ruinMat);
      mesh.position.set(x, h * 0.5 - 0.5, -26 - (i % 3) * 3.5);
      mesh.rotation.z = ((i % 5) - 2) * 0.025;
      this.root.add(mesh);
    });
  }

  private buildWastelandRoad(): void {
    // Layered geological cliff strata below exterior road (replaces flat brown box)
    const upperGranite = new THREE.Mesh(new THREE.BoxGeometry(62, 7.2, 12), this.mats.graniteRock);
    upperGranite.position.set(-31.2, -3.9, -1.8);
    upperGranite.receiveShadow = true;
    this.root.add(upperGranite);

    const lowerBasalt = new THREE.Mesh(new THREE.BoxGeometry(62, 26, 12), this.mats.deepBasalt);
    lowerBasalt.position.set(-31.2, -20.5, -1.8);
    lowerBasalt.receiveShadow = true;
    this.root.add(lowerBasalt);

    // Concrete retaining pilings bracing the bunker foundation against exterior strata
    for (const py of [-2.2, -6.2, -10.2, -14.2]) {
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.85, 3.4, 4.8), this.mats.bunkerConcrete);
      brace.position.set(-0.7, py, -0.9);
      brace.receiveShadow = true;
      this.root.add(brace);
    }

    // Asphalt surface at Y = 0
    const road = new THREE.Mesh(new THREE.BoxGeometry(62, 0.35, 9.2), this.mats.wetAsphalt);
    road.position.set(-31.1, -0.18, -0.6);
    road.receiveShadow = true;
    this.root.add(road);

    // Concrete raised curb along background shoulder
    const curb = new THREE.Mesh(new THREE.BoxGeometry(62, 0.28, 0.55), this.mats.bunkerConcrete);
    curb.position.set(-31.1, 0.12, -3.4);
    curb.receiveShadow = true;
    this.root.add(curb);

    // Dashed faded road markings
    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xb89635, roughness: 0.72, metalness: 0.05 });
    for (let x = -54; x <= -3; x += 3.2) {
      const dash = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.03, 0.18), stripeMat);
      dash.position.set(x, 0.01, 0.55);
      dash.receiveShadow = true;
      this.root.add(dash);
    }

    // Broken street light poles & flickering amber sodium pools along the highway
    for (const wx of [-1760, -960, -320]) {
      const tx = worldLen(wx);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 4.8, 8), this.mats.gunmetal);
      pole.position.set(tx, 2.4, -2.9);
      pole.rotation.z = wx === -960 ? 0.11 : -0.04;
      pole.castShadow = true;
      this.root.add(pole);

      const arm = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.08, 0.08), this.mats.gunmetal);
      arm.position.set(tx + 0.5, 4.7, -2.9);
      this.root.add(arm);

      const lampHead = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.18), this.mats.amberEmissive);
      lampHead.position.set(tx + 0.95, 4.62, -2.9);
      this.root.add(lampHead);

      const lamp = new THREE.PointLight(0xf59e0b, 14, 15, 2);
      lamp.position.set(tx + 0.95, 4.35, -2.4);
      this.streetLampLights.push(lamp);
      this.root.add(lamp);
    }

    // Expedition Landmarks: Abandoned Military Bastion (-1680) & Bio-Research Lab Dome (-2120)
    const bastionX = worldLen(-1680);
    const bastion = new THREE.Mesh(new THREE.BoxGeometry(3.6, 2.8, 2.4), this.mats.bunkerConcrete);
    bastion.position.set(bastionX, 1.4, -2.2);
    bastion.castShadow = true;
    bastion.receiveShadow = true;
    this.root.add(bastion);
    const bastionRoof = new THREE.Mesh(new THREE.BoxGeometry(4.1, 0.28, 2.7), this.mats.rivetedSteel);
    bastionRoof.position.set(bastionX, 2.9, -2.2);
    this.root.add(bastionRoof);
    const radioMast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 2.1, 6), this.mats.chromePiston);
    radioMast.position.set(bastionX + 1.1, 3.9, -2.2);
    this.root.add(radioMast);

    const domeX = worldLen(-2120);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(2.15, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
      this.mats.rivetedSteel,
    );
    dome.position.set(domeX, 0, -2.1);
    dome.castShadow = true;
    dome.receiveShadow = true;
    this.root.add(dome);
    const bioWindow = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, 0.55, 14, 1, true), this.mats.cyanHolo);
    bioWindow.position.set(domeX, 0.85, -2.1);
    this.root.add(bioWindow);
  }

  private buildZoneRoadblocks(): void {
    const blocks = [-800, -1600];
    for (const wx of blocks) {
      const tx = worldLen(wx);
      const jersey = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.9, 2.1), this.mats.bunkerConcrete);
      jersey.position.set(tx, 0.45, -1.35);
      jersey.castShadow = true;
      jersey.receiveShadow = true;
      this.root.add(jersey);

      const cap = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.16, 2.14), this.mats.hazardYellow);
      cap.position.set(tx, 0.95, -1.35);
      this.root.add(cap);
    }
  }

  private createShockGrid(): ShockGridVisual {
    const group = new THREE.Group();
    const fallbackPylons = new THREE.Group();
    const arcs: THREE.Line[] = [];

    for (const wx of [-102, -30]) {
      const tx = worldLen(wx);
      const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.18, 2.3, 8), this.mats.gunmetal);
      pylon.position.set(tx, 1.15, -0.85);
      pylon.castShadow = true;
      fallbackPylons.add(pylon);

      for (const iy of [1.25, 1.65, 2.05]) {
        const insulator = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.12, 10), this.mats.copperCoil);
        insulator.position.set(tx, iy, -0.85);
        fallbackPylons.add(insulator);
      }

      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), this.mats.cyanHolo);
      tip.position.set(tx, 2.34, -0.85);
      fallbackPylons.add(tip);
    }
    group.add(fallbackPylons);

    // Top crossbeam
    const beam = new THREE.Mesh(
      new THREE.BoxGeometry(worldLen(72), 0.1, 0.14),
      this.mats.rivetedSteel,
    );
    beam.position.set(worldLen(-66), 2.2, -0.85);
    group.add(beam);

    // 3 jagged electric arcs between pylons
    const arcMat = new THREE.LineBasicMaterial({ color: 0x7dd3fc });
    for (let i = 0; i < 3; i++) {
      const pts: THREE.Vector3[] = [];
      for (let s = 0; s <= 10; s++) {
        pts.push(new THREE.Vector3(worldLen(-102 + s * 7.2), 1.3 + i * 0.35, -0.85));
      }
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), arcMat);
      arcs.push(line);
      group.add(line);
    }

    const light = new THREE.PointLight(0x38bdf8, 8, 9, 2);
    light.position.set(worldLen(-66), 1.85, -0.4);
    group.add(light);

    group.visible = false;
    return { group, fallbackPylons, arcs, light, levelBuilt: 0 };
  }

  private syncTraps(traps: TrapSlot[]): void {
    const hash = traps.map((t) => `${t.id}:${t.kind ?? 'empty'}:${t.hp > 0 ? 1 : 0}`).join('|');
    if (hash === this.trapHashes) return;
    this.trapHashes = hash;

    while (this.trapsGroup.children.length > 0) {
      this.trapsGroup.remove(this.trapsGroup.children[0]);
    }

    for (const trap of traps) {
      const tx = worldLen(trap.x);
      const pad = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.08, 1.35), this.mats.gunmetal);
      pad.position.set(tx, 0.04, 0.05);
      pad.receiveShadow = true;
      this.trapsGroup.add(pad);

      if (!trap.kind || trap.hp <= 0) {
        const marker = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.04, 0.9), this.mats.hazardYellow);
        marker.position.set(tx, 0.09, 0.05);
        this.trapsGroup.add(marker);
        continue;
      }

      if (trap.kind === 'barricade') {
        // Steel Czech hedgehog anti-breach trap
        for (const ang of [-0.55, 0.55]) {
          const beam = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.28, 0.14), this.mats.rivetedSteel);
          beam.position.set(tx, 0.58, 0.05);
          beam.rotation.z = ang;
          beam.rotation.x = ang * 0.45;
          beam.castShadow = true;
          this.trapsGroup.add(beam);
        }
        const crossbar = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.12, 0.95), this.mats.hazardYellow);
        crossbar.position.set(tx, 0.52, 0.05);
        crossbar.castShadow = true;
        this.trapsGroup.add(crossbar);
      } else {
        // Coiled razor wire cylinder
        const coilMat = this.mats.chromePiston;
        for (let r = 0; r < 5; r++) {
          const torus = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.03, 6, 16), coilMat);
          torus.position.set(tx - 0.36 + r * 0.18, 0.42, 0.05);
          torus.rotation.y = Math.PI * 0.42 + (r % 2) * 0.3;
          torus.castShadow = true;
          this.trapsGroup.add(torus);
        }
      }
    }
  }

  private createLootVisual(node: LootNode): LootVisual {
    const group = new THREE.Group();
    const pos = worldToThree(node.x, 0, -0.55);
    group.position.copy(pos);
    let truckFallback: THREE.Group | undefined;

    if (node.zone === 'hazard' || node.isExpedition) {
      // Heavy rusted military cargo container + supply tarp
      const container = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.45, 1.4), this.mats.gunmetal);
      container.position.set(0, 0.72, 0);
      container.castShadow = true;
      container.receiveShadow = true;
      group.add(container);

      const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.22, 1.44), this.mats.amberEmissive);
      stripe.position.set(0, 1.24, 0);
      group.add(stripe);
    } else if (node.zone === 'blocks' || node.label.includes('货车')) {
      // Wrecked supply truck chassis + cab (upgraded asynchronously to supply_truck.glb)
      truckFallback = new THREE.Group();
      const bed = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.05, 1.25), this.mats.woodCrate);
      bed.position.set(0.25, 0.75, 0);
      bed.castShadow = true;
      truckFallback.add(bed);

      const cab = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.15, 1.2), this.mats.rivetedSteel);
      cab.position.set(-0.95, 0.78, 0);
      cab.castShadow = true;
      truckFallback.add(cab);

      for (const wx of [-0.95, 0.55]) {
        const wheel = new THREE.Mesh(
          new THREE.CylinderGeometry(0.32, 0.32, 1.32, 12),
          this.mats.cutawayFrame,
        );
        wheel.rotation.x = Math.PI * 0.5;
        wheel.position.set(wx, 0.32, 0);
        truckFallback.add(wheel);
      }
      group.add(truckFallback);
    } else {
      // Near highway supply crate cluster
      const crateA = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.78, 0.9), this.mats.woodCrate);
      crateA.position.set(-0.22, 0.39, 0.1);
      crateA.castShadow = true;
      group.add(crateA);

      const crateB = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.65, 0.75), this.mats.rivetedSteel);
      crateB.position.set(0.45, 0.33, -0.05);
      crateB.castShadow = true;
      group.add(crateB);
    }

    // Beacon spire showing lootable supply signal
    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.24, 2.35, 8, 1, true),
      new THREE.MeshBasicMaterial({
        color: node.isExpedition ? 0xf59e0b : 0x38bdf8,
        transparent: true,
        opacity: 0.38,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    beacon.position.set(0, 1.9, 0.25);
    group.add(beacon);

    this.lootGroup.add(group);
    return { id: node.id, group, beacon, truckFallback };
  }

  private rebuildLightningBolt(strikeX: number): void {
    while (this.lightningGroup.children.length > 0) {
      const ch = this.lightningGroup.children[0] as THREE.Mesh;
      ch.geometry.dispose();
      this.lightningGroup.remove(ch);
    }
    const tx = worldLen(strikeX);
    let curX = tx + (Math.random() - 0.5) * 2;
    let curY = 22;
    let curZ = -1.2;

    const segments = 9;
    for (let i = 0; i < segments; i++) {
      const nextY = curY - 22 / segments;
      const nextX = i === segments - 1 ? tx : curX + (Math.random() - 0.5) * 1.9;
      const nextZ = curZ + (Math.random() - 0.5) * 0.6;

      const start = new THREE.Vector3(curX, curY, curZ);
      const end = new THREE.Vector3(nextX, nextY, nextZ);
      const dist = start.distanceTo(end);
      const geo = new THREE.CylinderGeometry(0.055, 0.085, dist, 5);
      const mesh = new THREE.Mesh(geo, this.lightningMat);
      mesh.position.copy(start).lerp(end, 0.5);
      mesh.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        end.clone().sub(start).normalize(),
      );
      this.lightningGroup.add(mesh);

      // Fork branch
      if (i >= 2 && i <= 6 && i % 2 === 0) {
        const bEnd = new THREE.Vector3(nextX + (i % 4 === 0 ? 1.8 : -2.1), nextY - 2.4, nextZ - 0.4);
        const bDist = end.distanceTo(bEnd);
        const bGeo = new THREE.CylinderGeometry(0.025, 0.05, bDist, 4);
        const bMesh = new THREE.Mesh(bGeo, this.lightningMat);
        bMesh.position.copy(end).lerp(bEnd, 0.5);
        bMesh.quaternion.setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          bEnd.clone().sub(end).normalize(),
        );
        this.lightningGroup.add(bMesh);
      }

      curX = nextX;
      curY = nextY;
      curZ = nextZ;
    }
    this.lightningLight.position.set(tx, 14, 1.5);
  }

  private syncExteriorGlbs(): void {
    if (!this.glbCache) return;
    if (!this.shockGrid.pylonsGlbMounted) {
      const pylonAsset = this.glbCache.getLoaded(PROP_MODEL_URLS.shock_pylon);
      if (pylonAsset) {
        for (const wx of [-102, -30]) {
          const clone = this.glbCache.instantiateClone(pylonAsset);
          prepareGlbMeshes(clone, { castShadow: true, receiveShadow: true, envMapIntensity: 0.8 });
          const fitted = fitPropGlbToBox(clone, 0.85, 2.38, 0.85, 0);
          fitted.position.set(worldLen(wx), 0, -0.85);
          this.shockGrid.group.add(fitted);
        }
        this.shockGrid.fallbackPylons.visible = false;
        this.shockGrid.pylonsGlbMounted = true;
      }
    }
    const truckAsset = this.glbCache.getLoaded(PROP_MODEL_URLS.supply_truck);
    if (truckAsset) {
      for (const vis of this.lootVisuals.values()) {
        if (vis.truckFallback && !vis.truckGlbMounted) {
          const clone = this.glbCache.instantiateClone(truckAsset);
          prepareGlbMeshes(clone, { castShadow: true, receiveShadow: true, envMapIntensity: 0.78 });
          const fitted = fitPropGlbToBox(clone, 3.1, 1.65, 1.5, 0);
          vis.group.add(fitted);
          vis.truckFallback.visible = false;
          vis.truckGlbMounted = true;
        }
      }
    }
  }

  update(state: GameState, dt: number, camXWorld: number): void {
    this.syncExteriorGlbs();
    const dl = computeDaylightState(state);
    const weather = state.weather;
    const wKind = weather?.kind ?? 'clear';
    const wInt = weather?.intensity ?? 0;
    const storm = wKind === 'storm' ? wInt : 0;
    const blizzard = wKind === 'blizzard' ? wInt : 0;
    const flash = Math.min(1, (weather?.lightningFlash ?? 0) * (0.75 + 0.25 * Math.sin(state.elapsedTime * 55)));
    const orbitalFlash = state.shelter.superweapons?.orbitalFlashTimer ?? 0;

    // Sky colors
    const dayK = Math.max(0, Math.min(1, (dl.daylight - 0.06) / 0.88));
    const isDusk = dl.label === '破晓' || dl.label === '黄昏';
    const duskK = isDusk ? Math.sin(Math.min(1, dl.daylight) * Math.PI) * 0.72 : 0;

    const topCol = new THREE.Color(0x030612).lerp(new THREE.Color(0x1e40af), dayK);
    const midCol = new THREE.Color(0x0b1224).lerp(new THREE.Color(0x5282c4), dayK);
    const horCol = new THREE.Color(0x172134).lerp(new THREE.Color(0x9fc5e8), dayK);
    if (duskK > 0.05) {
      topCol.lerp(new THREE.Color(0x1e1b4b), duskK * 0.6);
      midCol.lerp(new THREE.Color(0x9a3412), duskK * 0.65);
      horCol.lerp(new THREE.Color(0xf97316), duskK * 0.75);
    }

    this.skyUniforms.uTime.value = state.elapsedTime;
    this.skyUniforms.uTopColor.value.copy(topCol);
    this.skyUniforms.uMidColor.value.copy(midCol);
    this.skyUniforms.uHorColor.value.copy(horCol);
    this.skyUniforms.uStorm.value = storm;
    this.skyUniforms.uBlizzard.value = blizzard;
    this.skyUniforms.uDaylight.value = dl.daylight;
    this.skyUniforms.uFlash.value = flash;
    const strikeWorldX = weather?.lightningX ?? -480;
    this.skyUniforms.uFlashX.value = Math.max(0.05, Math.min(0.95, 0.5 + worldLen(strikeWorldX) / 140));
    this.skyUniforms.uOrbital.value = Math.min(1, orbitalFlash);

    const cloudTex = this.mats.getStormCloudTexture();
    if (cloudTex && this.skyUniforms.uHasCloudMap.value < 0.5) {
      this.skyUniforms.uCloudMap.value = cloudTex;
      this.skyUniforms.uHasCloudMap.value = 1;
    }

    // Center sky dome horizontally with camera so horizon never clips
    this.skyMesh.position.x = worldLen(camXWorld) * 0.45;

    // Wet rain surface shine & snow accumulation on near mountain
    this.mountainMat.roughness = 0.88 - storm * 0.36;
    this.mats.wetAsphalt.roughness = 0.28 - storm * 0.16;

    // Flickering sodium highway streetlights (stronger at dusk/night)
    const lampBoost = 1.25 - dayK * 0.75;
    this.streetLampLights.forEach((l, idx) => {
      const flicker = Math.sin(state.elapsedTime * 7.2 + idx * 2.1) > -0.65 ? 1 : 0.12;
      l.intensity = 15 * lampBoost * flicker;
    });
    const snowAccum = weather?.snowAccum ?? 0;
    this.updateMountainSnowColors(snowAccum);
    this.roadSnowMesh.visible = snowAccum > 0.04;
    if (this.roadSnowMesh.visible) {
      this.roadSnowMesh.scale.y = 0.3 + snowAccum * 2.1;
    }

    // Traps
    this.syncTraps(state.shelter.traps);

    // Shock Grid
    const shockLv = state.shelter.shockGridLevel ?? 0;
    const shockPowered = shockLv > 0 && !state.shelter.blackout;
    this.shockGrid.group.visible = shockLv > 0;
    if (this.shockGrid.group.visible) {
      this.shockGrid.light.intensity = shockPowered ? 7 + Math.sin(state.elapsedTime * 28) * 3.5 : 0.4;
      this.shockGrid.arcs.forEach((line, idx) => {
        line.visible = shockPowered;
        if (!shockPowered) return;
        const posAttr = line.geometry.attributes.position as THREE.BufferAttribute;
        for (let s = 0; s < posAttr.count; s++) {
          const jitter =
            s === 0 || s === posAttr.count - 1
              ? 0
              : Math.sin(state.elapsedTime * 42 + s * 2.7 + idx * 4) * 0.24;
          const zJit =
            s === 0 || s === posAttr.count - 1
              ? 0
              : Math.cos(state.elapsedTime * 37 + s * 3.1 + idx) * 0.12;
          posAttr.setY(s, 1.32 + idx * 0.34 + jitter);
          posAttr.setZ(s, -0.85 + zJit);
        }
        posAttr.needsUpdate = true;
      });
    }

    // Loot nodes
    const liveIds = new Set<string>();
    for (const node of state.lootNodes) {
      liveIds.add(node.id);
      let vis = this.lootVisuals.get(node.id);
      if (!vis) {
        vis = this.createLootVisual(node);
        this.lootVisuals.set(node.id, vis);
      }
      vis.beacon.visible = !node.lootedThisWindow;
      if (vis.beacon.visible) {
        vis.beacon.rotation.y += dt * 1.4;
        const pulse = 0.25 + 0.18 * Math.sin(state.elapsedTime * 4);
        (vis.beacon.material as THREE.MeshBasicMaterial).opacity = pulse;
      }
    }
    for (const [id, vis] of this.lootVisuals.entries()) {
      if (!liveIds.has(id)) {
        this.lootGroup.remove(vis.group);
        this.lootVisuals.delete(id);
      }
    }

    // Smoke clouds
    while (this.smokePool.length < state.smokeClouds.length) {
      const m = new THREE.Mesh(
        new THREE.DodecahedronGeometry(1, 1),
        new THREE.MeshStandardMaterial({
          color: 0x94a3b8,
          transparent: true,
          opacity: 0.42,
          roughness: 1,
          depthWrite: false,
        }),
      );
      this.smokePool.push(m);
      this.smokeGroup.add(m);
    }
    this.smokePool.forEach((m, idx) => {
      const sc = state.smokeClouds[idx];
      if (!sc) {
        m.visible = false;
        return;
      }
      m.visible = true;
      const r = worldLen(sc.radius);
      m.position.set(worldLen(sc.x), 1.35, 0.3);
      m.scale.set(r, r * 0.65, r * 0.7);
      m.rotation.y += dt * 0.6;
      (m.material as THREE.MeshStandardMaterial).opacity = Math.min(0.48, sc.remaining * 0.14);
    });

    // Rain InstancedMesh
    this.rainInstanced.visible = storm > 0.08;
    if (this.rainInstanced.visible) {
      const camTX = worldLen(camXWorld);
      const count = Math.floor(520 * Math.min(1, storm));
      this.rainInstanced.count = count;
      for (let i = 0; i < count; i++) {
        const s = this.rainSeeds[i];
        s.y -= s.speed * dt;
        s.x -= s.speed * 0.22 * dt;
        if (s.y < -1) {
          s.y += 24;
          s.x = camTX - 4 + (Math.random() - 0.5) * 60;
        }
        // Keep outdoor rain outside shelter interior (or above roof)
        const wx = s.x / WORLD_SCALE_INV;
        this.dummy.position.set(s.x, s.y, s.z);
        this.dummy.rotation.set(0, 0, -0.21);
        const insideCutout = wx > 0 && s.y < 3.85;
        this.dummy.scale.set(insideCutout ? 0 : 1, insideCutout ? 0 : s.len, insideCutout ? 0 : 1);
        this.dummy.updateMatrix();
        this.rainInstanced.setMatrixAt(i, this.dummy.matrix);
      }
      this.rainInstanced.instanceMatrix.needsUpdate = true;
    }

    // Snow InstancedMesh
    this.snowInstanced.visible = blizzard > 0.08;
    if (this.snowInstanced.visible) {
      const camTX = worldLen(camXWorld);
      const count = Math.floor(420 * Math.min(1, blizzard));
      this.snowInstanced.count = count;
      for (let i = 0; i < count; i++) {
        const s = this.snowSeeds[i];
        s.y -= s.speed * dt;
        s.x += (Math.sin(state.elapsedTime * 1.8 + s.sway) * 1.1 - 1.4) * dt;
        if (s.y < 0) {
          s.y += 23;
          s.x = camTX - 4 + (Math.random() - 0.5) * 62;
        }
        const wx = s.x / WORLD_SCALE_INV;
        const insideCutout = wx > 0 && s.y < 3.85;
        this.dummy.position.set(s.x, s.y, s.z);
        this.dummy.rotation.set(state.elapsedTime + s.sway, state.elapsedTime * 0.7, 0);
        const sc = insideCutout ? 0 : s.size;
        this.dummy.scale.set(sc, sc, sc);
        this.dummy.updateMatrix();
        this.snowInstanced.setMatrixAt(i, this.dummy.matrix);
      }
      this.snowInstanced.instanceMatrix.needsUpdate = true;
    }

    // Forked Lightning Bolt & Flash
    if (flash > 0.14) {
      const strikeId = Math.round(strikeWorldX * 10);
      if (strikeId !== this.lastBoltSeed) {
        this.lastBoltSeed = strikeId;
        this.rebuildLightningBolt(strikeWorldX);
      }
      this.lightningGroup.visible = true;
      this.lightningMat.opacity = Math.min(1, flash * 1.15);
      this.lightningLight.intensity = flash * 140;
    } else {
      this.lightningGroup.visible = false;
      this.lightningLight.intensity = 0;
    }
  }
}

const WORLD_SCALE_INV = 0.02;
