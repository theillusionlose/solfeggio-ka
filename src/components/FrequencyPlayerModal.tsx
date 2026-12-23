import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  Clock,
  Info,
  BookmarkPlus,
  Music,
  Volume2,
  VolumeX,
  Bell,
  CloudRain,
  Waves,
  Trees,
  Flame,
  Sparkles,
  Headphones,
  Wand2,
  Loader2,
  SlidersHorizontal,
} from 'lucide-react';
import {
  AmbientId,
  BrainwaveId,
  MusicStyleId,
  RealMusicTrack,
  SolfeggioFrequency,
  TimbreMode,
} from '../types';
import {
  AMBIENT_SOUNDS,
  BRAINWAVES,
  MUSIC_STYLES,
  REAL_MUSIC_TRACKS,
} from '../data/solfeggioData';
import { FrequencyVisualizer } from './FrequencyVisualizer';

interface FrequencyPlayerModalProps {
  isOpen: boolean;
  onClose: () => void;
  frequency: SolfeggioFrequency;
  isPlaying: boolean;
  timbre: TimbreMode;
  frequencyVolume: number;
  frequencyEnabled: boolean;
  brainwave: BrainwaveId;
  binauralVolume: number;
  ambients: Record<AmbientId, number>;
  musicStyle: MusicStyleId;
  musicTrackId: string | null;
  musicVolume: number;
  isTrackLoading: boolean;
  remainingSeconds: number | null;
  onTogglePlay: () => void;
  onTimbreChange: (t: TimbreMode) => void;
  onFrequencyVolumeChange: (v: number) => void;
  onToggleFrequencyTone: () => void;
  onSelectRealTrack: (track: RealMusicTrack | null) => void;
  onSelectMusicStyle: (style: MusicStyleId) => void;
  onMusicVolumeChange: (v: number) => void;
  onAmbientChange: (id: AmbientId, v: number) => void;
  onBrainwaveChange: (id: BrainwaveId) => void;
  onBinauralVolumeChange: (v: number) => void;
  onApplyRecommendedMix: () => void;
  onOpenTimer: () => void;
  onOpenInfo: () => void;
  onQuickSaveMix: () => void;
}

const AMBIENT_ICONS: Record<AmbientId, React.ReactNode> = {
  bowls: <Bell className="w-4 h-4" />,
  rain: <CloudRain className="w-4 h-4" />,
  ocean: <Waves className="w-4 h-4" />,
  forest: <Trees className="w-4 h-4" />,
  fire: <Flame className="w-4 h-4" />,
  cosmic: <Sparkles className="w-4 h-4" />,
};

