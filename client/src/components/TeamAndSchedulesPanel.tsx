import { useEffect, useState } from 'react';
import { Clock, Plus, Trash2, Users } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useToastStore } from '@/store/useToastStore';
import { MENU_CATEGORIES } from '@/types';

interface TeamMember {
  id: string;
  email: string;
  displayName: string;
  role: 'manager' | 'staff';
  status: string;
  createdAt: string;
}

interface DaypartSchedule {
  id: string;
  brandId: string | null;
  category: string;
  startTime: string;
  endTime: string;
  enabled: boolean;
}

export function TeamAndSchedulesPanel() {
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [schedules, setSchedules] = useState<DaypartSchedule[]>([]);
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<'manager' | 'staff'>('staff');
  const [category, setCategory] = useState(MENU_CATEGORIES[0]);
  const [startTime, setStartTime] = useState('11:00');
  const [endTime, setEndTime] = useState('23:00');
  const pushToast = useToastStore((s) => s.push);

  const loadData = async () => {
    try {
      const [tRes, sRes] = await Promise.all([
        apiRequest<{ members: TeamMember[] }>('/api/team'),
        apiRequest<{ schedules: DaypartSchedule[] }>('/api/schedules'),
      ]);
      setMembers(tRes.members);
      setSchedules(sRes.schedules);
    } catch {
      // Non-owners may receive 403 on /api/team
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ member: TeamMember }>('/api/team', {
        method: 'POST',
        body: JSON.stringify({ email, displayName, role }),
      });
      setMembers((prev) => [res.member, ...prev]);
      setEmail('');
      setDisplayName('');
      pushToast(`Invited ${res.member.email} as ${res.member.role}.`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to invite staff.', 'error');
    }
  };

  const handleRemove = async (id: string) => {
    try {
      await apiRequest(`/api/team/${id}`, { method: 'DELETE' });
      setMembers((prev) => prev.filter((m) => m.id !== id));
      pushToast('Team member removed.', 'info');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to remove member.', 'error');
    }
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ schedules: DaypartSchedule[] }>('/api/schedules', {
        method: 'PUT',
        body: JSON.stringify({ category, startTime, endTime, enabled: true }),
      });
      setSchedules(res.schedules);
      pushToast(`Dayparting saved for ${category} (${startTime}–${endTime}).`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to save schedule.', 'error');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Team & RBAC */}
      <div className="rounded-2xl border border-line bg-surface p-6 shadow-card space-y-4">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-accent" />
          <h3 className="text-base font-bold text-ink">Team roles (RBAC)</h3>
        </div>
        <p className="text-xs text-muted">
          Invite Kitchen Managers (edit + 86) or Line Staff (86-only) under your collective.
        </p>

        <form onSubmit={(e) => void handleInvite(e)} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="chef@kitchen.in"
            className="sm:col-span-2 rounded-xl border border-line bg-canvas px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as 'manager' | 'staff')}
            aria-label="Team member role"
            className="rounded-xl border border-line bg-canvas px-2.5 py-2 text-xs text-ink"
          >
            <option value="staff">Staff (86 only)</option>
            <option value="manager">Manager (edit + 86)</option>
          </select>
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Name (optional)"
            className="sm:col-span-2 rounded-xl border border-line bg-canvas px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1 rounded-xl bg-accent px-3 py-2 text-xs font-semibold text-white hover:bg-accent-hover transition-colors"
          >
            <Plus className="h-3.5 w-3.5" /> Invite
          </button>
        </form>

        {members.length === 0 ? (
          <p className="text-xs text-muted pt-1">No team members invited yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {members.map((m) => (
              <li key={m.id} className="flex items-center justify-between py-2.5 text-xs">
                <div>
                  <p className="font-semibold text-ink">{m.displayName || m.email}</p>
                  <p className="text-muted">
                    {m.email} · <span className="uppercase font-semibold">{m.role}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRemove(m.id)}
                  className="p-1.5 rounded-lg text-muted hover:text-rose-600 hover:bg-rose-500/10"
                  aria-label={`Remove ${m.email}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Dayparting / Scheduled Menus */}
      <div className="rounded-2xl border border-line bg-surface p-6 shadow-card space-y-4">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-accent" />
          <h3 className="text-base font-bold text-ink">Dayparting schedules</h3>
        </div>
        <p className="text-xs text-muted">
          Set serving windows per category. Public QR menus automatically mark dishes outside their window.
        </p>

        <form onSubmit={(e) => void handleSaveSchedule(e)} className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label="Schedule category"
            className="col-span-2 sm:col-span-1 rounded-xl border border-line bg-canvas px-2.5 py-2 text-xs text-ink"
          >
            {MENU_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <input
            type="time"
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
            aria-label="Start time"
            className="rounded-xl border border-line bg-canvas px-2.5 py-2 text-xs text-ink"
          />
          <input
            type="time"
            value={endTime}
            onChange={(e) => setEndTime(e.target.value)}
            aria-label="End time"
            className="rounded-xl border border-line bg-canvas px-2.5 py-2 text-xs text-ink"
          />
          <button
            type="submit"
            className="col-span-2 sm:col-span-1 rounded-xl bg-accent px-3 py-2 text-xs font-semibold text-white hover:bg-accent-hover transition-colors"
          >
            Save window
          </button>
        </form>

        {schedules.length === 0 ? (
          <p className="text-xs text-muted pt-1">All categories are currently served all day.</p>
        ) : (
          <ul className="divide-y divide-line">
            {schedules.map((s) => (
              <li key={s.id} className="flex items-center justify-between py-2.5 text-xs">
                <span className="font-semibold text-ink">{s.category}</span>
                <span className="tabular-nums rounded-md bg-accent-soft px-2 py-0.5 font-semibold text-accent">
                  {s.startTime}–{s.endTime}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
