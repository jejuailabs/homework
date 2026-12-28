'use client';
import {useEffect, useMemo, useRef, useState} from 'react';
import {Check, DoorOpen, ImageOff, LoaderCircle, Plus, RotateCcw, TriangleAlert, X} from 'lucide-react';
import {DEFAULT_HALL, HALL_KINDS, HALL_TEXT} from '@/lib/exhibition-halls';
import {attachmentLink} from '@/modules/attachments/policy';
import {ONE_SPACE, assign, type HangPlanItem, type HangRoom, type HangState} from './policy';
import {OFFLINE, type HangFlow, type HangPhoto, type Hangs} from './use-hangs';
import './styles.css';

/** One card from "어느 전시실로?" to "걸었어요": the room, the filled rows to look over, one save, then the progress. */
type RoomRow = {id: string; title: string; className: string; artworkCount?: number; status: string};
type ClassRow = {id: string; name: string};
const roomLink = (id: string) => `/teacher/exhibitions?exhibition=${encodeURIComponent(id)}`;
const ROOMS_SHOWN = 5;
/** Each step changes the card's height: bring its first line to the top of the chat, or as near as the chat goes. */
function useShown(step: unknown) {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = card.current, list = el?.closest('.bp-messages');
    if (el && list) list.scrollTo({top: list.scrollTop + el.getBoundingClientRect().top - list.getBoundingClientRect().top - 48, behavior: 'smooth'});
  }, [step]);
  return card;
}

function RoomPicker({count, error, onPick, onCancel}: {count: number; error: string; onPick: (room: HangRoom) => void; onCancel: () => void}) {
  const [rooms, setRooms] = useState<RoomRow[] | null>(null), [classes, setClasses] = useState<ClassRow[]>([]), [failed, setFailed] = useState(''), [all, setAll] = useState(false);
  const [creating, setCreating] = useState(false), [classId, setClassId] = useState(''), [title, setTitle] = useState(''), [theme, setTheme] = useState<string>(DEFAULT_HALL), [turn, setTurn] = useState(0);
  useEffect(() => {
    let alive = true;
    fetch('/api/exhibitions', {cache: 'no-store'}).catch(() => {throw new Error(OFFLINE);}).then(async response => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || '전시실을 불러오지 못했어요.');
      if (!alive) return;
      const rows = (data.exhibitions ?? []) as RoomRow[], own = (data.classes ?? []) as ClassRow[];
      setRooms(rows); setClasses(own); setClassId(own[0]?.id ?? ''); setCreating(!rows.length);
    }).catch(cause => {if (alive) setFailed((cause as Error).message);});
    return () => {alive = false;};
  }, [turn]);
  const shown = all ? rooms ?? [] : (rooms ?? []).slice(0, ROOMS_SHOWN), card = useShown(`${!!rooms}${creating}`);
  return <div className="hg-card" ref={card}>
    <div className="hg-head"><strong>전시실 고르기</strong><small>사진 {count}장</small></div>
    {(error || failed) && <p className="hg-error" role="alert"><TriangleAlert size={14}/>{error || failed}</p>}
    {failed ? <button type="button" className="hg-new" onClick={() => {setFailed(''); setTurn(turn + 1);}}><RotateCcw size={15}/>전시실 다시 불러오기</button> : !rooms ? <p className="hg-line" role="status"><LoaderCircle className="spin" size={14}/>전시실을 불러오는 중…</p> : <>
      {!creating && shown.length > 0 && <div className="hg-rooms">{shown.map(room => <button type="button" key={room.id} onClick={() => onPick({id: room.id})}>
        <span><b>{room.title}</b><small>{room.className} · 작품 {room.artworkCount ?? 0}점{room.status === 'closed' ? ' · 마감' : room.status === 'draft' ? ' · 준비 중' : ''}</small></span><DoorOpen size={16} aria-hidden="true"/>
      </button>)}</div>}
      {!creating && rooms.length > ROOMS_SHOWN && !all && <button type="button" className="hg-text" onClick={() => setAll(true)}>전시실 {rooms.length - ROOMS_SHOWN}개 더 보기</button>}
      {!creating ? <button type="button" className="hg-new" onClick={() => setCreating(true)}><Plus size={15}/>새 전시실 열어서 넣기</button> : !classes.length ? <p className="hg-line">먼저 학급을 만들어 주세요.</p> : <form className="hg-form" onSubmit={event => {event.preventDefault(); if (title.trim() && classId) onPick({classId, title: title.trim(), theme});}}>
        <label>새 전시실 이름<input value={title} maxLength={120} placeholder="예: 봄동산 그리기" onChange={event => setTitle(event.target.value)}/></label>
        <div className="hg-pair">
          <label>학급<select value={classId} onChange={event => setClassId(event.target.value)}>{classes.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
          <label>전시관<select value={theme} onChange={event => setTheme(event.target.value)}>{HALL_KINDS.map(kind => <option key={kind} value={kind}>{HALL_TEXT[kind].ko}</option>)}</select></label>
        </div>
        <button type="submit" className="button primary" disabled={!title.trim()}><Check size={14}/>이 전시실에 넣기</button>
      </form>}
    </>}
    <div className="hg-actions">{creating && !!rooms?.length && <button type="button" className="hg-text" onClick={() => setCreating(false)}>있는 전시실에서 고르기</button>}<button type="button" className="button soft" onClick={onCancel}>그만두기</button></div>
  </div>;
}

