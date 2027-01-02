'use client';
import {useEffect, useState} from 'react';
import Link from 'next/link';
import {Palette} from 'lucide-react';

let known: boolean | undefined;
/** 학생 메뉴의 컬러링. 선생님이 나눠 준 것이 있을 때만 보인다. 선생님은 교실 앱에서 들어간다. */
export default function ColoringNavLink({active, label}: {active: boolean; label: string}) {
  const [available, setAvailable] = useState(known ?? false);
  useEffect(() => {
    const forget = () => {known = undefined; setAvailable(false);};
    window.addEventListener('homework-session-ended', forget);
    const controller = new AbortController();
    if (known === undefined) fetch('/api/coloring/status', {cache: 'no-store', signal: controller.signal}).then(response => response.ok ? response.json() : null).then(data => {if (data) {known = !!data.available; setAvailable(known);}}).catch(() => {});
    return () => {controller.abort(); window.removeEventListener('homework-session-ended', forget);};
  }, []);
  if (!available) return null;
  return <Link href="/student/coloring" className={active ? 'active' : ''} aria-current={active ? 'page' : undefined}><span className="nav-pictogram" aria-hidden="true"><Palette size={18}/></span>{label}</Link>;
}
