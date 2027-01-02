'use client';
import {useCallback, useEffect, useRef, useState} from 'react';
import {coloringApi, said} from './client';
import type {Shape} from './engine/size';
import {Back, ShareTask} from './teacher';

export type TaskCard = {id: string; title: string; status: 'open' | 'closed'; shape: Shape; cells: number; small: string | null; started: number; done: number; room: {id: string; title: string} | null; board: {id: string; title: string} | null; createdAt: string};
type Pupil = {id: string; number: number; name: string; character: string; progress: number; status: 'drawing' | 'done' | null; thumb: string | null; image: string | null; hung: boolean; posted: boolean};
type Detail = {class: {id: string; name: string}; task: TaskCard & {classId: string}; students: Pupil[]};
type Places = {rooms: {id: string; title: string}[]; boards: {id: string; title: string}[]; room: {id: string; title: string} | null; board: {id: string; title: string} | null};
type Hung = {room: {id: string; title: string}; hung: number; left: number; failed: number; reason: string | null};
type Kind = 'room' | 'board';

/** 나눠 준 컬러링 하나: 누가 얼마나 칠했는지 보고, 다 한 그림을 전시실이나 참여보드에 올린다. */
export function TaskView({taskId, onBack}: {taskId: string; onBack: () => void}) {
  const [data, setData] = useState<Detail | null>(null), [error, setError] = useState(''), [note, setNote] = useState<{text: string; href?: string; label?: string} | null>(null), [asking, setAsking] = useState<Kind | null>(null), [look, setLook] = useState<string | null>(null), [sure, setSure] = useState(false), [busy, setBusy] = useState(false);
  const load = useCallback(async () => {try {setData(await coloringApi<Detail>(`tasks/${taskId}`)); setError('');} catch (cause) {setError(said(cause));}}, [taskId]);
  useEffect(() => {void load();}, [load]);
  // 아이들이 칠하는 동안 화면을 켜 두면 20초마다 새로 본다.
  const open = data?.task.status === 'open';
  useEffect(() => {if (!open) return; const timer = setInterval(() => {if (document.visibilityState === 'visible') void load();}, 20_000); return () => clearInterval(timer);}, [open, load]);
  if (!data) return <><Back onClick={onBack}>컬러링</Back>{error ? <p className="clr-bad" role="alert">{error} <button type="button" onClick={() => void load()}>다시 불러오기</button></p> : <p className="clr-quiet" role="status">불러오는 중이에요</p>}</>;
  const {task, students} = data, done = students.filter(student => student.status === 'done'), fresh = (kind: Kind) => done.filter(student => kind === 'room' ? !student.hung : !student.posted).length, shown = done.find(student => student.id === look);
  const turn = async (status: 'open' | 'closed') => {setBusy(true); try {await coloringApi(`tasks/${task.id}`, 'PATCH', {status}); await load();} catch (cause) {setError(said(cause));} finally {setBusy(false);}};
  const remove = async () => {setBusy(true); try {await coloringApi(`tasks/${task.id}`, 'DELETE'); onBack();} catch (cause) {setError(said(cause)); setBusy(false);}};
  const step = (by: number) => {const index = done.findIndex(student => student.id === look); setLook(done[(index + by + done.length) % done.length].id);};
  return <><Back onClick={onBack}>컬러링</Back>
    <header className="clr-task">{task.small && <img src={task.small} alt=""/>}<div><h1>{task.title}</h1><p>{data.class.name} · {students.length}명 중 <b>{task.done}명</b>이 냈어요{task.status === 'closed' ? ' · 마친 컬러링' : ''}</p>
      <div className="clr-row">
        <button type="button" className={done.length && !fresh('room') ? 'clr-plain' : 'clr-go'} disabled={!done.length} onClick={() => setAsking('room')}>{!done.length ? '다 한 그림이 모이면 전시해요' : fresh('room') ? `그림 ${fresh('room')}점 전시실에 걸기` : '전시실에 모두 걸었어요'}</button>
        <button type="button" className="clr-plain" disabled={!done.length} onClick={() => setAsking('board')}>참여보드에 올리기</button>
        {task.status === 'open' && <ShareTask taskId={task.id} title={task.title}/>}
      </div></div></header>
    {error && <p className="clr-bad" role="alert">{error}</p>}
    {note && <p className="clr-good" role="status">{note.text}{note.href && <a href={note.href}>{note.label}</a>}</p>}
    {(task.room || task.board) && !note && <p className="clr-quiet">{task.room && <a href={`/teacher/exhibitions?exhibition=${task.room.id}`}>전시실 「{task.room.title}」 보기</a>}{task.board && <a href={`/teacher/boards?board=${task.board.id}&classId=${task.classId}`}>참여보드 「{task.board.title}」 보기</a>}</p>}
    <ul className="clr-grid is-pupils">{students.map(student => <li key={student.id} className={student.status === 'done' ? 'is-done' : ''}>{student.status === 'done'
      ? <button type="button" className="clr-card" onClick={() => setLook(student.id)}><span className="clr-pic">{student.thumb && <img src={student.thumb} alt={`${student.name} 그림 크게 보기`} loading="lazy"/>}</span><strong>{student.number}. {student.name}</strong><small className="is-done">{student.hung ? '걸렸어요' : '냈어요'}</small></button>
      : <div className="clr-card"><span className="clr-pic is-empty"><i style={{width: `${student.progress}%`}}/><em>{student.status ? `${student.progress}%` : '아직'}</em></span><strong>{student.number}. {student.name}</strong><small>{student.status ? '칠하고 있어요' : '시작 전'}</small></div>}</li>)}</ul>
    <div className="clr-end">{task.status === 'open' ? <button type="button" className="clr-text" disabled={busy} onClick={() => void turn('closed')}>그만 칠하게 하기</button> : <button type="button" className="clr-text" disabled={busy} onClick={() => void turn('open')}>다시 칠하게 하기</button>}
      {sure ? <span className="clr-sure"><span>목록에서 지울까요? 전시실과 보드에 올린 그림은 남아요.</span><button type="button" disabled={busy} onClick={() => void remove()}>지우기</button><button type="button" onClick={() => setSure(false)}>그대로 두기</button></span> : <button type="button" className="clr-text" onClick={() => setSure(true)}>컬러링 지우기</button>}</div>
    {asking && <PlaceSheet kind={asking} task={task} count={fresh(asking)} total={done.length} onClose={() => setAsking(null)} onDone={next => {setAsking(null); setNote(next); void load();}}/>}
    {shown && <div className="clr-over" onClick={event => {if (event.target === event.currentTarget) setLook(null);}}><section className="clr-sheet is-wide" role="dialog" aria-modal="true" aria-label={`${shown.name} 그림`}><h2>{shown.name}</h2>{shown.image && <img src={shown.image} alt={`${shown.name}이 칠한 ${task.title}`}/>}<div className={done.length > 1 ? 'is-three' : ''}><button type="button" autoFocus onClick={() => setLook(null)}>닫기</button>{done.length > 1 && <><button type="button" onClick={() => step(-1)}>앞 친구</button><button type="button" className="is-main" onClick={() => step(1)}>다음 친구 보기</button></>}</div></section></div>}
  </>;
}

