import type { Phase } from '../core/types';

export interface BgmMixInput {
  muted?: boolean;
  bgmMuted?: boolean;
  phase: Phase;
  phaseTimer: number;
  phaseDuration: number;
  hordeWarning?: boolean;
  playerX: number;
  outerGateOpen: boolean;
  outerGateBreached: boolean;
  blackout: boolean;
}

export interface BgmMixState {
  mood: 'safe' | 'tension' | 'muted';
  safeGain: number;
  tensionGain: number;
  urgency: number;
}

export function computeBgmMix(input: BgmMixInput): BgmMixState {
  if (input.muted || input.bgmMuted) {
    return {
      mood: 'muted',
      safeGain: 0,
      tensionGain: 0,
      urgency: 0,
    };
  }

  const insideSealedPowered =
    input.playerX >= 0 &&
    !input.outerGateOpen &&
    !input.outerGateBreached &&
    !input.blackout;

  if (insideSealedPowered) {
    return {
      mood: 'safe',
      safeGain: 0.34,
      tensionGain: 0,
      urgency: 0,
    };
  }

  let urgency = 0.45;
  if (input.outerGateBreached || input.blackout || input.phase === 'locked_out') {
    urgency = 1;
  } else if (input.phase === 'window') {
    const progress = 1 - input.phaseTimer / Math.max(1, input.phaseDuration);
    urgency = Math.max(0.35, Math.min(1, progress));
  } else if (input.hordeWarning) {
    urgency = 0.75;
  }

  return {
    mood: 'tension',
    safeGain: 0,
    tensionGain: 0.32 + urgency * 0.06,
    urgency,
  };
}

// Warm safe shelter progression ("深山暖灯": Dm9 -> Bbmaj7 -> Fmaj7 -> C6/9, ~72 BPM)
const SAFE_CHORDS: readonly number[][] = [
  [146.83, 220.0, 261.63, 329.63],
  [116.54, 174.61, 220.0, 293.66],
  [174.61, 220.0, 261.63, 329.63],
  [130.81, 196.0, 220.0, 293.66],
];

const SAFE_ARP_PATTERN: readonly (number | null)[] = [
  0, 2, 3, null, 1, 2, 3, 1,
];

// Tension D-Phrygian ostinato ("末世倒计时", ~112 BPM)
const TENSION_SCALE: readonly number[] = [
  73.42, // D2
  77.78, // Eb2
  87.31, // F2
  98.0, // G2
  110.0, // A2
  116.54, // Bb2
  146.83, // D3
  155.56, // Eb3
];

const TENSION_PATTERN: readonly (number | null)[] = [
  0, null, 0, 1, 0, 3, 4, 1,
  0, null, 2, 1, 0, 5, 4, 1,
];

export class BgmComposer {
  private ctx: AudioContext;
  private safeBus: GainNode;
  private tensionBus: GainNode;
  private safeFilter: BiquadFilterNode;
  private tensionFilter: BiquadFilterNode;
  private droneGain: GainNode | null = null;
  private droneOscA: OscillatorNode | null = null;
  private droneOscB: OscillatorNode | null = null;
  private timerId: number | null = null;
  private nextSafeTime = 0;
  private nextTensionTime = 0;
  private safeStep = 0;
  private tensionStep = 0;
  private currentMix: BgmMixState = {
    mood: 'muted',
    safeGain: 0,
    tensionGain: 0,
    urgency: 0,
  };
  private lastMixKey = '';

  constructor(ctx: AudioContext, destination: AudioNode) {
    this.ctx = ctx;

    this.safeFilter = ctx.createBiquadFilter();
    this.safeFilter.type = 'lowpass';
    this.safeFilter.frequency.value = 960;
    this.safeFilter.Q.value = 0.5;

    this.safeBus = ctx.createGain();
    this.safeBus.gain.value = 0;
    this.safeFilter.connect(this.safeBus);
    this.safeBus.connect(destination);

    this.tensionFilter = ctx.createBiquadFilter();
    this.tensionFilter.type = 'lowpass';
    this.tensionFilter.frequency.value = 1250;
    this.tensionFilter.Q.value = 0.8;

    this.tensionBus = ctx.createGain();
    this.tensionBus.gain.value = 0;
    this.tensionFilter.connect(this.tensionBus);
    this.tensionBus.connect(destination);

    this.setupTensionDrone();
  }

  private setupTensionDrone(): void {
    const droneFilter = this.ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 185;

    this.droneGain = this.ctx.createGain();
    this.droneGain.gain.value = 0.22;

    this.droneOscA = this.ctx.createOscillator();
    this.droneOscA.type = 'sine';
    this.droneOscA.frequency.value = 36.71; // D1

    this.droneOscB = this.ctx.createOscillator();
    this.droneOscB.type = 'triangle';
    this.droneOscB.frequency.value = 55.0; // A1

    const oscBGain = this.ctx.createGain();
    oscBGain.gain.value = 0.35;

    this.droneOscA.connect(droneFilter);
    this.droneOscB.connect(oscBGain);
    oscBGain.connect(droneFilter);
    droneFilter.connect(this.droneGain);
    this.droneGain.connect(this.tensionBus);

    this.droneOscA.start();
    this.droneOscB.start();
  }

  start(): void {
    if (this.timerId !== null || typeof window === 'undefined') return;
    const now = this.ctx.currentTime + 0.05;
    this.nextSafeTime = now;
    this.nextTensionTime = now;
    this.timerId = window.setInterval(() => this.tick(), 120);
    this.tick();
  }

