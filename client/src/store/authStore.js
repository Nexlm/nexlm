import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { api, setAuthHandlers } from '../lib/api.js';
import { disconnectSocket } from '../lib/socket.js';

export const useAuthStore = create(
  persist(
    (set, get) => ({
      token: null,
      user: null,

      /**
       * Returns the user, or { mfaRequired: true } when the account has
       * two-factor on and the request didn't include `code` yet.
       */
      async login(credentials) {
        const result = await api.post('/auth/login', credentials);
        if (result.mfaRequired) return { mfaRequired: true };
        set({ user: result.user, token: result.token });
        return result.user;
      },

      /** Swap in a new session token (after turning two-factor on or off). */
      setToken(token) {
        set({ token });
      },

      async register(input) {
        const { user, token } = await api.post('/auth/register', input);
        set({ user, token });
        return user;
      },

      logout() {
        disconnectSocket();
        set({ token: null, user: null });
      },

      async refreshUser() {
        if (!get().token) return null;
        const { user } = await api.get('/users/me');
        set({ user });
        return user;
      },

      setUser(user) {
        set({ user });
      },
    }),
    {
      name: 'nexlm-auth',
      partialize: ({ token, user }) => ({ token, user }),
    },
  ),
);

setAuthHandlers({
  getToken: () => useAuthStore.getState().token,
  onUnauthorized: () => useAuthStore.getState().logout(),
});

export const useIsAdmin = () => useAuthStore((s) => s.user?.role === 'ADMIN');
