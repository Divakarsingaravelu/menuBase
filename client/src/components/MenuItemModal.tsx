import { useEffect, useState } from 'react';
import { Clock, Plus, Sparkles, Trash2, Upload, X } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import {
  EMOJI_CHOICES,
  MENU_CATEGORIES,
  PLATFORM_META,
  PLATFORM_ORDER,
  type Brand,
  type ChannelPricesMap,
  type MenuItem,
  type MenuModifier,
  type PlatformKey,
} from '@/types';
import { cn } from '@/lib/utils';

interface MenuItemModalProps {
  open: boolean;
  editingItem: MenuItem | null;
  brands: Brand[];
  defaultBrandId: string;
  currency: string;
  onClose: () => void;
  onSave: (payload: {
    brandId: string;
    name: string;
    description: string;
    price: number;
    category: string;
    image: string;
    inStock: boolean;
    restockAt?: string | null;
    channelPrices?: ChannelPricesMap;
    modifiers?: MenuModifier[];
  }) => Promise<void>;
  onOpenEnhance?: (draft: { name: string; category: string; description: string }) => void;
}

function computeRestockIso(preset: string): string | null {
  const now = new Date();
  if (preset === '1h') return new Date(now.getTime() + 60 * 60 * 1000).toISOString();
  if (preset === '2h') return new Date(now.getTime() + 2 * 60 * 60 * 1000).toISOString();
  if (preset === '4h') return new Date(now.getTime() + 4 * 60 * 60 * 1000).toISOString();
  if (preset === 'tomorrow') {
    const t = new Date(now);
    t.setDate(t.getDate() + 1);
    t.setHours(9, 0, 0, 0);
    return t.toISOString();
  }
  return null;
}

