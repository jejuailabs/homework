'use client';
import {useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as Pointer} from 'react';
import Link from 'next/link';
import {DoorOpen, Highlighter, List, Star, Image as ImageIcon, Lock, LockOpen, Maximize, Minimize, Pencil, Plus, ScanFace, Search, Trash2, Undo2, X} from 'lucide-react';
import type {ClassroomRosterEntry} from '@/components/classroom-shared';
import {classMetadataFetch} from '@/lib/class-metadata-cache';
import {toolCatalog, toolCategories, toolIds, type ToolCategory, type ToolDefinition, type ToolPreferences} from '@/lib/tool-catalog';
import {berryPet, berrySetItems} from '@/modules/my-space/berry';
import {LIMITS, SCENES, STAGE, defaultBoard, freeSpot, newId, newPage, openSet, parseBoard, place, readSet, topZ, widgetSize, type Board, type Buddy, type Page, type Widget} from './policy';
import {NO_TILE_PICTURE, buddyArt, buddyLines, sceneNames, tilePicture} from './art';
import Scene from './scene';
import {BuddyView, WidgetView} from './widget';
import '@/styles/tools.css';
import './styles.css';

type ClassChoice = {id: string; name: string};
type Stroke = {id: string; color: string; wide: boolean; d: string};
type Session = {uid: string; preferences: ToolPreferences; disabled: string[]};
const INKS: [string, string][] = [['#ffffff', '하양'], ['#2f2f7c', '남색'], ['#e8415f', '빨강'], ['#f6a623', '주황'], ['#f7dc3f', '노랑'], ['#4fa94d', '초록'], ['#4d7df0', '파랑'], ['#a05fd6', '보라']];
async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await classMetadataFetch(url, {...init, headers: {'Content-Type': 'application/json'}, cache: 'no-store'}), body = await response.json();
  if (!response.ok) throw Error(body.error || '다시 시도해 주세요.');
  return body;
}

const TILE_ICONS: Record<string, typeof ScanFace> = {'guess-face': ScanFace};
const TilePicture = ({tool}: {tool: string}) => {const Icon = TILE_ICONS[tool]; return NO_TILE_PICTURE.has(tool) && Icon ? <span className="tb-tile-icon" aria-hidden="true"><Icon/></span> : <img src={tilePicture(tool)} alt="" draggable={false}/>;};

/** A tool in the dock or tray: click to put it out, or drag it onto the board with a mouse or pen. */
function ToolTile({tool, draggable, add, drop, ghost}: {tool: ToolDefinition; draggable: boolean; add: () => void; drop: (event: Pointer<Element>) => void; ghost: (at: {tool: string; x: number; y: number} | null) => void}) {
  const grab = useRef<{pointer: number; x: number; y: number; moved: boolean} | null>(null);
  return <button type="button" className={`tb-tile tone-${tool.color}`} aria-label={`${tool.ko} 꺼내기`}
    onClick={() => {const moved = grab.current?.moved; grab.current = null; if (!moved) add();}}
    onPointerDown={event => {grab.current = {pointer: event.pointerId, x: event.clientX, y: event.clientY, moved: false}; if (draggable && event.pointerType !== 'touch') event.currentTarget.setPointerCapture(event.pointerId);}}
    onPointerMove={event => {const g = grab.current; if (!g || !draggable || event.pointerType === 'touch' || g.pointer !== event.pointerId || !event.buttons) return; if (!g.moved && Math.hypot(event.clientX - g.x, event.clientY - g.y) < 10) return; g.moved = true; ghost({tool: tool.id, x: event.clientX, y: event.clientY});}}
    onPointerUp={event => {ghost(null); if (!grab.current?.moved) return; const box = event.currentTarget.closest('[data-shelf]')!.getBoundingClientRect(); if (event.clientY < box.top || event.clientY > box.bottom || event.clientX < box.left || event.clientX > box.right) drop(event);}}
    onPointerCancel={() => {grab.current = null; ghost(null);}}><TilePicture tool={tool.id}/><span>{tool.ko}</span></button>;
}

