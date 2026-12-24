import { useState } from 'react';
import { Download, RefreshCw, Zap } from 'lucide-react';
import { PLATFORM_META, PLATFORM_ORDER, type PlatformKey, type SyncLogEntry } from '@/types';
import { cn, formatRelativeTime } from '@/lib/utils';

interface SyncLogsPanelProps {
  logs: SyncLogEntry[];
  loading: boolean;
  retryingPlatform: PlatformKey | 'all' | null;
  onFilterChange: (filters: { platform?: string; status?: string }) => void;
  onRetryPlatform: (platform: PlatformKey) => void;
  onSimulateWebhook: (platform: PlatformKey, outcome: 'synced' | 'pending' | 'failed') => void;
}

const TRIGGER_LABELS: Record<string, string> = {
  item_created: 'Item created',
  item_updated: 'Item updated',
  stock_toggle: '86 / stock toggle',
  manual_retry: 'Manual retry',
  bulk_sync: 'Bulk retry',
  csv_import: 'CSV import',
  webhook_callback: 'Inbound webhook',
};

export function SyncLogsPanel({
  logs,
  loading,
  retryingPlatform,
  onFilterChange,
  onRetryPlatform,
  onSimulateWebhook,
}: SyncLogsPanelProps) {
  const [platformFilter, setPlatformFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [simPlatform, setSimPlatform] = useState<PlatformKey>('zomato');

  const handlePlatform = (value: string) => {
    setPlatformFilter(value);
    onFilterChange({ platform: value || undefined, status: statusFilter || undefined });
  };

  const handleStatus = (value: string) => {
    setStatusFilter(value);
    onFilterChange({ platform: platformFilter || undefined, status: value || undefined });
  };

  const handleExportLogsCsv = () => {
    const esc = (v: string | number) => {
      let s = String(v ?? '');
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = ['timestamp', 'platform', 'item_name', 'trigger_source', 'status', 'latency_ms', 'message'];
    const lines = [header.join(',')];
    for (const log of logs) {
      lines.push(
        [
          esc(log.createdAt),
          esc(log.platformLabel),
          esc(log.itemName),
          esc(log.triggerSource),
          esc(log.status),
          esc(log.latencyMs),
          esc(log.message),
        ].join(',')
      );
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'menubase-sync-logs.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-ink">Sync audit logs</h2>
          <p className="text-sm text-muted">
            Every menu write, 86 toggle, retry, and simulated webhook callback recorded in SQLite.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2">
          <span className="text-xs font-medium text-muted inline-flex items-center gap-1">
            <Zap className="h-3.5 w-3.5 text-amber-500" />
            Simulate webhook:
          </span>
          <select
            value={simPlatform}
            onChange={(e) => setSimPlatform(e.target.value as PlatformKey)}
            className="rounded-lg border border-line bg-canvas px-2 py-1 text-xs text-ink"
          >
            {PLATFORM_ORDER.map((k) => (
              <option key={k} value={k}>
                {PLATFORM_META[k].label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => onSimulateWebhook(simPlatform, 'failed')}
            className="rounded-lg bg-rose-500/12 px-2.5 py-1 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-500/20 transition-colors"
          >
            Trigger failure
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <select
          value={platformFilter}
          onChange={(e) => handlePlatform(e.target.value)}
          className="rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink"
          aria-label="Filter logs by platform"
        >
          <option value="">All platforms</option>
          {PLATFORM_ORDER.map((k) => (
            <option key={k} value={k}>
              {PLATFORM_META[k].label}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => handleStatus(e.target.value)}
          className="rounded-xl border border-line bg-surface px-3 py-2 text-sm text-ink"
          aria-label="Filter logs by status"
        >
          <option value="">All statuses</option>
          <option value="synced">Synced</option>
          <option value="pending">Pending</option>
          <option value="failed">Failed</option>
        </select>

        <div className="ml-auto flex items-center gap-3">
          <span className="text-xs text-muted tabular-nums">
            {loading ? 'Refreshing…' : `${logs.length} event${logs.length === 1 ? '' : 's'}`}
          </span>
          <button
            type="button"
            onClick={handleExportLogsCsv}
            disabled={logs.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-subtle transition-colors disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-line bg-surface shadow-card">
        {logs.length === 0 ? (
          <div className="p-10 text-center text-sm text-muted">
            No sync events match the current filter. Toggle stock or trigger a simulated webhook to generate events.
          </div>
        ) : (
          <table className="w-full text-left border-collapse min-w-[780px]">
            <thead>
              <tr className="border-b border-line bg-subtle/60 text-xs font-semibold text-muted">
                <th className="py-3 pl-4 pr-3">Time</th>
                <th className="py-3 px-3">Platform</th>
                <th className="py-3 px-3">Item</th>
                <th className="py-3 px-3">Trigger</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3 text-right">Latency</th>
                <th className="py-3 pl-3 pr-4">Message</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line text-sm">
              {logs.map((log) => {
                const meta = PLATFORM_META[log.platform] ?? {
                  label: log.platformLabel,
                  short: 'PL',
                  colorClass: 'bg-subtle text-ink',
                };
                return (
                  <tr key={log.id} className="hover:bg-subtle/35 transition-colors">
                    <td className="py-3 pl-4 pr-3 text-xs text-muted whitespace-nowrap tabular-nums">
                      {formatRelativeTime(log.createdAt)}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={cn(
                          'inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold',
                          meta.colorClass
                        )}
                      >
                        {meta.label}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-medium text-ink max-w-[180px] truncate">
                      {log.itemName}
                    </td>
                    <td className="py-3 px-3 text-xs text-muted whitespace-nowrap">
                      {TRIGGER_LABELS[log.triggerSource] ?? log.triggerSource}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold capitalize',
                          log.status === 'synced' &&
                            'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
                          log.status === 'pending' &&
                            'bg-amber-500/15 text-amber-700 dark:text-amber-300',
                          log.status === 'failed' &&
                            'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                        )}
                      >
                        {log.status}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right text-xs text-muted tabular-nums whitespace-nowrap">
                      {log.latencyMs} ms
                    </td>
                    <td className="py-3 pl-3 pr-4 text-xs text-muted">
                      <div className="flex items-center justify-between gap-2">
                        <span className="line-clamp-1">{log.message}</span>
                        {log.status === 'failed' && (
                          <button
                            type="button"
                            onClick={() => onRetryPlatform(log.platform)}
                            disabled={retryingPlatform !== null}
                            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line px-2 py-0.5 text-[11px] font-semibold text-ink hover:bg-subtle"
                          >
                            <RefreshCw
                              className={cn(
                                'h-3 w-3',
                                retryingPlatform === log.platform && 'animate-spin'
                              )}
                            />
                            Retry
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
