import React from 'react';
import { Clock, X, Infinity as InfinityIcon } from 'lucide-react';

interface TimerModalProps {
  isOpen: boolean;
  onClose: () => void;
  remainingSeconds: number | null;
  onSelectMinutes: (minutes: number | null) => void;
}

const PRESETS = [
  { label: '5 წთ', minutes: 5 },
  { label: '10 წთ', minutes: 10 },
  { label: '15 წთ', minutes: 15 },
  { label: '20 წთ', minutes: 20 },
  { label: '30 წთ', minutes: 30 },
  { label: '45 წთ', minutes: 45 },
  { label: '60 წთ', minutes: 60 },
  { label: '90 წთ', minutes: 90 },
];

export const TimerModal: React.FC<TimerModalProps> = ({
  isOpen,
  onClose,
  remainingSeconds,
  onSelectMinutes,
}) => {
  if (!isOpen) return null;

  const formatTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="glass-card w-full max-w-md rounded-3xl p-5 border border-violet-400/25"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-violet-500/20 flex items-center justify-center text-violet-300">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-white">ძილის და მედიტაციის ტაიმერი</h3>
              <p className="text-xs text-slate-400">ბოლო 15 წამში ხმა რბილად ჩაქრება</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 flex items-center justify-center text-slate-300 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {remainingSeconds !== null && (
          <div className="mb-4 rounded-2xl bg-violet-500/15 border border-violet-400/30 p-3 flex items-center justify-between">
            <span className="text-xs text-violet-200">დარჩენილი დრო:</span>
            <span className="text-lg font-mono font-bold text-white">
              {formatTime(remainingSeconds)}
            </span>
          </div>
        )}

        <div className="grid grid-cols-4 gap-2.5 mb-3">
          {PRESETS.map((p) => (
            <button
              key={p.minutes}
              onClick={() => {
                onSelectMinutes(p.minutes);
                onClose();
              }}
              className="py-3 rounded-2xl bg-white/5 hover:bg-violet-500/25 border border-white/10 hover:border-violet-400/40 text-sm font-medium text-slate-100 transition cursor-pointer"
            >
              {p.label}
            </button>
          ))}
        </div>

        <button
          onClick={() => {
            onSelectMinutes(null);
            onClose();
          }}
          className="w-full py-3 rounded-2xl bg-slate-800/80 hover:bg-slate-700/80 border border-white/10 flex items-center justify-center gap-2 text-sm text-slate-200 transition cursor-pointer"
        >
          <InfinityIcon className="w-4 h-4 text-cyan-300" />
          <span>უსასრულო დაკვრა (ტაიმერის გამორთვა)</span>
        </button>
      </div>
    </div>
  );
};
