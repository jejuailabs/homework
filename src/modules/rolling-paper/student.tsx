'use client';
import {useCallback, useEffect, useState} from 'react';
import {ArrowLeft, Check, LoaderCircle, Mails, RefreshCw, Send, Trash2, X} from 'lucide-react';
import Paper, {FontPicker, characterSrc, jerrySrc} from './paper';
import {message, paperApi} from './client';
import {MAX_TEXT, templateOf, type PaperStatus, type TemplateId} from './policy';
import './ui.css';

type Item = {id: string; title: string; template: TemplateId; status: PaperStatus; createdAt: string; wrote: number; friends: number};
type Friend = {id: string; number: number; name: string; character: string};
type Mine = {text: string; font: number; anonymous: boolean; hidden: boolean};
type View = {
  paper: {id: string; title: string; template: TemplateId; anonymous: boolean; status: PaperStatus};
  me: {id: string; name: string; character: string}; friends: Friend[]; mine: Record<string, Mine>;
  received: {teacher: {text: string; font: number} | null; notes: {id: string; text: string; font: number; anonymous: boolean; from: {name: string; character: string} | null}[]} | null;
};

export default function PaperStudent() {
  const [items, setItems] = useState<Item[] | null>(null), [error, setError] = useState(''), [openId, setOpenId] = useState('');
  const load = useCallback(async () => {
    try {const data = await paperApi<{available: boolean; papers: Item[]}>('student'); setItems(data.papers); setError('');} catch (cause) {setError(message(cause));}
  }, []);
  useEffect(() => {void load();}, [load]);
  if (openId) return <div className="ws rpu rpu-student"><StudentPaper key={openId} paperId={openId} onBack={() => {setOpenId(''); void load();}}/></div>;
  return <div className="ws rpu rpu-student">
    <header className="rpu-head"><div><h1>롤링페이퍼</h1><p>친구들에게 고마운 마음을 한마디씩 남겨요. 선생님이 공개하면 내가 받은 쪽지를 볼 수 있어요.</p></div></header>
    {error && <div className="ws-alert" role="alert">{error}<button type="button" onClick={() => void load()}><RefreshCw size={15}/> 다시 시도</button></div>}
    {!items && !error && <div className="ws-inline-loading" role="status"><LoaderCircle className="ws-spin" size={22}/>불러오는 중</div>}
    {items && !items.length && <section className="rpu-hello"><img src={jerrySrc()} alt=""/><div><h2>아직 롤링페이퍼가 없어요</h2><p>선생님이 롤링페이퍼를 열면 여기에 생겨요.</p></div></section>}
    {items && !!items.length && <div className="rpu-cards">{items.map(item => {
      const template = templateOf(item.template);
      return <button type="button" key={item.id} className="rpu-card" onClick={() => setOpenId(item.id)}>
        <span className="rpu-card-art"><img src={jerrySrc(template.jerry)} alt=""/></span>
        <span className="rpu-card-body"><b>{item.title}</b><small>{template.name}</small>
          {item.status === 'revealed'
            ? <span className="rpu-badge is-revealed">내 롤링페이퍼가 도착했어요</span>
            : <><span className="rpu-bar"><i style={{width: `${item.friends ? item.wrote / item.friends * 100 : 0}%`}}/></span><small>친구 {item.friends}명 중 {item.wrote}명에게 썼어요</small></>}
        </span>
      </button>;
    })}</div>}
  </div>;
}

