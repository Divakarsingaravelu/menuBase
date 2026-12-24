import { create } from 'zustand';
import { apiRequest } from '@/lib/api';
import type {
  Brand,
  ChannelPricesMap,
  MenuItem,
  MenuModifier,
  PlatformKey,
  PlatformSummary,
  QuotaUsage,
  SyncLogEntry,
} from '@/types';
import { useToastStore } from './useToastStore';

interface MenuItemInput {
  brandId?: string;
  name: string;
  description: string;
  price: number;
  category: string;
  image: string;
  inStock: boolean;
  restockAt?: string | null;
  channelPrices?: ChannelPricesMap;
  modifiers?: MenuModifier[];
}

interface MenuState {
  brands: Brand[];
  quota: QuotaUsage | null;
  selectedBrandId: string; // '' means All brands
  items: MenuItem[];
  syncSummary: PlatformSummary[];
  syncLogs: SyncLogEntry[];
  loading: boolean;
  logsLoading: boolean;
  retryingPlatform: PlatformKey | 'all' | null;
  loadAll: (brandId?: string) => Promise<void>;
  setSelectedBrand: (brandId: string) => Promise<void>;
  loadLogs: (filters?: { platform?: string; status?: string }) => Promise<void>;
  createBrand: (payload: { name: string; cuisine: string; prepTimeMins: number; colorAccent: string }) => Promise<Brand>;
  updateBrand: (id: string, payload: Partial<Pick<Brand, 'name' | 'cuisine' | 'prepTimeMins' | 'colorAccent' | 'isActive'>>) => Promise<void>;
  deleteBrand: (id: string) => Promise<void>;
  addItem: (payload: MenuItemInput) => Promise<MenuItem>;
  updateItem: (id: string, payload: Partial<MenuItemInput>) => Promise<MenuItem>;
  deleteItem: (id: string) => Promise<void>;
  toggleStock: (id: string, inStock: boolean, restockAt?: string | null) => Promise<void>;
  bulkAction: (
    ids: string[],
    action: 'in_stock' | 'out_of_stock' | 'price_adjust',
    percent?: number
  ) => Promise<void>;
  retrySync: (platform?: PlatformKey) => Promise<void>;
  simulateWebhook: (platform: PlatformKey, outcome: 'synced' | 'pending' | 'failed') => Promise<void>;
  importCsvItems: (items: Array<{ name: string; description: string; price: number; category: string; image: string; inStock: boolean }>) => Promise<number>;
  exportCsv: () => Promise<void>;
  reset: () => void;
}

