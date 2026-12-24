import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Check } from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { ThemeToggle } from '@/components/ThemeToggle';
import { useAuthStore } from '@/store/useAuthStore';
import { useToastStore } from '@/store/useToastStore';
import { apiRequest } from '@/lib/api';
import { cn } from '@/lib/utils';

export function AuthPage() {
  const [searchParams] = useSearchParams();
  const urlMode = searchParams.get('mode');
  const urlToken = searchParams.get('token') || '';
  const initialMode =
    urlMode === 'register'
      ? 'register'
      : urlMode === 'reset'
        ? 'reset'
        : urlMode === 'forgot'
          ? 'forgot'
          : 'login';
  const [mode, setMode] = useState<'login' | 'register' | 'forgot' | 'reset'>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetToken, setResetToken] = useState(urlToken);
  const [resetMessage, setResetMessage] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [kitchenName, setKitchenName] = useState('');
  const [error, setError] = useState('');

  const user = useAuthStore((s) => s.user);
  const loading = useAuthStore((s) => s.loading);
  const login = useAuthStore((s) => s.login);
  const register = useAuthStore((s) => s.register);
  const pushToast = useToastStore((s) => s.push);
  const navigate = useNavigate();

  if (user) {
    return <Navigate to="/dashboard" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setResetMessage('');
    try {
      if (mode === 'forgot') {
        const res = await apiRequest<{ message: string; devResetToken?: string }>(
          '/api/auth/forgot-password',
          { method: 'POST', body: JSON.stringify({ email }) }
        );
        setResetMessage(res.message);
        if (res.devResetToken) {
          setResetToken(res.devResetToken);
          setMode('reset');
        }
        return;
      }
      if (mode === 'reset') {
        const res = await apiRequest<{ message: string }>('/api/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ token: resetToken, password }),
        });
        pushToast(res.message, 'success');
        setPassword('');
        setMode('login');
        return;
      }
      if (mode === 'login') {
        await login(email, password);
        pushToast('Signed in to MenuBase.', 'success');
      } else {
        await register({
          email,
          password,
          ownerName: ownerName.trim(),
          kitchenName: kitchenName.trim() || 'My Kitchen',
        });
        pushToast('Kitchen account created.', 'success');
      }
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    }
  };

  const handleDemoLogin = async () => {
    setError('');
    try {
      await login('demo@menubase.app', 'demo1234');
      pushToast('Loaded demo collective (2 brands, 14 items).', 'success');
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in to demo account.');
    }
  };

  return (
    <div className="min-h-screen bg-canvas text-ink grid grid-cols-1 lg:grid-cols-12">
      {/* Left context column */}
      <div className="hidden lg:flex lg:col-span-5 flex-col justify-between border-r border-line bg-surface p-10">
        <Link to="/" className="w-fit">
          <BrandLogo />
        </Link>

        <div className="space-y-6 max-w-md">
          <h1 className="font-display text-3xl font-extrabold tracking-tight leading-tight text-ink">
            Run every ghost-kitchen menu from one calm pass board.
          </h1>
          <ul className="space-y-3 text-sm text-muted">
            <li className="flex items-start gap-2.5">
              <Check className="h-4 w-4 shrink-0 text-accent mt-0.5" />
              Owner-scoped SQLite storage with salted bcrypt password hashes and JWT sessions.
            </li>
            <li className="flex items-start gap-2.5">
              <Check className="h-4 w-4 shrink-0 text-accent mt-0.5" />
              Optimistic 86 toggling, multi-brand switching, CSV import/export, and audit logs.
            </li>
            <li className="flex items-start gap-2.5">
              <Check className="h-4 w-4 shrink-0 text-accent mt-0.5" />
              Instant simulated sync retry across Swiggy, Zomato, Uber Eats, and DoorDash.
            </li>
          </ul>
        </div>

        <p className="text-xs text-muted">
          Demo credentials: <span className="font-semibold text-ink">demo@menubase.app</span> /{' '}
          <span className="font-semibold text-ink">demo1234</span>
        </p>
      </div>

      {/* Right auth form */}
      <div className="lg:col-span-7 flex flex-col">
        <header className="flex items-center justify-between px-4 sm:px-8 h-16">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-ink transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to home
          </Link>
          <ThemeToggle />
        </header>

        <main className="flex flex-1 items-center justify-center px-4 sm:px-8 py-10">
          <div className="w-full max-w-md space-y-6">
            <div className="lg:hidden">
              <BrandLogo />
            </div>

            <div>
              <h2 className="font-display text-2xl font-bold text-ink">
                {mode === 'login' ? 'Sign in to your kitchen' : 'Create your kitchen account'}
              </h2>
              <p className="mt-1.5 text-sm text-muted">
                {mode === 'login'
                  ? 'Access your brands, menus, and simulated delivery-channel sync board.'
                  : 'Launch a private MenuBase workspace backed by your local SQLite database.'}
              </p>
            </div>

            <div className="grid grid-cols-2 rounded-xl border border-line bg-subtle/60 p-1 text-sm font-semibold">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                }}
                className={cn(
                  'rounded-lg py-2 transition-colors',
                  mode === 'login' ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'
                )}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError('');
                }}
                className={cn(
                  'rounded-lg py-2 transition-colors',
                  mode === 'register' ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'
                )}
              >
                Create account
              </button>
            </div>

            {error && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-sm font-medium text-ink mb-1.5" htmlFor="auth-owner">
                      Your name
                    </label>
                    <input
                      id="auth-owner"
                      type="text"
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      placeholder="Aarav Mehta"
                      className="w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-ink mb-1.5" htmlFor="auth-kitchen">
                      Kitchen name
                    </label>
                    <input
                      id="auth-kitchen"
                      type="text"
                      value={kitchenName}
                      onChange={(e) => setKitchenName(e.target.value)}
                      placeholder="Spice Lab Kitchen"
                      className="w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {mode !== 'reset' && (
                <div>
                  <label className="block text-sm font-medium text-ink mb-1.5" htmlFor="auth-email">
                    Email address
                  </label>
                  <input
                    id="auth-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@kitchen.com"
                    className="w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
                  />
                </div>
              )}

              {mode === 'reset' && (
                <div>
                  <label className="block text-sm font-medium text-ink mb-1.5" htmlFor="auth-token">
                    Reset token
                  </label>
                  <input
                    id="auth-token"
                    type="text"
                    required
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    className="w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 font-mono text-xs text-ink focus:border-accent focus:outline-none"
                  />
                </div>
              )}

              {mode !== 'forgot' && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-sm font-medium text-ink" htmlFor="auth-password">
                      {mode === 'reset' ? 'New password' : 'Password'}
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => {
                          setError('');
                          setMode('forgot');
                        }}
                        className="text-xs font-semibold text-accent hover:underline"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={mode === 'login' ? 1 : 8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={mode === 'login' ? '••••••••' : 'At least 8 characters'}
                    className="w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
                  />
                </div>
              )}

              {resetMessage && (
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
                  {resetMessage}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:bg-accent-hover transition-colors disabled:opacity-60"
              >
                {loading
                  ? 'Please wait…'
                  : mode === 'forgot'
                    ? 'Send reset link'
                    : mode === 'reset'
                      ? 'Set new password'
                      : mode === 'login'
                        ? 'Sign in'
                        : 'Create account'}
              </button>
            </form>

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-line" />
              <span className="mx-3 text-xs text-muted">or explore instantly</span>
              <div className="flex-grow border-t border-line" />
            </div>

            <button
              type="button"
              onClick={handleDemoLogin}
              disabled={loading}
              className="w-full rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-semibold text-ink hover:bg-subtle transition-colors disabled:opacity-60"
            >
              Sign in to seeded demo collective
            </button>
          </div>
        </main>
      </div>
    </div>
  );
}