export const FrequencyPlayerModal: React.FC<FrequencyPlayerModalProps> = ({
  isOpen,
  onClose,
  frequency,
  isPlaying,
  timbre,
  frequencyVolume,
  frequencyEnabled,
  brainwave,
  binauralVolume,
  ambients,
  musicStyle,
  musicTrackId,
  musicVolume,
  isTrackLoading,
  remainingSeconds,
  onTogglePlay,
  onTimbreChange,
  onFrequencyVolumeChange,
  onToggleFrequencyTone,
  onSelectRealTrack,
  onSelectMusicStyle,
  onMusicVolumeChange,
  onAmbientChange,
  onBrainwaveChange,
  onBinauralVolumeChange,
  onApplyRecommendedMix,
  onOpenTimer,
  onOpenInfo,
  onQuickSaveMix,
}) => {
  const [focusedAmbient, setFocusedAmbient] = useState<AmbientId | null>(null);
  const [showAllTracks, setShowAllTracks] = useState(false);
  const [showBinaural, setShowBinaural] = useState(false);

  const matchedTracks = useMemo(
    () => REAL_MUSIC_TRACKS.filter((t) => t.frequencies.includes(frequency.id)),
    [frequency.id]
  );

  const visibleTracks = showAllTracks ? REAL_MUSIC_TRACKS : matchedTracks;
  const activeRealTrack = useMemo(
    () => REAL_MUSIC_TRACKS.find((t) => t.id === musicTrackId) ?? null,
    [musicTrackId]
  );

  const isMusicOn = musicTrackId !== null || musicStyle !== 'none';

  if (!isOpen) return null;

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const handleToggleMusicMaster = () => {
    if (isMusicOn) {
      onSelectRealTrack(null);
      onSelectMusicStyle('none');
    } else if (matchedTracks[0]) {
      onSelectRealTrack(matchedTracks[0]);
    } else {
      onSelectMusicStyle('piano');
    }
  };

  const handleAmbientChipClick = (id: AmbientId) => {
    const current = ambients[id] ?? 0;
    if (current > 0.01) {
      onAmbientChange(id, 0);
      if (focusedAmbient === id) setFocusedAmbient(null);
    } else {
      onAmbientChange(id, 0.45);
      setFocusedAmbient(id);
    }
  };

  // Order ambients so Singing Bowls is first (as requested: music, bowls, nature)
  const orderedAmbients = [
    ...AMBIENT_SOUNDS.filter((a) => a.id === 'bowls'),
    ...AMBIENT_SOUNDS.filter((a) => a.id !== 'bowls'),
  ];

  return (
    <div
      className="fixed inset-0 z-50 overflow-y-auto cosmic-bg text-slate-100"
      style={{
        background: `radial-gradient(ellipse 90% 45% at 50% 8%, ${frequency.color}30, transparent 62%), #070B19`,
      }}
    >
      <div className="max-w-xl mx-auto min-h-full flex flex-col px-4 pt-safe pb-10">
        {/* Top Action Bar */}
        <div className="flex items-center justify-between py-3 sticky top-0 z-20 backdrop-blur-md bg-[#070B19]/60 -mx-4 px-4">
          <button
            onClick={onClose}
            aria-label="უკან"
            className="w-10 h-10 rounded-2xl bg-white/8 hover:bg-white/15 border border-white/10 flex items-center justify-center text-slate-200 cursor-pointer"
          >
            <ChevronDown className="w-5 h-5" />
          </button>

          <div className="text-center min-w-0 px-2">
            <span
              className="text-xs font-mono font-bold px-2.5 py-0.5 rounded-full"
              style={{
                backgroundColor: `${frequency.color}28`,
                color: frequency.color,
              }}
            >
              {frequency.hz} Hz
              {frequency.chakraKa ? ` • ${frequency.chakraKa}` : ''}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={onOpenTimer}
              className={`h-10 px-2.5 rounded-2xl border flex items-center gap-1 text-xs font-medium cursor-pointer ${
                remainingSeconds !== null
                  ? 'bg-violet-500/30 border-violet-400/50 text-white'
                  : 'bg-white/8 border-white/10 text-slate-200'
              }`}
              title="ტაიმერი"
            >
              <Clock className="w-4 h-4 text-cyan-300" />
              {remainingSeconds !== null && (
                <span className="font-mono text-[11px]">
                  {formatTimer(remainingSeconds)}
                </span>
              )}
            </button>
            <button
              onClick={onQuickSaveMix}
              className="w-10 h-10 rounded-2xl bg-white/8 hover:bg-white/15 border border-white/10 flex items-center justify-center text-slate-200 cursor-pointer"
              title="მიქსის შენახვა"
            >
              <BookmarkPlus className="w-4 h-4 text-pink-300" />
            </button>
            <button
              onClick={onOpenInfo}
              className="w-10 h-10 rounded-2xl bg-white/8 hover:bg-white/15 border border-white/10 flex items-center justify-center text-slate-200 cursor-pointer"
              title="სიხშირის შესახებ"
            >
              <Info className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Center Visualizer Orb */}
        <div className="mt-1">
          <FrequencyVisualizer
            isPlaying={isPlaying}
            color={frequency.color}
            hz={frequencyEnabled ? frequency.hz : null}
            label={frequency.titleKa}
            subtitle={frequency.subtitleKa}
            onTogglePlay={onTogglePlay}
          />
        </div>

        {/* Solfeggio Tone Controls */}
        <div className="mt-4 glass-card rounded-3xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <button
              onClick={onToggleFrequencyTone}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border transition cursor-pointer ${
                frequencyEnabled
                  ? 'bg-violet-500/25 border-violet-400/50 text-white'
                  : 'bg-white/5 border-white/10 text-slate-400'
              }`}
            >
              {frequencyEnabled ? (
                <Volume2 className="w-3.5 h-3.5 text-violet-300" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" />
              )}
              <span>სიხშირე {frequency.hz} Hz</span>
            </button>

            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: 'pure', label: 'სუფთა' },
                  { id: 'warm', label: 'თბილი' },
                  { id: 'cosmic', label: 'კოსმოსური' },
                ] as { id: TimbreMode; label: string }[]
              ).map((m) => (
                <button
                  key={m.id}
                  onClick={() => onTimbreChange(m.id)}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-medium transition cursor-pointer ${
                    timbre === m.id
                      ? 'bg-white/20 text-white'
                      : 'bg-white/5 text-slate-400 hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {frequencyEnabled && (
            <div className="flex items-center gap-3">
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={frequencyVolume}
                onChange={(e) => onFrequencyVolumeChange(parseFloat(e.target.value))}
                className="flex-1 cosmic-slider"
              />
              <span className="text-[11px] font-mono text-slate-300 w-8 text-right">
                {Math.round(frequencyVolume * 100)}%
              </span>
            </div>
          )}
        </div>

        {/* Music Selection Card (Real Curated Tracks + Generative Styles) */}
        <div className="mt-3.5 glass-card rounded-3xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <button
              onClick={handleToggleMusicMaster}
              className="flex items-center gap-2 text-left cursor-pointer"
            >
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center transition ${
                  isMusicOn
                    ? 'bg-violet-500/30 text-violet-200'
                    : 'bg-white/5 text-slate-400'
                }`}
              >
                {isTrackLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Music className="w-4 h-4" />
                )}
              </div>
              <div>
                <div className="text-xs font-bold text-white">
                  მუსიკა {isMusicOn ? '• ჩართულია' : '• გამორთულია'}
                </div>
                <div className="text-[10px] text-slate-400">
                  {activeRealTrack
                    ? `${activeRealTrack.titleKa} (${activeRealTrack.tuningLabel})`
                    : musicStyle !== 'none'
                      ? `ჰარმონიული სინთი • ${MUSIC_STYLES.find((m) => m.id === musicStyle)?.nameKa}`
                      : 'აირჩიე ნაწარმოები ან სტილი'}
                </div>
              </div>
            </button>

            <button
              onClick={() => setShowAllTracks((v) => !v)}
              className="text-[11px] text-cyan-300 hover:text-cyan-200 px-2.5 py-1 rounded-xl bg-white/5 cursor-pointer"
            >
              {showAllTracks ? 'რეკომენდებული' : `ყველა (${REAL_MUSIC_TRACKS.length})`}
            </button>
          </div>

          {/* Curated Real Compositions */}
          <div className="space-y-2">
            {visibleTracks.map((track) => {
              const active = musicTrackId === track.id;
              return (
                <button
                  key={track.id}
                  onClick={() => onSelectRealTrack(active ? null : track)}
                  className={`w-full text-left p-3 rounded-2xl border transition flex items-center justify-between gap-2 cursor-pointer ${
                    active
                      ? 'bg-violet-500/20 border-violet-400/55 text-white'
                      : 'bg-white/[0.04] border-white/10 text-slate-200 hover:bg-white/10'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate flex items-center gap-1.5">
                      <span>{track.titleKa}</span>
                      <span
                        className="text-[9px] px-1.5 py-0.5 rounded-full font-mono shrink-0"
                        style={{
                          backgroundColor: `${track.color}28`,
                          color: track.color,
                        }}
                      >
                        {track.tuningLabel}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400 truncate mt-0.5">
                      {track.subtitleKa} • {track.artistKa}
                    </div>
                  </div>
                  <span className="text-[10px] font-medium shrink-0 text-violet-300">
                    {active ? (isTrackLoading ? 'იტვირთება...' : 'აქტიური') : 'არჩევა'}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Generative Harmonic Styles Row */}
          <div className="pt-1">
            <div className="text-[10px] text-slate-400 mb-1.5">
              ან ჰარმონიული სინთეზატორი (0 დისონანსი):
            </div>
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {MUSIC_STYLES.map((ms) => {
                const active = musicTrackId === null && musicStyle === ms.id;
                return (
                  <button
                    key={ms.id}
                    onClick={() => onSelectMusicStyle(active ? 'none' : ms.id)}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-medium shrink-0 transition border cursor-pointer ${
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

          {/* Music Volume Slider */}
          {isMusicOn && (
            <div className="flex items-center gap-3 pt-1">
              <Volume2 className="w-3.5 h-3.5 text-violet-300 shrink-0" />
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={musicVolume}
                onChange={(e) => onMusicVolumeChange(parseFloat(e.target.value))}
                className="flex-1 cosmic-slider"
              />
              <span className="text-[11px] font-mono text-slate-300 w-8 text-right">
                {Math.round(musicVolume * 100)}%
              </span>
            </div>
          )}
        </div>

        {/* Quick Sound Layer Toggles (Bowls, Nature, Binaural, Ideal Mix) */}
        <div className="mt-3.5 glass-card rounded-3xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-white flex items-center gap-1.5">
              <SlidersHorizontal className="w-3.5 h-3.5 text-cyan-300" />
              თასები და გარემოს ხმები
            </span>
            <button
              onClick={onApplyRecommendedMix}
              className="px-2.5 py-1 rounded-xl bg-gradient-to-r from-violet-600/80 to-cyan-600/80 text-[11px] font-semibold text-white flex items-center gap-1 cursor-pointer"
            >
              <Wand2 className="w-3 h-3" />
              <span>იდეალური მიქსი</span>
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {orderedAmbients.map((amb) => {
              const vol = ambients[amb.id] ?? 0;
              const active = vol > 0.01;
              return (
                <button
                  key={amb.id}
                  onClick={() => handleAmbientChipClick(amb.id)}
                  className={`p-2.5 rounded-2xl border text-left transition cursor-pointer ${
                    active ? 'text-white' : 'bg-white/[0.04] border-white/10 text-slate-300'
                  }`}
                  style={
                    active
                      ? {
                          backgroundColor: `${amb.color}25`,
                          borderColor: `${amb.color}88`,
                        }
                      : undefined
                  }
                >
                  <div className="flex items-center justify-between">
                    <span style={{ color: active ? amb.color : '#94a3b8' }}>
                      {AMBIENT_ICONS[amb.id]}
                    </span>
                    {active && (
                      <span className="text-[10px] font-mono text-slate-200">
                        {Math.round(vol * 100)}%
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] font-semibold mt-1.5 truncate">
                    {amb.nameKa}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Inline Slider for focused active ambient */}
          {focusedAmbient && (ambients[focusedAmbient] ?? 0) > 0.01 && (
            <div className="pt-2 border-t border-white/10 flex items-center gap-3">
              <span className="text-[11px] text-slate-300 shrink-0">
                {AMBIENT_SOUNDS.find((a) => a.id === focusedAmbient)?.nameKa}:
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={ambients[focusedAmbient]}
                onChange={(e) =>
                  onAmbientChange(focusedAmbient, parseFloat(e.target.value))
                }
                className="flex-1 cosmic-slider"
              />
              <span className="text-[11px] font-mono text-slate-300 w-8 text-right">
                {Math.round(ambients[focusedAmbient] * 100)}%
              </span>
            </div>
          )}

          {/* Binaural Beats Toggle Row */}
          <div className="pt-2 border-t border-white/10">
            <button
              onClick={() => setShowBinaural((v) => !v)}
              className="w-full flex items-center justify-between text-xs text-slate-300 cursor-pointer"
            >
              <span className="flex items-center gap-1.5 font-medium">
                <Headphones className="w-3.5 h-3.5 text-cyan-300" />
                ბინაურალური ტალღები
              </span>
              <span className="text-[11px] text-cyan-300">
                {brainwave === 'none'
                  ? 'გამორთული'
                  : BRAINWAVES.find((b) => b.id === brainwave)?.nameKa}
              </span>
            </button>

            {showBinaural && (
              <div className="mt-2.5 space-y-2.5">
                <div className="flex flex-wrap gap-1.5">
                  <button
                    onClick={() => onBrainwaveChange('none')}
                    className={`px-2.5 py-1 rounded-xl text-[11px] cursor-pointer ${
                      brainwave === 'none'
                        ? 'bg-slate-700 text-white'
                        : 'bg-white/5 text-slate-400'
                    }`}
                  >
                    გამორთული
                  </button>
                  {BRAINWAVES.map((bw) => (
                    <button
                      key={bw.id}
                      onClick={() => onBrainwaveChange(bw.id)}
                      className={`px-2.5 py-1 rounded-xl text-[11px] border cursor-pointer ${
                        brainwave === bw.id
                          ? 'text-white'
                          : 'bg-white/5 border-white/10 text-slate-300'
                      }`}
                      style={
                        brainwave === bw.id
                          ? {
                              backgroundColor: `${bw.color}28`,
                              borderColor: `${bw.color}88`,
                            }
                          : undefined
                      }
                    >
                      {bw.nameKa} ({bw.beatHz} Hz)
                    </button>
                  ))}
                </div>
                {brainwave !== 'none' && (
                  <div className="flex items-center gap-3">
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={binauralVolume}
                      onChange={(e) =>
                        onBinauralVolumeChange(parseFloat(e.target.value))
                      }
                      className="flex-1 cosmic-slider"
                    />
                    <span className="text-[11px] font-mono text-slate-300 w-8 text-right">
                      {Math.round(binauralVolume * 100)}%
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* CC BY 4.0 & Public Domain Audio Credits */}
        <p className="text-[10px] text-slate-500 text-center mt-5 leading-relaxed px-2">
          მუსიკალური ავტორები: Kevin MacLeod (incompetech.com, CC BY 4.0) • კლასიკური ჩანაწერები: სატი, დებიუსი, ბახი (Public Domain / Wikimedia Commons).
        </p>
      </div>
    </div>
  );
};
