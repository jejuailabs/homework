'use client';
import {useEffect, useState} from 'react';
import Link from 'next/link';
import {Mails} from 'lucide-react';

let known: boolean | undefined;
/** 롤링페이퍼 메뉴. 아직 열리지 않은 계정(학생은 그 반 선생님 기준)에는 보이지 않는다. 로그인이 끝나면 다시 묻는다. */
export default function PaperNavLink({href, active, label}: {href: string; active: boolean; label: string}) {
  const [available, setAvailable] = useState(known ?? false);
  useEffect(() => {
    const forget = () => {known = undefined; setAvailable(false);};
    window.addEventListener('homework-session-ended', forget);
    const controller = new AbortController();
    if (known === undefined) fetch('/api/rolling-paper/status', {cache: 'no-store', signal: controller.signal}).then(response => response.ok ? response.json() : null).then(data => {if (data) {known = !!data.available; setAvailable(known);}}).catch(() => {});
    return () => {controller.abort(); window.removeEventListener('homework-session-ended', forget);};
  }, []);
  if (!available) return null;
  return <Link href={href} className={active ? 'active' : ''} aria-current={active ? 'page' : undefined}><span className="nav-pictogram" aria-hidden="true"><Mails size={18}/></span>{label}</Link>;
}
