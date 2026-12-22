import * as THREE from 'three';

export interface VfxTexturePack {
  smokeCloud: THREE.DataTexture;
  hotSpark: THREE.DataTexture;
  muzzleStar: THREE.DataTexture;
  bloodSplatter: THREE.DataTexture;
  softGlow: THREE.DataTexture;
  dispose: () => void;
}

// Fast deterministic value noise for procedural Node- & Browser-safe DataTextures
function hash2(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smoothNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, seed);
  const b = hash2(ix + 1, iy, seed);
  const c = hash2(ix, iy + 1, seed);
  const d = hash2(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number, seed: number, octaves = 4): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    val += amp * smoothNoise(x * freq, y * freq, seed + i * 31);
    freq *= 2.02;
    amp *= 0.5;
  }
  return val;
}

function makeDataTexture(size: number, fillFn: (u: number, v: number) => [number, number, number, number]): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const [r, g, b, a] = fillFn(u, v);
      const o = (y * size + x) * 4;
      data[o] = Math.max(0, Math.min(255, Math.round(r * 255)));
      data[o + 1] = Math.max(0, Math.min(255, Math.round(g * 255)));
      data[o + 2] = Math.max(0, Math.min(255, Math.round(b * 255)));
      data[o + 3] = Math.max(0, Math.min(255, Math.round(a * 255)));
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates high-definition procedural soft VFX textures (pure DataTexture — works in WebGL2 & headless Node).
 */
export function createVfxTexturePack(): VfxTexturePack {
  // 1. Billowy multi-octave FBM smoke/steam cloud with soft radial falloff
  const smokeCloud = makeDataTexture(128, (u, v) => {
    const dx = u - 0.5;
    const dy = v - 0.5;
    const dist = Math.hypot(dx, dy) * 2;
    if (dist >= 1) return [1, 1, 1, 0];
    const radial = Math.pow(1 - dist, 1.55);
    const cloud = fbm(u * 5.2, v * 5.2, 17, 4);
    const detail = fbm(u * 10.5 + 3.1, v * 10.5 - 1.7, 41, 3);
    const alpha = Math.max(0, Math.min(1, radial * (0.42 + cloud * 0.78 + detail * 0.25)));
    const shade = 0.78 + cloud * 0.22;
    return [shade, shade, shade, alpha];
  });

  // 2. White-hot directional spark streak for StretchedBillBoard sparks
  const hotSpark = makeDataTexture(64, (u, v) => {
    const dx = (u - 0.5) * 2;
    const dy = (v - 0.5) * 2;
    const dist = Math.hypot(dx * 1.45, dy * 0.92);
    const core = Math.exp(-dist * dist * 6.5);
    const halo = Math.exp(-dist * dist * 2.1) * 0.55;
    const intensity = Math.min(1, core + halo);
    return [1, 0.97, 0.9, intensity];
  });

  // 3. Ballistic jagged muzzle star burst
  const muzzleStar = makeDataTexture(128, (u, v) => {
    const dx = (u - 0.5) * 2;
    const dy = (v - 0.5) * 2;
    const r = Math.hypot(dx, dy);
    if (r >= 1) return [1, 1, 1, 0];
    const ang = Math.atan2(dy, dx);
    const rays =
      0.55 +
      0.45 * Math.pow(Math.abs(Math.cos(ang * 3.0)), 3.2) +
      0.32 * Math.pow(Math.abs(Math.sin(ang * 5.0 + 0.6)), 4.5);
    const noise = fbm(u * 8, v * 8, 93, 3);
    const core = Math.exp(-r * r * 11.0);
    const flame = Math.max(0, 1 - r / Math.max(0.25, rays * (0.72 + noise * 0.35)));
    const alpha = Math.min(1, core + Math.pow(flame, 1.45) * 0.95);
    return [1, 0.94 + core * 0.06, 0.78 + core * 0.22, alpha];
  });

  // 4. Organic splatter + mist droplet for blood / acid hits
  const bloodSplatter = makeDataTexture(96, (u, v) => {
    const dx = (u - 0.5) * 2;
    const dy = (v - 0.5) * 2;
    const r = Math.hypot(dx, dy);
    if (r >= 1) return [1, 1, 1, 0];
    const n = fbm(u * 7.4, v * 7.4, 211, 4);
    const blob = Math.max(0, 1 - r * (1.05 + (0.5 - n) * 0.85));
    const crisp = Math.min(1, Math.pow(blob, 0.75) * 1.15);
    return [1, 1, 1, crisp];
  });

  // 5. Smooth Gaussian soft glow orb
  const softGlow = makeDataTexture(64, (u, v) => {
    const dx = (u - 0.5) * 2;
    const dy = (v - 0.5) * 2;
    const d2 = dx * dx + dy * dy;
    const g = Math.exp(-d2 * 4.2);
    return [1, 1, 1, d2 >= 1 ? 0 : g];
  });

  return {
    smokeCloud,
    hotSpark,
    muzzleStar,
    bloodSplatter,
    softGlow,
    dispose: () => {
      smokeCloud.dispose();
      hotSpark.dispose();
      muzzleStar.dispose();
      bloodSplatter.dispose();
      softGlow.dispose();
    },
  };
}

