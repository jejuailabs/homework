'use client';
import {memo, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as Pointer} from 'react';
import {Copy, Expand, Settings2, Shirt, Shrink, X} from 'lucide-react';
import ToolRunner from '@/components/tool-runner';
import type {ClassroomRosterEntry} from '@/components/classroom-shared';
import {toolCatalog, type ToolDefinition} from '@/lib/tool-catalog';
import {berryPet} from '@/modules/my-space/berry';
import {LIMITS, STAGE, place, widgetSize, type Buddy, type Widget} from './policy';
import {buddyArt, toolArt} from './art';

/** These show only what children need to see; the gear opens the teacher's settings. */
const SIMPLE = new Set(['timer', 'dday', 'sounds', 'noise', 'dice', 'coin', 'draw', 'wheel', 'race', 'scoreboard', 'memo', 'qr', 'video', 'air', 'ceremony', 'seats', 'roles', 'bracket']);
/** Nothing to show until the teacher fills something in, so a new one opens with its settings out. */
const SETUP_FIRST = new Set(['dday', 'qr', 'video', 'air', 'seats', 'roles', 'bracket']);

const Runner = memo(function Runner({tool, classId, uid, roster, instance}: {tool: ToolDefinition; classId: string; uid: string; roster: ClassroomRosterEntry[]; instance: string}) {
  return <ToolRunner tool={tool} locale="ko" classId={classId} uid={uid} roster={roster} instance={instance}/>;
});

/** Which edge is being pulled: right, bottom, left and the two lower corners. The top edge is the title bar, which moves the window. */
type Edge = 'e' | 's' | 'w' | 'se' | 'sw';
const EDGES: Edge[] = ['e', 's', 'w', 'se', 'sw'];
type Drag = {pointer: number; startX: number; startY: number; from: Widget; edge: Edge | ''};
export function WidgetView({item, scale, stageHeight, phone, locked, big, fresh, classId, uid, roster, change, raise, remove, copy, enlarge}: {
  item: Widget; scale: number; stageHeight: number; phone: boolean; locked: boolean; big: boolean; fresh: boolean; classId: string; uid: string; roster: ClassroomRosterEntry[];
  change: (next: Widget) => void; raise: () => void; remove: () => void; copy: () => void; enlarge: () => void;
}) {
  const tool = toolCatalog.find(value => value.id === item.tool)!, size = widgetSize(item.tool), simple = SIMPLE.has(item.tool);
  const drag = useRef<Drag | null>(null), [setup, setSetup] = useState(fresh && SETUP_FIRST.has(item.tool)), [moving, setMoving] = useState(false);
  // Filled, a tool takes the whole board between the menu bar (70px) and the dock (104px), whatever the screen.
  const box = big ? {...item, x: 12 / scale, y: 70 / scale, w: STAGE - 24 / scale, h: stageHeight - 174 / scale} : place(item, stageHeight), movable = !locked && !phone && !big;
  // The tool is laid out at its base width, then the whole thing grows or shrinks to fill the widget: a bigger widget means bigger text.
  // Very tall contents stop shrinking at 60% and scroll instead, and so do the teacher's settings.
  const content = useRef<HTMLDivElement>(null), [ratio, setRatio] = useState(0);
  useEffect(() => {
    const node = content.current; if (!node || phone) return;
    const observer = new ResizeObserver(() => {const rect = node.getBoundingClientRect(); if (rect.width) setRatio(old => {const next = rect.height / rect.width; return Math.abs(next - old) < .01 ? old : next;});});
    observer.observe(node); return () => observer.disconnect();
  }, [phone]);
  const roomW = Math.max(60, box.w * scale - 50), roomH = Math.max(60, box.h * scale - 78), byWidth = roomW / size.base, byHeight = ratio ? roomH / (size.base * ratio) : byWidth;
  const zoom = phone ? 1 : setup ? byWidth : Math.min(byWidth, Math.max(byWidth * (big ? .3 : .6), byHeight));
  function down(event: Pointer<HTMLElement>, edge: Edge | '') {
    if (!movable || event.button !== 0 || (!edge && (event.target as HTMLElement).closest('button'))) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {pointer: event.pointerId, startX: event.clientX, startY: event.clientY, from: box, edge}; setMoving(true);
  }
  function move(event: Pointer<HTMLElement>) {
    const d = drag.current; if (!d || d.pointer !== event.pointerId) return;
    const dx = (event.clientX - d.startX) / scale, dy = (event.clientY - d.startY) / scale;
    const from = d.from, next = {...from, z: item.z};
    if (!d.edge) {next.x = from.x + dx; next.y = from.y + dy;}
    if (d.edge.includes('e')) next.w = Math.min(STAGE - from.x, from.w + dx);
    if (d.edge.includes('s')) next.h = from.h + dy;
    // Pulling the left edge keeps the right edge where it is.
    if (d.edge.includes('w')) {next.w = Math.max(LIMITS.minW, Math.min(from.x + from.w, from.w - dx)); next.x = from.x + from.w - next.w;}
    change(place(next, stageHeight));
  }
  const up = () => {if (drag.current) {drag.current = null; setMoving(false);}};
  function keys(event: KeyboardEvent<HTMLElement>) {
    if (!movable || event.target !== event.currentTarget) return;
    const step = ({ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20]} as Record<string, [number, number]>)[event.key]; if (!step) return;
    event.preventDefault(); change(place(event.shiftKey ? {...box, w: box.w + step[0], h: box.h + step[1]} : {...box, x: box.x + step[0], y: box.y + step[1]}, stageHeight));
  }
  const handlers = {onPointerMove: move, onPointerUp: up, onPointerCancel: up, onLostPointerCapture: up};
  const style: CSSProperties = phone ? {} : {left: box.x * scale, top: box.y * scale, width: box.w * scale, height: box.h * scale, zIndex: big ? 5000 : item.z};
  return <section className={`tb-widget tone-${tool.color}${moving ? ' is-moving' : ''}${big ? ' is-big' : ''}${simple && !setup ? ' is-simple' : ''}`} data-tool={item.tool} aria-label={tool.ko} style={style} onPointerDownCapture={raise}>
    <img className="tb-peek" src={toolArt(item.tool)} alt="" draggable={false}/>
    <div className="tb-panel">
      <header tabIndex={movable ? 0 : -1} aria-label={movable ? `${tool.ko} 옮기기. 방향키로 옮기고 Shift와 방향키로 크기를 바꿔요` : undefined} className={movable ? 'can-move' : ''} onPointerDown={event => down(event, '')} onKeyDown={keys} onDoubleClick={event => {if (!phone && !(event.target as HTMLElement).closest('button')) enlarge();}} {...handlers}>
        <strong>{tool.ko}</strong>
        <div>{simple && <button type="button" aria-pressed={setup} aria-label={`${tool.ko} 설정`} title="설정" onClick={() => setSetup(!setup)}><Settings2/></button>}
          {!phone && <button type="button" aria-label={big ? `${tool.ko} 원래 크기로` : `${tool.ko} 보드에 가득 채우기`} title={big ? '원래 크기로 (제목 두 번 누르기)' : '가득 채우기 (제목 두 번 누르기)'} onClick={enlarge}>{big ? <Shrink/> : <Expand/>}</button>}
          {!locked && !big && <><button type="button" aria-label={`${tool.ko} 하나 더`} title="하나 더" onClick={copy}><Copy/></button><button type="button" aria-label={`${tool.ko} 치우기`} title="치우기" onClick={remove}><X/></button></>}</div>
      </header>
      <div className="tb-body"><div ref={content} className="tb-content" style={{zoom, width: phone ? '100%' : size.base} as CSSProperties}><Runner tool={tool} classId={classId} uid={uid} roster={roster} instance={item.id}/></div></div>
    </div>
    {movable && EDGES.map(edge => <span key={edge} className={`tb-resize is-${edge}`} aria-hidden="true" onPointerDown={event => down(event, edge)} {...handlers}/>)}
  </section>;
}

