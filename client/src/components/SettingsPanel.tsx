import { useState } from 'react';
import { Download, Moon, Sun } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import type { User } from '@/types';
import { useThemeStore } from '@/store/useThemeStore';
import { useToastStore } from '@/store/useToastStore';
import { cn } from '@/lib/utils';
import { BillingPanel } from './BillingPanel';
import { TeamAndSchedulesPanel } from './TeamAndSchedulesPanel';

interface SettingsPanelProps {
  user: User;
  onUpdateProfile: (
    payload: Partial<Pick<User, 'ownerName' | 'kitchenName' | 'currency' | 'autoSync'>>
  ) => Promise<void>;
  onUserUpdated: (user: User) => void;
}

export function SettingsPanel({ user, onUpdateProfile, onUserUpdated }: SettingsPanelProps) {
  const [ownerName, setOwnerName] = useState(user.ownerName);
  const [kitchenName, setKitchenName] = useState(user.kitchenName);
  const [currency, setCurrency] = useState<User['currency']>(user.currency);
  const [autoSync, setAutoSync] = useState(user.autoSync);
  const [saving, setSaving] = useState(false);

  const theme = useThemeStore((s) => s.theme);
  const setTheme = useThemeStore((s) => s.setTheme);
  const pushToast = useToastStore((s) => s.push);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onUpdateProfile({ ownerName, kitchenName, currency, autoSync });
      pushToast('Kitchen settings saved.', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to save settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadBackup = async () => {
    try {
      const data = await apiRequest<Record<string, unknown>>('/api/auth/backup');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `menubase-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      pushToast('Account JSON backup downloaded.', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to export backup.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <form
        onSubmit={handleSave}
        className="rounded-2xl border border-line bg-surface p-6 shadow-card space-y-5"
      >
        <div>
          <h2 className="text-lg font-bold text-ink">Kitchen profile & defaults</h2>
          <p className="text-sm text-muted">
            Account settings stored securely in SQLite for {user.email}.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-sm font-medium text-ink mb-1.5" htmlFor="set-owner">
              Operator name
            </label>
            <input
              id="set-owner"
              type="text"
              value={ownerName}
              onChange={(e) => setOwnerName(e.target.value)}
              placeholder="Aarav Mehta"
              className="w-full rounded-xl border border-line bg-canvas px-3.5 py-2.5 text-sm text-ink focus:border-accent focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-ink mb-1.5" htmlFor="set-kitchen">
              Kitchen collective name
            </label>
            <input
              id="set-kitchen"
              type="text"
              value={kitchenName}
              onChange={(e) => setKitchenName(e.target.value)}
              className="w-full rounded-xl border border-line bg-canvas px-3.5 py-2.5 text-sm text-ink focus:border-accent focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-ink mb-1.5" htmlFor="set-currency">
              Menu currency
            </label>
            <select
              id="set-currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value as User['currency'])}
              className="w-full rounded-xl border border-line bg-canvas px-3.5 py-2.5 text-sm text-ink focus:border-accent focus:outline-none"
            >
              <option value="₹">INR (₹)</option>
              <option value="$">USD ($)</option>
              <option value="£">GBP (£)</option>
              <option value="€">EUR (€)</option>
            </select>
          </div>

          <div>
            <span className="block text-sm font-medium text-ink mb-1.5">Appearance</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setTheme('light')}
                className={cn(
                  'inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-medium transition-colors',
                  theme === 'light'
                    ? 'border-accent bg-accent-soft text-accent'
                    : 'border-line bg-canvas text-muted hover:text-ink'
                )}
              >
                <Sun className="h-4 w-4" /> Light
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={cn(
                  'inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-medium transition-colors',
                  theme === 'dark'
                    ? 'border-accent bg-accent-soft text-accent'
                    : 'border-line bg-canvas text-muted hover:text-ink'
                )}
              >
                <Moon className="h-4 w-4" /> Dark
              </button>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between rounded-xl border border-line bg-canvas px-4 py-3.5">
          <div>
            <p className="text-sm font-semibold text-ink">Auto-dispatch simulated sync on edits</p>
            <p className="text-xs text-muted">
              Immediately updates channel statuses and writes audit logs when you save an item.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoSync}
            onClick={() => setAutoSync((prev) => !prev)}
            className={cn(
              'relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors',
              autoSync ? 'bg-accent' : 'bg-line'
            )}
          >
            <span
              className={cn(
                'pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform',
                autoSync ? 'translate-x-5' : 'translate-x-0'
              )}
            />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-line">
          <button
            type="button"
            onClick={() => void handleDownloadBackup()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-canvas px-4 py-2 text-xs font-semibold text-ink hover:bg-subtle transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            Download JSON backup
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-white hover:bg-accent-hover transition-colors disabled:opacity-60"
          >
            {saving ? 'Saving…' : 'Save settings'}
          </button>
        </div>
      </form>

      <BillingPanel user={user} onUserUpdated={onUserUpdated} />
      <TeamAndSchedulesPanel />
    </div>
  );
}
