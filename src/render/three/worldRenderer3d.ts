import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { AssetRegistry } from '../../assets/manifest';
import { WORLD } from '../../core/constants';
import {
  computeDaylightState,
  getActiveRockCols,
  getActiveUndergroundFloors,
} from '../../core/simulation';
import type { GameState } from '../../core/types';
import type { WorldHitResult } from '../../systems/worldInteract';
import type { MouseScreenState, PlannerOverlayState } from '../worldRenderer';
import { BunkerScene3D } from './bunkerScene';
import { CharacterScene3D } from './characterMeshes';
import {
  CAMERA_FOV_DEG,
  raycastScreenToWorld,
  worldLen,
  zoomToCameraDistance,
} from './coords';
import { DefenseScene3D } from './defenseMeshes';
import { ExteriorScene3D } from './exteriorScene';
import { FacilityScene3D } from './facilityMeshes';
import { GlbOverrideCache, preloadAllGameModels } from './glbLoader';
import { Overlay2D } from './overlay2d';
import { PbrMaterialLibrary } from './pbrMaterials';
import { VfxSystem3D } from './vfxSystem';

export class WorldRenderer3D {
  private canvas: HTMLCanvasElement;
  private assets: AssetRegistry;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private overlay: Overlay2D;

  private mats: PbrMaterialLibrary;
  private glbCache = new GlbOverrideCache();
  private exterior: ExteriorScene3D;
  private bunker: BunkerScene3D;
  private facilities: FacilityScene3D;
  private defenses: DefenseScene3D;
  private characters: CharacterScene3D;
  private vfx: VfxSystem3D;

  private hemiLight: THREE.HemisphereLight;
  private sunLight: THREE.DirectionalLight;
  private fillLight: THREE.DirectionalLight;
  private envTarget: THREE.WebGLRenderTarget;

  private zoom: number = WORLD.ZOOM_DEFAULT;
  private targetZoom: number = WORLD.ZOOM_DEFAULT;
  private camX: number = WORLD.BRAIN_X;
  private camY = -40;
  private outerGateAnim = 1;
  private isoGateAnim = 0;
  private viewW = 1280;
  private viewH = 720;
  private webglRendererName = 'unknown';

