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
    // Breached outer gate opens external filter back to 18000 Hz
    expect(computeAudioMixParams(false, '0F', 500, false, true).cutoffHz).toBe(18000);
  });

  it('registers Milestone 2 sprite & sfx manifest entries cleanly', () => {
    const ids = new Set(ASSET_MANIFEST.map((e) => e.id));
    expect(ids.has('sfx_gate_slam')).toBe(true);
    expect(ids.has('sfx_horde_loop')).toBe(true);
    expect(ids.has('sprite_player')).toBe(true);
  });
});
