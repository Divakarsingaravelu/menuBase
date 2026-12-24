import { useState } from 'react';
import {
  Building2,
  CreditCard,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import type { CheckoutSession } from '@/types';
import { cn } from '@/lib/utils';

interface RazorpayCheckoutModalProps {
  session: CheckoutSession | null;
  submitting: boolean;
  onClose: () => void;
  onTestComplete: (outcome: 'paid' | 'failed', method: 'upi' | 'card' | 'netbanking') => Promise<void>;
}

const METHODS: Array<{
  id: 'upi' | 'card' | 'netbanking';
  label: string;
  hint: string;
  icon: typeof Smartphone;
}> = [
  { id: 'upi', label: 'UPI', hint: 'GPay, PhonePe, Paytm, BHIM', icon: Smartphone },
  { id: 'card', label: 'Card', hint: 'Visa, Mastercard, RuPay', icon: CreditCard },
  { id: 'netbanking', label: 'Netbanking', hint: 'HDFC, ICICI, SBI, Axis & more', icon: Building2 },
];

export function formatInrFromPaise(paise: number): string {
  return `₹${Math.round(paise / 100).toLocaleString('en-IN')}`;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (event: string, handler: (resp: Record<string, unknown>) => void) => void;
    };
  }
}

export function loadRazorpayCheckoutScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (window.Razorpay) {
      resolve(true);
      return;
    }
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(true));
      existing.addEventListener('error', () => resolve(false));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export function RazorpayCheckoutModal({
  session,
  submitting,
  onClose,
  onTestComplete,
}: RazorpayCheckoutModalProps) {
  const [method, setMethod] = useState<'upi' | 'card' | 'netbanking'>('upi');

  if (!session) return null;

  const formattedAmount = formatInrFromPaise(session.amountPaise);
  const cycleLabel = session.billingCycle === 'annual' ? 'Annual (12 months)' : 'Monthly';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rzp-modal-title"
    >
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface shadow-pop overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 bg-accent px-5 py-4 text-white">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center rounded-md bg-white/20 px-2 py-0.5 text-[11px] font-semibold tracking-wide uppercase">
                Razorpay Test Mode
              </span>
            </div>
            <h3 id="rzp-modal-title" className="mt-2 text-lg font-bold">
              MenuBase {session.planName}
            </h3>
            <p className="text-xs text-white/85">
              {cycleLabel} · Invoice {session.invoiceNumber}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-lg p-1 text-white/80 hover:bg-white/15 hover:text-white transition-colors"
            aria-label="Close checkout"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5">
          <div className="flex items-center justify-between rounded-xl border border-line bg-canvas px-4 py-3">
            <div>
              <p className="text-xs font-medium text-muted">Amount payable</p>
              <p className="text-2xl font-extrabold text-ink tabular-nums">{formattedAmount}</p>
            </div>
            <span className="rounded-full bg-accent-soft px-2.5 py-1 text-xs font-semibold text-accent">
              INR · GST incl.
            </span>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">
              Choose payment method
            </p>
            <div className="space-y-2">
              {METHODS.map(({ id, label, hint, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setMethod(id)}
                  className={cn(
                    'w-full flex items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors',
                    method === id
                      ? 'border-accent bg-accent-soft'
                      : 'border-line bg-canvas hover:bg-subtle'
                  )}
                >
                  <div
                    className={cn(
                      'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg',
                      method === id ? 'bg-accent text-white' : 'bg-surface text-muted border border-line'
                    )}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-ink">{label}</p>
                    <p className="text-xs text-muted truncate">{hint}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200">
            <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5" />
            <p>
              Local test mode is active because <code>RAZORPAY_KEY_ID</code> /{' '}
              <code>RAZORPAY_KEY_SECRET</code> are not set. No real money is charged; completion still
              verifies an HMAC-SHA256 signature on the server.
            </p>
          </div>

          <div className="space-y-2 pt-1">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void onTestComplete('paid', method)}
              className="w-full rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-white hover:bg-accent-hover transition-colors disabled:opacity-60"
            >
              {submitting ? 'Verifying payment…' : `Pay ${formattedAmount} (Test)`}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void onTestComplete('failed', method)}
              className="w-full rounded-xl border border-line bg-canvas px-4 py-2 text-xs font-semibold text-muted hover:text-ink hover:bg-subtle transition-colors disabled:opacity-60"
            >
              Simulate declined payment
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
