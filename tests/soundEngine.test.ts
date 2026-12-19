import { describe, expect, it } from 'vitest';
import { computeAudioMixParams } from '../src/audio/soundEngine';
import { computeBgmMix } from '../src/audio/bgmComposer';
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
    // Breached outer gate opens external filter back to 18000 Hz
    expect(computeAudioMixParams(false, '0F', 500, false, true).cutoffHz).toBe(18000);
  });

  it('registers Milestone 2 sprite & sfx manifest entries cleanly', () => {
    const ids = new Set(ASSET_MANIFEST.map((e) => e.id));
    expect(ids.has('sfx_gate_slam')).toBe(true);
    expect(ids.has('sfx_horde_loop')).toBe(true);
    expect(ids.has('sfx_zombie_attack')).toBe(true);
    expect(ids.has('sfx_player_hurt')).toBe(true);
    expect(ids.has('sfx_zombie_bite')).toBe(true);
    expect(ids.has('sfx_gate_lock_safe')).toBe(true);
    expect(ids.has('sprite_player')).toBe(true);
  });

  it('switches adaptive BGM cleanly between safe warm shelter and urgent tension states', () => {
    const safeInside = computeBgmMix({
      muted: false,
      bgmMuted: false,
      phase: 'closed',
      phaseTimer: 120,
      phaseDuration: 150,
      hordeWarning: false,
      playerX: 480,
      outerGateOpen: false,
      outerGateBreached: false,
      blackout: false,
    });
    expect(safeInside.mood).toBe('safe');
    expect(safeInside.safeGain).toBeGreaterThan(0.25);
    expect(safeInside.tensionGain).toBe(0);

    const outsideLateWindow = computeBgmMix({
      muted: false,
      bgmMuted: false,
      phase: 'window',
      phaseTimer: 20,
      phaseDuration: 120,
      hordeWarning: false,
      playerX: -400,
      outerGateOpen: true,
      outerGateBreached: false,
      blackout: false,
    });
    expect(outsideLateWindow.mood).toBe('tension');
    expect(outsideLateWindow.tensionGain).toBeGreaterThan(0.25);
    expect(outsideLateWindow.safeGain).toBe(0);
    expect(outsideLateWindow.urgency).toBeGreaterThan(0.7);

    const gateOpenInside = computeBgmMix({
      muted: false,
      bgmMuted: false,
      phase: 'window',
      phaseTimer: 100,
      phaseDuration: 120,
      playerX: 300,
      outerGateOpen: true,
      outerGateBreached: false,
      blackout: false,
    });
    expect(gateOpenInside.mood).toBe('tension');
    expect(gateOpenInside.safeGain).toBe(0);

    const breached = computeBgmMix({
      muted: false,
      bgmMuted: false,
      phase: 'closed',
      phaseTimer: 80,
      phaseDuration: 150,
      playerX: 500,
      outerGateOpen: false,
      outerGateBreached: true,
      blackout: false,
    });
    expect(breached.mood).toBe('tension');
    expect(breached.urgency).toBe(1);

    const blackout = computeBgmMix({
      muted: false,
      bgmMuted: false,
      phase: 'closed',
      phaseTimer: 80,
      phaseDuration: 150,
      playerX: 500,
      outerGateOpen: false,
      outerGateBreached: false,
      blackout: true,
    });
    expect(blackout.mood).toBe('tension');
    expect(blackout.safeGain).toBe(0);

    const bgmMuted = computeBgmMix({
      muted: false,
      bgmMuted: true,
      phase: 'closed',
      phaseTimer: 120,
      phaseDuration: 150,
      playerX: 480,
      outerGateOpen: false,
      outerGateBreached: false,
      blackout: false,
    });
    expect(bgmMuted.mood).toBe('muted');
    expect(bgmMuted.safeGain).toBe(0);
    expect(bgmMuted.tensionGain).toBe(0);
  });
});
