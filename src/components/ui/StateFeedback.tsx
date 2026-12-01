import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';

interface StatusBannerProps {
  tone: 'error' | 'success' | 'info';
  message: string;
}

export function StatusBanner({ tone, message }: StatusBannerProps) {
  if (!message) return null;

  const toneClasses =
    tone === 'error'
      ? 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300'
      : tone === 'success'
        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
        : 'border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-sky-300';

  const Icon = tone === 'error' ? AlertTriangle : tone === 'success' ? CheckCircle2 : Info;

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`rounded-lg border px-4 py-3 text-xs flex items-start gap-2.5 ${toneClasses}`}
    >
      <Icon className="w-4 h-4 shrink-0 mt-0.5" />
      <span>{message}</span>
    </div>
  );
}

export function SkeletonBlock({ className = 'h-24 w-full' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`animate-pulse rounded-xl bg-slate-200/80 dark:bg-slate-800/70 ${className}`}
    />
  );
}
