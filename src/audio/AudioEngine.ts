import type { AmbientId, BrainwaveId, MusicStyleId, TimbreMode } from '../types';
import { GenerativeMusicEngine, foldToOctave } from './GenerativeMusicEngine';

interface DisposableGraph {
  gain: GainNode;
  updateRootHz?: (hz: number | null) => void;
  dispose: (immediate?: boolean) => void;
}

interface SolfeggioVoice {
  mode: TimbreMode;
  gain: GainNode;
  setFrequency: (hz: number, now: number) => void;
  dispose: (fadeSeconds?: number) => void;
}

interface BinauralVoice {
  leftOsc: OscillatorNode;
  rightOsc: OscillatorNode;
  gain: GainNode;
  dispose: (fadeSeconds?: number) => void;
}

interface AmbientVoice {
  id: AmbientId;
  gain: GainNode;
  stopTimer: number | null;
  updateRootHz?: (hz: number | null) => void;
  dispose: (immediate?: boolean) => void;
}

interface MusicTrackVoice {
  source: AudioBufferSourceNode;
  gain: GainNode;
  startedAt: number;
  startOffset: number;
  loopStart: number;
  loopEnd: number;
  dispose: (fadeSeconds?: number) => void;
}

const BRAINWAVE_BEAT_HZ: Record<Exclude<BrainwaveId, 'none'>, number> = {
  delta: 2,
  theta: 6,
  alpha: 10,
  beta: 18,
  gamma: 40,
};

const AMBIENT_GAIN_SCALE: Record<AmbientId, number> = {
  rain: 0.32,
  ocean: 0.38,
  forest: 0.34,
  fire: 0.42,
  bowls: 0.36,
  cosmic: 0.26,
};

const SOLFEGGIO_MAX_GAIN = 0.15;
const BINAURAL_MAX_GAIN = 0.16;
const MUSIC_TRACK_MAX_GAIN = 1.0;
const DEFAULT_CARRIER_HZ = 200;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function holdParam(param: AudioParam, now: number): void {
  if (typeof param.cancelAndHoldAtTime === 'function') {
    param.cancelAndHoldAtTime(now);
  } else {
    param.cancelScheduledValues(now);
    param.setValueAtTime(param.value, now);
  }
}

function smoothParam(param: AudioParam, target: number, now: number, tc = 0.05): void {
  holdParam(param, now);
  param.setTargetAtTime(target, now, tc);
}

function safeStopNode(node: AudioScheduledSourceNode): void {
  try {
    node.stop();
  } catch {
    // Node may already be stopped
  }
}

function safeDisconnect(node: AudioNode | null | undefined): void {
  if (!node) return;
  try {
    node.disconnect();
  } catch {
    // Already disconnected
  }
}