/** 어디에 걸지 고르고, 다 걸릴 때까지 몇 점씩 이어서 건다. */
function PlaceSheet({kind, task, count, total, onClose, onDone}: {kind: Kind; task: TaskCard & {classId: string}; count: number; total: number; onClose: () => void; onDone: (note: {text: string; href?: string; label?: string}) => void}) {
  const room = kind === 'room', [places, setPlaces] = useState<Places | null>(null), [pick, setPick] = useState(''), [step, setStep] = useState(''), [error, setError] = useState(''), stop = useRef(false);
  useEffect(() => {
    stop.current = false;
    coloringApi<Places>(`tasks/${task.id}/places`).then(next => {setPlaces(next); const before = room ? next.room : next.board, list = room ? next.rooms : next.boards; setPick(before && list.some(item => item.id === before.id) ? before.id : '');}).catch(cause => setError(said(cause)));
    return () => {stop.current = true;};
  }, [task.id, room]);
  const list = (room ? places?.rooms : places?.boards) ?? [], before = room ? places?.room : places?.board, much = pick && pick === before?.id ? count : total;
  const go = async () => {
    setError(''); setStep(room ? '그림을 거는 중이에요' : '그림을 올리는 중이에요');
    try {
      if (!room) {
        const made = await coloringApi<{board: {id: string; title: string}; posted: number}>(`tasks/${task.id}/board`, 'POST', pick ? {boardId: pick} : {});
        return onDone({text: made.posted ? `그림 ${made.posted}점을 참여보드에 올렸어요. ` : '새로 올릴 그림이 없어요. ', href: `/teacher/boards?board=${made.board.id}&classId=${task.classId}`, label: '참여보드 보기'});
      }
      let hung = 0, roomId = pick, last: Hung | null = null;
      for (let round = 0; round < 60; round++) {
        last = await coloringApi<Hung>(`tasks/${task.id}/hang`, 'POST', roomId ? {roomId} : {}); hung += last.hung; roomId = last.room.id;
        if (stop.current) return;
        if (!last.left || !last.hung) break;
        setStep(`${hung}점 걸었어요. ${last.left}점 남았어요`);
      }
      onDone({text: `${hung ? `그림 ${hung}점을 전시실에 걸었어요.` : '새로 걸 그림이 없어요.'}${last?.failed ? ` ${last.failed}점은 걸지 못했어요. ${last.reason ?? ''}` : ''} `, href: `/teacher/exhibitions?exhibition=${roomId}`, label: '전시실 보기'});
    } catch (cause) {setError(said(cause)); setStep('');}
  };
  return <div className="clr-over"><section className="clr-sheet" role="dialog" aria-modal="true" aria-label={room ? '전시실에 걸기' : '참여보드에 올리기'}><h2>{room ? '어느 전시실에 걸까요?' : '어느 보드에 올릴까요?'}</h2>
    <fieldset className="clr-places" disabled={!!step}>
      <label><input type="radio" name="place" checked={!pick} onChange={() => setPick('')}/><span><b>{before && !list.some(item => item.id === before.id) ? '다시 새로 만들기' : room ? '돌숨 전시실 새로 만들기' : '새 참여보드 만들기'}</b><small>「{task.title}」 이름으로 생겨요. 우리 반 아이들도 바로 볼 수 있어요.</small></span></label>
      {list.map(item => <label key={item.id}><input type="radio" name="place" checked={pick === item.id} onChange={() => setPick(item.id)}/><span><b>{item.title}</b>{item.id === before?.id && <small>지난번에 {room ? '건 전시실' : '올린 보드'}</small>}</span></label>)}
    </fieldset>
    {error && <p className="is-bad" role="alert">{error}</p>}
    <div><button type="button" disabled={!!step} onClick={onClose}>닫기</button><button type="button" className="is-main" disabled={!!step || !places} onClick={() => void go()}>{step || (much ? `그림 ${much}점 ${room ? '걸기' : '올리기'}` : '새로 낸 그림이 없어요')}</button></div></section></div>;
}
