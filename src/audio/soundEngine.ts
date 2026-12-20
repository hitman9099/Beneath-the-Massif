import { WORLD } from '../core/constants';
import type { AssetRegistry } from '../assets/manifest';
import type { FloorId, GameState } from '../core/types';
import { BgmComposer, computeBgmMix } from './bgmComposer';

export interface AudioMixParams {
  cutoffHz: number;
  externalGain: number;
  shelterGain: number;
  hydroGain: number;
}

export interface ProximityMix {
  gain: number;
  pan: number;
}

/**
 * Spatial attenuation and stereo pan based on the closer of the player or camera
 * so either walking up to a machine/fence OR panning the camera near it strengthens its audio.
 */
export function computeProximityGain(
  listenerX: number,
  listenerY: number,
  camX: number,
  camY: number,
  sourceX: number,
  sourceY: number,
  maxDist = 720,
): ProximityMix {
  const safeMax = Math.max(1, maxDist);
  const dPlayer = Math.hypot(sourceX - listenerX, sourceY - listenerY);
  const dCam = Math.hypot(sourceX - camX, sourceY - camY);
  const d = Math.min(dPlayer, dCam);
  const norm = Math.max(0, 1 - d / safeMax);
  const gain = Number(Math.pow(norm, 1.6).toFixed(4));
  const pan = Number(Math.max(-0.85, Math.min(0.85, (sourceX - camX) / (safeMax * 0.75))).toFixed(4));
  return { gain, pan };
}

