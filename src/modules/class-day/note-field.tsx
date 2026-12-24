'use client';
import {useCallback, useEffect, useRef, useState} from 'react';
import {DayCallError, track} from './client';

/**
 * A text box that saves itself: shortly after typing stops, on leaving the box, and when the sheet closes.
 * `value` is what the server holds. If it changed on another screen, both texts are shown and the teacher picks one.
 */
export function NoteField({value, label, placeholder, rows = 1, max, onSave}: {value: string; label: string; placeholder?: string; rows?: number; max: number; onSave: (text: string, before: string) => Promise<void>}) {
  const [text, setText] = useState(value), [error, setError] = useState(''), [other, setOther] = useState<string | null>(null);
  const live = useRef({text: value, base: value, busy: false, held: false, onSave}), timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {live.current.onSave = onSave;});
  const save = useCallback(async () => {
    const now = live.current;
    clearTimeout(timer.current);
    if (now.busy || now.held || now.text.trim() === now.base.trim()) return;
    const sent = now.text.trimEnd();
    now.busy = true;
    try {await track(now.onSave(sent, now.base)); now.base = sent; setError('');}
    catch (e) {
      if (e instanceof DayCallError && e.code === 'TEXT_CHANGED') {now.held = true; setOther(e.current ?? ''); setError('');}
      else setError(e instanceof Error ? e.message : '저장하지 못했어요.');
      return;
    } finally {now.busy = false;}
    // Typed on while the save was on its way.
    if (now.text.trimEnd() !== sent) timer.current = setTimeout(() => void save(), 600);
  }, []);
  // A newer text from the server is taken only while nothing here is unsaved.
  useEffect(() => {const now = live.current; if (!now.busy && !now.held && now.text.trim() === now.base.trim()) {now.text = now.base = value; setText(value);}}, [value]);
  useEffect(() => {const leave = () => void save(); window.addEventListener('pagehide', leave); return () => {window.removeEventListener('pagehide', leave); leave();};}, [save]);
  const type = (next: string) => {live.current.text = next; setText(next); clearTimeout(timer.current); timer.current = setTimeout(() => void save(), 1200);};
  function pick(mine: boolean) {
    const now = live.current;
    now.held = false; now.base = other ?? '';
    if (!mine) {now.text = now.base; setText(now.base);}
    setOther(null); void save();
  }
  return <div className="cd-note">
    <textarea value={text} rows={rows} maxLength={max} aria-label={label} placeholder={placeholder} onChange={e => type(e.target.value)} onBlur={() => void save()}/>
    {error && <p className="wsp-error" role="alert">{error} <button type="button" className="cd-link" onClick={() => void save()}>다시 저장</button></p>}
    {other !== null && <div className="cd-conflict" role="alert"><p>다른 화면에서 먼저 바뀌었어요: <b>{other || '(지워짐)'}</b></p><button type="button" className="cd-link" onClick={() => pick(true)}>지금 적은 글로</button><button type="button" className="cd-link" onClick={() => pick(false)}>바뀐 글로</button></div>}
  </div>;
}
