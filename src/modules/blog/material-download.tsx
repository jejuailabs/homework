'use client';
import {useEffect, useState} from 'react';
import Link from 'next/link';
import {GoogleAuthProvider, browserLocalPersistence, setPersistence, signInWithPopup} from 'firebase/auth';
import {Download, ExternalLink, LoaderCircle, LogIn} from 'lucide-react';
import {auth} from '@/lib/firebase-client';

type Who = 'loading' | 'guest' | 'teacher' | 'student';
type Next = {title: string; path: string; thumb: string | null; oneLiner: string};

const IN_APP = /KAKAOTALK|NAVER\(|Instagram|FBAN|FBAV|Line\/|DaumApps|BAND\/|Threads|Barcelona|everytimeApp|; wv\)/i;
const FROM_KEY = 'ourclass.blog.from';

/** Where the visit came from (?from=insta / ?utm_source=threads), kept for the session so a later download still counts it. */
function visitSource() {
  try {
    const q = new URLSearchParams(window.location.search), given = (q.get('from') ?? q.get('utm_source') ?? '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
    if (given) sessionStorage.setItem(FROM_KEY, given);
    return given || sessionStorage.getItem(FROM_KEY) || (document.referrer && !document.referrer.startsWith(window.location.origin) ? 'referral' : 'direct');
  } catch {return 'direct';}
}

/**
 * The 자료 받기 box at the end of a 자료실 article. Signed-in teachers download at once; anyone else
 * signs in with Google right here (a popup, no page change) and the download starts straight after.
 */
export default function MaterialDownload({slug, title, fileLabel, next}: {slug: string; title: string; fileLabel: string; next: Next[]}) {
  const [who, setWho] = useState<Who>('loading'), [busy, setBusy] = useState(false), [error, setError] = useState(''), [done, setDone] = useState(false), [inApp, setInApp] = useState(false);

  useEffect(() => {
    setInApp(IN_APP.test(navigator.userAgent));
    visitSource();
    const controller = new AbortController();
    fetch('/api/me', {cache: 'no-store', signal: controller.signal})
      .then(async r => {if (!r.ok) return setWho('guest'); const me = await r.json(); setWho(me.role === 'student' ? 'student' : 'teacher');})
      .catch(() => {if (!controller.signal.aborted) setWho('guest');});
    return () => controller.abort();
  }, []);

  async function download() {
    const response = await fetch(`/api/blog-materials/${slug}/download`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({from: visitSource()})});
    const data = await response.json().catch(() => ({}));
    if (response.status === 401) {setWho('guest'); throw new Error(data.error || '로그인이 필요해요.');}
    if (response.status === 403) {setWho('student'); throw new Error(data.error || '선생님 계정으로 받을 수 있어요.');}
    if (!response.ok) throw new Error(data.error || '자료를 준비하지 못했어요.');
    if (data.url) window.location.assign(data.url); // R2 answers with "attachment", so the page stays and the file saves.
    setDone(true);
  }

  // The popup must open in the same tick as the tap; mobile browsers block it after an await.
  async function signInAndDownload() {
    setBusy(true); setError('');
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
      await setPersistence(auth, browserLocalPersistence);
      const idToken = await auth.currentUser?.getIdToken();
      const session = await fetch('/api/auth/session', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({idToken})});
      if (!session.ok) throw new Error('로그인을 마치지 못했어요. 다시 시도해 주세요.');
      setWho('teacher');
      await download();
    } catch (e) {
      const code = (e as {code?: string}).code;
      setError(code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request' ? '로그인 창이 닫혔어요. 다시 눌러 주세요.' : code ? `로그인하지 못했어요 (${code.replace(/^auth\//, '')})` : (e as Error).message);
    } finally {setBusy(false);}
  }

  async function onDownload() {
    setBusy(true); setError('');
    try {await download();} catch (e) {setError((e as Error).message);} finally {setBusy(false);}
  }

  function openExternal() {
    const url = window.location.href, ua = navigator.userAgent;
    if (/KAKAOTALK/i.test(ua)) window.location.href = `kakaotalk://web/openExternal?url=${encodeURIComponent(url)}`;
    else if (/Android/i.test(ua)) window.location.href = `intent://${url.replace(/^https?:\/\//, '')}#Intent;scheme=https;package=com.android.chrome;end`;
    else navigator.clipboard?.writeText(url).then(() => setError('주소를 복사했어요. 사파리에 붙여 넣어 열어 주세요.')).catch(() => {});
  }

  return (
    <section id="download" className="bl-dl" aria-labelledby="download-title">
      <div className="bl-dl-head">
        <small>자료 받기</small>
        <h2 id="download-title">{title}</h2>
        <p>{fileLabel}</p>
      </div>
      {who === 'student' ? (
        <p className="bl-dl-note">이 자료는 선생님 전용이에요. 선생님 Google 계정으로 다시 로그인하면 받을 수 있어요.</p>
      ) : who === 'teacher' ? (
        <button className="bl-dl-btn" onClick={onDownload} disabled={busy}>{busy ? <LoaderCircle className="spin" size={18}/> : <Download size={18}/>}{done ? '한 번 더 받기' : '자료 받기'}</button>
      ) : (
        <>
          <button className="bl-dl-btn" onClick={signInAndDownload} disabled={busy || who === 'loading'}>{busy ? <LoaderCircle className="spin" size={18}/> : <LogIn size={18}/>}Google로 로그인하고 받기</button>
          <p className="bl-dl-note">선생님은 Google 계정으로 로그인하면 바로 받습니다. 가입 양식은 없어요.</p>
          {inApp && (
            <div className="bl-dl-inapp">
              <p>인스타그램·스레드·카카오톡 앱 안에서는 Google 로그인이 막혀 있어요. 오른쪽 위 메뉴(⋯)에서 <b>외부 브라우저로 열기</b>를 누르거나 아래 버튼을 눌러 주세요.</p>
              <button className="bl-btn ghost" onClick={openExternal}><ExternalLink size={15}/>브라우저에서 열기</button>
            </div>
          )}
        </>
      )}
      {error && <p role="alert" className="bl-dl-error">{error}</p>}
      {done && (
        <div className="bl-dl-done" role="status">
          <p><b>내려받기를 시작했어요.</b> 다운로드 폴더를 확인해 주세요. 이 자료와 함께 쓰면 좋은 자료도 받아 보세요.</p>
          {next.length > 0 && (
            <ul>
              {next.map(n => (
                <li key={n.path}>
                  <Link href={n.path}>
                    {n.thumb ? <img src={n.thumb} alt="" loading="lazy"/> : <span className="bl-dl-thumb"/>}
                    <span><b>{n.title}</b><small>{n.oneLiner}</small></span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
