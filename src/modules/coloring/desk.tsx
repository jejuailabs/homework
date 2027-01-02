'use client';
import {useCallback, useEffect, useRef, useState, type CSSProperties} from 'react';
import {createPortal} from 'react-dom';
import {ask} from './engine/crew';
import {DROP_LIMIT, compact, pack, unpack} from './engine/drops';
import {lease, release, type Painter, type Shot} from './engine/painter';
import {WATER, glints, paints, tray} from './engine/paints';
import type {Shape} from './engine/size';
import './ui.css';

type Spot = {x: number; y: number};
/** 칠한 것을 적은 글자와, 도안에서 칠해진 만큼(0~100). */
export type Painted = {drops: string; progress: number};
export type DeskProps = {
  title: string; shape: Shape; line: string; map: string; backup: string; drops?: string; state?: string; locked?: string; doneLabel?: string;
  onChange?: (painted: Painted) => void; onDone?: (painted: Painted, snap: () => Promise<Shot>) => void; onClose: () => void; children?: React.ReactNode;
};
/** 기다리는 화면이 먼저 그려지게 한 박자 쉰다 */
const shown = () => new Promise<void>(done => {requestAnimationFrame(() => setTimeout(done)); setTimeout(done, 150);});

/** 도안 한 장을 펴 놓고 칠하는 책상. 화면 전체를 쓴다. 저장과 제출은 부르는 쪽이 맡는다. */
export default function Desk({title, shape, line, map, backup, drops: first = '', state, locked, doneLabel = '다 했어요', onChange, onDone, onClose, children}: DeskProps) {
  const board = useRef<HTMLDivElement>(null), painter = useRef<Painter | null>(null), strokes = useRef<number[]>([]);
  const [paint, setPaint] = useState(0), paintNow = useRef(0), [ready, setReady] = useState(false), [again, setAgain] = useState(0), [error, setError] = useState('');
  const [count, setCount] = useState(0), [near, setNear] = useState(false), [hint, setHint] = useState(!first), [here, setHere] = useState(false);
  const start = useRef(first), change = useRef(onChange); change.current = onChange;
  const shut = useRef(!!locked); shut.current = !!locked;

  const painted = useCallback((): Painted => {
    const p = painter.current;
    return p ? {drops: pack(p.drops, shape), progress: Math.round(p.progress * 100)} : {drops: start.current, progress: 0};
  }, [shape]);
  const changed = useCallback(() => {
    const p = painter.current;
    if (!p) return;
    if (p.drops.length > DROP_LIMIT - 200) {p.drops = compact(p.drops, (x, y) => p.idAt(x, y)); strokes.current = [];}
    setCount(p.drops.length); setHint(false);
    const now = painted(); start.current = now.drops; change.current?.(now);
  }, [painted]);

  useEffect(() => {
    setHere(true);
    const root = document.documentElement, before = root.style.overflow; root.style.overflow = 'hidden';
    return () => {root.style.overflow = before;};
  }, []);

  useEffect(() => {
    const el = board.current;
    if (!here || !el) return;
    let held: Painter | null = null, watch: ResizeObserver | null = null, gone = false;
    const begin = async () => {
      const page = ask({line, map, backup, shape}); page.catch(() => {});
      await shown();
      if (gone) return;
      let p: Painter;
      try {
        p = held = lease(); el.append(p.canvas);
        p.onlost = () => {setReady(false); setAgain(value => value + 1);};
        await p.ready;
      } catch (problem) {console.warn(problem); if (!gone) setError('이 기기에서는 칠하기 화면이 열리지 않아요. 크롬이나 사파리를 최신으로 바꾸거나 다른 기기로 열어 주세요.'); return;}
      const {line: picture, known} = await page;
      if (gone) return;
      watch = new ResizeObserver(() => p.wake()); watch.observe(el);
      p.room = {left: 0, top: 0, right: 0, bottom: 0}; p.open(picture, known, unpack(start.current, shape));
      if (process.env.NODE_ENV !== 'production') Object.assign(window, {painter: p});
      painter.current = p; setCount(p.drops.length); setNear(false); setReady(true);
    };
    begin().catch(problem => {console.warn(problem); if (!gone) setError('도안을 불러오지 못했어요. 인터넷 연결을 확인하고 다시 열어 주세요.');});
    return () => {gone = true; watch?.disconnect(); painter.current = null; if (held) release(held);};
  }, [here, line, map, backup, shape, again]);

  const touch = useCallback((x: number, y: number, sweep: boolean) => {
    const p = painter.current;
    if (!p || shut.current) return;
    const at = p.toMap(x, y), cell = p.idAt(at.x, at.y), water = paintNow.current === WATER;
    // 쓱 미는 동안에는 빈 칸만 칠한다. 이미 칠한 칸은 톡 눌러야 바뀐다.
    if (!cell || sweep && p.painted(cell) !== water) return;
    if (p.drop(paintNow.current, at.x, at.y)) changed();
  }, [changed]);

  // 손가락 하나는 칠하고, 둘은 옮기고 키운다. 마우스는 바퀴로 키우고 오른쪽 단추로 옮긴다.
  useEffect(() => {
    const el = board.current;
    if (!here || !el) return;
    const down = new Map<number, Spot>(); let from: Spot | null = null, mode: 'none' | 'wait' | 'sweep' | 'move' = 'none';
    const spot = (event: PointerEvent | WheelEvent): Spot => {const box = el.getBoundingClientRect(); return {x: event.clientX - box.left, y: event.clientY - box.top};};
    const zoomed = () => setNear((painter.current?.view.zoom ?? 1) > 1.04);
    const press = (event: PointerEvent) => {
      el.setPointerCapture(event.pointerId);
      const at = spot(event); down.set(event.pointerId, at);
      if (down.size > 1 || event.button > 0) {mode = 'move'; return;}
      from = at; mode = 'wait'; strokes.current.push(painter.current?.drops.length ?? 0);
    };
    const move = (event: PointerEvent) => {
      const was = down.get(event.pointerId), p = painter.current;
      if (!was || !p) return;
      const at = spot(event);
      if (mode === 'move') {
        const other = [...down].find(([key]) => key !== event.pointerId)?.[1];
        if (other) {
          const a = Math.hypot(was.x - other.x, was.y - other.y), b = Math.hypot(at.x - other.x, at.y - other.y);
          p.pan((at.x - was.x) / 2, (at.y - was.y) / 2); if (a > 8) p.zoom(b / a, (at.x + other.x) / 2, (at.y + other.y) / 2); zoomed();
        } else if (event.buttons) p.pan(at.x - was.x, at.y - was.y);
        down.set(event.pointerId, at); return;
      }
      if (mode === 'wait' && from && Math.hypot(at.x - from.x, at.y - from.y) > 7) {mode = 'sweep'; touch(from.x, from.y, true);}
      if (mode === 'sweep') {
        const steps = Math.max(1, Math.ceil(Math.hypot(at.x - was.x, at.y - was.y) / 5));
        for (let i = 1; i <= steps; i++) touch(was.x + (at.x - was.x) * i / steps, was.y + (at.y - was.y) * i / steps, true);
        down.set(event.pointerId, at);
      }
    };
    const lift = (event: PointerEvent) => {
      down.delete(event.pointerId);
      if (mode === 'wait' && from && event.type === 'pointerup') touch(from.x, from.y, false);
      if (!down.size) mode = 'none';
    };
    const wheel = (event: WheelEvent) => {event.preventDefault(); const at = spot(event); painter.current?.zoom(Math.exp(-event.deltaY * (event.ctrlKey ? .01 : .0016)), at.x, at.y); zoomed();};
    const menu = (event: Event) => event.preventDefault();
    el.addEventListener('pointerdown', press); el.addEventListener('pointermove', move); el.addEventListener('pointerup', lift); el.addEventListener('pointercancel', lift); el.addEventListener('wheel', wheel, {passive: false}); el.addEventListener('contextmenu', menu);
    return () => {el.removeEventListener('pointerdown', press); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', lift); el.removeEventListener('pointercancel', lift); el.removeEventListener('wheel', wheel); el.removeEventListener('contextmenu', menu);};
  }, [here, touch]);

  /** 한 번의 붓질이 통째로 돌아간다. */
  const undo = useCallback(() => {
    const p = painter.current;
    if (!p || shut.current) return;
    let back = p.drops.length, did = false;
    while (back >= p.drops.length) back = strokes.current.pop() ?? p.drops.length - 1;
    while (p.drops.length > Math.max(0, back) && p.undo()) did = true;
    if (did) changed();
  }, [changed]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {event.preventDefault(); undo();}};
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [undo]);

  const choose = (next: number) => {paintNow.current = next; setPaint(next);};
  const whole = () => {const p = painter.current; if (!p) return; p.view = {x: .5, y: .5, zoom: 1}; p.wake(); setNear(false);};
  const closer = () => {const p = painter.current; if (!p) return; const box = p.canvas.getBoundingClientRect(); p.zoom(1.7, box.width / 2, box.height / 2); setNear(true);};
  if (!here) return null;
  return createPortal(<div className={`clr clr-desk is-${shape}`} role="dialog" aria-modal="true" aria-label={`${title} 칠하기`}>
    <header className="clr-bar"><button type="button" onClick={onClose}>나가기</button><h1>{title}</h1><span role="status">{state}</span></header>
    <div className="clr-stage">
      <div ref={board} className="clr-board" role="img" aria-label={`${title} 도안. 칸을 누르면 고른 색이 칠해져요.`}/>
      {!ready && !error && <p className="clr-wait" role="status">도안을 펴는 중이에요</p>}
      {error && <p className="clr-wait" role="alert">{error}</p>}
      {ready && !locked && hint && <p className="clr-hint">색을 고르고 칸을 톡 눌러요. 쓱 밀면 이어서 칠해지고, <span className="is-touch">두 손가락으로 벌리면</span><span className="is-mouse">마우스 바퀴를 굴리면</span> 크게 보여요.</p>}
      {ready && locked && <p className="clr-hint">{locked}</p>}
      {ready && <div className="clr-zoom"><button type="button" onClick={closer} aria-label="크게 보기">＋</button>{near && <button type="button" onClick={whole}>전체</button>}</div>}
    </div>
    <div className="clr-box">
      <div className="clr-paints" role="group" aria-label="물감">{tray.map(index => <button key={index} type="button" aria-pressed={paint === index} aria-label={paints[index].name} title={paints[index].name} data-glint={glints[index]} disabled={!ready || !!locked} style={{'--c': `rgb(${paints[index].rgb.join(' ')})`} as CSSProperties} onClick={() => choose(index)}/>)}</div>
      <div className="clr-acts"><button type="button" onClick={undo} disabled={!count || !!locked}>되돌리기</button><button type="button" aria-pressed={paint === WATER} disabled={!ready || !!locked} onClick={() => choose(WATER)}>지우개</button>
        {onDone ? <button type="button" className="is-main" disabled={!ready || !count || !!locked} onClick={() => onDone(painted(), () => painter.current!.snap(shape === 'tall' ? 1200 : 1800))}>{doneLabel}</button> : <button type="button" className="is-main" onClick={onClose}>다 봤어요</button>}</div>
    </div>
    {children}
  </div>, document.body);
}
