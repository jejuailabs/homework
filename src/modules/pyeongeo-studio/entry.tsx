'use client';
import {useEffect, useState} from 'react';
import Link from 'next/link';
import {ArrowRight, PenLine} from 'lucide-react';

let known: boolean | undefined;
/** 도구 페이지의 한 줄 입구. 서버가 열어 준 계정(관리자·허용 계정)에만 보인다. */
export default function PyeongeoStudioEntry() {
  const [open, setOpen] = useState(known ?? false);
  useEffect(() => {
    if (known !== undefined) return;
    fetch('/api/pyeongeo-studio/status', {cache: 'no-store'}).then(r => r.ok ? r.json() : null).then(data => {known = !!data?.available; setOpen(known);}).catch(() => {});
  }, []);
  if (!open) return null;
  return <Link href="/teacher/pyeongeo-studio" style={{display: 'flex', alignItems: 'center', gap: 12, maxWidth: 1180, margin: '0 auto 14px', padding: '14px 18px', borderRadius: 18, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', textDecoration: 'none'}}>
    <PenLine size={22}/>
    <span style={{display: 'grid', flex: 1, minWidth: 0}}><strong>평어생성기 <small style={{color: 'var(--accent)'}}>시험판</small></strong><small style={{color: 'var(--muted)'}}>성취기준·수준·키워드로 반 전체 교과 평어와 행동특성 초안을 만들고, 기재요령 검사 후 확정해요</small></span>
    <ArrowRight size={18}/>
  </Link>;
}
