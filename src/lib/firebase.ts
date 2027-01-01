import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, deleteUser, GoogleAuthProvider, reauthenticateWithPopup, signInWithPopup, signOut } from 'firebase/auth';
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

// Keep session tokens in memory, never in localStorage or sessionStorage. A cookie that scripts
// cannot read survives a reload: see restoreLocalSession.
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

/** After a page reload: picks up the session from the browser's protected cookie, if there is one. */
export async function restoreLocalSession(): Promise<void> {
  try {
    const res = await fetch('/api/auth/restore', { method: 'POST' });
    const body = res.ok ? await res.json() : null;
    if (body?.token && !inMemoryLocalToken) setLocalSession(body.token as string, body.user as LocalSessionUser);
  } catch {
    // Offline or server unavailable: the sign-in form is shown instead.
  }
}

export const signInWithGoogle = () => signInWithPopup(auth, googleAuthProvider);

/** Asks Google again who is there. Fails for any other Google account than the signed-in one. */
export async function confirmWithGoogle(): Promise<void> {
  await auth.authStateReady();
  if (!auth.currentUser) throw new Error('Please sign in again.');
  await reauthenticateWithPopup(auth.currentUser, googleAuthProvider);
  await auth.currentUser.getIdToken(true);
}

/** After the account is deleted here: removes the sign-in record that Google keeps for this app too. */
export async function removeGoogleSignIn(): Promise<void> {
  try {
    if (auth.currentUser) await deleteUser(auth.currentUser);
  } catch (err) {
    console.error('The Google sign-in record could not be removed', err);
    await signOut(auth).catch(() => undefined);
  }
}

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

