import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Check,
  FileSpreadsheet,
  Layers,
  RefreshCw,
  ScrollText,
  Sparkles,
  ToggleRight,
} from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { ThemeToggle } from '@/components/ThemeToggle';
import { HeroLivePreview } from '@/components/HeroLivePreview';
import { cn } from '@/lib/utils';

const CAPABILITIES = [
  {
    icon: ToggleRight,
    title: 'Instant 86 across every brand',
    description:
      'Flip an item out of stock once on the pass. MenuBase updates the screen immediately and writes the change to SQLite with full audit history.',
  },
  {
    icon: RefreshCw,
    title: 'Channel sync & one-click retry',
    description:
      'Monitor synced, pending, and failed counts across Swiggy, Zomato, Uber Eats, and DoorDash. Retry stalled items individually or in bulk.',
  },
  {
    icon: Layers,
    title: 'Multi-brand ghost kitchens',
    description:
      'Run separate virtual brands under one login. Switch between bowls, burgers, or desserts without juggling browser tabs.',
  },
  {
    icon: ScrollText,
    title: 'Persisted sync audit logs',
    description:
      'Inspect trigger sources, simulated gateway latency, and inbound webhook alerts so nothing slips quietly during dinner rush.',
  },
  {
    icon: Sparkles,
    title: 'Menu description enhancer',
    description:
      'Switch between crisp, appetizing, and chef-reserve tones to tighten delivery copy, regenerate variations, copy, or apply straight to the dish.',
  },
  {
    icon: FileSpreadsheet,
    title: 'CSV import & export',
    description:
      'Bulk-upload menus with live row validation before writing, or export your full catalog and platform statuses in one download.',
  },
];

const TIERS = [
  {
    id: 'starter',
    name: 'Starter',
    monthly: '₹0',
    annual: '₹0',
    subtitle: 'For independent kitchens testing one consolidated menu board.',
    features: [
      '1 virtual brand & kitchen board',
      'Up to 50 menu items with CRUD',
      'Optimistic 86 / in-stock toggling',
      'Simulated channel statuses',
    ],
    cta: 'Start free',
    featured: false,
  },
  {
    id: 'growth',
    name: 'Growth',
    monthly: '₹2,499',
    annual: '₹1,999',
    subtitle: 'For multi-brand cloud kitchens running daily service across platforms.',
    features: [
      'Up to 5 virtual brands',
      'Unlimited menu items & categories',
      'Sync audit logs & webhook simulator',
      'Bulk CSV import & export',
      'Description enhancer workbench',
    ],
    cta: 'Open workspace',
    featured: true,
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    monthly: 'Custom',
    annual: 'Custom',
    subtitle: 'For commissaries and multi-city groups connecting live POS feeds.',
    features: [
      'Unlimited locations & brands',
      'Custom delivery-partner adapters',
      'Role-based kitchen permissions',
      'Dedicated onboarding & SLA',
    ],
    cta: 'Create operator account',
    featured: false,
  },
];

