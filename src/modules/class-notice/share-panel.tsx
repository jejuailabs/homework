'use client';
import {useEffect, useState} from 'react';
import QRCode from 'qrcode';
import {Check, Copy, LoaderCircle, MessageSquare, QrCode, RefreshCw} from 'lucide-react';
import {message, noticeApi} from './parts';
import {SHARE_DEFAULT_DAYS, seoulDay, dayLabel, smsHref, smsText} from './policy';

export type Share = {path: string; expiresAt: string; createdAt: string; views: number};
const PERIODS = [{days: 30, label: '한 달'}, {days: SHARE_DEFAULT_DAYS, label: '석 달'}, {days: 200, label: '여섯 달 남짓'}];

/** 학부모 링크 만들기·보여 주기·닫기. 문자는 선생님 휴대폰의 문자 앱이 보내고, 학부모 번호는 어디에도 저장하지 않는다. */
export default function SharePanel({classId, className, date, share, onChange}: {classId: string; className: string; date?: string; share: Share | null; onChange: (share: Share | null) => void}) {
  const [days, setDays] = useState(SHARE_DEFAULT_DAYS), [qr, setQr] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState(''), [copied, setCopied] = useState(''), [asking, setAsking] = useState<'' | 'new' | 'close'>('');
  const url = share ? new URL(share.path, window.location.origin).href : '', sms = share ? smsText(className, url, date) : '';
  useEffect(() => {
    let alive = true; setQr('');
    if (url) QRCode.toDataURL(url, {width: 640, margin: 2, errorCorrectionLevel: 'M'}).then(image => {if (alive) setQr(image);}).catch(() => {if (alive) setError('QR을 만들지 못했어요. 링크를 복사해 주세요.');});
    return () => {alive = false;};
  }, [url]);
  async function act(method: 'POST' | 'DELETE') {
    if (busy) return;
    setBusy(true); setError(''); setCopied('');
    try {onChange((await noticeApi<{share: Share | null}>(`classes/${classId}/share`, method, method === 'POST' ? {days} : undefined)).share); setAsking('');}
    catch (cause) {setError(message(cause));} finally {setBusy(false);}
  }
  const copy = (text: string, what: string) => navigator.clipboard.writeText(text).then(() => {setCopied(what); setError('');}).catch(() => setError('복사하지 못했어요. 아래 주소를 길게 눌러 복사해 주세요.'));
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1, phone = ios || /Android/.test(navigator.userAgent);
  const period = <div className="cn-choice" role="group" aria-label="링크 기간">{PERIODS.map(row => <button key={row.days} type="button" aria-pressed={days === row.days} onClick={() => setDays(row.days)}>{row.label}</button>)}</div>;
  return <div className="cn-share">
    <p className="cn-quiet">학부모가 로그인 없이 <b>최근 2주의 반 전체 알림장</b>을 읽는 주소예요. 학급에 하나라서 한 번만 보내면 계속 쓸 수 있어요. 일부 학생에게 보낸 알림장과 학생 이름은 나오지 않아요.</p>
    {!share ? <>
      {period}
      <button type="button" className="ws-button ws-button-primary" disabled={busy} onClick={() => void act('POST')}>{busy ? <LoaderCircle className="ws-spin" size={17}/> : <QrCode size={17}/>}링크와 QR 만들기</button>
    </> : <>
      <div className="cn-share-main">
        {qr ? <img src={qr} alt="학부모 알림장 QR" width={180} height={180}/> : <span className="cn-qr-wait"><LoaderCircle className="ws-spin" size={22}/></span>}
        <div>
          <input readOnly aria-label="학부모 링크" value={url} onFocus={event => event.target.select()}/>
          <div className="cn-row">
            {phone && <a className="ws-button ws-button-primary" href={smsHref(sms, ios)}><MessageSquare size={17}/>문자 앱 열기</a>}
            <button type="button" className={`ws-button ${phone ? 'ws-button-light' : 'ws-button-primary'}`} onClick={() => void copy(url, 'link')}>{copied === 'link' ? <Check size={17}/> : <Copy size={17}/>}{copied === 'link' ? '복사했어요' : '링크 복사'}</button>
            <button type="button" className="ws-button ws-button-light" onClick={() => void copy(sms, 'sms')}>{copied === 'sms' ? <Check size={17}/> : <Copy size={17}/>}{copied === 'sms' ? '복사했어요' : '문자 글 복사'}</button>
          </div>
          <p className="cn-quiet">{dayLabel(seoulDay(Date.parse(share.expiresAt)))}까지 열려요 · 지금까지 {share.views}번 열어 봤어요</p>
          {!phone && <p className="cn-quiet">휴대폰에서 이 화면을 열면 문자 앱에 링크를 채워 바로 보낼 수 있어요.</p>}
        </div>
      </div>
      {asking ? <div className="cn-ask" role="alertdialog" aria-label={asking === 'new' ? '새 링크 만들기' : '링크 닫기'}>
        <p>{asking === 'new' ? '새 링크를 만들면 지금 링크와 QR은 바로 닫혀요. 학부모에게 다시 보내야 해요.' : '지금 링크를 받은 학부모는 알림장을 더 볼 수 없게 돼요.'}</p>
        {asking === 'new' && period}
        <div className="cn-row"><button type="button" className="ws-button ws-button-primary" disabled={busy} onClick={() => void act(asking === 'new' ? 'POST' : 'DELETE')}>{busy && <LoaderCircle className="ws-spin" size={16}/>}{asking === 'new' ? '새로 만들기' : '링크 닫기'}</button><button type="button" className="ws-button ws-button-light" disabled={busy} onClick={() => setAsking('')}>취소</button></div>
      </div> : <div className="cn-row"><button type="button" className="cn-text" onClick={() => setAsking('new')}><RefreshCw size={15}/>새 링크로 바꾸기</button><button type="button" className="cn-text" onClick={() => setAsking('close')}>링크 닫기</button></div>}
    </>}
    {error && <p className="cn-error" role="alert">{error}</p>}
  </div>;
}