const FLOOR = 290;
export function BuddyView({buddy, scale, stageHeight, locked, line, change, talk, dress}: {buddy: Buddy; scale: number; stageHeight: number; locked: boolean; line: string; change: (next: Buddy) => void; talk: () => void; dress: () => void}) {
  const pet = berryPet(buddy.id)!, limitY = (y: number) => Math.round(Math.max(60, Math.min(stageHeight - FLOOR, y))), y = limitY(buddy.y);
  const drag = useRef<{pointer: number; x: number; y: number; from: Buddy; moved: boolean} | null>(null);
  return <div className={`tb-buddy${line ? ' is-talking' : ''}`} style={{left: buddy.x * scale, top: y * scale, width: 170 * scale}}>
    {line && <p role="status" className={buddy.x > STAGE / 2 ? 'to-left' : ''}>{line}</p>}
    <button type="button" className="tb-pet" aria-label={`${pet.buddyName}에게 말 걸기`} onKeyDown={event => {if (event.key === 'Enter' || event.key === ' ') {event.preventDefault(); talk();}}}
      onPointerDown={event => {event.currentTarget.setPointerCapture(event.pointerId); drag.current = {pointer: event.pointerId, x: event.clientX, y: event.clientY, from: {...buddy, y}, moved: false};}}
      onPointerMove={event => {
        const d = drag.current; if (!d || d.pointer !== event.pointerId) return;
        const dx = event.clientX - d.x, dy = event.clientY - d.y; if (!d.moved && Math.hypot(dx, dy) < 7) return;
        d.moved = true; if (!locked) change({...buddy, x: Math.round(Math.max(0, Math.min(STAGE - 170, d.from.x + dx / scale))), y: limitY(d.from.y + dy / scale)});
      }}
      onPointerUp={() => {const d = drag.current; drag.current = null; if (d && !d.moved) talk();}} onPointerCancel={() => {drag.current = null;}}><img src={buddyArt(buddy.id, buddy.outfit)} alt="" draggable={false}/></button>
    {!locked && <button type="button" className="tb-dress" aria-label={`${pet.buddyName} 옷 갈아입히기`} title="옷 갈아입히기" onClick={dress}><Shirt/></button>}
  </div>;
}
