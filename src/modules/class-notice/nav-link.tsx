'use client';
import {useEffect, useState} from 'react';
import Link from 'next/link';
import {NotebookPen} from 'lucide-react';

let known: boolean | undefined;
/** 선생님 메뉴의 알림장. 아직 열리지 않은 계정에는 보이지 않는다(관리자 먼저). 로그인이 끝나면 다시 묻는다. */
export default function NoticeNavLink({active, label}: {active: boolean; label: string}) {
  const [available, setAvailable] = useState(known ?? false);
  useEffect(() => {
    const forget = () => {known = undefined; setAvailable(false);};
    window.addEventListener('homework-session-ended', forget);
    const controller = new AbortController();
    if (known === undefined) fetch('/api/class-notice/status', {cache: 'no-store', signal: controller.signal}).then(response => response.ok ? response.json() : null).then(data => {if (data) {known = !!data.available; setAvailable(known);}}).catch(() => {});
    return () => {controller.abort(); window.removeEventListener('homework-session-ended', forget);};
  }, []);
  if (!available) return null;
  return <Link href="/teacher/notices" className={active ? 'active' : ''} aria-current={active ? 'page' : undefined}><span className="nav-pictogram" aria-hidden="true"><NotebookPen size={18}/></span>{label}</Link>;
}
