import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  setPersistence,
} from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import { getAnalytics, isSupported } from 'firebase/analytics';

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID,
};

if (!firebaseConfig.apiKey || !firebaseConfig.projectId) {
  console.error('Missing Firebase env. Copy .env.example to .env');
}

export const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const storage = getStorage(app);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
googleProvider.addScope('email');
googleProvider.addScope('profile');

if (typeof window !== 'undefined') {
  void setPersistence(auth, browserLocalPersistence).catch((e) =>
    console.warn('Auth persistence', e),
  );
  void isSupported().then((ok) => {
    if (ok && firebaseConfig.measurementId) getAnalytics(app);
  });
}

export function authErrorMessage(err: unknown): string {
  const code = typeof err === 'object' && err && 'code' in err ? String((err as { code: string }).code) : '';
  const message = err instanceof Error ? err.message : 'Sign-in failed';

  switch (code) {
    case 'auth/operation-not-allowed':
      return 'That sign-in method is not enabled. In Firebase Console → Authentication → Sign-in method, enable Google and Email/Password.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized. In Firebase Console → Authentication → Settings → Authorized domains, add localhost and your Vercel domain.';
    case 'auth/popup-blocked':
      return 'The sign-in popup was blocked. Allow popups for this site, or use the redirect button.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in window was closed before finishing. Try again.';
    case 'auth/cancelled-popup-request':
      return 'Another sign-in popup was already open. Try again.';
    case 'auth/network-request-failed':
      return 'Network error. Check your internet connection and try again.';
    case 'auth/internal-error':
      return 'Firebase Auth internal error. Confirm Google / Email providers are enabled in Firebase Console.';
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/user-disabled':
      return 'This account is disabled. Ask an Owner to restore access.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Wrong email or password. Try again, or create an account if you were invited.';
    case 'auth/email-already-in-use':
      return 'An account already exists for this email. Sign in with that password (or Google), or reset it in Firebase.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a moment and try again.';
    default:
      return code ? `${message} (${code})` : message;
  }
}
