'use client';
import {useEffect, useRef, useState} from 'react';
import './styles.css';

/** `student`: 우리 반 학생이 들어오는 화면. `teacher`: 동료 선생님에게 이 앱을 알려 주는 주소. */
export type ShareTarget = {title: string; path: string; to: 'student' | 'teacher'};

/** QR은 이 기기에서만 그린다. 주소를 바깥 QR 서비스에 보내지 않는다. */
function useQr(url: string) {
  const [image, setImage] = useState('');
  useEffect(() => {
    let alive = true; setImage('');
    if (url) import('qrcode').then(code => code.toDataURL(url, {width: 960, margin: 1, errorCorrectionLevel: 'M', color: {dark: '#14211b', light: '#ffffff'}})).then(data => {if (alive) setImage(data);}).catch(() => {});
    return () => {alive = false;};
  }, [url]);
  return image;
}

export function ShareSheet({target, close}: {target: ShareTarget; close: () => void}) {
  const dialog = useRef<HTMLDialogElement>(null), [big, setBig] = useState(false), [note, setNote] = useState(''), [url, setUrl] = useState(''), [canSend, setCanSend] = useState(false);
  useEffect(() => {setUrl(new URL(target.path, window.location.origin).href); setCanSend(typeof navigator.share === 'function'); dialog.current?.showModal();}, [target.path]);
  const qr = useQr(url), student = target.to === 'student', text = student ? `${target.title} · 우리 반에서 같이 해요` : `${target.title} · 수업에서 써 보세요`;
  const copy = () => navigator.clipboard.writeText(url).then(() => setNote('링크를 복사했어요. 붙여 넣으면 돼요.')).catch(() => setNote('복사하지 못했어요. 아래 주소를 길게 눌러 복사해 주세요.'));
  const send = () => navigator.share({title: target.title, text, url}).catch(error => {if ((error as Error).name !== 'AbortError') void copy();});
  return <dialog ref={dialog} className={`as-sheet${big ? ' is-big' : ''}`} aria-label={`${target.title} 공유하기`} onCancel={event => {if (big) {event.preventDefault(); setBig(false);}}} onClose={close} onClick={event => {if (event.target === event.currentTarget) dialog.current?.close();}}>
    {big ? <button type="button" className="as-stage" onClick={() => setBig(false)}><strong>{target.title}</strong>{qr && <img src={qr} alt="큰 QR 코드"/>}<span>{url.replace(/^https?:\/\//, '')}</span><small>누르면 작아져요</small></button>
    : <div className="as-body">
      <header><h2>{target.title}</h2><button type="button" onClick={() => dialog.current?.close()}>닫기</button></header>
      <p>{student ? '우리 반 학생이 들어오는 주소예요. 평소 쓰던 입장 코드로 들어와요.' : '동료 선생님에게 이 앱을 알려 주는 주소예요. 선생님 로그인이 필요하고, 우리 반 자료는 보이지 않아요.'}</p>
      <div className="as-qr">{qr ? <img src={qr} alt={`${target.title} QR 코드`}/> : <span/>}<div><u>{url.replace(/^https?:\/\//, '')}</u><button type="button" onClick={() => setBig(true)}>QR 크게 띄우기</button></div></div>
      <div className="as-actions"><button type="button" className="is-main" onClick={() => void copy()}>링크 복사</button>{canSend && <button type="button" onClick={() => void send()}>{student ? '학급방에 보내기' : '메신저로 보내기'}</button>}</div>
      <p className="as-note" role="status">{note}</p>
    </div>}
  </dialog>;
}

export default function ShareButton({target, className = 'as-button', label = '공유'}: {target: ShareTarget; className?: string; label?: string}) {
  const [open, setOpen] = useState(false);
  return <><button type="button" className={className} aria-label={`${target.title} 공유하기`} onClick={() => setOpen(true)}>{label}</button>{open && <ShareSheet target={target} close={() => setOpen(false)}/>}</>;
}
