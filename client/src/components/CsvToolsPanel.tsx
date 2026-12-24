import { useState } from 'react';
import { Download, FileSpreadsheet, Upload } from 'lucide-react';
import { parseCsvLine, formatPrice } from '@/lib/utils';

const SAMPLE_CSV = `name,description,price,category,image,in_stock
Tandoori Chaap Wrap,"Charred soya chaap rolled in flaky paratha with mint slaw.",269,Mains,🌯,true
Peri Peri Wedges,"Crisp potato wedges dusted with smoky chili seasoning.",169,Sides,🍟,true
Masala Lemonade,"Fresh lime, black salt, and roasted cumin fizz.",119,Drinks,🥤,true`;

interface ParsedRow {
  name: string;
  description: string;
  price: number;
  category: string;
  image: string;
  inStock: boolean;
}

interface CsvToolsPanelProps {
  activeBrandName: string;
  currency: string;
  itemCount: number;
  onExportCsv: () => Promise<void>;
  onImportItems: (rows: ParsedRow[]) => Promise<number>;
}

export function CsvToolsPanel({
  activeBrandName,
  currency,
  itemCount,
  onExportCsv,
  onImportItems,
}: CsvToolsPanelProps) {
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [parseError, setParseError] = useState('');

  const parsedPreview = (() => {
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) return [];

    const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
    const idx = (names: string[]) => headers.findIndex((h) => names.includes(h));
    const nameIdx = idx(['name', 'item', 'title']);
    const descIdx = idx(['description', 'desc']);
    const priceIdx = idx(['price', 'amount']);
    const catIdx = idx(['category', 'group']);
    const imgIdx = idx(['image', 'icon', 'emoji']);
    const stockIdx = idx(['in_stock', 'instock', 'available']);

    if (nameIdx === -1 || priceIdx === -1) return [];

    const rows: ParsedRow[] = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = parseCsvLine(lines[i]);
      const name = cols[nameIdx]?.trim();
      const price = Number(cols[priceIdx]);
      if (!name || !Number.isFinite(price) || price < 0) continue;

      const rawStock = (cols[stockIdx] ?? 'true').toLowerCase();
      rows.push({
        name,
        description: cols[descIdx]?.trim() || '',
        price,
        category: cols[catIdx]?.trim() || 'Mains',
        image: cols[imgIdx]?.trim() || '🍽️',
        inStock: !['false', '0', 'no', '86', 'out'].includes(rawStock),
      });
    }
    return rows;
  })();

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCsvText(String(reader.result || ''));
      setParseError('');
    };
    reader.readAsText(file);
  };

  const handleImport = async () => {
    if (parsedPreview.length === 0) {
      setParseError('Include a header row with at least "name" and "price" columns.');
      return;
    }
    setParseError('');
    setImporting(true);
    try {
      await onImportItems(parsedPreview);
    } finally {
      setImporting(false);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      await onExportCsv();
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      <div className="lg:col-span-2 space-y-4 rounded-2xl border border-line bg-surface p-5 shadow-card">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-ink">Bulk CSV import</h2>
            <p className="text-sm text-muted">
              Upload a CSV or edit rows below to import straight into{' '}
              <span className="font-semibold text-ink">{activeBrandName}</span>.
            </p>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-line bg-canvas px-3.5 py-2 text-xs font-semibold text-ink hover:bg-subtle transition-colors">
            <Upload className="h-3.5 w-3.5" />
            Choose CSV file
            <input type="file" accept=".csv,text/csv" className="hidden" onChange={handleFileUpload} />
          </label>
        </div>

        <textarea
          rows={6}
          value={csvText}
          onChange={(e) => {
            setCsvText(e.target.value);
            setParseError('');
          }}
          className="w-full rounded-xl border border-line bg-canvas px-3.5 py-3 text-xs leading-relaxed text-ink focus:border-accent focus:outline-none"
          aria-label="CSV input data"
        />

        {parseError && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
            {parseError}
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted">
              Live preview ({parsedPreview.length} valid row{parsedPreview.length === 1 ? '' : 's'})
            </span>
            <button
              type="button"
              onClick={handleImport}
              disabled={importing || parsedPreview.length === 0}
              className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover transition-colors disabled:opacity-50"
            >
              {importing ? 'Importing…' : `Import ${parsedPreview.length} item${parsedPreview.length === 1 ? '' : 's'}`}
            </button>
          </div>

          {parsedPreview.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-line">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-subtle/60 text-muted">
                  <tr>
                    <th className="py-2 px-3">Item</th>
                    <th className="py-2 px-3">Category</th>
                    <th className="py-2 px-3 text-right">Price</th>
                    <th className="py-2 px-3">Stock</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {parsedPreview.slice(0, 8).map((row, idx) => (
                    <tr key={`${row.name}-${idx}`}>
                      <td className="py-2 px-3 font-medium text-ink">
                        {row.image} {row.name}
                      </td>
                      <td className="py-2 px-3 text-muted">{row.category}</td>
                      <td className="py-2 px-3 text-right tabular-nums text-ink">
                        {formatPrice(row.price, currency)}
                      </td>
                      <td className="py-2 px-3">
                        <span
                          className={
                            row.inStock
                              ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                              : 'text-rose-600 dark:text-rose-400 font-semibold'
                          }
                        >
                          {row.inStock ? 'In stock' : '86'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <div className="rounded-2xl border border-line bg-surface p-5 shadow-card space-y-4 h-fit">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent-soft text-accent">
          <FileSpreadsheet className="h-5 w-5" />
        </div>
        <div>
          <h3 className="text-base font-bold text-ink">Export current menu</h3>
          <p className="mt-1 text-sm text-muted leading-relaxed">
            Download all {itemCount} visible menu items along with stock flags and simulated delivery-channel statuses for Swiggy, Zomato, Uber Eats, and DoorDash.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExport}
          disabled={exporting || itemCount === 0}
          className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-line bg-canvas px-4 py-2.5 text-sm font-semibold text-ink hover:bg-subtle transition-colors disabled:opacity-50"
        >
          <Download className="h-4 w-4" />
          {exporting ? 'Preparing CSV…' : 'Download CSV export'}
        </button>
      </div>
    </div>
  );
}