  update(mix: BgmMixState): void {
    this.currentMix = mix;
    const key = `${mix.mood}|${mix.safeGain.toFixed(2)}|${mix.tensionGain.toFixed(2)}|${mix.urgency.toFixed(2)}`;
    if (key === this.lastMixKey) return;
    this.lastMixKey = key;

    const now = this.ctx.currentTime;
    // ~1.2s smooth crossfade constant (~0.32s time constant hits 98% around 1.25s)
    this.safeBus.gain.setTargetAtTime(mix.safeGain, now, 0.32);
    this.tensionBus.gain.setTargetAtTime(mix.tensionGain, now, 0.32);
    this.tensionFilter.frequency.setTargetAtTime(980 + mix.urgency * 900, now, 0.35);
    if (this.droneGain) {
      this.droneGain.gain.setTargetAtTime(0.18 + mix.urgency * 0.14, now, 0.35);
    }
  }

  private tick(): void {
    const horizon = this.ctx.currentTime + 0.35;
    const now = this.ctx.currentTime;

    if (this.currentMix.safeGain <= 0.005) {
      this.nextSafeTime = Math.max(this.nextSafeTime, now);
    } else {
      const safeStepDur = 60 / 72 / 2; // eighth note at 72 BPM (~0.4167s)
      while (this.nextSafeTime < horizon) {
        this.scheduleSafeStep(this.nextSafeTime, this.safeStep, safeStepDur);
        this.nextSafeTime += safeStepDur;
        this.safeStep = (this.safeStep + 1) % 32;
      }
    }

    if (this.currentMix.tensionGain <= 0.005) {
      this.nextTensionTime = Math.max(this.nextTensionTime, now);
    } else {
      const bpm = 108 + this.currentMix.urgency * 22;
      const tensionStepDur = 60 / bpm / 2; // driving eighth note
      while (this.nextTensionTime < horizon) {
        this.scheduleTensionStep(this.nextTensionTime, this.tensionStep, tensionStepDur);
        this.nextTensionTime += tensionStepDur;
        this.tensionStep = (this.tensionStep + 1) % 16;
      }
    }
  }

  private scheduleSafeStep(time: number, step: number, stepDur: number): void {
    const chordIndex = Math.floor(step / 8) % SAFE_CHORDS.length;
    const stepInBar = step % 8;
    const chord = SAFE_CHORDS[chordIndex];

    // Warm pad bloom at the start of each bar
    if (stepInBar === 0) {
      const barDur = stepDur * 8;
      for (let i = 0; i < chord.length; i++) {
        this.triggerTone(
          this.safeFilter,
          i === 0 ? 'triangle' : 'sine',
          chord[i],
          time,
          barDur + 0.45,
          i === 0 ? 0.14 : 0.085,
          0.35,
        );
      }
    }

    // Gentle felt-piano arpeggio note + quiet echo
    const arpIdx = SAFE_ARP_PATTERN[stepInBar];
    if (arpIdx !== null) {
      const freq = chord[arpIdx % chord.length] * 2;
      this.triggerTone(this.safeFilter, 'triangle', freq, time, 0.85, 0.065, 0.02);
      this.triggerTone(this.safeFilter, 'sine', freq, time + stepDur * 0.5, 0.6, 0.024, 0.02);
    }
  }

  private scheduleTensionStep(time: number, step: number, stepDur: number): void {
    const urgency = this.currentMix.urgency;
    const idx = TENSION_PATTERN[step % TENSION_PATTERN.length];

    if (idx !== null) {
      const freq = TENSION_SCALE[idx];
      const gate = stepDur * (urgency > 0.7 ? 0.78 : 0.92);
      this.triggerTone(
        this.tensionFilter,
        'sawtooth',
        freq,
        time,
        gate,
        0.095 + urgency * 0.045,
        0.008,
      );
      if (urgency > 0.65 && step % 4 === 2) {
        this.triggerTone(
          this.tensionFilter,
          'triangle',
          freq * 2,
          time,
          gate * 0.8,
          0.045 * urgency,
          0.005,
        );
      }
    }

    // Heartbeat thump on strong beats; double-time pulse when urgency is critical
    const isHeartbeat = step % 4 === 0 || (urgency > 0.72 && step % 4 === 2);
    if (isHeartbeat) {
      this.scheduleKickPulse(time, 0.22 + urgency * 0.14);
    }
  }

  private triggerTone(
    dest: AudioNode,
    type: OscillatorType,
    freq: number,
    time: number,
    dur: number,
    peakGain: number,
    attackSec: number,
  ): void {
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, time);
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(peakGain, time + attackSec);
    g.gain.exponentialRampToValueAtTime(0.0001, time + Math.max(attackSec + 0.05, dur));
    osc.connect(g);
    g.connect(dest);
    osc.start(time);
    osc.stop(time + dur + 0.05);
  }

  private scheduleKickPulse(time: number, level: number): void {
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(92, time);
    osc.frequency.exponentialRampToValueAtTime(34, time + 0.14);
    g.gain.setValueAtTime(level, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.18);
    osc.connect(g);
    g.connect(this.tensionBus);
    osc.start(time);
    osc.stop(time + 0.2);
  }

  dispose(): void {
    if (this.timerId !== null && typeof window !== 'undefined') {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    try {
      this.droneOscA?.stop();
      this.droneOscB?.stop();
    } catch {
      // ignore if already stopped
    }
  }
}
