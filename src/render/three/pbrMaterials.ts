import * as THREE from 'three';
import type { AssetRegistry } from '../../assets/manifest';

export interface SobelPbrOptions {
  bumpStrength: number;
  baseRoughness: number;
  roughnessVariance: number;
  maxSize?: number;
  repeatX?: number;
  repeatY?: number;
}

export interface PbrBufferPair {
  normalData: Uint8ClampedArray;
  roughnessData: Uint8ClampedArray;
}

/**
 * Pure Sobel 3x3 height-gradient normal + roughness synthesizer.
 * Converts RGBA pixel luminance into tangent-space RGB normals and scalar roughness texture data.
 */
export function computeSobelNormalAndRoughnessBuffers(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: Pick<SobelPbrOptions, 'bumpStrength' | 'baseRoughness' | 'roughnessVariance'>,
): PbrBufferPair {
  const total = width * height;
  const rawLuma = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    rawLuma[i] = (0.299 * rgba[o] + 0.587 * rgba[o + 1] + 0.114 * rgba[o + 2]) / 255;
  }

  // Light 3x3 pre-smooth reduces high-frequency photo grain into clean macro rock/concrete relief
  const luma = new Float32Array(total);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let acc = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const wy = ((y + dy) % height + height) % height;
        for (let dx = -1; dx <= 1; dx++) {
          const wx = ((x + dx) % width + width) % width;
          acc += rawLuma[wy * width + wx];
        }
      }
      luma[y * width + x] = acc / 9;
    }
  }

  const normalData = new Uint8ClampedArray(total * 4);
  const roughnessData = new Uint8ClampedArray(total * 4);
  const strength = options.bumpStrength;

  const sample = (x: number, y: number): number => {
    const wx = ((x % width) + width) % width;
    const wy = ((y % height) + height) % height;
    return luma[wy * width + wx];
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const c = sample(x, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dX = tr + 2 * r + br - (tl + 2 * l + bl);
      const dY = bl + 2 * b + br - (tl + 2 * t + tr);

      let nx = -dX * strength;
      let ny = -dY * strength;
      let nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * width + x) * 4;
      normalData[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      normalData[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normalData[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      normalData[idx + 3] = 255;

      // Darker crevices feel slightly rougher; exposed ridges slightly smoother/burnished
      const rough = Math.max(
        0.08,
        Math.min(0.98, options.baseRoughness + (0.5 - c) * options.roughnessVariance),
      );
      const rv = Math.round(rough * 255);
      roughnessData[idx] = rv;
      roughnessData[idx + 1] = rv;
      roughnessData[idx + 2] = rv;
      roughnessData[idx + 3] = 255;
    }
  }

  return { normalData, roughnessData };
}

export interface SynthesizedPbrTextureSet {
  map: THREE.Texture;
  normalMap: THREE.DataTexture;
  roughnessMap: THREE.DataTexture;
}

/**
 * Draw an image (capped to `maxSize`) into an offscreen 2D canvas and synthesize
 * Albedo (SRGBColorSpace) + Normal (NoColorSpace) + Roughness (NoColorSpace) maps.
 */
export function synthesizePbrMaps(
  img: HTMLImageElement,
  options: SobelPbrOptions,
): SynthesizedPbrTextureSet | null {
  if (typeof document === 'undefined') return null;
  const maxSize = options.maxSize ?? 512;
  const srcW = img.naturalWidth || img.width || 256;
  const srcH = img.naturalHeight || img.height || 256;
  const scale = Math.min(1, maxSize / Math.max(srcW, srcH));
  const w = Math.max(16, Math.round(srcW * scale));
  const h = Math.max(16, Math.round(srcH * scale));

  const cvs = document.createElement('canvas');
  cvs.width = w;
  cvs.height = h;
  const ctx = cvs.getContext('2d');
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, w, h);
  const imageData = ctx.getImageData(0, 0, w, h);

  const { normalData, roughnessData } = computeSobelNormalAndRoughnessBuffers(
    imageData.data,
    w,
    h,
    options,
  );

  const repX = options.repeatX ?? 1;
  const repY = options.repeatY ?? 1;

  const map = new THREE.CanvasTexture(cvs);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repX, repY);
  map.anisotropy = 8;
  map.needsUpdate = true;

  const normalMap = new THREE.DataTexture(normalData, w, h, THREE.RGBAFormat);
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(repX, repY);
  normalMap.anisotropy = 8;
  normalMap.needsUpdate = true;

  const roughnessMap = new THREE.DataTexture(roughnessData, w, h, THREE.RGBAFormat);
  roughnessMap.colorSpace = THREE.NoColorSpace;
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(repX, repY);
  roughnessMap.anisotropy = 8;
  roughnessMap.needsUpdate = true;

  return { map, normalMap, roughnessMap };
}

function makeHazardStripeTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const cvs = document.createElement('canvas');
  cvs.width = 128;
  cvs.height = 128;
  const ctx = cvs.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#eab308';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#18181b';
  for (let i = -128; i < 256; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 16, 0);
    ctx.lineTo(i - 112, 128);
    ctx.lineTo(i - 128, 128);
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(cvs);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 1);
  tex.needsUpdate = true;
  return tex;
}

function makeProceduralGrateTexture(): { map: THREE.CanvasTexture; normalMap: THREE.DataTexture } | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const cvs = document.createElement('canvas');
  cvs.width = size;
  cvs.height = size;
  const ctx = cvs.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#252d38';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 4;
  for (let i = 0; i <= size; i += 16) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }
  const imgData = ctx.getImageData(0, 0, size, size);
  const { normalData } = computeSobelNormalAndRoughnessBuffers(imgData.data, size, size, {
    bumpStrength: 2.8,
    baseRoughness: 0.48,
    roughnessVariance: 0.25,
  });
  const map = new THREE.CanvasTexture(cvs);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(4, 2);
  map.needsUpdate = true;

  const normalMap = new THREE.DataTexture(normalData, size, size, THREE.RGBAFormat);
  normalMap.colorSpace = THREE.NoColorSpace;
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(4, 2);
  normalMap.needsUpdate = true;
  return { map, normalMap };
}

/**
 * Shared industrial PBR material pool used across the 3D scene.
 * Starts with physically plausible base metallic/concrete parameters and hot-upgrades
 * with Sobel-synthesized Normal & Roughness maps once image assets load.
 */
export class PbrMaterialLibrary {
  readonly graniteRock: THREE.MeshStandardMaterial;
  readonly deepBasalt: THREE.MeshStandardMaterial;
  readonly bunkerConcrete: THREE.MeshStandardMaterial;
  readonly bunkerFloor: THREE.MeshStandardMaterial;
  readonly cutawayFrame: THREE.MeshStandardMaterial;
  readonly rivetedSteel: THREE.MeshStandardMaterial;
  readonly gunmetal: THREE.MeshStandardMaterial;
  readonly chromePiston: THREE.MeshStandardMaterial;
  readonly hazardYellow: THREE.MeshStandardMaterial;
  readonly wetAsphalt: THREE.MeshStandardMaterial;
  readonly soilGround: THREE.MeshStandardMaterial;
  readonly glassChamber: THREE.MeshPhysicalMaterial;
  readonly cyanHolo: THREE.MeshStandardMaterial;
  readonly amberEmissive: THREE.MeshStandardMaterial;
  readonly dangerRedEmissive: THREE.MeshStandardMaterial;
  readonly safeGreenEmissive: THREE.MeshStandardMaterial;
  readonly hydroGlow: THREE.MeshStandardMaterial;
  readonly copperCoil: THREE.MeshStandardMaterial;
  readonly woodCrate: THREE.MeshStandardMaterial;
  readonly warmFabric: THREE.MeshStandardMaterial;
  readonly mountainSurface: THREE.MeshStandardMaterial;

