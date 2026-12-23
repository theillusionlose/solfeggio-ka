import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Radio,
  Sparkles,
  Sliders,
  Wind,
  Moon,
  Clock,
  Play,
  Pause,
  Wand2,
  Flame,
  Info,
  X,
  Check,
  Music,
} from 'lucide-react';
import {
  AmbientId,
  BrainwaveId,
  ChakraItem,
  GuidedSession,
  MusicStyleId,
  RealMusicTrack,
  SavedMix,
  SessionStats,
  SolfeggioFrequency,
  TimbreMode,
} from './types';
import { MUSIC_STYLES, REAL_MUSIC_TRACKS, SOLFEGGIO_FREQUENCIES } from './data/solfeggioData';
import { audioEngine } from './audio/AudioEngine';
import { FrequencyVisualizer } from './components/FrequencyVisualizer';
import { FrequencyPlayerModal } from './components/FrequencyPlayerModal';
import { TimerModal } from './components/TimerModal';
import { ChakrasView } from './components/ChakrasView';
import { MixerView } from './components/MixerView';
import { BreathingView } from './components/BreathingView';
import { GuidedView } from './components/GuidedView';

type TabId = 'frequencies' | 'chakras' | 'mixer' | 'breathe' | 'guided';

const INITIAL_AMBIENTS: Record<AmbientId, number> = {
  rain: 0,
  ocean: 0,
  forest: 0,
  fire: 0,
  bowls: 0,
  cosmic: 0,
};

const STORAGE_MIXES_KEY = 'solfeggio_ka_mixes_v1';
const STORAGE_STATS_KEY = 'solfeggio_ka_stats_v1';

