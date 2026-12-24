import { Clock, Edit3, Layers, Sparkles, Tag, Trash2 } from 'lucide-react';
import { PLATFORM_META, PLATFORM_ORDER, type Brand, type MenuItem } from '@/types';
import { cn, formatPrice } from '@/lib/utils';

interface MenuItemCardProps {
  item: MenuItem;
  brand?: Brand;
  currency: string;
  selected?: boolean;
  onToggleSelect?: (id: string) => void;
  onToggleStock: (id: string, nextInStock: boolean) => void;
  onEdit: (item: MenuItem) => void;
  onDelete: (item: MenuItem) => void;
  onEnhance: (item: MenuItem) => void;
}

export function MenuItemCard({
  item,
  brand,
  currency,
  selected = false,
  onToggleSelect,
  onToggleStock,
  onEdit,
  onDelete,
  onEnhance,
}: MenuItemCardProps) {
  return (
    <article
      className={cn(
        'group rounded-2xl border bg-surface p-4 shadow-card transition-colors flex flex-col justify-between gap-4',
        selected
          ? 'border-accent ring-1 ring-accent/40'
          : item.inStock
            ? 'border-line'
            : 'border-rose-500/35 bg-rose-500/[0.02]'
      )}
    >
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            {onToggleSelect && (
              <input
                type="checkbox"
                checked={selected}
                onChange={() => onToggleSelect(item.id)}
                aria-label={`Select ${item.name}`}
                className="mt-4 h-4 w-4 shrink-0 rounded border-line accent-accent cursor-pointer"
              />
            )}
            {item.imageUrl ? (
              <img
                src={item.imageUrl}
                alt={item.name}
                className="h-12 w-12 shrink-0 rounded-xl border border-line object-cover"
              />
            ) : (
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-line bg-subtle text-2xl">
                {item.image}
              </div>
            )}
            <div className="min-w-0">
              <h3 className="text-[15px] font-bold text-ink leading-snug line-clamp-2">
                {item.name}
              </h3>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                <span>{item.category}</span>
                {brand && (
                  <>
                    <span className="text-line">•</span>
                    <span className="inline-flex items-center gap-1">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: brand.colorAccent }}
                      />
                      {brand.name}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <span className="shrink-0 text-base font-bold tabular-nums text-ink">
            {formatPrice(item.price, currency)}
          </span>
        </div>

        <p className="text-sm leading-relaxed text-muted line-clamp-2 min-h-[2.65rem]">
          {item.description || 'No description added yet. Use Enhance to generate menu copy.'}
        </p>

        {((item.modifiers?.length ?? 0) > 0 ||
          Object.keys(item.channelPrices ?? {}).length > 0 ||
          (!item.inStock && item.restockAt)) && (
          <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
            {Object.keys(item.channelPrices ?? {}).length > 0 && (
              <span className="inline-flex items-center gap-1 rounded-md bg-subtle px-2 py-0.5 text-ink/80">
                <Tag className="h-3 w-3 text-accent" />
                {Object.keys(item.channelPrices ?? {}).length} channel price
                {Object.keys(item.channelPrices ?? {}).length === 1 ? '' : 's'}
              </span>
            )}
            {(item.modifiers?.length ?? 0) > 0 && (
              <span className="inline-flex items-center gap-1 rounded-md bg-subtle px-2 py-0.5 text-ink/80">
                <Layers className="h-3 w-3 text-accent" />
                {item.modifiers!.length} add-on{item.modifiers!.length === 1 ? '' : 's'}
              </span>
            )}
            {!item.inStock && item.restockAt && (
              <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 px-2 py-0.5 text-amber-700 dark:text-amber-300">
                <Clock className="h-3 w-3" />
                Auto-on{' '}
                {new Date(item.restockAt).toLocaleTimeString('en-IN', {
                  hour: 'numeric',
                  minute: '2-digit',
                })}
              </span>
            )}
          </div>
        )}

        {/* Platform delivery sync pills */}
        <div className="grid grid-cols-2 gap-1.5">
          {PLATFORM_ORDER.map((key) => {
            const st = item.platforms[key];
            const meta = PLATFORM_META[key];
            return (
              <div
                key={key}
                title={st.lastError || `${meta.label}: ${st.status}`}
                className="flex items-center justify-between rounded-lg border border-line/80 bg-canvas px-2.5 py-1.5 text-xs"
              >
                <span className="font-medium text-ink/90 truncate">{meta.label}</span>
                <span
                  className={cn(
                    'inline-flex items-center gap-1 font-semibold capitalize text-[11px]',
                    st.status === 'synced' && 'text-emerald-700 dark:text-emerald-400',
                    st.status === 'pending' && 'text-amber-600 dark:text-amber-400',
                    st.status === 'failed' && 'text-rose-600 dark:text-rose-400'
                  )}
                >
                  <span
                    className={cn(
                      'h-1.5 w-1.5 rounded-full',
                      st.status === 'synced' && 'bg-emerald-500',
                      st.status === 'pending' && 'bg-amber-500',
                      st.status === 'failed' && 'bg-rose-500'
                    )}
                  />
                  {st.status}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Action footer */}
      <div className="flex items-center justify-between gap-2 border-t border-line pt-3">
        <button
          type="button"
          onClick={() => onToggleStock(item.id, !item.inStock)}
          className={cn(
            'inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors',
            item.inStock
              ? 'bg-emerald-600/12 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-600/20'
              : 'bg-rose-600 text-white hover:bg-rose-700'
          )}
          aria-pressed={!item.inStock}
        >
          <span
            className={cn(
              'h-2 w-2 rounded-full',
              item.inStock ? 'bg-emerald-500' : 'bg-white'
            )}
          />
          {item.inStock ? 'In stock' : '86 / Out'}
        </button>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onEnhance(item)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:text-accent hover:bg-accent-soft transition-colors"
            title="Enhance description"
            aria-label={`Enhance description for ${item.name}`}
          >
            <Sparkles className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onEdit(item)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:text-ink hover:bg-subtle transition-colors"
            title="Edit item"
            aria-label={`Edit ${item.name}`}
          >
            <Edit3 className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(item)}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted hover:text-rose-600 hover:bg-rose-500/10 transition-colors"
            title="Delete item"
            aria-label={`Delete ${item.name}`}
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>
    </article>
  );
}
