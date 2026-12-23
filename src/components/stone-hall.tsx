'use client';
import {useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent} from 'react';
import {ArrowLeft, ChevronLeft, ChevronRight, DoorOpen, Home, Landmark, LayoutGrid, ListTree, LoaderCircle, Plus, Search, Settings2, Sparkles, Trees, X, MoveUp} from 'lucide-react';
import WorldJoystick from './world-joystick';
import {box, HallPicture, PLATE} from './hall-plate';
import {hallName} from '@/lib/exhibition-halls';
import {archiveMonth, tagCounts, type ArchiveFilter, type ArchiveRow} from '@/lib/exhibition-tags';
import {countHalls, findRooms, HALL_SORTS, hasConditions, monthDrawers, monthSections, readHallQuery, readQuestion, roomsOfMonth, schoolYear, schoolYears, writeHallQuery, type HallQuery, type HallSort} from '@/lib/hall-index';
import clips from '@/data/stone-hall-clips.json';
import '@/styles/stone-hall.css';

/** One 전시실 on the wall: its archive record and its thumbnail (never a single artwork to open). */
export type HallRoomRow = ArchiveRow & {cover: string | null | undefined};
type Walk = {visit: (i: number) => void; next: (step: number) => void; enter: (i: number) => void; arrive: () => void; setStick: (x: number, y: number) => void; dispose: () => void; stats: Record<string, number>; loading: Promise<unknown>; at: () => unknown};
type WalkState = {focus: number; near: number; moving: boolean; loaded: number; total: number; failed: boolean};
type Props = {
  rooms: HallRoomRow[]; classes: {id: string; name: string}[]; today: string; assetUrl: (name: string) => string;
  onOpen: (id: string) => void; onHome: () => void;
  /** The page's query string: the menu link and other links change it without this screen's doing. */
  address?: string; onBerry?: (text: string, conditions: ArchiveFilter) => void; startRoom?: string | null;
  /** Asks for the thumbnails of rooms about to be shown (cover: undefined until they arrive). */
  onNeed?: (ids: string[]) => void; onManage?: () => void; onCreate?: () => void;
};
const NAME = '작품전시', WALL = 7, PHONE_WALL = 3;
const SOURCE = {homework: '숙제 연동', direct: '직접 만든'} as const;
const dayLabel = (iso: string) => {const day = new Date(Date.parse(iso) + 9 * 3_600_000); return `${day.getUTCMonth() + 1}월 ${day.getUTCDate()}일`;};
const monthLabel = (month: string) => `${Number(month.slice(5, 7))}월`;

function useMedia(media: string) {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && matchMedia(media).matches);
  useEffect(() => {const query = matchMedia(media), set = () => setNarrow(query.matches); set(); query.addEventListener('change', set); return () => query.removeEventListener('change', set);}, [media]);
  return narrow;
}
const warm: Record<string, Promise<unknown>> = {};
const once = <Value,>(key: string, make: () => Promise<Value>) => (warm[key] ??= make().catch(error => {delete warm[key]; throw error;})) as Promise<Value>;
const loadWalk = () => once('walk', async () => {const [T, walk] = await Promise.all([import('three'), import('@/lib/stone-hall/walk.js')]); return {T, ...walk};});
const loadPhotos = (kind: 'courtyard' | 'corridor', assetUrl: Props['assetUrl']) => once(`photos-${kind}`, async () => (await loadWalk()).loadHallImages(kind, (key: string) => assetUrl(`${key}${matchMedia('(max-width: 760px)').matches ? '-m' : ''}.webp`)));
const loadClip = (url: string) => once(`clip-${url}`, async () => {const response = await fetch(url); if (!response.ok) throw new Error('clip'); return URL.createObjectURL(await response.blob());});

