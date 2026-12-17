import type { Language } from '../../shared/types';

/**
 * Driver Dost read-only connection.
 *
 * Uses Driver Dost's public Firebase Web config and Google sign-in. The Firebase
 * session stays on this device (managed by Firebase Auth); Munshi sends a
 * short-lived ID token with API requests so the Worker can read Driver Dost
 * (Firestore) data. Nothing is written to Driver Dost.
 */
export const DRIVER_DOST_OWNER_EMAIL = 'warraichgoods43@gmail.com';

const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyB2i8AWa0O2fr2CtMvd5HWR94hOzCYBUls',
  authDomain: 'warraich-goods.firebaseapp.com',
  projectId: 'warraich-goods',
  storageBucket: 'warraich-goods.firebasestorage.app',
  messagingSenderId: '805249879186',
  appId: '1:805249879186:web:0ccfeaa631bb1a07e5ea4b',
};

const CONNECTED_FLAG = 'munshi_driver_dost_connected';
const REDIRECT_FLAG = 'munshi_driver_dost_redirect';
const ERROR_FLAG = 'munshi_driver_dost_last_error';

type FirebaseAuth = import('firebase/auth').Auth;

let authPromise: Promise<FirebaseAuth | null> | null = null;

function setFlag(value: boolean): void {
  try {
    if (value) window.localStorage.setItem(CONNECTED_FLAG, '1');
    else window.localStorage.removeItem(CONNECTED_FLAG);
  } catch {
    // ignore storage errors
  }
}

export function driverDostFlagSet(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(CONNECTED_FLAG) === '1';
  } catch {
    return false;
  }
}

function redirectPending(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return (
      window.sessionStorage.getItem(REDIRECT_FLAG) === '1' ||
      window.localStorage.getItem(REDIRECT_FLAG) === '1'
    );
  } catch {
    return false;
  }
}

function setRedirectPending(value: boolean): void {
  try {
    if (value) {
      window.sessionStorage.setItem(REDIRECT_FLAG, '1');
      window.localStorage.setItem(REDIRECT_FLAG, '1');
    } else {
      window.sessionStorage.removeItem(REDIRECT_FLAG);
      window.localStorage.removeItem(REDIRECT_FLAG);
    }
  } catch {
    // ignore storage errors
  }
}

function saveRedirectError(error: unknown): void {
  try {
    const code = String((error as { code?: unknown })?.code ?? '');
    const message = error instanceof Error ? error.message : '';
    window.sessionStorage.setItem(ERROR_FLAG, JSON.stringify({ code, message }));
  } catch {
    // ignore storage errors
  }
}

/** Returns and clears any error saved from the Google redirect sign-in flow. */
export function takeDriverDostRedirectError(): unknown {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(ERROR_FLAG);
    if (!raw) return null;
    window.sessionStorage.removeItem(ERROR_FLAG);
    const parsed = JSON.parse(raw) as { code?: string; message?: string };
    const error = new Error(parsed.message || 'redirect_error') as Error & { code?: string };
    error.code = parsed.code || '';
    return error;
  } catch {
    return null;
  }
}

/** Completes a pending Google redirect sign-in when the app opens again. */
export async function completeDriverDostRedirect(): Promise<void> {
  if (!redirectPending()) return;
  const auth = await loadAuth();
  if (!auth) return;
  try {
    await auth.authStateReady?.();
  } catch {
    // ignore
  }
}

/** Warm up the Firebase Auth code so the sign-in popup opens in the tap gesture. */
export async function preloadDriverDostAuth(): Promise<void> {
  await loadAuth();
}

async function loadAuth(): Promise<FirebaseAuth | null> {
  if (typeof window === 'undefined') return null;
  if (!authPromise) {
    authPromise = (async () => {
      try {
        const [{ getApps, initializeApp }, authMod] = await Promise.all([
          import('firebase/app'),
          import('firebase/auth'),
        ]);
        const app = getApps().find((item) => item.name === 'munshi-driver-dost') ??
          initializeApp(FIREBASE_CONFIG, 'munshi-driver-dost');
        const auth = authMod.getAuth(app);
        const hadPendingRedirect = redirectPending();
        try {
          const redirectResult = await authMod.getRedirectResult(auth);
          const user = redirectResult?.user;
          if (user) {
            if ((user.email ?? '').toLowerCase() === DRIVER_DOST_OWNER_EMAIL) {
              setFlag(true);
            } else {
              await authMod.signOut(auth).catch(() => undefined);
              setFlag(false);
            }
          } else if (hadPendingRedirect) {
            const error = new Error('Google sign-in returned without a result') as Error & {
              code?: string;
            };
            error.code = 'redirect_no_result';
            saveRedirectError(error);
          }
          setRedirectPending(false);
        } catch (error) {
          // Redirect sign-in failed (for example unauthorized domain).
          saveRedirectError(error);
          setRedirectPending(false);
        }
        auth.onAuthStateChanged((user) => {
          if (user) setFlag(true);
          else if (!redirectPending()) setFlag(false);
        });
        return auth;
      } catch {
        return null;
      }
    })();
  }
  return authPromise;
}

