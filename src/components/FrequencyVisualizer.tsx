import React, { useEffect, useRef } from 'react';
import { audioEngine } from '../audio/AudioEngine';

interface FrequencyVisualizerProps {
  isPlaying: boolean;
  color: string;
  hz: number | null;
  label: string;
  subtitle?: string;
  onTogglePlay: () => void;
}

export const FrequencyVisualizer: React.FC<FrequencyVisualizerProps> = ({
  isPlaying,
  color,
  hz,
  label,
  subtitle,
  onTogglePlay,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let phase = 0;

    const render = () => {
      const dpr = window.devicePixelRatio || 1;
      const size = 220;
      if (canvas.width !== size * dpr) {
        canvas.width = size * dpr;
        canvas.height = size * dpr;
      }
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, size, size);

      const cx = size / 2;
      const cy = size / 2;
      const baseR = 72;

      const data = isPlaying ? audioEngine.getFrequencyData() : null;
      phase += isPlaying ? 0.025 : 0.008;

      // Outer radial halo
      const grad = ctx.createRadialGradient(cx, cy, 24, cx, cy, 108);
      grad.addColorStop(0, `${color}40`);
      grad.addColorStop(0.65, `${color}15`);
      grad.addColorStop(1, 'rgba(7,11,25,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, 108, 0, Math.PI * 2);
      ctx.fill();

      // Dynamic spectrum ring
      const bars = 64;
      ctx.beginPath();
      for (let i = 0; i <= bars; i++) {
        const idx = i % bars;
        const angle = (idx / bars) * Math.PI * 2 - Math.PI / 2;
        const raw = data && data.length > 0 ? data[idx % data.length] / 255 : 0;
        const breath = Math.sin(phase * 2 + idx * 0.35) * (isPlaying ? 3.5 : 1.5);
        const amp = isPlaying ? raw * 22 + breath : breath;
        const r = baseR + amp;
        const x = cx + Math.cos(angle) * r;
        const y = cy + Math.sin(angle) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle = `${color}cc`;
      ctx.lineWidth = 2.2;
      ctx.shadowColor = color;
      ctx.shadowBlur = isPlaying ? 16 : 6;
      ctx.stroke();

      // Secondary counter-rotating sacred ring
      ctx.beginPath();
      for (let i = 0; i <= bars; i++) {
        const idx = i % bars;
        const angle = (idx / bars) * Math.PI * 2 + phase * 0.4;
        const wave = Math.sin(idx * 0.5 - phase * 3) * (isPlaying ? 5 : 2);
        const r = baseR - 10 + wave;
        const x = cx + Math.cos(angle) * r;
        const y = cy + Math.sin(angle) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.25)';
      ctx.lineWidth = 1.1;
      ctx.shadowBlur = 0;
      ctx.stroke();

      ctx.restore();
      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, [isPlaying, color]);

  return (
    <div className="relative flex flex-col items-center justify-center py-2">
      <div className="relative w-[220px] h-[220px] flex items-center justify-center">
        <canvas
          ref={canvasRef}
          className="w-[220px] h-[220px] pointer-events-none"
        />
        <button
          onClick={onTogglePlay}
          aria-label={isPlaying ? 'პაუზა' : 'დაკვრა'}
          className="absolute inset-0 m-auto w-[124px] h-[124px] rounded-full flex flex-col items-center justify-center transition-transform duration-300 active:scale-95 cursor-pointer"
          style={{
            background: `radial-gradient(circle at 35% 30%, ${color}45, rgba(15, 23, 42, 0.92) 75%)`,
            border: `1.5px solid ${color}70`,
            boxShadow: isPlaying
              ? `0 0 36px ${color}55, inset 0 0 24px ${color}30`
              : `0 0 18px ${color}25`,
          }}
        >
          <span className="text-2xl font-bold tracking-tight text-white">
            {hz ? `${hz} Hz` : 'მიქსი'}
          </span>
          <span className="text-[11px] text-slate-300 mt-1 px-2">
            {isPlaying ? 'აქტიურია' : 'დაკვრა'}
          </span>
        </button>
      </div>
      <div className="text-center mt-1 px-4">
        <h2 className="text-lg font-semibold text-white">{label}</h2>
        {subtitle && (
          <p className="text-xs text-slate-400 mt-0.5 max-w-xs mx-auto">
            {subtitle}
          </p>
        )}
      </div>
    </div>
  );
};
