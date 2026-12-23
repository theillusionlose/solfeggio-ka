import React, { useState } from 'react';
import { Play, Pause, Sparkles, ChevronDown, ChevronUp } from 'lucide-react';
import { CHAKRAS } from '../data/solfeggioData';
import { ChakraItem } from '../types';

interface ChakrasViewProps {
  activeHz: number | null;
  isPlaying: boolean;
  onPlayChakra: (chakra: ChakraItem) => void;
}

export const ChakrasView: React.FC<ChakrasViewProps> = ({
  activeHz,
  isPlaying,
  onPlayChakra,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(CHAKRAS[3]?.id ?? null);

  return (
    <div className="space-y-4 pb-8">
      <div>
        <h2 className="text-xl font-bold text-white flex items-center gap-2">
          <Sparkles className="w-5 h-5 text-violet-300" />
          7 ჩაკრის ბალანსირება
        </h2>
        <p className="text-xs text-slate-400 mt-0.5">
          თითოეული ენერგეტიკული ცენტრი სპეციალურ სოლფეჯიო სიხშირესა და მანტრას უკავშირდება
        </p>
      </div>

      {/* Vertical energy spine */}
      <div className="relative space-y-3">
        <div
          className="absolute left-[26px] top-8 bottom-8 w-[2px] opacity-40 pointer-events-none"
          style={{
            background:
              'linear-gradient(to bottom, #ef4444, #f97316, #eab308, #22c55e, #06b6d4, #6366f1, #a855f7)',
          }}
        />

        {CHAKRAS.map((chakra) => {
          const isCurrent = activeHz === chakra.hz;
          const isPlayingThis = isCurrent && isPlaying;
          const isExpanded = expandedId === chakra.id;

          return (
            <div
              key={chakra.id}
              className={`relative rounded-3xl p-4 transition-all ${
                isCurrent ? 'glass-card-active' : 'glass-card'
              }`}
              style={
                isCurrent
                  ? {
                      borderColor: `${chakra.color}88`,
                      boxShadow: `0 0 26px -8px ${chakra.color}66`,
                    }
                  : undefined
              }
            >
              <div className="flex items-center gap-3.5">
                {/* Glowing chakra orb */}
                <button
                  onClick={() => onPlayChakra(chakra)}
                  aria-label={`${chakra.nameKa} დაკვრა`}
                  className="relative z-10 w-12 h-12 shrink-0 rounded-full flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
                  style={{
                    background: `radial-gradient(circle at 35% 30%, ${chakra.color}, ${chakra.color}55 70%, rgba(15,23,42,0.95))`,
                    boxShadow: isPlayingThis
                      ? `0 0 24px ${chakra.color}cc`
                      : `0 0 14px ${chakra.color}55`,
                  }}
                >
                  {isPlayingThis ? (
                    <Pause className="w-5 h-5 text-white fill-current" />
                  ) : (
                    <Play className="w-5 h-5 text-white fill-current ml-0.5" />
                  )}
                </button>

                {/* Info */}
                <div
                  className="flex-1 min-w-0 cursor-pointer"
                  onClick={() => setExpandedId(isExpanded ? null : chakra.id)}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-white truncate">
                      {chakra.nameKa}
                    </span>
                    <span
                      className="text-[11px] font-mono px-2 py-0.5 rounded-full shrink-0"
                      style={{
                        backgroundColor: `${chakra.color}25`,
                        color: chakra.color,
                      }}
                    >
                      {chakra.hz} Hz
                    </span>
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5 flex items-center gap-2">
                    <span>{chakra.sanskritKa}</span>
                    <span>•</span>
                    <span>მანტრა: <strong className="text-slate-200">{chakra.mantra}</strong></span>
                  </div>
                </div>

                <button
                  onClick={() => setExpandedId(isExpanded ? null : chakra.id)}
                  className="p-2 rounded-xl bg-white/5 text-slate-400 hover:text-white cursor-pointer"
                >
                  {isExpanded ? (
                    <ChevronUp className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </button>
              </div>

              {isExpanded && (
                <div className="mt-3.5 pt-3.5 border-t border-white/10 space-y-2.5 text-xs">
                  <div className="flex flex-wrap gap-2">
                    <span className="px-2.5 py-1 rounded-xl bg-white/5 text-slate-300">
                      ელემენტი: <strong className="text-white">{chakra.elementKa}</strong>
                    </span>
                    <span className="px-2.5 py-1 rounded-xl bg-white/5 text-slate-300">
                      მდებარეობა: <strong className="text-white">{chakra.locationKa}</strong>
                    </span>
                  </div>
                  <p className="text-slate-300 leading-relaxed">{chakra.descriptionKa}</p>
                  <div
                    className="rounded-2xl p-3 italic text-slate-100"
                    style={{
                      backgroundColor: `${chakra.color}18`,
                      borderLeft: `3px solid ${chakra.color}`,
                    }}
                  >
                    „{chakra.affirmationKa}“
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
