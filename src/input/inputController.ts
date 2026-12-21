import type { GameState, InputState } from '../core/types';
import type { WorldRenderer } from '../render/worldRenderer';

export class InputController {
  private keys = new Set<string>();
  private mouseDown = false;
  private pendingFire = false;
  private mouseClientX = 0;
  private mouseClientY = 0;
  private mouseInsideCanvas = false;
  private pendingReload = false;
  private pendingShove = false;
  private pendingSmoke = false;
  private firstGestureDone = false;
  private plannerActive = false;
  private plannerDragging = false;
  private plannerHandlers: {
    onDragStart: (w: { x: number; y: number }) => void;
    onDragMove: (w: { x: number; y: number }) => void;
    onDragEnd: (w: { x: number; y: number }) => void;
    onRightClick: (w: { x: number; y: number }) => void;
  } | null = null;
  private worldInteractHandlers: {
    onWorldHover: (w: { x: number; y: number } | null) => void;
    onWorldClick: (w: { x: number; y: number }, button: 0 | 2) => boolean;
  } | null = null;

  private canvas: HTMLCanvasElement;
  private renderer: WorldRenderer;
  private onFirstGesture: () => void;
  private onQuickKey: (code: string) => void;

  private onKeyDownBound = (e: KeyboardEvent) => this.handleKeyDown(e);
  private onKeyUpBound = (e: KeyboardEvent) => this.handleKeyUp(e);
  private onMouseMoveBound = (e: MouseEvent) => {
    this.mouseClientX = e.clientX;
    this.mouseClientY = e.clientY;
    this.mouseInsideCanvas = e.target === this.canvas;
    if (this.plannerActive) {
      this.plannerHandlers?.onDragMove(this.renderer.screenToWorld(e.clientX, e.clientY));
    } else if (e.target === this.canvas) {
      this.worldInteractHandlers?.onWorldHover(this.renderer.screenToWorld(e.clientX, e.clientY));
    } else {
      this.worldInteractHandlers?.onWorldHover(null);
    }
  };
  private onMouseLeaveBound = () => {
    this.mouseInsideCanvas = false;
    this.worldInteractHandlers?.onWorldHover(null);
  };
  private onMouseDownBound = (e: MouseEvent) => {
    this.triggerGesture();
    if (e.button === 0 && e.target === this.canvas) {
      this.mouseClientX = e.clientX;
      this.mouseClientY = e.clientY;
      this.mouseInsideCanvas = true;
      const worldPt = this.renderer.screenToWorld(e.clientX, e.clientY);
      if (this.plannerActive) {
        this.plannerDragging = true;
        this.plannerHandlers?.onDragStart(worldPt);
        return;
      }
      // Left-click is strictly reserved for firing during normal gameplay (never swallowed by world hitboxes).
      this.mouseDown = true;
      this.pendingFire = true;
    }
  };
  private onMouseUpBound = (e: MouseEvent) => {
    if (e.button === 0) {
      this.mouseDown = false;
      if (this.plannerDragging) {
        this.plannerDragging = false;
        this.plannerHandlers?.onDragEnd(this.renderer.screenToWorld(e.clientX, e.clientY));
      }
    }
  };
  private onContextMenuBound = (e: MouseEvent) => {
    if (e.target === this.canvas) {
      e.preventDefault();
      const worldPt = this.renderer.screenToWorld(e.clientX, e.clientY);
      if (this.plannerActive) {
        this.plannerHandlers?.onRightClick(worldPt);
      } else {
        this.worldInteractHandlers?.onWorldClick(worldPt, 2);
      }
    }
  };
  private onWheelBound = (e: WheelEvent) => {
    if (e.target === this.canvas) {
      e.preventDefault();
      this.renderer.adjustZoom(e.deltaY < 0 ? 0.1 : -0.1);
    }
  };

  private onBlurBound = () => this.clearInputs();
  private onVisibilityChangeBound = () => {
    if (document.hidden) this.clearInputs();
  };

  constructor(
    canvas: HTMLCanvasElement,
    renderer: WorldRenderer,
    onFirstGesture: () => void,
    onQuickKey: (code: string) => void,
  ) {
    this.canvas = canvas;
    this.renderer = renderer;
    this.onFirstGesture = onFirstGesture;
    this.onQuickKey = onQuickKey;

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('mousemove', this.onMouseMoveBound);
    window.addEventListener('mousedown', this.onMouseDownBound);
    window.addEventListener('mouseup', this.onMouseUpBound);
    window.addEventListener('blur', this.onBlurBound);
    document.addEventListener('visibilitychange', this.onVisibilityChangeBound);
    canvas.addEventListener('wheel', this.onWheelBound, { passive: false });
    canvas.addEventListener('contextmenu', this.onContextMenuBound);
    canvas.addEventListener('mouseleave', this.onMouseLeaveBound);
  }