export function computeAudioMixParams(
  outerGateOpen: boolean,
  playerFloor: FloorId,
  playerX: number,
  blackout: boolean,
  outerGateBreached = false,
  hasHydroponics = true,
): AudioMixParams {
  if (outerGateOpen || outerGateBreached || playerX < 0) {
    return {
      cutoffHz: 18000,
      externalGain: 1.0,
      shelterGain: blackout ? 0 : 0.15,
      hydroGain: 0.0,
    };
  }
  if (playerFloor === 'B6' || playerFloor === 'B7') {
    return {
      cutoffHz: 85,
      externalGain: 0.06,
      shelterGain: blackout ? 0 : 0.92,
      hydroGain: blackout || !hasHydroponics ? 0 : 0.85,
    };
  }
  if (playerFloor === 'B3' || playerFloor === 'B4' || playerFloor === 'B5') {
    return {
      cutoffHz: 110,
      externalGain: 0.12,
      shelterGain: blackout ? 0 : 0.9,
      hydroGain: blackout || !hasHydroponics ? 0 : 0.85,
    };
  }
  if (playerFloor === 'B1' || playerFloor === 'B2') {
    return {
      cutoffHz: 150,
      externalGain: 0.2,
      shelterGain: blackout ? 0 : 0.85,
      hydroGain: blackout || !hasHydroponics ? 0 : 0.85,
    };
  }
  return {
    cutoffHz: 320,
    externalGain: 0.42,
    shelterGain: blackout ? 0 : 0.55,
    hydroGain: blackout || !hasHydroponics ? 0 : 0.25,
  };
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private externalFilter: BiquadFilterNode | null = null;
  private externalGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private windGain: GainNode | null = null;
  private shelterGain: GainNode | null = null;
  private hydroGain: GainNode | null = null;
  private elevatorGain: GainNode | null = null;
  private elevatorPan: StereoPannerNode | null = null;
  private shockGridGain: GainNode | null = null;
  private shockGridPan: StereoPannerNode | null = null;
  private genProxGain: GainNode | null = null;
  private genProxPan: StereoPannerNode | null = null;
  private hydroProxGain: GainNode | null = null;
  private hydroProxPan: StereoPannerNode | null = null;
  private unlocked = false;
  private muted = false;
  private lastMixKey = '';
  private playerInsideSealed = false;
  private lastSfxTime = new Map<string, number>();
  private bgm: BgmComposer | null = null;
  private assets: AssetRegistry;

  constructor(assets: AssetRegistry) {
    this.assets = assets;
  }

  unlock(): void {
    if (this.unlocked || typeof window === 'undefined') return;
    const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;

    this.ctx = new AudioCtor();
    void this.ctx.resume();

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : 0.65;
    this.masterGain.connect(this.ctx.destination);

    this.externalFilter = this.ctx.createBiquadFilter();
    this.externalFilter.type = 'lowpass';
    this.externalFilter.frequency.value = 320;
    this.externalFilter.Q.value = 0.7;

    this.externalGain = this.ctx.createGain();
    this.externalGain.gain.value = 0.42;
    this.externalFilter.connect(this.externalGain);
    this.externalGain.connect(this.masterGain);

    this.shelterGain = this.ctx.createGain();
    this.shelterGain.gain.value = 0.55;
    this.shelterGain.connect(this.masterGain);

    this.hydroGain = this.ctx.createGain();
    this.hydroGain.gain.value = 0.25;
    this.hydroGain.connect(this.masterGain);

    this.rainGain = this.ctx.createGain();
    this.rainGain.gain.value = 0;
    this.rainGain.connect(this.externalFilter);

    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;
    this.windGain.connect(this.externalFilter);

    const elevRouted = this.createRoutedLoopGain(this.masterGain, 0);
    this.elevatorGain = elevRouted.gain;
    this.elevatorPan = elevRouted.panner;

    const shockRouted = this.createRoutedLoopGain(this.externalFilter, 0);
    this.shockGridGain = shockRouted.gain;
    this.shockGridPan = shockRouted.panner;

    const genRouted = this.createRoutedLoopGain(this.masterGain, 0);
    this.genProxGain = genRouted.gain;
    this.genProxPan = genRouted.panner;

    const hydroProxRouted = this.createRoutedLoopGain(this.masterGain, 0);
    this.hydroProxGain = hydroProxRouted.gain;
    this.hydroProxPan = hydroProxRouted.panner;

    this.bgm = new BgmComposer(this.ctx, this.masterGain);
    this.bgm.start();

    this.unlocked = true;
    void this.assets.preloadAll(this.ctx).then(() => this.startAmbientLoops());
  }

  private createRoutedLoopGain(
    dest: AudioNode,
    initialGain = 0,
  ): { gain: GainNode; panner: StereoPannerNode | null } {
    const ctx = this.ctx!;
    const gain = ctx.createGain();
    gain.gain.value = initialGain;
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      gain.connect(panner);
      panner.connect(dest);
      return { gain, panner };
    }
    gain.connect(dest);
    return { gain, panner: null };
  }

  private startAmbientLoops(): void {
    if (!this.ctx || !this.externalFilter || !this.shelterGain || !this.hydroGain) return;

    // 1. External wind + distant horde rumble loop
    const extBuf = this.assets.getAudio('sfx_horde_loop') ?? this.createNoiseBuffer(4, 'brown');
    const extSrc = this.ctx.createBufferSource();
    extSrc.buffer = extBuf;
    extSrc.loop = true;
    const extTone = this.ctx.createBiquadFilter();
    extTone.type = 'bandpass';
    extTone.frequency.value = 260;
    extTone.Q.value = 0.45;
    const extLevel = this.ctx.createGain();
    extLevel.gain.value = 0.28;
    extSrc.connect(extTone);
    extTone.connect(extLevel);
    extLevel.connect(this.externalFilter);
    extSrc.start();

    // 2. Shelter generator + ventilation hum
    const humLoaded = this.assets.getAudio('sfx_shelter_hum_loop');
    if (humLoaded) {
      const humSrc = this.ctx.createBufferSource();
      humSrc.buffer = humLoaded;
      humSrc.loop = true;
      const humG = this.ctx.createGain();
      humG.gain.value = 0.25;
      humSrc.connect(humG);
      humG.connect(this.shelterGain);
      humSrc.start();
    } else {
      const humOsc = this.ctx.createOscillator();
      humOsc.type = 'triangle';
      humOsc.frequency.value = 58;
      const humSub = this.ctx.createOscillator();
      humSub.type = 'sine';
      humSub.frequency.value = 116;
      const humLevel = this.ctx.createGain();
      humLevel.gain.value = 0.055;
      humOsc.connect(humLevel);
      humSub.connect(humLevel);
      humLevel.connect(this.shelterGain);
      humOsc.start();
      humSub.start();
    }

    // 3. Hydroponic gentle water trickle (base floor ambient)
    const hydroLoaded = this.assets.getAudio('sfx_hydro_loop');
    const hydroSrc = this.ctx.createBufferSource();
    hydroSrc.buffer = hydroLoaded ?? this.createNoiseBuffer(3, 'pink');
    hydroSrc.loop = true;
    if (hydroLoaded) {
      const hydroLevel = this.ctx.createGain();
      hydroLevel.gain.value = 0.32;
      hydroSrc.connect(hydroLevel);
      hydroLevel.connect(this.hydroGain);
    } else {
      const hydroBp = this.ctx.createBiquadFilter();
      hydroBp.type = 'bandpass';
      hydroBp.frequency.value = 950;
      hydroBp.Q.value = 1.4;
      const hydroLevel = this.ctx.createGain();
      hydroLevel.gain.value = 0.07;
      hydroSrc.connect(hydroBp);
      hydroBp.connect(hydroLevel);
      hydroLevel.connect(this.hydroGain);
    }
    hydroSrc.start();

    // 4. Exterior storm rain loop (prefers realistic recorded OGG, falls back to filtered pink noise)
    if (this.rainGain) {
      const rainLoaded = this.assets.getAudio('sfx_rain_loop');
      const rainSrc = this.ctx.createBufferSource();
      rainSrc.buffer = rainLoaded ?? this.createNoiseBuffer(3, 'pink');
      rainSrc.loop = true;
      if (rainLoaded) {
        const g = this.ctx.createGain();
        g.gain.value = 0.78;
        rainSrc.connect(g);
        g.connect(this.rainGain);
      } else {
        const rainBp = this.ctx.createBiquadFilter();
        rainBp.type = 'bandpass';
        rainBp.frequency.value = 1500;
        rainBp.Q.value = 0.6;
        rainSrc.connect(rainBp);
        rainBp.connect(this.rainGain);
      }
      rainSrc.start();
    }

    // 5. Exterior blizzard wind loop (prefers realistic OGG, falls back to filtered brown noise)
    if (this.windGain) {
      const windLoaded = this.assets.getAudio('sfx_wind_loop');
      const windSrc = this.ctx.createBufferSource();
      windSrc.buffer = windLoaded ?? this.createNoiseBuffer(4, 'brown');
      windSrc.loop = true;
      if (windLoaded) {
        const g = this.ctx.createGain();
        g.gain.value = 0.78;
        windSrc.connect(g);
        g.connect(this.windGain);
      } else {
        const windBp = this.ctx.createBiquadFilter();
        windBp.type = 'bandpass';
        windBp.frequency.value = 360;
        windBp.Q.value = 1.8;
        windSrc.connect(windBp);
        windBp.connect(this.windGain);
      }
      windSrc.start();
    }

    // 6. Elevator motor + steel cable loop (spatial proximity when moving)
    if (this.elevatorGain) {
      const elevLoaded = this.assets.getAudio('sfx_elevator_loop');
      if (elevLoaded) {
        const src = this.ctx.createBufferSource();
        src.buffer = elevLoaded;
        src.loop = true;
        const g = this.ctx.createGain();
        g.gain.value = 0.72;
        src.connect(g);
        g.connect(this.elevatorGain);
        src.start();
      } else {
        const o1 = this.ctx.createOscillator();
        o1.type = 'triangle';
        o1.frequency.value = 92;
        const o2 = this.ctx.createOscillator();
        o2.type = 'sine';
        o2.frequency.value = 184;
        const g = this.ctx.createGain();
        g.gain.value = 0.14;
        o1.connect(g);
        o2.connect(g);
        g.connect(this.elevatorGain);
        o1.start();
        o2.start();
      }
    }

    // 7. High-voltage perimeter electric fence arc loop (spatial proximity)
    if (this.shockGridGain) {
      const shockLoaded = this.assets.getAudio('sfx_shock_grid_loop');
      if (shockLoaded) {
        const src = this.ctx.createBufferSource();
        src.buffer = shockLoaded;
        src.loop = true;
        const g = this.ctx.createGain();
        g.gain.value = 0.72;
        src.connect(g);
        g.connect(this.shockGridGain);
        src.start();
      } else {
        const hum = this.ctx.createOscillator();
        hum.type = 'sawtooth';
        hum.frequency.value = 60;
        const harm = this.ctx.createOscillator();
        harm.type = 'square';
        harm.frequency.value = 120;
        const buzz = this.ctx.createBufferSource();
        buzz.buffer = this.createNoiseBuffer(2, 'pink');
        buzz.loop = true;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 2600;
        bp.Q.value = 1.6;
        const gHum = this.ctx.createGain();
        gHum.gain.value = 0.08;
        const gBuzz = this.ctx.createGain();
        gBuzz.gain.value = 0.12;
        hum.connect(gHum);
        harm.connect(gHum);
        gHum.connect(this.shockGridGain);
        buzz.connect(bp);
        bp.connect(gBuzz);
        gBuzz.connect(this.shockGridGain);
        hum.start();
        harm.start();
        buzz.start();
      }
    }

    // 8. Spatial proximity diesel/geothermal generator rumble
    if (this.genProxGain) {
      const genLoaded = this.assets.getAudio('sfx_generator_loop');
      if (genLoaded) {
        const src = this.ctx.createBufferSource();
        src.buffer = genLoaded;
        src.loop = true;
        const g = this.ctx.createGain();
        g.gain.value = 0.75;
        src.connect(g);
        g.connect(this.genProxGain);
        src.start();
      } else {
        const o1 = this.ctx.createOscillator();
        o1.type = 'sawtooth';
        o1.frequency.value = 46;
        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 160;
        const o2 = this.ctx.createOscillator();
        o2.type = 'triangle';
        o2.frequency.value = 92;
        const g1 = this.ctx.createGain();
        g1.gain.value = 0.14;
        const g2 = this.ctx.createGain();
        g2.gain.value = 0.08;
        o1.connect(lp);
        lp.connect(g1);
        g1.connect(this.genProxGain);
        o2.connect(g2);
        g2.connect(this.genProxGain);
        o1.start();
        o2.start();
      }
    }

    // 9. Spatial proximity hydroponic / water circulation trickle
    if (this.hydroProxGain) {
      const src = this.ctx.createBufferSource();
      src.buffer = hydroLoaded ?? this.createNoiseBuffer(3, 'pink');
      src.loop = true;
      if (hydroLoaded) {
        const g = this.ctx.createGain();
        g.gain.value = 0.65;
        src.connect(g);
        g.connect(this.hydroProxGain);
      } else {
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1150;
        bp.Q.value = 1.1;
        const g = this.ctx.createGain();
        g.gain.value = 0.12;
        src.connect(bp);
        bp.connect(g);
        g.connect(this.hydroProxGain);
      }
      src.start();
    }
  }

  private createNoiseBuffer(seconds: number, color: 'brown' | 'pink'): AudioBuffer {
    const ctx = this.ctx!;
    const len = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      if (color === 'brown') {
        last = (last + 0.03 * white) / 1.03;
        data[i] = last * 3.0;
      } else {
        last = 0.88 * last + 0.12 * white;
        data[i] = last * 1.6;
      }
    }
    return buffer;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.65, this.ctx.currentTime, 0.05);
    }
  }

  updateMix(state: GameState, cameraPos?: { x: number; y: number }): void {
    if (this.muted !== state.muted) {
      this.setMuted(state.muted);
    }
    if (!this.ctx || !this.externalFilter || !this.externalGain || !this.shelterGain || !this.hydroGain) {
      state.audioQueue.length = 0;
      return;
    }

    const listenerX = state.player.x;
    const listenerY = state.player.y - 45;
    const camX = cameraPos?.x ?? listenerX;
    const camY = cameraPos?.y ?? listenerY;

    const hasHydro = state.shelter.slots.some((s) => s.enabled && s.room === 'hydroponics');
    this.playerInsideSealed =
      state.player.x >= 0 && !state.shelter.outerGateOpen && !state.shelter.outerGateBreached;
    const key = `${state.shelter.outerGateOpen}|${state.shelter.outerGateBreached}|${state.player.floor}|${state.player.x < 0}|${state.shelter.blackout}|${hasHydro}`;
    if (key !== this.lastMixKey) {
      this.lastMixKey = key;
      const mix = computeAudioMixParams(
        state.shelter.outerGateOpen,
        state.player.floor,
        state.player.x,
        state.shelter.blackout,
        state.shelter.outerGateBreached,
        hasHydro,
      );
      const t = this.ctx.currentTime;
      this.externalFilter.frequency.cancelScheduledValues(t);
      this.externalFilter.frequency.setValueAtTime(this.externalFilter.frequency.value, t);
      this.externalFilter.frequency.linearRampToValueAtTime(mix.cutoffHz, t + 0.45);

      this.externalGain.gain.cancelScheduledValues(t);
      this.externalGain.gain.setValueAtTime(this.externalGain.gain.value, t);
      this.externalGain.gain.linearRampToValueAtTime(mix.externalGain, t + 0.45);

      this.shelterGain.gain.cancelScheduledValues(t);
      this.shelterGain.gain.setValueAtTime(this.shelterGain.gain.value, t);
      this.shelterGain.gain.linearRampToValueAtTime(mix.shelterGain, t + 0.45);

      this.hydroGain.gain.cancelScheduledValues(t);
      this.hydroGain.gain.setValueAtTime(this.hydroGain.gain.value, t);
      this.hydroGain.gain.linearRampToValueAtTime(mix.hydroGain, t + 0.45);
    }

    const w = state.weather;
    const wKind = w?.kind ?? 'clear';
    const wInt = w?.intensity ?? 0;
    const tNow = this.ctx.currentTime;
    const extProx = computeProximityGain(listenerX, listenerY, camX, camY, -180, -80, 960);
    if (this.rainGain) {
      const targetRain = wKind === 'storm' ? 0.24 * wInt * (0.75 + 0.55 * extProx.gain) : 0;
      this.rainGain.gain.setTargetAtTime(targetRain, tNow, 0.25);
    }
    if (this.windGain) {
      const baseWind = wKind === 'blizzard' ? 0.32 * wInt : wKind === 'storm' ? 0.1 * wInt : 0;
      this.windGain.gain.setTargetAtTime(baseWind * (0.75 + 0.55 * extProx.gain), tNow, 0.25);
    }

    // Spatial proximity loops: elevator, electric perimeter grid, generator, hydroponics/water
    if (this.elevatorGain) {
      const botRiding = (state.shelter.bots ?? []).find(
        (b) => b.floor !== b.targetFloor && Math.abs(b.x - WORLD.ELEVATOR_CENTER_X) < 42,
      );
      const elevActive = !state.shelter.blackout && (state.player.elevatorTarget !== null || Boolean(botRiding));
      const elevY = state.player.elevatorTarget !== null ? state.player.y - 45 : (botRiding ? botRiding.y - 45 : state.player.y - 45);
      const elevProx = elevActive
        ? computeProximityGain(listenerX, listenerY, camX, camY, WORLD.ELEVATOR_CENTER_X, elevY, 640)
        : { gain: 0, pan: 0 };
      this.elevatorGain.gain.setTargetAtTime(elevActive ? 0.42 * elevProx.gain : 0, tNow, 0.08);
      this.elevatorPan?.pan.setTargetAtTime(elevProx.pan, tNow, 0.08);
    }

    if (this.shockGridGain) {
      const shockActive = !state.shelter.blackout && state.shelter.shockGridLevel > 0;
      const shockProx = shockActive
        ? computeProximityGain(listenerX, listenerY, camX, camY, -60, -35, 760)
        : { gain: 0, pan: 0 };
      const shockAmp = Math.min(0.42, 0.2 + 0.05 * state.shelter.shockGridLevel);
      this.shockGridGain.gain.setTargetAtTime(shockActive ? shockAmp * shockProx.gain : 0, tNow, 0.12);
      this.shockGridPan?.pan.setTargetAtTime(shockProx.pan, tNow, 0.12);
    }

    if (this.genProxGain) {
      let bestGen: ProximityMix = { gain: 0, pan: 0 };
      if (!state.shelter.blackout) {
        for (const s of state.shelter.slots) {
          if (!s.enabled || (s.room !== 'generator' && s.room !== 'geothermal_reactor')) continue;
          const sx = s.x;
          const sy = WORLD.FLOOR_Y[s.floor] - 55;
          const prox = computeProximityGain(listenerX, listenerY, camX, camY, sx, sy, 680);
          if (prox.gain > bestGen.gain) bestGen = prox;
        }
      }
      this.genProxGain.gain.setTargetAtTime(bestGen.gain * 0.44, tNow, 0.14);
      this.genProxPan?.pan.setTargetAtTime(bestGen.pan, tNow, 0.14);
    }

    if (this.hydroProxGain) {
      let bestHydro: ProximityMix = { gain: 0, pan: 0 };
      if (!state.shelter.blackout) {
        for (const s of state.shelter.slots) {
          if (
            !s.enabled ||
            (s.room !== 'hydroponics' && s.room !== 'water_purifier' && s.room !== 'aquaculture')
          ) {
            continue;
          }
          const sx = s.x;
          const sy = WORLD.FLOOR_Y[s.floor] - 55;
          const prox = computeProximityGain(listenerX, listenerY, camX, camY, sx, sy, 640);
          if (prox.gain > bestHydro.gain) bestHydro = prox;
        }
      }
      this.hydroProxGain.gain.setTargetAtTime(bestHydro.gain * 0.36, tNow, 0.14);
      this.hydroProxPan?.pan.setTargetAtTime(bestHydro.pan, tNow, 0.14);
    }

    this.bgm?.update(
      computeBgmMix({
        muted: state.muted,
        bgmMuted: Boolean(state.bgmMuted),
        phase: state.phase,
        phaseTimer: state.phaseTimer,
        phaseDuration: state.phaseDuration,
        hordeWarning: state.hordeWarning,
        playerX: state.player.x,
        outerGateOpen: state.shelter.outerGateOpen,
        outerGateBreached: state.shelter.outerGateBreached,
        blackout: state.shelter.blackout,
      }),
    );

    while (state.audioQueue.length > 0) {
      const id = state.audioQueue.shift();
      if (id) this.playSfx(id);
    }
  }

  playSfx(id: string): void {
    if (!this.ctx || !this.masterGain || !this.externalFilter || this.muted) return;
    if (this.ctx.state === 'suspended') void this.ctx.resume();

    const now = this.ctx.currentTime;
    const cooldowns: Record<string, number> = {
      zombie_attack: 0.38,
      door_bang: 0.22,
      zombie_bite: 0.26,
      player_hurt: 0.28,
      laser_fire: 0.25,
      drone_shot: 0.18,
      shock_zap: 0.3,
      sonic_pulse: 0.35,
      lightning_crack: 0.9,
      thunder: 1.4,
      alarm: 2.6,
    };
    const minGap = cooldowns[id] ?? 0.04;
    const prev = this.lastSfxTime.get(id) ?? -999;
    if (now - prev < minGap) return;
    this.lastSfxTime.set(id, now);

    const bufferKey = `sfx_${id}`;
    const loaded = this.assets.getAudio(bufferKey);
    const routeToExternal =
      id === 'door_bang' ||
      id === 'turret_shot' ||
      id === 'drone_shot' ||
      id === 'shock_zap' ||
      id === 'sonic_pulse' ||
      id === 'lightning_crack' ||
      id === 'thunder' ||
      ((id === 'zombie_attack' || id === 'laser_fire') && this.playerInsideSealed);
    const dest: AudioNode = routeToExternal ? this.externalFilter : this.masterGain;

    if (loaded) {
      const src = this.ctx.createBufferSource();
      src.buffer = loaded;
      const g = this.ctx.createGain();
      g.gain.value =
        id === 'alarm' || id === 'blackout'
          ? 0.26
          : id === 'thunder'
            ? 1.0
            : id === 'orbital_strike' || id === 'gun_railgun' || id === 'lightning_crack'
              ? 0.96
              : id === 'zombie_bite' || id === 'player_hurt'
                ? 0.92
                : id === 'zombie_attack'
                  ? 0.72
                  : id === 'door_bang'
                    ? 0.65
                    : 0.85;
      if (id === 'thunder') {
        src.playbackRate.value = 0.94 + Math.random() * 0.11;
      } else if (
        ['zombie_attack', 'zombie_bite', 'door_bang', 'gun_pistol', 'gun_shotgun', 'gun_pulse', 'lightning_crack'].includes(
          id,
        )
      ) {
        src.playbackRate.value = 0.92 + Math.random() * 0.16;
      }
      src.connect(g);
      g.connect(dest);
      src.start();

      // Deep sub-bass mountain rock transmission layer when heavy thunder hits
      if (id === 'thunder') {
        const rumbleBuf = this.assets.getAudio('sfx_thunder_rumble');
        const subLp = this.ctx.createBiquadFilter();
        subLp.type = 'lowpass';
        subLp.frequency.value = 130;
        subLp.Q.value = 0.7;
        const subGain = this.ctx.createGain();
        subGain.gain.value = this.playerInsideSealed ? 0.38 : 0.55;
        subLp.connect(subGain);
        subGain.connect(this.masterGain);
        if (rumbleBuf) {
          const rSrc = this.ctx.createBufferSource();
          rSrc.buffer = rumbleBuf;
          rSrc.playbackRate.value = 0.93 + Math.random() * 0.1;
          rSrc.connect(subLp);
          rSrc.start(now + 0.04);
        } else {
          this.synthTone(74, 28, 1.5, 0.34, 'sine', subLp, now);
          this.synthNoiseBurst(1.6, 140, 0.28, subLp, now);
        }
      }
      return;
    }

    if (id === 'gate_slam') {
      this.synthTone(95, 28, 0.55, 0.35, 'sawtooth', dest, now);
      this.synthNoiseBurst(0.22, 420, 0.28, dest, now);
    } else if (id === 'gate_lock_safe') {
      this.synthTone(330, 330, 0.14, 0.12, 'sine', dest, now);
      this.synthTone(495, 495, 0.24, 0.12, 'sine', dest, now + 0.12);
    } else if (id === 'door_bang') {
      this.synthTone(110, 42, 0.2, 0.22, 'triangle', dest, now);
      this.synthNoiseBurst(0.1, 600, 0.14, dest, now);
    } else if (id === 'zombie_attack') {
      this.synthTone(190, 95, 0.32, 0.22, 'sawtooth', dest, now);
      this.synthNoiseBurst(0.24, 850, 0.14, dest, now);
    } else if (id === 'player_hurt') {
      this.synthTone(360, 175, 0.28, 0.24, 'triangle', dest, now);
    } else if (id === 'zombie_bite') {
      this.synthNoiseBurst(0.18, 1200, 0.24, dest, now);
      this.synthTone(130, 65, 0.16, 0.18, 'sawtooth', dest, now + 0.06);
    } else if (id === 'gun_pistol' || id === 'turret_shot') {
      this.synthNoiseBurst(0.09, 1400, 0.22, dest, now);
      this.synthTone(240, 75, 0.08, 0.14, 'square', dest, now);
    } else if (id === 'gun_crossbow') {
      this.synthTone(420, 140, 0.07, 0.12, 'triangle', dest, now);
    } else if (id === 'gun_shotgun') {
      this.synthNoiseBurst(0.18, 950, 0.34, dest, now);
      this.synthTone(140, 45, 0.16, 0.24, 'sawtooth', dest, now);
    } else if (id === 'gun_pulse' || id === 'laser_fire') {
      const topHz = id === 'laser_fire' ? 1280 : 880;
      this.synthTone(topHz, 220, 0.15, 0.18, 'sine', dest, now);
      this.synthNoiseBurst(0.08, 2800, 0.12, dest, now);
    } else if (id === 'drone_shot') {
      this.synthTone(720, 320, 0.08, 0.12, 'triangle', dest, now);
    } else if (id === 'shock_zap') {
      this.synthNoiseBurst(0.11, 3200, 0.16, dest, now);
      this.synthTone(980, 360, 0.09, 0.1, 'sawtooth', dest, now);
    } else if (id === 'sonic_pulse') {
      this.synthTone(180, 520, 0.22, 0.18, 'sine', dest, now);
      this.synthTone(360, 90, 0.24, 0.15, 'triangle', dest, now);
    } else if (id === 'alarm' || id === 'blackout') {
      this.synthTone(440, 392, 0.35, 0.08, 'sine', dest, now);
    } else if (id === 'window_open') {
      this.synthTone(220, 440, 0.3, 0.14, 'sine', dest, now);
    } else if (id === 'shove') {
      this.synthNoiseBurst(0.08, 500, 0.16, dest, now);
    } else if (id === 'smoke') {
      this.synthNoiseBurst(0.4, 1800, 0.15, dest, now);
    } else if (id === 'reload') {
      this.synthTone(620, 880, 0.05, 0.08, 'square', dest, now);
    } else if (id === 'lightning_crack') {
      this.synthNoiseBurst(0.14, 3800, 0.36, dest, now);
      this.synthTone(1650, 120, 0.18, 0.24, 'sawtooth', dest, now);
    } else if (id === 'thunder') {
      this.synthTone(82, 26, 1.35, 0.42, 'sawtooth', dest, now);
      this.synthNoiseBurst(1.4, 280, 0.38, dest, now);
      if (this.playerInsideSealed) {
        this.synthTone(68, 28, 1.4, 0.26, 'sine', this.masterGain, now);
      }
    } else if (id === 'gun_railgun') {
      this.synthTone(1480, 140, 0.28, 0.3, 'sawtooth', dest, now);
      this.synthNoiseBurst(0.22, 3400, 0.26, dest, now);
    } else if (id === 'orbital_strike') {
      this.synthTone(920, 48, 0.95, 0.38, 'sawtooth', dest, now);
      this.synthNoiseBurst(1.05, 950, 0.42, dest, now);
    } else if (id === 'emp_pulse') {
      this.synthTone(440, 68, 0.55, 0.34, 'sine', dest, now);
      this.synthTone(1120, 210, 0.45, 0.2, 'triangle', dest, now);
    } else if (id === 'train_arrive') {
      this.synthTone(240, 320, 0.18, 0.16, 'triangle', dest, now);
      this.synthTone(320, 480, 0.22, 0.14, 'sine', dest, now + 0.14);
    } else if (id === 'achievement_unlock') {
      this.synthTone(523.25, 523.25, 0.12, 0.18, 'sine', this.masterGain, now);
      this.synthTone(659.25, 659.25, 0.12, 0.18, 'sine', this.masterGain, now + 0.09);
      this.synthTone(783.99, 1046.5, 0.28, 0.22, 'sine', this.masterGain, now + 0.18);
    }
  }

  private synthTone(
    startHz: number,
    endHz: number,
    duration: number,
    gainPeak: number,
    type: OscillatorType,
    dest: AudioNode,
    t: number,
  ): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startHz, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endHz), t + duration);
    g.gain.setValueAtTime(gainPeak, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(g);
    g.connect(dest);
    osc.start(t);
    osc.stop(t + duration);
  }

  private synthNoiseBurst(
    duration: number,
    cutoffHz: number,
    gainPeak: number,
    dest: AudioNode,
    t: number,
  ): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.createNoiseBuffer(Math.max(0.1, duration), 'pink');
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoffHz;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gainPeak, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    src.connect(filter);
    filter.connect(g);
    g.connect(dest);
    src.start(t);
    src.stop(t + duration);
  }
}
