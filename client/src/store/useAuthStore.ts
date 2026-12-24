import { create } from 'zustand';
import { apiRequest } from '@/lib/api';
import type { User } from '@/types';

interface AuthState {
  user: User | null;
  initialized: boolean;
  loading: boolean;
  bootstrap: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  register: (payload: {
    email: string;
    password: string;
    ownerName?: string;
    kitchenName?: string;
    currency?: '₹' | '$' | '£' | '€';
  }) => Promise<void>;
  updateProfile: (payload: Partial<Pick<User, 'ownerName' | 'kitchenName' | 'currency' | 'autoSync'>>) => Promise<void>;
  setUser: (user: User) => void;
  logout: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  initialized: false,
  loading: false,

  bootstrap: async () => {
    try {
      const res = await apiRequest<{ user: User }>('/api/auth/me');
      set({ user: res.user, initialized: true });
    } catch {
      set({ user: null, initialized: true });
    }
  },

  login: async (email, password) => {
    set({ loading: true });
    try {
      const res = await apiRequest<{ user: User }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      set({ user: res.user, initialized: true, loading: false });
    } catch (err) {
      set({ loading: false });
      throw err;
    }
  },

  register: async (payload) => {
    set({ loading: true });
    try {
      const res = await apiRequest<{ user: User }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      set({ user: res.user, initialized: true, loading: false });
    } catch (err) {
      set({ loading: false });
      throw err;
    }
  },

  updateProfile: async (payload) => {
    const res = await apiRequest<{ user: User }>('/api/auth/me', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    set({ user: res.user });
  },

  setUser: (user) => {
    set({ user });
  },

  logout: () => {
    void apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => {});
    set({ user: null });
  },
}));
