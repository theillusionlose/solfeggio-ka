import React, { useState } from 'react';
import {
  Sliders,
  Headphones,
  CloudRain,
  Waves,
  Trees,
  Flame,
  Bell,
  Sparkles,
  Heart,
  Trash2,
  BookmarkPlus,
  RotateCcw,
  Music,
} from 'lucide-react';
import { AMBIENT_SOUNDS, BRAINWAVES, MUSIC_STYLES } from '../data/solfeggioData';
import { AmbientId, BrainwaveId, MusicStyleId, SavedMix, TimbreMode } from '../types';

interface MixerViewProps {
  frequencyHz: number | null;
  timbre: TimbreMode;
  frequencyVolume: number;
  brainwave: BrainwaveId;
  binauralVolume: number;
  ambients: Record<AmbientId, number>;
  musicStyle: MusicStyleId;
  musicVolume: number;
  savedMixes: SavedMix[];
  onTimbreChange: (t: TimbreMode) => void;
  onFrequencyVolumeChange: (v: number) => void;
  onBrainwaveChange: (id: BrainwaveId) => void;
  onBinauralVolumeChange: (v: number) => void;
  onAmbientChange: (id: AmbientId, v: number) => void;
  onMusicStyleChange: (id: MusicStyleId) => void;
  onMusicVolumeChange: (v: number) => void;
  onSaveMix: (name: string) => void;
  onLoadMix: (mix: SavedMix) => void;
  onDeleteMix: (id: string) => void;
  onResetAmbients: () => void;
}

const AMBIENT_ICONS: Record<AmbientId, React.ReactNode> = {
  rain: <CloudRain className="w-4 h-4" />,
  ocean: <Waves className="w-4 h-4" />,
  forest: <Trees className="w-4 h-4" />,
  fire: <Flame className="w-4 h-4" />,
  bowls: <Bell className="w-4 h-4" />,
  cosmic: <Sparkles className="w-4 h-4" />,
};

