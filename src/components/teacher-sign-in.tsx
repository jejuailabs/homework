'use client';
import {useEffect, useRef, useState} from 'react';
import {GoogleAuthProvider, OAuthProvider, signInWithPopup, type AuthProvider} from 'firebase/auth';
import {LoaderCircle, ShieldAlert} from 'lucide-react';
import {auth} from '@/lib/firebase-client';
import {completeGoogleRedirect, googleRedirectAvailable, googleRedirectPending, startGoogleRedirect} from '@/lib/google-redirect-login';
import {appleLoginOn} from '@/lib/teacher-providers';

const reason = (error: unknown) => (error as {code?: string}).code?.replace(/^auth\//, '') ?? 'session';
async function openSession() {
  const res = await fetch('/api/auth/session', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({idToken: await auth.currentUser?.getIdToken()})});
  if (!res.ok) throw new Error('session');
}

/** Teacher sign-in buttons for pages outside the home screen (Berry app sign-in, account deletion). */
export default function TeacherSignIn({onDone}: {onDone: () => Promise<void> | void}) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [redirect, setRedirect] = useState(false), done = useRef(onDone);
  done.current = onDone;
  async function run(start: () => Promise<unknown>) {
    setBusy(true); setError('');
    try {await start(); await openSession(); await done.current();}
    catch (e) {setError(`로그인을 완료하지 못했어요. (${reason(e)})`); setBusy(false);}
  }
  useEffect(() => {
    setRedirect(googleRedirectAvailable());
    // Back from signing in within this same window: finish what the button started.
    if (googleRedirectPending()) void run(completeGoogleRedirect);
  }, []);
  // The popup must open in the same tick as the tap; mobile browsers block it after an await.
  const popup = (provider: AuthProvider) => void run(() => signInWithPopup(auth, provider));
  function apple() {
    const provider = new OAuthProvider('apple.com');
    provider.addScope('email'); provider.addScope('name');
    popup(provider);
  }
  return <>
    <button type="button" className="button google-button" onClick={() => popup(new GoogleAuthProvider())} disabled={busy}>{busy ? <LoaderCircle className="spin" size={16}/> : <span className="google-letter">G</span>} Google로 로그인</button>
    {appleLoginOn() && <button type="button" className="button bcx-apple" onClick={apple} disabled={busy}><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.05 12.54c-.03-2.9 2.37-4.3 2.48-4.36-1.35-1.98-3.45-2.25-4.2-2.28-1.79-.18-3.49 1.05-4.4 1.05-.9 0-2.3-1.03-3.79-1-1.95.03-3.75 1.13-4.75 2.88-2.03 3.52-.52 8.72 1.46 11.57.97 1.4 2.12 2.96 3.63 2.9 1.46-.06 2.01-.94 3.77-.94s2.26.94 3.8.91c1.57-.03 2.56-1.42 3.52-2.82 1.11-1.62 1.57-3.19 1.59-3.27-.03-.02-3.05-1.17-3.11-4.64zM14.16 4.03c.8-.97 1.34-2.32 1.19-3.66-1.15.05-2.55.77-3.38 1.74-.74.86-1.39 2.23-1.22 3.55 1.29.1 2.6-.65 3.41-1.63z"/></svg> Apple로 로그인</button>}
    {redirect && <button type="button" className="bcx-textlink" disabled={busy} onClick={() => void run(startGoogleRedirect)}>로그인 창이 안 열리면 여기를 눌러 주세요</button>}
    {error && <p className="bcx-alert" role="alert"><ShieldAlert size={16}/>{error}</p>}
  </>;
}
