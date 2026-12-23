import React, { useState } from 'react';
import {
  Moon,
  Sparkles,
  Play,
  Pause,
  BookOpen,
  Volume2,
  X,
} from 'lucide-react';
import { GUIDED_SESSIONS } from '../data/solfeggioData';
import { GuidedSession } from '../types';

interface GuidedViewProps {
  activeSession: GuidedSession | null;
  isNarrationPlaying: boolean;
  narrationTime: number;
  narrationDuration: number;
  narrationVolume: number;
  onStartSession: (session: GuidedSession) => void;
  onToggleNarration: () => void;
  onSeekNarration: (sec: number) => void;
  onNarrationVolumeChange: (vol: number) => void;
  onStopSession: () => void;
}

export const GuidedView: React.FC<GuidedViewProps> = ({
  activeSession,
  isNarrationPlaying,
  narrationTime,
  narrationDuration,
  narrationVolume,
  onStartSession,
  onToggleNarration,
  onSeekNarration,
  onNarrationVolumeChange,
  onStopSession,
}) => {
  const [filter, setFilter] = useState<'all' | 'meditation' | 'sleep'>('all');
  const [showScript, setShowScript] = useState(false);

  const filtered = GUIDED_SESSIONS.filter((s) =>
    filter === 'all' ? true : s.category === filter
  );

  const formatTime = (sec: number) => {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="space-y-5 pb-8">
      <div>
        <h2 className="text-xl font-bold text-white flex items-center gap-2">
          <Moon className="w-5 h-5 text-indigo-300" />
          ქართული მედიტაციები და ძილის ისტორიები
        </h2>
        <p className="text-xs text-slate-400 mt-0.5">
          ჩაშენებული ქართული გახმოვანება სამკურნალო სიხშირეების ფონზე — 100% ოფლაინ
        </p>
      </div>

      {/* Category Filter */}
      <div className="flex gap-2">
        {(
          [
            { id: 'all', label: 'ყველა' },
            { id: 'meditation', label: 'მედიტაცია' },
            { id: 'sleep', label: 'ძილის ისტორიები' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            onClick={() => setFilter(tab.id)}
            className={`px-4 py-2 rounded-2xl text-xs font-medium transition cursor-pointer ${
              filter === tab.id
                ? 'bg-violet-600 text-white shadow-lg shadow-violet-600/30'
                : 'bg-white/5 text-slate-300 hover:bg-white/10'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Active Guided Player Card */}
      {activeSession && (
        <div className="glass-card-active rounded-3xl overflow-hidden">
          <div className="relative h-40">
            <img
              src={activeSession.coverImage}
              alt={activeSession.titleKa}
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0b1026] via-[#0b1026]/50 to-transparent" />
            <button
              onClick={onStopSession}
              className="absolute top-3 right-3 w-8 h-8 rounded-full bg-black/50 backdrop-blur flex items-center justify-center text-white cursor-pointer"
              title="დახურვა"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="absolute bottom-3 left-4 right-4">
              <span className="text-[10px] uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-violet-500/40 text-violet-100 backdrop-blur">
                {activeSession.category === 'sleep' ? 'ძილის ისტორია' : 'მედიტაცია'} •{' '}
                {activeSession.recommendedHz} Hz
              </span>
              <h3 className="text-lg font-bold text-white mt-1">
                {activeSession.titleKa}
              </h3>
            </div>
          </div>

          <div className="p-4 space-y-3.5">
            {/* Seek slider */}
            <div className="space-y-1">
              <input
                type="range"
                min={0}
                max={Math.max(1, narrationDuration)}
                step={0.5}
                value={Math.min(narrationTime, narrationDuration || 1)}
                onChange={(e) => onSeekNarration(parseFloat(e.target.value))}
                className="w-full cosmic-slider"
              />
              <div className="flex justify-between text-[11px] font-mono text-slate-400">
                <span>{formatTime(narrationTime)}</span>
                <span>{formatTime(narrationDuration)}</span>
              </div>
            </div>

            {/* Play / Pause & Voice Volume */}
            <div className="flex items-center gap-3">
              <button
                onClick={onToggleNarration}
                className="w-12 h-12 shrink-0 rounded-full bg-gradient-to-br from-violet-500 to-cyan-500 flex items-center justify-center text-white shadow-lg shadow-violet-500/40 active:scale-95 transition cursor-pointer"
              >
                {isNarrationPlaying ? (
                  <Pause className="w-5 h-5 fill-current" />
                ) : (
                  <Play className="w-5 h-5 fill-current ml-0.5" />
                )}
              </button>

              <div className="flex-1 flex items-center gap-2 bg-white/5 rounded-2xl px-3 py-2">
                <Volume2 className="w-4 h-4 text-violet-300 shrink-0" />
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={narrationVolume}
                  onChange={(e) => onNarrationVolumeChange(parseFloat(e.target.value))}
                  className="w-full cosmic-slider"
                  title="გახმოვანების ხმა"
                />
              </div>

              <button
                onClick={() => setShowScript((s) => !s)}
                className={`px-3 py-2.5 rounded-2xl text-xs font-medium flex items-center gap-1.5 border transition cursor-pointer ${
                  showScript
                    ? 'bg-violet-500/30 border-violet-400/50 text-white'
                    : 'bg-white/5 border-white/10 text-slate-300'
                }`}
              >
                <BookOpen className="w-4 h-4" />
                <span className="hidden sm:inline">ტექსტი</span>
              </button>
            </div>

            {showScript && (
              <div className="mt-2 pt-3 border-t border-white/10 space-y-2.5 max-h-60 overflow-y-auto pr-1">
                {activeSession.scriptKa.map((para, idx) => (
                  <p key={idx} className="text-xs text-slate-300 leading-relaxed">
                    {para}
                  </p>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Session Cards Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        {filtered.map((session) => {
          const isCurrent = activeSession?.id === session.id;
          return (
            <button
              key={session.id}
              onClick={() => onStartSession(session)}
              className={`group text-left rounded-3xl overflow-hidden transition cursor-pointer ${
                isCurrent ? 'glass-card-active' : 'glass-card hover:border-violet-400/35'
              }`}
            >
              <div className="relative h-36 overflow-hidden">
                <img
                  src={session.coverImage}
                  alt={session.titleKa}
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#090e22] via-transparent to-black/20" />
                <div className="absolute top-3 left-3 flex items-center gap-1.5">
                  <span className="text-[10px] font-medium px-2.5 py-1 rounded-full bg-black/50 backdrop-blur text-slate-100 flex items-center gap-1">
                    {session.category === 'sleep' ? (
                      <Moon className="w-3 h-3 text-cyan-300" />
                    ) : (
                      <Sparkles className="w-3 h-3 text-violet-300" />
                    )}
                    {session.category === 'sleep' ? 'ძილი' : 'მედიტაცია'}
                  </span>
                </div>
                <span className="absolute top-3 right-3 text-[10px] font-mono px-2 py-1 rounded-full bg-black/55 backdrop-blur text-slate-200">
                  {session.durationLabel}
                </span>
                <div className="absolute bottom-3 right-3 w-10 h-10 rounded-full bg-violet-600/90 group-hover:bg-violet-500 flex items-center justify-center text-white shadow-lg">
                  {isCurrent && isNarrationPlaying ? (
                    <Pause className="w-4 h-4 fill-current" />
                  ) : (
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  )}
                </div>
              </div>
              <div className="p-3.5">
                <h3 className="text-sm font-bold text-white">{session.titleKa}</h3>
                <p className="text-xs text-slate-400 mt-1 line-clamp-2">
                  {session.subtitleKa}
                </p>
                <div className="mt-2.5 flex items-center gap-2 text-[10px] text-violet-300">
                  <span>{session.recommendedHz} Hz ფონით</span>
                  <span>•</span>
                  <span>100% ოფლაინ</span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
