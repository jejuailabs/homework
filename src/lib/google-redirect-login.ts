'use client';

import {getApps, initializeApp} from 'firebase/app';
import {
  browserLocalPersistence, browserPopupRedirectResolver, browserSessionPersistence,
  connectAuthEmulator, getRedirectResult, GoogleAuthProvider, initializeAuth,
  setPersistence, signInWithRedirect, signOut, updateCurrentUser, type Auth,
} from 'firebase/auth';
import {auth, firebaseApp} from './firebase-client';

const APP_NAME = 'google-redirect-login';
const PENDING_KEY = 'ourclass-google-redirect-pending';
const redirectDomain = process.env.NEXT_PUBLIC_FIREBASE_REDIRECT_AUTH_DOMAIN?.trim();
let redirectAuth: Auth | undefined;
let completion: Promise<void> | undefined;

export function googleRedirectAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  return !!auth.emulatorConfig || (
    !!redirectDomain && !!firebaseApp.options.projectId &&
    window.location.protocol === 'https:' && window.location.host === redirectDomain
  );
}

export function googleRedirectPending(): boolean {
  try {
    return window.sessionStorage.getItem(PENDING_KEY) === '1';
  } catch {
    return false;
  }
}

function clearGoogleRedirectPending() {
  try {window.sessionStorage.removeItem(PENDING_KEY);} catch {}
}

function getRedirectAuth(): Auth {
  if (!googleRedirectAvailable()) throw new Error('REDIRECT_NOT_AVAILABLE');
  if (!redirectAuth) {
    const app = getApps().find(candidate => candidate.name === APP_NAME) ?? initializeApp({
      ...firebaseApp.options,
      authDomain: auth.emulatorConfig ? firebaseApp.options.authDomain : redirectDomain,
    }, APP_NAME);
    redirectAuth = initializeAuth(app, {
      persistence: browserSessionPersistence,
      popupRedirectResolver: browserPopupRedirectResolver,
    });
    const emulator = auth.emulatorConfig;
    if (emulator && !redirectAuth.emulatorConfig) {
      const port = emulator.port === null ? '' : `:${emulator.port}`;
      connectAuthEmulator(redirectAuth, `${emulator.protocol}://${emulator.host}${port}`, emulator.options);
    }
  }
  return redirectAuth;
}

export async function startGoogleRedirect(): Promise<never> {
  const fallbackAuth = getRedirectAuth();
  await signOut(fallbackAuth);
  window.sessionStorage.setItem(PENDING_KEY, '1');
  try {
    return await signInWithRedirect(fallbackAuth, new GoogleAuthProvider());
  } catch (error) {
    clearGoogleRedirectPending();
    throw error;
  }
}

export function completeGoogleRedirect(): Promise<void> {
  if (completion) return completion;
  completion = (async () => {
    let fallbackAuth: Auth | undefined;
    try {
      fallbackAuth = getRedirectAuth();
      const result = await getRedirectResult(fallbackAuth);
      if (!result) throw new Error('REDIRECT_NO_RESULT');

      // Both apps belong to the same Firebase project. Copy the authenticated user
      // into the existing app so Storage, reauthentication and sign-out keep using it.
      await setPersistence(auth, browserLocalPersistence);
      await updateCurrentUser(auth, result.user);
    } finally {
      clearGoogleRedirectPending();
      if (fallbackAuth) await signOut(fallbackAuth).catch(() => {});
    }
  })().finally(() => {completion = undefined;});
  return completion;
}
