import { RefreshCw, Zap } from 'lucide-react';
import { PLATFORM_META, type PlatformKey, type PlatformSummary } from '@/types';
import { cn, formatRelativeTime } from '@/lib/utils';

interface PlatformSyncBarProps {
  summary: PlatformSummary[];
  retryingPlatform: PlatformKey | 'all' | null;
  onRetry: (platform?: PlatformKey) => void;
  onSimulateIssue: (platform: PlatformKey) => void;
}

export function PlatformSyncBar({
  summary,
  retryingPlatform,
  onRetry,
  onSimulateIssue,
}: PlatformSyncBarProps) {
  const totalIssues = summary.reduce((acc, s) => acc + s.pending + s.failed, 0);

  return (
    <section aria-label="Delivery platform sync status" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <h2 className="text-sm font-bold text-ink">Delivery channels</h2>
          <span className="rounded-full border border-line bg-subtle px-2.5 py-0.5 text-[11px] font-medium text-muted">
            Simulated sync adapter
          </span>
        </div>

        <button
          type="button"
          onClick={() => onRetry()}
          disabled={retryingPlatform !== null || totalIssues === 0}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors',
            totalIssues > 0
              ? 'bg-accent text-white hover:bg-accent-hover'
              : 'border border-line bg-surface text-muted cursor-not-allowed'
          )}
        >
          <RefreshCw className={cn('h-3.5 w-3.5', retryingPlatform === 'all' && 'animate-spin')} />
          {totalIssues > 0 ? `Retry all pending (${totalIssues})` : 'All channels synced'}
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {summary.map((item) => {
          const meta = PLATFORM_META[item.platform];
          const needsAttention = item.pending + item.failed > 0;
          const isRetrying = retryingPlatform === item.platform || retryingPlatform === 'all';

          return (
            <div
              key={item.platform}
              className="rounded-2xl border border-line bg-surface p-4 shadow-card flex flex-col justify-between gap-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span
                    className={cn(
                      'inline-flex h-8 w-8 items-center justify-center rounded-lg text-xs font-bold',
                      meta.colorClass
                    )}
                  >
                    {meta.short}
                  </span>
                  <div>
                    <p className="text-sm font-bold text-ink">{item.label}</p>
                    <p className="text-[11px] text-muted tabular-nums">
                      Synced {formatRelativeTime(item.lastSyncedAt)}
                    </p>
                  </div>
                </div>

                {needsAttention ? (
                  <button
                    type="button"
                    onClick={() => onRetry(item.platform)}
                    disabled={retryingPlatform !== null}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-500/25 transition-colors disabled:opacity-50"
                  >
                    <RefreshCw className={cn('h-3 w-3', isRetrying && 'animate-spin')} />
                    Retry
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onSimulateIssue(item.platform)}
                    title={`Simulate a ${item.label} webhook error to test recovery`}
                    className="inline-flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-[11px] font-medium text-muted hover:text-ink hover:bg-subtle transition-colors"
                  >
                    <Zap className="h-3 w-3" />
                    Test alert
                  </button>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-line/70 tabular-nums">
                <div>
                  <span className="block text-[11px] text-muted">Synced</span>
                  <span className="text-base font-bold text-emerald-700 dark:text-emerald-400">
                    {item.synced}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-muted">Pending</span>
                  <span
                    className={cn(
                      'text-base font-bold',
                      item.pending > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-ink/50'
                    )}
                  >
                    {item.pending}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-muted">Failed</span>
                  <span
                    className={cn(
                      'text-base font-bold',
                      item.failed > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-ink/50'
                    )}
                  >
                    {item.failed}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