function StudentPaper({paperId, onBack}: {paperId: string; onBack: () => void}) {
  const [view, setView] = useState<View | null>(null), [error, setError] = useState(''), [to, setTo] = useState<Friend | null>(null), [said, setSaid] = useState('');
  const load = useCallback(async () => {
    try {setView(await paperApi<View>(`student/${paperId}`)); setError('');} catch (cause) {setError(message(cause));}
  }, [paperId]);
  useEffect(() => {void load();}, [load]);
  if (!view) return error ? <div className="ws-alert" role="alert">{error}<button type="button" onClick={() => void load()}><RefreshCw size={15}/> 다시 시도</button></div> : <div className="ws-inline-loading" role="status"><LoaderCircle className="ws-spin" size={22}/>불러오는 중</div>;
  const {paper, friends, mine, me, received} = view, template = templateOf(paper.template), wrote = friends.filter(friend => mine[friend.id]).length;
  return <>
    <button type="button" className="rpu-back" onClick={onBack}><ArrowLeft size={17}/>롤링페이퍼 목록</button>
    {received ? <>
      <p className="rpu-said is-big" role="status">🎉 {me.name}에게 온 쪽지 {received.notes.length}장{received.teacher ? ' + 선생님 한마디' : ''}</p>
      <Paper template={paper.template} title={paper.title} recipient={me} teacher={received.teacher}
        notes={received.notes.map(note => ({key: note.id, text: note.text, font: note.font, from: note.from}))}
        stat={`친구 ${received.notes.length}명${received.teacher ? ' + 선생님' : ''}`} empty="이번에는 쪽지가 오지 않았어요."/>
    </> : <>
      <section className={`rpu-write-head rp-paper rp-t-${template.id}`}>
        <img src={jerrySrc(template.jerry)} alt=""/>
        <div><span className="rp-ribbon">{paper.title}</span><b>친구에게 {template.send}를 써요</b>
          <span className="rpu-bar is-big"><i style={{width: `${friends.length ? wrote / friends.length * 100 : 0}%`}}/></span>
          <small>{friends.length}명 중 {wrote}명에게 썼어요{wrote === friends.length && friends.length ? ' · 모두 썼어요! 🎉' : ''}</small></div>
      </section>
      <p className="rpu-said" role="status">{said}</p>
      <p className="rpu-hint">친구를 눌러 쪽지를 써요. 내가 받은 쪽지는 선생님이 공개하면 볼 수 있어요.</p>
      <div className="rpu-friends">{friends.map(friend => {
        const note = mine[friend.id];
        return <button type="button" key={friend.id} className={`rpu-friend${note ? ' is-done' : ''}`} onClick={() => {setTo(friend); setSaid('');}}>
          <img src={characterSrc(friend.character)} alt=""/><b>{friend.name}</b>{note && <Check className="rpu-friend-check" size={18} aria-label="씀"/>}
        </button>;
      })}</div>
    </>}
    {to && !received && <WriteSheet paperId={paperId} anonymousAllowed={paper.anonymous} send={template.send} friend={to} note={mine[to.id]} onClose={() => setTo(null)} onDone={async text => {setTo(null); setSaid(text); await load();}}/>}
  </>;
}

function WriteSheet({paperId, anonymousAllowed, send, friend, note, onClose, onDone}: {paperId: string; anonymousAllowed: boolean; send: string; friend: Friend; note?: Mine; onClose: () => void; onDone: (said: string) => Promise<void>}) {
  const [text, setText] = useState(note?.text ?? ''), [font, setFont] = useState(note?.font ?? 0), [anonymous, setAnonymous] = useState(note?.anonymous ?? false), [busy, setBusy] = useState(false), [error, setError] = useState('');
  useEffect(() => {const key = (event: KeyboardEvent) => {if (event.key === 'Escape') onClose();}; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);}, [onClose]);
  async function save(remove = false) {
    setBusy(true); setError('');
    try {
      await paperApi(`student/${paperId}/notes/${friend.id}`, remove ? 'DELETE' : 'PUT', remove ? undefined : {text, font, anonymous: anonymousAllowed && anonymous});
      await onDone(remove ? `${friend.name}에게 쓴 쪽지를 지웠어요.` : `${friend.name}에게 ${send}를 보냈어요!`);
    } catch (cause) {setError(message(cause)); setBusy(false);}
  }
  return <div className="rpu-sheet-back" role="presentation" onClick={event => {if (event.target === event.currentTarget) onClose();}}>
    <section className="rpu-sheet" role="dialog" aria-modal="true" aria-label={`${friend.name}에게 쪽지 쓰기`}>
      <header><img src={characterSrc(friend.character)} alt=""/><b>{friend.name}에게</b><button type="button" className="rpu-x" aria-label="닫기" onClick={onClose}><X size={20}/></button></header>
      {note?.hidden && <p className="rpu-hint">선생님이 이 쪽지를 잠시 가려 두었어요. 고쳐 쓰면 선생님이 다시 확인해요.</p>}
      <textarea className={`rp-f${font}`} value={text} maxLength={MAX_TEXT} rows={5} autoFocus onChange={event => setText(event.target.value)} placeholder={`${friend.name}에게 고마웠던 일, 멋졌던 점을 적어 봐요.`}/>
      <small className="rpu-count">{[...text].length}/{MAX_TEXT}</small>
      <div className="rpu-field"><span>글씨체</span><FontPicker value={font} onChange={setFont}/></div>
      {anonymousAllowed && <label className="rpu-switch"><input type="checkbox" checked={anonymous} onChange={event => setAnonymous(event.target.checked)}/><span><b>이름 숨기고 보내기</b><small>친구에게는 이름이 안 보여요. 선생님은 볼 수 있어요.</small></span></label>}
      {error && <p className="rpu-error" role="alert">{error}</p>}
      <div className="rpu-actions">
        {note && <button type="button" className="ws-button ws-button-light rpu-danger" disabled={busy} onClick={() => void save(true)}><Trash2 size={16}/>지우기</button>}
        <span className="rpu-grow"/>
        <button type="button" className="ws-button ws-button-primary" disabled={busy || !text.trim()} onClick={() => void save()}>{busy ? <LoaderCircle className="ws-spin" size={17}/> : note ? <Mails size={17}/> : <Send size={17}/>}{note ? '고쳐 보내기' : `${send} 보내기`}</button>
      </div>
    </section>
  </div>;
}