/** The small picture made when the photo was attached; after a reload the stored original stands in for it. */
function Thumb({photo, id, big}: {photo?: HangPhoto; id: string; big?: boolean}) {
  const [broken, setBroken] = useState(false);
  if (broken) return <span className="hg-noimage"><ImageOff size={18} aria-hidden="true"/></span>;
  return <img src={photo?.preview ?? attachmentLink(id)} alt="" loading="lazy" decoding="async" className={big ? 'is-big' : undefined} onError={() => setBroken(true)}/>;
}

function Row({item, photo, flow, hangs}: {item: HangPlanItem; photo?: HangPhoto; flow: HangFlow; hangs: Hangs}) {
  const [big, setBig] = useState(false), students = flow.plan!.students, id = item.attachmentId;
  const student = students.find(row => row.id === item.studentId), others = useMemo(() => new Set(flow.items.filter(row => row.attachmentId !== id).map(row => row.studentId).filter(Boolean)), [flow.items, id]);
  const change = (patch: Partial<HangPlanItem>) => hangs.edit(flow.key, items => items.map(row => row.attachmentId === id ? {...row, ...patch} : row));
  return <li className={!item.studentId ? 'is-check' : undefined}>
    <button type="button" className="hg-thumb" aria-expanded={big} aria-label={`${item.name} ${big ? '작게' : '크게'} 보기`} onClick={() => setBig(!big)}><Thumb photo={photo} id={id}/></button>
    <div className="hg-fields">
      <input value={item.title} maxLength={120} aria-label="작품 이름" placeholder="작품 이름" onChange={event => change({title: event.target.value})}/>
      <select value={item.studentId} aria-label="학생" onChange={event => hangs.edit(flow.key, items => assign(items, id, students.find(row => row.id === event.target.value) ?? null))}>
        <option value="">{!item.studentId && item.artistName ? `${item.artistName} (명단에 없음)` : flow.naming === 'busy' && !item.studentId ? '이름 읽는 중…' : '학생 고르기 (이름 없이 걸기)'}</option>
        {students.map(row => <option key={row.id} value={row.id}>{row.number}번 {row.name}{others.has(row.id) ? ' · 다른 사진' : row.hasWork ? ' · 작품 있음' : ''}</option>)}
      </select>
    </div>
    <button type="button" className="hg-remove" aria-label={`${item.name} 빼기`} onClick={() => hangs.edit(flow.key, items => items.filter(row => row.attachmentId !== id))}><X size={15}/></button>
    {student?.hasWork && <div className="hg-conflict">
      <span>{student.name} 학생은 이미 작품이 있어요.</span>
      <div role="group" aria-label="이미 있는 작품">
        <button type="button" aria-pressed={!item.replace} onClick={() => change({replace: false})}>옆에 걸기</button>
        <button type="button" aria-pressed={item.replace} onClick={() => change({replace: true})}>바꾸기</button>
      </div>
      <small>{item.replace ? '전에 걸린 작품은 지워지고 이 사진이 걸려요.' : '전에 걸린 작품은 그대로 두고 이름만 적어 걸어요.'}</small>
    </div>}
    {big && <div className="hg-big"><Thumb photo={photo} id={id} big/></div>}
  </li>;
}