export const MixerView: React.FC<MixerViewProps> = ({
  frequencyHz,
  timbre,
  frequencyVolume,
  brainwave,
  binauralVolume,
  ambients,
  musicStyle,
  musicVolume,
  savedMixes,
  onTimbreChange,
  onFrequencyVolumeChange,
  onBrainwaveChange,
  onBinauralVolumeChange,
  onAmbientChange,
  onMusicStyleChange,
  onMusicVolumeChange,
  onSaveMix,
  onLoadMix,
  onDeleteMix,
  onResetAmbients,
}) => {
  const [mixName, setMixName] = useState('');

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = mixName.trim();
    if (!trimmed) return;
    onSaveMix(trimmed);
    setMixName('');
  };

  return (
    <div className="space-y-5 pb-8">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            <Sliders className="w-5 h-5 text-violet-300" />
            ხმის მიქსერი და ბინაურალური ტალღები
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            შექმენი შენი იდეალური სამკურნალო კომბინაცია — 100% ოფლაინ
          </p>
        </div>
        <button
          onClick={onResetAmbients}
          className="p-2.5 rounded-2xl bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10 cursor-pointer"
          title="ფონური ხმების განულება"
        >
          <RotateCcw className="w-4 h-4" />
        </button>
      </div>

      {/* Main Solfeggio tone control */}
      <div className="glass-card rounded-3xl p-4 space-y-3.5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">
              სოლფეჯიო სიხშირე {frequencyHz ? `(${frequencyHz} Hz)` : '(არჩეული არ არის)'}
            </h3>
            <p className="text-[11px] text-slate-400">ჟღერადობის ტიპი და ხმის სიძლიერე</p>
          </div>
          <span className="text-xs font-mono text-violet-300">
            {Math.round(frequencyVolume * 100)}%
          </span>
        </div>

        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={frequencyVolume}
          onChange={(e) => onFrequencyVolumeChange(parseFloat(e.target.value))}
          className="w-full cosmic-slider"
        />

        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: 'pure', label: 'სუფთა სინუსი' },
              { id: 'warm', label: 'თბილი ტონი' },
              { id: 'cosmic', label: 'კოსმოსური' },
            ] as { id: TimbreMode; label: string }[]
          ).map((mode) => (
            <button
              key={mode.id}
              onClick={() => onTimbreChange(mode.id)}
              className={`py-2 px-2 rounded-xl text-xs font-medium transition cursor-pointer ${
                timbre === mode.id
                  ? 'bg-violet-500/30 border border-violet-400/50 text-white'
                  : 'bg-white/5 border border-white/10 text-slate-400 hover:text-white'
              }`}
            >
              {mode.label}
            </button>
          ))}
        </div>
      </div>

      {/* Meditation Music Section */}
      <div className="glass-card rounded-3xl p-4 space-y-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Music className="w-4 h-4 text-violet-300" />
            <div>
              <h3 className="text-sm font-semibold text-white">მედიტაციის მუსიკა</h3>
              <p className="text-[11px] text-slate-400">
                ავტომატურად ეწყობა არჩეულ სოლფეჯიო სიხშირეს (0 დისონანსი)
              </p>
            </div>
          </div>
          {musicStyle !== 'none' && (
            <span className="text-xs font-mono text-violet-300">
              {Math.round(musicVolume * 100)}%
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          <button
            onClick={() => onMusicStyleChange('none')}
            className={`p-2.5 rounded-2xl text-left transition cursor-pointer ${
              musicStyle === 'none'
                ? 'bg-slate-700/70 border border-slate-400/40 text-white'
                : 'bg-white/5 border border-white/10 text-slate-400'
            }`}
          >
            <div className="text-xs font-semibold">გამორთული</div>
            <div className="text-[10px] opacity-75">მუსიკის გარეშე</div>
          </button>

          {MUSIC_STYLES.map((ms) => {
            const active = musicStyle === ms.id;
            return (
              <button
                key={ms.id}
                onClick={() => onMusicStyleChange(ms.id)}
                className={`p-2.5 rounded-2xl text-left transition cursor-pointer border ${
                  active ? 'text-white' : 'bg-white/5 border-white/10 text-slate-300'
                }`}
                style={
                  active
                    ? {
                        backgroundColor: `${ms.color}25`,
                        borderColor: `${ms.color}88`,
                      }
                    : undefined
                }
              >
                <div className="text-xs font-semibold truncate">{ms.nameKa}</div>
                <div className="text-[10px] text-slate-400 mt-0.5 line-clamp-1">
                  {ms.subtitleKa}
                </div>
              </button>
            );
          })}
        </div>

        {musicStyle !== 'none' && (
          <div className="pt-1">
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={musicVolume}
              onChange={(e) => onMusicVolumeChange(parseFloat(e.target.value))}
              className="w-full cosmic-slider"
            />
          </div>
        )}
      </div>

      {/* Binaural Beats Section */}
      <div className="glass-card rounded-3xl p-4 space-y-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Headphones className="w-4 h-4 text-cyan-300" />
            <div>
              <h3 className="text-sm font-semibold text-white">ბინაურალური რიტმები</h3>
              <p className="text-[11px] text-slate-400">
                სტერეო ტალღები — რეკომენდებულია ყურსასმენით
              </p>
            </div>
          </div>
          {brainwave !== 'none' && (
            <span className="text-xs font-mono text-cyan-300">
              {Math.round(binauralVolume * 100)}%
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          <button
            onClick={() => onBrainwaveChange('none')}
            className={`p-2.5 rounded-2xl text-left transition cursor-pointer ${
              brainwave === 'none'
                ? 'bg-slate-700/70 border border-slate-400/40 text-white'
                : 'bg-white/5 border border-white/10 text-slate-400'
            }`}
          >
            <div className="text-xs font-semibold">გამორთული</div>
            <div className="text-[10px] opacity-75">ბინაურალის გარეშე</div>
          </button>

          {BRAINWAVES.map((bw) => {
            const active = brainwave === bw.id;
            return (
              <button
                key={bw.id}
                onClick={() => onBrainwaveChange(bw.id)}
                className={`p-2.5 rounded-2xl text-left transition cursor-pointer border ${
                  active ? 'text-white' : 'bg-white/5 border-white/10 text-slate-300'
                }`}
                style={
                  active
                    ? {
                        backgroundColor: `${bw.color}25`,
                        borderColor: `${bw.color}88`,
                      }
                    : undefined
                }
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold">{bw.nameKa}</span>
                  <span className="text-[10px] font-mono" style={{ color: bw.color }}>
                    {bw.beatHz} Hz
                  </span>
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5 line-clamp-1">
                  {bw.purposeKa}
                </div>
              </button>
            );
          })}
        </div>

        {brainwave !== 'none' && (
          <div className="pt-1">
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={binauralVolume}
              onChange={(e) => onBinauralVolumeChange(parseFloat(e.target.value))}
              className="w-full cosmic-slider"
            />
          </div>
        )}
      </div>

      {/* Nature & Healing Soundscapes */}
      <div className="glass-card rounded-3xl p-4 space-y-3.5">
        <div>
          <h3 className="text-sm font-semibold text-white">ბუნების და სამკურნალო ფონები</h3>
          <p className="text-[11px] text-slate-400">
            შეგიძლია რამდენიმე ხმა ერთდროულად შეურიო
          </p>
        </div>

        <div className="space-y-3">
          {AMBIENT_SOUNDS.map((amb) => {
            const vol = ambients[amb.id] ?? 0;
            const isOn = vol > 0.01;
            return (
              <div
                key={amb.id}
                className={`p-3 rounded-2xl border transition ${
                  isOn
                    ? 'bg-white/10 border-violet-400/35'
                    : 'bg-white/[0.03] border-white/5'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <button
                    onClick={() => onAmbientChange(amb.id, isOn ? 0 : 0.45)}
                    className="flex items-center gap-2.5 text-left cursor-pointer"
                  >
                    <div
                      className="w-8 h-8 rounded-xl flex items-center justify-center transition"
                      style={{
                        backgroundColor: isOn ? `${amb.color}30` : 'rgba(255,255,255,0.06)',
                        color: isOn ? amb.color : '#94a3b8',
                      }}
                    >
                      {AMBIENT_ICONS[amb.id]}
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-white">{amb.nameKa}</div>
                      <div className="text-[10px] text-slate-400">{amb.subtitleKa}</div>
                    </div>
                  </button>
                  <span className="text-xs font-mono text-slate-300">
                    {Math.round(vol * 100)}%
                  </span>
                </div>

                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={vol}
                  onChange={(e) => onAmbientChange(amb.id, parseFloat(e.target.value))}
                  className="w-full cosmic-slider"
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* Save & Load Favorite Mixes */}
      <div className="glass-card rounded-3xl p-4 space-y-3.5">
        <div className="flex items-center gap-2">
          <Heart className="w-4 h-4 text-pink-400" />
          <h3 className="text-sm font-semibold text-white">ფავორიტი მიქსები</h3>
        </div>

        <form onSubmit={handleSave} className="flex gap-2">
          <input
            type="text"
            value={mixName}
            onChange={(e) => setMixName(e.target.value)}
            placeholder="მაგ: ღრმა ძილი წვიმაში..."
            className="flex-1 bg-white/5 border border-white/15 rounded-2xl px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-violet-400"
          />
          <button
            type="submit"
            className="px-4 py-2.5 rounded-2xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
          >
            <BookmarkPlus className="w-4 h-4" />
            <span>შენახვა</span>
          </button>
        </form>

        {savedMixes.length === 0 ? (
          <p className="text-xs text-slate-500 text-center py-2">
            შენახული მიქსები ჯერ არ გაქვს. შექმენი კომბინაცია და შეინახე ერთი დაჭერით.
          </p>
        ) : (
          <div className="space-y-2">
            {savedMixes.map((mix) => (
              <div
                key={mix.id}
                className="flex items-center justify-between p-3 rounded-2xl bg-white/5 border border-white/10"
              >
                <button
                  onClick={() => onLoadMix(mix)}
                  className="flex-1 text-left cursor-pointer"
                >
                  <div className="text-xs font-semibold text-white">{mix.nameKa}</div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    {mix.frequencyHz ? `${mix.frequencyHz} Hz` : 'მხოლოდ ფონი'}
                    {mix.brainwave !== 'none' ? ` • ${mix.brainwave.toUpperCase()}` : ''}
                  </div>
                </button>
                <button
                  onClick={() => onDeleteMix(mix.id)}
                  className="p-2 text-slate-400 hover:text-rose-400 cursor-pointer"
                  title="წაშლა"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
