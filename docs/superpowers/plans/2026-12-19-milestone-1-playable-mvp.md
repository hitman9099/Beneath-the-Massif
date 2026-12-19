# 《重生智脑：深山堡垒》Milestone 1 Playable MVP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a complete, playable, browser-verified Milestone 1 vertical slice of《重生智脑：深山堡垒》(2.5D side-view one-shot cutaway shelter + timed extraction loop + Brain 3-line tech tree + B1/B2 rooms + 4-tier zombie combat + dual-bus Web Audio lowpass muffle + asset manifest ready for Milestone 2 RTX 3090 `godogen_assets` swap).

**Architecture:** Single serializable `GameState` acts as the sole source of truth driven by deterministic pure simulation/shelter/combat modules (`src/core/`, `src/systems/`), rendered on a DPR-aware fullscreen 2.5D `<canvas>` (`src/render/worldRenderer.ts`) with a non-destructive tactical DOM HUD (`src/render/hud.ts`) and a dual-bus Web Audio engine (`src/audio/soundEngine.ts`). All external media resolves via `src/assets/manifest.ts` with automatic procedural/synth fallback so Milestone 1 builds and plays smoothly prior to Milestone 2 asset generation.

**Tech Stack:** Vite (`vanilla-ts`), TypeScript, Vitest, HTML5 Canvas 2D, Web Audio API, vanilla HTML/CSS.

**Spec:** `d:\PROJECTS\AI\GAMES\GAME1\mountain-fortress\docs\superpowers\specs\2026-12-19-mountain-fortress-mvp-design.md`

---

## Global Constraints