function CheckCard({flow, hangs}: {flow: HangFlow; hangs: Hangs}) {
  const plan = flow.plan!, items = flow.items, saving = flow.stage === 'saving', named = items.filter(item => item.studentId).length, total = plan.room.works + items.length;
  const photos = useMemo(() => new Map(flow.photos.map(photo => [photo.id, photo])), [flow.photos]);
  // Only worth a choice when the photos carry their own days.
  const dated = plan.items.some(item => item.artworkDate !== plan.today), untitled = items.some(item => !item.title.trim()), card = useShown(plan);
  return <div className="hg-card" ref={card}>
    <div className="hg-head"><strong>{plan.room.title}</strong><small>{plan.room.className} · 사진 {items.length}장{plan.room.id ? '' : ' · 새 전시실'}</small><button type="button" className="hg-text" disabled={saving} onClick={() => hangs.otherRoom(flow.key)}>전시실 바꾸기</button></div>
    <p className="hg-line" role="status">{flow.naming === 'busy' && <LoaderCircle className="spin" size={13}/>}이름을 찾은 사진 {named}장{named < items.length ? ` · 남은 사진 ${items.length - named}장${flow.naming === 'busy' ? '은 작품에 적힌 이름을 읽는 중이에요' : flow.naming === 'failed' ? '은 이름을 읽지 못했어요. 직접 골라 주세요' : ''}` : ''}</p>
    {flow.already > 0 && <p className="hg-line">이미 이 전시실에 걸린 사진 {flow.already}장은 뺐어요.</p>}
    {total > ONE_SPACE && <p className="hg-line is-note"><TriangleAlert size={13}/>모두 {total}점이 되어 한 공간({ONE_SPACE}점)을 넘어요. 나머지는 다음 공간에 걸려요.</p>}
    <div className="hg-date">
      <span>날짜</span>
      {dated && <button type="button" aria-pressed={flow.sameDay === null} onClick={() => hangs.setDay(flow.key, null)}>사진 찍은 날</button>}
      {dated && flow.sameDay === null ? <button type="button" aria-pressed={false} onClick={() => hangs.setDay(flow.key, plan.today)}>모두 같은 날</button> : <input type="date" value={flow.sameDay ?? plan.today} aria-label="작품 날짜" onChange={event => {if (event.target.value) hangs.setDay(flow.key, event.target.value);}}/>}
    </div>
    <ol className="hg-list" aria-label="걸 사진">{items.map(item => <Row key={item.attachmentId} item={item} photo={photos.get(item.attachmentId)} flow={flow} hangs={hangs}/>)}</ol>
    {flow.error && <p className="hg-error" role="alert"><TriangleAlert size={14}/>{flow.error}</p>}
    <div className="hg-actions"><small>{plan.room.hidden ? '준비 중인 전시실이라 학생에게는 아직 안 보여요.' : '걸면 학생 화면에 바로 보여요.'}</small>
      <button type="button" className="button soft" disabled={saving} onClick={() => hangs.cancel(flow.key)}>취소</button>
      <button type="button" className="button primary" disabled={saving || !items.length || untitled} onClick={() => hangs.save(flow.key)}>{saving ? <LoaderCircle className="spin" size={14}/> : <Check size={14}/>}{items.length}장 걸기</button>
    </div>
  </div>;
}