// ---------------------------------------------------------------------------
// Custom GLSL Shader 1: Multi-Filament Fractal Electric Arc & Lightning Ribbon
// (Inspired by LinearAbiltyCastingThreeJS Storm Lance & crackling arcs)
// ---------------------------------------------------------------------------
const ELECTRIC_ARC_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const ELECTRIC_ARC_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uColorCore;
uniform vec3 uColorGlow;
uniform float uIntensity;
uniform float uOpacity;
uniform float uSeed;
varying vec2 vUv;

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

float noise1d(float x) {
  float i = floor(x);
  float f = fract(x);
  float u = f * f * (3.0 - 2.0 * f);
  return mix(hash11(i), hash11(i + 1.0), u);
}

float fbm1d(float x) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * (noise1d(x) * 2.0 - 1.0);
    x *= 2.15;
    a *= 0.5;
  }
  return v;
}

void main() {
  // Taper jitter to 0 at both endpoints so arcs stay pinned to electrodes/sky/ground
  float endPin = sin(clamp(vUv.x, 0.0, 1.0) * 3.14159265);
  float stepTime = floor(uTime * 22.0) * 1.37 + uSeed * 19.1;

  // Primary jagged plasma bolt
  float disp1 = fbm1d(vUv.x * 7.5 + stepTime) * 0.34 * endPin;
  float d1 = abs(vUv.y - 0.5 - disp1);

  // Secondary dancing micro-filament
  float disp2 = fbm1d(vUv.x * 13.0 - stepTime * 1.45 + 7.3) * 0.42 * endPin;
  float d2 = abs(vUv.y - 0.5 - disp2);

  float core1 = exp(-d1 * 34.0);
  float glow1 = exp(-d1 * 6.5) * 0.9;
  float core2 = exp(-d2 * 44.0) * 0.72;
  float glow2 = exp(-d2 * 9.5) * 0.45;

  // Traveling high-voltage surge pulse along the arc
  float surge = 0.75 + 0.55 * sin(vUv.x * 14.0 - uTime * 24.0 + uSeed * 6.28);
  float flicker = 0.8 + 0.25 * hash11(floor(uTime * 36.0) + uSeed);

  float coreSum = (core1 + core2) * surge;
  float glowSum = (glow1 + glow2) * surge;

  vec3 col = (uColorGlow * glowSum + uColorCore * coreSum * 1.9) * uIntensity * flicker;
  float alpha = clamp((glowSum * 0.85 + coreSum) * uOpacity * smoothstep(0.0, 0.04, endPin), 0.0, 1.0);
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

export function createElectricArcMaterial(options?: {
  coreHex?: number;
  glowHex?: number;
  intensity?: number;
  seed?: number;
}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: ELECTRIC_ARC_VERT,
    fragmentShader: ELECTRIC_ARC_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uColorCore: { value: new THREE.Color(options?.coreHex ?? 0xe0f2fe) },
      uColorGlow: { value: new THREE.Color(options?.glowHex ?? 0x38bdf8) },
      uIntensity: { value: options?.intensity ?? 1.85 },
      uOpacity: { value: 1.0 },
      uSeed: { value: options?.seed ?? 1.0 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

// ---------------------------------------------------------------------------
// Custom GLSL Shader 2: Volumetric Plasma / Laser Beam with Helical Energy Core
// (Inspired by LinearAbiltyCastingThreeJS Nova Beam)
// ---------------------------------------------------------------------------
const PLASMA_BEAM_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vViewDir;
void main() {
  vUv = uv;
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  vNormal = normalize(normalMatrix * normal);
  vViewDir = normalize(-mvPos.xyz);
  gl_Position = projectionMatrix * mvPos;
}
`;

const PLASMA_BEAM_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uColorCore;
uniform vec3 uColorOuter;
uniform float uOpacity;
uniform float uSpeed;
uniform float uIntensity;
varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vViewDir;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2d(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

void main() {
  // Cylindrical Fresnel makes center white-hot and silhouettes soft volumetric plasma
  float ndotv = abs(dot(normalize(vNormal), normalize(vViewDir)));
  float core = pow(ndotv, 2.2);
  float edgeGlow = pow(ndotv, 0.75);

  // Dual counter-rotating helical energy ribbons flowing along beam length (vUv.y)
  float helixA = sin(vUv.y * 22.0 - uTime * uSpeed + vUv.x * 6.28318 * 2.0) * 0.5 + 0.5;
  float helixB = sin(vUv.y * 14.0 - uTime * (uSpeed * 0.65) - vUv.x * 6.28318 * 3.0) * 0.5 + 0.5;
  float plasmaNoise = noise2d(vec2(vUv.x * 6.0, vUv.y * 9.0 - uTime * uSpeed * 0.45));

  float energyBand = pow(helixA, 2.5) * 0.75 + pow(helixB, 3.0) * 0.5 + plasmaNoise * 0.45;
  float endFade = smoothstep(0.0, 0.05, vUv.y) * smoothstep(1.0, 0.95, vUv.y);

  vec3 col = mix(uColorOuter, uColorCore, clamp(core * 1.15 + helixA * 0.25, 0.0, 1.0));
  col *= (0.95 + energyBand * 0.95) * uIntensity;

  float alpha = clamp((edgeGlow * 0.82 + core * 0.55) * (0.65 + energyBand * 0.35) * uOpacity * endFade, 0.0, 1.0);
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

export function createPlasmaBeamMaterial(options?: {
  coreHex?: number;
  outerHex?: number;
  speed?: number;
  intensity?: number;
}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: PLASMA_BEAM_VERT,
    fragmentShader: PLASMA_BEAM_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uColorCore: { value: new THREE.Color(options?.coreHex ?? 0xffffff) },
      uColorOuter: { value: new THREE.Color(options?.outerHex ?? 0x38bdf8) },
      uOpacity: { value: 0.95 },
      uSpeed: { value: options?.speed ?? 18.0 },
      uIntensity: { value: options?.intensity ?? 1.85 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

// ---------------------------------------------------------------------------
// Custom GLSL Shader 3: Turbulent Plasma Shockwave Ring (EMP / Sonic / Railgun / Boss Kill)
// ---------------------------------------------------------------------------
const SHOCKWAVE_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SHOCKWAVE_FRAG = /* glsl */ `
uniform float uTime;
uniform float uProgress;
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vUv;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

void main() {
  vec2 centered = (vUv - 0.5) * 2.0;
  float r = length(centered);
  if (r > 1.0) discard;

  float ang = atan(centered.y, centered.x);
  float ripple = 0.03 * sin(ang * 12.0 + uTime * 16.0) + 0.02 * cos(ang * 7.0 - uTime * 11.0);
  float ringRadius = clamp(0.18 + uProgress * 0.78, 0.15, 0.96);
  float dist = abs(r - ringRadius + ripple);

  float sharpRing = exp(-dist * 32.0);
  float softHalo = exp(-dist * 9.5) * 0.65;
  float innerWave = exp(-abs(r - ringRadius * 0.72) * 22.0) * 0.35;

  float fade = (1.0 - uProgress) * (1.0 - uProgress * 0.35);
  vec3 col = mix(uColor, vec3(1.0), sharpRing * 0.75) * (1.45 + sharpRing * 1.2);
  float alpha = clamp((sharpRing + softHalo + innerWave) * fade * uOpacity, 0.0, 1.0);
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

export function createShockwaveRingMaterial(colorHex = 0x38bdf8): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: SHOCKWAVE_VERT,
    fragmentShader: SHOCKWAVE_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: 1.0 },
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

// ---------------------------------------------------------------------------
// Custom GLSL Shader 4: Glowing Ground Scorch / Blast Crater Decal
// (For Orbital Strike [O], Cloud-to-Ground Lightning, Boss Death & Heavy Explosions)
// ---------------------------------------------------------------------------
const SCORCH_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SCORCH_FRAG = /* glsl */ `
uniform float uTime;
uniform float uLifeRatio;
uniform vec3 uEmberColor;
varying vec2 vUv;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 19.19);
  return fract(p.x * p.y);
}

float noise2d(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

void main() {
  vec2 c = (vUv - 0.5) * 2.0;
  float r = length(c);
  if (r > 1.0) discard;

  float ang = atan(c.y, c.x);
  float cracks = noise2d(vec2(ang * 3.5, r * 7.0)) * 0.65 + noise2d(c * 6.5) * 0.35;
  float charMask = smoothstep(1.0, 0.22, r + (cracks - 0.5) * 0.35);

  // Hot glowing cracks cooling down with uLifeRatio (1 -> 0)
  float heat = clamp(uLifeRatio * 1.25, 0.0, 1.0);
  float pulse = 0.8 + 0.2 * sin(uTime * 7.0 + cracks * 8.0);
  float emberMask = smoothstep(0.62, 0.86, cracks) * smoothstep(0.85, 0.1, r) * heat * pulse;

  vec3 soot = vec3(0.03, 0.035, 0.045);
  vec3 col = soot + uEmberColor * emberMask * 2.4;
  float alpha = clamp(charMask * 0.82 * smoothstep(0.0, 0.25, uLifeRatio), 0.0, 0.92);
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

export function createGroundScorchMaterial(emberHex = 0xf97316): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: SCORCH_VERT,
    fragmentShader: SCORCH_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uLifeRatio: { value: 1.0 },
      uEmberColor: { value: new THREE.Color(emberHex) },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}
