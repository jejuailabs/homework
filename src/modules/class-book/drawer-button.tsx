'use client';
import {useState} from 'react';
import {BookCheck, BookPlus, LoaderCircle} from 'lucide-react';
import {useDrawer} from './use-drawer';

/** "문집에 담기" for one work or a whole room. Nothing is copied; pressing it again takes the works out. */
export default function DrawerButton({classId, keys, en, className}: {classId: string; keys: string[]; en: boolean; className: string}) {
  const {works, closed, change} = useDrawer(classId), [busy, setBusy] = useState(false), [error, setError] = useState('');
  if (closed || !works || !keys.length) return null;
  const missing = keys.filter(k => !works.has(k)), all = !missing.length, room = keys.length > 1, some = !all && missing.length < keys.length;
  const press = async () => {
    if (busy || (all && room && !window.confirm(en ? `Take these ${keys.length} works out of the class book drawer?` : `이 전시실 작품 ${keys.length}점을 문집 서랍에서 뺄까요? 전시실에는 그대로 남아요.`))) return;
    setBusy(true); setError('');
    try {await change(all ? {remove: keys} : {add: missing});} catch (e) {setError((e as Error).message);} finally {setBusy(false);}
  };
  const label = all ? en ? 'In the class book' : '문집에 담김' : some ? en ? `Add ${missing.length} more to the book` : `문집에 ${missing.length}점 더 담기` : en ? 'Add to the class book' : '문집에 담기';
  return <button type="button" className={className} aria-pressed={all} disabled={busy} title={error || (all ? en ? 'Press to take out' : '다시 누르면 문집 서랍에서 빼요' : undefined)} onClick={() => void press()}>
    {busy ? <LoaderCircle className="spin" size={17}/> : all ? <BookCheck size={17}/> : <BookPlus size={17}/>}{error ? en ? 'Try again' : '다시 담기' : label}</button>;
}
