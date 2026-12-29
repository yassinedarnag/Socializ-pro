import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleAuthProvider = new GoogleAuthProvider();

export interface LocalSessionUser {
  uid: string;
  email: string;
  username: string;
  displayName: string;
  role: string;
  authProvider: 'local';
}

// Keep custom session Bearer tokens strictly in JS memory (never localStorage/sessionStorage)
let inMemoryLocalToken: string | null = null;
let inMemoryLocalUser: LocalSessionUser | null = null;
const localListeners = new Set<(user: LocalSessionUser | null) => void>();

export function setLocalSession(token: string, user: LocalSessionUser) {
  inMemoryLocalToken = token;
  inMemoryLocalUser = user;
  for (const cb of localListeners) cb(user);
}

export function clearLocalSession() {
  inMemoryLocalToken = null;
  inMemoryLocalUser = null;
  for (const cb of localListeners) cb(null);
}

export function getLocalSessionUser(): LocalSessionUser | null {
  return inMemoryLocalUser;
}

export function subscribeLocalSession(cb: (user: LocalSessionUser | null) => void): () => void {
  localListeners.add(cb);
  cb(inMemoryLocalUser);
  return () => {
    localListeners.delete(cb);
  };
}

export const signInWithGoogle = () => signInWithPopup(auth, googleAuthProvider);

export async function logOut(): Promise<void> {
  const tokenToRevoke = inMemoryLocalToken;
  if (tokenToRevoke) {
    clearLocalSession();
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenToRevoke}` },
      });
    } catch {
      // ignore network error on sign-out
    }
  }
  await auth.authStateReady();
  if (auth.currentUser) {
    await signOut(auth);
  }
}

export async function getActiveBearerToken(): Promise<string | null> {
  if (inMemoryLocalToken) return inMemoryLocalToken;
  await auth.authStateReady();
  if (auth.currentUser) {
    return auth.currentUser.getIdToken();
  }
  return null;
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = await getActiveBearerToken();
  if (!token) {
    throw new Error('User must be signed in.');
  }
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(input, { ...init, headers });
  if (res.status === 401 && inMemoryLocalToken) {
    clearLocalSession();
  }
  return res;
}