export interface DriverDostUser {
  uid: string;
  email: string;
}

export async function currentDriverDostUser(): Promise<DriverDostUser | null> {
  if (!driverDostFlagSet() && !redirectPending()) return null;
  const auth = await loadAuth();
  if (!auth) return null;
  try {
    await auth.authStateReady?.();
  } catch {
    // ignore
  }
  const user = auth.currentUser;
  if (!user) {
    setFlag(false);
    return null;
  }
  return { uid: user.uid, email: user.email ?? '' };
}

export async function getDriverDostToken(forceRefresh = false): Promise<string | null> {
  if (!driverDostFlagSet()) return null;
  const auth = await loadAuth();
  if (!auth) return null;
  try {
    await auth.authStateReady?.();
  } catch {
    // ignore
  }
  const user = auth.currentUser;
  if (!user) {
    setFlag(false);
    return null;
  }
  try {
    return await user.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}

/**
 * Opens Google sign-in for Driver Dost. Returns the signed-in user, or null if
 * the browser is redirecting to Google to finish sign-in.
 */
export async function connectDriverDost(): Promise<DriverDostUser | null> {
  const auth = await loadAuth();
  if (!auth) throw new Error('auth_unavailable');
  const mod = await import('firebase/auth');
  const provider = new mod.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    const result = await mod.signInWithPopup(auth, provider);
    const user = result.user;
    if ((user.email ?? '').toLowerCase() !== DRIVER_DOST_OWNER_EMAIL) {
      await mod.signOut(auth).catch(() => undefined);
      setFlag(false);
      const err = new Error('not_owner') as Error & { code?: string };
      err.code = 'not_owner';
      throw err;
    }
    setFlag(true);
    return { uid: user.uid, email: user.email ?? '' };
  } catch (error) {
    const code = (error as { code?: string })?.code ?? '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      code === 'auth/timeout' ||
      code === 'auth/internal-error'
    ) {
      setRedirectPending(true);
      await mod.signInWithRedirect(auth, provider);
      return null;
    }
    throw error;
  }
}

export async function disconnectDriverDost(): Promise<void> {
  const auth = await loadAuth();
  if (auth) {
    const mod = await import('firebase/auth');
    await mod.signOut(auth).catch(() => undefined);
  }
  setFlag(false);
}

export type DriverDostErrorKey =
  | 'dd.errDomain'
  | 'dd.errProvider'
  | 'dd.errClosed'
  | 'dd.errPopup'
  | 'dd.errNetwork'
  | 'dd.errNotOwner'
  | 'dd.errSession'
  | 'dd.errRead'
  | 'dd.errTimeout'
  | 'dd.errNoResult'
  | 'dd.errGeneric';

export function driverDostErrorKey(error: unknown): DriverDostErrorKey {
  const code = String((error as { code?: unknown })?.code ?? '');
  const message = error instanceof Error ? error.message : '';
  if (code === 'auth/unauthorized-domain') return 'dd.errDomain';
  if (code === 'auth/operation-not-allowed') return 'dd.errProvider';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return 'dd.errClosed';
  if (code === 'auth/popup-blocked') return 'dd.errPopup';
  if (code === 'auth/network-request-failed') return 'dd.errNetwork';
  if (code === 'auth/timeout') return 'dd.errTimeout';
  if (code === 'redirect_no_result') return 'dd.errNoResult';
  if (code === 'auth/internal-error' || code === 'auth/web-storage-unsupported') return 'dd.errTimeout';
  if (code === 'not_owner' || code === 'driver_dost_forbidden' || message.includes('owner account')) {
    return 'dd.errNotOwner';
  }
  if (code === 'invalid_token' || code === 'driver_dost_auth' || code === 'not_connected') {
    return 'dd.errSession';
  }
  if (code === 'firestore_error' || code === 'driver_dost_error') return 'dd.errRead';
  return 'dd.errGeneric';
}

/** Short technical detail (error code/message) shown under the friendly error. */
export function driverDostErrorDetail(error: unknown): string {
  const code = String((error as { code?: unknown })?.code ?? '');
  const message = error instanceof Error ? error.message : String(error ?? '');
  const custom = (error as { customData?: { originalError?: unknown } })?.customData?.originalError;
  const original =
    custom instanceof Error
      ? custom.message
      : custom && typeof custom === 'object' && 'message' in custom
        ? String((custom as { message?: unknown }).message ?? '')
        : '';
  const detail = [code, message, original].filter(Boolean).join(': ');
  return detail.slice(0, 240);
}

export function formatDriverDostAmount(value: number, language: Language): string {
  const rounded = Math.round(value);
  try {
    const formatted = new Intl.NumberFormat('en-PK', { maximumFractionDigits: 0 }).format(rounded);
    return language === 'ur' ? `${formatted} روپے` : `Rs ${formatted}`;
  } catch {
    return `Rs ${rounded}`;
  }
}
