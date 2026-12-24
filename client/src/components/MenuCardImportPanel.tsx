import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  Loader2,
  Send,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useToastStore } from '@/store/useToastStore';
import { cn } from '@/lib/utils';
import type {
  DietaryTag,
  MenuCardAnalyzeResponse,
  MenuImportStatusResponse,
  ParsedMenuItem,
  ParsedMenuValidationIssue,
  StockStatus,
  SyncReadyMenuItem,
} from '@/types';

const SAMPLE_MENU_TEXT = `STARTERS
Crispy Corn Pepper Salt (V) ............ ₹219
Chicken 65 Bites (NV) .................. ₹279
Missing Price Starter .................. TBD

MAINS
Smoked Dal Makhani Bowl (V) ............ ₹299
[Out of Stock] Mutton Rogan Josh (NV) .. ₹419
₹199

DRINKS
Kokum Chilli Sparkler (Vegan) .......... ₹129
Badam Cold Coffee (V) .................. -150`;

interface MenuCardImportPanelProps {
  activeBrandId?: string;
  activeBrandName: string;
  currency: string;
  onCommitted: () => Promise<void>;
}

const DIET_BADGE: Record<DietaryTag, { label: string; cls: string }> = {
  veg: { label: 'Veg', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300' },
  vegan: { label: 'Vegan', cls: 'bg-teal-500/15 text-teal-700 dark:text-teal-300' },
  non_veg: { label: 'Non-Veg', cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300' },
  egg: { label: 'Egg', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
  unknown: { label: 'Unspecified', cls: 'bg-slate-500/15 text-slate-600 dark:text-slate-300' },
};

function revalidateItem(item: ParsedMenuItem): ParsedMenuItem {
  const issues: ParsedMenuValidationIssue[] = [];
  const trimmedName = item.item_name.trim();
  if (!trimmedName || trimmedName.length < 2) {
    issues.push({ field: 'item_name', message: 'Missing or invalid item name.' });
  }
  if (item.price === null || !Number.isFinite(item.price)) {
    issues.push({ field: 'price', message: 'Missing or non-numeric price.' });
  } else if (item.price <= 0) {
    issues.push({ field: 'price', message: `Invalid price (${item.price}): must be > 0.` });
  } else if (item.price > 100000) {
    issues.push({ field: 'price', message: 'Price exceeds 100,000.' });
  }
  return {
    ...item,
    item_name: item.item_name,
    category: item.category || 'Mains',
    valid: issues.length === 0,
    issues,
  };
}

export function MenuCardImportPanel({
  activeBrandId,
  activeBrandName,
  currency,
  onCommitted,
}: MenuCardImportPanelProps) {
  const [status, setStatus] = useState<MenuImportStatusResponse | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [rawText, setRawText] = useState('');
  const [showRawInput, setShowRawInput] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<MenuCardAnalyzeResponse | null>(null);
  const [editableItems, setEditableItems] = useState<ParsedMenuItem[]>([]);

  const pushToast = useToastStore((s) => s.push);

  useEffect(() => {
    apiRequest<MenuImportStatusResponse>('/api/menu-import/status')
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);

  const syncPayload: SyncReadyMenuItem[] = editableItems
    .filter((item) => item.valid && item.price !== null)
    .map((item) => ({
      item_name: item.item_name.trim(),
      price: item.price as number,
      category: item.category.trim() || 'Mains',
      dietary_tag: item.dietary_tag,
      stock_status: item.stock_status,
    }));

  const validCount = syncPayload.length;
  const invalidCount = editableItems.length - validCount;

  const updateRow = (rowIndex: number, patch: Partial<ParsedMenuItem>) => {
    setEditableItems((prev) =>
      prev.map((item) =>
        item.row_index === rowIndex ? revalidateItem({ ...item, ...patch }) : item
      )
    );
  };

  const removeRow = (rowIndex: number) => {
    setEditableItems((prev) => prev.filter((item) => item.row_index !== rowIndex));
  };

  const handleAnalyze = async (overrideText?: string) => {
    setError('');
    setAnalyzing(true);
    try {
      let response: MenuCardAnalyzeResponse;

      if (typeof overrideText === 'string' && overrideText.trim()) {
        response = await apiRequest<MenuCardAnalyzeResponse>('/api/menu-import/analyze', {
          method: 'POST',
          body: JSON.stringify({ rawText: overrideText }),
        });
      } else if (selectedFile) {
        const formData = new FormData();
        formData.append('file', selectedFile);
        response = await apiRequest<MenuCardAnalyzeResponse>('/api/menu-import/analyze', {
          method: 'POST',
          body: formData,
        });
      } else if (rawText.trim()) {
        response = await apiRequest<MenuCardAnalyzeResponse>('/api/menu-import/analyze', {
          method: 'POST',
          body: JSON.stringify({ rawText }),
        });
      } else {
        setError('Upload a PDF or photo menu card, or paste raw menu text.');
        setAnalyzing(false);
        return;
      }

      setResult(response);
      setEditableItems(response.items.map(revalidateItem));
      pushToast(
        `Extracted ${response.summary.valid_count} valid item${response.summary.valid_count === 1 ? '' : 's'} (${response.summary.invalid_count} flagged — edit inline to fix).`,
        response.summary.invalid_count > 0 ? 'info' : 'success'
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to analyze menu card.';
      setError(msg);
      pushToast(msg, 'error');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleCopyJson = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(syncPayload, null, 2));
      setCopied(true);
      pushToast('Delivery-app sync JSON copied.', 'success');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      pushToast('Unable to copy to clipboard.', 'error');
    }
  };

  const handleCommit = async () => {
    if (syncPayload.length === 0) return;
    setCommitting(true);
    try {
      const res = await apiRequest<{ importedCount: number }>('/api/menu-import/commit', {
        method: 'POST',
        body: JSON.stringify({
          brandId: activeBrandId,
          items: syncPayload,
        }),
      });
      await onCommitted();
      pushToast(
        `Imported ${res.importedCount} validated items to ${activeBrandName} and queued channel sync.`,
        'success'
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to sync imported items.', 'error');
    } finally {
      setCommitting(false);
    }
  };

  const syncJsonString = JSON.stringify(syncPayload, null, 2);

  return (
    <div className="space-y-6">
      {/* Minimal Upload Card */}
      <div className="rounded-2xl border border-line bg-surface p-6 shadow-card space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-ink">Scan menu card (PDF / photo)</h2>
              {status && (
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                    status.configured
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  )}
                >
                  <Sparkles className="h-3 w-3" />
                  {status.configured
                    ? `Azure ${status.modelId} (${status.apiVersion})`
                    : `Local fallback · ${status.modelId} ready`}
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-muted">
              Extracts printed menus using Azure AI Document Intelligence{' '}
              <code className="text-xs font-mono text-ink">prebuilt-layout</code>. Edit flagged rows
              inline to include 100% of your card in the sync JSON.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowRawInput((prev) => !prev)}
            className="text-xs font-semibold text-accent hover:underline"
          >
            {showRawInput ? 'Hide raw text input' : 'Or paste raw menu text'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 items-center">
          <label className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-line bg-canvas px-4 py-3.5 cursor-pointer hover:border-accent transition-colors">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
                <Upload className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink truncate">
                  {selectedFile ? selectedFile.name : 'Choose PDF, PNG, JPEG, TIFF, BMP, or HEIF'}
                </p>
                <p className="text-xs text-muted">
                  {selectedFile
                    ? `${Math.max(1, Math.round(selectedFile.size / 1024))} KB selected`
                    : `Max ${status?.tier === 'F0' ? '4' : '10'} MB · v4.0 prebuilt-layout`}
                </p>
              </div>
            </div>
            <span className="shrink-0 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink">
              Browse
            </span>
            <input
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.bmp,.tif,.tiff,.heif,.heic,.txt,application/pdf,image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                setSelectedFile(file);
                setError('');
              }}
            />
          </label>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={analyzing || (!selectedFile && !rawText.trim())}
              onClick={() => void handleAnalyze()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-accent px-5 py-3.5 text-sm font-semibold text-white hover:bg-accent-hover transition-colors disabled:opacity-50"
            >
              {analyzing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Extracting…
                </>
              ) : (
                <>
                  <FileText className="h-4 w-4" />
                  Extract JSON
                </>
              )}
            </button>
            <button
              type="button"
              disabled={analyzing}
              onClick={() => {
                setShowRawInput(true);
                setRawText(SAMPLE_MENU_TEXT);
                void handleAnalyze(SAMPLE_MENU_TEXT);
              }}
              className="rounded-xl border border-line bg-canvas px-4 py-3.5 text-xs font-semibold text-ink hover:bg-subtle transition-colors disabled:opacity-50"
            >
              Try sample
            </button>
          </div>
        </div>

        {showRawInput && (
          <div>
            <label htmlFor="ocr-raw-text" className="block text-xs font-semibold text-muted mb-1.5">
              Raw menu text (optional — bypasses file upload)
            </label>
            <textarea
              id="ocr-raw-text"
              rows={5}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="Paste printed menu text (headings, dishes, ₹ prices, Veg/Non-Veg, Out of Stock)…"
              className="w-full rounded-xl border border-line bg-canvas px-3.5 py-2.5 font-mono text-xs text-ink focus:border-accent focus:outline-none"
            />
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}
      </div>

      {/* Results: Inline-Editable Validation Table + Ready-to-Sync JSON Preview */}
      {result && (
        <div className="space-y-4">
          {result.warnings.map((warning, idx) => (
            <div
              key={idx}
              className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-200"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{warning}</span>
            </div>
          ))}

          <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
            <div className="xl:col-span-3 rounded-2xl border border-line bg-surface p-5 shadow-card space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-ink">
                    Extracted &amp; editable items
                  </h3>
                  <p className="text-xs text-muted">
                    {validCount} valid · {invalidCount} flagged — edit any cell inline to
                    re-validate instantly
                    {result.request_id ? ` · request ${result.request_id}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={committing || validCount === 0}
                  onClick={() => void handleCommit()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-white hover:bg-accent-hover transition-colors disabled:opacity-50"
                >
                  {committing ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  Sync {validCount} valid to {activeBrandName}
                </button>
              </div>

              <div className="overflow-x-auto rounded-xl border border-line">
                <table className="w-full text-left text-xs border-collapse">
                  <thead className="bg-subtle/60 text-muted uppercase tracking-wider text-[10px]">
                    <tr>
                      <th className="py-2 px-2.5">item_name</th>
                      <th className="py-2 px-2.5 w-24">price ({currency})</th>
                      <th className="py-2 px-2.5 w-28">category</th>
                      <th className="py-2 px-2.5 w-24">dietary_tag</th>
                      <th className="py-2 px-2.5 w-28">stock_status</th>
                      <th className="py-2 px-2.5">Status</th>
                      <th className="py-2 px-2 w-8" aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {editableItems.map((item) => {
                      const nameInvalid = item.issues.some((i) => i.field === 'item_name');
                      const priceInvalid = item.issues.some((i) => i.field === 'price');
                      return (
                        <tr
                          key={item.row_index}
                          className={cn(!item.valid && 'bg-rose-500/5')}
                        >
                          <td className="py-2 px-2.5">
                            <input
                              type="text"
                              value={item.item_name}
                              aria-label={`Item name row ${item.row_index}`}
                              placeholder="Dish name…"
                              onChange={(e) =>
                                updateRow(item.row_index, { item_name: e.target.value })
                              }
                              className={cn(
                                'w-full min-w-[130px] rounded-lg border bg-canvas px-2 py-1 text-xs text-ink focus:outline-none focus:border-accent',
                                nameInvalid ? 'border-rose-500/70' : 'border-line'
                              )}
                            />
                          </td>
                          <td className="py-2 px-2.5">
                            <input
                              type="number"
                              step="0.01"
                              value={item.price ?? ''}
                              aria-label={`Price row ${item.row_index}`}
                              placeholder="0"
                              onChange={(e) => {
                                const raw = e.target.value;
                                updateRow(item.row_index, {
                                  price: raw === '' ? null : Number(raw),
                                });
                              }}
                              className={cn(
                                'w-full rounded-lg border bg-canvas px-2 py-1 text-xs text-right tabular-nums text-ink focus:outline-none focus:border-accent',
                                priceInvalid ? 'border-rose-500/70' : 'border-line'
                              )}
                            />
                          </td>
                          <td className="py-2 px-2.5">
                            <input
                              type="text"
                              value={item.category}
                              aria-label={`Category row ${item.row_index}`}
                              onChange={(e) =>
                                updateRow(item.row_index, { category: e.target.value })
                              }
                              className="w-full rounded-lg border border-line bg-canvas px-2 py-1 text-xs text-ink focus:outline-none focus:border-accent"
                            />
                          </td>
                          <td className="py-2 px-2.5">
                            <select
                              value={item.dietary_tag}
                              aria-label={`Dietary tag row ${item.row_index}`}
                              onChange={(e) =>
                                updateRow(item.row_index, {
                                  dietary_tag: e.target.value as DietaryTag,
                                })
                              }
                              className={cn(
                                'w-full rounded-lg border border-line bg-canvas px-1.5 py-1 text-[11px] font-semibold focus:outline-none focus:border-accent',
                                DIET_BADGE[item.dietary_tag].cls
                              )}
                            >
                              <option value="veg">Veg</option>
                              <option value="non_veg">Non-Veg</option>
                              <option value="vegan">Vegan</option>
                              <option value="egg">Egg</option>
                              <option value="unknown">Unknown</option>
                            </select>
                          </td>
                          <td className="py-2 px-2.5">
                            <select
                              value={item.stock_status}
                              aria-label={`Stock status row ${item.row_index}`}
                              onChange={(e) =>
                                updateRow(item.row_index, {
                                  stock_status: e.target.value as StockStatus,
                                })
                              }
                              className="w-full rounded-lg border border-line bg-canvas px-1.5 py-1 text-[11px] text-ink focus:outline-none focus:border-accent"
                            >
                              <option value="in_stock">in_stock</option>
                              <option value="out_of_stock">out_of_stock</option>
                            </select>
                          </td>
                          <td className="py-2 px-2.5 whitespace-nowrap">
                            {item.valid ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                                <CheckCircle2 className="h-3.5 w-3.5" /> Ready
                              </span>
                            ) : (
                              <span
                                title={item.issues.map((i) => i.message).join(' ')}
                                className="text-rose-600 dark:text-rose-400 font-medium text-[11px]"
                              >
                                {item.issues[0]?.message}
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-2">
                            <button
                              type="button"
                              onClick={() => removeRow(item.row_index)}
                              className="rounded-md p-1 text-muted hover:text-rose-600 hover:bg-rose-500/10 transition-colors"
                              aria-label={`Remove row ${item.row_index}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Clean JSON preview ready for delivery-app sync */}
            <div className="xl:col-span-2 rounded-2xl border border-line bg-surface p-5 shadow-card flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-ink">Delivery-app sync JSON</h3>
                  <p className="text-xs text-muted">
                    Only validated items ({validCount}) included · updates live
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyJson()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-subtle transition-colors"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copied ? 'Copied' : 'Copy JSON'}
                </button>
              </div>
              <pre
                aria-label="Structured menu JSON preview"
                className="flex-1 max-h-96 overflow-auto rounded-xl border border-line bg-canvas p-3.5 font-mono text-[11px] leading-relaxed text-ink"
              >
                {syncJsonString}
              </pre>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