function loadSavedMixes(): SavedMix[] {
  try {
    const raw = localStorage.getItem(STORAGE_MIXES_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function loadStats(): SessionStats {
  try {
    const raw = localStorage.getItem(STORAGE_STATS_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return { totalMinutes: 0, totalSessions: 0, streakDays: 0, lastSessionDate: null };
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('frequencies');
  const [isPlaying, setIsPlaying] = useState(false);

  // Selected Solfeggio state
  const [selectedFreq, setSelectedFreq] = useState<SolfeggioFrequency>(
    SOLFEGGIO_FREQUENCIES.find((f) => f.hz === 528) ?? SOLFEGGIO_FREQUENCIES[0]
  );
  const [frequencyEnabled, setFrequencyEnabled] = useState(true);
  const [timbre, setTimbre] = useState<TimbreMode>('cosmic');
  const [frequencyVolume, setFrequencyVolume] = useState(0.65);

  // Binaural, Ambients & Music (Real .m4a tracks + Generative)
  const [brainwave, setBrainwave] = useState<BrainwaveId>('none');
  const [binauralVolume, setBinauralVolume] = useState(0.4);
  const [ambients, setAmbients] = useState<Record<AmbientId, number>>(INITIAL_AMBIENTS);
  const [musicStyle, setMusicStyle] = useState<MusicStyleId>('none');
  const [musicTrackId, setMusicTrackId] = useState<string | null>('healing');
  const [musicVolume, setMusicVolume] = useState(0.65);
  const [isTrackLoading, setIsTrackLoading] = useState(false);

  // Full-screen player modal
  const [playerOpen, setPlayerOpen] = useState(false);

  // Guided narration state
  const [activeSession, setActiveSession] = useState<GuidedSession | null>(null);
  const [isNarrationPlaying, setIsNarrationPlaying] = useState(false);
  const [narrationTime, setNarrationTime] = useState(0);
  const [narrationDuration, setNarrationDuration] = useState(0);
  const [narrationVolume, setNarrationVolume] = useState(0.9);

  // Timer & Modals
  const [timerOpen, setTimerOpen] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [infoFreq, setInfoFreq] = useState<SolfeggioFrequency | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Persistence
  const [savedMixes, setSavedMixes] = useState<SavedMix[]>(loadSavedMixes);
  const [stats, setStats] = useState<SessionStats>(loadStats);

  const fadeStartedRef = useRef(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2600);
  }, []);

  // Persist mixes & stats
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_MIXES_KEY, JSON.stringify(savedMixes));
    } catch {
      // ignore
    }
  }, [savedMixes]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_STATS_KEY, JSON.stringify(stats));
    } catch {
      // ignore
    }
  }, [stats]);

  // Sync audio engine state when playing
  const applyFullEngineState = useCallback(
    (
      hz: number | null,
      t: TimbreMode,
      fVol: number,
      bw: BrainwaveId,
      bVol: number,
      amb: Record<AmbientId, number>,
      mStyle: MusicStyleId = musicStyle,
      mVol: number = musicVolume,
      mTrackId: string | null = musicTrackId
    ) => {
      audioEngine.setTimbre(t);
      audioEngine.setFrequencyVolume(fVol);
      audioEngine.setFrequency(hz);
      audioEngine.setBinauralVolume(bVol);
      audioEngine.setBrainwave(bw, hz ? Math.min(300, Math.max(150, hz / 2)) : 200);
      audioEngine.setMusicVolume(mVol);
      if (mTrackId) {
        const track = REAL_MUSIC_TRACKS.find((tr) => tr.id === mTrackId);
        if (track) {
          void audioEngine.setMusicTrack(track.audioUrl, setIsTrackLoading);
        }
      } else {
        void audioEngine.setMusicTrack(null);
        audioEngine.setMusicStyle(mStyle);
      }
      (Object.keys(amb) as AmbientId[]).forEach((id) => {
        audioEngine.setAmbientVolume(id, amb[id]);
      });
    },
    [musicStyle, musicVolume, musicTrackId]
  );

  const bumpSessionStats = useCallback(() => {
    const today = new Date().toISOString().slice(0, 10);
    setStats((prev) => {
      let streak = prev.streakDays;
      if (prev.lastSessionDate !== today) {
        if (prev.lastSessionDate) {
          const last = new Date(prev.lastSessionDate);
          const now = new Date(today);
          const diffDays = Math.round((now.getTime() - last.getTime()) / 86400000);
          streak = diffDays === 1 ? prev.streakDays + 1 : 1;
        } else {
          streak = 1;
        }
      }
      return {
        ...prev,
        totalSessions: prev.totalSessions + 1,
        streakDays: streak,
        lastSessionDate: today,
      };
    });
  }, []);

  // Count active minutes listened
  useEffect(() => {
    if (!isPlaying && !isNarrationPlaying) return;
    const interval = window.setInterval(() => {
      setStats((prev) => ({
        ...prev,
        totalMinutes: prev.totalMinutes + 1,
      }));
    }, 60000);
    return () => window.clearInterval(interval);
  }, [isPlaying, isNarrationPlaying]);

  // Sleep Timer countdown with 15s gentle fade-out
  useEffect(() => {
    if (remainingSeconds === null) {
      fadeStartedRef.current = false;
      return;
    }
    if (!isPlaying && !isNarrationPlaying) return;

    const timer = window.setInterval(() => {
      setRemainingSeconds((prev) => {
        if (prev === null) return null;
        if (prev <= 15 && !fadeStartedRef.current) {
          fadeStartedRef.current = true;
          audioEngine.fadeMasterTo(0, prev);
        }
        if (prev <= 1) {
          audioEngine.pause();
          audioEngine.pauseNarration();
          setIsPlaying(false);
          setIsNarrationPlaying(false);
          fadeStartedRef.current = false;
          showToast('ტაიმერი დასრულდა — მშვიდ ძილს გისურვებ');
          return null;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [remainingSeconds, isPlaying, isNarrationPlaying, showToast]);

  const handleTogglePlay = useCallback(() => {
    if (isPlaying) {
      audioEngine.pause();
      setIsPlaying(false);
    } else {
      audioEngine.setMasterVolume(1);
      audioEngine.start();
      applyFullEngineState(
        frequencyEnabled ? selectedFreq.hz : null,
        timbre,
        frequencyVolume,
        brainwave,
        binauralVolume,
        ambients
      );
      audioEngine.updateMediaSession(
        `${selectedFreq.hz} Hz — ${selectedFreq.titleKa}`,
        'სოლფეჯიო • სამკურნალო სიხშირეები',
        './images/app-icon.png'
      );
      setIsPlaying(true);
      bumpSessionStats();
    }
  }, [
    isPlaying,
    frequencyEnabled,
    selectedFreq,
    timbre,
    frequencyVolume,
    brainwave,
    binauralVolume,
    ambients,
    applyFullEngineState,
    bumpSessionStats,
  ]);

  const handleSelectFrequency = useCallback(
    (freq: SolfeggioFrequency, openFullScreen = true) => {
      setSelectedFreq(freq);
      setFrequencyEnabled(true);
      const matchedTrack =
        REAL_MUSIC_TRACKS.find((t) => t.frequencies.includes(freq.id)) ?? null;
      const nextTrackId =
        musicTrackId !== null || musicStyle === 'none'
          ? matchedTrack?.id ?? null
          : null;
      if (nextTrackId) {
        setMusicTrackId(nextTrackId);
        setMusicStyle('none');
      }

      audioEngine.setMasterVolume(1);
      if (!isPlaying) {
        audioEngine.start();
      }
      applyFullEngineState(
        freq.hz,
        timbre,
        frequencyVolume,
        brainwave,
        binauralVolume,
        ambients,
        nextTrackId ? 'none' : musicStyle,
        musicVolume,
        nextTrackId
      );
      audioEngine.updateMediaSession(
        `${freq.hz} Hz — ${freq.titleKa}`,
        freq.subtitleKa,
        './images/app-icon.png'
      );
      if (!isPlaying) bumpSessionStats();
      setIsPlaying(true);
      if (openFullScreen) setPlayerOpen(true);
    },
    [
      timbre,
      frequencyVolume,
      brainwave,
      binauralVolume,
      ambients,
      musicStyle,
      musicVolume,
      musicTrackId,
      isPlaying,
      applyFullEngineState,
      bumpSessionStats,
    ]
  );

  const handleSelectRealTrack = useCallback(
    (track: RealMusicTrack | null) => {
      if (!track) {
        setMusicTrackId(null);
        void audioEngine.setMusicTrack(null);
        return;
      }
      setMusicTrackId(track.id);
      setMusicStyle('none');
      if (!isPlaying) {
        audioEngine.setMasterVolume(1);
        audioEngine.start();
        applyFullEngineState(
          frequencyEnabled ? selectedFreq.hz : null,
          timbre,
          frequencyVolume,
          brainwave,
          binauralVolume,
          ambients,
          'none',
          musicVolume,
          track.id
        );
        setIsPlaying(true);
        bumpSessionStats();
        return;
      }
      audioEngine.setMusicVolume(musicVolume);
      void audioEngine.setMusicTrack(track.audioUrl, setIsTrackLoading);
    },
    [
      isPlaying,
      frequencyEnabled,
      selectedFreq,
      timbre,
      frequencyVolume,
      brainwave,
      binauralVolume,
      ambients,
      musicVolume,
      applyFullEngineState,
      bumpSessionStats,
    ]
  );

  const handleApplyRecommendedMix = useCallback(
    (freq: SolfeggioFrequency) => {
      const nextAmbients: Record<AmbientId, number> = {
        ...INITIAL_AMBIENTS,
        [freq.recommendedAmbient]: 0.45,
      };
      setSelectedFreq(freq);
      setFrequencyEnabled(true);
      setBrainwave(freq.recommendedBrainwave);
      setAmbients(nextAmbients);
      setTimbre('cosmic');

      audioEngine.setMasterVolume(1);
      if (!isPlaying) {
        audioEngine.start();
      }
      applyFullEngineState(
        freq.hz,
        'cosmic',
        frequencyVolume,
        freq.recommendedBrainwave,
        binauralVolume,
        nextAmbients
      );
      audioEngine.updateMediaSession(
        `${freq.hz} Hz — იდეალური მიქსი`,
        freq.titleKa,
        './images/app-icon.png'
      );
      setIsPlaying(true);
      bumpSessionStats();
      showToast(`ჩაირთო ${freq.hz} Hz + რეკომენდებული ფონი`);
    },
    [frequencyVolume, binauralVolume, applyFullEngineState, bumpSessionStats, showToast]
  );

  const handlePlayChakra = useCallback(
    (chakra: ChakraItem) => {
      const match =
        SOLFEGGIO_FREQUENCIES.find((f) => f.hz === chakra.hz) ?? selectedFreq;
      if (isPlaying && selectedFreq.hz === chakra.hz) {
        audioEngine.pause();
        setIsPlaying(false);
        return;
      }
      handleSelectFrequency(match);
    },
    [isPlaying, selectedFreq, handleSelectFrequency]
  );

  const handleTimbreChange = (t: TimbreMode) => {
    setTimbre(t);
    audioEngine.setTimbre(t);
  };

  const handleFrequencyVolumeChange = (v: number) => {
    setFrequencyVolume(v);
    audioEngine.setFrequencyVolume(v);
  };

  const handleBrainwaveChange = (id: BrainwaveId) => {
    setBrainwave(id);
    if (id !== 'none' && !isPlaying) {
      audioEngine.start();
      audioEngine.setMasterVolume(1);
      setIsPlaying(true);
    }
    audioEngine.setBrainwave(
      id,
      frequencyEnabled ? Math.min(300, Math.max(150, selectedFreq.hz / 2)) : 200
    );
  };

  const handleBinauralVolumeChange = (v: number) => {
    setBinauralVolume(v);
    audioEngine.setBinauralVolume(v);
  };

  const handleAmbientChange = (id: AmbientId, v: number) => {
    setAmbients((prev) => ({ ...prev, [id]: v }));
    if (v > 0.01 && !isPlaying) {
      audioEngine.start();
      audioEngine.setMasterVolume(1);
      setIsPlaying(true);
    }
    audioEngine.setAmbientVolume(id, v);
  };

  const handleMusicStyleChange = (style: MusicStyleId) => {
    setMusicStyle(style);
    if (style !== 'none') {
      setMusicTrackId(null);
    }
    if (style !== 'none' && !isPlaying) {
      audioEngine.setMasterVolume(1);
      audioEngine.start();
      applyFullEngineState(
        frequencyEnabled ? selectedFreq.hz : null,
        timbre,
        frequencyVolume,
        brainwave,
        binauralVolume,
        ambients,
        style,
        musicVolume,
        null
      );
      setIsPlaying(true);
      bumpSessionStats();
      return;
    }
    audioEngine.setMusicVolume(musicVolume);
    audioEngine.setMusicStyle(style);
  };

  const handleMusicVolumeChange = (v: number) => {
    setMusicVolume(v);
    audioEngine.setMusicVolume(v);
  };

  const handleResetAmbients = () => {
    setAmbients(INITIAL_AMBIENTS);
    setBrainwave('none');
    setMusicStyle('none');
    setMusicTrackId(null);
    (Object.keys(INITIAL_AMBIENTS) as AmbientId[]).forEach((id) => {
      audioEngine.setAmbientVolume(id, 0);
    });
    audioEngine.setBrainwave('none');
    audioEngine.setMusicStyle('none');
    void audioEngine.setMusicTrack(null);
    showToast('ფონური ხმები და მუსიკა განულდა');
  };

  const handleSaveMix = (nameKa: string) => {
    const newMix: SavedMix = {
      id: `mix_${Date.now()}`,
      nameKa,
      createdAt: Date.now(),
      frequencyHz: frequencyEnabled ? selectedFreq.hz : null,
      timbre,
      frequencyVolume,
      brainwave,
      binauralVolume,
      ambients: { ...ambients },
      musicStyle,
      musicTrackId,
      musicVolume,
    };
    setSavedMixes((prev) => [newMix, ...prev]);
    showToast(`მიქსი „${nameKa}“ შენახულია`);
  };

  const handleLoadMix = (mix: SavedMix) => {
    const match = mix.frequencyHz
      ? SOLFEGGIO_FREQUENCIES.find((f) => f.hz === mix.frequencyHz)
      : null;
    if (match) {
      setSelectedFreq(match);
      setFrequencyEnabled(true);
    } else {
      setFrequencyEnabled(false);
    }
    const nextMusicStyle = mix.musicStyle ?? 'none';
    const nextMusicTrackId = mix.musicTrackId ?? null;
    const nextMusicVol = mix.musicVolume ?? 0.65;
    setTimbre(mix.timbre);
    setFrequencyVolume(mix.frequencyVolume);
    setBrainwave(mix.brainwave);
    setBinauralVolume(mix.binauralVolume);
    setAmbients(mix.ambients);
    setMusicStyle(nextMusicStyle);
    setMusicTrackId(nextMusicTrackId);
    setMusicVolume(nextMusicVol);

    audioEngine.setMasterVolume(1);
    if (!isPlaying) {
      audioEngine.start();
    }
    applyFullEngineState(
      mix.frequencyHz,
      mix.timbre,
      mix.frequencyVolume,
      mix.brainwave,
      mix.binauralVolume,
      mix.ambients,
      nextMusicStyle,
      nextMusicVol,
      nextMusicTrackId
    );
    setIsPlaying(true);
    showToast(`ჩაირთო მიქსი „${mix.nameKa}“`);
  };

  const handleDeleteMix = (id: string) => {
    setSavedMixes((prev) => prev.filter((m) => m.id !== id));
  };

  // Guided meditation / sleep story playback
  const handleStartSession = (session: GuidedSession) => {
    if (activeSession?.id === session.id) {
      handleToggleNarration();
      return;
    }

    setActiveSession(session);
    setNarrationTime(0);
    setNarrationDuration(0);

    // Pair with soft recommended Solfeggio + ambient background
    const match =
      SOLFEGGIO_FREQUENCIES.find((f) => f.hz === session.recommendedHz) ??
      selectedFreq;
    const nextAmb: Record<AmbientId, number> = {
      ...INITIAL_AMBIENTS,
      [session.recommendedAmbient]: 0.32,
    };
    setSelectedFreq(match);
    setFrequencyEnabled(true);
    setFrequencyVolume(0.3);
    setBrainwave(session.recommendedBrainwave);
    setAmbients(nextAmb);

    audioEngine.start();
    audioEngine.setMasterVolume(1);
    applyFullEngineState(
      match.hz,
      'cosmic',
      0.3,
      session.recommendedBrainwave,
      0.28,
      nextAmb
    );
    setIsPlaying(true);

    audioEngine.setNarrationVolume(narrationVolume);
    audioEngine.playNarration(
      session.audioUrl,
      () => {
        setIsNarrationPlaying(false);
        showToast('სესია დასრულდა — მშვიდობას გისურვებ');
      },
      (cur, dur) => {
        setNarrationTime(cur);
        setNarrationDuration(dur);
      }
    );
    audioEngine.updateMediaSession(
      session.titleKa,
      'სოლფეჯიო • ქართული მედიტაცია',
      session.coverImage
    );
    setIsNarrationPlaying(true);
    bumpSessionStats();
  };

  const handleToggleNarration = () => {
    if (!activeSession) return;
    if (isNarrationPlaying) {
      audioEngine.pauseNarration();
      setIsNarrationPlaying(false);
    } else {
      audioEngine.resumeNarration();
      setIsNarrationPlaying(true);
    }
  };

  const handleStopSession = () => {
    audioEngine.stopNarration();
    setActiveSession(null);
    setIsNarrationPlaying(false);
    setNarrationTime(0);
    setNarrationDuration(0);
  };

  const activeAmbientCount = useMemo(
    () => Object.values(ambients).filter((v) => v > 0.01).length,
    [ambients]
  );

  const formatTimerShort = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="min-h-screen cosmic-bg text-slate-100 flex flex-col">
      {/* Sticky cosmic header */}
      <header className="sticky top-0 z-30 pt-safe backdrop-blur-xl bg-[#070B19]/75 border-b border-white/5">
        <div className="max-w-2xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <img
              src="./images/app-icon.png"
              alt="სოლფეჯიო"
              className="w-9 h-9 rounded-2xl shadow-lg shadow-violet-500/30 border border-white/15"
            />
            <div className="min-w-0">
              <h1 className="text-base font-bold tracking-tight text-white leading-none">
                სოლფეჯიო
              </h1>
              <p className="text-[10px] text-violet-300/80 mt-0.5 truncate">
                სიხშირეები • ოფლაინ
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {stats.streakDays > 0 && (
              <div
                className="px-2.5 py-1.5 rounded-2xl bg-amber-500/15 border border-amber-400/25 flex items-center gap-1 text-[11px] text-amber-200 whitespace-nowrap"
                title={`სულ ${stats.totalMinutes} წუთი`}
              >
                <Flame className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>{stats.streakDays} დღე</span>
              </div>
            )}

            <button
              onClick={() => setTimerOpen(true)}
              className={`px-3 py-1.5 rounded-2xl border text-xs font-medium flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                remainingSeconds !== null
                  ? 'bg-violet-500/30 border-violet-400/50 text-white'
                  : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/10'
              }`}
            >
              <Clock className="w-3.5 h-3.5 text-cyan-300" />
              <span>
                {remainingSeconds !== null
                  ? formatTimerShort(remainingSeconds)
                  : 'ტაიმერი'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-2xl w-full mx-auto px-4 pt-4 pb-28">
        {activeTab === 'frequencies' && (
          <div className="space-y-5 pb-6">
            {/* Hero Visualizer Card */}
            <div className="glass-card rounded-3xl p-4">
              <FrequencyVisualizer
                isPlaying={isPlaying}
                color={selectedFreq.color}
                hz={frequencyEnabled ? selectedFreq.hz : null}
                label={selectedFreq.titleKa}
                subtitle={selectedFreq.subtitleKa}
                onTogglePlay={handleTogglePlay}
              />

              {/* Quick controls */}
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {(
                  [
                    { id: 'pure', label: 'სუფთა' },
                    { id: 'warm', label: 'თბილი' },
                    { id: 'cosmic', label: 'კოსმოსური' },
                  ] as { id: TimbreMode; label: string }[]
                ).map((m) => (
                  <button
                    key={m.id}
                    onClick={() => handleTimbreChange(m.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium transition cursor-pointer ${
                      timbre === m.id
                        ? 'bg-violet-500/30 border border-violet-400/50 text-white'
                        : 'bg-white/5 border border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}

                <button
                  onClick={() => handleApplyRecommendedMix(selectedFreq)}
                  className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-violet-600/80 to-cyan-600/80 hover:from-violet-500 hover:to-cyan-500 text-xs font-semibold text-white flex items-center gap-1.5 shadow-md cursor-pointer"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>იდეალური მიქსი</span>
                </button>
              </div>

              {/* Quick Music Strip */}
              <div className="mt-4 pt-3.5 border-t border-white/10 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-300 font-medium flex items-center gap-1.5">
                    <Music className="w-3.5 h-3.5 text-violet-300" />
                    {musicTrackId
                      ? `მუსიკა: ${REAL_MUSIC_TRACKS.find((t) => t.id === musicTrackId)?.titleKa ?? 'აქტიური'}`
                      : 'მედიტაციის მუსიკა'}
                  </span>
                  {(musicStyle !== 'none' || musicTrackId !== null) && (
                    <span className="text-violet-300 font-mono">
                      {Math.round(musicVolume * 100)}%
                    </span>
                  )}
                </div>
                <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  <button
                    onClick={() => {
                      handleSelectRealTrack(null);
                      handleMusicStyleChange('none');
                    }}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-medium shrink-0 transition cursor-pointer ${
                      musicStyle === 'none' && musicTrackId === null
                        ? 'bg-slate-700/80 border border-slate-400/40 text-white'
                        : 'bg-white/5 border border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    გამორთული
                  </button>
                  {REAL_MUSIC_TRACKS.filter((t) =>
                    t.frequencies.includes(selectedFreq.id)
                  ).map((tr) => {
                    const active = musicTrackId === tr.id;
                    return (
                      <button
                        key={tr.id}
                        onClick={() => handleSelectRealTrack(active ? null : tr)}
                        className={`px-3 py-1.5 rounded-xl text-[11px] font-medium shrink-0 transition cursor-pointer border ${
                          active ? 'text-white' : 'bg-white/5 border-white/10 text-slate-200'
                        }`}
                        style={
                          active
                            ? {
                                backgroundColor: `${tr.color}30`,
                                borderColor: `${tr.color}99`,
                              }
                            : undefined
                        }
                      >
                        ♪ {tr.titleKa}
                      </button>
                    );
                  })}
                  {MUSIC_STYLES.map((ms) => {
                    const active = musicTrackId === null && musicStyle === ms.id;
                    return (
                      <button
                        key={ms.id}
                        onClick={() => handleMusicStyleChange(ms.id)}
                        className={`px-3 py-1.5 rounded-xl text-[11px] font-medium shrink-0 transition cursor-pointer border ${
                          active ? 'text-white' : 'bg-white/5 border-white/10 text-slate-300'
                        }`}
                        style={
                          active
                            ? {
                                backgroundColor: `${ms.color}28`,
                                borderColor: `${ms.color}88`,
                              }
                            : undefined
                        }
                      >
                        {ms.nameKa}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* All 10 Solfeggio Frequencies Grid */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-slate-200">
                  წმინდა სოლფეჯიო სიხშირეები (174 – 963 Hz)
                </h3>
                <span className="text-[11px] text-slate-400">
                  {SOLFEGGIO_FREQUENCIES.length} სიხშირე
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {SOLFEGGIO_FREQUENCIES.map((freq) => {
                  const isSelected = selectedFreq.id === freq.id;
                  const isPlayingThis = isSelected && isPlaying;
                  return (
                    <div
                      key={freq.id}
                      onClick={() => handleSelectFrequency(freq)}
                      className={`relative rounded-3xl p-4 transition-all cursor-pointer ${
                        isSelected ? 'glass-card-active' : 'glass-card hover:border-white/25'
                      }`}
                      style={
                        isSelected
                          ? {
                              borderColor: `${freq.color}88`,
                              boxShadow: `0 0 24px -8px ${freq.color}66`,
                            }
                          : undefined
                      }
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <div
                            className="w-11 h-11 rounded-2xl flex flex-col items-center justify-center font-mono font-bold text-xs text-white shrink-0"
                            style={{
                              background: `linear-gradient(135deg, ${freq.color}bb, ${freq.color}40)`,
                              boxShadow: `0 0 14px ${freq.color}45`,
                            }}
                          >
                            <span>{freq.hz}</span>
                            <span className="text-[9px] font-normal opacity-90">Hz</span>
                          </div>
                          <div>
                            <div className="text-sm font-bold text-white leading-snug">
                              {freq.titleKa}
                            </div>
                            <div className="text-[11px] text-slate-400 mt-0.5 line-clamp-1">
                              {freq.subtitleKa}
                            </div>
                          </div>
                        </div>

                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setInfoFreq(freq);
                          }}
                          className="p-1.5 rounded-xl bg-white/5 hover:bg-white/15 text-slate-400 hover:text-white cursor-pointer"
                          title="დეტალურად"
                        >
                          <Info className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="mt-3 flex items-center justify-between text-[11px]">
                        <span className="text-slate-400">
                          {freq.chakraKa ? `ჩაკრა: ${freq.chakraKa}` : 'ჰარმონიული სიხშირე'}
                        </span>
                        <span
                          className="font-medium flex items-center gap-1"
                          style={{ color: freq.color }}
                        >
                          {isPlayingThis ? (
                            <>
                              <span className="w-1.5 h-1.5 rounded-full bg-current animate-ping" />
                              უკრავს
                            </>
                          ) : (
                            'ჩართვა'
                          )}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'chakras' && (
          <ChakrasView
            activeHz={frequencyEnabled ? selectedFreq.hz : null}
            isPlaying={isPlaying}
            onPlayChakra={handlePlayChakra}
          />
        )}

        {activeTab === 'mixer' && (
          <MixerView
            frequencyHz={frequencyEnabled ? selectedFreq.hz : null}
            timbre={timbre}
            frequencyVolume={frequencyVolume}
            brainwave={brainwave}
            binauralVolume={binauralVolume}
            ambients={ambients}
            musicStyle={musicStyle}
            musicVolume={musicVolume}
            savedMixes={savedMixes}
            onTimbreChange={handleTimbreChange}
            onFrequencyVolumeChange={handleFrequencyVolumeChange}
            onBrainwaveChange={handleBrainwaveChange}
            onBinauralVolumeChange={handleBinauralVolumeChange}
            onAmbientChange={handleAmbientChange}
            onMusicStyleChange={handleMusicStyleChange}
            onMusicVolumeChange={handleMusicVolumeChange}
            onSaveMix={handleSaveMix}
            onLoadMix={handleLoadMix}
            onDeleteMix={handleDeleteMix}
            onResetAmbients={handleResetAmbients}
          />
        )}

        {activeTab === 'breathe' && (
          <BreathingView
            onSelectFrequency={(hz) => {
              const found = SOLFEGGIO_FREQUENCIES.find((f) => f.hz === hz);
              if (found) {
                handleSelectFrequency(found);
                showToast(`ფონად ჩაირთო ${hz} Hz`);
              }
            }}
          />
        )}

        {activeTab === 'guided' && (
          <GuidedView
            activeSession={activeSession}
            isNarrationPlaying={isNarrationPlaying}
            narrationTime={narrationTime}
            narrationDuration={narrationDuration}
            narrationVolume={narrationVolume}
            onStartSession={handleStartSession}
            onToggleNarration={handleToggleNarration}
            onSeekNarration={(sec) => {
              audioEngine.seekNarration(sec);
              setNarrationTime(sec);
            }}
            onNarrationVolumeChange={(v) => {
              setNarrationVolume(v);
              audioEngine.setNarrationVolume(v);
            }}
            onStopSession={handleStopSession}
          />
        )}
      </main>

      {/* Mini Player Bar (tapping opens Full-Screen Player) */}
      {isPlaying && !playerOpen && (
        <div className="fixed bottom-[76px] left-0 right-0 z-30 px-4 pointer-events-none">
          <div className="max-w-2xl mx-auto pointer-events-auto">
            <div className="glass-card-active rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-3">
              <button
                onClick={() => setPlayerOpen(true)}
                className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
              >
                <span
                  className="w-2.5 h-2.5 rounded-full animate-pulse shrink-0"
                  style={{ backgroundColor: selectedFreq.color }}
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white truncate">
                    {selectedFreq.hz} Hz • {selectedFreq.titleKa}
                  </div>
                  <div className="text-[10px] text-slate-300 truncate">
                    {brainwave !== 'none' ? `ბინაურალური: ${brainwave.toUpperCase()}` : 'სოლფეჯიო'}
                    {activeAmbientCount > 0 ? ` • +${activeAmbientCount} ფონი` : ''}
                  </div>
                </div>
              </button>
              <button
                onClick={handleTogglePlay}
                className="w-9 h-9 rounded-full bg-violet-600 text-white flex items-center justify-center shrink-0 cursor-pointer"
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Cosmic Navigation */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 pb-safe bg-[#070B19]/90 backdrop-blur-xl border-t border-white/10">
        <div className="max-w-2xl mx-auto px-2 pt-2 flex items-center justify-around">
          {(
            [
              { id: 'frequencies', label: 'სიხშირეები', icon: Radio },
              { id: 'chakras', label: 'ჩაკრები', icon: Sparkles },
              { id: 'mixer', label: 'მიქსერი', icon: Sliders, badge: activeAmbientCount },
              { id: 'breathe', label: 'სუნთქვა', icon: Wind },
              { id: 'guided', label: 'მედიტაცია', icon: Moon },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`relative flex flex-col items-center gap-1 px-3 py-1.5 rounded-2xl transition cursor-pointer ${
                  active ? 'text-violet-300' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <div
                  className={`p-1.5 rounded-xl transition ${
                    active ? 'bg-violet-500/20' : ''
                  }`}
                >
                  <Icon className="w-5 h-5" />
                </div>
                <span className="text-[10px] font-medium">{item.label}</span>
                {'badge' in item && item.badge > 0 && (
                  <span className="absolute top-1 right-2 w-4 h-4 rounded-full bg-cyan-500 text-[9px] font-bold text-slate-950 flex items-center justify-center">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Frequency Info Modal */}
      {infoFreq && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          onClick={() => setInfoFreq(null)}
        >
          <div
            className="glass-card w-full max-w-md rounded-3xl p-5 border"
            style={{ borderColor: `${infoFreq.color}55` }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span
                  className="text-xs font-mono px-2.5 py-1 rounded-full"
                  style={{
                    backgroundColor: `${infoFreq.color}25`,
                    color: infoFreq.color,
                  }}
                >
                  {infoFreq.hz} Hz
                </span>
                <h3 className="text-lg font-bold text-white mt-2">
                  {infoFreq.titleKa}
                </h3>
                <p className="text-xs text-slate-400">{infoFreq.subtitleKa}</p>
              </div>
              <button
                onClick={() => setInfoFreq(null)}
                className="w-8 h-8 rounded-full bg-white/5 flex items-center justify-center text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed mt-3.5">
              {infoFreq.descriptionKa}
            </p>

            <div className="mt-4 space-y-2">
              <div className="text-xs font-semibold text-white">ძირითადი სარგებელი:</div>
              {infoFreq.benefitsKa.map((b, i) => (
                <div key={i} className="flex items-start gap-2 text-xs text-slate-300">
                  <Check className="w-4 h-4 shrink-0 mt-0.5" style={{ color: infoFreq.color }} />
                  <span>{b}</span>
                </div>
              ))}
            </div>

            <div className="mt-5 flex gap-2">
              <button
                onClick={() => {
                  handleSelectFrequency(infoFreq);
                  setInfoFreq(null);
                }}
                className="flex-1 py-3 rounded-2xl text-xs font-semibold text-white cursor-pointer"
                style={{ backgroundColor: infoFreq.color }}
              >
                სიხშირის ჩართვა
              </button>
              <button
                onClick={() => {
                  handleApplyRecommendedMix(infoFreq);
                  setInfoFreq(null);
                }}
                className="flex-1 py-3 rounded-2xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-white cursor-pointer"
              >
                იდეალური მიქსი
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full-Screen Frequency Player */}
      <FrequencyPlayerModal
        isOpen={playerOpen}
        onClose={() => setPlayerOpen(false)}
        frequency={selectedFreq}
        isPlaying={isPlaying}
        timbre={timbre}
        frequencyVolume={frequencyVolume}
        frequencyEnabled={frequencyEnabled}
        brainwave={brainwave}
        binauralVolume={binauralVolume}
        ambients={ambients}
        musicStyle={musicStyle}
        musicTrackId={musicTrackId}
        musicVolume={musicVolume}
        isTrackLoading={isTrackLoading}
        remainingSeconds={remainingSeconds}
        onTogglePlay={handleTogglePlay}
        onTimbreChange={handleTimbreChange}
        onFrequencyVolumeChange={handleFrequencyVolumeChange}
        onToggleFrequencyTone={() => {
          const next = !frequencyEnabled;
          setFrequencyEnabled(next);
          audioEngine.setFrequency(next ? selectedFreq.hz : null);
        }}
        onSelectRealTrack={handleSelectRealTrack}
        onSelectMusicStyle={handleMusicStyleChange}
        onMusicVolumeChange={handleMusicVolumeChange}
        onAmbientChange={handleAmbientChange}
        onBrainwaveChange={handleBrainwaveChange}
        onBinauralVolumeChange={handleBinauralVolumeChange}
        onApplyRecommendedMix={() => handleApplyRecommendedMix(selectedFreq)}
        onOpenTimer={() => setTimerOpen(true)}
        onOpenInfo={() => setInfoFreq(selectedFreq)}
        onQuickSaveMix={() =>
          handleSaveMix(`${selectedFreq.hz} Hz • ${selectedFreq.titleKa}`)
        }
      />

      {/* Sleep Timer Modal */}
      <TimerModal
        isOpen={timerOpen}
        onClose={() => setTimerOpen(false)}
        remainingSeconds={remainingSeconds}
        onSelectMinutes={(mins) => {
          fadeStartedRef.current = false;
          if (mins === null) {
            setRemainingSeconds(null);
            audioEngine.setMasterVolume(1);
            showToast('ტაიმერი გამორთულია');
          } else {
            setRemainingSeconds(mins * 60);
            audioEngine.setMasterVolume(1);
            showToast(`ტაიმერი დაყენდა ${mins} წუთზე`);
          }
        }}
      />

      {/* Floating Toast */}
      {toast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl bg-slate-900/95 border border-violet-400/40 text-xs font-medium text-white shadow-xl backdrop-blur">
          {toast}
        </div>
      )}
    </div>
  );
}