function Progress({flow, hangs}: {flow: HangFlow; hangs: Hangs}) {
  const state = flow.state, total = state?.total ?? flow.items.length, done = state?.done ?? 0, failed = state?.failed ?? [], finished = flow.stage === 'finished', paused = flow.stage === 'paused', card = useShown(flow.stage);
  return <div ref={card} className={`hg-card${finished && !failed.length ? ' is-done' : ''}`}>
    <div className="hg-head"><strong>{state?.room.title ?? flow.plan?.room.title}</strong><small>{state?.room.className ?? flow.plan?.room.className}</small></div>
    <p className="hg-line" role="status">{finished ? <Check size={14}/> : paused ? <TriangleAlert size={14}/> : <LoaderCircle className="spin" size={14}/>}{finished ? done ? `사진 ${done}장을 걸었어요.` : '사진을 걸지 못했어요.' : `${total}장 중 ${done}장 걸었어요.`}</p>
    {!finished && <progress max={total || 1} value={done + failed.length} aria-label="사진 걸기"/>}
    {!finished && !paused && <p className="hg-line is-soft">창을 닫아도 괜찮아요. 남은 사진은 베리를 다시 열면 이어서 걸 수 있어요.</p>}
    {paused && flow.error && <p className="hg-error" role="alert">{flow.error}</p>}
    {failed.length > 0 && <ul className="hg-failed">{failed.map(row => <li key={row.attachmentId}><b>{row.artistName || row.title || '사진'}</b>{row.reason}</li>)}</ul>}
    {(finished || paused) && <div className="hg-actions">
      {(paused || failed.length > 0) && <button type="button" className="button soft" onClick={() => hangs.again(flow.key)}><RotateCcw size={14}/>{failed.length && finished ? `못 건 ${failed.length}장 다시 걸기` : '다시 시도'}</button>}
      {state && done > 0 && <a className="button primary" href={roomLink(state.room.id)}><DoorOpen size={14}/>전시실 열기</a>}
    </div>}
  </div>;
}

export function HangCard({flow, hangs}: {flow: HangFlow; hangs: Hangs}) {
  if (flow.stage === 'room') return <RoomPicker count={flow.photos.length} error={flow.error} onPick={room => void hangs.pickRoom(flow.key, room)} onCancel={() => hangs.cancel(flow.key)}/>;
  if (flow.stage === 'loading') return <div className="hg-card"><p className="hg-line" role="status"><LoaderCircle className="spin" size={14}/>학생 이름과 날짜를 맞춰 보는 중…</p></div>;
  if (flow.stage === 'cancelled') return <div className="hg-card is-off"><p className="hg-line">걸지 않았어요. 사진은 지우지 않고 보관해 뒀어요.</p></div>;
  if (flow.stage === 'check' || flow.stage === 'saving') return <CheckCard flow={flow} hangs={hangs}/>;
  return <Progress flow={flow} hangs={hangs}/>;
}

/** Batches a closed window left behind: go on, or let them be. */
export function UnfinishedHangs({states, onResume, onDrop}: {states: HangState[]; onResume: (state: HangState) => void; onDrop: (key: string) => void}) {
  return <>{states.map(state => <div className="hg-card" key={state.key} role="status">
    <p className="hg-line"><TriangleAlert size={14}/>「{state.room.title}」에 아직 걸지 못한 사진이 {state.left}장 있어요.</p>
    <div className="hg-actions"><button type="button" className="button soft" onClick={() => onDrop(state.key)}>그만두기</button><button type="button" className="button primary" onClick={() => onResume(state)}><RotateCcw size={14}/>이어서 걸기</button></div>
  </div>)}</>;
}

/** Above the message box once photos are attached: hang them, or have Berry read them. */
export function PhotoChoice({ready, uploading, held, disabled, onHang, onRead}: {ready: number; uploading: number; held: number; disabled: boolean; onHang: () => void; onRead: () => void}) {
  if (!ready && !uploading) return null;
  return <div className="hg-choice" role="group" aria-label="붙인 사진">
    <span>{uploading ? `사진을 올리는 중이에요 (${ready}/${ready + uploading})` : `사진 ${ready}장을 어떻게 할까요?`}</span>
    <div><button type="button" className="button primary" disabled={disabled || uploading > 0} onClick={onHang}>전시실에 넣기</button>
      {held > 0 && <button type="button" className="button soft" disabled={disabled || uploading > 0} onClick={onRead}>내용 읽기</button>}</div>
  </div>;
}
