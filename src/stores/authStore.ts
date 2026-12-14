import type { Session, User } from '@supabase/supabase-js';
import { create } from 'zustand';
import {
  fetchVerifiedRoleAndProfile,
  formatAuthErrorForStore,
  signOutSession,
  type UserProfile,
} from '@/services/authStoreHelpers';
import { supabase } from '@/services/supabase';
import type { UserRole } from '@/types/domain';

export type AuthStatus =
  | 'initializing'
  | 'unauthenticated'
  | 'role_loading'
  | 'authenticated'
  | 'role_error';

interface AuthState {
  status: AuthStatus;
  session: Session | null;
  user: User | null;
  role: UserRole | null;
  profile: UserProfile | null;
  errorMessage: string | null;
  initialize: () => () => void;
  refreshRoleAndProfile: (session: Session) => Promise<void>;
  setProfile: (profile: UserProfile) => void;
  signOut: () => Promise<void>;
  clearError: () => void;
}

let isInitialized = false;

export const useAuthStore = create<AuthState>((set, get) => ({
  status: 'initializing',
  session: null,
  user: null,
  role: null,
  profile: null,
  errorMessage: null,

  refreshRoleAndProfile: async (session: Session) => {
    set({
      status: 'role_loading',
      session,
      user: session.user,
      errorMessage: null,
    });

    try {
      const { role, profile } = await fetchVerifiedRoleAndProfile(session.user.id);
      // Guard against stale async completion if session changed mid-flight.
      if (get().session?.user.id !== session.user.id) return;

      set({
        status: 'authenticated',
        session,
        user: session.user,
        role,
        profile,
        errorMessage: null,
      });
    } catch (error) {
      if (get().session?.user.id !== session.user.id) return;
      set({
        status: 'role_error',
        role: null,
        profile: null,
        errorMessage: formatAuthErrorForStore(error),
      });
    }
  },

  initialize: () => {
    if (isInitialized) {
      return () => {};
    }
    isInitialized = true;

    void (async () => {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (error) {
          set({
            status: 'unauthenticated',
            session: null,
            user: null,
            role: null,
            profile: null,
            errorMessage: formatAuthErrorForStore(error),
          });
          return;
        }

        if (data.session) {
          await get().refreshRoleAndProfile(data.session);
        } else {
          set({
            status: 'unauthenticated',
            session: null,
            user: null,
            role: null,
            profile: null,
            errorMessage: null,
          });
        }
      } catch (error) {
        set({
          status: 'unauthenticated',
          session: null,
          user: null,
          role: null,
          profile: null,
          errorMessage: formatAuthErrorForStore(error),
        });
      }
    })();

    const { data: subscription } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === 'SIGNED_OUT' || !nextSession) {
        set({
          status: 'unauthenticated',
          session: null,
          user: null,
          role: null,
          profile: null,
          errorMessage: null,
        });
        return;
      }

      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        const currentUserId = get().user?.id;
        const currentStatus = get().status;
        if (currentUserId === nextSession.user.id && currentStatus === 'authenticated') {
          set({ session: nextSession, user: nextSession.user });
          return;
        }
        void get().refreshRoleAndProfile(nextSession);
      }
    });

    return () => {
      subscription.subscription.unsubscribe();
      isInitialized = false;
    };
  },

  setProfile: (profile: UserProfile) => set({ profile }),

  signOut: async () => {
    try {
      await signOutSession();
    } finally {
      set({
        status: 'unauthenticated',
        session: null,
        user: null,
        role: null,
        profile: null,
        errorMessage: null,
      });
    }
  },

  clearError: () => set({ errorMessage: null }),
}));
