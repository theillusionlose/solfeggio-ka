export type FrequencyId =
  | '174'
  | '285'
  | '396'
  | '417'
  | '432'
  | '528'
  | '639'
  | '741'
  | '852'
  | '963';

export type TimbreMode = 'pure' | 'warm' | 'cosmic';

export type BrainwaveId = 'none' | 'delta' | 'theta' | 'alpha' | 'beta' | 'gamma';

export type AmbientId = 'rain' | 'ocean' | 'forest' | 'fire' | 'bowls' | 'cosmic';

export type MusicStyleId =
  | 'none'
  | 'piano'
  | 'harp'
  | 'handpan'
  | 'flute'
  | 'strings'
  | 'tanpura';

export interface MusicStyle {
  id: Exclude<MusicStyleId, 'none'>;
  nameKa: string;
  subtitleKa: string;
  color: string;
}

export interface RealMusicTrack {
  id: string;
  titleKa: string;
  subtitleKa: string;
  artistKa: string;
  license: 'CC BY 4.0' | 'Public Domain';
  tuningLabel: string;
  audioUrl: string;
  color: string;
  frequencies: FrequencyId[];
}

export interface SolfeggioFrequency {
  id: FrequencyId;
  hz: number;
  titleKa: string;
  subtitleKa: string;
  descriptionKa: string;
  benefitsKa: string[];
  color: string;
  glowColor: string;
  chakraKa?: string;
  recommendedAmbient: AmbientId;
  recommendedBrainwave: BrainwaveId;
}

export interface ChakraItem {
  id: string;
  number: number;
  nameKa: string;
  sanskritKa: string;
  hz: number;
  frequencyId: FrequencyId;
  color: string;
  elementKa: string;
  mantra: string;
  locationKa: string;
  affirmationKa: string;
  descriptionKa: string;
}

export interface BrainwaveState {
  id: Exclude<BrainwaveId, 'none'>;
  nameKa: string;
  rangeLabel: string;
  beatHz: number;
  defaultCarrierHz: number;
  color: string;
  purposeKa: string;
  descriptionKa: string;
}

export interface AmbientSound {
  id: AmbientId;
  nameKa: string;
  subtitleKa: string;
  color: string;
}

export interface BreathingPhase {
  type: 'inhale' | 'hold' | 'exhale' | 'pause';
  labelKa: string;
  seconds: number;
}

export interface BreathingExercise {
  id: string;
  nameKa: string;
  subtitleKa: string;
  descriptionKa: string;
  patternLabel: string;
  color: string;
  recommendedHz: number;
  phases: BreathingPhase[];
}

export interface GuidedSession {
  id: string;
  category: 'meditation' | 'sleep';
  titleKa: string;
  subtitleKa: string;
  durationLabel: string;
  coverImage: string;
  audioUrl: string;
  recommendedHz: number;
  recommendedAmbient: AmbientId;
  recommendedBrainwave: BrainwaveId;
  scriptKa: string[];
}

export interface SavedMix {
  id: string;
  nameKa: string;
  createdAt: number;
  frequencyHz: number | null;
  timbre: TimbreMode;
  frequencyVolume: number;
  brainwave: BrainwaveId;
  binauralVolume: number;
  ambients: Record<AmbientId, number>;
  musicStyle?: MusicStyleId;
  musicTrackId?: string | null;
  musicVolume?: number;
}

export interface SessionStats {
  totalMinutes: number;
  totalSessions: number;
  streakDays: number;
  lastSessionDate: string | null;
}
