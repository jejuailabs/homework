'use client';
import {useEffect, useRef, useState} from 'react';
import {AArrowDown, AArrowUp, Maximize, X} from 'lucide-react';
import {KIND_LABELS, dayLabel, type NoticeItem} from './policy';

/** 교실 텔레비전에 띄워 옮겨 쓰는 화면. 글자 크기는 선생님이 맞추고, 학생 이름이나 확인 현황은 나오지 않는다. */
export default function BigScreen({date, items, onClose}: {date: string; items: NoticeItem[]; onClose: () => void}) {
  const box = useRef<HTMLDialogElement>(null), [scale, setScale] = useState(1);
  useEffect(() => {
    const dialog = box.current!;
    if (!dialog.open) dialog.showModal();
    return () => {if (document.fullscreenElement === dialog) void document.exitFullscreen().catch(() => {});};
  }, []);
  const step = (by: number) => setScale(value => Math.min(2, Math.max(.6, Math.round((value + by) * 10) / 10)));
  return <dialog ref={box} className="cn-big" aria-label="교실 화면에 크게 보기" onClose={onClose} style={{'--cn-scale': scale} as React.CSSProperties}>
    <div className="cn-big-bar">
      <button type="button" onClick={() => step(-.1)} disabled={scale <= .6} aria-label="글자 작게"><AArrowDown size={22}/></button>
      <button type="button" onClick={() => step(.1)} disabled={scale >= 2} aria-label="글자 크게"><AArrowUp size={22}/></button>
      <button type="button" className="cn-big-full" onClick={() => void box.current?.requestFullscreen?.().catch(() => {})}><Maximize size={20}/>전체 화면</button>
      <button type="button" onClick={() => box.current?.close()} aria-label="닫기"><X size={22}/></button>
    </div>
    <div className="cn-big-page">
      <h2>{dayLabel(date)} 알림장</h2>
      <ol>{items.map((item, index) => <li key={index}>{item.kind !== 'note' && <span className={`cn-kind is-${item.kind}`}>{KIND_LABELS[item.kind]}</span>}<span>{item.text}</span></li>)}</ol>
    </div>
  </dialog>;
}