  setPlannerMode(
    active: boolean,
    handlers?: {
      onDragStart: (w: { x: number; y: number }) => void;
      onDragMove: (w: { x: number; y: number }) => void;
      onDragEnd: (w: { x: number; y: number }) => void;
      onRightClick: (w: { x: number; y: number }) => void;
    },
  ): void {
    this.plannerActive = active;
    if (handlers) this.plannerHandlers = handlers;
    if (active) {
      this.mouseDown = false;
      this.pendingFire = false;
    } else {
      this.plannerDragging = false;
    }
  }

  setWorldInteractHandlers(handlers: {
    onWorldHover: (w: { x: number; y: number } | null) => void;
    onWorldClick: (w: { x: number; y: number }, button: 0 | 2) => boolean;
  }): void {
    this.worldInteractHandlers = handlers;
  }

  private clearInputs(): void {
    this.keys.clear();
    this.mouseDown = false;
    this.pendingFire = false;
    this.pendingReload = false;
    this.pendingShove = false;
    this.pendingSmoke = false;
  }

  getMouseScreenPos(): { x: number; y: number; inside: boolean } {
    return {
      x: this.mouseClientX,
      y: this.mouseClientY,
      inside: this.mouseInsideCanvas,
    };
  }

  private triggerGesture(): void {
    if (!this.firstGestureDone) {
      this.firstGestureDone = true;
      this.onFirstGesture();
    }
  }

  private handleKeyDown(e: KeyboardEvent): void {
    this.triggerGesture();
    const activeEl = document.activeElement;
    const inTextField =
      activeEl instanceof HTMLInputElement ||
      activeEl instanceof HTMLTextAreaElement ||
      activeEl instanceof HTMLSelectElement;
    if (inTextField && e.code !== 'Escape') {
      return;
    }
    if (['Space', 'ArrowUp', 'ArrowDown', 'Tab'].includes(e.code)) {
      e.preventDefault();
    }
    this.keys.add(e.code);

    if (e.repeat) return;

    if (e.code === 'KeyR') this.pendingReload = true;
    else if (e.code === 'Space') this.pendingShove = true;
    else if (e.code === 'KeyQ') this.pendingSmoke = true;
    else if (
      e.code === 'KeyE' ||
      e.code === 'KeyB' ||
      e.code === 'KeyG' ||
      e.code === 'KeyM' ||
      e.code === 'KeyO' ||
      e.code === 'KeyP' ||
      e.code === 'KeyT' ||
      e.code === 'Tab' ||
      e.code === 'Escape' ||
      e.code === 'Digit1' ||
      e.code === 'Digit2' ||
      e.code === 'Digit3' ||
      e.code === 'Digit4' ||
      e.code === 'Digit5'
    ) {
      this.onQuickKey(e.code);
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
  }

  readInput(state: GameState): InputState {
    const fireTap = this.pendingFire;
    const reload = this.pendingReload;
    const shove = this.pendingShove;
    const smoke = this.pendingSmoke;
    this.pendingFire = false;
    this.pendingReload = false;
    this.pendingShove = false;
    this.pendingSmoke = false;

    if (state.activeModal !== null || this.plannerActive) {
      this.mouseDown = false;
      return {
        left: false,
        right: false,
        up: false,
        down: false,
        sprint: false,
        interact: false,
        fire: false,
        reload: false,
        shove: false,
        smoke: false,
        aimX: state.player.x + state.player.facing * 120,
        aimY: state.player.y - 42,
      };
    }

    const worldAim = this.renderer.screenToWorld(
      this.mouseClientX || window.innerWidth * 0.5,
      this.mouseClientY || window.innerHeight * 0.5,
    );

    return {
      left: this.keys.has('KeyA') || this.keys.has('ArrowLeft'),
      right: this.keys.has('KeyD') || this.keys.has('ArrowRight'),
      up: this.keys.has('KeyW') || this.keys.has('ArrowUp'),
      down: this.keys.has('KeyS') || this.keys.has('ArrowDown'),
      sprint: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight'),
      interact: this.keys.has('KeyE'),
      fire: this.mouseDown || fireTap,
      reload,
      shove,
      smoke,
      aimX: worldAim.x,
      aimY: worldAim.y,
    };
  }

  readPlannerPan(): { dx: number; dy: number } {
    if (!this.plannerActive) return { dx: 0, dy: 0 };
    const right = this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0;
    const left = this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0;
    const down = this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0;
    const up = this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0;
    return { dx: right - left, dy: down - up };
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('mousemove', this.onMouseMoveBound);
    window.removeEventListener('mousedown', this.onMouseDownBound);
    window.removeEventListener('mouseup', this.onMouseUpBound);
    window.removeEventListener('blur', this.onBlurBound);
    document.removeEventListener('visibilitychange', this.onVisibilityChangeBound);
    this.canvas.removeEventListener('wheel', this.onWheelBound);
    this.canvas.removeEventListener('contextmenu', this.onContextMenuBound);
    this.canvas.removeEventListener('mouseleave', this.onMouseLeaveBound);
  }
}
