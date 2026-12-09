'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { auth, authErrorMessage, googleProvider } from '../lib/firebase';
import { ensureUserSkeleton, getUserProfile, seedConfigIfMissing } from '../lib/firestore';
import { isSuperAdminEmail } from '../lib/admins';
import type { Role, UserProfile } from '../types';

type Conn = 'live' | 'waiting' | 'disconnected';

interface AuthState {
  user: User | null;
  profile: UserProfile | null;
  role: Role;
  loading: boolean;
  connection: Conn;
  error: string | null;
  signInGoogle: () => Promise<void>;
  signInGoogleRedirect: () => Promise<void>;
  signInEmail: (email: string, password: string) => Promise<void>;
  createEmailAccount: (email: string, password: string, displayName?: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  isHr: boolean;
  isOwner: boolean;
  canEditHr: boolean;
}

const AuthContext = createContext<AuthState | null>(null);

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

function fallbackProfile(u: User): UserProfile {
  const email = u.email || '';
  return {
    uid: u.uid,
    email,
    displayName: u.displayName || email || 'User',
    photoURL: u.photoURL || undefined,
    role: isSuperAdminEmail(email) ? 'owner' : 'none',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

async function hydrateUser(u: User): Promise<UserProfile> {
  const profile = await withTimeout(
    ensureUserSkeleton(
      u.uid,
      u.email || '',
      u.displayName || u.email || 'User',
      u.photoURL || undefined,
    ),
    8000,
    'Firestore profile',
  );
  try {
    if (profile.role === 'owner' || isSuperAdminEmail(u.email)) {
      void withTimeout(seedConfigIfMissing(), 4000, 'Config seed').catch((e) =>
        console.warn('Config seed skipped', e),
      );
    }
  } catch (e) {
    console.warn('Config seed skipped', e);
  }
  return profile;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [connection, setConnection] = useState<Conn>('waiting');
  const [error, setError] = useState<string | null>(null);

  const refreshProfile = useCallback(async () => {
    if (!auth.currentUser) {
      setProfile(null);
      return;
    }
    try {
      const p = await withTimeout(getUserProfile(auth.currentUser.uid), 5000, 'Profile read');
      if (p) setProfile(p);
    } catch (e) {
      console.warn(e);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let settled = false;

    const finishLoading = () => {
      if (cancelled || settled) return;
      settled = true;
      setLoading(false);
    };

    // Only escape if auth never becomes ready (not during normal restore)
    const failSafe = window.setTimeout(() => {
      if (!auth.currentUser) {
        finishLoading();
        setConnection((c) => (c === 'waiting' ? 'disconnected' : c));
      }
    }, 12000);

    void getRedirectResult(auth).catch((e) => {
      if (!cancelled) setError(authErrorMessage(e));
    });

    let unsub: () => void = () => undefined;
    try {
      unsub = onAuthStateChanged(auth, (u) => {
        if (cancelled) return;

        if (!u) {
          setUser(null);
          setProfile(null);
          setConnection('disconnected');
          finishLoading();
          window.clearTimeout(failSafe);
          return;
        }

        // Stay on Connecting until Firestore role/invite is resolved —
        // avoids flashing login / no-access then bouncing back in.
        setUser(u);
        setConnection('waiting');
        setError(null);

        void hydrateUser(u)
          .then((p) => {
            if (cancelled) return;
            setProfile(p);
            setConnection('live');
            setError(null);
            finishLoading();
            window.clearTimeout(failSafe);
          })
          .catch((e) => {
            if (cancelled) return;
            console.error(e);
            const fb = fallbackProfile(u);
            setProfile(fb);
            setConnection('live');
            setError(
              isSuperAdminEmail(u.email)
                ? 'Signed in as Owner. Firestore profile sync pending — publish firestore.rules.'
                : authErrorMessage(e),
            );
            finishLoading();
            window.clearTimeout(failSafe);
          });
      });
    } catch (e) {
      console.error(e);
      finishLoading();
      setConnection('disconnected');
      setError(authErrorMessage(e));
      window.clearTimeout(failSafe);
    }

    return () => {
      cancelled = true;
      window.clearTimeout(failSafe);
      unsub();
    };
  }, []);

  const signInGoogle = async () => {
    setError(null);
    setConnection('waiting');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (e) {
      const code =
        typeof e === 'object' && e && 'code' in e ? String((e as { code: string }).code) : '';
      if (code === 'auth/popup-blocked' || code === 'auth/cancelled-popup-request') {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (e2) {
          setError(authErrorMessage(e2));
          setConnection('disconnected');
          return;
        }
      }
      setError(authErrorMessage(e));
      setConnection('disconnected');
    }
  };

  const signInGoogleRedirect = async () => {
    setError(null);
    setConnection('waiting');
    try {
      await signInWithRedirect(auth, googleProvider);
    } catch (e) {
      setError(authErrorMessage(e));
      setConnection('disconnected');
    }
  };

  const signInEmail = async (email: string, password: string) => {
    setError(null);
    setConnection('waiting');
    setLoading(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (e) {
      setError(authErrorMessage(e));
      setConnection('disconnected');
      setLoading(false);
      throw e;
    }
  };

  const createEmailAccount = async (email: string, password: string, displayName?: string) => {
    setError(null);
    setConnection('waiting');
    setLoading(true);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      if (displayName?.trim()) {
        await updateProfile(cred.user, { displayName: displayName.trim() });
      }
    } catch (e) {
      setError(authErrorMessage(e));
      setConnection('disconnected');
      setLoading(false);
      throw e;
    }
  };

  const logout = async () => {
    await signOut(auth);
  };

  const role: Role = isSuperAdminEmail(user?.email || profile?.email)
    ? 'owner'
    : profile?.role || 'none';

  const value = useMemo<AuthState>(
    () => ({
      user,
      profile,
      role,
      loading,
      connection,
      error,
      signInGoogle,
      signInGoogleRedirect,
      signInEmail,
      createEmailAccount,
      logout,
      refreshProfile,
      isHr: role === 'hr' || role === 'owner',
      isOwner: role === 'owner',
      canEditHr: role === 'hr' || role === 'owner',
    }),
    [user, profile, role, loading, connection, error, refreshProfile],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth outside provider');
  return ctx;
}
