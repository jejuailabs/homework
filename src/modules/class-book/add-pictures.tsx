'use client';
import {useEffect, useRef, useState, type DragEvent} from 'react';
import {ImagePlus, LoaderCircle, X} from 'lucide-react';
import {compressImage} from '@/lib/image-compression';
import {sendUpload} from '@/lib/upload-transfer';
import {ADD_BATCH, childInFileName} from './policy';
import type {AddSlot} from './types';

type Item = {id: string; file: File; url: string; studentId: string; state: '' | 'sending' | 'failed'};
const TYPES = ['image/jpeg', 'image/png', 'image/webp'], MOST = 100;
type Props = {url: string; students: {id: string; name: string}[]; studentId: string; from: string; to: string; call: <T>(url: string, init?: RequestInit) => Promise<T>; onClose: () => void; onDone: () => Promise<void>};

/** A title and some pictures, dropped in. They go in the book only, never in an exhibition. */
export default function AddPictures({url, students, studentId, from, to, call, onClose, onDone}: Props) {
  const today = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Seoul'}).format(new Date());
  const [title, setTitle] = useState(''), [date, setDate] = useState(today >= from && today <= to ? today : to), [items, setItems] = useState<Item[]>([]), [over, setOver] = useState(false), [busy, setBusy] = useState(false), [note, setNote] = useState('');
  const picker = useRef<HTMLInputElement>(null), topicId = useRef(''), live = useRef(items);
  useEffect(() => {live.current = items;}, [items]);
  useEffect(() => () => live.current.forEach(i => URL.revokeObjectURL(i.url)), []);

  const take = (files: Iterable<File>) => {
    const all = [...files], fine = all.filter(f => TYPES.includes(f.type)).slice(0, MOST - items.length);
    setItems(v => [...v, ...fine.map(file => ({id: crypto.randomUUID(), file, url: URL.createObjectURL(file), studentId: studentId || childInFileName(file.name, students), state: '' as const}))]);
    setNote(fine.length < all.length ? `${all.length - fine.length}장은 넣지 못했어요. JPG, PNG, WebP 사진을 한 번에 ${MOST}장까지 넣을 수 있어요.` : '');
  };
  const drop = (e: DragEvent) => {e.preventDefault(); setOver(false); if (!busy) take(e.dataTransfer.files);};
  const drops = (list: Item[]) => {list.forEach(i => URL.revokeObjectURL(i.url)); const gone = new Set(list.map(i => i.id)); setItems(v => v.filter(i => !gone.has(i.id)));};
  const mark = (ids: string[], state: Item['state']) => setItems(v => v.map(i => ids.includes(i.id) ? {...i, state} : i));

  async function save() {
    setBusy(true); setNote(''); topicId.current ||= crypto.randomUUID();
    const post = (value: unknown): RequestInit => ({method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(value)}), queue = [...items]; let done = 0, message = '';
    while (queue.length) {
      const batch = queue.splice(0, ADD_BATCH); mark(batch.map(i => i.id), 'sending');
      try {
        // Smaller first, then straight to storage; the server is only told what is coming.
        const files: File[] = []; for (const i of batch) files.push((await compressImage(i.file)).file);
        const {slots} = await call<{slots: AddSlot[]}>(url + '/added', post({topicId: topicId.current, title: title.trim(), date, files: batch.map((i, n) => ({type: files[n].type, size: files[n].size, studentId: i.studentId}))}));
        const line = batch.map((item, n) => ({item, file: files[n], slot: slots[n]}));
        await Promise.all([0, 1, 2].map(async () => {
          for (let job = line.shift(); job; job = line.shift()) {
            const {item, file, slot} = job;
            try {await sendUpload({uploadId: slot.id, path: '', uploadUrl: slot.uploadUrl, uploadHeaders: slot.uploadHeaders}, file, () => {}); await call(`${url}/added/${slot.id}/finish`, post({})); done++; drops([item]);}
            catch (e) {message = (e as Error).message; mark([item.id], 'failed');}
          }
        }));
      } catch (e) {message = (e as Error).message; mark(batch.map(i => i.id), 'failed');}
    }
    if (done) await onDone().catch(() => {});
    setBusy(false);
    // The pictures that did not arrive stay here, so pressing the button again sends only those.
    if (message) setNote(`보내지 못한 사진이 남았어요. 다시 눌러 주세요.${/[가-힣]/.test(message) ? ' ' + message : ''}`); else onClose();
  }
  const failed = items.some(i => i.state === 'failed');
  return <section className="cbp-new" aria-label="작품 추가하기">
    <header><h3>빠진 작품 추가하기</h3><button type="button" className="cbk-icon" aria-label="추가하기 닫기" disabled={busy} onClick={onClose}><X size={19}/></button></header>
    <div className="cbp-new-fields"><label>제목<input value={title} maxLength={60} disabled={busy} placeholder="예: 가을 운동회" onChange={e => setTitle(e.target.value)}/></label><label>날짜<input type="date" value={date} min={from} max={to} disabled={busy} onChange={e => e.target.value && setDate(e.target.value)}/></label></div>
    <button type="button" className={`cbp-drop${over ? ' is-over' : ''}`} disabled={busy} onClick={() => picker.current?.click()} onDragOver={e => {e.preventDefault(); setOver(true);}} onDragLeave={() => setOver(false)} onDrop={drop}><ImagePlus size={26}/><strong>사진을 여기로 끌어다 놓으세요</strong><small>눌러서 고를 수도 있어요. 파일 이름에 아이 이름이 있으면 저절로 이어져요</small></button>
    <input ref={picker} hidden type="file" multiple accept={TYPES.join(',')} onChange={e => {take(e.target.files ?? []); e.target.value = '';}}/>
    {!!items.length && <ul className="cbp-new-items">{items.map(i => <li key={i.id} className={i.state === 'failed' ? 'is-failed' : ''}><span><img src={i.url} alt={i.file.name}/>{i.state === 'sending' ? <LoaderCircle className="spin" size={22}/> : <button type="button" aria-label={`${i.file.name} 빼기`} disabled={busy} onClick={() => drops([i])}><X size={15}/></button>}</span>
      <select value={i.studentId} aria-label={`${i.file.name}의 아이`} disabled={busy} onChange={e => setItems(v => v.map(x => x.id === i.id ? {...x, studentId: e.target.value} : x))}><option value="">함께 만든 작품</option>{students.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></li>)}</ul>}
    {note && <p className="cbk-error" role="alert">{note}</p>}
    <div className="cbp-new-end"><p className="cbk-hint">문집에만 들어가고 전시실에는 걸리지 않아요.</p><button type="button" className="cbk-button is-main" disabled={busy || !items.length || !title.trim()} onClick={() => void save()}>{busy ? <LoaderCircle className="spin" size={18}/> : <ImagePlus size={18}/>}{busy ? `보내는 중 (${items.length}장 남음)` : failed ? '남은 사진 다시 보내기' : items.length ? `사진 ${items.length}장 추가하기` : '추가하기'}</button></div>
  </section>;
}