export default function ToolBoard() {
  const root = useRef<HTMLDivElement>(null), stage = useRef<HTMLDivElement>(null);
  const [session, setSession] = useState<Session | null>(null), [classes, setClasses] = useState<ClassChoice[]>([]), [classId, setClassId] = useState(''), [roster, setRoster] = useState<ClassroomRosterEntry[]>([]);
  const [board, setBoard] = useState<Board | null>(null), [status, setStatus] = useState<'saved' | 'saving' | 'failed'>('saved'), [error, setError] = useState('');
  const [view, setView] = useState({width: STAGE, height: 900}), [panel, setPanel] = useState<'' | 'tools' | 'scene' | Buddy['id']>(''), [category, setCategory] = useState<ToolCategory | 'favorites'>('favorites'), [query, setQuery] = useState('');
  const [big, setBig] = useState(''), [fresh, setFresh] = useState(''), [full, setFull] = useState(false), [visited, setVisited] = useState<string[]>([]);
  const [pen, setPen] = useState<'' | 'pen' | 'marker'>(''), [ink, setInk] = useState(INKS[2][0]), [strokes, setStrokes] = useState<Record<string, Stroke[]>>({}), [drawing, setDrawing] = useState<Stroke | null>(null);
  const [talk, setTalk] = useState<{id: string; text: string} | null>(null), [ghost, setGhost] = useState<{tool: string; x: number; y: number} | null>(null);
  const boardRef = useRef(board), dirty = useRef(false), timer = useRef<ReturnType<typeof setTimeout> | null>(null), points = useRef<string[]>([]), turn = useRef(0);
  boardRef.current = board;

  const load = useCallback(async () => {
    setError('');
    try {
      const [settings, list, saved] = await Promise.all([request<Session>('/api/tools/preferences'), request<{classes: ClassChoice[]}>('/api/classes'), request<{board: Board | null}>('/api/tools/board')]);
      let last = ''; try {last = localStorage.getItem(`tools-class-${settings.uid}`) || '';} catch {}
      setSession(settings); setClasses(list.classes); setClassId(list.classes.some(c => c.id === last) ? last : list.classes[0]?.id ?? ''); setBoard(parseBoard(saved.board, toolIds) ?? defaultBoard());
    } catch (reason) {setError(reason instanceof Error ? reason.message : '보드를 불러오지 못했어요.');}
  }, []);
  useEffect(() => {void load();}, [load]);
  const uid = session?.uid ?? '', ready = !!session && !!board;
  useEffect(() => {
    setRoster([]); if (!classId || !uid) return;
    try {localStorage.setItem(`tools-class-${uid}`, classId);} catch {}
    let cancelled = false;
    request<{students: (ClassroomRosterEntry & {disabled?: boolean})[]}>(`/api/classes/${classId}/students`).then(result => {if (!cancelled) setRoster(result.students.filter(student => !student.disabled));}).catch(() => {});
    return () => {cancelled = true;};
  }, [classId, uid]);
  useEffect(() => {
    const node = root.current; if (!node || !ready) return;
    const measure = () => setView({width: node.clientWidth, height: node.clientHeight}), observer = new ResizeObserver(measure);
    observer.observe(node); measure(); return () => observer.disconnect();
  }, [ready]);
  useEffect(() => {const changed = () => setFull(!!root.current && document.fullscreenElement === root.current); document.addEventListener('fullscreenchange', changed); return () => document.removeEventListener('fullscreenchange', changed);}, []);

  const save = useCallback(async (leaving = false) => {
    if (timer.current) {clearTimeout(timer.current); timer.current = null;}
    if (!dirty.current || !boardRef.current) return;
    dirty.current = false; setStatus('saving');
    try {await request('/api/tools/board', {method: 'PUT', body: JSON.stringify(boardRef.current), keepalive: leaving}); setStatus(dirty.current ? 'saving' : 'saved');}
    catch {dirty.current = true; setStatus('failed');}
  }, []);
  const update = useCallback((edit: (old: Board) => Board) => {
    setBoard(old => old && edit(old)); dirty.current = true; setStatus('saving');
    if (timer.current) clearTimeout(timer.current); timer.current = setTimeout(() => void save(), 1500);
  }, [save]);
  useEffect(() => {const leave = () => void save(true); window.addEventListener('pagehide', leave); return () => {window.removeEventListener('pagehide', leave); leave();};}, [save]);

  const say = useCallback((id: string, text: string) => {const mine = ++turn.current; setTalk({id, text}); setTimeout(() => {if (turn.current === mine) setTalk(null);}, 4200);}, []);
  const page = board?.pages.find(item => item.id === board.active) ?? board?.pages[0], pageId = page?.id ?? '', buddies = page?.buddies;
  // A page stays mounted once opened, so a running timer keeps going while another page is shown.
  useEffect(() => {if (pageId) setVisited(old => old.includes(pageId) ? old : [...old, pageId]);}, [pageId]);
  useEffect(() => {
    const heard = (event: Event) => {
      const {text, mood} = (event as CustomEvent<{text: string; mood: string}>).detail, out = buddies?.filter(buddy => buddy.show) ?? [];
      if (out.length) say((out.find(buddy => buddy.id === (mood === 'hush' ? 'berry-blue' : 'berry-rasp')) ?? out[0]).id, text);
    };
    window.addEventListener('berry-cheer', heard); return () => window.removeEventListener('berry-cheer', heard);
  }, [buddies, say]);
  // The showcase sends teachers here with tools already chosen: put them out once, then forget the address so a reload does not repeat it.
  const asked = useRef(false);
  useEffect(() => {
    const node = root.current; if (!ready || !node || !session || asked.current) return;
    asked.current = true;
    const set = readSet(new URLSearchParams(window.location.search), toolIds.filter(tool => !session.disabled.includes(tool)));
    if (window.location.search) window.history.replaceState(null, '', window.location.pathname);
    if (!set || !boardRef.current) return;
    const width = node.clientWidth, result = openSet(boardRef.current, set, width < 700 ? 900 : node.clientHeight / (width / STAGE));
    update(() => result.board);
    say('berry-blue', result.how === 'full' ? `한 보드에는 도구를 ${LIMITS.widgets}개까지 놓을 수 있어요` : result.how === 'same' ? '지난번에 꺼낸 그대로예요!' : '꺼내 뒀어요! 끌어서 옮겨 보세요');
  }, [ready, session, update, say]);
  const available = useMemo(() => session ? toolCatalog.filter(tool => !session.disabled.includes(tool.id) && !session.preferences.hidden.includes(tool.id)) : [], [session]);

  if (!session || !board || !page) return <div className="tb-root tb-loading"><Scene id="canola"/><div><img src={buddyArt('berry-blue', 'canola')} alt=""/><p role={error ? 'alert' : 'status'}>{error || '제리가 칠판을 닦고 있어요…'}</p>{error && <button type="button" onClick={() => void load()}>다시 시도</button>}<Link href="/teacher/apps">교실 앱으로</Link></div></div>;

  const scale = view.width / STAGE, phone = view.width < 700, stageHeight = phone ? 900 : view.height / scale, locked = board.locked;
  const editPage = (edit: (old: Page) => Page) => update(old => ({...old, pages: old.pages.map(item => item.id === page.id ? edit(item) : item)}));
  const editWidget = (next: Widget) => editPage(old => ({...old, widgets: old.widgets.map(item => item.id === next.id ? next : item)}));
  const editBuddy = (id: string, values: Partial<Buddy>) => editPage(old => ({...old, buddies: old.buddies.map(item => item.id === id ? {...item, ...values} : item)}));
  function raise(id: string) {const item = page!.widgets.find(value => value.id === id), others = topZ(page!.widgets.filter(value => value.id !== id)); if (!phone && item && item.z <= others) editWidget({...item, z: others + 1});}
  function add(tool: string, at?: {x: number; y: number}) {
    if (page!.widgets.length >= LIMITS.widgets) {say('berry-blue', `한 보드에는 도구를 ${LIMITS.widgets}개까지 놓을 수 있어요`); return;}
    const {w, h} = widgetSize(tool), fit = Math.min(h, Math.max(LIMITS.minH, stageHeight - 200)), id = newId();
    editPage(old => ({...old, widgets: [...old.widgets, place({id, tool, w, h: fit, z: topZ(old.widgets) + 1, ...(at ? {x: at.x - w / 2, y: at.y - 26} : freeSpot(old.widgets, w, fit, stageHeight))}, stageHeight)]}));
    setFresh(id); setBig(''); setPanel('');
  }
  /** The menu along the top: one press opens that kind of tool under it, a second press closes it. */
  function openTools(next: ToolCategory | 'favorites') {
    if (panel === 'tools' && category === next && !words) {setPanel(''); return;}
    setCategory(next); setQuery(''); setPanel('tools');
  }
  async function fullscreen() {try {if (document.fullscreenElement) await document.exitFullscreen(); else await root.current?.requestFullscreen();} catch {say('berry-blue', '이 브라우저에서는 F11 키로 전체 화면을 켜 주세요');}}
  const spot = (event: Pointer<Element>) => {const rect = stage.current!.getBoundingClientRect(); return {x: (event.clientX - rect.left) / scale, y: (event.clientY - rect.top) / scale};};
  const dot = (event: Pointer<Element>) => {const at = spot(event); return `${at.x.toFixed(1)} ${at.y.toFixed(1)}`;};
  function finish() {if (!drawing) return; const stroke = drawing; setDrawing(null); setStrokes(old => ({...old, [page!.id]: [...(old[page!.id] ?? []), stroke].slice(-400)}));}
  const lines = [...(strokes[page.id] ?? []), ...(drawing ? [drawing] : [])], words = query.trim().toLowerCase(), {favorites} = session.preferences;
  const shown = words ? available.filter(tool => `${tool.ko} ${tool.en}`.toLowerCase().includes(words)) : available.filter(tool => category === 'favorites' ? favorites.includes(tool.id) : tool.category === category);
  const quick = favorites.map(id => available.find(tool => tool.id === id)).filter((tool): tool is ToolDefinition => !!tool).slice(0, view.width < 1000 ? 3 : 6);
  const firstKind: ToolCategory | 'favorites' = quick.length ? 'favorites' : toolCategories[0].id, menu: {id: ToolCategory | 'favorites'; ko: string}[] = [{id: 'favorites', ko: '즐겨찾기'}, ...toolCategories];
  const tile = (tool: ToolDefinition) => <ToolTile key={tool.id} tool={tool} draggable={!phone} add={() => add(tool.id)} drop={event => add(tool.id, spot(event))} ghost={setGhost}/>;
  const dressing = panel === 'berry-blue' || panel === 'berry-rasp' ? panel : null, closeButton = <button type="button" className="tb-close" aria-label="닫기" onClick={() => setPanel('')}><X/></button>;

  return <div ref={root} className={`tb-root${phone ? ' is-phone' : ''}`} data-mode="light">
    <Scene id={page.scene}/>
    <div className="tb-stage" ref={stage}>
      {board.pages.filter(item => item.id === page.id || visited.includes(item.id)).map(item => <div key={item.id} className="tb-page" hidden={item.id !== page.id}>
        {item.widgets.map(value => <WidgetView key={`${value.id}:${classId}`} item={value} scale={scale} stageHeight={stageHeight} phone={phone} locked={locked} big={big === value.id && !phone} fresh={fresh === value.id} classId={classId} uid={uid} roster={roster}
          change={editWidget} raise={() => raise(value.id)} remove={() => editPage(old => ({...old, widgets: old.widgets.filter(other => other.id !== value.id)}))} copy={() => add(value.tool)} enlarge={() => setBig(big === value.id ? '' : value.id)}/>)}
      </div>)}
      {!page.widgets.length && <div className="tb-empty"><strong>무엇을 꺼내 볼까요?</strong><span>위 메뉴에서 도구를 골라 보드에 꺼내요</span><button type="button" onClick={() => openTools(firstKind)}>도구 꺼내기</button></div>}
      {!phone && page.buddies.filter(buddy => buddy.show).map(buddy => <BuddyView key={buddy.id} buddy={buddy} scale={scale} stageHeight={stageHeight} locked={locked} line={talk?.id === buddy.id ? talk.text : ''}
        change={next => editBuddy(next.id, next)} dress={() => setPanel(buddy.id)} talk={() => {const list = buddyLines[buddy.id]; say(buddy.id, list[Math.floor(Math.random() * list.length)]);}}/>)}
      {!phone && (!!pen || !!lines.length && !big) && <svg className={`tb-ink${pen ? ' is-on' : ''}`} viewBox={`0 0 ${STAGE} ${stageHeight}`} preserveAspectRatio="none" aria-hidden="true"
        onPointerDown={event => {if (!pen || event.button !== 0) return; event.currentTarget.setPointerCapture(event.pointerId); points.current = [dot(event)]; setDrawing({id: newId('s'), color: ink, wide: pen === 'marker', d: `M${points.current[0]}l.1 0`});}}
        onPointerMove={event => {if (!drawing) return; points.current.push(dot(event)); setDrawing({...drawing, d: `M${points.current.join('L')}`});}} onPointerUp={finish} onPointerCancel={finish}>
        {lines.map(stroke => <path key={stroke.id} d={stroke.d} stroke={stroke.color} strokeWidth={stroke.wide ? 34 : 8} opacity={stroke.wide ? .42 : 1}/>)}</svg>}
    </div>

    <header className="tb-top">
      <Link href="/teacher/apps" aria-label="베리 보드 나가기" title="교실 앱으로 나가기"><DoorOpen/></Link>
      <nav className="tb-menu" aria-label="도구 종류">{menu.map(item => <button key={item.id} type="button" aria-pressed={panel === 'tools' && !words && category === item.id} onClick={() => openTools(item.id)}>{item.id === 'favorites' && <Star/>}{item.ko}</button>)}
        <Link href="/teacher/tools/all" title="모든 도구 목록 · 즐겨찾기와 숨기기"><List/>전체 목록</Link></nav>
      <nav className="tb-pages" aria-label="보드 고르기">{board.pages.map(item => <button key={item.id} type="button" aria-pressed={item.id === page.id} onClick={() => {setBig(''); setPanel(''); update(old => ({...old, active: item.id}));}}>{item.name}</button>)}
        {!locked && board.pages.length < LIMITS.pages && <button type="button" aria-label="새 보드 만들기" title="새 보드" onClick={() => {const next = newPage(`보드 ${board.pages.length + 1}`, SCENES[board.pages.length % SCENES.length]); setBig(''); update(old => ({...old, pages: [...old.pages, next], active: next.id}));}}><Plus/></button>}</nav>
      <span className={`tb-status ${status}`} role="status">{status === 'saved' ? '저장됨' : status === 'saving' ? '저장 중' : <button type="button" onClick={() => void save()}>저장 안 됨 · 다시</button>}</span>
      <button type="button" aria-label="배경과 보드 설정" title="배경" aria-pressed={panel === 'scene'} onClick={() => setPanel(panel === 'scene' ? '' : 'scene')}><ImageIcon/></button>
      {!phone && <button type="button" aria-label={full ? '전체 화면 끝내기' : '전체 화면'} title="전체 화면" onClick={() => void fullscreen()}>{full ? <Minimize/> : <Maximize/>}</button>}
    </header>

    {pen && !phone && <div className="tb-pens" role="toolbar" aria-label="색연필">{INKS.map(([color, name]) => <button key={color} type="button" style={{background: color}} aria-label={name} aria-pressed={ink === color} onClick={() => setInk(color)}/>)}
      <button type="button" className="text" aria-pressed={pen === 'marker'} onClick={() => setPen(pen === 'marker' ? 'pen' : 'marker')}><Highlighter/>형광펜</button><button type="button" className="text" disabled={!lines.length} onClick={() => setStrokes(old => ({...old, [page.id]: (old[page.id] ?? []).slice(0, -1)}))}><Undo2/>되돌리기</button>
      <button type="button" className="text" disabled={!lines.length} onClick={() => setStrokes(old => ({...old, [page.id]: []}))}><Trash2/>모두 지우기</button><button type="button" className="text strong" onClick={() => setPen('')}>다 그렸어요</button></div>}

    {panel === 'tools' && <section className="tb-tray" data-shelf aria-label="도구 꺼내기"><header><h2>{words ? '찾은 도구' : menu.find(item => item.id === category)?.ko}<small>{phone ? '눌러서 꺼내요' : '눌러서 꺼내거나 보드로 끌어다 놓아요'}</small></h2>
      <label><Search/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="도구 찾기" aria-label="도구 찾기"/></label>{closeButton}</header>
      <div className="tb-tiles">{shown.map(tile)}{!shown.length && <p>{words ? '찾는 도구가 없어요.' : '전체 목록에서 별을 누르면 여기에 모여요.'}</p>}</div></section>}

    {panel === 'scene' && <section className="tb-side" aria-label="배경과 보드 설정">{closeButton}
      <h2>배경</h2><div className="tb-scenes">{SCENES.map(id => <button key={id} type="button" aria-pressed={page.scene === id} onClick={() => editPage(old => ({...old, scene: id}))}><Scene id={id} small/><span>{sceneNames[id]}</span></button>)}</div>
      {!phone && <><h2>친구들</h2><div className="tb-switches">{page.buddies.map(buddy => <button key={buddy.id} type="button" aria-pressed={buddy.show} onClick={() => editBuddy(buddy.id, {show: !buddy.show})}><img src={buddyArt(buddy.id, buddy.outfit)} alt=""/>{berryPet(buddy.id)!.buddyName} · {buddy.show ? '나와 있어요' : '쉬고 있어요'}</button>)}</div></>}
      <h2>이 보드</h2><label>이름<input value={page.name} maxLength={12} onChange={event => {const name = event.target.value; editPage(old => ({...old, name}));}}/></label>
      <label>학급<select value={classId} onChange={event => setClassId(event.target.value)}>{!classes.length && <option value="">학급 없음</option>}{classes.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      {board.pages.length > 1 && <button type="button" className="tb-danger" onClick={() => {if (window.confirm(`'${page.name}' 보드를 지울까요?`)) {setPanel(''); update(old => {const pages = old.pages.filter(item => item.id !== page.id); return {...old, pages, active: pages[0].id};});}}}><Trash2/>이 보드 지우기</button>}</section>}

    {dressing && !locked && <section className="tb-side" aria-label="옷장">{closeButton}<h2>{berryPet(dressing)!.buddyName}의 옷장</h2><div className="tb-closet">{['bare', ...berrySetItems.map(set => set.motif)].map(outfit => <button key={outfit} type="button" aria-label={berrySetItems.find(set => set.motif === outfit)?.name ?? '기본 모습'} aria-pressed={page.buddies.find(buddy => buddy.id === dressing)?.outfit === outfit} onClick={() => editBuddy(dressing, {outfit})}><img src={buddyArt(dressing, outfit)} alt="" loading="lazy"/></button>)}</div></section>}

    <footer className="tb-dock" data-shelf>
      <button type="button" className="tb-open" aria-expanded={panel === 'tools'} onClick={() => panel === 'tools' ? setPanel('') : openTools(firstKind)}><Plus/>도구 꺼내기</button>
      {!phone && quick.map(tile)}
      {!phone && <button type="button" className="tb-action" aria-pressed={!!pen} onClick={() => setPen(pen ? '' : 'pen')}><Pencil/>색연필</button>}
      <button type="button" className="tb-action" aria-pressed={locked} onClick={() => update(old => ({...old, locked: !old.locked}))}>{locked ? <Lock/> : <LockOpen/>}{locked ? '고정됨' : '고정'}</button>
    </footer>
    {ghost && (NO_TILE_PICTURE.has(ghost.tool) ? <span className="tb-ghost tb-tile-icon" style={{left: ghost.x, top: ghost.y}}><ScanFace/></span> : <img className="tb-ghost" src={tilePicture(ghost.tool)} alt="" style={{left: ghost.x, top: ghost.y}}/>)}
  </div>;
}