export class SolfeggioAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private analyser: AnalyserNode | null = null;

  private freqDataBuffer: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(128));
  private waveDataBuffer: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(128));

  // Playback & master state
  private playing = false;
  private masterVolume = 0.85;
  private pauseCleanupTimer: number | null = null;

  // Solfeggio synthesizer state
  private currentFrequencyHz: number | null = null;
  private currentTimbre: TimbreMode = 'warm';
  private frequencyVolume = 0.7;
  private solfeggioVoice: SolfeggioVoice | null = null;

  // Binaural beats state
  private currentBrainwave: BrainwaveId = 'none';
  private currentCarrierHz = DEFAULT_CARRIER_HZ;
  private binauralVolume = 0.5;
  private binauralVoice: BinauralVoice | null = null;

  // Procedural ambient state
  private ambientVolumes: Record<AmbientId, number> = {
    rain: 0,
    ocean: 0,
    forest: 0,
    fire: 0,
    bowls: 0,
    cosmic: 0,
  };
  private activeAmbients: Map<AmbientId, AmbientVoice> = new Map();

  // Generative Just-Intonation music engine state
  private musicEngine: GenerativeMusicEngine | null = null;
  private currentMusicStyle: MusicStyleId = 'none';
  private musicVolume = 0.55;

  // Bundled .m4a real music track state (Web Audio API, iOS-Safari-safe)
  private musicTrackGain: GainNode | null = null;
  private currentTrackUrl: string | null = null;
  private currentTrackBuffer: AudioBuffer | null = null;
  private activeTrackVoice: MusicTrackVoice | null = null;
  private trackRequestId = 0;
  private trackAbortController: AbortController | null = null;
  private trackPauseOffset = 0;

  // Cached noise buffers (created lazily per AudioContext)
  private pinkNoiseBuffer: AudioBuffer | null = null;
  private brownNoiseBuffer: AudioBuffer | null = null;
  private whiteNoiseBuffer: AudioBuffer | null = null;

  // Offline narration player (HTMLAudioElement for Capacitor/PWA reliability)
  private narrationAudio: HTMLAudioElement | null = null;
  private narrationVolume = 0.9;
  private narrationEndedHandler: (() => void) | null = null;
  private narrationTimeHandler: (() => void) | null = null;

  // MediaSession callbacks
  private mediaSessionRegistered = false;

  // ---------------------------------------------------------------------------
  // 1. Master Bus & Analyser
  // ---------------------------------------------------------------------------

  public ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtxCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

      try {
        this.ctx = new AudioCtxCtor({ latencyHint: 'playback' });
      } catch {
        this.ctx = new AudioCtxCtor();
      }

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(0.0001, this.ctx.currentTime);

      this.musicTrackGain = this.ctx.createGain();
      this.musicTrackGain.gain.setValueAtTime(
        this.musicVolume * MUSIC_TRACK_MAX_GAIN,
        this.ctx.currentTime
      );
      this.musicTrackGain.connect(this.masterGain);

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.setValueAtTime(-3, this.ctx.currentTime);
      this.compressor.knee.setValueAtTime(6, this.ctx.currentTime);
      this.compressor.ratio.setValueAtTime(4, this.ctx.currentTime);
      this.compressor.attack.setValueAtTime(0.025, this.ctx.currentTime);
      this.compressor.release.setValueAtTime(0.25, this.ctx.currentTime);

      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.82;

      const binCount = this.analyser.frequencyBinCount;
      this.freqDataBuffer = new Uint8Array(new ArrayBuffer(binCount));
      this.waveDataBuffer = new Uint8Array(new ArrayBuffer(binCount));

      this.masterGain.connect(this.compressor);
      this.compressor.connect(this.analyser);
      this.analyser.connect(this.ctx.destination);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // Will resume on next user gesture
      });
    }

    return this.ctx;
  }

  public getFrequencyData(): Uint8Array {
    if (this.analyser) {
      this.analyser.getByteFrequencyData(this.freqDataBuffer);
    } else {
      this.freqDataBuffer.fill(0);
    }
    return this.freqDataBuffer;
  }

  public getWaveformData(): Uint8Array {
    if (this.analyser) {
      this.analyser.getByteTimeDomainData(this.waveDataBuffer);
    } else {
      this.waveDataBuffer.fill(128);
    }
    return this.waveDataBuffer;
  }

  public fadeMasterTo(targetGain: number, durationSeconds: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const safeTarget = clamp(targetGain, 0, 1);
    const dur = Math.max(0.01, durationSeconds);

    holdParam(this.masterGain.gain, now);
    this.masterGain.gain.linearRampToValueAtTime(safeTarget, now + dur);
  }

  public setMasterVolume(vol: number): void {
    this.masterVolume = clamp(vol, 0, 1);
    if (this.ctx && this.masterGain && this.playing) {
      const now = this.ctx.currentTime;
      smoothParam(this.masterGain.gain, this.masterVolume, now, 0.05);
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Solfeggio Frequency Synthesizer
  // ---------------------------------------------------------------------------

  public setFrequency(hz: number | null): void {
    const normalizedHz = hz !== null && Number.isFinite(hz) && hz > 0 ? hz : null;
    this.currentFrequencyHz = normalizedHz;

    // Keep generative music and harmonic ambients locked to the active Solfeggio root
    this.musicEngine?.setRootHz(normalizedHz);
    this.activeAmbients.forEach((voice) => {
      voice.updateRootHz?.(normalizedHz);
    });

    if (!this.playing) {
      if (normalizedHz === null && this.solfeggioVoice) {
        this.solfeggioVoice.dispose(0.2);
        this.solfeggioVoice = null;
      }
      return;
    }

    if (normalizedHz === null) {
      if (this.solfeggioVoice) {
        this.solfeggioVoice.dispose(0.35);
        this.solfeggioVoice = null;
      }
      return;
    }

    const ctx = this.ensureContext();
    if (this.solfeggioVoice && this.solfeggioVoice.mode === this.currentTimbre) {
      this.solfeggioVoice.setFrequency(normalizedHz, ctx.currentTime);
    } else {
      this.rebuildSolfeggioVoice();
    }
  }

  public setTimbre(mode: TimbreMode): void {
    if (this.currentTimbre === mode) return;
    this.currentTimbre = mode;

    if (this.playing && this.currentFrequencyHz !== null) {
      this.rebuildSolfeggioVoice();
    }
  }

  public setFrequencyVolume(vol: number): void {
    this.frequencyVolume = clamp(vol, 0, 1);
    if (this.ctx && this.solfeggioVoice) {
      const now = this.ctx.currentTime;
      const target = this.frequencyVolume * SOLFEGGIO_MAX_GAIN;
      smoothParam(this.solfeggioVoice.gain.gain, target, now, 0.05);
    }
  }

  private rebuildSolfeggioVoice(): void {
    if (this.solfeggioVoice) {
      this.solfeggioVoice.dispose(0.28);
      this.solfeggioVoice = null;
    }

    if (this.currentFrequencyHz === null) return;

    const ctx = this.ensureContext();
    if (!this.masterGain) return;

    const hz = this.currentFrequencyHz;
    const mode = this.currentTimbre;
    const now = ctx.currentTime;

    const voiceGain = ctx.createGain();
    voiceGain.gain.setValueAtTime(0.0001, now);
    voiceGain.gain.linearRampToValueAtTime(
      Math.max(0.0001, this.frequencyVolume * SOLFEGGIO_MAX_GAIN),
      now + 0.3
    );
    voiceGain.connect(this.masterGain);

    const sources: AudioScheduledSourceNode[] = [];
    const nodes: AudioNode[] = [voiceGain];
    let updateFreq: (newHz: number, t: number) => void;

    if (mode === 'pure') {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(hz, now);
      osc.connect(voiceGain);
      osc.start(now);

      sources.push(osc);
      nodes.push(osc);

      updateFreq = (newHz, t) => {
        osc.frequency.setTargetAtTime(newHz, t, 0.08);
      };
    } else if (mode === 'warm') {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2400, now);
      filter.Q.setValueAtTime(0.7, now);
      filter.connect(voiceGain);

      const fundOsc = ctx.createOscillator();
      fundOsc.type = 'sine';
      fundOsc.frequency.setValueAtTime(hz, now);
      const fundGain = ctx.createGain();
      fundGain.gain.setValueAtTime(1.0, now);
      fundOsc.connect(fundGain);
      fundGain.connect(filter);

      const subOsc = ctx.createOscillator();
      subOsc.type = 'sine';
      subOsc.frequency.setValueAtTime(hz / 2, now);
      const subGain = ctx.createGain();
      subGain.gain.setValueAtTime(0.18, now);
      subOsc.connect(subGain);
      subGain.connect(filter);

      const harmOsc = ctx.createOscillator();
      harmOsc.type = 'sine';
      harmOsc.frequency.setValueAtTime(hz * 2, now);
      const harmGain = ctx.createGain();
      harmGain.gain.setValueAtTime(0.07, now);
      harmOsc.connect(harmGain);
      harmGain.connect(filter);

      fundOsc.start(now);
      subOsc.start(now);
      harmOsc.start(now);

      sources.push(fundOsc, subOsc, harmOsc);
      nodes.push(filter, fundOsc, fundGain, subOsc, subGain, harmOsc, harmGain);

      updateFreq = (newHz, t) => {
        fundOsc.frequency.setTargetAtTime(newHz, t, 0.08);
        subOsc.frequency.setTargetAtTime(newHz / 2, t, 0.08);
        harmOsc.frequency.setTargetAtTime(newHz * 2, t, 0.08);
      };
    } else {
      // 'cosmic': Fundamental + detuned stereo pad pair (±0.6 Hz at 22% gain) + 5th harmonic (1.5x at 6%) + 0.12 Hz breathing LFO
      const breathGain = ctx.createGain();
      breathGain.gain.setValueAtTime(0.88, now);
      breathGain.connect(voiceGain);

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(0.12, now);
      const lfoDepth = ctx.createGain();
      lfoDepth.gain.setValueAtTime(0.12, now);
      lfo.connect(lfoDepth);
      lfoDepth.connect(breathGain.gain);

      const fundOsc = ctx.createOscillator();
      fundOsc.type = 'sine';
      fundOsc.frequency.setValueAtTime(hz, now);
      const fundGain = ctx.createGain();
      fundGain.gain.setValueAtTime(0.85, now);
      fundOsc.connect(fundGain);
      fundGain.connect(breathGain);

      // Stereo detuned pad pair
      const padLeftOsc = ctx.createOscillator();
      padLeftOsc.type = 'sine';
      padLeftOsc.frequency.setValueAtTime(Math.max(20, hz - 0.6), now);
      const padLeftGain = ctx.createGain();
      padLeftGain.gain.setValueAtTime(0.22, now);
      const padLeftPan = ctx.createStereoPanner();
      padLeftPan.pan.setValueAtTime(-0.55, now);
      padLeftOsc.connect(padLeftGain);
      padLeftGain.connect(padLeftPan);
      padLeftPan.connect(breathGain);

      const padRightOsc = ctx.createOscillator();
      padRightOsc.type = 'sine';
      padRightOsc.frequency.setValueAtTime(hz + 0.6, now);
      const padRightGain = ctx.createGain();
      padRightGain.gain.setValueAtTime(0.22, now);
      const padRightPan = ctx.createStereoPanner();
      padRightPan.pan.setValueAtTime(0.55, now);
      padRightOsc.connect(padRightGain);
      padRightGain.connect(padRightPan);
      padRightPan.connect(breathGain);

      // Subtle fifth harmonic
      const fifthOsc = ctx.createOscillator();
      fifthOsc.type = 'sine';
      fifthOsc.frequency.setValueAtTime(hz * 1.5, now);
      const fifthGain = ctx.createGain();
      fifthGain.gain.setValueAtTime(0.06, now);
      fifthOsc.connect(fifthGain);
      fifthGain.connect(breathGain);

      lfo.start(now);
      fundOsc.start(now);
      padLeftOsc.start(now);
      padRightOsc.start(now);
      fifthOsc.start(now);

      sources.push(lfo, fundOsc, padLeftOsc, padRightOsc, fifthOsc);
      nodes.push(
        breathGain,
        lfo,
        lfoDepth,
        fundOsc,
        fundGain,
        padLeftOsc,
        padLeftGain,
        padLeftPan,
        padRightOsc,
        padRightGain,
        padRightPan,
        fifthOsc,
        fifthGain
      );

      updateFreq = (newHz, t) => {
        fundOsc.frequency.setTargetAtTime(newHz, t, 0.08);
        padLeftOsc.frequency.setTargetAtTime(Math.max(20, newHz - 0.6), t, 0.08);
        padRightOsc.frequency.setTargetAtTime(newHz + 0.6, t, 0.08);
        fifthOsc.frequency.setTargetAtTime(newHz * 1.5, t, 0.08);
      };
    }

    let disposed = false;
    this.solfeggioVoice = {
      mode,
      gain: voiceGain,
      setFrequency: updateFreq,
      dispose: (fadeSeconds = 0.25) => {
        if (disposed) return;
        disposed = true;
        const t = ctx.currentTime;
        const fade = Math.max(0.02, fadeSeconds);
        holdParam(voiceGain.gain, t);
        voiceGain.gain.linearRampToValueAtTime(0.0001, t + fade);

        window.setTimeout(() => {
          sources.forEach(safeStopNode);
          nodes.forEach(safeDisconnect);
        }, Math.ceil((fade + 0.06) * 1000));
      },
    };
  }

  // ---------------------------------------------------------------------------
  // 3. True Stereo Binaural Beats
  // ---------------------------------------------------------------------------

  public setBrainwave(id: BrainwaveId, carrierHz?: number): void {
    this.currentBrainwave = id;
    if (carrierHz !== undefined && Number.isFinite(carrierHz) && carrierHz >= 60) {
      this.currentCarrierHz = carrierHz;
    }

    if (!this.playing) {
      if (id === 'none' && this.binauralVoice) {
        this.binauralVoice.dispose(0.2);
        this.binauralVoice = null;
      }
      return;
    }

    if (id === 'none') {
      if (this.binauralVoice) {
        this.binauralVoice.dispose(0.3);
        this.binauralVoice = null;
      }
      return;
    }

    const beatHz = BRAINWAVE_BEAT_HZ[id];
    const baseHz = this.currentCarrierHz;
    const ctx = this.ensureContext();

    if (this.binauralVoice) {
      const now = ctx.currentTime;
      this.binauralVoice.leftOsc.frequency.setTargetAtTime(baseHz, now, 0.08);
      this.binauralVoice.rightOsc.frequency.setTargetAtTime(baseHz + beatHz, now, 0.08);
    } else {
      this.startBinauralVoice(baseHz, beatHz);
    }
  }

  public setBinauralVolume(vol: number): void {
    this.binauralVolume = clamp(vol, 0, 1);
    if (this.ctx && this.binauralVoice) {
      const now = this.ctx.currentTime;
      const target = this.binauralVolume * BINAURAL_MAX_GAIN;
      smoothParam(this.binauralVoice.gain.gain, target, now, 0.05);
    }
  }

  private startBinauralVoice(baseHz: number, beatHz: number): void {
    if (this.binauralVoice) {
      this.binauralVoice.dispose(0.2);
      this.binauralVoice = null;
    }

    const ctx = this.ensureContext();
    if (!this.masterGain) return;

    const now = ctx.currentTime;
    const merger = ctx.createChannelMerger(2);

    const leftOsc = ctx.createOscillator();
    leftOsc.type = 'sine';
    leftOsc.frequency.setValueAtTime(baseHz, now);

    const rightOsc = ctx.createOscillator();
    rightOsc.type = 'sine';
    rightOsc.frequency.setValueAtTime(baseHz + beatHz, now);

    const binauralGain = ctx.createGain();
    binauralGain.gain.setValueAtTime(0.0001, now);
    binauralGain.gain.linearRampToValueAtTime(
      Math.max(0.0001, this.binauralVolume * BINAURAL_MAX_GAIN),
      now + 0.35
    );

    // Channel 0 = Left ear, Channel 1 = Right ear
    leftOsc.connect(merger, 0, 0);
    rightOsc.connect(merger, 0, 1);
    merger.connect(binauralGain);
    binauralGain.connect(this.masterGain);

    leftOsc.start(now);
    rightOsc.start(now);

    let disposed = false;
    this.binauralVoice = {
      leftOsc,
      rightOsc,
      gain: binauralGain,
      dispose: (fadeSeconds = 0.25) => {
        if (disposed) return;
        disposed = true;
        const t = ctx.currentTime;
        const fade = Math.max(0.02, fadeSeconds);
        holdParam(binauralGain.gain, t);
        binauralGain.gain.linearRampToValueAtTime(0.0001, t + fade);

        window.setTimeout(() => {
          safeStopNode(leftOsc);
          safeStopNode(rightOsc);
          safeDisconnect(leftOsc);
          safeDisconnect(rightOsc);
          safeDisconnect(merger);
          safeDisconnect(binauralGain);
        }, Math.ceil((fade + 0.06) * 1000));
      },
    };
  }

  // ---------------------------------------------------------------------------
  // 4. Procedural 100% Offline Nature & Healing Ambients
  // ---------------------------------------------------------------------------

  public setAmbientVolume(id: AmbientId, vol: number): void {
    const clamped = clamp(vol, 0, 1);
    this.ambientVolumes[id] = clamped;

    const existing = this.activeAmbients.get(id);

    if (clamped <= 0.001) {
      if (existing) {
        this.stopAmbientVoice(id, false);
      }
      return;
    }

    if (!this.playing) return;

    if (existing) {
      if (existing.stopTimer !== null) {
        window.clearTimeout(existing.stopTimer);
        existing.stopTimer = null;
      }
      if (this.ctx) {
        const now = this.ctx.currentTime;
        smoothParam(existing.gain.gain, clamped * AMBIENT_GAIN_SCALE[id], now, 0.08);
      }
    } else {
      this.startAmbientVoice(id, clamped);
    }
  }

  private startAmbientVoice(id: AmbientId, volume: number): void {
    if (this.activeAmbients.has(id)) return;
    const ctx = this.ensureContext();
    if (!this.masterGain) return;

    let graph: DisposableGraph;
    switch (id) {
      case 'rain':
        graph = this.createRainAmbient(ctx, this.masterGain);
        break;
      case 'ocean':
        graph = this.createOceanAmbient(ctx, this.masterGain);
        break;
      case 'forest':
        graph = this.createForestAmbient(ctx, this.masterGain);
        break;
      case 'fire':
        graph = this.createFireAmbient(ctx, this.masterGain);
        break;
      case 'bowls':
        graph = this.createBowlsAmbient(ctx, this.masterGain);
        break;
      case 'cosmic':
        graph = this.createCosmicAmbient(ctx, this.masterGain);
        break;
    }

    const now = ctx.currentTime;
    const target = Math.max(0.0001, volume * AMBIENT_GAIN_SCALE[id]);
    graph.gain.gain.setValueAtTime(0.0001, now);
    graph.gain.gain.linearRampToValueAtTime(target, now + 0.45);

    this.activeAmbients.set(id, {
      id,
      gain: graph.gain,
      stopTimer: null,
      updateRootHz: graph.updateRootHz,
      dispose: graph.dispose,
    });
  }

  private stopAmbientVoice(id: AmbientId, immediate: boolean): void {
    const voice = this.activeAmbients.get(id);
    if (!voice) return;

    if (voice.stopTimer !== null) {
      window.clearTimeout(voice.stopTimer);
      voice.stopTimer = null;
    }

    if (immediate || !this.ctx) {
      this.activeAmbients.delete(id);
      voice.dispose(true);
      return;
    }

    const now = this.ctx.currentTime;
    const fadeSeconds = 0.35;
    holdParam(voice.gain.gain, now);
    voice.gain.gain.linearRampToValueAtTime(0.0001, now + fadeSeconds);

    voice.stopTimer = window.setTimeout(() => {
      const current = this.activeAmbients.get(id);
      if (current === voice) {
        this.activeAmbients.delete(id);
      }
      voice.dispose(true);
    }, Math.ceil((fadeSeconds + 0.06) * 1000));
  }

  private getPinkNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.pinkNoiseBuffer && this.pinkNoiseBuffer.sampleRate === ctx.sampleRate) {
      return this.pinkNoiseBuffer;
    }
    const seconds = 4;
    const length = ctx.sampleRate * seconds;
    const fade = Math.min(Math.floor(ctx.sampleRate * 0.12), Math.floor(length / 4));
    const totalLength = length + fade;
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const raw = new Float32Array(totalLength);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < totalLength; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        raw[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.055;
        b6 = white * 0.115926;
      }
      this.writeSeamlessLoop(raw, buffer.getChannelData(ch), length, fade);
    }

    this.pinkNoiseBuffer = buffer;
    return buffer;
  }

  private getBrownNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.brownNoiseBuffer && this.brownNoiseBuffer.sampleRate === ctx.sampleRate) {
      return this.brownNoiseBuffer;
    }
    const seconds = 6;
    const length = ctx.sampleRate * seconds;
    const fade = Math.min(Math.floor(ctx.sampleRate * 0.2), Math.floor(length / 4));
    const totalLength = length + fade;
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const raw = new Float32Array(totalLength);
      let lastOut = 0;
      for (let i = 0; i < totalLength; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.02 * white) / 1.02;
        raw[i] = lastOut * 2.8;
      }
      this.writeSeamlessLoop(raw, buffer.getChannelData(ch), length, fade);
    }

    this.brownNoiseBuffer = buffer;
    return buffer;
  }

  private getWhiteNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.whiteNoiseBuffer && this.whiteNoiseBuffer.sampleRate === ctx.sampleRate) {
      return this.whiteNoiseBuffer;
    }
    const length = Math.floor(ctx.sampleRate * 0.25);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.whiteNoiseBuffer = buffer;
    return buffer;
  }

  private writeSeamlessLoop(
    raw: Float32Array,
    dest: Float32Array,
    length: number,
    fade: number
  ): void {
    // Equal-power crossfade of extra tail [length .. length + fade) into [0 .. fade)
    // so sample [length - 1] flows continuously into sample [0] (= raw[length]) with zero seam click.
    for (let i = 0; i < fade; i++) {
      const angle = (i / fade) * (Math.PI * 0.5);
      dest[i] = raw[i] * Math.sin(angle) + raw[length + i] * Math.cos(angle);
    }
    for (let i = fade; i < length; i++) {
      dest[i] = raw[i];
    }
  }

  private createRainAmbient(ctx: AudioContext, destination: AudioNode): DisposableGraph {
    const now = ctx.currentTime;
    const outGain = ctx.createGain();
    outGain.connect(destination);

    const src = ctx.createBufferSource();
    src.buffer = this.getPinkNoiseBuffer(ctx);
    src.loop = true;

    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.setValueAtTime(240, now);

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(1800, now);
    lowpass.Q.setValueAtTime(0.6, now);

    const shimmer = ctx.createBiquadFilter();
    shimmer.type = 'highshelf';
    shimmer.frequency.setValueAtTime(4200, now);
    shimmer.gain.setValueAtTime(3.5, now);

    // Subtle droplet filter modulation
    const dropLfo = ctx.createOscillator();
    dropLfo.type = 'sine';
    dropLfo.frequency.setValueAtTime(0.23, now);
    const dropDepth = ctx.createGain();
    dropDepth.gain.setValueAtTime(260, now);
    dropLfo.connect(dropDepth);
    dropDepth.connect(lowpass.frequency);

    src.connect(highpass);
    highpass.connect(lowpass);
    lowpass.connect(shimmer);
    shimmer.connect(outGain);

    src.start(now);
    dropLfo.start(now);

    // Gentle randomized droplet modulation
    let active = true;
    const dropletTimer = window.setInterval(() => {
      if (!active || ctx.state !== 'running') return;
      const t = ctx.currentTime;
      const targetCutoff = 1450 + Math.random() * 750;
      lowpass.frequency.setTargetAtTime(targetCutoff, t, 0.35);
    }, 1100);

    return {
      gain: outGain,
      dispose: () => {
        active = false;
        window.clearInterval(dropletTimer);
        safeStopNode(src);
        safeStopNode(dropLfo);
        safeDisconnect(src);
        safeDisconnect(dropLfo);
        safeDisconnect(dropDepth);
        safeDisconnect(highpass);
        safeDisconnect(lowpass);
        safeDisconnect(shimmer);
        safeDisconnect(outGain);
      },
    };
  }

  private createOceanAmbient(ctx: AudioContext, destination: AudioNode): DisposableGraph {
    const now = ctx.currentTime;
    const outGain = ctx.createGain();
    outGain.connect(destination);

    const src = ctx.createBufferSource();
    src.buffer = this.getBrownNoiseBuffer(ctx);
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    // Sweeps 220 Hz <-> 900 Hz around 560 Hz center (±340 Hz)
    filter.frequency.setValueAtTime(560, now);
    filter.Q.setValueAtTime(0.8, now);

    const waveGain = ctx.createGain();
    waveGain.gain.setValueAtTime(0.75, now);

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(0.11, now);

    const freqModGain = ctx.createGain();
    freqModGain.gain.setValueAtTime(340, now);

    const ampModGain = ctx.createGain();
    ampModGain.gain.setValueAtTime(0.25, now);

    lfo.connect(freqModGain);
    freqModGain.connect(filter.frequency);

    lfo.connect(ampModGain);
    ampModGain.connect(waveGain.gain);

    src.connect(filter);
    filter.connect(waveGain);
    waveGain.connect(outGain);

    src.start(now);
    lfo.start(now);

    return {
      gain: outGain,
      dispose: () => {
        safeStopNode(src);
        safeStopNode(lfo);
        safeDisconnect(src);
        safeDisconnect(lfo);
        safeDisconnect(freqModGain);
        safeDisconnect(ampModGain);
        safeDisconnect(filter);
        safeDisconnect(waveGain);
        safeDisconnect(outGain);
      },
    };
  }

  private createForestAmbient(ctx: AudioContext, destination: AudioNode): DisposableGraph {
    const now = ctx.currentTime;
    const outGain = ctx.createGain();
    outGain.connect(destination);

    // Gentle wind breeze through trees
    const src = ctx.createBufferSource();
    src.buffer = this.getPinkNoiseBuffer(ctx);
    src.loop = true;

    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    // Sweeps 350 Hz <-> 700 Hz around 525 Hz (±175 Hz)
    windFilter.frequency.setValueAtTime(525, now);
    windFilter.Q.setValueAtTime(1.1, now);

    const windLfo = ctx.createOscillator();
    windLfo.type = 'sine';
    windLfo.frequency.setValueAtTime(0.08, now);

    const windDepth = ctx.createGain();
    windDepth.gain.setValueAtTime(175, now);

    windLfo.connect(windDepth);
    windDepth.connect(windFilter.frequency);

    src.connect(windFilter);
    windFilter.connect(outGain);

    src.start(now);
    windLfo.start(now);

    // Occasional distant harmonic night-wind chime / soft cricket texture
    let active = true;
    let nextTimer: number | null = null;
    const chimePitches = [1056, 1320, 1584, 1760, 2112];

    const scheduleForestDetail = () => {
      if (!active) return;
      const delayMs = 2800 + Math.random() * 4200;
      nextTimer = window.setTimeout(() => {
        if (!active) return;
        if (ctx.state === 'running') {
          const t = ctx.currentTime;
          const isCricket = Math.random() > 0.45;

          if (isCricket) {
            // Soft distant evening cricket pulse (3 tiny harmonic chirps)
            const freq = 3850 + Math.random() * 450;
            const osc = ctx.createOscillator();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, t);

            const env = ctx.createGain();
            env.gain.setValueAtTime(0.0001, t);
            for (let i = 0; i < 3; i++) {
              const start = t + i * 0.095;
              env.gain.linearRampToValueAtTime(0.018, start + 0.02);
              env.gain.exponentialRampToValueAtTime(0.0001, start + 0.075);
            }

            const pan = ctx.createStereoPanner();
            pan.pan.setValueAtTime(Math.random() * 1.4 - 0.7, t);

            osc.connect(env);
            env.connect(pan);
            pan.connect(outGain);

            osc.start(t);
            osc.stop(t + 0.35);
            osc.onended = () => {
              safeDisconnect(osc);
              safeDisconnect(env);
              safeDisconnect(pan);
            };
          } else {
            // Soft distant harmonic wind chime
            const pitch = chimePitches[Math.floor(Math.random() * chimePitches.length)];
            const osc = ctx.createOscillator();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(pitch, t);

            const env = ctx.createGain();
            env.gain.setValueAtTime(0.0001, t);
            env.gain.linearRampToValueAtTime(0.032, t + 0.08);
            env.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);

            const pan = ctx.createStereoPanner();
            pan.pan.setValueAtTime(Math.random() * 1.2 - 0.6, t);

            osc.connect(env);
            env.connect(pan);
            pan.connect(outGain);

            osc.start(t);
            osc.stop(t + 2.5);
            osc.onended = () => {
              safeDisconnect(osc);
              safeDisconnect(env);
              safeDisconnect(pan);
            };
          }
        }
        scheduleForestDetail();
      }, delayMs);
    };

    scheduleForestDetail();

    return {
      gain: outGain,
      dispose: () => {
        active = false;
        if (nextTimer !== null) window.clearTimeout(nextTimer);
        safeStopNode(src);
        safeStopNode(windLfo);
        safeDisconnect(src);
        safeDisconnect(windLfo);
        safeDisconnect(windDepth);
        safeDisconnect(windFilter);
        safeDisconnect(outGain);
      },
    };
  }

  private createFireAmbient(ctx: AudioContext, destination: AudioNode): DisposableGraph {
    const now = ctx.currentTime;
    const outGain = ctx.createGain();
    outGain.connect(destination);

    // Deep warm brown-noise hearth rumble (lowpass 180 Hz)
    const rumbleSrc = ctx.createBufferSource();
    rumbleSrc.buffer = this.getBrownNoiseBuffer(ctx);
    rumbleSrc.loop = true;

    const rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = 'lowpass';
    rumbleFilter.frequency.setValueAtTime(180, now);
    rumbleFilter.Q.setValueAtTime(0.7, now);

    const rumbleGain = ctx.createGain();
    rumbleGain.gain.setValueAtTime(0.9, now);

    rumbleSrc.connect(rumbleFilter);
    rumbleFilter.connect(rumbleGain);
    rumbleGain.connect(outGain);
    rumbleSrc.start(now);

    // Procedural ember crackle generator
    const crackleBuffer = this.getWhiteNoiseBuffer(ctx);
    let active = true;
    const crackleTimer = window.setInterval(() => {
      if (!active || ctx.state !== 'running') return;
      if (Math.random() > 0.58) return;

      const t = ctx.currentTime + Math.random() * 0.08;
      const burst = ctx.createBufferSource();
      burst.buffer = crackleBuffer;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1800 + Math.random() * 3400, t);
      bp.Q.setValueAtTime(2.5 + Math.random() * 3, t);

      const env = ctx.createGain();
      const peak = 0.08 + Math.random() * 0.14;
      const dur = 0.012 + Math.random() * 0.025;
      env.gain.setValueAtTime(0.0001, t);
      env.gain.linearRampToValueAtTime(peak, t + 0.003);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dur);

      const pan = ctx.createStereoPanner();
      pan.pan.setValueAtTime(Math.random() * 0.9 - 0.45, t);

      burst.connect(bp);
      bp.connect(env);
      env.connect(pan);
      pan.connect(outGain);

      burst.start(t, Math.random() * 0.1, dur + 0.01);
      burst.onended = () => {
        safeDisconnect(burst);
        safeDisconnect(bp);
        safeDisconnect(env);
        safeDisconnect(pan);
      };
    }, 160);

    return {
      gain: outGain,
      dispose: () => {
        active = false;
        window.clearInterval(crackleTimer);
        safeStopNode(rumbleSrc);
        safeDisconnect(rumbleSrc);
        safeDisconnect(rumbleFilter);
        safeDisconnect(rumbleGain);
        safeDisconnect(outGain);
      },
    };
  }

  private createBowlsAmbient(ctx: AudioContext, destination: AudioNode): DisposableGraph {
    const outGain = ctx.createGain();
    outGain.connect(destination);

    // Pure Just Intonation intervals locked dynamically to the folded Solfeggio root
    const ratios = [1, 1.25, 1.5];
    let index = 0;
    let active = true;
    let nextTimer: number | null = null;
    const activeOscs = new Set<OscillatorNode>();

    const triggerBowlStrike = () => {
      if (!active || ctx.state !== 'running') return;
      const t = ctx.currentTime;
      const fRoot = foldToOctave(this.currentFrequencyHz ?? 216, 130, 260);
      const baseHz = fRoot * ratios[index % ratios.length];
      index += 1;

      const decaySec = 7.0;
      const strikeBus = ctx.createGain();
      strikeBus.gain.setValueAtTime(0.0001, t);
      strikeBus.gain.linearRampToValueAtTime(0.45, t + 0.04);
      strikeBus.gain.exponentialRampToValueAtTime(0.0001, t + decaySec);

      const pan = ctx.createStereoPanner();
      pan.pan.setValueAtTime((Math.random() - 0.5) * 0.5, t);

      strikeBus.connect(pan);
      pan.connect(outGain);

      // 3 inharmonic partials + slow beating companion (+1.2 Hz)
      const partials: Array<{ freq: number; amp: number }> = [
        { freq: baseHz, amp: 0.52 },
        { freq: baseHz + 1.2, amp: 0.34 },
        { freq: baseHz * 2.756, amp: 0.16 },
        { freq: baseHz * 5.404, amp: 0.06 },
      ];

      const oscs: OscillatorNode[] = [];
      const gains: GainNode[] = [];

      for (const p of partials) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(p.freq, t);

        const g = ctx.createGain();
        g.gain.setValueAtTime(p.amp, t);

        osc.connect(g);
        g.connect(strikeBus);

        osc.start(t);
        osc.stop(t + decaySec + 0.15);

        activeOscs.add(osc);
        oscs.push(osc);
        gains.push(g);
      }

      oscs[0].onended = () => {
        oscs.forEach((o) => {
          activeOscs.delete(o);
          safeDisconnect(o);
        });
        gains.forEach(safeDisconnect);
        safeDisconnect(strikeBus);
        safeDisconnect(pan);
      };
    };

    const scheduleNext = (initialDelayMs?: number) => {
      if (!active) return;
      const delayMs = initialDelayMs ?? 6000 + Math.random() * 3000;
      nextTimer = window.setTimeout(() => {
        if (!active) return;
        triggerBowlStrike();
        scheduleNext();
      }, delayMs);
    };

    // Soft initial strike quickly so user hears the bowl immediately
    scheduleNext(350);

    return {
      gain: outGain,
      dispose: () => {
        active = false;
        if (nextTimer !== null) window.clearTimeout(nextTimer);
        activeOscs.forEach((osc) => {
          safeStopNode(osc);
          safeDisconnect(osc);
        });
        activeOscs.clear();
        safeDisconnect(outGain);
      },
    };
  }

  private createCosmicAmbient(ctx: AudioContext, destination: AudioNode): DisposableGraph {
    const now = ctx.currentTime;
    const outGain = ctx.createGain();
    outGain.connect(destination);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, now);
    filter.Q.setValueAtTime(1.2, now);
    filter.connect(outGain);

    // Slow 0.05 Hz filter sweep (220 Hz <-> 620 Hz)
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(0.05, now);
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.setValueAtTime(200, now);
    lfo.connect(lfoDepth);
    lfoDepth.connect(filter.frequency);

    const fRoot = foldToOctave(this.currentFrequencyHz ?? 216, 130, 260);
    const oscConfigs: Array<{
      type: OscillatorType;
      ratio: number;
      detuneHz: number;
      gain: number;
    }> = [
      { type: 'sine', ratio: 0.5, detuneHz: 0, gain: 0.48 },
      { type: 'triangle', ratio: 0.75, detuneHz: 0, gain: 0.22 },
      { type: 'sine', ratio: 1.0, detuneHz: 0, gain: 0.2 },
      { type: 'sine', ratio: 0.5, detuneHz: 0.45, gain: 0.18 },
    ];

    const oscs: OscillatorNode[] = [];
    const gains: GainNode[] = [];

    for (const cfg of oscConfigs) {
      const osc = ctx.createOscillator();
      osc.type = cfg.type;
      osc.frequency.setValueAtTime(fRoot * cfg.ratio + cfg.detuneHz, now);

      const g = ctx.createGain();
      g.gain.setValueAtTime(cfg.gain, now);

      osc.connect(g);
      g.connect(filter);
      osc.start(now);

      oscs.push(osc);
      gains.push(g);
    }

    lfo.start(now);

    return {
      gain: outGain,
      updateRootHz: (hz: number | null) => {
        const t = ctx.currentTime;
        const nextRoot = foldToOctave(hz ?? 216, 130, 260);
        oscConfigs.forEach((cfg, idx) => {
          oscs[idx].frequency.setTargetAtTime(nextRoot * cfg.ratio + cfg.detuneHz, t, 0.25);
        });
      },
      dispose: () => {
        safeStopNode(lfo);
        oscs.forEach(safeStopNode);
        safeDisconnect(lfo);
        safeDisconnect(lfoDepth);
        oscs.forEach(safeDisconnect);
        gains.forEach(safeDisconnect);
        safeDisconnect(filter);
        safeDisconnect(outGain);
      },
    };
  }

  // ---------------------------------------------------------------------------
  // 4b. Generative Just-Intonation Meditation Music
  // ---------------------------------------------------------------------------

  private ensureMusicEngine(): GenerativeMusicEngine | null {
    if (this.currentMusicStyle === 'none') return null;
    const ctx = this.ensureContext();
    if (!this.masterGain) return null;
    if (!this.musicEngine) {
      this.musicEngine = new GenerativeMusicEngine(ctx, this.masterGain);
      this.musicEngine.setRootHz(this.currentFrequencyHz);
      this.musicEngine.setVolume(this.musicVolume);
      this.musicEngine.setStyle(this.currentMusicStyle);
    }
    return this.musicEngine;
  }

  private disposeMusicEngine(fadeMs = 550): void {
    const engineToDispose = this.musicEngine;
    if (!engineToDispose) return;
    this.musicEngine = null;

    engineToDispose.pause();
    window.setTimeout(() => {
      engineToDispose.dispose();
    }, fadeMs);
  }

  public setMusicStyle(style: MusicStyleId): void {
    this.currentMusicStyle = style;

    if (style === 'none') {
      this.disposeMusicEngine(550);
      return;
    }

    // Generative and real .m4a music tracks are mutually exclusive
    if (this.currentTrackUrl !== null || this.activeTrackVoice !== null) {
      void this.setMusicTrack(null);
    }

    if (this.playing) {
      const engine = this.ensureMusicEngine();
      if (engine) {
        engine.setRootHz(this.currentFrequencyHz);
        engine.setVolume(this.musicVolume);
        engine.setStyle(style);
        engine.start();
      }
    } else if (this.musicEngine) {
      this.musicEngine.setStyle(style);
    }
  }

  public setMusicVolume(vol: number): void {
    this.musicVolume = clamp(vol, 0, 1);
    this.musicEngine?.setVolume(this.musicVolume);

    if (this.ctx && this.musicTrackGain) {
      const now = this.ctx.currentTime;
      const target = this.musicVolume * MUSIC_TRACK_MAX_GAIN;
      smoothParam(this.musicTrackGain.gain, target, now, 0.05);
    }
  }

  // ---------------------------------------------------------------------------
  // 4c. Bundled .m4a Real Music Track Player (Gapless, iOS-Safari-safe)
  // ---------------------------------------------------------------------------

  public async setMusicTrack(
    url: string | null,
    onLoadingChange?: (loading: boolean) => void
  ): Promise<void> {
    if (url === null) {
      this.trackRequestId += 1;
      if (this.trackAbortController) {
        this.trackAbortController.abort();
        this.trackAbortController = null;
      }
      if (this.activeTrackVoice) {
        this.activeTrackVoice.dispose(0.5);
        this.activeTrackVoice = null;
      }
      this.currentTrackBuffer = null;
      this.currentTrackUrl = null;
      this.trackPauseOffset = 0;
      return;
    }

    // Automatically disable generative music so real track and generative never overlap,
    // and fully tear down ConvolverNode + delay loop for 0% CPU overhead
    this.currentMusicStyle = 'none';
    this.disposeMusicEngine(550);

    // Already loaded and playing this exact track -> no-op
    if (url === this.currentTrackUrl && this.currentTrackBuffer) {
      if (this.activeTrackVoice) return;
      if (this.playing) {
        this.startTrackVoice(this.currentTrackBuffer, this.trackPauseOffset, 0.7);
      }
      return;
    }

    const reqId = ++this.trackRequestId;
    if (this.trackAbortController) {
      this.trackAbortController.abort();
    }
    const controller = new AbortController();
    this.trackAbortController = controller;

    this.currentTrackUrl = url;
    this.trackPauseOffset = 0;

    onLoadingChange?.(true);
    try {
      const ctx = this.ensureContext();
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} fetching music track: ${url}`);
      }
      const arrayBuf = await response.arrayBuffer();
      if (reqId !== this.trackRequestId) return;

      const decoded = await ctx.decodeAudioData(arrayBuf);
      if (reqId !== this.trackRequestId) return;

      // Strict 1-buffer RAM limit: replace previous AudioBuffer reference
      this.currentTrackBuffer = decoded;
      this.currentTrackUrl = url;
      this.trackPauseOffset = 0;

      if (this.playing) {
        this.startTrackVoice(decoded, 0, 0.7);
      } else if (this.activeTrackVoice) {
        this.activeTrackVoice.dispose(0.35);
        this.activeTrackVoice = null;
      }
    } catch (err) {
      const isAbort =
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error && err.name === 'AbortError');
      if (!isAbort) {
        console.error('[AudioEngine] Failed to load music track:', err);
      }
    } finally {
      if (this.trackAbortController === controller) {
        this.trackAbortController = null;
      }
      onLoadingChange?.(false);
    }
  }

  private startTrackVoice(
    buffer: AudioBuffer,
    offsetSeconds: number,
    fadeInSeconds = 0.7
  ): void {
    const ctx = this.ensureContext();
    if (!this.musicTrackGain) return;

    // Crossfade out previous source cleanly
    if (this.activeTrackVoice) {
      this.activeTrackVoice.dispose(0.7);
      this.activeTrackVoice = null;
    }

    const now = ctx.currentTime;
    const loopStart = Math.min(0.045, buffer.duration * 0.05);
    const loopEnd = Math.min(
      buffer.duration,
      Math.max(loopStart + 0.1, buffer.duration - 0.045)
    );
    const safeOffset =
      offsetSeconds >= loopStart && offsetSeconds < loopEnd - 0.01
        ? offsetSeconds
        : loopStart;

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = loopStart;
    source.loopEnd = loopEnd;

    const sourceGain = ctx.createGain();
    sourceGain.gain.setValueAtTime(0.0001, now);
    sourceGain.gain.linearRampToValueAtTime(1, now + Math.max(0.02, fadeInSeconds));

    source.connect(sourceGain);
    sourceGain.connect(this.musicTrackGain);
    source.start(now, safeOffset);

    let disposed = false;
    this.activeTrackVoice = {
      source,
      gain: sourceGain,
      startedAt: now,
      startOffset: safeOffset,
      loopStart,
      loopEnd,
      dispose: (fadeSeconds = 0.7) => {
        if (disposed) return;
        disposed = true;
        const t = ctx.currentTime;
        const fade = Math.max(0.02, fadeSeconds);
        holdParam(sourceGain.gain, t);
        sourceGain.gain.linearRampToValueAtTime(0, t + fade);

        window.setTimeout(() => {
          safeStopNode(source);
          safeDisconnect(source);
          safeDisconnect(sourceGain);
        }, Math.ceil((fade + 0.05) * 1000));
      },
    };
  }

  // ---------------------------------------------------------------------------
  // 5. Offline Georgian Narration Player
  // ---------------------------------------------------------------------------

  public playNarration(
    url: string,
    onEnded?: () => void,
    onTimeUpdate?: (current: number, duration: number) => void
  ): void {
    this.stopNarration();

    const audio = new Audio(url);
    audio.preload = 'auto';
    audio.volume = this.narrationVolume;

    this.narrationEndedHandler = () => {
      onEnded?.();
    };
    this.narrationTimeHandler = () => {
      const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
      onTimeUpdate?.(audio.currentTime || 0, duration);
    };

    audio.addEventListener('ended', this.narrationEndedHandler);
    audio.addEventListener('timeupdate', this.narrationTimeHandler);
    audio.addEventListener('loadedmetadata', this.narrationTimeHandler);

    this.narrationAudio = audio;
    void audio.play().catch(() => {
      // Autoplay or missing local file handled gracefully without crashing app
    });
  }

  public pauseNarration(): void {
    if (this.narrationAudio && !this.narrationAudio.paused) {
      this.narrationAudio.pause();
    }
  }

  public resumeNarration(): void {
    if (this.narrationAudio && this.narrationAudio.paused) {
      void this.narrationAudio.play().catch(() => {});
    }
  }

  public stopNarration(): void {
    if (!this.narrationAudio) return;

    const audio = this.narrationAudio;
    audio.pause();
    try {
      audio.currentTime = 0;
    } catch {
      // Ignore if not yet seekable
    }

    if (this.narrationEndedHandler) {
      audio.removeEventListener('ended', this.narrationEndedHandler);
    }
    if (this.narrationTimeHandler) {
      audio.removeEventListener('timeupdate', this.narrationTimeHandler);
      audio.removeEventListener('loadedmetadata', this.narrationTimeHandler);
    }

    audio.src = '';
    audio.load();

    this.narrationAudio = null;
    this.narrationEndedHandler = null;
    this.narrationTimeHandler = null;
  }

  public seekNarration(seconds: number): void {
    if (!this.narrationAudio || !Number.isFinite(seconds)) return;
    const duration = Number.isFinite(this.narrationAudio.duration)
      ? this.narrationAudio.duration
      : seconds;
    this.narrationAudio.currentTime = clamp(seconds, 0, Math.max(0, duration));
  }

  public setNarrationVolume(vol: number): void {
    this.narrationVolume = clamp(vol, 0, 1);
    if (this.narrationAudio) {
      this.narrationAudio.volume = this.narrationVolume;
    }
  }

  // ---------------------------------------------------------------------------
  // 6. Pranayama Breath Cue Chime
  // ---------------------------------------------------------------------------

  public playBreathCue(phase: 'inhale' | 'hold' | 'exhale' | 'pause'): void {
    if (phase === 'pause') return;

    const ctx = this.ensureContext();
    if (!this.compressor) return;

    const now = ctx.currentTime;
    const cueOut = ctx.createGain();
    const peakGain = Math.max(0.25, this.masterVolume) * 0.14;

    const fundOsc = ctx.createOscillator();
    fundOsc.type = 'sine';

    const shimmerOsc = ctx.createOscillator();
    shimmerOsc.type = 'sine';

    const shimmerGain = ctx.createGain();
    shimmerGain.gain.setValueAtTime(0.18, now);

    let duration = 1.4;

    if (phase === 'inhale') {
      fundOsc.frequency.setValueAtTime(528, now);
      fundOsc.frequency.exponentialRampToValueAtTime(556, now + 0.55);
      shimmerOsc.frequency.setValueAtTime(1056, now);
      duration = 1.45;
    } else if (phase === 'hold') {
      fundOsc.frequency.setValueAtTime(639, now);
      shimmerOsc.frequency.setValueAtTime(1278, now);
      duration = 1.25;
    } else {
      // 'exhale'
      fundOsc.frequency.setValueAtTime(396, now);
      fundOsc.frequency.exponentialRampToValueAtTime(374, now + 0.65);
      shimmerOsc.frequency.setValueAtTime(792, now);
      shimmerGain.gain.setValueAtTime(0.1, now);
      duration = 1.65;
    }

    cueOut.gain.setValueAtTime(0.0001, now);
    cueOut.gain.linearRampToValueAtTime(peakGain, now + 0.035);
    cueOut.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    fundOsc.connect(cueOut);
    shimmerOsc.connect(shimmerGain);
    shimmerGain.connect(cueOut);
    cueOut.connect(this.compressor);

    fundOsc.start(now);
    shimmerOsc.start(now);
    fundOsc.stop(now + duration + 0.06);
    shimmerOsc.stop(now + duration + 0.06);

    fundOsc.onended = () => {
      safeDisconnect(fundOsc);
      safeDisconnect(shimmerOsc);
      safeDisconnect(shimmerGain);
      safeDisconnect(cueOut);
    };
  }

  // ---------------------------------------------------------------------------
  // 7. Global Play/Pause & MediaSession
  // ---------------------------------------------------------------------------

  public start(): void {
    if (this.pauseCleanupTimer !== null) {
      window.clearTimeout(this.pauseCleanupTimer);
      this.pauseCleanupTimer = null;
    }

    const ctx = this.ensureContext();
    this.playing = true;

    // Spin up Solfeggio tone if selected
    if (this.currentFrequencyHz !== null && !this.solfeggioVoice) {
      this.rebuildSolfeggioVoice();
    }

    // Spin up Binaural beats if selected
    if (this.currentBrainwave !== 'none' && !this.binauralVoice) {
      this.startBinauralVoice(
        this.currentCarrierHz,
        BRAINWAVE_BEAT_HZ[this.currentBrainwave]
      );
    }

    // Spin up any ambients with volume > 0
    (Object.keys(this.ambientVolumes) as AmbientId[]).forEach((id) => {
      const vol = this.ambientVolumes[id];
      if (vol > 0.001) {
        const existing = this.activeAmbients.get(id);
        if (existing) {
          if (existing.stopTimer !== null) {
            window.clearTimeout(existing.stopTimer);
            existing.stopTimer = null;
          }
          smoothParam(existing.gain.gain, vol * AMBIENT_GAIN_SCALE[id], ctx.currentTime, 0.08);
        } else {
          this.startAmbientVoice(id, vol);
        }
      }
    });

    // Spin up generative music if a style is selected
    if (this.currentMusicStyle !== 'none') {
      const engine = this.ensureMusicEngine();
      if (engine) {
        engine.setRootHz(this.currentFrequencyHz);
        engine.setVolume(this.musicVolume);
        engine.setStyle(this.currentMusicStyle);
        engine.start();
      }
    }

    // Resume or reload bundled .m4a music track if selected
    if (this.currentTrackUrl) {
      if (this.currentTrackBuffer && !this.activeTrackVoice) {
        this.startTrackVoice(this.currentTrackBuffer, this.trackPauseOffset, 0.45);
      } else if (!this.currentTrackBuffer && !this.trackAbortController) {
        void this.setMusicTrack(this.currentTrackUrl);
      }
    }

    this.fadeMasterTo(this.masterVolume, 0.45);
    this.setMediaSessionPlaybackState('playing');
  }

  public pause(): void {
    if (!this.playing) return;
    this.playing = false;

    this.musicEngine?.pause();

    const fadeSec = 0.35;

    // Record loop-window pause offset and stop active track source (keeping buffer in RAM)
    if (this.activeTrackVoice) {
      if (this.ctx) {
        const v = this.activeTrackVoice;
        const elapsed = Math.max(0, this.ctx.currentTime - v.startedAt);
        const loopLen = v.loopEnd - v.loopStart;
        const rawPos = v.startOffset + elapsed;
        if (loopLen > 0 && rawPos >= v.loopStart) {
          this.trackPauseOffset = v.loopStart + ((rawPos - v.loopStart) % loopLen);
        } else {
          this.trackPauseOffset = Math.min(rawPos, v.loopEnd);
        }
      }
      this.activeTrackVoice.dispose(fadeSec);
      this.activeTrackVoice = null;
    }

    this.fadeMasterTo(0.0001, fadeSec);
    this.setMediaSessionPlaybackState('paused');

    if (this.pauseCleanupTimer !== null) {
      window.clearTimeout(this.pauseCleanupTimer);
    }

    // After fade-out completes, tear down active oscillators & ambient timers to save Android battery
    this.pauseCleanupTimer = window.setTimeout(() => {
      this.pauseCleanupTimer = null;
      if (this.playing) return;

      if (this.solfeggioVoice) {
        this.solfeggioVoice.dispose(0.02);
        this.solfeggioVoice = null;
      }
      if (this.binauralVoice) {
        this.binauralVoice.dispose(0.02);
        this.binauralVoice = null;
      }
      if (this.musicEngine) {
        this.musicEngine.dispose();
        this.musicEngine = null;
      }
      Array.from(this.activeAmbients.keys()).forEach((id) => {
        this.stopAmbientVoice(id, true);
      });
    }, Math.ceil((fadeSec + 0.08) * 1000));
  }

  public stopAll(): void {
    if (this.pauseCleanupTimer !== null) {
      window.clearTimeout(this.pauseCleanupTimer);
      this.pauseCleanupTimer = null;
    }

    this.playing = false;
    this.stopNarration();
    this.disposeMusicEngine(400);

    // Stop active music track, abort any in-flight fetch, and release decoded buffer
    this.trackRequestId += 1;
    if (this.trackAbortController) {
      this.trackAbortController.abort();
      this.trackAbortController = null;
    }
    if (this.activeTrackVoice) {
      this.activeTrackVoice.dispose(0.25);
      this.activeTrackVoice = null;
    }
    this.currentTrackBuffer = null;
    this.currentTrackUrl = null;
    this.trackPauseOffset = 0;

    if (this.solfeggioVoice) {
      this.solfeggioVoice.dispose(0.25);
      this.solfeggioVoice = null;
    }
    if (this.binauralVoice) {
      this.binauralVoice.dispose(0.25);
      this.binauralVoice = null;
    }
    Array.from(this.activeAmbients.keys()).forEach((id) => {
      this.stopAmbientVoice(id, false);
    });

    this.fadeMasterTo(0.0001, 0.25);
    this.setMediaSessionPlaybackState('none');
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  public updateMediaSession(title: string, subtitle: string, artworkUrl?: string): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;

    try {
      if (typeof MediaMetadata !== 'undefined') {
        navigator.mediaSession.metadata = new MediaMetadata({
          title,
          artist: subtitle,
          album: 'Solfeggio',
          artwork: artworkUrl
            ? [{ src: artworkUrl, sizes: '512x512', type: 'image/png' }]
            : [],
        });
      }

      if (!this.mediaSessionRegistered) {
        this.mediaSessionRegistered = true;
        navigator.mediaSession.setActionHandler('play', () => {
          this.start();
        });
        navigator.mediaSession.setActionHandler('pause', () => {
          this.pause();
        });
        navigator.mediaSession.setActionHandler('stop', () => {
          this.stopAll();
        });
      }
    } catch {
      // MediaSession partially unsupported on some WebViews
    }
  }

  private setMediaSessionPlaybackState(state: MediaSessionPlaybackState): void {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.playbackState = state;
    } catch {
      // Ignore
    }
  }
}

export const audioEngine = new SolfeggioAudioEngine();
