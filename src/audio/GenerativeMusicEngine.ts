import type { MusicStyleId } from '../types';

const MUSIC_MAX_GAIN = 0.82;
const DEFAULT_ROOT_HZ = 216;

// Pure Just Intonation scale ratios locked to the folded Solfeggio root
const JI_RATIOS = [1, 9 / 8, 5 / 4, 4 / 3, 3 / 2, 5 / 3, 2, 9 / 4, 5 / 2, 3] as const;

// Pentatonic Just Intonation subset (zero dissonance with any Solfeggio tone)
const JI_PENTATONIC = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2, 9 / 4, 5 / 2, 3] as const;

interface StyleController {
  onRootChange?: (rootHz: number, now: number) => void;
  dispose: (fadeSeconds?: number) => void;
}

interface TrackedOsc {
  osc: OscillatorNode;
  ratio: number;
  detuneHz?: number;
}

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

function smoothParam(param: AudioParam, target: number, now: number, tc = 0.06): void {
  holdParam(param, now);
  param.setTargetAtTime(target, now, tc);
}

function safeStop(node: AudioScheduledSourceNode): void {
  try {
    node.stop();
  } catch {
    // Already stopped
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

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function pickRandom<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

/**
 * Folds any positive frequency by exact powers of 2 into [minHz, maxHz].
 * Keeps exact octave harmonic lock with any Solfeggio frequency.
 */
export function foldToOctave(hz: number, minHz = 130, maxHz = 260): number {
  if (!Number.isFinite(hz) || hz <= 0) return DEFAULT_ROOT_HZ;
  let value = hz;
  let guard = 0;
  while (value < minHz && guard < 16) {
    value *= 2;
    guard++;
  }
  while (value > maxHz && guard < 32) {
    value /= 2;
    guard++;
  }
  return value;
}

export class GenerativeMusicEngine {
  private readonly ctx: AudioContext;
  private readonly destination: AudioNode;

  // Master music bus & FX graph
  private readonly musicGain: GainNode;
  private readonly styleBus: GainNode;
  private readonly dryGain: GainNode;

  // 3.0s Stereo procedural convolution reverb
  private readonly reverbSend: GainNode;
  private readonly convolver: ConvolverNode;
  private readonly reverbLowpass: BiquadFilterNode;

  // Stereo ping-pong echo delay feeding into reverb
  private readonly delaySend: GainNode;
  private readonly delayL: DelayNode;
  private readonly delayR: DelayNode;
  private readonly delayFilterL: BiquadFilterNode;
  private readonly delayFilterR: BiquadFilterNode;
  private readonly delayFeedbackL: GainNode;
  private readonly delayFeedbackR: GainNode;
  private readonly delayPanL: StereoPannerNode;
  private readonly delayPanR: StereoPannerNode;
  private readonly delayToReverb: GainNode;

  // Cached pink noise buffer for airy flute breath
  private pinkNoiseBuffer: AudioBuffer | null = null;

  // Engine state
  private playing = false;
  private disposed = false;
  private volume = 0.55;
  private style: MusicStyleId = 'none';
  private rootHz = DEFAULT_ROOT_HZ;

  private activeController: StyleController | null = null;
  private pauseCleanupTimer: number | null = null;

  constructor(ctx: AudioContext, destination: AudioNode) {
    this.ctx = ctx;
    this.destination = destination;
    const now = ctx.currentTime;

    // Master music gain -> destination
    this.musicGain = ctx.createGain();
    this.musicGain.gain.setValueAtTime(0.0001, now);
    this.musicGain.connect(this.destination);

    // Internal bus where all styles sum
    this.styleBus = ctx.createGain();
    this.styleBus.gain.setValueAtTime(1.0, now);

    // Dry path (present & intimate)
    this.dryGain = ctx.createGain();
    this.dryGain.gain.setValueAtTime(0.92, now);
    this.styleBus.connect(this.dryGain);
    this.dryGain.connect(this.musicGain);

    // 1.4s Stereo procedural warm-room convolution reverb (~24% wet)
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.setValueAtTime(0.24, now);

    this.convolver = ctx.createConvolver();
    this.convolver.normalize = true;
    this.convolver.buffer = this.createConcertHallIR(1.4, 3500);

    this.reverbLowpass = ctx.createBiquadFilter();
    this.reverbLowpass.type = 'lowpass';
    this.reverbLowpass.frequency.setValueAtTime(3500, now);
    this.reverbLowpass.Q.setValueAtTime(0.7, now);

    this.styleBus.connect(this.reverbSend);
    this.reverbSend.connect(this.convolver);
    this.convolver.connect(this.reverbLowpass);
    this.reverbLowpass.connect(this.musicGain);

    // Subtle stereo ping-pong echo delay (0.42s, 0.28 feedback, 2200 Hz LP, ~12% wet)
    this.delaySend = ctx.createGain();
    this.delaySend.gain.setValueAtTime(0.12, now);

    this.delayL = ctx.createDelay(1.0);
    this.delayL.delayTime.setValueAtTime(0.42, now);

    this.delayR = ctx.createDelay(1.0);
    this.delayR.delayTime.setValueAtTime(0.42, now);

    this.delayFilterL = ctx.createBiquadFilter();
    this.delayFilterL.type = 'lowpass';
    this.delayFilterL.frequency.setValueAtTime(2200, now);
    this.delayFilterL.Q.setValueAtTime(0.7, now);

    this.delayFilterR = ctx.createBiquadFilter();
    this.delayFilterR.type = 'lowpass';
    this.delayFilterR.frequency.setValueAtTime(2200, now);
    this.delayFilterR.Q.setValueAtTime(0.7, now);

    this.delayFeedbackL = ctx.createGain();
    this.delayFeedbackL.gain.setValueAtTime(0.28, now);

    this.delayFeedbackR = ctx.createGain();
    this.delayFeedbackR.gain.setValueAtTime(0.28, now);

    this.delayPanL = ctx.createStereoPanner();
    this.delayPanL.pan.setValueAtTime(-0.55, now);

    this.delayPanR = ctx.createStereoPanner();
    this.delayPanR.pan.setValueAtTime(0.55, now);

    this.delayToReverb = ctx.createGain();
    this.delayToReverb.gain.setValueAtTime(0.20, now);

    // Ping-pong routing: styleBus -> delaySend -> delayL -> filterL -> panL -> musicGain
    //                                                filterL -> feedbackL -> delayR -> filterR -> panR -> musicGain
    //                                                filterR -> feedbackR -> delayL
    this.styleBus.connect(this.delaySend);
    this.delaySend.connect(this.delayL);

    this.delayL.connect(this.delayFilterL);
    this.delayFilterL.connect(this.delayPanL);
    this.delayPanL.connect(this.musicGain);
    this.delayFilterL.connect(this.delayToReverb);

    this.delayFilterL.connect(this.delayFeedbackL);
    this.delayFeedbackL.connect(this.delayR);

    this.delayR.connect(this.delayFilterR);
    this.delayFilterR.connect(this.delayPanR);
    this.delayPanR.connect(this.musicGain);
    this.delayFilterR.connect(this.delayToReverb);

    this.delayFilterR.connect(this.delayFeedbackR);
    this.delayFeedbackR.connect(this.delayL);

    // Feed delay tails gently into reverb for ethereal depth
    this.delayToReverb.connect(this.convolver);
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  public setRootHz(hz: number | null): void {
    if (this.disposed) return;
    const nextRoot = foldToOctave(hz ?? DEFAULT_ROOT_HZ, 130, 260);
    if (Math.abs(nextRoot - this.rootHz) < 0.001) return;
    this.rootHz = nextRoot;

    if (this.activeController?.onRootChange) {
      this.activeController.onRootChange(this.rootHz, this.ctx.currentTime);
    }
  }

  public setStyle(style: MusicStyleId): void {
    if (this.disposed) return;
    if (this.style === style && (this.activeController !== null || style === 'none' || !this.playing)) {
      return;
    }

    this.style = style;

    if (style === 'none') {
      this.teardownActiveStyle(0.45);
      return;
    }

    if (this.playing) {
      this.activateStyle(style);
    }
  }

  public setVolume(vol: number): void {
    if (this.disposed) return;
    this.volume = clamp(vol, 0, 1);

    if (this.playing) {
      const now = this.ctx.currentTime;
      const target = Math.max(0.0001, this.volume * MUSIC_MAX_GAIN);
      smoothParam(this.musicGain.gain, target, now, 0.06);
    }
  }

  public start(): void {
    if (this.disposed) return;

    if (this.pauseCleanupTimer !== null) {
      window.clearTimeout(this.pauseCleanupTimer);
      this.pauseCleanupTimer = null;
    }

    this.playing = true;

    const now = this.ctx.currentTime;
    const target = Math.max(0.0001, this.volume * MUSIC_MAX_GAIN);
    holdParam(this.musicGain.gain, now);
    this.musicGain.gain.linearRampToValueAtTime(target, now + 0.5);

    if (this.style !== 'none' && !this.activeController) {
      this.activateStyle(this.style);
    }
  }

  public pause(): void {
    if (this.disposed) return;
    this.playing = false;

    const now = this.ctx.currentTime;
    const fadeSec = 0.35;
    holdParam(this.musicGain.gain, now);
    this.musicGain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);

    if (this.pauseCleanupTimer !== null) {
      window.clearTimeout(this.pauseCleanupTimer);
    }

    this.pauseCleanupTimer = window.setTimeout(() => {
      this.pauseCleanupTimer = null;
      if (this.playing) return;
      this.teardownActiveStyle(0.02);
    }, Math.ceil((fadeSec + 0.06) * 1000));
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.playing = false;

    if (this.pauseCleanupTimer !== null) {
      window.clearTimeout(this.pauseCleanupTimer);
      this.pauseCleanupTimer = null;
    }

    this.teardownActiveStyle(0.01);

    safeDisconnect(this.styleBus);
    safeDisconnect(this.dryGain);
    safeDisconnect(this.reverbSend);
    safeDisconnect(this.convolver);
    safeDisconnect(this.reverbLowpass);
    safeDisconnect(this.delaySend);
    safeDisconnect(this.delayL);
    safeDisconnect(this.delayR);
    safeDisconnect(this.delayFilterL);
    safeDisconnect(this.delayFilterR);
    safeDisconnect(this.delayFeedbackL);
    safeDisconnect(this.delayFeedbackR);
    safeDisconnect(this.delayPanL);
    safeDisconnect(this.delayPanR);
    safeDisconnect(this.delayToReverb);
    safeDisconnect(this.musicGain);

    this.pinkNoiseBuffer = null;
  }

  // ---------------------------------------------------------------------------
  // Style Lifecycle Management
  // ---------------------------------------------------------------------------

  private activateStyle(style: Exclude<MusicStyleId, 'none'>): void {
    this.teardownActiveStyle(0.4);

    switch (style) {
      case 'piano':
        this.activeController = this.createPianoStyle();
        break;
      case 'harp':
        this.activeController = this.createHarpStyle();
        break;
      case 'handpan':
        this.activeController = this.createHandpanStyle();
        break;
      case 'flute':
        this.activeController = this.createFluteStyle();
        break;
      case 'strings':
        this.activeController = this.createStringsStyle();
        break;
      case 'tanpura':
        this.activeController = this.createTanpuraStyle();
        break;
    }
  }

  private teardownActiveStyle(fadeSeconds: number): void {
    if (!this.activeController) return;
    const ctrl = this.activeController;
    this.activeController = null;
    ctrl.dispose(fadeSeconds);
  }

  // ---------------------------------------------------------------------------
  // Procedural IR & Noise Helpers
  // ---------------------------------------------------------------------------

  private createConcertHallIR(durationSec: number, cutoffHz: number): AudioBuffer {
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * durationSec);
    const buffer = this.ctx.createBuffer(2, length, sampleRate);

    // One-pole low-pass coefficient to ensure warm, silky non-metallic hall tail
    const rc = 1 / (2 * Math.PI * cutoffHz);
    const dt = 1 / sampleRate;
    const alpha = dt / (rc + dt);

    const fadeInSamples = Math.floor(sampleRate * 0.025);

    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.exp(-3.9 * t) * Math.pow(1 - t, 1.4);
        const attack = i < fadeInSamples ? i / fadeInSamples : 1;
        const white = Math.random() * 2 - 1;
        lp += alpha * (white - lp);
        data[i] = lp * env * attack;
      }
    }

    return buffer;
  }

  private getPinkNoiseBuffer(): AudioBuffer {
    if (this.pinkNoiseBuffer && this.pinkNoiseBuffer.sampleRate === this.ctx.sampleRate) {
      return this.pinkNoiseBuffer;
    }
    const seconds = 3;
    const length = this.ctx.sampleRate * seconds;
    const fade = Math.min(Math.floor(this.ctx.sampleRate * 0.12), Math.floor(length / 4));
    const totalLength = length + fade;
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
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
      raw[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.06;
      b6 = white * 0.115926;
    }

    // Equal-power crossfade of extra tail [length .. length + fade) into [0 .. fade)
    for (let i = 0; i < fade; i++) {
      const angle = (i / fade) * (Math.PI * 0.5);
      data[i] = raw[i] * Math.sin(angle) + raw[length + i] * Math.cos(angle);
    }
    for (let i = fade; i < length; i++) {
      data[i] = raw[i];
    }

    this.pinkNoiseBuffer = buffer;
    return buffer;
  }

  // ---------------------------------------------------------------------------
  // Style 1: 'piano' — Soft Felt / Rhodes Ambient Piano
  // ---------------------------------------------------------------------------

  private createPianoStyle(): StyleController {
    const ctx = this.ctx;
    const styleOut = ctx.createGain();
    styleOut.gain.setValueAtTime(0.0001, ctx.currentTime);
    styleOut.gain.linearRampToValueAtTime(1.0, ctx.currentTime + 0.35);
    styleOut.connect(this.styleBus);

    const chordVoicings: readonly (readonly number[])[] = [
      [JI_RATIOS[0], JI_RATIOS[4], JI_RATIOS[6]], // 1, 3/2, 2
      [JI_RATIOS[0], JI_RATIOS[2], JI_RATIOS[4]], // 1, 5/4, 3/2
      [JI_RATIOS[0], JI_RATIOS[1], JI_RATIOS[4]], // 1, 9/8, 3/2 (sus2)
      [JI_RATIOS[2], JI_RATIOS[5], JI_RATIOS[8]], // 5/4, 5/3, 5/2
      [JI_RATIOS[3], JI_RATIOS[6], JI_RATIOS[8]], // 4/3, 2, 5/2
      [JI_RATIOS[0], JI_RATIOS[5], JI_RATIOS[7]], // 1, 5/3, 9/4
    ];

    const lullabyNotes = [JI_RATIOS[6], JI_RATIOS[7], JI_RATIOS[8], JI_RATIOS[9]];

    let active = true;
    const timers = new Set<number>();
    const activeSources = new Set<AudioScheduledSourceNode>();

    const triggerPianoNote = (freq: number, startTime: number, velocity: number, panVal: number) => {
      if (!active || ctx.state !== 'running') return;

      const decaySec = 4.5;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2200, startTime);
      lp.frequency.exponentialRampToValueAtTime(680, startTime + 2.4);
      lp.Q.setValueAtTime(0.7, startTime);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, startTime);
      env.gain.linearRampToValueAtTime(velocity, startTime + 0.025);
      env.gain.exponentialRampToValueAtTime(0.0001, startTime + decaySec);

      const pan = ctx.createStereoPanner();
      pan.pan.setValueAtTime(clamp(panVal, -0.6, 0.6), startTime);

      lp.connect(env);
      env.connect(pan);
      pan.connect(styleOut);

      // Fundamental + warm 2nd & 3rd harmonics
      const partials = [
        { mult: 1, gain: 0.76 },
        { mult: 2, gain: 0.2 },
        { mult: 3, gain: 0.055 },
      ];

      const oscs: OscillatorNode[] = [];
      const gains: GainNode[] = [];

      for (const p of partials) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq * p.mult, startTime);

        const g = ctx.createGain();
        g.gain.setValueAtTime(p.gain, startTime);

        osc.connect(g);
        g.connect(lp);

        osc.start(startTime);
        osc.stop(startTime + decaySec + 0.12);
        activeSources.add(osc);
        oscs.push(osc);
        gains.push(g);
      }

      oscs[0].onended = () => {
        oscs.forEach((o) => {
          activeSources.delete(o);
          safeDisconnect(o);
        });
        gains.forEach(safeDisconnect);
        safeDisconnect(lp);
        safeDisconnect(env);
        safeDisconnect(pan);
      };
    };

    let chordIdx = Math.floor(Math.random() * chordVoicings.length);

    const scheduleNext = (initialDelayMs?: number) => {
      if (!active) return;
      const delayMs = initialDelayMs ?? randRange(3500, 5500);
      const id = window.setTimeout(() => {
        timers.delete(id);
        if (!active) return;

        if (ctx.state === 'running') {
          const now = ctx.currentTime + 0.03;
          const isSingleLullaby = Math.random() < 0.28;

          if (isSingleLullaby) {
            const ratio = pickRandom(lullabyNotes);
            triggerPianoNote(this.rootHz * ratio, now, 0.42, randRange(-0.3, 0.3));
          } else {
            // Advance gently through chord palette
            chordIdx = (chordIdx + 1 + Math.floor(Math.random() * 2)) % chordVoicings.length;
            const voicing = chordVoicings[chordIdx];
            const noteCount = Math.random() < 0.35 ? 2 : voicing.length;
            for (let i = 0; i < noteCount; i++) {
              const stagger = i * randRange(0.03, 0.075);
              const vel = i === 0 ? 0.44 : 0.34;
              const pan = -0.28 + i * 0.28 + randRange(-0.08, 0.08);
              triggerPianoNote(this.rootHz * voicing[i], now + stagger, vel, pan);
            }
          }
        }

        scheduleNext();
      }, delayMs);
      timers.add(id);
    };

    scheduleNext(220);

    return {
      dispose: (fadeSeconds = 0.35) => {
        active = false;
        timers.forEach((t) => window.clearTimeout(t));
        timers.clear();

        const t = ctx.currentTime;
        const fade = Math.max(0.01, fadeSeconds);
        holdParam(styleOut.gain, t);
        styleOut.gain.linearRampToValueAtTime(0.0001, t + fade);

        window.setTimeout(() => {
          activeSources.forEach(safeStop);
          activeSources.clear();
          safeDisconnect(styleOut);
        }, Math.ceil((fade + 0.06) * 1000));
      },
    };
  }

  // ---------------------------------------------------------------------------
  // Style 2: 'harp' — Meditative Plucked Zen Harp
  // ---------------------------------------------------------------------------

  private createHarpStyle(): StyleController {
    const ctx = this.ctx;
    const styleOut = ctx.createGain();
    styleOut.gain.setValueAtTime(0.0001, ctx.currentTime);
    styleOut.gain.linearRampToValueAtTime(1.0, ctx.currentTime + 0.3);
    styleOut.connect(this.styleBus);

    let active = true;
    const timers = new Set<number>();
    const activeSources = new Set<AudioScheduledSourceNode>();

    const triggerHarpPluck = (freq: number, startTime: number, velocity: number, panVal: number) => {
      if (!active || ctx.state !== 'running') return;

      const decaySec = 2.9;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(3200, startTime);
      lp.frequency.exponentialRampToValueAtTime(780, startTime + 1.25);
      lp.Q.setValueAtTime(1.0, startTime);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, startTime);
      env.gain.linearRampToValueAtTime(velocity, startTime + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, startTime + decaySec);

      const pan = ctx.createStereoPanner();
      pan.pan.setValueAtTime(clamp(panVal, -0.65, 0.65), startTime);

      lp.connect(env);
      env.connect(pan);
      pan.connect(styleOut);

      // Triangle fundamental + subtle 2x harmonic
      const osc1 = ctx.createOscillator();
      osc1.type = 'triangle';
      osc1.frequency.setValueAtTime(freq, startTime);
      const g1 = ctx.createGain();
      g1.gain.setValueAtTime(0.78, startTime);

      const osc2 = ctx.createOscillator();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(freq * 2, startTime);
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.22, startTime);

      osc1.connect(g1);
      g1.connect(lp);
      osc2.connect(g2);
      g2.connect(lp);

      osc1.start(startTime);
      osc2.start(startTime);
      osc1.stop(startTime + decaySec + 0.1);
      osc2.stop(startTime + decaySec + 0.1);

      activeSources.add(osc1);
      activeSources.add(osc2);

      osc1.onended = () => {
        activeSources.delete(osc1);
        activeSources.delete(osc2);
        safeDisconnect(osc1);
        safeDisconnect(osc2);
        safeDisconnect(g1);
        safeDisconnect(g2);
        safeDisconnect(lp);
        safeDisconnect(env);
        safeDisconnect(pan);
      };
    };

    const scheduleNext = (initialDelayMs?: number) => {
      if (!active) return;
      const delayMs = initialDelayMs ?? randRange(3500, 6000);
      const id = window.setTimeout(() => {
        timers.delete(id);
        if (!active) return;

        if (ctx.state === 'running') {
          const noteCount = 3 + Math.floor(Math.random() * 3); // 3 to 5 notes
          const startIdx = Math.floor(Math.random() * (JI_PENTATONIC.length - noteCount));
          const ascending = Math.random() > 0.35;
          const now = ctx.currentTime + 0.03;

          let offset = 0;
          for (let i = 0; i < noteCount; i++) {
            const idx = ascending ? startIdx + i : startIdx + (noteCount - 1 - i);
            const ratio = JI_PENTATONIC[idx];
            const pan = -0.45 + (i / Math.max(1, noteCount - 1)) * 0.9;
            const vel = 0.44 - i * 0.025;
            triggerHarpPluck(this.rootHz * ratio, now + offset, vel, pan);
            offset += randRange(0.22, 0.38);
          }
        }

        scheduleNext();
      }, delayMs);
      timers.add(id);
    };

    scheduleNext(200);

    return {
      dispose: (fadeSeconds = 0.35) => {
        active = false;
        timers.forEach((t) => window.clearTimeout(t));
        timers.clear();

        const t = ctx.currentTime;
        const fade = Math.max(0.01, fadeSeconds);
        holdParam(styleOut.gain, t);
        styleOut.gain.linearRampToValueAtTime(0.0001, t + fade);

        window.setTimeout(() => {
          activeSources.forEach(safeStop);
          activeSources.clear();
          safeDisconnect(styleOut);
        }, Math.ceil((fade + 0.06) * 1000));
      },
    };
  }

  // ---------------------------------------------------------------------------
  // Style 3: 'handpan' — Authentic Modal Handpan / Tongue Drum
  // ---------------------------------------------------------------------------

  private createHandpanStyle(): StyleController {
    const ctx = this.ctx;
    const styleOut = ctx.createGain();
    styleOut.gain.setValueAtTime(0.0001, ctx.currentTime);
    styleOut.gain.linearRampToValueAtTime(1.0, ctx.currentTime + 0.3);
    styleOut.connect(this.styleBus);

    // Hypnotic meditative handpan motifs (indices into JI_PENTATONIC)
    const motifs: readonly (readonly number[])[] = [
      [0, 3, 4, 5, 3],
      [0, 2, 3, 5, 6, 5],
      [0, 3, 5, 4, 2, 0],
      [0, 1, 3, 5, 3],
      [0, 4, 5, 7, 5, 3],
    ];

    let active = true;
    const timers = new Set<number>();
    const activeSources = new Set<AudioScheduledSourceNode>();

    const triggerHandpanStrike = (freq: number, startTime: number, velocity: number, panVal: number) => {
      if (!active || ctx.state !== 'running') return;

      const decaySec = 2.8;
      const toneLp = ctx.createBiquadFilter();
      toneLp.type = 'lowpass';
      toneLp.frequency.setValueAtTime(3400, startTime);
      toneLp.Q.setValueAtTime(0.6, startTime);

      const pan = ctx.createStereoPanner();
      pan.pan.setValueAtTime(clamp(panVal, -0.5, 0.5), startTime);

      toneLp.connect(pan);
      pan.connect(styleOut);

      // True handpan modal partials: 1x fundamental, 2x octave (32%), 3x compound fifth (14%)
      const partials = [
        { mult: 1, amp: 1.0, decay: decaySec },
        { mult: 2, amp: 0.32, decay: 2.0 },
        { mult: 3, amp: 0.14, decay: 1.35 },
      ];

      const oscs: OscillatorNode[] = [];
      const envs: GainNode[] = [];

      for (const p of partials) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq * p.mult, startTime);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, startTime);
        // Soft rubber-mallet 18ms attack
        env.gain.linearRampToValueAtTime(velocity * p.amp, startTime + 0.018);
        env.gain.exponentialRampToValueAtTime(0.0001, startTime + p.decay);

        osc.connect(env);
        env.connect(toneLp);

        osc.start(startTime);
        osc.stop(startTime + p.decay + 0.1);

        activeSources.add(osc);
        oscs.push(osc);
        envs.push(env);
      }

      oscs[0].onended = () => {
        oscs.forEach((o) => {
          activeSources.delete(o);
          safeDisconnect(o);
        });
        envs.forEach(safeDisconnect);
        safeDisconnect(toneLp);
        safeDisconnect(pan);
      };
    };

    let currentMotif = pickRandom(motifs);
    let stepIndex = 0;

    const scheduleStep = (initialDelayMs?: number) => {
      if (!active) return;

      let delayMs: number;
      if (initialDelayMs !== undefined) {
        delayMs = initialDelayMs;
      } else if (stepIndex === 0) {
        // Gentle phrasing pause between motifs
        delayMs = randRange(2100, 3200);
      } else {
        delayMs = randRange(750, 1800);
      }

      const id = window.setTimeout(() => {
        timers.delete(id);
        if (!active) return;

        if (ctx.state === 'running') {
          const ratioIdx = currentMotif[stepIndex];
          const ratio = JI_PENTATONIC[ratioIdx % JI_PENTATONIC.length];
          const isDing = ratioIdx === 0;
          const vel = isDing ? 0.52 : randRange(0.36, 0.46);
          const pan = isDing ? 0 : (ratioIdx % 2 === 0 ? -1 : 1) * randRange(0.15, 0.38);

          triggerHandpanStrike(this.rootHz * ratio, ctx.currentTime + 0.02, vel, pan);
        }

        stepIndex += 1;
        if (stepIndex >= currentMotif.length) {
          stepIndex = 0;
          currentMotif = pickRandom(motifs);
        }

        scheduleStep();
      }, delayMs);

      timers.add(id);
    };

    scheduleStep(200);

    return {
      dispose: (fadeSeconds = 0.35) => {
        active = false;
        timers.forEach((t) => window.clearTimeout(t));
        timers.clear();

        const t = ctx.currentTime;
        const fade = Math.max(0.01, fadeSeconds);
        holdParam(styleOut.gain, t);
        styleOut.gain.linearRampToValueAtTime(0.0001, t + fade);

        window.setTimeout(() => {
          activeSources.forEach(safeStop);
          activeSources.clear();
          safeDisconnect(styleOut);
        }, Math.ceil((fade + 0.06) * 1000));
      },
    };
  }

  // ---------------------------------------------------------------------------
  // Style 4: 'flute' — Airy Zen Bamboo / Shakuhachi Flute
  // ---------------------------------------------------------------------------

  private createFluteStyle(): StyleController {
    const ctx = this.ctx;
    const styleOut = ctx.createGain();
    styleOut.gain.setValueAtTime(0.0001, ctx.currentTime);
    styleOut.gain.linearRampToValueAtTime(1.0, ctx.currentTime + 0.35);
    styleOut.connect(this.styleBus);

    // Expressive bamboo flute register ratios (octave above root)
    const fluteRatios = [
      JI_PENTATONIC[3], // 3/2
      JI_PENTATONIC[4], // 5/3
      JI_PENTATONIC[5], // 2
      JI_PENTATONIC[6], // 9/4
      JI_PENTATONIC[7], // 5/2
      JI_PENTATONIC[8], // 3
    ];

    let active = true;
    const timers = new Set<number>();
    const activeSources = new Set<AudioScheduledSourceNode>();
    const liveNotes = new Set<{
      fundOsc: OscillatorNode;
      harmOsc: OscillatorNode;
      breathFilter: BiquadFilterNode;
      ratio: number;
    }>();

    const playFluteNote = (ratio: number, durationSec: number) => {
      if (!active || ctx.state !== 'running') return;

      const t = ctx.currentTime + 0.02;
      const freq = this.rootHz * ratio;
      const attack = 0.45;
      const release = 1.2;
      const totalDur = Math.max(attack + 0.35, durationSec) + release;

      const noteEnv = ctx.createGain();
      noteEnv.gain.setValueAtTime(0.0001, t);
      noteEnv.gain.linearRampToValueAtTime(0.48, t + attack);
      noteEnv.gain.linearRampToValueAtTime(0.44, t + totalDur - release);
      noteEnv.gain.exponentialRampToValueAtTime(0.0001, t + totalDur);

      const pan = ctx.createStereoPanner();
      pan.pan.setValueAtTime(randRange(-0.22, 0.22), t);

      noteEnv.connect(pan);
      pan.connect(styleOut);

      // Pure sine fundamental + soft 2nd harmonic
      const fundOsc = ctx.createOscillator();
      fundOsc.type = 'sine';
      fundOsc.frequency.setValueAtTime(freq, t);

      const harmOsc = ctx.createOscillator();
      harmOsc.type = 'sine';
      harmOsc.frequency.setValueAtTime(freq * 2, t);
      const harmGain = ctx.createGain();
      harmGain.gain.setValueAtTime(0.14, t);

      // Gentle 4.8 Hz vibrato LFO
      const vibLfo = ctx.createOscillator();
      vibLfo.type = 'sine';
      vibLfo.frequency.setValueAtTime(4.8, t);

      const vibDepth = ctx.createGain();
      vibDepth.gain.setValueAtTime(0.0001, t);
      vibDepth.gain.linearRampToValueAtTime(freq * 0.007, t + attack + 0.35);

      const vibDepth2 = ctx.createGain();
      vibDepth2.gain.setValueAtTime(0.0001, t);
      vibDepth2.gain.linearRampToValueAtTime(freq * 0.014, t + attack + 0.35);

      vibLfo.connect(vibDepth);
      vibDepth.connect(fundOsc.frequency);
      vibLfo.connect(vibDepth2);
      vibDepth2.connect(harmOsc.frequency);

      // Breathy bandpass-filtered pink noise air layer
      const breathSrc = ctx.createBufferSource();
      breathSrc.buffer = this.getPinkNoiseBuffer();
      breathSrc.loop = true;

      const breathFilter = ctx.createBiquadFilter();
      breathFilter.type = 'bandpass';
      breathFilter.frequency.setValueAtTime(freq * 1.5, t);
      breathFilter.Q.setValueAtTime(4.5, t);

      const breathGain = ctx.createGain();
      breathGain.gain.setValueAtTime(0.12, t);

      fundOsc.connect(noteEnv);
      harmOsc.connect(harmGain);
      harmGain.connect(noteEnv);

      breathSrc.connect(breathFilter);
      breathFilter.connect(breathGain);
      breathGain.connect(noteEnv);

      fundOsc.start(t);
      harmOsc.start(t);
      vibLfo.start(t);
      breathSrc.start(t);

      const stopAt = t + totalDur + 0.08;
      fundOsc.stop(stopAt);
      harmOsc.stop(stopAt);
      vibLfo.stop(stopAt);
      breathSrc.stop(stopAt);

      activeSources.add(fundOsc);
      activeSources.add(harmOsc);
      activeSources.add(vibLfo);
      activeSources.add(breathSrc);

      const liveRef = { fundOsc, harmOsc, breathFilter, ratio };
      liveNotes.add(liveRef);

      fundOsc.onended = () => {
        liveNotes.delete(liveRef);
        activeSources.delete(fundOsc);
        activeSources.delete(harmOsc);
        activeSources.delete(vibLfo);
        activeSources.delete(breathSrc);

        safeDisconnect(fundOsc);
        safeDisconnect(harmOsc);
        safeDisconnect(harmGain);
        safeDisconnect(vibLfo);
        safeDisconnect(vibDepth);
        safeDisconnect(vibDepth2);
        safeDisconnect(breathSrc);
        safeDisconnect(breathFilter);
        safeDisconnect(breathGain);
        safeDisconnect(noteEnv);
        safeDisconnect(pan);
      };
    };

    const schedulePhrase = (initialDelayMs?: number) => {
      if (!active) return;
      const silenceMs = initialDelayMs ?? randRange(3000, 5000);
      const id = window.setTimeout(() => {
        timers.delete(id);
        if (!active) return;

        // 2-4 legato notes per meditative phrase
        const noteCount = 2 + Math.floor(Math.random() * 3);
        let noteIdx = Math.floor(Math.random() * fluteRatios.length);

        const playNextInPhrase = (step: number) => {
          if (!active) return;
          if (step >= noteCount) {
            schedulePhrase();
            return;
          }

          const ratio = fluteRatios[noteIdx];
          const durSec = randRange(1.7, 2.8);
          playFluteNote(ratio, durSec);

          // Stepwise melodic motion for authentic shakuhachi phrasing
          const delta = Math.random() < 0.5 ? -1 : 1;
          noteIdx = clamp(noteIdx + delta, 0, fluteRatios.length - 1);

          // Overlap slightly for smooth legato phrasing
          const nextDelayMs = (durSec + 0.25) * 1000;
          const stepTimer = window.setTimeout(() => {
            timers.delete(stepTimer);
            playNextInPhrase(step + 1);
          }, nextDelayMs);
          timers.add(stepTimer);
        };

        playNextInPhrase(0);
      }, silenceMs);
      timers.add(id);
    };

    schedulePhrase(350);

    return {
      onRootChange: (newRootHz, now) => {
        liveNotes.forEach((n) => {
          const target = newRootHz * n.ratio;
          n.fundOsc.frequency.setTargetAtTime(target, now, 0.25);
          n.harmOsc.frequency.setTargetAtTime(target * 2, now, 0.25);
          n.breathFilter.frequency.setTargetAtTime(target * 1.5, now, 0.25);
        });
      },
      dispose: (fadeSeconds = 0.4) => {
        active = false;
        timers.forEach((t) => window.clearTimeout(t));
        timers.clear();
        liveNotes.clear();

        const t = ctx.currentTime;
        const fade = Math.max(0.01, fadeSeconds);
        holdParam(styleOut.gain, t);
        styleOut.gain.linearRampToValueAtTime(0.0001, t + fade);

        window.setTimeout(() => {
          activeSources.forEach(safeStop);
          activeSources.clear();
          safeDisconnect(styleOut);
        }, Math.ceil((fade + 0.06) * 1000));
      },
    };
  }

  // ---------------------------------------------------------------------------
  // Style 5: 'strings' — Warm Orchestral / Cello Strings Pad
  // ---------------------------------------------------------------------------

  private createStringsStyle(): StyleController {
    const ctx = this.ctx;
    const styleOut = ctx.createGain();
    styleOut.gain.setValueAtTime(0.0001, ctx.currentTime);
    styleOut.gain.linearRampToValueAtTime(1.0, ctx.currentTime + 0.4);
    styleOut.connect(this.styleBus);

    // Just-Intonation sus2 / fifth / major-6th / quartal voicings
    const voicings: readonly (readonly number[])[] = [
      [1, 9 / 8, 3 / 2], // sus2
      [1, 3 / 2, 2],     // open fifth
      [1, 5 / 4, 5 / 3], // major 6th
      [1, 4 / 3, 3 / 2], // sus4
      [1, 5 / 4, 3 / 2], // pure major
    ];

    let active = true;
    const timers = new Set<number>();
    const activeSources = new Set<AudioScheduledSourceNode>();
    const trackedOscs = new Set<TrackedOsc>();
    let chordIndex = 0;

    const spawnChordLayer = (ratios: readonly number[], holdSeconds: number) => {
      if (!active || ctx.state !== 'running') return;

      const t = ctx.currentTime + 0.02;
      const fadeIn = 3.5;
      const fadeOut = 4.5;
      const totalDur = fadeIn + holdSeconds + fadeOut;

      const chordGain = ctx.createGain();
      chordGain.gain.setValueAtTime(0.0001, t);
      chordGain.gain.linearRampToValueAtTime(0.42, t + fadeIn);
      chordGain.gain.linearRampToValueAtTime(0.42, t + fadeIn + holdSeconds);
      chordGain.gain.linearRampToValueAtTime(0.0001, t + totalDur);

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1050, t);
      lp.Q.setValueAtTime(0.65, t);

      lp.connect(chordGain);
      chordGain.connect(styleOut);

      const localOscs: OscillatorNode[] = [];
      const localTracked: TrackedOsc[] = [];
      const localNodes: AudioNode[] = [lp, chordGain];

      ratios.forEach((ratio, idx) => {
        const baseFreq = this.rootHz * ratio;
        const panVal = (idx - 1) * 0.38;

        const pan = ctx.createStereoPanner();
        pan.pan.setValueAtTime(panVal, t);
        pan.connect(lp);
        localNodes.push(pan);

        // Softly detuned pair (±0.45 Hz) of sawtooth + triangle oscillators
        const detunes = [-0.45, 0.45];
        detunes.forEach((detuneHz, dIdx) => {
          const osc = ctx.createOscillator();
          osc.type = dIdx === 0 ? 'sawtooth' : 'triangle';
          osc.frequency.setValueAtTime(Math.max(30, baseFreq + detuneHz), t);

          const g = ctx.createGain();
          g.gain.setValueAtTime(dIdx === 0 ? 0.22 : 0.38, t);

          osc.connect(g);
          g.connect(pan);

          osc.start(t);
          osc.stop(t + totalDur + 0.12);

          const ref: TrackedOsc = { osc, ratio, detuneHz };
          activeSources.add(osc);
          trackedOscs.add(ref);
          localOscs.push(osc);
          localTracked.push(ref);
          localNodes.push(osc, g);
        });
      });

      if (localOscs.length > 0) {
        localOscs[0].onended = () => {
          localOscs.forEach((o) => activeSources.delete(o));
          localTracked.forEach((r) => trackedOscs.delete(r));
          localNodes.forEach(safeDisconnect);
        };
      }
    };

    const scheduleNextChord = (initial = false) => {
      if (!active) return;

      const cycleSec = randRange(8.0, 12.0);
      const holdSec = Math.max(2.0, cycleSec - 3.0);

      if (initial) {
        spawnChordLayer(voicings[chordIndex], holdSec);
        chordIndex = (chordIndex + 1) % voicings.length;
      }

      const id = window.setTimeout(() => {
        timers.delete(id);
        if (!active) return;

        spawnChordLayer(voicings[chordIndex], holdSec);
        chordIndex = (chordIndex + 1) % voicings.length;
        scheduleNextChord(false);
      }, cycleSec * 1000);

      timers.add(id);
    };

    scheduleNextChord(true);

    return {
      onRootChange: (newRootHz, now) => {
        trackedOscs.forEach((item) => {
          const target = Math.max(30, newRootHz * item.ratio + (item.detuneHz ?? 0));
          item.osc.frequency.setTargetAtTime(target, now, 0.35);
        });
      },
      dispose: (fadeSeconds = 0.45) => {
        active = false;
        timers.forEach((t) => window.clearTimeout(t));
        timers.clear();
        trackedOscs.clear();

        const t = ctx.currentTime;
        const fade = Math.max(0.01, fadeSeconds);
        holdParam(styleOut.gain, t);
        styleOut.gain.linearRampToValueAtTime(0.0001, t + fade);

        window.setTimeout(() => {
          activeSources.forEach(safeStop);
          activeSources.clear();
          safeDisconnect(styleOut);
        }, Math.ceil((fade + 0.08) * 1000));
      },
    };
  }

  // ---------------------------------------------------------------------------
  // Style 6: 'tanpura' — Sacred Indian Tanpura Drone
  // ---------------------------------------------------------------------------

  private createTanpuraStyle(): StyleController {
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const styleOut = ctx.createGain();
    styleOut.gain.setValueAtTime(0.0001, now);
    styleOut.gain.linearRampToValueAtTime(1.0, now + 0.45);
    styleOut.connect(this.styleBus);

    // Authentic 4-string plucked cycle: 3/2 Pa -> 2/1 Sa -> 2/1 Sa -> 1/1 Low Sa
    const stringRatios = [3 / 2, 2, 2, 1] as const;

    let active = true;
    const timers = new Set<number>();
    const activeSources = new Set<AudioScheduledSourceNode>();

    // Continuous soft sub-octave drone bed
    const bedLp = ctx.createBiquadFilter();
    bedLp.type = 'lowpass';
    bedLp.frequency.setValueAtTime(460, now);
    bedLp.Q.setValueAtTime(0.7, now);

    const bedGain = ctx.createGain();
    bedGain.gain.setValueAtTime(0.28, now);

    const subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(this.rootHz * 0.5, now);

    const rootBedOsc = ctx.createOscillator();
    rootBedOsc.type = 'triangle';
    rootBedOsc.frequency.setValueAtTime(this.rootHz, now);
    const rootBedGain = ctx.createGain();
    rootBedGain.gain.setValueAtTime(0.35, now);

    subOsc.connect(bedLp);
    rootBedOsc.connect(rootBedGain);
    rootBedGain.connect(bedLp);
    bedLp.connect(bedGain);
    bedGain.connect(styleOut);

    subOsc.start(now);
    rootBedOsc.start(now);
    activeSources.add(subOsc);
    activeSources.add(rootBedOsc);

    const triggerTanpuraString = (ratio: number, stringIdx: number) => {
      if (!active || ctx.state !== 'running') return;

      const t = ctx.currentTime + 0.02;
      // Slight subtle detuning between the two middle Sa strings for authentic shimmer
      const microDetune = stringIdx === 2 ? 0.35 : 0;
      const freq = this.rootHz * ratio + microDetune;
      const decaySec = 4.8;

      const strEnv = ctx.createGain();
      strEnv.gain.setValueAtTime(0.0001, t);
      strEnv.gain.linearRampToValueAtTime(0.44, t + 0.14);
      strEnv.gain.exponentialRampToValueAtTime(0.0001, t + decaySec);

      const pan = ctx.createStereoPanner();
      pan.pan.setValueAtTime((stringIdx - 1.5) * 0.16, t);

      strEnv.connect(pan);
      pan.connect(styleOut);

      // Warm lowpass body + resonant formant bandpass (*jawari* shimmer)
      const bodyLp = ctx.createBiquadFilter();
      bodyLp.type = 'lowpass';
      bodyLp.frequency.setValueAtTime(1800, t);
      bodyLp.Q.setValueAtTime(0.8, t);

      const jawariBp = ctx.createBiquadFilter();
      jawariBp.type = 'bandpass';
      jawariBp.frequency.setValueAtTime(freq * 3.5, t);
      jawariBp.frequency.exponentialRampToValueAtTime(freq * 5.2, t + 1.4);
      jawariBp.frequency.exponentialRampToValueAtTime(freq * 2.8, t + decaySec);
      jawariBp.Q.setValueAtTime(2.8, t);

      const jawariGain = ctx.createGain();
      jawariGain.gain.setValueAtTime(0.42, t);

      bodyLp.connect(strEnv);
      jawariBp.connect(jawariGain);
      jawariGain.connect(strEnv);

      // Rich sawtooth + triangle harmonic blend
      const sawOsc = ctx.createOscillator();
      sawOsc.type = 'sawtooth';
      sawOsc.frequency.setValueAtTime(freq, t);
      const sawGain = ctx.createGain();
      sawGain.gain.setValueAtTime(0.5, t);

      const triOsc = ctx.createOscillator();
      triOsc.type = 'triangle';
      triOsc.frequency.setValueAtTime(freq, t);
      const triGain = ctx.createGain();
      triGain.gain.setValueAtTime(0.45, t);

      sawOsc.connect(sawGain);
      triOsc.connect(triGain);

      sawGain.connect(bodyLp);
      sawGain.connect(jawariBp);
      triGain.connect(bodyLp);
      triGain.connect(jawariBp);

      sawOsc.start(t);
      triOsc.start(t);
      sawOsc.stop(t + decaySec + 0.12);
      triOsc.stop(t + decaySec + 0.12);

      activeSources.add(sawOsc);
      activeSources.add(triOsc);

      sawOsc.onended = () => {
        activeSources.delete(sawOsc);
        activeSources.delete(triOsc);
        safeDisconnect(sawOsc);
        safeDisconnect(triOsc);
        safeDisconnect(sawGain);
        safeDisconnect(triGain);
        safeDisconnect(bodyLp);
        safeDisconnect(jawariBp);
        safeDisconnect(jawariGain);
        safeDisconnect(strEnv);
        safeDisconnect(pan);
      };
    };

    let strIdx = 0;

    const schedulePluck = (initialDelayMs?: number) => {
      if (!active) return;
      const delayMs = initialDelayMs ?? randRange(1430, 1580);
      const id = window.setTimeout(() => {
        timers.delete(id);
        if (!active) return;

        triggerTanpuraString(stringRatios[strIdx], strIdx);
        strIdx = (strIdx + 1) % stringRatios.length;
        schedulePluck();
      }, delayMs);
      timers.add(id);
    };

    schedulePluck(150);

    return {
      onRootChange: (newRootHz, t) => {
        subOsc.frequency.setTargetAtTime(newRootHz * 0.5, t, 0.3);
        rootBedOsc.frequency.setTargetAtTime(newRootHz, t, 0.3);
      },
      dispose: (fadeSeconds = 0.45) => {
        active = false;
        timers.forEach((t) => window.clearTimeout(t));
        timers.clear();

        const t = ctx.currentTime;
        const fade = Math.max(0.01, fadeSeconds);
        holdParam(styleOut.gain, t);
        styleOut.gain.linearRampToValueAtTime(0.0001, t + fade);

        window.setTimeout(() => {
          activeSources.forEach(safeStop);
          activeSources.clear();
          safeDisconnect(subOsc);
          safeDisconnect(rootBedOsc);
          safeDisconnect(rootBedGain);
          safeDisconnect(bedLp);
          safeDisconnect(bedGain);
          safeDisconnect(styleOut);
        }, Math.ceil((fade + 0.08) * 1000));
      },
    };
  }
}
