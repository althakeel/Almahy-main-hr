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
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { auth, authErrorMessage, googleProvider } from '../lib/firebase';
import { rememberLastLogin, rememberSignedInUser } from '../lib/savedLogin';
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
  signInGoogle: (pickAccount?: boolean) => Promise<void>;
  signInGoogleRedirect: () => Promise<void>;
  signInEmail: (email: string, password: string) => Promise<void>;
  signInStaffId: (code: string, secret: string, kind: 'password' | 'pin') => Promise<void>;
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
    2500,
    'Firestore profile',
  );
  try {
    if (profile.role === 'owner' || isSuperAdminEmail(u.email)) {
      void withTimeout(seedConfigIfMissing(), 2000, 'Config seed').catch(() => undefined);
    }
  } catch {
    /* ignore */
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
      const p = await withTimeout(getUserProfile(auth.currentUser.uid), 3000, 'Profile read');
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

    // Never stay on Connecting more than ~2.5s
    const failSafe = window.setTimeout(() => {
      if (cancelled) return;
      const u = auth.currentUser;
      if (u) {
        setUser(u);
        setProfile((prev) => prev || fallbackProfile(u));
        setConnection('live');
      } else {
        setConnection('disconnected');
      }
      finishLoading();
    }, 2500);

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

        setUser(u);
        const google = u.providerData.some((p) => p.providerId === 'google.com');
        if (u.email) {
          rememberSignedInUser({
            email: u.email,
            name: u.displayName || u.email,
            photo: u.photoURL,
            method: google ? 'google' : 'email',
          });
        }
        // Show UI immediately with safe fallback (Owner email → owner role)
        setProfile((prev) => prev || fallbackProfile(u));
        setConnection('waiting');
        setError(null);
        finishLoading();
        window.clearTimeout(failSafe);

        // Upgrade role from Firestore / invite in the background
        void hydrateUser(u)
          .then((p) => {
            if (cancelled) return;
            setProfile(p);
            setConnection('live');
            setError(null);
          })
          .catch((e) => {
            if (cancelled) return;
            console.warn('hydrate', e);
            setProfile((prev) => prev || fallbackProfile(u));
            setConnection('live');
            if (isSuperAdminEmail(u.email)) {
              setError(null);
            }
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

  const signInGoogle = async (pickAccount = false) => {
    setError(null);
    setConnection('waiting');
    googleProvider.setCustomParameters(pickAccount ? { prompt: 'select_account' } : {});
    const deskApp =
      window.matchMedia('(display-mode: standalone)').matches ||
      new URLSearchParams(window.location.search).has('desk');
    try {
      // The Windows desk app is the same browser already signed in to Google.
      // A popup would open a second window and lose that session, so sign in here.
      if (deskApp) {
        await signInWithRedirect(auth, googleProvider);
        return;
      }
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
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      rememberLastLogin({
        email: email.trim(),
        name: email.trim(),
        photo: '',
        method: 'email',
        secret: password,
      });
    } catch (e) {
      setError(authErrorMessage(e));
      setConnection('disconnected');
      throw e;
    }
  };

  const signInStaffId = async (code: string, secret: string, kind: 'password' | 'pin') => {
    setError(null);
    setConnection('waiting');
    try {
      const res = await fetch('/api/staff-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(kind === 'pin' ? { code, pin: secret } : { code, password: secret }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; customToken?: string; email?: string };
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not sign in');
      if (data.customToken) await signInWithCustomToken(auth, data.customToken);
      else if (data.email && kind === 'password') await signInWithEmailAndPassword(auth, data.email, secret);
      else throw new Error(data.error || 'Could not sign in');
      const signedEmail = auth.currentUser?.email || data.email || '';
      rememberLastLogin({
        email: signedEmail.trim() || code.trim(),
        name: code.trim().toUpperCase(),
        photo: '',
        method: 'id',
        staffCode: code.trim().toUpperCase(),
        staffKind: kind,
        secret,
      });
    } catch (e) {
      const message = authErrorMessage(e);
      if (/no 4-digit code is set/i.test(message)) {
        console.warn(`[staff-login] No 4-digit code is set for ${code.trim().toUpperCase()}`);
      }
      setError(message);
      setConnection('disconnected');
      throw e;
    }
  };

  const createEmailAccount = async (email: string, password: string, displayName?: string) => {
    setError(null);
    setConnection('waiting');
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      if (displayName?.trim()) {
        await updateProfile(cred.user, { displayName: displayName.trim() });
      }
    } catch (e) {
      setError(authErrorMessage(e));
      setConnection('disconnected');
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
      signInStaffId,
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