- Project root: `d:\PROJECTS\AI\GAMES\GAME1\mountain-fortress\` (separate standalone git repo; do not touch `d:\PROJECTS\AI\GAMES\GAME1\opengame\`).
- Stack: Vite + vanilla TypeScript, zero UI frameworks (no React/Vue/Svelte). Dev server binds `server: { host: true, port: 5173 }`.
- World coordinates (`1 m ≈ 60 px`, surface `y = 0`): exterior `x ∈ [-2400, 0]` (`near -800..0`, `blocks -1600..-800`, `hazard -2400..-1600`, trap slots `x = -120, -60`), outer blast gate `x = 0`, turret `x = 90`, disinfection airlock `x = 180`, internal isolation gate `x = 360`, elevator shaft `x ∈ [420, 500]` (center `460`), monitor wall `x = 620`, Brain console `x = 800`, cot `x = 980`; `0F` `y ∈ [-180, 0]`, `B1` `y ∈ [20, 200]` (`4` slots `x = 150, 310, 650, 890`), `B2` `y ∈ [220, 400]` (`4` slots `x = 150, 310, 650, 890`).
- Camera zoom: mouse wheel smooth zoom within `[0.55, 1.35]`, default `1.0`.
- Timing: Day 1 prep `60s` (free of survival upkeep, skippable); Windows: Day 1 `210s`, Days 2–4 `180s`, Day 5+ `150s`; Closed Phases: default `120s`, Day 3 `135s`, Day 5+ `150s`; `8x` fast-forward auto-interrupts if outer gate HP `< 40%`, blackout triggers, or `<= 15s` remain before next Window.
- Frame clamp & persistence: wall-clock `dt` clamped to `<= 0.05s`; versioned `localStorage` autosave (`SAVE_VERSION = 1`); URL flags `?new`, `?seed=N`, `?capture=1` (`window.__stepFrame(dt)` disables `rAF`).
- Non-destructive DOM HUD: update targeted nodes/text/styles incrementally; never overwrite scrolling log or active interactive modal/input containers with full `innerHTML` replacement on every frame.
- Dual-bus audio: `AudioContext.resume()` on first user gesture; External Bus `BiquadFilterNode(lowpass)` ramps over `0.45s` between `18000 Hz / gain 1.0` (gate open or `x < 0`), `320 Hz / gain 0.42` (gate closed & `0F`), and `150 Hz / gain 0.20` (gate closed & `B1`/`B2`).
- Anti-soft-lock rewind: all deaths (Window or Closed Phase) rewind to same-day `Window_Start` snapshot, retain solidified tech/rooms/storage, wipe unbanked `bag`, floor `water >= 2` and `food >= 2`, and attach 1-day `神经震荡` Debuff.
- Isolation gate pierce: ONLY Tier-4 `穿甲脉冲步枪` penetrates a closed Isolation Gate (`x = 360`); lower-tier projectiles and all zombies are blocked by a closed Isolation Gate.
- B1/B2 rooms: duplicate rooms allowed, demolish/replace refunds 50% `scrap` & `electronics`, per-room ON/OFF switches shed power/ventilation load; `发电机组` (`+60W`) consumes no ongoing fuel once built.

## Review Focus

1. **Background tab / huge `dt` spike**: Passing `dt = 60` into `stepSimulation` must clamp simulation delta to `<= 0.05s` so timers do not skip phases and zombies do not teleport across the map → pinned in **Task 2**.
2. **Corrupted or outdated `localStorage` payload**: Malformed JSON or mismatched `SAVE_VERSION` in `localStorage` must discard cleanly and return a fresh `GameState` without throwing → pinned in **Task 1**.
3. **Closed-Phase Night 3/5 death rewind with `0` food & `0` water**: Must rewind to `Window_Start` (not dusk/Closed Phase), clear `bag`, enforce `water >= 2` and `food >= 2`, and apply `neuralShockDays = 1` → pinned in **Task 2**.
4. **Power overload, battery buffer drain, and B2 slot recovery**: Overload must drain `batteryWh` before triggering `blackout`, and toggling a room OFF or demolishing a duplicate B2 room (with 50% refund) must immediately clear `blackout` → pinned in **Task 3**.
5. **Closed Isolation Gate (`x = 360`) selective pierce**: Tier-1/2/3 bullets and all zombies must stop at `x = 360`, while Tier-4 `穿甲脉冲步枪` projectiles pass through to damage breached zombies in `[0, 360]` → pinned in **Task 4**.

---

## File Structure

| File | Single Responsibility |
|---|---|
| `package.json`, `tsconfig.json`, `vite.config.ts` | Standalone Vite + TS + Vitest setup, `server: { host: true, port: 5173 }` |
| `src/core/types.ts` | All domain types (`GameState`, `PlayerState`, `ShelterState`, `TechState`, `Zombie`, `Projectile`, `InputState`) |
| `src/core/constants.ts` | Exact spec coordinates, timings, weapon/skill/blueprint/module/room/zombie tables, `SAVE_VERSION` |
| `src/core/rng.ts` | Seeded Mulberry32 deterministic PRNG operating on `state.rngState` |
| `src/core/state.ts` | Initial state factory, snapshot capture/restore, versioned `localStorage` persistence & URL flag parsing |
| `src/core/simulation.ts` | `clampDt`, shelter power/vent/net-day metrics, phase transitions, continuous Closed-Phase economy, death rewind, Day 5+ & victory logic |
| `src/systems/shelter.ts` | Brain 3-line unlocks, B1/B2 excavation, room build/demolish/toggle, workshop crafting, gate & trap repair, exterior looting, elevator movement |
| `src/systems/combat.ts` | Weapons `1`–`4`, `Space` melee shove, `Q` smoke grenade, turret auto-fire, trap damage, 4-tier zombie AI & wave spawning |
| `src/audio/soundEngine.ts` | Dual-bus Web Audio mixer (External lowpass filter + Shelter hum/hydro bus), gesture unlock, procedural fallback synth + `.ogg` playback |
| `src/assets/manifest.ts` | Unified Milestone 2 image/audio manifest & async loader with graceful `null` procedural fallback |
| `src/render/worldRenderer.ts` | DPR-aware 2.5D cutaway canvas renderer, parallax ruins, 0F/B1/B2 cross-section, dynamic lights, particles, smooth zoom/camera |
| `src/render/hud.ts` | Non-destructive tactical DOM HUD (top phase bar, security monitor panel, survivor bar, Brain/Workshop/Build/Victory modals) |
| `src/input/inputController.ts` | Keyboard (`WASD`/`Shift`/`E`/`R`/`Q`/`Space`/`1-4`), mouse aim/shoot, wheel zoom, `?capture=1` decoupling |
| `index.html`, `src/style.css`, `src/main.ts` | App shell, dark industrial-tactical styles, fixed-step/rAF main loop wiring, `window.__stepFrame` hook, autosave |
| `README.md` | Controls, dev/test commands, and Milestone 2 Asset Manifest table |
| `tests/*.test.ts` | Unit & integration tests covering state persistence, simulation, shelter economy/tech, combat/isolation gate, and audio mix math |

---

### Task 1: Project Scaffolding, Core Types, Constants, Seeded RNG & Versioned Persistence

**Files:**
- Create: `d:\PROJECTS\AI\GAMES\GAME1\mountain-fortress\package.json`
- Create: `d:\PROJECTS\AI\GAMES\GAME1\mountain-fortress\tsconfig.json`
- Create: `d:\PROJECTS\AI\GAMES\GAME1\mountain-fortress\vite.config.ts`
- Create: `d:\PROJECTS\AI\GAMES\GAME1\mountain-fortress\src\core\types.ts`
- Create: `d:\PROJECTS\AI\GAMES\GAME1\mountain-fortress\src\core\constants.ts`
- Create: `d:\PROJECTS\AI\GAMES\GAME1\mountain-fortress\src\core\rng.ts`
- Create: `d:\PROJECTS\AI\GAMES\GAME1\mountain-fortress\src\core\state.ts`
- Test: `d:\PROJECTS\AI\GAMES\GAME1\mountain-fortress\tests\state.test.ts`

**Interfaces:**
- Produces `src/core/types.ts`: `FloorId`, `Phase`, `ModalId`, `ResourceKey`, `Resources`, `WeaponId`, `SkillId`, `BlueprintId`, `ModuleId`, `B1RoomType`, `B2RoomType`, `RoomType`, `RoomSlot`, `ZombieTier`, `Zombie`, `Projectile`, `LootNode`, `TrapSlot`, `SmokeCloud`, `PlayerState`, `ShelterState`, `TechState`, `VictoryStats`, `ActionResult`, `ShelterMetrics`, `CombatEvents`, `GameState`, `InputState`
- Produces `src/core/constants.ts`: `SAVE_VERSION`, `STORAGE_KEY`, `WORLD`, `TIMING`, `WEAPONS`, `SKILLS`, `BLUEPRINTS`, `MODULES`, `ROOMS`, `ZOMBIE_TYPES`
- Produces `src/core/rng.ts`: `nextRandom(state: { rngState: number }): number`, `randRange(state: { rngState: number }, min: number, max: number): number`, `randInt(state: { rngState: number }, min: number, max: number): number`
- Produces `src/core/state.ts`: `createInitialState(seed?: number): GameState`, `captureWindowSnapshot(state: GameState): string`, `serializeState(state: GameState): string`, `deserializeState(raw: string): GameState | null`, `loadOrCreateState(storage: Pick<Storage, 'getItem' | 'removeItem'>, search: string): GameState`, `saveState(storage: Pick<Storage, 'setItem'>, state: GameState): void`

- [ ] **Step 1: Initialize standalone repo & tooling config**

Initialize `git init` inside `d:\PROJECTS\AI\GAMES\GAME1\mountain-fortress\`, create `package.json` (`vite`, `typescript`, `vitest`, `jsdom` or `happy-dom` in `devDependencies`; scripts `dev`, `build`, `preview`, `test`), `tsconfig.json` (`strict: true`, `target: "ES2022"`, `moduleResolution: "bundler"`), and `vite.config.ts` (`server: { host: true, port: 5173 }`). Install dependencies with `npm install`.

- [ ] **Step 2: Write the failing test (`tests/state.test.ts`)**

```ts
import { describe, expect, it, vi } from 'vitest';
import { createInitialState, deserializeState, loadOrCreateState, serializeState } from '../src/core/state';
import { SAVE_VERSION, STORAGE_KEY, WORLD } from '../src/core/constants';
import { nextRandom } from '../src/core/rng';

describe('state & persistence', () => {
  it('initializes Day 1 prep state with spec coordinates and deterministic seed', () => {
    const a = createInitialState(42);
    const b = createInitialState(42);
    expect(a.version).toBe(SAVE_VERSION);
    expect(a.day).toBe(1);
    expect(a.phase).toBe('prep');
    expect(a.player.x).toBe(WORLD.BRAIN_X);
    expect(a.player.floor).toBe('0F');
    expect(a.shelter.slots).toHaveLength(8);
    expect(nextRandom(a)).toBe(nextRandom(b));
  });

  it('round-trips valid saves and discards corrupted or version-mismatched payloads', () => {
    const s = createInitialState(7);
    s.day = 3;
    const raw = serializeState(s);
    expect(deserializeState(raw)?.day).toBe(3);

    expect(deserializeState('{bad json')).toBeNull();
    const oldSave = JSON.stringify({ ...s, version: SAVE_VERSION + 99 });
    expect(deserializeState(oldSave)).toBeNull();

    const store = new Map<string, string>([[STORAGE_KEY, '{bad json']]);
    const loaded = loadOrCreateState(
      { getItem: (k) => store.get(k) ?? null, removeItem: vi.fn((k) => store.delete(k)) },
      '?seed=123',
    );
    expect(loaded.seed).toBe(123);
    expect(loaded.day).toBe(1);
  });

  it('starts clean when ?new flag is present', () => {
    const existing = serializeState({ ...createInitialState(1), day: 4 });
    const store = new Map<string, string>([[STORAGE_KEY, existing]]);
    const removeItem = vi.fn((k: string) => { store.delete(k); });
    const loaded = loadOrCreateState(
      { getItem: (k) => store.get(k) ?? null, removeItem },
      '?new&seed=99',
    );
    expect(loaded.day).toBe(1);
    expect(loaded.seed).toBe(99);
    expect(removeItem).toHaveBeenCalledWith(STORAGE_KEY);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run tests/state.test.ts`
Expected: FAIL with module resolution error (`Cannot find module '../src/core/state'`).

- [ ] **Step 4: Implement `src/core/types.ts`, `src/core/constants.ts`, `src/core/rng.ts`, and `src/core/state.ts`**

- `types.ts`: Define exact interfaces matching `Interfaces` above (`ModalId = 'brain' | 'build' | 'workshop' | 'victory' | null`, `GameState.activeModal: ModalId`, `GameState.activeBuildSlotId: string | null`, `GameState.logs` stores bounded `{ id: number; time: string; level: 'info' | 'warn' | 'alert'; text: string }[]`).
- `constants.ts`: Pin all exact spec coordinates (`EXTERIOR_MIN_X = -2400`, `OUTER_GATE_X = 0`, `TURRET_X = 90`, `AIRLOCK_X = 180`, `ISOLATION_GATE_X = 360`, `ELEVATOR_MIN_X = 420`, `ELEVATOR_MAX_X = 500`, `ELEVATOR_CENTER_X = 460`, `MONITOR_X = 620`, `BRAIN_X = 800`, `COT_X = 980`, `SHELTER_MAX_X = 1200`, `SLOT_XS = [150, 310, 650, 890]`), timings, weapon stats, Brain costs/effects, room power/vent/output specs, and 4-tier zombie stats.
- `rng.ts`: Mulberry32 advancing `state.rngState` purely.
- `state.ts`: `createInitialState` builds `0F` fixed layout, `B1`/`B2` 4 slots each (`B1-1..4`, `B2-1..4`), exterior loot nodes across `near`/`blocks`/`hazard`, starter resources (`food: 4, water: 4, scrap: 24, electronics: 4, core: 0, rarePart: 0, gold: 20, ammo: 36`), starter pistol equipped (`mag.pistol = 12`), `outerGateHp = 300`, `isolationGateHp = 450`. `deserializeState` guards JSON parse, `version === SAVE_VERSION`, and required keys.

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run tests/state.test.ts`
Expected: PASS (3/3 tests).

- [ ] **Step 6: Commit**

```bash
git add package.json tsconfig.json vite.config.ts src/core/ tests/state.test.ts
git commit -m "feat: scaffold project and core state/persistence modules"
```

---

### Task 2: Phase State Machine, Continuous Economy, Power/Vent/Blackout, Death Rewind & Victory

**Files:**
- Create: `d:\PROJECTS\AI\GAMES\GAME1\mountain-fortress\src\core\simulation.ts`
- Test: `d:\PROJECTS\AI\GAMES\GAME1\mountain-fortress\tests\simulation.test.ts`

**Interfaces:**
- Consumes: `src/core/types.ts`, `src/core/constants.ts`, `src/core/state.ts` (`captureWindowSnapshot`)
- Produces `src/core/simulation.ts`:
  - `clampDt(rawDt: number): number`
  - `computeShelterMetrics(state: GameState): ShelterMetrics`
  - `bankBagLoot(state: GameState): boolean`
  - `triggerDeathRewind(state: GameState, reason: string): void`
  - `startWindowPhase(state: GameState): void`
  - `enterClosedPhase(state: GameState): void`
  - `toggleFastForward(state: GameState, active?: boolean): boolean`
  - `stepSimulation(state: GameState, rawDt: number, input: InputState): void`

- [ ] **Step 1: Write the failing test (`tests/simulation.test.ts`)**

```ts
import { describe, expect, it } from 'vitest';
import { createInitialState } from '../src/core/state';
import {
  bankBagLoot,
  clampDt,
  computeShelterMetrics,
  enterClosedPhase,
  startWindowPhase,
  stepSimulation,
  toggleFastForward,
  triggerDeathRewind,
} from '../src/core/simulation';
import type { InputState } from '../src/core/types';

const idleInput: InputState = {
  left: false, right: false, up: false, down: false, sprint: false,
  interact: false, fire: false, reload: false, shove: false, smoke: false,
  aimX: 0, aimY: 0,
};

describe('simulation phase, economy & rewind', () => {
  it('clamps background-tab dt spikes to <= 0.05s', () => {
    expect(clampDt(60)).toBe(0.05);
    expect(clampDt(-1)).toBe(0);
    const s = createInitialState(1);
    const before = s.phaseTimer;
    stepSimulation(s, 60, idleInput);
    expect(before - s.phaseTimer).toBeCloseTo(0.05, 4);
  });

  it('skips Day 1 prep with zero survival upkeep and enters Window 1 with snapshot', () => {
    const s = createInitialState(1);
    const initWater = s.resources.water;
    const initFood = s.resources.food;
    startWindowPhase(s);
    expect(s.phase).toBe('window');
    expect(s.phaseTimer).toBe(210);
    expect(s.shelter.outerGateOpen).toBe(true);
    expect(s.resources.water).toBe(initWater);
    expect(s.resources.food).toBe(initFood);
    expect(s.windowStartSnapshot).not.toBe('');
  });

  it('ticks continuous economy during Closed Phase (8x fast-forward) and pauses production on blackout', () => {
    const s = createInitialState(2);
    s.tech.modules.b1_excavation = true;
    s.tech.modules.b2_excavation = true;
    s.shelter.unlockedFloors.B1 = true;
    s.shelter.unlockedFloors.B2 = true;
    s.shelter.slots.find((x) => x.id === 'B1-1')!.room = 'water_purifier'; // +3 water/day, 15W
    s.shelter.slots.find((x) => x.id === 'B2-1')!.room = 'hydroponics';    // +4 food, -1 water/day, 25W
    s.shelter.slots.find((x) => x.id === 'B2-2')!.room = 'generator';      // +60W (total 90W)
    enterClosedPhase(s);
    toggleFastForward(s, true);
    // 15s real time * 8x = 120s (auto-interrupts fast-forward at <=15s remaining, then finishes at 1x)
    const foodBefore = s.resources.food;
    for (let i = 0; i < 600; i++) stepSimulation(s, 0.05, idleInput);
    const m = computeShelterMetrics(s);
    expect(m.waterNetPerDay).toBe(0); // +3 purifier -1 hydro -2 survivor = 0
    expect(m.foodNetPerDay).toBe(2);  // +4 hydro -2 survivor = +2
    expect(s.resources.food).toBeCloseTo(foodBefore + 2, 1);
    expect(s.shelter.blackout).toBe(false);

    // During blackout, powered production rooms pause while survivor consumption still ticks
    const sBlackout = createInitialState(22);
    sBlackout.shelter.slots.find((x) => x.id === 'B2-1')!.room = 'hydroponics'; // 25W
    sBlackout.shelter.slots.find((x) => x.id === 'B2-2')!.room = 'hydroponics'; // +25W = 50W > 30W
    sBlackout.shelter.batteryWh = 0;
    enterClosedPhase(sBlackout);
    const f0 = sBlackout.resources.food;
    for (let i = 0; i < 200; i++) stepSimulation(sBlackout, 0.05, idleInput);
    expect(sBlackout.shelter.blackout).toBe(true);
    expect(sBlackout.resources.food).toBeLessThan(f0);
  });

  it('rewinds Closed-Phase death to same-day Window_Start, wipes bag, floors food/water >= 2, and adds neuralShockDays', () => {
    const s = createInitialState(3);
    s.day = 3;
    s.resources.water = 0;
    s.resources.food = 0;
    startWindowPhase(s);
    s.bag.core = 5;
    enterClosedPhase(s);
    triggerDeathRewind(s, 'night_breach');
    expect(s.phase).toBe('window');
    expect(s.day).toBe(3);
    expect(s.bag.core).toBe(0);
    expect(s.resources.water).toBeGreaterThanOrEqual(2);
    expect(s.resources.food).toBeGreaterThanOrEqual(2);
    expect(s.player.neuralShockDays).toBe(1);
  });

  it('handles timeout inside (auto-slam to closed) vs outside (locked_out) and checks Day 5 victory', () => {
    const inside = createInitialState(4);
    startWindowPhase(inside);
    inside.bag.scrap = 10;
    inside.player.x = 150;
    bankBagLoot(inside);
    expect(inside.bag.scrap).toBe(0);
    inside.phaseTimer = 0.02;
    stepSimulation(inside, 0.05, idleInput);
    expect(inside.phase).toBe('closed');
    expect(inside.shelter.outerGateOpen).toBe(false);

    const outside = createInitialState(5);
    startWindowPhase(outside);
    outside.player.x = -500;
    outside.phaseTimer = 0.02;
    stepSimulation(outside, 0.05, idleInput);
    expect(outside.phase).toBe('locked_out');
    expect(outside.shelter.outerGateOpen).toBe(false);

    const champ = createInitialState(6);
    champ.day = 5;
    champ.tech.modules.mountain_vein = true;
    champ.tech.modules.b1_excavation = true;
    champ.tech.modules.b2_excavation = true;
    champ.shelter.slots.find((x) => x.id === 'B1-1')!.room = 'water_purifier';
    champ.shelter.slots.find((x) => x.id === 'B2-1')!.room = 'hydroponics';
    champ.shelter.slots.find((x) => x.id === 'B2-2')!.room = 'generator';
    enterClosedPhase(champ);
    champ.phaseTimer = 0.02;
    stepSimulation(champ, 0.05, idleInput);
    expect(champ.victory.achieved).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/simulation.test.ts`
Expected: FAIL (`Cannot find module '../src/core/simulation'`).

- [ ] **Step 3: Implement `src/core/simulation.ts`**

- Implement `clampDt` (`Math.max(0, Math.min(0.05, rawDt))`), `computeShelterMetrics` (sums active rooms' power/vent/water/food production minus survivor upkeep and `0F` turret draw when built), `bankBagLoot` (transfers all `bag` keys to `resources` clamped by `storageCapMultiplier` when `player.x > 0`), `startWindowPhase` (increments `day += 1` only when transitioning from `'closed'`, leaving Day 1 `'prep'` at `day = 1`; opens `outerGateOpen = true`; resets exterior loot nodes; captures `windowStartSnapshot`), `enterClosedPhase` (closes outer gate, sets Closed duration `120/135/150`, sets Day 3/5 `hordeWarning`), `toggleFastForward` (only allowed in `prep`/`closed`), `triggerDeathRewind` (restores `windowStartSnapshot`, merges solidified `tech` & `shelter.slots` & `resources` while enforcing `water >= 2, food >= 2`, wipes `bag`, sets `neuralShockDays = 1`), and `stepSimulation` (handles `8x` fast-forward auto-interrupt on `outerGateHp < 40%` / `blackout` / `<= 15s`, continuous economy integration during `closed`, battery drain on overload → blackout, ventilation stress, and Day 5+ victory/endless progression).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/simulation.test.ts`
Expected: PASS (5/5 tests).

- [ ] **Step 5: Commit**

```bash
git add src/core/simulation.ts tests/simulation.test.ts
git commit -m "feat: implement phase state machine, continuous economy, and rewind"
```

---

### Task 3: Shelter Tech Tree, B1/B2 Room Construction, Workshop, Gates, Elevator & Looting

**Files:**
- Create: `d:\PROJECTS\AI\GAMES\GAME1\mountain-fortress\src\systems\shelter.ts`
- Test: `d:\PROJECTS\AI\GAMES\GAME1\mountain-fortress\tests\shelter.test.ts`

**Interfaces:**
- Consumes: `src/core/types.ts`, `src/core/constants.ts`, `src/core/simulation.ts` (`computeShelterMetrics`, `enterClosedPhase`, `bankBagLoot`)
- Produces `src/systems/shelter.ts`:
  - `unlockSkill(state: GameState, id: SkillId): ActionResult`
  - `unlockBlueprint(state: GameState, id: BlueprintId): ActionResult`
  - `unlockModule(state: GameState, id: ModuleId): ActionResult`
  - `excavateFloor(state: GameState, floor: 'B1' | 'B2'): ActionResult`
  - `buildRoom(state: GameState, slotId: string, room: RoomType): ActionResult`
  - `demolishRoom(state: GameState, slotId: string): ActionResult`
  - `toggleRoomEnabled(state: GameState, slotId: string): ActionResult`
  - `craftWeapon(state: GameState, weapon: BlueprintId): ActionResult`
  - `craftSupplies(state: GameState, kind: 'ammo' | 'smoke' | 'barricade' | 'wire_trap' | 'electronics', trapSlotId?: string): ActionResult`
  - `buildTurret(state: GameState): ActionResult`
  - `restAtCot(state: GameState, startFastForward?: boolean): ActionResult`
  - `repairStructure(state: GameState, target: 'outer' | 'isolation' | string): ActionResult`
  - `toggleOuterGate(state: GameState): ActionResult`
  - `toggleIsolationGate(state: GameState): ActionResult`
  - `commitWindowEarly(state: GameState): ActionResult`
  - `stepPlayerMovementAndLooting(state: GameState, dt: number, input: InputState): void`

- [ ] **Step 1: Write the failing test (`tests/shelter.test.ts`)**

```ts
import { describe, expect, it } from 'vitest';
import { createInitialState } from '../src/core/state';
import { startWindowPhase } from '../src/core/simulation';
import {
  buildRoom,
  commitWindowEarly,
  craftWeapon,
  demolishRoom,
  excavateFloor,
  stepPlayerMovementAndLooting,
  toggleIsolationGate,
  toggleOuterGate,
  toggleRoomEnabled,
  unlockBlueprint,
  unlockModule,
  unlockSkill,
} from '../src/systems/shelter';

describe('shelter tech, B1/B2 rooms, gates & elevator', () => {
  it('blocks Brain unlocks when player is outside (x < 0) and succeeds at 0F shelter', () => {
    const s = createInitialState(1);
    s.resources.scrap = 50;
    s.resources.core = 5;
    s.player.x = -200;
    expect(unlockSkill(s, 'stamina').ok).toBe(false);
    s.player.x = 800;
    expect(unlockSkill(s, 'stamina').ok).toBe(true);
    expect(s.player.maxStamina).toBeGreaterThan(100);
  });

  it('supports duplicate B2 rooms, power overload battery drain, ON/OFF shed, and 50% demolish refund without soft-lock', () => {
    const s = createInitialState(2);
    s.resources.scrap = 200;
    s.resources.electronics = 50;
    unlockModule(s, 'b2_excavation');
    excavateFloor(s, 'B2');

    // Fill all 4 B2 slots including duplicate hydroponics (2x 25W = 50W > 30W base capacity -> overload)
    expect(buildRoom(s, 'B2-1', 'hydroponics').ok).toBe(true);
    expect(buildRoom(s, 'B2-2', 'hydroponics').ok).toBe(true);
    expect(buildRoom(s, 'B2-3', 'mushroom').ok).toBe(true);
    expect(buildRoom(s, 'B2-4', 'air_filter').ok).toBe(true);
    s.shelter.batteryWh = 0;
    s.shelter.blackout = true;

    // Toggle one hydroponics OFF -> load drops from 60W (25+25+10) to 35W; toggle both OFF -> 10W <= 30W -> blackout clears!
    expect(toggleRoomEnabled(s, 'B2-1').ok).toBe(true);
    expect(toggleRoomEnabled(s, 'B2-2').ok).toBe(true);
    expect(s.shelter.blackout).toBe(false);

    // Demolish B2-3 refunds 50% scrap & electronics and frees slot for generator
    const scrapBefore = s.resources.scrap;
    expect(demolishRoom(s, 'B2-3').ok).toBe(true);
    expect(s.resources.scrap).toBeGreaterThan(scrapBefore);
    expect(buildRoom(s, 'B2-3', 'generator').ok).toBe(true);
  });

  it('gates weapon crafting on blueprint + B1 workshop, handles multi-trip outer gate & elevator floor transition', () => {
    const s = createInitialState(3);
    s.resources.scrap = 200;
    s.resources.electronics = 40;
    s.resources.rarePart = 10;
    s.resources.gold = 200;

    expect(unlockBlueprint(s, 'crossbow').ok).toBe(true);
    expect(craftWeapon(s, 'crossbow').ok).toBe(false); // No B1 workshop yet
    unlockModule(s, 'b1_excavation');
    excavateFloor(s, 'B1');
    buildRoom(s, 'B1-1', 'workshop');
    expect(craftWeapon(s, 'crossbow').ok).toBe(true);

    startWindowPhase(s);
    s.player.x = 20;
    expect(toggleOuterGate(s).ok).toBe(true);
    expect(s.shelter.outerGateOpen).toBe(false);
    expect(toggleOuterGate(s).ok).toBe(true);
    expect(s.shelter.outerGateOpen).toBe(true);
    commitWindowEarly(s);
    expect(s.phase).toBe('closed');

    // Elevator moves 0F -> B1 inside x in [420, 500]
    s.player.x = 460;
    s.player.floor = '0F';
    stepPlayerMovementAndLooting(s, 0.05, {
      left: false, right: false, up: false, down: true, sprint: false,
      interact: false, fire: false, reload: false, shove: false, smoke: false, aimX: 0, aimY: 0,
    });
    for (let i = 0; i < 25; i++) {
      stepPlayerMovementAndLooting(s, 0.05, {
        left: false, right: false, up: false, down: false, sprint: false,
        interact: false, fire: false, reload: false, shove: false, smoke: false, aimX: 0, aimY: 0,
      });
    }
    expect(s.player.floor).toBe('B1');

    unlockModule(s, 'turret_isolation');
    expect(toggleIsolationGate(s).ok).toBe(true);
    expect(s.shelter.isolationGateOpen).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/shelter.test.ts`
Expected: FAIL (`Cannot find module '../src/systems/shelter'`).

- [ ] **Step 3: Implement `src/systems/shelter.ts`**

- Guard Brain & Workshop actions on `player.x >= 0` (Brain requires inside shelter; Workshop crafting/discount requires active `workshop` room on `B1`).
- Implement B1/B2 excavation, duplicate-safe room building, 50% refund demolish, and per-room `enabled` toggling (recomputing `shelter.blackout` immediately when load drops `<= powerCapacity`).
- Implement `buildTurret` (builds `0F` turret at `x = 90` once `turret_isolation` module is unlocked), `restAtCot` (recovers stamina, lowers stress, optionally starts `8x` fast-forward), `craftSupplies` (`ammo`/`barricade`/`wire_trap` require `workshop` or basic scrap recipe; `electronics` conversion requires active `scrap_sorter` on `B1`; `smoke` consumes `2 scrap` once `smoke` skill is unlocked), `toggleOuterGate` (allowed in `window` when `player.x >= 0`, or re-close/open during window), `commitWindowEarly` (transitions `window` with closed outer gate straight into `closed`), `toggleIsolationGate` (requires `turret_isolation` module), `repairStructure` (respects `workshop` 30% discount; repairing breached outer gate restores it during `window`/`prep`), and `stepPlayerMovementAndLooting` (horizontal acceleration/sprint, outer/isolation gate collision barriers, airlock disinfection trigger at `x ≈ 180` reducing stress once per window trip, 1.0s smooth elevator shaft travel locked horizontally in `[420, 500]`, and 1.5s hold-`E` exterior loot channeling into `bag`).

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/shelter.test.ts`
Expected: PASS (3/3 tests).

- [ ] **Step 5: Commit**

```bash
git add src/systems/shelter.ts tests/shelter.test.ts
git commit -m "feat: add Brain tech tree, B1/B2 rooms, gates, elevator, and looting"
```

---

### Task 4: Weapons (1–4 + Space + Q Smoke), Isolation Gate Pierce, Turrets/Traps & 4-Tier Zombie AI

**Files:**
- Create: `d:\PROJECTS\AI\GAMES\GAME1\mountain-fortress\src\systems\combat.ts`
- Test: `d:\PROJECTS\AI\GAMES\GAME1\mountain-fortress\tests\combat.test.ts`

**Interfaces:**
- Consumes: `src/core/types.ts`, `src/core/constants.ts`, `src/core/rng.ts`, `src/core/simulation.ts` (`triggerDeathRewind`)
- Produces `src/systems/combat.ts`:
  - `firePlayerWeapon(state: GameState): boolean`
  - `reloadPlayerWeapon(state: GameState): boolean`
  - `triggerMeleeShove(state: GameState): boolean`
  - `throwSmokeGrenade(state: GameState): boolean`
  - `stepCombat(state: GameState, dt: number, input: InputState): CombatEvents` (`{ firedWeapon: WeaponId | null; gateBanged: boolean; gateBreached: boolean; turretFired: boolean }`)

- [ ] **Step 1: Write the failing test (`tests/combat.test.ts`)**

```ts
import { describe, expect, it } from 'vitest';
import { createInitialState } from '../src/core/state';
import { enterClosedPhase } from '../src/core/simulation';
import { firePlayerWeapon, stepCombat, throwSmokeGrenade, triggerMeleeShove } from '../src/systems/combat';
import type { InputState } from '../src/core/types';

const noInput: InputState = {
  left: false, right: false, up: false, down: false, sprint: false,
  interact: false, fire: false, reload: false, shove: false, smoke: false,
  aimX: 100, aimY: -40,
};

describe('combat, isolation gate pierce & 4-tier zombie AI', () => {
  it('blocks Tier-1/2/3 bullets and zombies at closed Isolation Gate while allowing Tier-4 pulse rifle through', () => {
    const s = createInitialState(10);
    enterClosedPhase(s);
    s.shelter.outerGateOpen = false;
    s.shelter.outerGateBreached = true;
    s.shelter.outerGateHp = 0;
    s.tech.modules.turret_isolation = true;
    s.shelter.isolationGateOpen = false;
    s.player.x = 600;
    s.player.floor = '0F';

    // Spawn breached zombie inside buffer [0, 360]
    s.zombies.push({
      id: 1, tier: 'armored', x: 240, y: 0, vx: 0,
      hp: 100, maxHp: 100, speed: 55, damage: 15, attackCd: 0, corroding: false, stunnedUntil: 0,
    });

    // Zombies cannot cross x = 360
    for (let i = 0; i < 40; i++) stepCombat(s, 0.05, noInput);
    expect(s.zombies[0].x).toBeLessThanOrEqual(360);

    // Pistol blocked by closed Isolation Gate
    s.player.weapon = 'pistol';
    s.player.mag.pistol = 12;
    expect(firePlayerWeapon(s)).toBe(true);
    for (let i = 0; i < 20; i++) stepCombat(s, 0.05, noInput);
    expect(s.zombies[0].hp).toBe(100);

    // Tier-4 Pulse Rifle fires through closed Isolation Gate viewport and damages armored zombie
    s.tech.craftedWeapons.pulse = true;
    s.player.weapon = 'pulse';
    s.player.mag.pulse = 20;
    expect(firePlayerWeapon(s)).toBe(true);
    for (let i = 0; i < 20; i++) stepCombat(s, 0.05, noInput);
    expect(s.zombies[0].hp).toBeLessThan(100);
  });

  it('handles Space melee shove knockback, Q smoke stealth suppression, and 0F turret auto-fire', () => {
    const s = createInitialState(11);
    s.player.x = -200;
    s.zombies.push({
      id: 2, tier: 'runner', x: -165, y: 0, vx: 0,
      hp: 40, maxHp: 40, speed: 150, damage: 12, attackCd: 0, corroding: false, stunnedUntil: 0,
    });

    expect(triggerMeleeShove(s)).toBe(true);
    expect(s.zombies[0].x).toBeGreaterThan(-165);

    s.tech.skills.smoke = true;
    s.player.smokeCount = 1;
    expect(throwSmokeGrenade(s)).toBe(true);
    expect(s.smokeClouds).toHaveLength(1);
    expect(s.player.smokeCount).toBe(0);

    // Turret fires when powered and ammo > 0
    s.tech.modules.turret_isolation = true;
    s.shelter.turretBuilt = true;
    s.resources.ammo = 10;
    s.zombies[0].x = -120;
    const ev = stepCombat(s, 0.05, noInput);
    expect(ev.turretFired || s.resources.ammo < 10).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/combat.test.ts`
Expected: FAIL (`Cannot find module '../src/systems/combat'`).

- [ ] **Step 3: Implement `src/systems/combat.ts`**

- Implement `firePlayerWeapon` (applies stress scatter when `stress > 60`, checks `mag`, decrements mag, spawns projectile with `pierceArmor` and `pierceIsolation = (weapon === 'pulse')`; crossbow kill refunds `1 ammo` 40% of the time), `reloadPlayerWeapon` (`fast_reload` reduces duration by 35%), `triggerMeleeShove` (knocks back zombies within 75px + `heavy_shove` bonus), `throwSmokeGrenade` (requires `smoke` skill & `smokeCount > 0`, spawns 5s `SmokeCloud`).
- Implement `stepCombat`: wave spawning (`window` sparse by zone `near`/`blocks`/`hazard`, `closed` sieges scaling by Day 1–5+ and `hordeWarning`), 4-tier zombie AI (`white`, `green`, `runner`, `armored`/`acid` applying corrosion DOT to outer defenses), trap damage/slowdown at `x = -120/-60`, `0F` turret auto-aim at `[-480, 80]` consuming `1 ammo` when `!shelter.blackout`, projectile collision (respecting outer gate and `pierceIsolation` at `x = 360`), and loot drops (`core`, `rarePart`, `scrap`, `gold`, `ammo`, `food`, `water`) directly into `bag` outside or `resources` inside. Trigger `triggerDeathRewind` if `player.hp <= 0`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/combat.test.ts`
Expected: PASS (2/2 tests).

- [ ] **Step 5: Commit**

```bash
git add src/systems/combat.ts tests/combat.test.ts
git commit -m "feat: add 4-tier combat, isolation gate pierce, turrets, and zombie AI"
```

---

### Task 5: Dual-Bus Web Audio Engine & Asset Manifest with Graceful Fallback

**Files:**
- Create: `d:\PROJECTS\AI\GAMES\GAME1\mountain-fortress\src\assets\manifest.ts`
- Create: `d:\PROJECTS\AI\GAMES\GAME1\mountain-fortress\src\audio\soundEngine.ts`
- Test: `d:\PROJECTS\AI\GAMES\GAME1\mountain-fortress\tests\soundEngine.test.ts`

**Interfaces:**
- Consumes: `src/core/types.ts`
- Produces `src/assets/manifest.ts`: `AssetManifestEntry`, `ASSET_MANIFEST`, `AssetRegistry` (`preloadAll(): Promise<void>`, `getImage(id: string): HTMLImageElement | null`, `getAudio(id: string): AudioBuffer | null`)
- Produces `src/audio/soundEngine.ts`: `computeAudioMixParams(outerGateOpen: boolean, playerFloor: FloorId, playerX: number, blackout: boolean)`, `SoundEngine` (`unlock(): void`, `updateMix(state: GameState): void`, `playSfx(id: string): void`, `setMuted(muted: boolean): void`)

- [ ] **Step 1: Write the failing test (`tests/soundEngine.test.ts`)**

```ts
import { describe, expect, it } from 'vitest';
import { computeAudioMixParams } from '../src/audio/soundEngine';
import { ASSET_MANIFEST } from '../src/assets/manifest';

describe('dual-bus audio mix & asset manifest', () => {
  it('computes exact spec lowpass cutoff & gains across outside, 0F closed, B1/B2 closed, and blackout', () => {
    expect(computeAudioMixParams(true, '0F', -300, false)).toEqual({
      cutoffHz: 18000, externalGain: 1.0, shelterGain: 0.15, hydroGain: 0.0,
    });
    expect(computeAudioMixParams(false, '0F', 500, false)).toEqual({
      cutoffHz: 320, externalGain: 0.42, shelterGain: 0.55, hydroGain: 0.25,
    });
    expect(computeAudioMixParams(false, 'B2', 500, false)).toEqual({
      cutoffHz: 150, externalGain: 0.2, shelterGain: 0.85, hydroGain: 0.85,
    });
    expect(computeAudioMixParams(false, 'B2', 500, true).shelterGain).toBe(0);
  });

  it('registers Milestone 2 sprite & sfx manifest entries cleanly', () => {
    const ids = new Set(ASSET_MANIFEST.map((e) => e.id));
    expect(ids.has('sfx_gate_slam')).toBe(true);
    expect(ids.has('sfx_horde_loop')).toBe(true);
    expect(ids.has('sprite_player')).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/soundEngine.test.ts`
Expected: FAIL (`Cannot find module '../src/audio/soundEngine'`).

- [ ] **Step 3: Implement `src/assets/manifest.ts` and `src/audio/soundEngine.ts`**

- `manifest.ts`: Declare all Milestone 2 sprite and `.ogg` entries mapped to `./assets/...` with `?url` or public relative URLs; `AssetRegistry.preloadAll()` uses `Promise.allSettled` so missing files resolve safely to `null`.
- `soundEngine.ts`: Implement `computeAudioMixParams` matching exact spec cutoffs (`18000 / 320 / 150 Hz`) and gains (`1.0 / 0.42 / 0.20`); build Web Audio graph (`externalGain` through `BiquadFilterNode(lowpass)`, `shelterGain`, `hydroGain` → `masterGain` → `ctx.destination`) using `linearRampToValueAtTime(..., now + 0.45)`. Use decoded `AudioBuffer` from `AssetRegistry` if present, otherwise synthesize realistic filtered noise loops (wind/horde rumble, 60Hz/120Hz generator hum, flowing hydroponics noise) and procedural one-shots (heavy metallic gate slam, door bang, gunshots, blackout alarm). Guard `AudioContext` creation behind user gesture `unlock()`.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/soundEngine.test.ts`
Expected: PASS (2/2 tests).

- [ ] **Step 5: Commit**

```bash
git add src/assets/manifest.ts src/audio/soundEngine.ts tests/soundEngine.test.ts
git commit -m "feat: implement dual-bus Web Audio mixer and graceful asset manifest"
```

---

### Task 6: 2.5D Cutaway Canvas World Renderer & Dynamic Lighting

**Files:**
- Create: `d:\PROJECTS\AI\GAMES\GAME1\mountain-fortress\src\render\worldRenderer.ts`

**Interfaces:**
- Consumes: `src/core/types.ts`, `src/core/constants.ts`, `src/assets/manifest.ts` (`AssetRegistry`), `src/core/simulation.ts` (`computeShelterMetrics`)
- Produces `src/render/worldRenderer.ts`: `WorldRenderer` (`constructor(canvas: HTMLCanvasElement, assets: AssetRegistry)`, `resize(): void`, `adjustZoom(delta: number): void`, `getZoom(): number`, `screenToWorld(clientX: number, clientY: number): { x: number; y: number }`, `render(state: GameState, dt: number): void`)

- [ ] **Step 1: Implement `WorldRenderer` in `src/render/worldRenderer.ts`**

- Manage DPR-aware full-viewport canvas sizing and smooth camera follow + clamped scroll wheel zoom (`[0.55, 1.35]`, default `1.0`).
- Render continuous one-shot 2.5D cross-section:
  - **Exterior (`x ∈ [-2400, 0]`)**: Parallax gloomy ruins sky/cityscape, zone markers (`近郊废墟` / `废墟街区` / `高危污染区`), lootable storefront silhouettes with `E` progress bars, wrecked car covers, exterior traps (`barricade`/`wire_trap`).
  - **Shelter (`x ∈ [0, 1200]`)**: Animated hydraulic outer blast gate at `x = 0` (with overhead status beacon + cracks when damaged/breached), `0F` turret & disinfection airlock mist (`x = 180`), internal Isolation Gate (`x = 360`) with armor-piercing firing slit, vertical elevator cab (`x = 460`) spanning `0F/B1/B2`, Brain console (`x = 800`), monitor wall (`x = 620`), cot (`x = 980`); `B1`/`B2` excavated vs unexcavated rock layers, distinct room interiors (`hydroponics` warm green glow, `generator` pulsing coils, `workshop` sparks, `water_purifier` cyan tank).
  - **Entities & Lighting**: Use `assets.getImage(...)` when loaded, else high-contrast stylized 2.5D silhouettes for player (weapon + aim arm + flashlight cone outside), 4-tier zombies (tier badges + weak-point target ring if `weak_point` skill unlocked), projectiles, smoke clouds, and ambient darkness overlay (dark/foggy outside, cool tactical light on `0F`, warm cozy amber/green on `B1`/`B2`, flashing dark-red emergency lighting during `blackout`).

- [ ] **Step 2: Verify TypeScript compilation**

Run: `npx tsc --noEmit`
Expected: PASS (exit code 0, zero type errors).

- [ ] **Step 3: Commit**

```bash
git add src/render/worldRenderer.ts
git commit -m "feat: add 2.5D cutaway canvas renderer and dynamic lighting"
```

---

### Task 7: Tactical Terminal DOM HUD, Interactive Modals & Input Controller

**Files:**
- Create: `d:\PROJECTS\AI\GAMES\GAME1\mountain-fortress\index.html`
- Create: `d:\PROJECTS\AI\GAMES\GAME1\mountain-fortress\src\style.css`
- Create: `d:\PROJECTS\AI\GAMES\GAME1\mountain-fortress\src\input\inputController.ts`
- Create: `d:\PROJECTS\AI\GAMES\GAME1\mountain-fortress\src\render\hud.ts`

**Interfaces:**
- Consumes: `src/core/types.ts`, `src/core/constants.ts`, `src/core/simulation.ts`, `src/systems/shelter.ts`, `src/render/worldRenderer.ts`
- Produces `src/input/inputController.ts`: `InputController` (`constructor(canvas: HTMLCanvasElement, renderer: WorldRenderer, onFirstGesture: () => void, onQuickKey: (key: string) => void)`, `readInput(state: GameState): InputState`, `destroy(): void`)
- Produces `src/render/hud.ts`: `HudCallbacks`, `HudManager` (`constructor(callbacks: HudCallbacks)`, `render(state: GameState): void`)

- [ ] **Step 1: Create `index.html` and `src/style.css`**

Build clean DOM structure with fixed HUD slots (`#top-bar`, `#security-monitor`, `#survivor-panel`, `#event-log`, `#interaction-prompt`, `#modal-overlay`, `#victory-banner`) and dark industrial CRT/terminal CSS variables (`--bg-panel`, `--amber`, `--cyan`, `--danger`, `--safe`, stress vignette pulse when `stress > 60`).

- [ ] **Step 2: Implement `src/input/inputController.ts` & `src/render/hud.ts`**

- `inputController.ts`: Tracks `KeyA/D/W/S`, `Shift`, `KeyE`, `KeyR`, `KeyQ`, `Space`, `Digit1..4`, mouse move/click aim in world coordinates via `renderer.screenToWorld()`, wheel zoom, and fires `onFirstGesture` once for `SoundEngine.unlock()`. Locks player combat/move inputs while `state.activeModal !== null` so clicking UI buttons never fires weapons.
- `hud.ts`: Updates top bar (Day, Phase badge, big stopwatch timer, `8x 快进` toggle, `结束窗口` button when inside with gate closed, Mute/Zoom indicator), top-right collapsible Security Monitor (Outer Gate HP %, Isolation Gate status, Power `W / W` + `batteryWh`, Water/Food days remaining or `自给自足`, Air Quality %, Day 3/5 Horde Warning & Day 5+ Win Checklist), bottom-left Survivor stats (HP/Stamina/Stress, weapon `1-4` + ammo, `Q` smoke, Unbanked `bag` warning badge), non-destructive appending `#event-log` (only appends new `log.id` items without clearing scroll position), and click-delegated modals (`brain`, `build`, `workshop`, `victory`).

- [ ] **Step 3: Verify TypeScript compilation**

Run: `npx tsc --noEmit`
Expected: PASS (exit code 0).

- [ ] **Step 4: Commit**

```bash
git add index.html src/style.css src/input/inputController.ts src/render/hud.ts
git commit -m "feat: implement tactical DOM HUD, modals, and input controller"
```

---

### Task 8: Main Entrypoint Wiring, `?capture=1` Hook, README Asset Manifest & Live Browser Verification

**Files:**
- Create: `d:\PROJECTS\AI\GAMES\GAME1\mountain-fortress\src\main.ts`
- Create: `d:\PROJECTS\AI\GAMES\GAME1\mountain-fortress\README.md`

**Interfaces:**
- Consumes: All modules from Tasks 1–7.
- Produces `src/main.ts`: Bootstraps `AssetRegistry`, `GameState`, `WorldRenderer`, `HudManager`, `InputController`, `SoundEngine`, autosave loop (every 5s + on phase transitions), `rAF` main loop (unless `?capture=1` where `window.__stepFrame(dt: number)` steps simulation+combat+render deterministically).

- [ ] **Step 1: Implement `src/main.ts` and `README.md`**

- `main.ts`: Wire `?new` / `?seed=N` / `?capture=1`, bind `E` context actions (Brain console at `x ≈ 800`, Workshop/Build slots on `B1`/`B2`, Cot rest/fast-forward at `x ≈ 980`, Gates/Repairs at `x ≈ 0, 360, -120, -60`), update `SoundEngine.updateMix(state)` every frame, and emit audio SFX events on gunfire, gate slam, door bang, and blackout.
- `README.md`: Document controls, dev/test commands, and the Milestone 2 Asset Manifest table (`Name | Description | Size | Path | Cost`).

- [ ] **Step 2: Run full automated test suite and production build**

Run: `npx vitest run`
Expected: PASS across all test suites (`state`, `simulation`, `shelter`, `combat`, `soundEngine`) with 0 failures.

Run: `npm run build`
Expected: PASS (`dist/` bundle generated cleanly with 0 TypeScript or Vite errors).

- [ ] **Step 3: Live browser verification**

Start Vite dev server (`npm run dev` on port `5173`) and open `http://localhost:5173/?new&seed=42` in the browser subagent:
- Confirm `<canvas>` renders 0F shelter + exterior ruins with zero runtime console errors or uncaught exceptions.
- Test mouse wheel zoom (`0.55x` ↔ `1.35x`), open Brain modal at `x ≈ 800`, skip prep into Window 1 (`210s`), walk left through open outer gate into exterior ruins, fire pistol, return inside and close outer gate (`E`), verifying HUD updates and clean rendering.
- Stop the background dev server when done.

- [ ] **Step 4: Commit**

```bash
git add src/main.ts README.md
git commit -m "feat: wire game loop, capture hook, and README asset manifest"
```

---

## Next Phase (After Milestone 1 Verification)

Once Milestone 1 is verified playable in browser, a dedicated **Milestone 2** plan will set up WSL2 `godogen_assets` (`./setup.sh image sfx link` on RTX 3090), generate the sprite and `.ogg` audio files in `src/assets/`, populate `README.md`, and re-verify in browser.
