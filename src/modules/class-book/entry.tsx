'use client';
import Link from 'next/link';
import {useEffect, useState} from 'react';
import {BookOpen, ChevronRight} from 'lucide-react';
import './styles.css';

/** Way in from 우리 반 작품집. Stays hidden for anyone the book maker is not open to. */
export default function ClassBookEntry() {
  const [open, setOpen] = useState(false);
  useEffect(() => {fetch('/api/class-books', {cache: 'no-store'}).then(r => setOpen(r.ok)).catch(() => {});}, []);
  return open ? <Link className="cbk-entry" href="/teacher/books"><BookOpen size={22}/><span><strong>한 해 문집 만들기</strong><small>전시실 작품을 인쇄용 책과 이북으로 엮어요</small></span><ChevronRight size={18}/></Link> : null;
}
