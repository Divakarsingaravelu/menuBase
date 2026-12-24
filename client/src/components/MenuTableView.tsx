import { Edit3, Sparkles, Trash2 } from 'lucide-react';
import { PLATFORM_META, PLATFORM_ORDER, type Brand, type MenuItem } from '@/types';
import { cn, formatPrice } from '@/lib/utils';

interface MenuTableViewProps {
  items: MenuItem[];
  brandMap: Map<string, Brand>;
  currency: string;
  onToggleStock: (id: string, nextInStock: boolean) => void;
  onEdit: (item: MenuItem) => void;
  onDelete: (item: MenuItem) => void;
  onEnhance: (item: MenuItem) => void;
}

export function MenuTableView({
  items,
  brandMap,
  currency,
  onToggleStock,
  onEdit,
  onDelete,
  onEnhance,
}: MenuTableViewProps) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-line bg-surface shadow-card">
      <table className="w-full text-left border-collapse min-w-[760px]">
        <thead>
          <tr className="border-b border-line bg-subtle/60 text-xs font-semibold text-muted">
            <th className="py-3 pl-4 pr-3">Item</th>
            <th className="py-3 px-3">Category</th>
            <th className="py-3 px-3 text-right">Price</th>
            <th className="py-3 px-3">Stock</th>
            {PLATFORM_ORDER.map((key) => (
              <th key={key} className="py-3 px-2.5 text-center">
                {PLATFORM_META[key].short}
              </th>
            ))}
            <th className="py-3 pl-3 pr-4 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line text-sm">
          {items.map((item) => {
            const brand = brandMap.get(item.brandId);
            return (
              <tr
                key={item.id}
                className={cn(
                  'hover:bg-subtle/40 transition-colors',
                  !item.inStock && 'bg-rose-500/[0.03]'
                )}
              >
                <td className="py-3 pl-4 pr-3">
                  <div className="flex items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas text-lg">
                      {item.image}
                    </span>
                    <div className="min-w-0">
                      <p className="font-semibold text-ink truncate max-w-[220px]">{item.name}</p>
                      {brand && <p className="text-xs text-muted truncate">{brand.name}</p>}
                    </div>
                  </div>
                </td>
                <td className="py-3 px-3 text-muted">{item.category}</td>
                <td className="py-3 px-3 text-right font-semibold tabular-nums text-ink">
                  {formatPrice(item.price, currency)}
                </td>
                <td className="py-3 px-3">
                  <button
                    type="button"
                    onClick={() => onToggleStock(item.id, !item.inStock)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold transition-colors',
                      item.inStock
                        ? 'bg-emerald-600/12 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-600/20'
                        : 'bg-rose-600 text-white hover:bg-rose-700'
                    )}
                  >
                    <span
                      className={cn(
                        'h-1.5 w-1.5 rounded-full',
                        item.inStock ? 'bg-emerald-500' : 'bg-white'
                      )}
                    />
                    {item.inStock ? 'In stock' : '86 / Out'}
                  </button>
                </td>
                {PLATFORM_ORDER.map((key) => {
                  const st = item.platforms[key];
                  return (
                    <td key={key} className="py-3 px-2.5 text-center">
                      <span
                        title={`${PLATFORM_META[key].label}: ${st.status}`}
                        className={cn(
                          'inline-block h-2.5 w-2.5 rounded-full',
                          st.status === 'synced' && 'bg-emerald-500',
                          st.status === 'pending' && 'bg-amber-500',
                          st.status === 'failed' && 'bg-rose-500'
                        )}
                      />
                    </td>
                  );
                })}
                <td className="py-3 pl-3 pr-4">
                  <div className="flex items-center justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => onEnhance(item)}
                      className="p-1.5 rounded-lg text-muted hover:text-accent hover:bg-accent-soft transition-colors"
                      title="Enhance description"
                    >
                      <Sparkles className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onEdit(item)}
                      className="p-1.5 rounded-lg text-muted hover:text-ink hover:bg-subtle transition-colors"
                      title="Edit"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(item)}
                      className="p-1.5 rounded-lg text-muted hover:text-rose-600 hover:bg-rose-500/10 transition-colors"
                      title="Delete"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