export const useMenuStore = create<MenuState>((set, get) => ({
  brands: [],
  quota: null,
  selectedBrandId: '',
  items: [],
  syncSummary: [],
  syncLogs: [],
  loading: false,
  logsLoading: false,
  retryingPlatform: null,

  loadAll: async (brandIdOverride) => {
    set({ loading: true });
    try {
      const targetBrandId = brandIdOverride !== undefined ? brandIdOverride : get().selectedBrandId;
      const query = targetBrandId ? `?brandId=${encodeURIComponent(targetBrandId)}` : '';
      const [brandsRes, itemsRes, summaryRes, logsRes] = await Promise.all([
        apiRequest<{ brands: Brand[]; quota?: QuotaUsage }>('/api/brands'),
        apiRequest<{ items: MenuItem[] }>(`/api/menu-items${query}`),
        apiRequest<{ platforms: PlatformSummary[] }>(`/api/sync/summary${query}`),
        apiRequest<{ logs: SyncLogEntry[] }>(`/api/sync/logs${query ? `${query}&limit=80` : '?limit=80'}`),
      ]);
      set({
        brands: brandsRes.brands,
        quota: brandsRes.quota ?? null,
        selectedBrandId: targetBrandId,
        items: itemsRes.items,
        syncSummary: summaryRes.platforms,
        syncLogs: logsRes.logs,
        loading: false,
      });
    } catch (err) {
      set({ loading: false });
      useToastStore.getState().push(
        err instanceof Error ? err.message : 'Unable to load menu data.',
        'error'
      );
    }
  },

  setSelectedBrand: async (brandId) => {
    set({ selectedBrandId: brandId });
    await get().loadAll(brandId);
  },

  loadLogs: async (filters) => {
    set({ logsLoading: true });
    try {
      const params = new URLSearchParams({ limit: '80' });
      const brandId = get().selectedBrandId;
      if (brandId) params.set('brandId', brandId);
      if (filters?.platform) params.set('platform', filters.platform);
      if (filters?.status) params.set('status', filters.status);

      const res = await apiRequest<{ logs: SyncLogEntry[] }>(`/api/sync/logs?${params.toString()}`);
      set({ syncLogs: res.logs, logsLoading: false });
    } catch {
      set({ logsLoading: false });
    }
  },

  createBrand: async (payload) => {
    const res = await apiRequest<{ brand: Brand }>('/api/brands', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    set((s) => ({ brands: [...s.brands, res.brand] }));
    useToastStore.getState().push(`Brand “${res.brand.name}” created.`, 'success');
    return res.brand;
  },

  updateBrand: async (id, payload) => {
    const res = await apiRequest<{ brand: Brand }>(`/api/brands/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    set((s) => ({
      brands: s.brands.map((b) => (b.id === id ? res.brand : b)),
    }));
    useToastStore.getState().push(`Updated “${res.brand.name}”.`, 'success');
  },

  deleteBrand: async (id) => {
    await apiRequest(`/api/brands/${id}`, { method: 'DELETE' });
    const nextBrand = get().selectedBrandId === id ? '' : get().selectedBrandId;
    useToastStore.getState().push('Brand removed.', 'success');
    await get().loadAll(nextBrand);
  },

  addItem: async (payload) => {
    const brandId = payload.brandId || get().selectedBrandId || get().brands[0]?.id;
    const res = await apiRequest<{ item: MenuItem }>('/api/menu-items', {
      method: 'POST',
      body: JSON.stringify({ ...payload, brandId }),
    });
    useToastStore.getState().push(`Added “${res.item.name}” to menu.`, 'success');
    await get().loadAll(get().selectedBrandId);
    return res.item;
  },

  updateItem: async (id, payload) => {
    const res = await apiRequest<{ item: MenuItem }>(`/api/menu-items/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    set((s) => ({
      items: s.items.map((item) => (item.id === id ? res.item : item)),
    }));
    useToastStore.getState().push(`Saved “${res.item.name}”.`, 'success');
    await get().loadAll(get().selectedBrandId);
    return res.item;
  },

  deleteItem: async (id) => {
    const prevItems = get().items;
    const target = prevItems.find((i) => i.id === id);
    // Optimistic removal
    set({ items: prevItems.filter((i) => i.id !== id) });
    try {
      await apiRequest(`/api/menu-items/${id}`, { method: 'DELETE' });
      useToastStore.getState().push(
        target ? `Deleted “${target.name}”.` : 'Menu item deleted.',
        'success'
      );
      await get().loadAll(get().selectedBrandId);
    } catch (err) {
      set({ items: prevItems });
      useToastStore.getState().push(
        err instanceof Error ? err.message : 'Failed to delete item.',
        'error'
      );
      throw err;
    }
  },

  toggleStock: async (id, inStock, restockAt = null) => {
    const prevItems = get().items;
    // Optimistic UI update — immediate response on the kitchen pass
    set({
      items: prevItems.map((item) =>
        item.id === id ? { ...item, inStock, restockAt: inStock ? null : restockAt } : item
      ),
    });

    try {
      const res = await apiRequest<{ item: MenuItem }>(`/api/menu-items/${id}/stock`, {
        method: 'PATCH',
        body: JSON.stringify({ inStock, restockAt: inStock ? null : restockAt }),
      });
      set((s) => ({
        items: s.items.map((item) => (item.id === id ? res.item : item)),
      }));
      useToastStore.getState().push(
        inStock
          ? `“${res.item.name}” marked in stock & synced.`
          : `“${res.item.name}” marked 86 / out of stock.`,
        'success'
      );
      const query = get().selectedBrandId ? `?brandId=${encodeURIComponent(get().selectedBrandId)}` : '';
      const [summaryRes, logsRes] = await Promise.all([
        apiRequest<{ platforms: PlatformSummary[] }>(`/api/sync/summary${query}`),
        apiRequest<{ logs: SyncLogEntry[] }>(`/api/sync/logs${query ? `${query}&limit=80` : '?limit=80'}`),
      ]);
      set({ syncSummary: summaryRes.platforms, syncLogs: logsRes.logs });
    } catch (err) {
      // Revert optimistically updated row on failure
      set({ items: prevItems });
      useToastStore.getState().push(
        err instanceof Error ? err.message : 'Stock change failed — reverted.',
        'error'
      );
    }
  },

  bulkAction: async (ids, action, percent) => {
    if (ids.length === 0) return;
    const res = await apiRequest<{ updatedCount: number }>('/api/menu-items/bulk', {
      method: 'POST',
      body: JSON.stringify({ ids, action, percent }),
    });
    const label =
      action === 'in_stock'
        ? 'marked in stock'
        : action === 'out_of_stock'
          ? 'marked 86 / out of stock'
          : `prices adjusted ${percent && percent > 0 ? `+${percent}%` : `${percent}%`}`;
    useToastStore.getState().push(`${res.updatedCount} items ${label}.`, 'success');
    await get().loadAll(get().selectedBrandId);
  },

  retrySync: async (platform) => {
    set({ retryingPlatform: platform ?? 'all' });
    try {
      const brandId = get().selectedBrandId || undefined;
      const res = await apiRequest<{
        retriedCount: number;
        summary: PlatformSummary[];
        items: MenuItem[];
      }>('/api/sync/retry', {
        method: 'POST',
        body: JSON.stringify({ platform, brandId }),
      });
      set({
        items: res.items,
        syncSummary: res.summary,
        retryingPlatform: null,
      });
      useToastStore.getState().push(
        res.retriedCount > 0
          ? `Simulated retry synced ${res.retriedCount} update${res.retriedCount === 1 ? '' : 's'}.`
          : 'All items are already synced.',
        'success'
      );
      await get().loadLogs();
    } catch (err) {
      set({ retryingPlatform: null });
      useToastStore.getState().push(
        err instanceof Error ? err.message : 'Retry failed.',
        'error'
      );
    }
  },

  simulateWebhook: async (platform, outcome) => {
    try {
      const brandId = get().selectedBrandId || undefined;
      const res = await apiRequest<{ itemName: string; summary: PlatformSummary[] }>(
        '/api/sync/webhooks/simulate',
        {
          method: 'POST',
          body: JSON.stringify({ platform, outcome, brandId }),
        }
      );
      useToastStore.getState().push(
        `Simulated ${platform.replace('_', ' ')} webhook: ${outcome} on “${res.itemName}”.`,
        outcome === 'failed' ? 'error' : 'info'
      );
      await get().loadAll(get().selectedBrandId);
    } catch (err) {
      useToastStore.getState().push(
        err instanceof Error ? err.message : 'Could not simulate webhook.',
        'error'
      );
    }
  },

  importCsvItems: async (items) => {
    const brandId = get().selectedBrandId || get().brands[0]?.id;
    const res = await apiRequest<{ importedCount: number }>('/api/menu-items/import-csv', {
      method: 'POST',
      body: JSON.stringify({ brandId, items }),
    });
    useToastStore.getState().push(
      `Imported ${res.importedCount} menu item${res.importedCount === 1 ? '' : 's'} from CSV.`,
      'success'
    );
    await get().loadAll(get().selectedBrandId);
    return res.importedCount;
  },

  exportCsv: async () => {
    const brandId = get().selectedBrandId;
    const query = brandId ? `?brandId=${encodeURIComponent(brandId)}` : '';
    const csv = await apiRequest<string>(`/api/menu-items/export-csv${query}`);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = brandId ? `menubase-brand-${brandId.slice(0, 8)}.csv` : 'menubase-menu-export.csv';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    useToastStore.getState().push('Menu CSV exported.', 'success');
  },

  reset: () =>
    set({
      brands: [],
      selectedBrandId: '',
      items: [],
      syncSummary: [],
      syncLogs: [],
      loading: false,
      retryingPlatform: null,
    }),
}));