export default function StoneHall({rooms, classes, today, assetUrl, onOpen, onHome, address, onBerry, startRoom, onNeed, onManage, onCreate}: Props) {
  // The wall follows the width of the page, the full-window clips the shape of the window.
  const narrow = useMedia('(max-aspect-ratio: 4/5)'), slim = useMedia('(max-width: 640px)');
  const [query, setQuery] = useState<HallQuery>(() => readHallQuery(new URLSearchParams(location.search)));
  const [text, setText] = useState(''), [page, setPage] = useState(0), [opening, setOpening] = useState<{month: string; origin: string; step?: 'inside' | 'leaving'} | null>(null);
  const [walkIn, setWalkIn] = useState<'courtyard' | 'corridor'>(() => localStorage.getItem('stone-hall-walk') === 'corridor' ? 'corridor' : 'courtyard');
  const view = query.view ?? 'drawers', month = query.month ?? '';

  /** Every step is a browser history entry, so the phone's back gesture goes back one step too. */
  const go = useCallback((next: HallQuery, replace = false) => {
    const params = writeHallQuery(next), keep = new URLSearchParams(location.search).get('qa');
    history[replace ? 'replaceState' : 'pushState'](null, '', `${location.pathname}${params || keep ? '?' : ''}${params}${keep ? `${params ? '&' : ''}qa=${keep}` : ''}`);
    setQuery(next); setPage(0);
  }, []);
  useEffect(() => {const back = () => {setQuery(readHallQuery(new URLSearchParams(location.search))); setOpening(null); setText('');}; addEventListener('popstate', back); return () => removeEventListener('popstate', back);}, []);

  useEffect(() => {setQuery(readHallQuery(new URLSearchParams(location.search)));}, [address]);
  const inline = view === 'drawers';
  useEffect(() => {if (inline) return; const page = document.documentElement, was = page.style.overflow; page.style.overflow = 'hidden'; return () => {page.style.overflow = was;};}, [inline]);

  const tags = useMemo(() => tagCounts(rooms, 40).map(item => item.tag), [rooms]);
  // What is being typed already filters; Enter turns it into conditions that can be taken off one by one.
  const typed = useMemo(() => text.trim() ? readQuestion(text, today, classes, tags) : null, [text, today, classes, tags]);
  const live = useMemo<HallQuery>(() => typed ? {...query, q: [query.q, typed.q].filter(Boolean).join(' '), tags: [...new Set([...(query.tags ?? []), ...(typed.tags ?? [])])], from: typed.from || query.from, to: typed.to || query.to, classId: typed.classId || query.classId, source: typed.source || query.source, hall: typed.hall || query.hall} : query, [query, typed]);
  const found = useMemo(() => findRooms(rooms, live), [rooms, live]);
  const filtered = hasConditions(live);
  const scoped = useMemo(() => findRooms(rooms, {...live, source: ''}), [rooms, live]);
  const counts = {all: scoped.length, homework: scoped.filter(row => row.source === 'homework').length, direct: scoped.filter(row => row.source === 'direct').length};
  const themes = useMemo(() => countHalls(rooms), [rooms]), themed = useMemo(() => new Map(countHalls(findRooms(rooms, {...live, hall: ''})).map(hall => [hall.kind, hall.count])), [rooms, live]);
  const years = useMemo(() => schoolYears(rooms), [rooms]), nowYear = schoolYear(today.slice(0, 7));
  const [pickedYear, setYear] = useState<number | null>(null), year = pickedYear ?? (filtered && found.length ? schoolYear(archiveMonth(found[0].createdAt)) : years[0] ?? nowYear);
  const drawers = useMemo(() => monthDrawers(found, year), [found, year]);
  const inMonth = useMemo(() => month ? roomsOfMonth(found, month) : [], [found, month]);
  const submit = (event?: FormEvent) => {event?.preventDefault(); if (typed) {go({...live, view: view === 'list' ? 'list' : 'drawers', month: ''}); setText('');}};
  const change = (patch: Partial<HallQuery>) => {go({...query, ...patch}, true); setYear(null);};
  const clear = () => {setText(''); setYear(null); go({view: view === 'list' ? 'list' : 'drawers', sort: query.sort}, true);};
  const drawersHome = () => go({...query, view: 'drawers', month: ''});
  const openRoom = (id: string) => onOpen(id);
  const chooseWalk = (kind: 'courtyard' | 'corridor') => {setWalkIn(kind); localStorage.setItem('stone-hall-walk', kind); void loadPhotos(kind, assetUrl).catch(() => undefined);};

  // The walk behind the drawers is fetched once someone reaches for them, or in the quiet after the page has settled.
  const [near, setNear] = useState(false);
  useEffect(() => {
    const idle = setTimeout(() => {if ((navigator as {connection?: {saveData?: boolean}}).connection?.saveData) return; void loadPhotos(walkIn, assetUrl).catch(() => undefined); void document.fonts.load('800 46px "Nanum Myeongjo"', [...new Set(rooms.map(room => room.title).join('') + '0123456789월서랍장으로')].join('')).catch(() => undefined); void loadClip(assetUrl(`open-${walkIn}-${narrow ? 'm' : 'pc'}.mp4`)).catch(() => undefined);}, near ? 0 : 4000);
    return () => clearTimeout(idle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walkIn, narrow, assetUrl, rooms.length, near]);

  // Thumbnails arrive for what is on screen and one page ahead; an opened drawer asks for its whole month during the clip.
  const size = slim ? PHONE_WALL : WALL, soon = opening?.month || (view === 'courtyard' || view === 'corridor' ? month : '');
  const wanted = (soon ? roomsOfMonth(found, soon) : view === 'drawers' ? found.slice(page * size, (page + 2) * size) : []).map(room => room.id).join(',');
  useEffect(() => {if (wanted) onNeed?.(wanted.split(','));}, [wanted, onNeed]);

  // The drawer's last picture stays until the hall behind it is drawn, then melts into it.
  const hallReady = useCallback(() => {setOpening(now => now ? {...now, step: 'leaving'} : now);}, []);
  useEffect(() => {if (!opening?.step) return; const timer = setTimeout(() => setOpening(null), opening.step === 'leaving' ? 1000 : 9000); return () => clearTimeout(timer);}, [opening?.step]);

  const months = useMemo(() => [...new Set(found.map(row => archiveMonth(row.createdAt)))].sort(), [found]);
  const monthAt = months.indexOf(month), walking = (view === 'courtyard' || view === 'corridor') && !!month;
  const crumbs = [
    {label: '메인', icon: true, act: onHome},
    {label: NAME, act: drawersHome},
    ...(month ? [{label: `${month.slice(0, 4)}년 ${monthLabel(month)}`, act: undefined}] : [{label: '전체 목록', act: undefined}]),
  ];
  const conditions: {key: string; label: string; off: Partial<HallQuery>}[] = [
    ...(query.from || query.to ? [{key: 'when', label: query.from && query.to && query.from.slice(0, 7) === query.to.slice(0, 7) ? monthLabel(query.from) : `${query.from ? monthLabel(query.from) : ''}~${query.to ? monthLabel(query.to) : ''}`, off: {from: '', to: ''}}] : []),
    ...(query.tags ?? []).map(tag => ({key: `#${tag}`, label: `#${tag}`, off: {tags: query.tags!.filter(item => item !== tag)}})),
    ...(query.q ? [{key: 'q', label: `“${query.q}”`, off: {q: ''}}] : []),
  ];

  const views = <div className="sh-views" role="group" aria-label={walking ? '보는 방법' : '서랍을 열면 들어갈 곳'}>
    {([['courtyard', '중정', Trees], ['corridor', '회랑', MoveUp]] as const).map(([kind, label, Icon]) => <button type="button" key={kind} aria-pressed={walking ? view === kind : inline && walkIn === kind} onClick={() => {chooseWalk(kind); if (month && !inline) go({...query, view: kind}, true);}}><Icon size={15}/>{label}</button>)}
    <button type="button" aria-pressed={view === 'list'} onClick={() => go({...query, view: 'list'})}><LayoutGrid size={15}/>목록</button>
  </div>;
  const ask = <div className="sh-ask"><Search size={18}/><input value={text} onChange={event => {setText(event.target.value); setPage(0); setYear(null);}} placeholder="예) 4월에 숙제로 받은 봄 그림" aria-label="전시실 찾기" enterKeyHint="search"/>
    {text && <button type="button" className="sh-clear" aria-label="지우기" onClick={() => setText('')}><X size={16}/></button>}
    {onBerry && <button type="button" className="sh-berry" onClick={() => onBerry(text.trim(), live)}><Sparkles size={15}/>베리에게</button>}</div>;
  const chips = <div className="sh-chips">
      <div className="sh-source" role="group" aria-label="만든 방법">{([['', '전체', counts.all], ['homework', SOURCE.homework, counts.homework], ['direct', SOURCE.direct, counts.direct]] as const).map(([value, label, count]) => <button type="button" key={value} aria-pressed={(live.source ?? '') === value} className={value ? `is-${value}` : undefined} onClick={() => change({source: value})}>{label}<i>{count}</i></button>)}</div>
      <select aria-label="학급" value={query.classId ?? ''} onChange={event => change({classId: event.target.value})}><option value="">모든 학급</option>{classes.map(room => <option key={room.id} value={room.id}>{room.name}</option>)}</select>
      <select aria-label="주제" value="" onChange={event => event.target.value && change({tags: [...new Set([...(query.tags ?? []), event.target.value])]})}><option value="">주제</option>{tagCounts(found, 24).map(item => <option key={item.tag} value={item.tag}>#{item.tag} ({item.count})</option>)}</select>
      <select aria-label="정렬" value={query.sort ?? 'new'} onChange={event => change({sort: event.target.value as HallSort})}>{Object.entries(HALL_SORTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
      {conditions.map(item => <button type="button" key={item.key} className="sh-cond" onClick={() => change(item.off)}>{item.label}<X size={13}/></button>)}
      {filtered && <button type="button" className="sh-reset" onClick={clear}>모두 지우기</button>}
  </div>;
  const shelf = themes.length > 1 && <div className="sh-themes" role="group" aria-label="테마별로 보기">
    <button type="button" aria-pressed={!live.hall} onClick={() => change({hall: ''})}>모든 테마<i>{[...themed.values()].reduce((sum, count) => sum + count, 0)}</i></button>
    {themes.map(({kind}) => <button type="button" key={kind} aria-pressed={live.hall === kind} onClick={() => change({hall: live.hall === kind ? '' : kind})}><HallPicture kind={kind}/>{hallName(kind, 'ko')}<i>{themed.get(kind) ?? 0}</i></button>)}
  </div>;

  return <div className={`sh-root is-${view}${inline ? ' is-inline' : ''}`} onPointerEnter={() => setNear(true)}>
    {!inline && <nav className="sh-nav" aria-label="전시관 이동">
      <button type="button" className="sh-back" onClick={drawersHome}><ArrowLeft size={18}/><span>서랍장으로</span></button>
      <ol className="sh-crumbs">{crumbs.map((crumb, i) => <li key={i}>{crumb.act ? <button type="button" onClick={crumb.act}>{crumb.icon && <Home size={14}/>}{crumb.label}</button> : <b aria-current="page">{crumb.label}</b>}</li>)}</ol>
      {walking ? <div className="sh-months">
        <button type="button" aria-label="앞 달 전시관" disabled={monthAt <= 0} onClick={() => go({...query, month: months[monthAt - 1]}, true)}><ChevronLeft size={17}/></button><b>{monthLabel(month)}</b>
        <button type="button" aria-label="다음 달 전시관" disabled={monthAt < 0 || monthAt >= months.length - 1} onClick={() => go({...query, month: months[monthAt + 1]}, true)}><ChevronRight size={17}/></button>
      </div> : null}
      {views}
      {!walking && (onManage || onCreate) && <div className="sh-tools">
        {onManage && <button type="button" aria-label="전시실 관리" onClick={onManage}><Settings2 size={16}/><span>관리</span></button>}
        {onCreate && <button type="button" className="is-main" aria-label="새 전시실 만들기" onClick={onCreate}><Plus size={16}/><span>새 전시실</span></button>}
      </div>}
    </nav>}

    {!walking && <form className="sh-find" onSubmit={submit} role="search">
      {inline ? <><div className="sh-top"><h2><Landmark size={20}/>우리 전시관</h2>{ask}{chips}</div><div className="sh-low">{shelf}{views}{onManage && <button type="button" className="sh-manage" aria-label="전시실 관리" onClick={onManage}><Settings2 size={16}/><span>관리</span></button>}</div></> : <>{ask}{chips}{shelf}</>}
    </form>}

    {view === 'drawers' && <Drawers title={!slim && live.hall && !hasConditions({...live, hall: ''}) ? hallName(live.hall, 'ko') : filtered ? '찾은 전시실' : ''} {...{found, filtered, drawers, year, years, page, setPage, narrow: slim, assetUrl, setYear, month: opening?.month ?? ''}} zoom={opening?.origin ?? ''} onRoom={openRoom} onDrawer={(next, origin) => {if (!opening) setOpening({month: next, origin});}}/>}
    {(view === 'list' || (view !== 'drawers' && !month)) && <RoomList rooms={month ? inMonth : found} onNeed={onNeed} onOpen={openRoom} onWalk={next => go({...query, view: walkIn, month: next})}/>}
    {walking && (!opening || opening.step) && <WalkStage key={`${view}-${month}-${inMonth.length}`} kind={view} month={month} rooms={inMonth} filtered={filtered} startRoom={startRoom} assetUrl={assetUrl} onOpen={openRoom} onExit={drawersHome} onAll={() => go({...query, q: '', tags: [], from: '', to: '', classId: '', source: '', hall: ''}, true)} onList={() => go({...query, view: 'list'})} onReady={hallReady}/>}
    {opening && <Opening month={opening.month} kind={walkIn} narrow={narrow} assetUrl={assetUrl} leaving={opening.step === 'leaving'} onDone={() => {go({...live, view: walkIn, month: opening.month}); setText(''); setOpening({...opening, step: 'inside'});}}/>}
  </div>;
}

function RoomPicture({room, eager}: {room: HallRoomRow; eager?: boolean}) {
  return <><span className="sh-pic">{room.cover ? <img src={room.cover} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async"/> : <em>{room.cover === undefined ? '' : room.approvedCount ? '전시실에서 볼 수 있어요' : '아직 작품이 없어요'}</em>}</span>
    <span className="sh-cap"><strong>{room.title}</strong><small><i className={`sh-tag is-${room.source}`}>{room.source === 'homework' ? '숙제' : '직접'}</i>{room.className} · {dayLabel(room.createdAt)} · {room.approvedCount}점</small></span></>;
}

function Drawers({title, found, filtered, drawers, year, years, page, setPage, narrow, assetUrl, setYear, onRoom, onDrawer, month, zoom}: {
  title: string; found: HallRoomRow[]; filtered: boolean; drawers: ReturnType<typeof monthDrawers>; year: number; years: number[]; page: number; setPage: (page: number) => void; narrow: boolean; assetUrl: Props['assetUrl'];
  setYear: (year: number) => void; onRoom: (id: string) => void; onDrawer: (month: string, origin: string) => void; month: string; zoom: string;
}) {
  const plate = narrow ? PLATE.m : PLATE.pc, size = narrow ? PHONE_WALL : WALL, pages = Math.max(1, Math.ceil((filtered ? found.length : Math.min(found.length, size * 3)) / size)), at = Math.min(page, pages - 1);
  const shown = found.slice(at * size, (at + 1) * size), columns = plate.cols.length - 1;
  const newer = years.filter(item => item > year).at(-1), older = years.find(item => item < year);
  return <main className={`sh-stage${narrow ? ' is-phone' : ''}`}>
    <div className={`sh-plate${zoom ? ' is-zooming' : ''}`} style={{'--ratio': plate.ratio, '--label': `url("${assetUrl('label.webp')}")`, transformOrigin: zoom || undefined} as CSSProperties}>
      <img className="sh-plate-img" src={assetUrl(narrow ? 'main-m.webp' : 'main-pc.webp')} alt="" fetchPriority="high"/>
      {!narrow && <><img className="sh-side-l" src={assetUrl('main-l.webp')} alt="" loading="lazy"/><img className="sh-side-r" src={assetUrl('main-r.webp')} alt="" loading="lazy"/></>}
      {plate.frames.map((frame, i) => shown[i] ? <button type="button" key={shown[i].id} className={`sh-frame${i ? '' : ' is-large'}`} style={box(frame)} onClick={() => onRoom(shown[i].id)} aria-label={`${shown[i].title} 전시실로 들어가기`}><RoomPicture room={shown[i]} eager/><span className="sh-enter"><DoorOpen size={15}/>전시실로 들어가기</span></button>
        : <span key={i} className="sh-frame is-empty" style={box(frame)}>{i === 0 && !shown.length ? filtered ? '조건에 맞는 전시실이 없어요' : '첫 전시실을 만들어 보세요' : ''}</span>)}
      <div className="sh-plaque">
        <h1>{title ? <>{title} <b>{found.length}</b></> : '지금 전시 중'}</h1>
        {pages > 1 && <span className="sh-pager"><button type="button" aria-label="앞 전시실" disabled={!at} onClick={() => setPage(at - 1)}><ChevronLeft size={17}/></button><small>{at + 1} / {pages}</small><button type="button" aria-label="다음 전시실" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}><ChevronRight size={17}/></button></span>}
      </div>
      <div className="sh-year"><button type="button" aria-label="지난 학년도" disabled={older === undefined} onClick={() => older !== undefined && setYear(older)}><ChevronLeft size={16}/></button><b>{year}학년도</b><button type="button" aria-label="다음 학년도" disabled={newer === undefined} onClick={() => newer !== undefined && setYear(newer)}><ChevronRight size={16}/></button></div>
      {drawers.map((drawer, i) => {
        const c = i % columns, r = Math.floor(i / columns), rect = [plate.cols[c], plate.rows[r], plate.cols[c + 1] - plate.cols[c], plate.rows[r + 1] - plate.rows[r]];
        return <button type="button" key={drawer.month} className={`sh-drawer${drawer.month === month ? ' is-open' : ''}`} style={box(rect)} disabled={!drawer.total} aria-label={`${drawer.label} 서랍, 전시실 ${drawer.total}개. 숙제 연동 ${drawer.homework}개, 직접 만든 ${drawer.direct}개`} onClick={() => onDrawer(drawer.month, `${rect[0] + rect[2] / 2}% ${rect[1] + rect[3] / 2}%`)}>
          <span className="sh-label"><b>{drawer.label}</b>{drawer.total > 0 && <i>{drawer.total}</i>}</span>
          {drawer.total > 0 && <span className="sh-split" aria-hidden="true"><i className="is-homework" style={{flexGrow: drawer.homework}}/><i className="is-direct" style={{flexGrow: drawer.direct}}/></span>}
        </button>;
      })}
    </div>
  </main>;
}

/** The drawer glides open, the month's hall is inside it, and the picture gives way to the real walk behind it. */
// Where the blank brass card is in each clip: [seconds, left, top, width, height] in percent, followed frame by frame.
const TRACK = clips as Record<string, number[][]>;
function Opening({month, kind, narrow, assetUrl, leaving, onDone}: {leaving: boolean; month: string; kind: 'courtyard' | 'corridor'; narrow: boolean; assetUrl: Props['assetUrl']; onDone: () => void}) {
  const key = `${kind}-${narrow ? 'm' : 'pc'}`, video = useRef<HTMLVideoElement>(null), card = useRef<HTMLSpanElement>(null), done = useRef(false);
  const [clip, setClip] = useState<string | null>(null), [phase, setPhase] = useState<'closed' | 'playing' | 'in'>('closed');
  const finish = useCallback(() => {if (done.current) return; done.current = true; setPhase('in'); void Promise.allSettled([loadPhotos(kind, assetUrl), new Promise(resolve => setTimeout(resolve, 1000))]).then(onDone);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);
  useEffect(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches; let alive = true;
    // A slow line never holds the visitor: after 1.6 seconds the still picture of the open drawer takes over.
    const late = setTimeout(() => {if (alive && !video.current?.currentTime) finish();}, still ? 350 : 2400);
    if (!still) void Promise.race([loadClip(assetUrl(`open-${key}.mp4`)), new Promise<never>((_, reject) => setTimeout(() => reject(new Error('slow')), 1600))]).then(url => {if (alive) setClip(url);}).catch(() => {if (alive) finish();});
    return () => {alive = false; clearTimeout(late);};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The month stays written on the brass card while the drawer moves.
  useEffect(() => {
    const track = TRACK[key]; if (!track?.length) return; let raf = 0;
    const follow = () => {
      const time = video.current?.currentTime ?? 0, at = Math.max(1, track.findIndex(point => point[0] >= time)), b = track[time >= track[track.length - 1][0] ? track.length - 1 : at], a = track[time >= track[track.length - 1][0] ? track.length - 1 : at - 1], k = b[0] > a[0] ? Math.max(0, Math.min(1, (time - a[0]) / (b[0] - a[0]))) : 0;
      const [left, top, width, height] = [1, 2, 3, 4].map(n => a[n] + (b[n] - a[n]) * k), node = card.current;
      if (node) {node.style.left = `${left}%`; node.style.top = `${top}%`; node.style.width = `${width}%`; node.style.height = `${height}%`;}
      raf = requestAnimationFrame(follow);
    };
    follow(); return () => cancelAnimationFrame(raf);
  }, [key]);
  return <div className={`sh-opening is-${phase}${leaving ? ' is-leaving' : ''}${narrow ? ' is-phone' : ''}`} onClick={finish} role="presentation">
    <div className="sh-shot">
      <img src={assetUrl(`drawer-${narrow ? 'm' : 'pc'}.webp`)} alt=""/>
      {clip && <video ref={video} src={clip} muted playsInline autoPlay onPlaying={() => setPhase('playing')} onEnded={finish} onError={finish}/>}
      {phase === 'in' && !clip && <img className="sh-shot-open" src={assetUrl(`open-${kind === 'courtyard' ? 'court' : 'corr'}-${narrow ? 'm' : 'pc'}.webp`)} alt=""/>}
      <span ref={card} className="sh-card">{monthLabel(month)}</span>
    </div>
    {phase === 'in' && <Gate month={month}/>}
    {phase !== 'in' && <button type="button" className="sh-skip" onClick={finish}>건너뛰기</button>}
  </div>;
}

// Motes of light: [direction in degrees, reach in vmax, size in px, start of its loop in seconds].
const MOTES = Array.from({length: 26}, (_, i) => [(i * 137.5) % 360, 38 + (i * 17) % 34, 3 + (i * 7) % 6, (i * .37) % 2.6]);
/** Through the drawer into the light, for as long as the hall needs. Only transform and opacity move, so it stays smooth while the 3D is being built. */
function Gate({month}: {month: string}) {
  return <div className="sh-gate" role="status">
    <span className="sh-gate-rays" aria-hidden="true"/>
    {[0, 1, 2, 3, 4].map(i => <span key={i} className="sh-gate-frame" aria-hidden="true" style={{animationDelay: `${i * .52 - 2.6}s`}}/>)}
    {MOTES.map(([turn, reach, size, at], i) => <span key={i} className="sh-gate-way" aria-hidden="true" style={{rotate: `${turn}deg`}}><i style={{'--reach': `${reach}vmax`, width: size, height: size, animationDelay: `-${at}s`} as CSSProperties}/></span>)}
    <span className="sh-gate-light" aria-hidden="true"/>
    <p><strong>{monthLabel(month)} 전시관</strong><span>진입합니다</span></p>
  </div>;
}

function WalkStage({kind, month, rooms, filtered, startRoom, assetUrl, onOpen, onExit, onAll, onList, onReady}: {onReady: () => void; 
  kind: 'courtyard' | 'corridor'; month: string; rooms: HallRoomRow[]; filtered: boolean; startRoom?: string | null; assetUrl: Props['assetUrl']; onOpen: (id: string) => void; onExit: () => void; onAll: () => void; onList: () => void;
}) {
  const sections = useMemo(() => monthSections(rooms), [rooms]), first = Math.max(0, sections.findIndex(part => part.some(room => room.id === startRoom)));
  const [section, setSection] = useState(first), shown = sections[Math.min(section, sections.length - 1)];
  const host = useRef<HTMLDivElement>(null), walk = useRef<Walk | null>(null);
  const [state, setState] = useState<WalkState>({focus: -1, near: -1, moving: false, loaded: 0, total: 0, failed: false}), [ready, setReady] = useState(false), [error, setError] = useState(false), [index, setIndex] = useState(false), [hint, setHint] = useState(true);
  // Built once the thumbnails are known, and only again when the pictures on the walls really change.
  const waiting = shown.some(room => room.cover === undefined), hung = shown.map(room => `${room.id}:${room.cover ? 1 : 0}`).join();
  const calls = useRef({onOpen, onExit, onReady}); calls.current = {onOpen, onExit, onReady};
  useEffect(() => {
    let alive = true, mine: Walk | null = null; setReady(false); setError(false);
    if (waiting) return;
    // The labels are drawn once, so their typeface has to be there first (but never for long).
    const type = Promise.race([document.fonts.load('800 46px "Nanum Myeongjo"', `${shown.map(room => room.title).join('')}0123456789월서랍장으로`), new Promise(resolve => setTimeout(resolve, 1500))]).catch(() => undefined);
    void Promise.all([loadWalk(), loadPhotos(kind, assetUrl), type]).then(([lib, images]) => {
      if (!alive || !host.current) return;
      mine = lib.createHallWalk(host.current, {
        T: lib.T, kind, images, title: monthLabel(month), start: startRoom, still: matchMedia('(prefers-reduced-motion: reduce)').matches, label: `${monthLabel(month)} 전시관. 끌어서 둘러보고, 방향키로 걷고, 액자를 누르면 그 앞으로 걸어가요.`,
        rooms: shown.map(room => ({id: room.id, title: room.title, source: room.source, cover: room.cover ?? null, meta: `${room.className} · ${dayLabel(room.createdAt)} · ${room.approvedCount}점`})),
        onState: (next: WalkState) => {if (alive) setState(next);}, onEnter: (id: string) => calls.current.onOpen(id), onExit: () => calls.current.onExit(),
      }) as Walk;
      walk.current = mine; (window as unknown as {__hall?: Walk}).__hall = mine; setReady(true); requestAnimationFrame(() => requestAnimationFrame(() => {if (!alive) return; calls.current.onReady(); mine?.arrive();}));
    }).catch(reason => {console.error(reason); if (alive) {setError(true); calls.current.onReady();}});
    return () => {alive = false; mine?.dispose(); walk.current = null;};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, month, hung, waiting, startRoom, assetUrl]);
  useEffect(() => {if (state.moving && ready) {const timer = setTimeout(() => setHint(false), 4000); return () => clearTimeout(timer);}}, [state.moving, ready]);
  const at = state.focus >= 0 ? state.focus : state.near, room = shown[at], arrived = state.focus >= 0 && !state.moving;
  if (error || state.failed) return <div className="sh-fallback"><p>이 기기에서는 걷는 전시관을 열지 못했어요. 목록으로 보여 드릴게요.</p><RoomList rooms={rooms} onOpen={onOpen}/></div>;
  return <main className={`sh-walk${ready ? ' is-ready' : ''}`}>
    <div ref={host} className="sh-canvas"/>
    {!ready && <p className="sh-wait" role="status"><LoaderCircle className="spin" size={18}/>{monthLabel(month)} 전시관 문을 열고 있어요</p>}
    <div className="sh-side">
      <button type="button" className="sh-index-btn" aria-expanded={index} onClick={() => setIndex(!index)}><ListTree size={16}/>전시실 {shown.length}</button>
      {filtered && <button type="button" className="sh-index-btn" onClick={onAll}>{monthLabel(month)} 전체 보기</button>}
      {sections.length > 1 && <span className="sh-sections">{sections.map((_, i) => <button type="button" key={i} aria-pressed={section === i} onClick={() => setSection(i)}>{i + 1}구역</button>)}</span>}
    </div>
    {index && <aside className="sh-index" aria-label={`${monthLabel(month)} 전시실 찾아가기`}><header><b>누르면 그 앞으로 걸어가요</b><button type="button" aria-label="닫기" onClick={() => setIndex(false)}><X size={17}/></button></header>
      <ol>{shown.map((item, i) => <li key={item.id}><button type="button" aria-current={at === i ? 'true' : undefined} onClick={() => {walk.current?.visit(i); if (matchMedia('(max-width: 760px)').matches) setIndex(false);}}>{item.cover ? <img src={item.cover} alt="" loading="lazy"/> : <span/>}<span><strong>{item.title}</strong><small><i className={`sh-tag is-${item.source}`}>{item.source === 'homework' ? '숙제' : '직접'}</i>{item.className} · {dayLabel(item.createdAt)}</small></span></button></li>)}</ol>
      <button type="button" className="sh-index-all" onClick={onList}><LayoutGrid size={15}/>목록 화면으로 보기</button></aside>}
    {ready && !shown.length && <p className="sh-wait">이 달에는 아직 전시실이 없어요</p>}
    {ready && hint && !room && !!shown.length && <p className="sh-hint">액자를 누르면 그 앞으로 걸어가요 · 바닥을 누르면 그곳으로 · 끌면 둘러보기</p>}
    {ready && room && !state.moving && <div className="sh-door">
      <button type="button" className="sh-step" aria-label="앞 전시실" onClick={() => walk.current?.next(-1)}><ChevronLeft size={20}/></button>
      <div><strong>{room.title}</strong><small><i className={`sh-tag is-${room.source}`}>{room.source === 'homework' ? '숙제' : '직접'}</i>{room.className} · {dayLabel(room.createdAt)} · {room.approvedCount}점</small></div>
      <button type="button" className="sh-go" onClick={() => walk.current?.enter(at)}><DoorOpen size={17}/>{arrived ? '전시실로 들어가기' : '들어가기'}</button>
      <button type="button" className="sh-step" aria-label="다음 전시실" onClick={() => walk.current?.next(1)}><ChevronRight size={20}/></button>
    </div>}
    <WorldJoystick disabled={!ready} english={false} onMove={(x, y) => walk.current?.setStick(x, y)}/>
  </main>;
}

/** The plain way: every found 전시실 under its month, for quick work and for devices without 3D. */
function RoomList({rooms, onOpen, onWalk, onNeed}: {onNeed?: (ids: string[]) => void; rooms: HallRoomRow[]; onOpen: (id: string) => void; onWalk?: (month: string) => void}) {
  const groups = useMemo(() => {const map = new Map<string, HallRoomRow[]>(); rooms.forEach(room => {const month = archiveMonth(room.createdAt); map.set(month, [...(map.get(month) ?? []), room]);}); return [...map];}, [rooms]);
  // A month asks for its thumbnails when it comes near the screen.
  const list = useRef<HTMLElement>(null), key = groups.map(([month, items]) => month + items.length).join();
  useEffect(() => {
    if (!onNeed || !list.current) return;
    const watch = new IntersectionObserver(entries => entries.forEach(entry => {if (entry.isIntersecting) {watch.unobserve(entry.target); onNeed((entry.target as HTMLElement).dataset.rooms!.split(','));}}), {root: list.current, rootMargin: '500px'});
    list.current.querySelectorAll('section').forEach(section => watch.observe(section)); return () => watch.disconnect();
  }, [key, onNeed]);
  return <main ref={list} className="sh-list">{!rooms.length && <p className="sh-none">조건에 맞는 전시실이 없어요. 조건을 하나씩 지워 보세요.</p>}{groups.map(([month, items]) => <section key={month} data-rooms={items.map(room => room.id).join()}>
    <h2>{month.slice(0, 4)}년 {monthLabel(month)}<small>{items.length}</small>{onWalk && <button type="button" onClick={() => onWalk(month)}>걸어서 보기<ChevronRight size={15}/></button>}</h2>
    <div>{items.map(room => <button type="button" key={room.id} className="sh-item" onClick={() => onOpen(room.id)}><RoomPicture room={room}/></button>)}</div>
  </section>)}</main>;
}
