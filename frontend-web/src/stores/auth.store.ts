import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { api } from '../services/api';
import type { User } from '../types';
import { storage } from '../utils';
import { asApiError } from '../utils/apiError';

interface AuthState {
  user: User | null;
  accessToken: string | null;
  isLoading: boolean;
  error: string | null;
  
  // Actions
  login: (email: string, password: string) => Promise<void>;
  register: (data: {
    email: string;
    password: string;
    fullName: string;
    role: 'CLIENT' | 'PROVIDER';
    phone?: string;
    /** Official ward code picked from the city's ward list */
    wardId: number;
  }) => Promise<void>;
  logout: () => void;
  setUser: (user: User | null) => void;
  setToken: (token: string | null) => void;
  clearError: () => void;
  updateProfile: (data: Partial<User>) => Promise<void>;
  updateProfilePhoto: (profilePhotoUrl: string) => Promise<void>;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      accessToken: null,
      isLoading: false,
      error: null,

      login: async (email: string, password: string) => {
        set({ isLoading: true, error: null });
        try {
          const response = await api.auth.login(email, password);
          set({
            user: response.data.user,
            accessToken: response.data.accessToken,
            isLoading: false,
          });
          localStorage.setItem('accessToken', response.data.accessToken);
          storage.set('auth_token', response.data.accessToken);
        } catch (caught) {
          const error = asApiError(caught);
          const message =
            error?.response?.data?.message ||
            error?.message ||
            'Login failed';
          set({ 
            error: message, 
            isLoading: false 
          });
          throw error;
        }
      },

      register: async (data) => {
        set({ isLoading: true, error: null });
        try {
          const response = await api.auth.signup(data);
          set({
            user: response.data.user,
            accessToken: response.data.accessToken,
            isLoading: false,
          });
          localStorage.setItem('accessToken', response.data.accessToken);
          storage.set('auth_token', response.data.accessToken);
        } catch (caught) {
          const error = asApiError(caught);
          const message =
            error?.response?.data?.message ||
            error?.response?.data?.error ||
            error?.message ||
            'Registration failed';
          set({ 
            error: message, 
            isLoading: false 
          });
          throw error;
        }
      },

      logout: () => {
        localStorage.removeItem('accessToken');
        storage.remove('auth_token');
        set({ user: null, accessToken: null });
      },

      setUser: (user) => set({ user }),
      setToken: (token) => set({ accessToken: token }),
      clearError: () => set({ error: null }),

      updateProfile: async (data) => {
        set({ isLoading: true, error: null });
        try {
          const response = await api.users.updateProfile({
            name: data.fullName || data.name,
            phone: data.phone,
            ...(data.locationId ? { wardId: Number(data.locationId) } : {}),
            ...(data.streetAddress !== undefined ? { streetAddress: data.streetAddress } : {}),
            bio: data.bio,
          });
          set((state) => ({
            user: state.user
              ? {
                  ...state.user,
                  ...response.data.user,
                  fullName: response.data.user?.name || state.user.fullName,
                }
              : null,
            isLoading: false,
          }));
        } catch (caught) {
          const error = asApiError(caught);
          set({
            error: error?.response?.data?.message || error.message || 'Failed to update profile',
            isLoading: false
          });
          throw error;
        }
      },

      updateProfilePhoto: async (profilePhotoUrl: string) => {
        set({ isLoading: true, error: null });
        try {
          const response = await api.users.updateProfilePhoto(profilePhotoUrl);
          set((state) => ({
            user: state.user ? { ...state.user, ...response.data.user } : state.user,
            isLoading: false,
          }));
        } catch (caught) {
          const error = asApiError(caught);
          const message =
            error?.response?.data?.message ||
            error?.message ||
            'Failed to update profile photo';
          set({
            error: message,
            isLoading: false,
          });
          throw error;
        }
      },
    }),
    {
      name: 'auth-storage',
      partialize: (state) => ({ 
        user: state.user, 
        accessToken: state.accessToken 
      }),
    }
  )
);