  private appliedImages = new Set<string>();
  private disposableTextures: THREE.Texture[] = [];
  private stormCloudTexture: THREE.Texture | null = null;

  constructor() {
    this.graniteRock = new THREE.MeshStandardMaterial({
      color: 0x5d646f,
      roughness: 0.92,
      metalness: 0.06,
    });
    this.deepBasalt = new THREE.MeshStandardMaterial({
      color: 0x3b414c,
      roughness: 0.88,
      metalness: 0.1,
    });
    this.bunkerConcrete = new THREE.MeshStandardMaterial({
      color: 0x4b5563,
      roughness: 0.85,
      metalness: 0.08,
    });

    const grate = makeProceduralGrateTexture();
    if (grate) {
      this.disposableTextures.push(grate.map, grate.normalMap);
    }
    this.bunkerFloor = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      map: grate?.map ?? null,
      normalMap: grate?.normalMap ?? null,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.52,
      metalness: 0.62,
    });

    this.cutawayFrame = new THREE.MeshStandardMaterial({
      color: 0x161c26,
      roughness: 0.78,
      metalness: 0.25,
    });
    this.rivetedSteel = new THREE.MeshStandardMaterial({
      color: 0x6e7b8b,
      roughness: 0.42,
      metalness: 0.82,
    });
    this.gunmetal = new THREE.MeshStandardMaterial({
      color: 0x262e3a,
      roughness: 0.36,
      metalness: 0.86,
    });
    this.chromePiston = new THREE.MeshStandardMaterial({
      color: 0xdbe4ee,
      roughness: 0.16,
      metalness: 0.96,
    });

    const hazardTex = makeHazardStripeTexture();
    if (hazardTex) this.disposableTextures.push(hazardTex);
    this.hazardYellow = new THREE.MeshStandardMaterial({
      color: hazardTex ? 0xffffff : 0xeab308,
      map: hazardTex,
      roughness: 0.5,
      metalness: 0.32,
    });

    this.wetAsphalt = new THREE.MeshStandardMaterial({
      color: 0x1f2630,
      roughness: 0.24,
      metalness: 0.14,
    });
    this.soilGround = new THREE.MeshStandardMaterial({
      color: 0x2b2926,
      roughness: 0.95,
      metalness: 0.03,
    });
    this.glassChamber = new THREE.MeshPhysicalMaterial({
      color: 0xa5f3fc,
      transparent: true,
      opacity: 0.34,
      roughness: 0.08,
      metalness: 0.05,
      transmission: 0.35,
      ior: 1.48,
      depthWrite: false,
    });
    this.cyanHolo = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.85,
      roughness: 0.2,
      metalness: 0.1,
    });
    this.amberEmissive = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.45,
      roughness: 0.25,
      metalness: 0.1,
    });
    this.dangerRedEmissive = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 2.1,
      roughness: 0.22,
      metalness: 0.1,
    });
    this.safeGreenEmissive = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x10b981,
      emissiveIntensity: 1.5,
      roughness: 0.25,
      metalness: 0.1,
    });
    this.hydroGlow = new THREE.MeshStandardMaterial({
      color: 0x4ade80,
      emissive: 0x22c55e,
      emissiveIntensity: 1.15,
      roughness: 0.3,
      metalness: 0.05,
    });
    this.copperCoil = new THREE.MeshStandardMaterial({
      color: 0xc26d3a,
      roughness: 0.3,
      metalness: 0.9,
    });
    this.woodCrate = new THREE.MeshStandardMaterial({
      color: 0x7c5b3b,
      roughness: 0.84,
      metalness: 0.05,
    });
    this.warmFabric = new THREE.MeshStandardMaterial({
      color: 0x9f4a3f,
      roughness: 0.92,
      metalness: 0.02,
    });
    this.mountainSurface = new THREE.MeshStandardMaterial({
      color: 0x9ca3af,
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.05,
      flatShading: false,
    });
  }

  getStormCloudTexture(): THREE.Texture | null {
    return this.stormCloudTexture;
  }

  /**
   * Poll AssetRegistry and hot-upgrade PBR materials with Sobel normal + roughness maps
   * as soon as high-res photo textures finish async preload.
   */
  syncAssets(assets: AssetRegistry): void {
    const upgradeMaterial = (
      id: string,
      mat: THREE.MeshStandardMaterial,
      opts: SobelPbrOptions,
      normalStrength = 0.55,
    ) => {
      const key = `${mat.uuid}:${id}`;
      if (this.appliedImages.has(key)) return;
      const img = assets.getImage(id);
      if (!img || img.naturalWidth === 0) return;
      this.appliedImages.add(key);

      const pbr = synthesizePbrMaps(img, opts);
      if (!pbr) return;
      this.disposableTextures.push(pbr.map, pbr.normalMap, pbr.roughnessMap);

      mat.map = pbr.map;
      mat.normalMap = pbr.normalMap;
      mat.normalScale.set(normalStrength, normalStrength);
      mat.roughnessMap = pbr.roughnessMap;
      mat.needsUpdate = true;
    };

    upgradeMaterial(
      'tex_rock_granite',
      this.graniteRock,
      { bumpStrength: 1.45, baseRoughness: 0.9, roughnessVariance: 0.14, repeatX: 1.5, repeatY: 1.5 },
      0.52,
    );
    upgradeMaterial(
      'tex_rock_deep',
      this.deepBasalt,
      { bumpStrength: 1.55, baseRoughness: 0.88, roughnessVariance: 0.14, repeatX: 1.5, repeatY: 1.5 },
      0.55,
    );
    upgradeMaterial(
      'tex_bunker_wall',
      this.bunkerConcrete,
      { bumpStrength: 1.15, baseRoughness: 0.86, roughnessVariance: 0.12, repeatX: 2.5, repeatY: 1 },
      0.46,
    );
    upgradeMaterial(
      'tex_metal_bulkhead',
      this.rivetedSteel,
      { bumpStrength: 1.35, baseRoughness: 0.48, roughnessVariance: 0.18, repeatX: 2, repeatY: 2 },
      0.55,
    );
    upgradeMaterial(
      'tex_rock_granite',
      this.mountainSurface,
      { bumpStrength: 1.4, baseRoughness: 0.88, roughnessVariance: 0.14, repeatX: 6, repeatY: 3 },
      0.55,
    );

    if (!this.appliedImages.has('bg_storm_clouds')) {
      const cloudImg = assets.getImage('bg_storm_clouds');
      if (cloudImg && cloudImg.naturalWidth > 0 && typeof document !== 'undefined') {
        this.appliedImages.add('bg_storm_clouds');
        const tex = new THREE.Texture(cloudImg);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.needsUpdate = true;
        this.disposableTextures.push(tex);
        this.stormCloudTexture = tex;
      }
    }
  }

  dispose(): void {
    const mats: THREE.Material[] = [
      this.graniteRock,
      this.deepBasalt,
      this.bunkerConcrete,
      this.bunkerFloor,
      this.cutawayFrame,
      this.rivetedSteel,
      this.gunmetal,
      this.chromePiston,
      this.hazardYellow,
      this.wetAsphalt,
      this.soilGround,
      this.glassChamber,
      this.cyanHolo,
      this.amberEmissive,
      this.dangerRedEmissive,
      this.safeGreenEmissive,
      this.hydroGlow,
      this.copperCoil,
      this.woodCrate,
      this.warmFabric,
      this.mountainSurface,
    ];
    for (const m of mats) m.dispose();
    for (const t of this.disposableTextures) t.dispose();
    this.disposableTextures = [];
  }
}
