import type { AssetRegistry } from '../assets/manifest';
import type { GameState, PlannerTool } from '../core/types';
import type { WorldHitResult } from '../systems/worldInteract';
import { WorldRenderer3D } from './three/worldRenderer3d';

export interface MouseScreenState {
  x: number;
  y: number;
  inside: boolean;
}

export interface PlannerOverlayState {
  tool: PlannerTool;
  dragStart: { x: number; y: number } | null;
  dragCur: { x: number; y: number } | null;
  hoverWorld: { x: number; y: number } | null;
  panX?: number;
  panY?: number;
}

/**
 * Primary world renderer facade delegating all 3D PBR cutaway rendering, lighting,
 * postprocessing, and projected tactical overlays to Three.js (`WorldRenderer3D`).
 */
export class WorldRenderer {
  private impl: WorldRenderer3D;

  constructor(canvas: HTMLCanvasElement, assets: AssetRegistry) {
    this.impl = new WorldRenderer3D(canvas, assets);
  }

  resize(): void {
    this.impl.resize();
  }

  adjustZoom(delta: number): void {
    this.impl.adjustZoom(delta);
  }

  getZoom(): number {
    return this.impl.getZoom();
  }

  getCameraPos(): { x: number; y: number } {
    return this.impl.getCameraPos();
  }

  screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
    return this.impl.screenToWorld(clientX, clientY);
  }

  render(
    state: GameState,
    dt: number,
    plannerOverlay?: PlannerOverlayState,
    hoverTarget?: WorldHitResult | null,
    mouseScreen?: MouseScreenState,
  ): void {
    this.impl.render(state, dt, plannerOverlay, hoverTarget, mouseScreen);
  }

  dispose(): void {
    this.impl.dispose();
  }
}
