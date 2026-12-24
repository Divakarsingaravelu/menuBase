import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Clock, Search, UtensilsCrossed } from 'lucide-react';
import { ThemeToggle } from '@/components/ThemeToggle';
import { cn, formatPrice } from '@/lib/utils';

interface PublicBrand {
  name: string;
  slug: string;
  cuisine: string;
  prepTimeMins: number;
  colorAccent: string;
  kitchenName: string;
  currency: string;
}

interface PublicItem {
  id: string;
  name: string;
  description: string;
  price: number;
  category: string;
  image: string;
  imageUrl: string | null;
  available: boolean;
  inStock: boolean;
  daypartWindow: string | null;
  modifiers: Array<{ name: string; priceDelta: number }>;
}

export function PublicMenuPage() {
  const { slug = '' } = useParams();
  const [brand, setBrand] = useState<PublicBrand | null>(null);
  const [items, setItems] = useState<PublicItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');

  useEffect(() => {
    setLoading(true);
    setError('');
    fetch(`/api/public/menus/${encodeURIComponent(slug)}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data?.error || 'Menu not found.');
        setBrand(data.brand);
        setItems(data.items);
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load menu.'))
      .finally(() => setLoading(false));
  }, [slug]);

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(items.map((i) => i.category)))],
    [items]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (category !== 'All' && item.category !== category) return false;
      if (q && !item.name.toLowerCase().includes(q) && !item.description.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [items, search, category]);

  if (loading) {
    return (
      <div className="min-h-screen bg-canvas text-muted flex items-center justify-center text-sm">
        Loading digital menu…
      </div>
    );
  }

  if (error || !brand) {
    return (
      <div className="min-h-screen bg-canvas text-ink flex flex-col items-center justify-center p-6 text-center gap-3">
        <UtensilsCrossed className="h-10 w-10 text-muted" />
        <h1 className="text-xl font-bold">Menu unavailable</h1>
        <p className="text-sm text-muted max-w-sm">{error || 'This QR menu link is not active.'}</p>
        <Link to="/" className="text-sm font-semibold text-accent hover:underline">
          Back to MenuBase
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="sticky top-0 z-20 border-b border-line bg-surface/95 backdrop-blur-md">
        <div className="mx-auto max-w-3xl px-4 py-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span
                className="h-3 w-3 rounded-full shrink-0"
                style={{ backgroundColor: brand.colorAccent }}
              />
              <h1 className="font-display text-lg font-extrabold truncate">{brand.name}</h1>
            </div>
            <p className="text-xs text-muted flex items-center gap-2 mt-0.5">
              <span>{brand.kitchenName}</span>
              <span>•</span>
              <span>{brand.cuisine}</span>
              <span>•</span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3" /> {brand.prepTimeMins} min
              </span>
            </p>
          </div>
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-5 space-y-5">
        <div className="relative">
          <Search className="h-4 w-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search dishes…"
            className="w-full rounded-xl border border-line bg-surface pl-10 pr-4 py-2.5 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
          />
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={cn(
                'shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors',
                category === cat
                  ? 'border-accent bg-accent text-white'
                  : 'border-line bg-surface text-muted hover:text-ink'
              )}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="space-y-3">
          {filtered.map((item) => (
            <article
              key={item.id}
              className={cn(
                'flex items-start gap-4 rounded-2xl border bg-surface p-4 shadow-card',
                item.available ? 'border-line' : 'border-line opacity-60'
              )}
            >
              {item.imageUrl ? (
                <img
                  src={item.imageUrl}
                  alt={item.name}
                  className="h-20 w-20 rounded-xl object-cover shrink-0 border border-line"
                />
              ) : (
                <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-line bg-subtle text-3xl">
                  {item.image}
                </div>
              )}

              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-bold text-ink leading-snug">{item.name}</h2>
                  <span className="font-bold tabular-nums text-ink shrink-0">
                    {formatPrice(item.price, brand.currency)}
                  </span>
                </div>
                {item.description && (
                  <p className="mt-1 text-xs leading-relaxed text-muted">{item.description}</p>
                )}
                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="rounded-md bg-subtle px-2 py-0.5 text-muted font-medium">
                    {item.category}
                  </span>
                  {!item.inStock && (
                    <span className="rounded-md bg-rose-500/15 px-2 py-0.5 text-rose-600 dark:text-rose-400 font-semibold">
                      Currently sold out
                    </span>
                  )}
                  {item.inStock && !item.available && item.daypartWindow && (
                    <span className="rounded-md bg-amber-500/15 px-2 py-0.5 text-amber-700 dark:text-amber-300 font-semibold">
                      Served {item.daypartWindow}
                    </span>
                  )}
                  {item.modifiers.map((mod) => (
                    <span
                      key={mod.name}
                      className="rounded-md border border-line bg-canvas px-2 py-0.5 text-muted"
                    >
                      + {mod.name} ({formatPrice(mod.priceDelta, brand.currency)})
                    </span>
                  ))}
                </div>
              </div>
            </article>
          ))}
        </div>

        <footer className="pt-6 pb-8 text-center text-xs text-muted">
          Digital QR menu powered by{' '}
          <Link to="/" className="font-semibold text-accent hover:underline">
            MenuBase
          </Link>
        </footer>
      </main>
    </div>
  );
}
