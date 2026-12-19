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
    expect(a.shelter.slots).toHaveLength(20);
    expect(a.resources.scrap).toBeGreaterThanOrEqual(500);
    expect(a.resources.food).toBeGreaterThanOrEqual(20);
    expect(a.resources.electronics).toBeGreaterThanOrEqual(100);
    expect(a.resources.core).toBeGreaterThanOrEqual(40);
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

    // Partial/corrupted version-1 payload with missing nested fields or invalid phaseDuration must fail safely
    const partial = JSON.stringify({
      version: SAVE_VERSION,
      phaseDuration: 0,
      player: {},
      shelter: { slots: [] },
      tech: {},
      resources: {},
      lootNodes: [],
    });
    expect(deserializeState(partial)).toBeNull();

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