export function MenuItemModal({
  open,
  editingItem,
  brands,
  defaultBrandId,
  currency,
  onClose,
  onSave,
  onOpenEnhance,
}: MenuItemModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [category, setCategory] = useState('Bowls');
  const [brandId, setBrandId] = useState(defaultBrandId || brands[0]?.id || '');
  const [image, setImage] = useState('🍛');
  const [inStock, setInStock] = useState(true);
  const [restockPreset, setRestockPreset] = useState('manual');
  const [channelPrices, setChannelPrices] = useState<Partial<Record<PlatformKey, string>>>({});
  const [modifiers, setModifiers] = useState<MenuModifier[]>([]);
  const [newModName, setNewModName] = useState('');
  const [newModDelta, setNewModDelta] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError('');
    setNewModName('');
    setNewModDelta('');
    if (editingItem) {
      setName(editingItem.name);
      setDescription(editingItem.description);
      setPrice(String(editingItem.price));
      setCategory(editingItem.category);
      setBrandId(editingItem.brandId);
      setImage(editingItem.image);
      setPhotoPreview(editingItem.imageUrl ?? null);
      setInStock(editingItem.inStock);
      setRestockPreset(editingItem.restockAt ? 'keep' : 'manual');
      const cp: Partial<Record<PlatformKey, string>> = {};
      for (const key of PLATFORM_ORDER) {
        const val = editingItem.channelPrices?.[key];
        if (typeof val === 'number') cp[key] = String(val);
      }
      setChannelPrices(cp);
      setModifiers(editingItem.modifiers ?? []);
      setShowAdvanced(
        Object.keys(cp).length > 0 || (editingItem.modifiers?.length ?? 0) > 0
      );
    } else {
      setName('');
      setDescription('');
      setPrice('');
      setCategory(MENU_CATEGORIES[0]);
      setBrandId(defaultBrandId || brands[0]?.id || '');
      setImage('🍛');
      setPhotoPreview(null);
      setInStock(true);
      setRestockPreset('manual');
      setChannelPrices({});
      setModifiers([]);
      setShowAdvanced(false);
    }
  }, [open, editingItem, defaultBrandId, brands]);

  if (!open) return null;

  const handleAddModifier = () => {
    const trimmed = newModName.trim();
    if (!trimmed) return;
    const delta = Number(newModDelta || 0);
    if (!Number.isFinite(delta) || delta < 0) return;
    setModifiers((prev) => [...prev, { name: trimmed, priceDelta: delta }]);
    setNewModName('');
    setNewModDelta('');
  };

  const handlePhotoUpload = async (file: File | null) => {
    if (!file || !editingItem) return;
    setError('');
    setUploadingPhoto(true);
    try {
      const form = new FormData();
      form.append('photo', file);
      const res = await apiRequest<{ imageUrl: string }>(`/api/menu-items/${editingItem.id}/photo`, {
        method: 'POST',
        body: form,
      });
      setPhotoPreview(res.imageUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to upload dish photo.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const trimmedName = name.trim();
    const numericPrice = Number(price);

    if (!trimmedName) {
      setError('Enter a dish name before saving.');
      return;
    }
    if (!Number.isFinite(numericPrice) || numericPrice < 0) {
      setError('Enter a valid price of 0 or higher.');
      return;
    }

    const cleanChannelPrices: ChannelPricesMap = {};
    for (const key of PLATFORM_ORDER) {
      const raw = channelPrices[key]?.trim();
      if (raw) {
        const val = Number(raw);
        if (!Number.isFinite(val) || val < 0) {
          setError(`Enter a valid ${PLATFORM_META[key].label} price override.`);
          return;
        }
        cleanChannelPrices[key] = val;
      }
    }

    const restockAt = inStock
      ? null
      : restockPreset === 'keep'
        ? (editingItem?.restockAt ?? null)
        : computeRestockIso(restockPreset);

    setSaving(true);
    try {
      await onSave({
        brandId: brandId || brands[0]?.id || '',
        name: trimmedName,
        description: description.trim(),
        price: numericPrice,
        category: category.trim() || 'Mains',
        image,
        inStock,
        restockAt,
        channelPrices: cleanChannelPrices,
        modifiers,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save menu item.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="item-modal-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-xl rounded-2xl border border-line bg-surface p-6 shadow-pop my-auto"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="item-modal-title" className="text-lg font-bold text-ink">
              {editingItem ? 'Edit menu item' : 'Add menu item'}
            </h2>
            <p className="mt-1 text-sm text-muted">
              Changes save to your kitchen database and queue simulated sync across all four platforms.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted hover:text-ink hover:bg-subtle transition-colors"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-sm font-medium text-ink mb-1.5" htmlFor="item-name">
              Item name
            </label>
            <input
              id="item-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Charred Paneer Tikka Bowl"
              className="w-full rounded-xl border border-line bg-canvas px-3.5 py-2.5 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
              autoFocus
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-ink mb-1.5" htmlFor="item-price">
              Base price ({currency})
            </label>
            <input
              id="item-price"
              type="number"
              min="0"
              step="0.01"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="349"
              className="w-full rounded-xl border border-line bg-canvas px-3.5 py-2.5 text-sm tabular-nums text-ink placeholder:text-muted focus:border-accent focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-ink mb-1.5" htmlFor="item-category">
              Category
            </label>
            <select
              id="item-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-xl border border-line bg-canvas px-3.5 py-2.5 text-sm text-ink focus:border-accent focus:outline-none"
            >
              {MENU_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          {brands.length > 0 && (
            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-ink mb-1.5" htmlFor="item-brand">
                Kitchen brand
              </label>
              <select
                id="item-brand"
                value={brandId}
                onChange={(e) => setBrandId(e.target.value)}
                className="w-full rounded-xl border border-line bg-canvas px-3.5 py-2.5 text-sm text-ink focus:border-accent focus:outline-none"
              >
                {brands.map((brand) => (
                  <option key={brand.id} value={brand.id}>
                    {brand.name} — {brand.cuisine}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="sm:col-span-2">
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-sm font-medium text-ink" htmlFor="item-description">
                Description
              </label>
              {onOpenEnhance && editingItem && (
                <button
                  type="button"
                  onClick={() => onOpenEnhance({ name, category, description })}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:text-accent-hover transition-colors"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Enhance / translate
                </button>
              )}
            </div>
            <textarea
              id="item-description"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short, appetizing copy built for delivery apps."
              className="w-full rounded-xl border border-line bg-canvas px-3.5 py-2.5 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none resize-none"
            />
          </div>

          <div className="sm:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <span className="block text-sm font-medium text-ink">Menu icon or dish photo</span>
              {editingItem && (
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-canvas px-2.5 py-1 text-xs font-semibold text-ink hover:bg-subtle">
                  <Upload className="h-3.5 w-3.5" />
                  {uploadingPhoto ? 'Uploading…' : 'Upload photo'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => void handlePhotoUpload(e.target.files?.[0] ?? null)}
                  />
                </label>
              )}
            </div>
            {photoPreview && (
              <div className="mb-2 flex items-center gap-2 text-xs text-muted">
                <img
                  src={photoPreview}
                  alt="Dish preview"
                  className="h-12 w-12 rounded-lg object-cover border border-line"
                />
                <span>Uploaded photo active on cards &amp; QR menus.</span>
              </div>
            )}
            <div className="grid grid-cols-8 sm:grid-cols-12 gap-1.5">
              {EMOJI_CHOICES.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => setImage(emoji)}
                  className={cn(
                    'flex h-9 w-9 items-center justify-center rounded-lg border text-lg transition-colors',
                    image === emoji
                      ? 'border-accent bg-accent-soft scale-105'
                      : 'border-line bg-canvas hover:bg-subtle'
                  )}
                  aria-label={`Select icon ${emoji}`}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </div>

          {/* Stock & scheduled 86 auto-restore */}
          <div className="sm:col-span-2 rounded-xl border border-line bg-canvas px-4 py-3 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-semibold text-ink">
                  {inStock ? 'In stock & orderable' : '86 / Out of stock'}
                </p>
                <p className="text-xs text-muted">
                  Toggle off to pause this item across delivery storefronts.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={inStock}
                onClick={() => setInStock((prev) => !prev)}
                className={cn(
                  'relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors',
                  inStock ? 'bg-emerald-600' : 'bg-rose-500'
                )}
              >
                <span
                  className={cn(
                    'pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform',
                    inStock ? 'translate-x-5' : 'translate-x-0'
                  )}
                />
              </button>
            </div>

            {!inStock && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted">
                  <Clock className="h-3.5 w-3.5" /> Auto-restore timer
                </span>
                <select
                  value={restockPreset}
                  onChange={(e) => setRestockPreset(e.target.value)}
                  aria-label="Scheduled restock timer"
                  className="rounded-lg border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink focus:border-accent focus:outline-none"
                >
                  {editingItem?.restockAt && <option value="keep">Keep existing timer</option>}
                  <option value="manual">Manual only</option>
                  <option value="1h">Restore in 1 hour</option>
                  <option value="2h">Restore in 2 hours</option>
                  <option value="4h">Restore in 4 hours</option>
                  <option value="tomorrow">Tomorrow at 9:00 AM</option>
                </select>
              </div>
            )}
          </div>

          {/* Collapsible Channel Pricing & Modifiers */}
          <div className="sm:col-span-2">
            <button
              type="button"
              onClick={() => setShowAdvanced((prev) => !prev)}
              className="text-xs font-semibold text-accent hover:underline"
            >
              {showAdvanced
                ? 'Hide channel pricing & modifiers'
                : '+ Channel-specific pricing & modifiers'}
            </button>

            {showAdvanced && (
              <div className="mt-3 space-y-4 rounded-xl border border-line bg-canvas p-4">
                <div>
                  <p className="text-xs font-semibold text-ink mb-2">
                    Channel price overrides ({currency}) — leave blank to use base price
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {PLATFORM_ORDER.map((key) => (
                      <div key={key}>
                        <label
                          htmlFor={`cp-${key}`}
                          className="block text-[11px] font-medium text-muted mb-1"
                        >
                          {PLATFORM_META[key].label}
                        </label>
                        <input
                          id={`cp-${key}`}
                          type="number"
                          min="0"
                          step="0.01"
                          value={channelPrices[key] ?? ''}
                          placeholder={price || 'Base'}
                          onChange={(e) =>
                            setChannelPrices((prev) => ({ ...prev, [key]: e.target.value }))
                          }
                          className="w-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs tabular-nums text-ink focus:border-accent focus:outline-none"
                        />
                      </div>
                    ))}
                  </div>
                </div>

                <div className="border-t border-line pt-3">
                  <p className="text-xs font-semibold text-ink mb-2">Modifiers &amp; add-ons</p>
                  {modifiers.length > 0 && (
                    <ul className="space-y-1.5 mb-2.5">
                      {modifiers.map((mod, idx) => (
                        <li
                          key={`${mod.name}-${idx}`}
                          className="flex items-center justify-between rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs"
                        >
                          <span className="font-medium text-ink">{mod.name}</span>
                          <div className="flex items-center gap-2">
                            <span className="tabular-nums text-muted">
                              +{currency}
                              {mod.priceDelta}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setModifiers((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="text-muted hover:text-rose-600"
                              aria-label={`Remove modifier ${mod.name}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={newModName}
                      onChange={(e) => setNewModName(e.target.value)}
                      placeholder="e.g. Extra cheese"
                      className="flex-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                    />
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={newModDelta}
                      onChange={(e) => setNewModDelta(e.target.value)}
                      placeholder={`+${currency}40`}
                      className="w-24 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs tabular-nums text-ink focus:border-accent focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddModifier}
                      className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-subtle transition-colors"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="mt-6 flex items-center justify-end gap-2.5 border-t border-line pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-line bg-surface px-4 py-2 text-sm font-medium text-ink hover:bg-subtle transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-accent px-5 py-2 text-sm font-semibold text-white hover:bg-accent-hover transition-colors disabled:opacity-60"
          >
            {saving ? 'Saving…' : editingItem ? 'Save changes' : 'Add menu item'}
          </button>
        </div>
      </form>
    </div>
  );
}
