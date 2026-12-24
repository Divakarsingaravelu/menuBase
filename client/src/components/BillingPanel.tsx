import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Loader2,
  Receipt,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useToastStore } from '@/store/useToastStore';
import { cn } from '@/lib/utils';
import type {
  BillingCycle,
  BillingStatusResponse,
  CheckoutSession,
  PaymentRecord,
  Subscription,
  User,
} from '@/types';
import {
  formatInrFromPaise,
  loadRazorpayCheckoutScript,
  RazorpayCheckoutModal,
} from './RazorpayCheckoutModal';

interface BillingPanelProps {
  user: User;
  onUserUpdated: (user: User) => void;
}

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function statusBadgeClasses(status: PaymentRecord['status']): string {
  switch (status) {
    case 'paid':
      return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300';
    case 'failed':
      return 'bg-rose-500/15 text-rose-700 dark:text-rose-300';
    case 'refunded':
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-300';
    default:
      return 'bg-slate-500/15 text-slate-700 dark:text-slate-300';
  }
}

export function BillingPanel({ user, onUserUpdated }: BillingPanelProps) {
  const [billing, setBilling] = useState<BillingStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('annual');
  const [checkoutSession, setCheckoutSession] = useState<CheckoutSession | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [showEnterpriseForm, setShowEnterpriseForm] = useState(false);
  const [inquiryEmail, setInquiryEmail] = useState(user.email);
  const [inquiryBrands, setInquiryBrands] = useState(10);
  const [inquiryMessage, setInquiryMessage] = useState('');

  const pushToast = useToastStore((s) => s.push);

  const loadBilling = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest<BillingStatusResponse>('/api/billing/status');
      setBilling(data);
      setBillingCycle(data.subscription.billingCycle || 'annual');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to load billing details.', 'error');
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadBilling();
  }, [loadBilling]);

  const handleStartCheckout = async () => {
    setActionBusy(true);
    try {
      const session = await apiRequest<CheckoutSession>('/api/billing/checkout', {
        method: 'POST',
        body: JSON.stringify({ planTier: 'growth', billingCycle }),
      });

      if (session.mode === 'razorpay' && session.keyId) {
        const loaded = await loadRazorpayCheckoutScript();
        if (!loaded || !window.Razorpay) {
          throw new Error('Failed to load Razorpay Checkout script.');
        }

        const rzp = new window.Razorpay({
          key: session.keyId,
          amount: session.amountPaise,
          currency: session.currency,
          name: 'MenuBase',
          description: `Growth Plan (${session.billingCycle === 'annual' ? 'Annual' : 'Monthly'})`,
          order_id: session.checkoutType === 'order' ? session.orderId : undefined,
          subscription_id:
            session.checkoutType === 'subscription' ? session.subscriptionId : undefined,
          prefill: session.prefill,
          theme: { color: '#0F766E' },
          handler: async (response: {
            razorpay_payment_id: string;
            razorpay_order_id?: string;
            razorpay_subscription_id?: string;
            razorpay_signature: string;
          }) => {
            try {
              const verified = await apiRequest<{
                user: User;
                subscription: Subscription;
                payments: PaymentRecord[];
              }>('/api/billing/verify', {
                method: 'POST',
                body: JSON.stringify({
                  paymentRecordId: session.paymentRecordId,
                  razorpayPaymentId: response.razorpay_payment_id,
                  razorpayOrderId: response.razorpay_order_id,
                  razorpaySubscriptionId: response.razorpay_subscription_id,
                  razorpaySignature: response.razorpay_signature,
                }),
              });
              onUserUpdated(verified.user);
              setBilling((prev) =>
                prev
                  ? { ...prev, subscription: verified.subscription, payments: verified.payments }
                  : prev
              );
              pushToast('Payment verified — Growth plan is now active.', 'success');
            } catch (err) {
              pushToast(
                err instanceof Error ? err.message : 'Payment verification failed.',
                'error'
              );
              void loadBilling();
            }
          },
          modal: {
            ondismiss: () => {
              void loadBilling();
            },
          },
        });

        rzp.on('payment.failed', () => {
          pushToast('Payment was declined or cancelled.', 'error');
          void loadBilling();
        });

        rzp.open();
      } else {
        setCheckoutSession(session);
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to start checkout.', 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const handleTestComplete = async (
    outcome: 'paid' | 'failed',
    method: 'upi' | 'card' | 'netbanking'
  ) => {
    if (!checkoutSession) return;
    setActionBusy(true);
    try {
      const result = await apiRequest<{
        verified: boolean;
        user: User;
        subscription: Subscription;
        payments: PaymentRecord[];
      }>('/api/billing/test/complete', {
        method: 'POST',
        body: JSON.stringify({
          paymentRecordId: checkoutSession.paymentRecordId,
          outcome,
          method,
        }),
      });

      onUserUpdated(result.user);
      setBilling((prev) =>
        prev ? { ...prev, subscription: result.subscription, payments: result.payments } : prev
      );
      setCheckoutSession(null);

      if (result.verified) {
        pushToast('Test payment verified — Growth plan activated.', 'success');
      } else {
        pushToast('Simulated payment decline recorded in billing history.', 'info');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Test payment failed.', 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const handleCancel = async (immediate: boolean) => {
    setActionBusy(true);
    try {
      const result = await apiRequest<{ user: User; subscription: Subscription }>(
        '/api/billing/cancel',
        {
          method: 'POST',
          body: JSON.stringify({ immediate }),
        }
      );
      onUserUpdated(result.user);
      setBilling((prev) => (prev ? { ...prev, subscription: result.subscription } : prev));
      pushToast(
        immediate
          ? 'Downgraded to Starter plan.'
          : 'Subscription scheduled to cancel at period end.',
        'info'
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to cancel plan.', 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const handleResume = async () => {
    setActionBusy(true);
    try {
      const result = await apiRequest<{ subscription: Subscription }>('/api/billing/resume', {
        method: 'POST',
      });
      setBilling((prev) => (prev ? { ...prev, subscription: result.subscription } : prev));
      pushToast('Subscription renewal resumed.', 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to resume plan.', 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const handleSimulateWebhook = async (eventType: 'payment.captured' | 'payment.failed') => {
    setActionBusy(true);
    try {
      const result = await apiRequest<{
        action: string;
        user: User;
        subscription: Subscription;
        payments: PaymentRecord[];
      }>('/api/billing/webhooks/simulate', {
        method: 'POST',
        body: JSON.stringify({ eventType }),
      });
      onUserUpdated(result.user);
      setBilling((prev) =>
        prev ? { ...prev, subscription: result.subscription, payments: result.payments } : prev
      );
      pushToast(`Signed webhook (${eventType}) processed: ${result.action}.`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Webhook simulation failed.', 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const handleEnterpriseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionBusy(true);
    try {
      await apiRequest('/api/billing/enterprise-inquiry', {
        method: 'POST',
        body: JSON.stringify({
          contactEmail: inquiryEmail,
          brandsCount: Number(inquiryBrands) || 10,
          message: inquiryMessage,
        }),
      });
      setShowEnterpriseForm(false);
      setInquiryMessage('');
      pushToast('Enterprise inquiry received. Our team will reach out shortly.', 'success');
      void loadBilling();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to submit inquiry.', 'error');
    } finally {
      setActionBusy(false);
    }
  };

  if (loading || !billing) {
    return (
      <div className="rounded-2xl border border-line bg-surface p-6 shadow-card flex items-center gap-2 text-sm text-muted">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading billing & Razorpay subscription status…
      </div>
    );
  }

  const { subscription, payments, plans, mode } = billing;
  const isGrowthActive = subscription.planTier === 'growth' && subscription.status === 'active';

  return (
    <div className="space-y-6">
      {/* Plans & current subscription */}
      <div className="rounded-2xl border border-line bg-surface p-6 shadow-card space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-ink">Subscription & Razorpay Billing</h2>
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                  mode === 'razorpay'
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                )}
              >
                <ShieldCheck className="h-3 w-3" />
                {mode === 'razorpay' ? 'Razorpay Live' : 'Test mode'}
              </span>
            </div>
            <p className="mt-1 text-sm text-muted">
              Current plan:{' '}
              <span className="font-semibold text-ink capitalize">{subscription.planTier}</span>
              {subscription.planTier === 'growth' && subscription.currentPeriodEnd && (
                <>
                  {' '}
                  ·{' '}
                  {subscription.cancelAtPeriodEnd
                    ? `Cancels on ${formatDate(subscription.currentPeriodEnd)}`
                    : `Renews ${formatDate(subscription.currentPeriodEnd)} (${subscription.billingCycle})`}
                </>
              )}
            </p>
          </div>

          <div className="inline-flex rounded-xl border border-line bg-canvas p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setBillingCycle('monthly')}
              className={cn(
                'rounded-lg px-3 py-1.5 transition-colors',
                billingCycle === 'monthly'
                  ? 'bg-surface text-ink shadow-sm'
                  : 'text-muted hover:text-ink'
              )}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle('annual')}
              className={cn(
                'rounded-lg px-3 py-1.5 transition-colors',
                billingCycle === 'annual'
                  ? 'bg-surface text-ink shadow-sm'
                  : 'text-muted hover:text-ink'
              )}
            >
              Annual (save 20%)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {plans.map((plan) => {
            const isCurrent = subscription.planTier === plan.id;
            const displayPrice =
              plan.id === 'starter'
                ? '₹0'
                : plan.id === 'growth'
                  ? billingCycle === 'annual'
                    ? '₹1,999'
                    : '₹2,499'
                  : 'Custom';

            return (
              <div
                key={plan.id}
                className={cn(
                  'rounded-2xl border p-5 flex flex-col justify-between gap-4',
                  isCurrent
                    ? 'border-accent bg-accent-soft/40'
                    : 'border-line bg-canvas'
                )}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-base font-bold text-ink">{plan.name}</h3>
                    {isCurrent && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-white">
                        <Check className="h-3 w-3" /> Active
                      </span>
                    )}
                  </div>
                  <div className="flex items-baseline gap-1 tabular-nums">
                    <span className="font-display text-2xl font-extrabold text-ink">
                      {displayPrice}
                    </span>
                    {plan.id !== 'enterprise' && (
                      <span className="text-xs text-muted">
                        /mo
                        {plan.id === 'growth' && billingCycle === 'annual'
                          ? ' · ₹23,988/yr'
                          : ''}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-muted">{plan.subtitle}</p>
                  <ul className="space-y-1.5 text-xs text-ink/90">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2">
                        <Check className="h-3.5 w-3.5 shrink-0 text-accent mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {plan.id === 'starter' && (
                  <button
                    type="button"
                    disabled={isCurrent || actionBusy}
                    onClick={() => void handleCancel(true)}
                    className="w-full rounded-xl border border-line bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:bg-subtle transition-colors disabled:opacity-50"
                  >
                    {isCurrent ? 'Current plan' : 'Downgrade to Starter'}
                  </button>
                )}

                {plan.id === 'growth' && (
                  <div className="space-y-2">
                    {!isGrowthActive || subscription.billingCycle !== billingCycle ? (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => void handleStartCheckout()}
                        className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-accent px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-accent-hover transition-colors disabled:opacity-60"
                      >
                        <CreditCard className="h-3.5 w-3.5" />
                        {isGrowthActive
                          ? `Switch to ${billingCycle}`
                          : `Upgrade via Razorpay (${billingCycle === 'annual' ? '₹23,988' : '₹2,499'})`}
                      </button>
                    ) : subscription.cancelAtPeriodEnd ? (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => void handleResume()}
                        className="w-full rounded-xl bg-accent px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-accent-hover transition-colors disabled:opacity-60"
                      >
                        Resume renewal
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => void handleCancel(false)}
                        className="w-full rounded-xl border border-line bg-surface px-3.5 py-2 text-xs font-semibold text-muted hover:text-ink hover:bg-subtle transition-colors disabled:opacity-60"
                      >
                        Cancel at period end
                      </button>
                    )}
                  </div>
                )}

                {plan.id === 'enterprise' && (
                  <button
                    type="button"
                    onClick={() => setShowEnterpriseForm((prev) => !prev)}
                    className="w-full rounded-xl border border-line bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:bg-subtle transition-colors"
                  >
                    {showEnterpriseForm ? 'Hide form' : 'Contact sales'}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {showEnterpriseForm && (
          <form
            onSubmit={(e) => void handleEnterpriseSubmit(e)}
            className="rounded-xl border border-line bg-canvas p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
          >
            <div>
              <label className="block text-xs font-medium text-ink mb-1" htmlFor="ent-email">
                Work email
              </label>
              <input
                id="ent-email"
                type="email"
                required
                value={inquiryEmail}
                onChange={(e) => setInquiryEmail(e.target.value)}
                className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink mb-1" htmlFor="ent-brands">
                Estimated brands
              </label>
              <input
                id="ent-brands"
                type="number"
                min={1}
                max={1000}
                value={inquiryBrands}
                onChange={(e) => setInquiryBrands(Number(e.target.value))}
                className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
              />
            </div>
            <div>
              <button
                type="submit"
                disabled={actionBusy}
                className="w-full rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover transition-colors disabled:opacity-60"
              >
                Request custom quote
              </button>
            </div>
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-ink mb-1" htmlFor="ent-msg">
                Notes (POS integrations, cities, SLA requirements)
              </label>
              <input
                id="ent-msg"
                type="text"
                value={inquiryMessage}
                onChange={(e) => setInquiryMessage(e.target.value)}
                placeholder="e.g. 18 outlets across Mumbai & Bengaluru needing Petpooja sync"
                className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
              />
            </div>
          </form>
        )}
      </div>

      {/* Invoices & payment history */}
      <div className="rounded-2xl border border-line bg-surface p-6 shadow-card space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Receipt className="h-4 w-4 text-accent" />
            <h3 className="text-base font-bold text-ink">Invoices & Payment History</h3>
          </div>

          {mode === 'test' && payments.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleSimulateWebhook('payment.captured')}
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-subtle transition-colors disabled:opacity-60"
              >
                <RefreshCw className="h-3 w-3" />
                Simulate captured webhook
              </button>
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleSimulateWebhook('payment.failed')}
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs font-semibold text-muted hover:text-ink hover:bg-subtle transition-colors disabled:opacity-60"
              >
                Simulate failed webhook
              </button>
            </div>
          )}
        </div>

        {payments.length === 0 ? (
          <p className="text-sm text-muted py-4">
            No invoices yet. Upgrade to Growth to create your first Razorpay payment record.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs uppercase tracking-wider text-muted">
                  <th className="py-2.5 pr-4">Invoice</th>
                  <th className="py-2.5 pr-4">Plan</th>
                  <th className="py-2.5 pr-4">Method</th>
                  <th className="py-2.5 pr-4">Amount</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 pr-4">Date</th>
                  <th className="py-2.5 text-right">PDF</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {payments.map((payment) => (
                  <tr key={payment.id} className="text-ink">
                    <td className="py-3 pr-4 font-mono text-xs">
                      {payment.invoiceNumber || payment.id.slice(0, 8)}
                    </td>
                    <td className="py-3 pr-4 capitalize">
                      {payment.planTier} ({payment.billingCycle})
                    </td>
                    <td className="py-3 pr-4 uppercase text-xs text-muted">
                      {payment.method || payment.provider}
                    </td>
                    <td className="py-3 pr-4 font-semibold tabular-nums">
                      {formatInrFromPaise(payment.amountPaise)}
                    </td>
                    <td className="py-3 pr-4">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold capitalize',
                          statusBadgeClasses(payment.status)
                        )}
                      >
                        {payment.status === 'paid' && <CheckCircle2 className="h-3 w-3" />}
                        {payment.status === 'failed' && <AlertCircle className="h-3 w-3" />}
                        {payment.status === 'created' && <Clock className="h-3 w-3" />}
                        {payment.status}
                      </span>
                    </td>
                    <td className="py-3 pr-4 text-xs text-muted">{formatDate(payment.createdAt)}</td>
                    <td className="py-3 text-right">
                      <a
                        href={`/api/billing/invoices/${payment.id}/pdf`}
                        className="inline-flex items-center gap-1 rounded-lg border border-line bg-canvas px-2 py-1 text-[11px] font-semibold text-ink hover:bg-subtle transition-colors"
                      >
                        <Download className="h-3 w-3" /> PDF
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <RazorpayCheckoutModal
        session={checkoutSession}
        submitting={actionBusy}
        onClose={() => setCheckoutSession(null)}
        onTestComplete={handleTestComplete}
      />
    </div>
  );
}
