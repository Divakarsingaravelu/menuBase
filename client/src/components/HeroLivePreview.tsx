import { useState } from 'react';
import { CheckCircle2, RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';

interface DemoItem {
  id: string;
  emoji: string;
  name: string;
  category: string;
  price: string;
  inStock: boolean;
}

const INITIAL_DEMO: DemoItem[] = [
  { id: '1', emoji: '🍛', name: 'Charred Paneer Tikka Bowl', category: 'Bowls', price: '₹349', inStock: true },
  { id: '2', emoji: '🍔', name: 'Double Classic Smash', category: 'Burgers', price: '₹399', inStock: true },
  { id: '3', emoji: '🥘', name: 'Smoked Jackfruit Biryani', category: 'Mains', price: '₹329', inStock: false },
];

const CHANNELS = ['Swiggy', 'Zomato', 'Uber Eats', 'DoorDash'];

export function HeroLivePreview() {
  const [items, setItems] = useState<DemoItem[]>(INITIAL_DEMO);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [lastEvent, setLastEvent] = useState('Click any stock pill to see instant channel sync.');

  const toggleItem = (id: string) => {
    setSyncingId(id);
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const next = !item.inStock;
        setLastEvent(
          `${item.name} marked ${next ? 'in stock' : '86 / out'} across 4 simulated channels.`
        );
        return { ...item, inStock: next };
      })
    );
    window.setTimeout(() => setSyncingId(null), 450);
  };

  const inStockCount = items.filter((i) => i.inStock).length;

  return (
    <div className="rounded-2xl border border-line bg-surface shadow-pop overflow-hidden">
      <div className="flex items-center justify-between border-b border-line bg-subtle/70 px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
          <span className="text-xs font-bold text-ink">Diva&apos;s Kitchen</span>
        </div>
        <span className="text-xs font-medium text-muted tabular-nums">
          {inStockCount}/{items.length} live
        </span>
      </div>

      <div className="p-4 space-y-2.5">
        {items.map((item) => (
          <div
            key={item.id}
            className={cn(
              'rounded-xl border p-3 transition-colors',
              item.inStock ? 'border-line bg-canvas' : 'border-rose-500/35 bg-rose-500/[0.04]'
            )}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-xl">
                  {item.emoji}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-ink truncate">{item.name}</p>
                  <p className="text-xs text-muted tabular-nums">
                    {item.category} • {item.price}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => toggleItem(item.id)}
                className={cn(
                  'shrink-0 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors',
                  item.inStock
                    ? 'bg-emerald-600/12 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-600/20'
                    : 'bg-rose-600 text-white hover:bg-rose-700'
                )}
              >
                {syncingId === item.id ? (
                  <RefreshCw className="h-3 w-3 animate-spin" />
                ) : (
                  <span
                    className={cn(
                      'h-1.5 w-1.5 rounded-full',
                      item.inStock ? 'bg-emerald-500' : 'bg-white'
                    )}
                  />
                )}
                {item.inStock ? 'In stock' : '86 / Out'}
              </button>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              {CHANNELS.map((channel) => (
                <span
                  key={channel}
                  className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2 py-0.5 text-[11px] font-medium text-muted"
                >
                  <CheckCircle2
                    className={cn(
                      'h-3 w-3',
                      syncingId === item.id ? 'text-amber-500' : 'text-emerald-500'
                    )}
                  />
                  {channel}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="border-t border-line bg-subtle/40 px-4 py-2.5 text-xs text-muted">
        {lastEvent}
      </div>
    </div>
  );
}
