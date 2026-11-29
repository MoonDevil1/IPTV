import { Minus, Plus, Type } from 'lucide-react';

interface TextSizeControlProps {
  size: number;
  onChange: (size: number) => void;
}

export default function TextSizeControl({ size, onChange }: TextSizeControlProps) {
  const percent = Math.round((size / 16) * 100);
  return (
    <div className="fixed bottom-4 right-4 z-[100] flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-950/95 p-1.5 shadow-2xl backdrop-blur" aria-label="Display size controls">
      <Type size={16} className="mx-1 text-zinc-400" />
      <button type="button" onClick={() => onChange(Math.max(14, size - 1))} disabled={size <= 14} aria-label="Decrease text and interface size" title="Decrease text and interface size" className="btn-icon rounded-md p-2 text-zinc-300 disabled:opacity-30"><Minus size={16} /></button>
      <span className="min-w-12 text-center text-xs font-medium tabular-nums text-zinc-200">{percent}%</span>
      <button type="button" onClick={() => onChange(Math.min(24, size + 1))} disabled={size >= 24} aria-label="Increase text and interface size" title="Increase text and interface size" className="btn-icon rounded-md p-2 text-zinc-300 disabled:opacity-30"><Plus size={16} /></button>
    </div>
  );
}