  constructor(canvas: HTMLCanvasElement, assets: AssetRegistry) {
    this.canvas = canvas;
    this.assets = assets;

    const isCapture =
      typeof window !== 'undefined' && window.location.search.includes('capture');

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: isCapture,
    });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    // Identify GPU backend for capture / diagnostics
    try {
      const gl = this.renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        this.webglRendererName = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL));
      } else {
        this.webglRendererName = String(gl.getParameter(gl.RENDERER));
      }
    } catch {
      this.webglRendererName = 'webgl';
    }

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x060a13);
    this.scene.fog = new THREE.FogExp2(0x0b1220, 0.0055);

    this.camera = new THREE.PerspectiveCamera(CAMERA_FOV_DEG, 1280 / 720, 0.5, 280);
    this.camera.position.set(worldLen(this.camX), -worldLen(this.camY) + 1.2, 23.5);
    this.camera.lookAt(worldLen(this.camX), -worldLen(this.camY) - 0.15, 0);

    // Subtle physical IBL reflections on wet granite & steel bulkheads
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envTarget = pmrem.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envTarget.texture;
    this.scene.environmentIntensity = 0.42;
    roomEnv.dispose();
    pmrem.dispose();

    // Outdoor sky hemisphere + tracking directional shadow caster + soft cutaway fill
    this.hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x1e293b, 0.55);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xe0f2fe, 1.5);
    this.sunLight.position.set(-10, 26, 18);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.left = -28;
    this.sunLight.shadow.camera.right = 28;
    this.sunLight.shadow.camera.top = 20;
    this.sunLight.shadow.camera.bottom = -28;
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 90;
    this.sunLight.shadow.bias = -0.00045;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.fillLight = new THREE.DirectionalLight(0xbae6fd, 0.55);
    this.fillLight.position.set(16, 12, 22);
    this.scene.add(this.fillLight);

    // Compose scene sub-systems
    this.mats = new PbrMaterialLibrary();
    void preloadAllGameModels(this.glbCache);
    this.exterior = new ExteriorScene3D(this.mats, this.glbCache);
    this.bunker = new BunkerScene3D(this.mats, this.glbCache);
    this.facilities = new FacilityScene3D(this.mats, this.glbCache);
    this.defenses = new DefenseScene3D(this.mats, this.glbCache);
    this.characters = new CharacterScene3D(this.mats, this.glbCache);
    this.vfx = new VfxSystem3D(this.mats);

    this.scene.add(this.exterior.root);
    this.scene.add(this.bunker.root);
    this.scene.add(this.facilities.root);
    this.scene.add(this.defenses.root);
    this.scene.add(this.characters.root);
    this.scene.add(this.vfx.root);

    // HDR Post-processing pipeline (Render -> Selective Bloom -> Output ACES sRGB)
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(1280, 720),
      0.34,
      0.28,
      0.95,
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    const overlayEl =
      typeof document !== 'undefined'
        ? (document.getElementById('overlay-canvas') as HTMLCanvasElement | null)
        : null;
    this.overlay = new Overlay2D(overlayEl);

    this.resize();
  }

  resize(): void {
    const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    this.viewW = typeof window !== 'undefined' ? window.innerWidth || 1280 : 1280;
    this.viewH = typeof window !== 'undefined' ? window.innerHeight || 720 : 720;

    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.viewW, this.viewH, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(this.viewW, this.viewH);
    this.bloomPass.setSize(this.viewW, this.viewH);

    this.camera.aspect = this.viewW / Math.max(1, this.viewH);
    this.camera.updateProjectionMatrix();

    this.overlay.resize(this.viewW, this.viewH, dpr);
  }

  adjustZoom(delta: number): void {
    this.targetZoom = Math.max(
      WORLD.ZOOM_MIN,
      Math.min(WORLD.ZOOM_MAX, this.targetZoom + delta),
    );
  }

  getZoom(): number {
    return this.zoom;
  }

  getCameraPos(): { x: number; y: number } {
    return { x: this.camX, y: this.camY };
  }

  screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return raycastScreenToWorld(clientX, clientY, rect, this.camera);
  }

  private getDeepestFloorY(state: GameState): number {
    const floors = getActiveUndergroundFloors(state);
    for (let i = floors.length - 1; i >= 0; i--) {
      const f = floors[i];
      if (
        state.shelter.unlockedFloors[f] ||
        (state.shelter.rockGrid ?? []).some((c) => c.floor === f && c.state !== 'solid')
      ) {
        return WORLD.FLOOR_Y[f];
      }
    }
    return 0;
  }

  render(
    state: GameState,
    dt: number,
    plannerOverlay?: PlannerOverlayState,
    hoverTarget?: WorldHitResult | null,
    mouseScreen?: MouseScreenState,
  ): void {
    // Hot-upgrade PBR textures once async PNG assets finish preloading
    this.mats.syncAssets(this.assets);

    const smooth = Math.min(1, dt * 8);
    const planning = Boolean(plannerOverlay && plannerOverlay.tool !== 'none');
    const activeCols = getActiveRockCols(state);
    const minPlanZoom = activeCols >= 25 ? 0.44 : activeCols >= 20 ? 0.5 : 0.58;
    const desiredZoom = planning ? Math.min(this.targetZoom, minPlanZoom) : this.targetZoom;
    this.zoom += (desiredZoom - this.zoom) * smooth;

    const deepestY = Math.max(
      this.getDeepestFloorY(state),
      (state.shelter.deepStrataTier ?? 0) >= 2
        ? 1400
        : (state.shelter.deepStrataTier ?? 0) >= 1
          ? 1200
          : 1000,
    );
    const actualDeepest = this.getDeepestFloorY(state);
    const overviewCamY = actualDeepest <= 400 ? 95 : Math.min(620, actualDeepest * 0.44);
    const overviewBlend = planning ? 0.92 : Math.max(0, Math.min(1, (0.85 - this.zoom) / 0.35));
    const panX = planning ? plannerOverlay?.panX ?? 0 : 0;
    const panY = planning ? plannerOverlay?.panY ?? 0 : 0;

    const goalCamX = planning
      ? Math.max(
          200,
          Math.min(activeCols * WORLD.ROCK_CELL_W + 240, activeCols * WORLD.ROCK_CELL_W * 0.48 + panX),
        )
      : state.player.x * (1 - overviewBlend) + 320 * overviewBlend;
    const goalCamY = planning
      ? Math.max(80, Math.min(deepestY, deepestY * 0.42 + panY))
      : (state.player.y - 55) * (1 - overviewBlend) + overviewCamY * overviewBlend;

    this.camX += (goalCamX - this.camX) * Math.min(1, dt * 6.5);
    this.camY += (goalCamY - this.camY) * Math.min(1, dt * 6.5);

    const targetOuter = state.shelter.outerGateOpen || state.shelter.outerGateBreached ? 0 : 1;
    const targetIso = state.shelter.isolationGateOpen ? 0 : 1;
    this.outerGateAnim += (targetOuter - this.outerGateAnim) * Math.min(1, dt * 7);
    this.isoGateAnim += (targetIso - this.isoGateAnim) * Math.min(1, dt * 8);

    // Subtle combat / thunder shake
    const shakeMag = Math.min(8, (state.cameraShake ?? 0) * 14);
    const shakeX = shakeMag > 0.08 ? Math.sin(state.elapsedTime * 71) * shakeMag : 0;
    const shakeY = shakeMag > 0.08 ? Math.cos(state.elapsedTime * 59) * shakeMag * 0.7 : 0;

    const camTX = worldLen(this.camX + shakeX);
    const camTY = -worldLen(this.camY + shakeY);
    const camDist = zoomToCameraDistance(this.zoom, this.viewH, CAMERA_FOV_DEG);

    // Slight elevated 2.5D architectural perspective tilt
    const tiltRaise = 1.25;
    this.camera.position.set(camTX, camTY + tiltRaise, camDist);
    this.camera.lookAt(camTX, camTY - 0.15, 0);
    this.camera.updateMatrixWorld();

    // Update outdoor sun/moon/storm directional lighting & track shadow frustum to camera X
    const dl = computeDaylightState(state);
    const storm = state.weather?.kind === 'storm' ? state.weather.intensity : 0;
    const blizzard = state.weather?.kind === 'blizzard' ? state.weather.intensity : 0;
    const dayK = Math.max(0, Math.min(1, (dl.daylight - 0.06) / 0.88));
    const flash = state.weather?.lightningFlash ?? 0;

    this.sunLight.position.set(camTX - 12, 26, 18);
    this.sunLight.target.position.set(camTX, 0, -2);
    this.sunLight.target.updateMatrixWorld();
    this.sunLight.intensity =
      (0.32 + dayK * 1.65) * (1 - storm * 0.55 - blizzard * 0.4) + flash * 1.8;
    this.sunLight.color.setHex(dayK > 0.35 ? 0xf8fafc : 0x7dd3fc);
    this.hemiLight.intensity = 0.28 + dayK * 0.52 + flash * 0.45;
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.density = 0.0022 + storm * 0.0018 + blizzard * 0.003;
      this.scene.fog.color.setHex(blizzard > 0.4 ? 0x2a384a : 0x162235);
    }

    // Update all 3D sub-scenes
    this.exterior.update(state, dt, this.camX);
    this.bunker.update(state, dt, this.outerGateAnim, this.isoGateAnim);
    this.facilities.update(state, dt);
    this.defenses.update(state, dt);
    this.characters.update(state, dt);
    const muzzleThreePos = this.characters.getPlayerMuzzleThreePos(state);
    this.vfx.update(state, dt, muzzleThreePos);

    // Render HDR 3D scene + postprocessing Bloom/ACES
    this.composer.render();

    // Render crisp projected 2D UI annotations, tactical crosshair & planner boxes above WebGL
    this.overlay.render(
      state,
      dt,
      this.camera,
      this.viewW,
      this.viewH,
      this.zoom,
      plannerOverlay,
      hoverTarget,
      mouseScreen,
    );

    if (typeof window !== 'undefined') {
      (window as unknown as { __rendererInfo?: unknown }).__rendererInfo = {
        engine: 'three.js',
        version: THREE.REVISION,
        webglRenderer: this.webglRendererName,
        drawCalls: this.renderer.info.render.calls,
        triangles: this.renderer.info.render.triangles,
      };
    }
  }

  dispose(): void {
    this.vfx.dispose();
    this.envTarget.dispose();
    this.mats.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}
