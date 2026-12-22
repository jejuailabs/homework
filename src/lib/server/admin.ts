import 'server-only';
import { applicationDefault, cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { installSupabaseReads } from '@/modules/data-store/firestore-switch';
import { hybridBucket } from './file-store';

function app() {
  const existing = getApps()[0];
  if (existing) return existing;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  const credentialPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  // An explicit service-account key also enables local custom-token signing.
  const credential = raw ? cert(JSON.parse(raw)) : credentialPath ? cert(credentialPath) : applicationDefault();
  return initializeApp({
    credential,
    projectId: process.env.FIREBASE_PROJECT_ID ?? process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? 'book-9b8ce',
    storageBucket: process.env.FIREBASE_STORAGE_BUCKET ?? process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET ?? 'book-9b8ce.firebasestorage.app',
  });
}
export const auth = () => getAuth(app());
// Reads may be answered from Supabase per collection (modules/data-store/firestore-switch.ts); writes stay on Firestore.
export const db = () => {const firestore = getFirestore(app()); installSupabaseReads(firestore); return firestore;};
/** Raw Firebase Storage: only for code that tracks its own store (attachments) or Firebase-only work files. */
export const firebaseBucket = () => getStorage(app()).bucket();
/** 문집 files live in a private bucket of their own: the worker that writes them has no access to the bucket with student files. */
export const classBookBucket = () => getStorage(app()).bucket('book-9b8ce-class-books');
/** Every file read/write: new files go to R2, old Firebase files keep working (lib/server/file-store.ts). */
export const bucket = () => hybridBucket(firebaseBucket);
export async function cloudAccessToken() {return (await app().options.credential!.getAccessToken()).access_token;}
