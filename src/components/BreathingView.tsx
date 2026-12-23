import React, { useEffect, useRef, useState } from 'react';
import { Wind, Play, Square, Volume2, VolumeX, Sparkles } from 'lucide-react';
import { BREATHING_EXERCISES } from '../data/solfeggioData';
import { BreathingExercise } from '../types';
import { audioEngine } from '../audio/AudioEngine';

interface BreathingViewProps {
  onSelectFrequency: (hz: number) => void;
}

export const BreathingView: React.FC<BreathingViewProps> = ({ onSelectFrequency }) => {
  const [selected, setSelected] = useState<BreathingExercise>(BREATHING_EXERCISES[0]);
  const [active, setActive] = useState(false);
  const [phaseIdx, setPhaseIdx] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState(selected.phases[0].seconds);
  const [cycles, setCycles] = useState(0);
  const [soundCue, setSoundCue] = useState(true);

  const phaseIdxRef = useRef(0);
  const soundCueRef = useRef(soundCue);
  soundCueRef.current = soundCue;

  useEffect(() => {
    setActive(false);
    setPhaseIdx(0);
    phaseIdxRef.current = 0;
    setSecondsLeft(selected.phases[0].seconds);
    setCycles(0);
  }, [selected]);

  useEffect(() => {
    if (!active) return;

    const currentPhase = selected.phases[phaseIdxRef.current];
    if (soundCueRef.current) {
      audioEngine.playBreathCue(currentPhase.type);
    }

    let sec = currentPhase.seconds;
    setSecondsLeft(sec);

    const timer = window.setInterval(() => {
      sec -= 1;
      if (sec <= 0) {
        const nextIdx = (phaseIdxRef.current + 1) % selected.phases.length;
        if (nextIdx === 0) {
          setCycles((c) => c + 1);
        }
        phaseIdxRef.current = nextIdx;
        setPhaseIdx(nextIdx);
        const nextPhase = selected.phases[nextIdx];
        sec = nextPhase.seconds;
        setSecondsLeft(sec);
        if (soundCueRef.current) {
          audioEngine.playBreathCue(nextPhase.type);
        }
      } else {
        setSecondsLeft(sec);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [active, selected]);

  const currentPhase = selected.phases[phaseIdx] ?? selected.phases[0];

  const getSphereScale = () => {
    if (!active) return 0.78;
    if (currentPhase.type === 'inhale') return 1.18;
    if (currentPhase.type === 'hold') return 1.18;
    if (currentPhase.type === 'exhale') return 0.72;
    return 0.72;
  };

  return (
    <div className="space-y-5 pb-8">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            <Wind className="w-5 h-5 text-cyan-300" />
            პრანაიამა — სუნთქვა
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            სუნთქვის ტექნიკები ნერვული სისტემის დასამშვიდებლად
          </p>
        </div>
        <button
          onClick={() => setSoundCue((v) => !v)}
          className={`p-2.5 rounded-2xl border transition cursor-pointer ${
            soundCue
              ? 'bg-violet-500/20 border-violet-400/40 text-violet-200'
              : 'bg-white/5 border-white/10 text-slate-400'
          }`}
          title="სუნთქვის ზარის სიგნალი"
        >
          {soundCue ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
        </button>
      </div>

      {/* Exercise selector pills */}
      <div className="grid grid-cols-2 gap-2.5">
        {BREATHING_EXERCISES.map((ex) => {
          const isSel = ex.id === selected.id;
          return (
            <button
              key={ex.id}
              onClick={() => setSelected(ex)}
              className={`text-left p-3.5 rounded-2xl transition cursor-pointer ${
                isSel ? 'glass-card-active' : 'glass-card hover:border-white/25'
              }`}
            >
              <div className="flex items-center justify-between">
                <span
                  className="text-[11px] font-mono px-2 py-0.5 rounded-full"
                  style={{ backgroundColor: `${ex.color}25`, color: ex.color }}
                >
                  {ex.patternLabel}
                </span>
              </div>
              <div className="text-sm font-semibold text-white mt-2">{ex.nameKa}</div>
              <div className="text-[11px] text-slate-400 mt-0.5 line-clamp-1">
                {ex.subtitleKa}
              </div>
            </button>
          );
        })}
      </div>

      {/* Interactive animated cosmic breathing orb */}
      <div className="glass-card rounded-3xl p-6 flex flex-col items-center">
        <div className="relative w-56 h-56 flex items-center justify-center my-2">
          {/* Outer breathing halo */}
          <div
            className="absolute inset-0 rounded-full transition-transform ease-in-out"
            style={{
              transform: `scale(${getSphereScale()})`,
              transitionDuration: `${active ? Math.max(0.8, currentPhase.seconds) : 0.6}s`,
              background: `radial-gradient(circle, ${selected.color}42 0%, ${selected.color}12 60%, transparent 75%)`,
            }}
          />
          {/* Inner glowing core */}
          <div
            className="w-36 h-36 rounded-full flex flex-col items-center justify-center transition-transform ease-in-out border"
            style={{
              transform: `scale(${getSphereScale()})`,
              transitionDuration: `${active ? Math.max(0.8, currentPhase.seconds) : 0.6}s`,
              background: `radial-gradient(circle at 35% 30%, ${selected.color}55, rgba(15, 23, 42, 0.92) 78%)`,
              borderColor: `${selected.color}88`,
              boxShadow: `0 0 35px ${selected.color}45`,
            }}
          >
            <span className="text-lg font-bold text-white">
              {active ? currentPhase.labelKa : 'მზად ხარ?'}
            </span>
            <span className="text-3xl font-mono font-bold text-white mt-1">
              {active ? secondsLeft : selected.patternLabel}
            </span>
          </div>
        </div>

        <p className="text-xs text-slate-300 text-center max-w-sm mt-2 leading-relaxed">
          {selected.descriptionKa}
        </p>

        <div className="flex items-center gap-3 mt-5 w-full max-w-xs">
          <button
            onClick={() => setActive((a) => !a)}
            className="flex-1 py-3.5 rounded-2xl font-semibold text-sm text-white flex items-center justify-center gap-2 transition active:scale-95 cursor-pointer"
            style={{
              background: active
                ? 'linear-gradient(135deg, #ef4444, #dc2626)'
                : `linear-gradient(135deg, ${selected.color}, #6d28d9)`,
              boxShadow: `0 8px 24px -6px ${selected.color}70`,
            }}
          >
            {active ? (
              <>
                <Square className="w-4 h-4 fill-current" />
                <span>შეჩერება</span>
              </>
            ) : (
              <>
                <Play className="w-4 h-4 fill-current" />
                <span>სესიის დაწყება</span>
              </>
            )}
          </button>
        </div>

        <div className="flex items-center justify-between w-full mt-5 pt-4 border-t border-white/10 text-xs text-slate-400">
          <span>დასრულებული ციკლები: <strong className="text-white">{cycles}</strong></span>
          <button
            onClick={() => onSelectFrequency(selected.recommendedHz)}
            className="flex items-center gap-1.5 text-violet-300 hover:text-violet-200 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>ფონად {selected.recommendedHz} Hz ჩართვა</span>
          </button>
        </div>
      </div>
    </div>
  );
};