export function LandingPage() {
  const [annual, setAnnual] = useState(true);

  return (
    <div className="min-h-screen bg-canvas text-ink">
      {/* Top navigation */}
      <header className="sticky top-0 z-30 border-b border-line/80 bg-canvas/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link to="/" aria-label="MenuBase home">
            <BrandLogo />
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-muted">
            <a href="#workflow" className="hover:text-ink transition-colors">
              Workflow
            </a>
            <a href="#capabilities" className="hover:text-ink transition-colors">
              Capabilities
            </a>
            <a href="#pricing" className="hover:text-ink transition-colors">
              Pricing
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <ThemeToggle />
            <Link
              to="/auth"
              className="hidden sm:inline-flex rounded-xl border border-line bg-surface px-3.5 py-2 text-sm font-medium text-ink hover:bg-subtle transition-colors"
            >
              Sign in
            </Link>
            <Link
              to="/auth?mode=register"
              className="inline-flex rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover transition-colors"
            >
              Create account
            </Link>
          </div>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="mx-auto max-w-6xl px-4 sm:px-6 pt-14 pb-20 lg:pt-20 lg:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-6 space-y-6">
              <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight leading-[1.08] text-ink">
                One menu board for every delivery platform.
              </h1>
              <p className="text-lg leading-relaxed text-muted max-w-xl">
                MenuBase gives cloud kitchens, ghost-kitchen collectives, and independent operators a single calm workspace to update dishes, 86 sold-out items, and monitor sync across Swiggy, Zomato, Uber Eats, and DoorDash.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  to="/auth?mode=register"
                  className="inline-flex items-center justify-center rounded-xl bg-accent px-6 py-3 text-sm font-semibold text-white hover:bg-accent-hover transition-colors"
                >
                  Start managing menus
                </Link>
                <Link
                  to="/auth"
                  className="inline-flex items-center justify-center rounded-xl border border-line bg-surface px-6 py-3 text-sm font-semibold text-ink hover:bg-subtle transition-colors"
                >
                  Try demo kitchen
                </Link>
              </div>

              <p className="text-xs text-muted pt-1">
                Runs end-to-end on Node, Express, and SQLite. Delivery-platform sync, description generation, and pricing tiers are simulated locally until external API keys are wired.
              </p>
            </div>

            <div className="lg:col-span-6">
              <HeroLivePreview />
            </div>
          </div>
        </section>

        {/* Problem vs Pass Board */}
        <section id="workflow" className="border-y border-line bg-surface">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 py-16 lg:py-20">
            <div className="max-w-2xl">
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink">
                Stop chasing four tablets when the pan runs dry.
              </h2>
              <p className="mt-3 text-base text-muted leading-relaxed">
                When an ingredient sells out mid-service, updating menus one aggregator at a time guarantees cancelled orders and frustrated riders.
              </p>
            </div>

            <div className="mt-10 grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="rounded-2xl border border-line bg-canvas p-6 space-y-4">
                <h3 className="text-base font-bold text-ink">Without MenuBase</h3>
                <ul className="space-y-3 text-sm text-muted">
                  <li className="flex gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" />
                    Re-entering price edits and dish descriptions separately across four merchant portals.
                  </li>
                  <li className="flex gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" />
                    Forgetting to 86 a dish on one channel and absorbing avoidable cancellations.
                  </li>
                  <li className="flex gap-2.5">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500" />
                    No central history of what changed, which brand owns it, or whether a retry succeeded.
                  </li>
                </ul>
              </div>

              <div className="rounded-2xl border border-accent/35 bg-accent-soft/45 p-6 space-y-4">
                <h3 className="text-base font-bold text-ink">On the MenuBase pass</h3>
                <ul className="space-y-3 text-sm text-ink/85">
                  <li className="flex gap-2.5">
                    <Check className="h-4 w-4 shrink-0 text-accent mt-0.5" />
                    Edit once per brand; changes reflect optimistically on screen and persist to your SQLite catalog.
                  </li>
                  <li className="flex gap-2.5">
                    <Check className="h-4 w-4 shrink-0 text-accent mt-0.5" />
                    Toggle 86 / in-stock from any card or table row and watch all four channels update immediately.
                  </li>
                  <li className="flex gap-2.5">
                    <Check className="h-4 w-4 shrink-0 text-accent mt-0.5" />
                    Inspect persisted sync logs, simulate webhook faults, and retry stalled channels cleanly.
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* Capabilities */}
        <section id="capabilities" className="mx-auto max-w-6xl px-4 sm:px-6 py-16 lg:py-24">
          <div className="max-w-2xl">
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink">
              Built for real kitchen speed, not spreadsheet sprawl.
            </h2>
            <p className="mt-3 text-base text-muted">
              Every control in the dashboard maps directly to an owner-scoped Express API route and persisted SQLite table.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {CAPABILITIES.map(({ icon: Icon, title, description }) => (
              <div
                key={title}
                className="rounded-2xl border border-line bg-surface p-6 shadow-card space-y-3"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-soft text-accent">
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="text-base font-bold text-ink">{title}</h3>
                <p className="text-sm leading-relaxed text-muted">{description}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Pricing */}
        <section id="pricing" className="border-t border-line bg-surface">
          <div className="mx-auto max-w-6xl px-4 sm:px-6 py-16 lg:py-24">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="max-w-xl">
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink">
                  Simple pricing for kitchens of every size.
                </h2>
                <p className="mt-2 text-sm text-muted">
                  Powered by Razorpay (UPI, cards &amp; netbanking) with automatic local test mode when API keys are not set.
                </p>
              </div>

              <div className="inline-flex rounded-xl border border-line bg-canvas p-1 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setAnnual(false)}
                  className={cn(
                    'rounded-lg px-3 py-1.5 transition-colors',
                    !annual ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'
                  )}
                >
                  Monthly
                </button>
                <button
                  type="button"
                  onClick={() => setAnnual(true)}
                  className={cn(
                    'rounded-lg px-3 py-1.5 transition-colors',
                    annual ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'
                  )}
                >
                  Annual (save 20%)
                </button>
              </div>
            </div>

            <div className="mt-10 grid grid-cols-1 lg:grid-cols-3 gap-5">
              {TIERS.map((tier) => (
                <div
                  key={tier.id}
                  className={cn(
                    'rounded-2xl border p-6 flex flex-col justify-between gap-6',
                    tier.featured
                      ? 'border-accent bg-canvas shadow-pop'
                      : 'border-line bg-canvas/50 shadow-card'
                  )}
                >
                  <div className="space-y-4">
                    <div>
                      <h3 className="text-lg font-bold text-ink">{tier.name}</h3>
                      <p className="mt-1 text-sm text-muted">{tier.subtitle}</p>
                    </div>
                    <div className="flex items-baseline gap-1 tabular-nums">
                      <span className="font-display text-3xl font-extrabold text-ink">
                        {annual ? tier.annual : tier.monthly}
                      </span>
                      {tier.monthly !== 'Custom' && (
                        <span className="text-sm text-muted">/month</span>
                      )}
                    </div>
                    <ul className="space-y-2.5 text-sm text-ink/90">
                      {tier.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2">
                          <Check className="h-4 w-4 shrink-0 text-accent mt-0.5" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <Link
                    to="/auth?mode=register"
                    className={cn(
                      'inline-flex items-center justify-center rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors',
                      tier.featured
                        ? 'bg-accent text-white hover:bg-accent-hover'
                        : 'border border-line bg-surface text-ink hover:bg-subtle'
                    )}
                  >
                    {tier.cta}
                  </Link>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-line bg-canvas">
        <div className="mx-auto flex flex-wrap items-center justify-between gap-4 max-w-6xl px-4 sm:px-6 py-8 text-sm text-muted">
          <BrandLogo />
          <p>MenuBase — Full-stack menu operations workspace (simulated external integrations).</p>
        </div>
      </footer>
    </div>
  );
}
