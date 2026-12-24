import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { useToastStore } from '@/store/useToastStore';
import { cn } from '@/lib/utils';

export function ToastContainer() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);

  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed top-16 right-5 z-50 flex flex-col gap-2.5 max-w-sm w-full pointer-events-none"
      aria-live="polite"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={cn(
            'pointer-events-auto flex items-start gap-3 rounded-xl border px-4 py-3 shadow-pop text-sm font-medium bg-surface text-ink',
            toast.tone === 'success' && 'border-emerald-500/30',
            toast.tone === 'error' && 'border-rose-500/40',
            toast.tone === 'info' && 'border-line'
          )}
        >
          {toast.tone === 'success' && (
            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          )}
          {toast.tone === 'error' && (
            <AlertCircle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
          )}
          {toast.tone === 'info' && (
            <Info className="h-4 w-4 text-accent shrink-0 mt-0.5" />
          )}
          <span className="flex-1 leading-snug">{toast.title}</span>
          <button
            type="button"
            onClick={() => dismiss(toast.id)}
            className="text-muted hover:text-ink transition-colors"
            aria-label="Dismiss notification"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
