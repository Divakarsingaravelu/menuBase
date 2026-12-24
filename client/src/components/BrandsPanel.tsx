import { useState } from 'react';
import QRCode from 'qrcode';
import { Clock, Copy, ExternalLink, Plus, QrCode, Store, Trash2, ArrowRight, X } from 'lucide-react';
import type { Brand, QuotaUsage } from '@/types';
import { useToastStore } from '@/store/useToastStore';
import { cn } from '@/lib/utils';

const ACCENT_OPTIONS = ['#0F766E', '#B45309', '#BE123C', '#1D4ED8', '#6D28D9', '#374151'];

interface BrandsPanelProps {
  brands: Brand[];
  quota: QuotaUsage | null;
  selectedBrandId: string;
  onSelectBrand: (id: string) => void;
  onUpgradeClick: () => void;
  onCreateBrand: (payload: {
    name: string;
    cuisine: string;
    prepTimeMins: number;
    colorAccent: string;
  }) => Promise<Brand>;
  onDeleteBrand: (brand: Brand) => void;
}

export function BrandsPanel({
  brands,
  quota,
  selectedBrandId,
  onSelectBrand,
  onUpgradeClick,
  onCreateBrand,
  onDeleteBrand,
}: BrandsPanelProps) {
  const [name, setName] = useState('');
  const [cuisine, setCuisine] = useState('');
  const [prepTimeMins, setPrepTimeMins] = useState('20');
  const [colorAccent, setColorAccent] = useState(ACCENT_OPTIONS[0]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [qrBrand, setQrBrand] = useState<Brand | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const pushToast = useToastStore((s) => s.push);

  const openQrModal = async (brand: Brand) => {
    const slug = brand.slug || brand.id;
    const url = `${window.location.origin}/menu/${slug}`;
    try {
      const dataUrl = await QRCode.toDataURL(url, { width: 260, margin: 2 });
      setQrDataUrl(dataUrl);
      setQrBrand(brand);
    } catch {
      pushToast('Unable to generate QR code.', 'error');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!name.trim()) {
      setError('Enter a brand name.');
      return;
    }
    setSaving(true);
    try {
      await onCreateBrand({
        name: name.trim(),
        cuisine: cuisine.trim() || 'Multi-Cuisine',
        prepTimeMins: Math.max(5, Math.min(120, Number(prepTimeMins) || 20)),
        colorAccent,
      });
      setName('');
      setCuisine('');
      setPrepTimeMins('20');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create brand.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className="lg:col-span-2 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-ink">Virtual brands & kitchens</h2>
            <p className="text-sm text-muted">
              Run multiple delivery-only brands from one shared kitchen workspace and switch boards instantaneously.
            </p>
          </div>
          {quota && (
            <div className="flex items-center gap-3 rounded-xl border border-line bg-surface px-3.5 py-2 text-xs">
              <span className="font-semibold text-ink">
                {quota.planName} plan: {quota.brands.used}/{quota.brands.limit ?? '∞'} brands ·{' '}
                {quota.items.used}/{quota.items.limit ?? '∞'} items
              </span>
              {quota.brands.limit !== null && quota.brands.used >= quota.brands.limit && (
                <button
                  type="button"
                  onClick={onUpgradeClick}
                  className="font-semibold text-accent hover:underline"
                >
                  Upgrade
                </button>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {brands.map((brand) => {
            const isSelected = selectedBrandId === brand.id;
            return (
              <div
                key={brand.id}
                className={cn(
                  'rounded-2xl border bg-surface p-5 shadow-card flex flex-col justify-between gap-4 transition-colors',
                  isSelected ? 'border-accent' : 'border-line'
                )}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white"
                      style={{ backgroundColor: brand.colorAccent }}
                    >
                      <Store className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="font-bold text-ink truncate">{brand.name}</h3>
                      <p className="text-xs text-muted truncate">{brand.cuisine}</p>
                    </div>
                  </div>
                  {brands.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onDeleteBrand(brand)}
                      className="p-1.5 rounded-lg text-muted hover:text-rose-600 hover:bg-rose-500/10 transition-colors"
                      title={`Delete ${brand.name}`}
                      aria-label={`Delete ${brand.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between text-xs text-muted border-t border-line pt-3">
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Clock className="h-3.5 w-3.5" />
                    {brand.prepTimeMins} min avg prep
                  </span>
                  <span className="font-semibold text-ink tabular-nums">
                    {brand.itemCount} item{brand.itemCount === 1 ? '' : 's'}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectBrand(brand.id)}
                    className={cn(
                      'flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-semibold transition-colors',
                      isSelected
                        ? 'bg-accent-soft text-accent'
                        : 'border border-line bg-canvas text-ink hover:bg-subtle'
                    )}
                  >
                    {isSelected ? 'Viewing menu' : 'Open menu board'}
                    {!isSelected && <ArrowRight className="h-3.5 w-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => void openQrModal(brand)}
                    title={`QR Menu for ${brand.name}`}
                    aria-label={`QR Menu for ${brand.name}`}
                    className="inline-flex items-center justify-center rounded-xl border border-line bg-canvas px-3 py-2 text-ink hover:bg-subtle transition-colors"
                  >
                    <QrCode className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-line bg-surface p-5 shadow-card space-y-4 h-fit"
      >
        <div>
          <h3 className="text-base font-bold text-ink">Launch another brand</h3>
          <p className="mt-1 text-xs text-muted">
            Group menus separately while sharing one kitchen account.
          </p>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-ink mb-1" htmlFor="brand-name">
            Brand name
          </label>
          <input
            id="brand-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Crust & Coal Pizza"
            className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-ink mb-1" htmlFor="brand-cuisine">
            Cuisine focus
          </label>
          <input
            id="brand-cuisine"
            type="text"
            value={cuisine}
            onChange={(e) => setCuisine(e.target.value)}
            placeholder="e.g. Neapolitan Sourdough"
            className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-ink mb-1" htmlFor="brand-prep">
            Average prep time (mins)
          </label>
          <input
            id="brand-prep"
            type="number"
            min="5"
            max="120"
            value={prepTimeMins}
            onChange={(e) => setPrepTimeMins(e.target.value)}
            className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-sm tabular-nums text-ink focus:border-accent focus:outline-none"
          />
        </div>

        <div>
          <span className="block text-xs font-semibold text-ink mb-2">Board accent</span>
          <div className="flex items-center gap-2">
            {ACCENT_OPTIONS.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => setColorAccent(hex)}
                className={cn(
                  'h-7 w-7 rounded-full border-2 transition-transform',
                  colorAccent === hex ? 'border-ink scale-110' : 'border-transparent'
                )}
                style={{ backgroundColor: hex }}
                aria-label={`Select color ${hex}`}
              />
            ))}
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white hover:bg-accent-hover transition-colors disabled:opacity-60"
        >
          <Plus className="h-4 w-4" />
          {saving ? 'Creating…' : 'Create brand'}
        </button>
      </form>

      {qrBrand && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="qr-modal-title"
        >
          <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-6 shadow-pop space-y-4 text-center">
            <div className="flex items-start justify-between">
              <div className="text-left">
                <h3 id="qr-modal-title" className="text-base font-bold text-ink">
                  QR Menu — {qrBrand.name}
                </h3>
                <p className="text-xs text-muted">Print for tables or share directly with guests.</p>
              </div>
              <button
                type="button"
                onClick={() => setQrBrand(null)}
                className="rounded-lg p-1 text-muted hover:text-ink"
                aria-label="Close QR dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {qrDataUrl && (
              <img
                src={qrDataUrl}
                alt={`QR code for ${qrBrand.name}`}
                className="mx-auto h-56 w-56 rounded-xl border border-line bg-white p-2"
              />
            )}
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const link = `${window.location.origin}/menu/${qrBrand.slug || qrBrand.id}`;
                  void navigator.clipboard.writeText(link);
                  pushToast('Public QR menu link copied.', 'success');
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-canvas px-3 py-2 text-xs font-semibold text-ink hover:bg-subtle"
              >
                <Copy className="h-3.5 w-3.5" /> Copy link
              </button>
              <a
                href={`/menu/${qrBrand.slug || qrBrand.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Open menu
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
