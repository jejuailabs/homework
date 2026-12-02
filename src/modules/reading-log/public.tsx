'use client';
import {useEffect, useState} from 'react';
import {BookMarked, LoaderCircle} from 'lucide-react';
import {KIND_LABELS, STATUS_LABELS, daysBetween, pages, shortDate, spineColor} from './client';
import type {PublicShelf} from './types';
import './styles.css';

/** The family QR page: no sign-in, only books the teacher approved. */
export default function PublicReadingShelf({token}: {token: string}) {
  const [data, setData] = useState<PublicShelf | null>(null), [error, setError] = useState(''), [open, setOpen] = useState('');
  useEffect(() => {
    fetch(`/api/reading/public/${encodeURIComponent(token)}`, {cache: 'no-store'}).then(async response => {const value = await response.json().catch(() => ({})); if (!response.ok) throw new Error(value.error || '책장을 열지 못했어요.'); setData(value);}).catch(cause => setError(cause instanceof Error ? cause.message : '책장을 열지 못했어요.'));
  }, [token]);
  if (error) return <main className="rl-page"><div className="rl-empty"><BookMarked size={36}/><p>{error}</p></div></main>;
  if (!data) return <main className="rl-page"><div className="rl-loading"><LoaderCircle className="rl-spin" size={26}/> 책장을 펼치는 중…</div></main>;
  const names = [...new Set(data.books.map(book => book.studentName))];
  return <main className="rl-page rl-public">
    <header className="rl-head"><div><span className="rl-eyebrow">{data.className}</span><h1><BookMarked size={30}/> 우리 반 독서 책장</h1><p>아이들이 읽고 기록한 책 가운데 선생님이 함께 보기로 한 책이에요.</p></div></header>
    {!data.books.length ? <div className="rl-empty rl-empty-small"><p>아직 보여 줄 책이 없어요.</p></div> : names.map(name => <section key={name} className="rl-public-student"><h2>{name}</h2>
      <ul className="rl-shelf">{data.books.filter(book => book.studentName === name).map(book => <li key={book.id}><button className="rl-book" aria-expanded={open === book.id} onClick={() => setOpen(open === book.id ? '' : book.id)}>
        {book.drawingUrl ? <img className="rl-cover" src={book.drawingUrl} alt={`${name}이(가) 그린 표지`} loading="lazy"/> : <span className="rl-cover rl-cover-blank" style={{background: spineColor(book.title)}}><span>{book.title}</span></span>}
        <span className="rl-book-title">{book.title}</span><span className={`rl-status rl-status-${book.status}`}>{STATUS_LABELS[book.status]}</span></button></li>)}</ul>
      {data.books.filter(book => book.studentName === name && book.id === open).map(book => <article key={book.id} className="rl-public-book">
        <h3>『{book.title}』{book.author && <small> {book.author}</small>}</h3>
        <p className="rl-dates">{shortDate(book.startedOn)}에 시작{book.finishedOn ? ` · ${shortDate(book.finishedOn)}에 다 읽음 (${daysBetween(book.startedOn, book.finishedOn)}일)` : ''}</p>
        {book.entries.map(entry => <div key={entry.id} className="rl-print-entry"><strong>{KIND_LABELS[entry.kind]} · {shortDate(entry.date)} {pages(entry.pageFrom, entry.pageTo)}</strong><p>{entry.text}</p></div>)}
      </article>)}
    </section>)}
  </main>;
}
