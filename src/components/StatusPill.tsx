import { Compass, Cpu, Loader2, WifiOff } from 'lucide-react';
import type { EngineStatus } from '../types/lingo';

interface StatusPillProps {
  status: EngineStatus;
  usingGuidedMode: boolean;
  onClick?: () => void;
  compact?: boolean;
}

export function StatusPill({
  status,
  usingGuidedMode,
  onClick,
  compact = false,
}: StatusPillProps) {
  let label = 'Mode Terpandu';
  let classes = 'bg-amber-100 text-amber-900 border-amber-300';
  let Icon = Compass;

  if (!usingGuidedMode && status.reachable && status.llm === 'ready') {
    label = compact ? 'AI Siap' : 'AI Lokal Siap';
    classes = 'bg-emerald-100 text-emerald-900 border-emerald-300';
    Icon = Cpu;
  } else if (!usingGuidedMode && status.reachable && status.llm === 'loading') {
    label = 'Memuat AI...';
    classes = 'bg-sky-100 text-sky-900 border-sky-300';
    Icon = Loader2;
  } else if (!status.reachable) {
    label = compact ? 'Terpandu' : 'Terpandu · Offline';
    classes = 'bg-amber-100 text-amber-900 border-amber-300';
    Icon = WifiOff;
  } else {
    label = compact ? 'Terpandu' : 'Mode Terpandu';
    classes = 'bg-amber-100 text-amber-900 border-amber-300';
    Icon = Compass;
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-full border-2 px-3 py-1.5 text-xs font-bold transition hover:brightness-95 min-h-[36px] ${classes}`}
      title="Lihat status mesin AI & suara lokal"
    >
      <Icon
        size={14}
        className={status.llm === 'loading' && !usingGuidedMode ? 'animate-spin' : ''}
        aria-hidden="true"
      />
      <span>{label}</span>
    </button>
  );
}
