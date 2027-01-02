"use client";

import {useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties} from "react";
import {ArrowLeft, ChevronLeft, ChevronRight, MoveHorizontal, Presentation} from "lucide-react";
import DolsumExhibitionWorld from "./dolsum-exhibition-world";
import ExhibitionScreen from "./exhibition-screen";
import {FRAME_EDGE, hangWorks, wallPages} from "@/lib/wall-exhibition/layout";
import {WALL_AREA, WALL_THEME_TEXT, wallAssetUrl, wallRoomUrl, type WallTheme} from "@/lib/wall-exhibition/themes";
import type {WorldArtwork} from "./exhibition-world";
import "@/styles/space-exhibition.css";
import "@/styles/wall-exhibition.css";

export type WallExhibitionWorldProps = {
  theme: WallTheme;
  roomTitle?: string;
  artworks: WorldArtwork[];
  locale?: string;
  paused?: boolean;
  onSelectArtwork: (id: string) => void;
  onExit: () => void;
};

const ROOM_RATIO = 16 / 9;

/** The one-wall rooms. 돌숨 has its own arrangement: one grand frame and the others beside it. */
export default function WallExhibitionWorld(props: WallExhibitionWorldProps) {
  return props.theme === "wall-dolsum" ? <DolsumExhibitionWorld {...props}/> : <WallRoom {...props}/>;
}

/** One lit wall with the class's works on it. Nothing to walk: tap a work to see it large; phones slide along the wall. */
function WallRoom({theme, roomTitle, artworks, locale = "ko", paused = false, onSelectArtwork, onExit}: WallExhibitionWorldProps) {
  const english = locale.startsWith("en"), text = WALL_THEME_TEXT[theme], area = WALL_AREA[theme];
  const view = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({width: 0, height: 0}), [wall, setWall] = useState(0), [slid, setSlid] = useState(false);
  const [ready, setReady] = useState<WallTheme | null>(null), [screen, setScreen] = useState({signal: 0, start: 0}), [screenOpen, setScreenOpen] = useState(false);
  const works = useMemo(() => artworks.filter(work => work.url || work.thumbnailUrl), [artworks]);
  const pages = useMemo(() => wallPages(works.length), [works.length]);
  const current = Math.min(wall, pages.length - 1), {start, end} = pages[current];
  const shown = useMemo(() => works.slice(start, end), [works, start, end]);

  useLayoutEffect(() => {
    const element = view.current;
    if (!element) return;
    const measure = () => setSize(old => old.width === element.clientWidth && old.height === element.clientHeight ? old : {width: element.clientWidth, height: element.clientHeight});
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // The room picture always covers the view; a tall phone sees a part of it and slides sideways.
  const room = useMemo(() => {
    const width = Math.max(size.width, size.height * ROOM_RATIO), height = width / ROOM_RATIO;
    const middle = (area.top + area.bottom) / 2 * height;
    return {width, height, top: -Math.min(Math.max(0, height - size.height), Math.max(0, middle - size.height / 2))};
  }, [size, area]);
  const hung = useMemo(() => hangWorks(shown.map(work => work.width && work.height ? work.width / work.height : undefined), (area.right - area.left) * room.width, (area.bottom - area.top) * room.height)
    .map(item => ({...item, x: item.x + area.left * room.width, y: item.y + area.top * room.height})), [shown, room, area]);
  const first = hung.length ? Math.min(...hung.map(item => item.x)) : 0, last = hung.length ? Math.max(...hung.map(item => item.x + item.width)) : 0;
  const slides = last - first + 32 > size.width && size.width > 0;

  // Each wall opens at its first work (or centred, when all of it fits).
  useLayoutEffect(() => {
    const element = view.current;
    if (!element || !hung.length) return;
    element.scrollLeft = last - first + 32 <= element.clientWidth ? (first + last - element.clientWidth) / 2 : first - 16;
  }, [hung, first, last]);

  const idle = !paused && !screenOpen;
  useEffect(() => {
    if (!idle || pages.length < 2) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && event.target.closest("input,textarea,select,[contenteditable=true]")) return;
      if (event.key === "ArrowRight") setWall(Math.min(pages.length - 1, current + 1));
      if (event.key === "ArrowLeft") setWall(Math.max(0, current - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [idle, pages.length, current]);

  const style = {"--wx-frame-image": `url("${wallAssetUrl("frame-gold")}")`, "--wx-lamp-image": `url("${wallAssetUrl("lamp-brass")}")`} as CSSProperties;
  return <section className={`sx-world wx-world wx-${theme}${ready === theme ? " is-lit" : ""}`} style={style} aria-label={english ? `${text.en} exhibition` : `${text.ko} 전시`}>
    <div ref={view} className="wx-view" onScroll={event => {if (slides && !slid && Math.abs(event.currentTarget.scrollLeft - first + 16) > 60) setSlid(true);}}>
      <div className="wx-room" style={{width: room.width, height: room.height, marginTop: room.top}}>
        {/* The works stay usable even if the room picture cannot load. */}
        <img key={theme} className="wx-room-image" src={wallRoomUrl(theme)} alt="" draggable={false} onLoad={() => setReady(theme)} onError={() => setReady(theme)}/>
        <ul key={current} className="wx-works">{hung.map(item => {
          const work = shown[item.index], artist = work.artistName || work.studentName || "", edge = item.height * FRAME_EDGE;
          const source = (item.height > 260 ? work.url || work.thumbnailUrl : work.thumbnailUrl || work.url)!;
          return <li key={work.id} style={{left: item.x, top: item.y, width: item.width, height: item.height, "--wx-edge": `${edge}px`, "--wx-size": `${item.height}px`} as CSSProperties}>
            <i className="wx-glow" aria-hidden="true"/><i className="wx-lamp" aria-hidden="true"/>
            <button type="button" className="wx-work" title={work.title} aria-label={english ? `View ${work.title}${artist ? ` by ${artist}` : ""}` : `${work.title}${artist ? `, ${artist}` : ""} 크게 보기`} onClick={() => onSelectArtwork(work.id)}>
              <span className="wx-mat"><img src={source} alt="" decoding="async" draggable={false}/></span>
            </button>
            {(artist || work.title) && <span className="wx-name" aria-hidden="true">{artist || work.title}</span>}
          </li>;
        })}</ul>
      </div>
    </div>
    <div className="sx-upper">
      <button type="button" className="sx-glass sx-back" aria-label={english ? "Leave" : "나가기"} onClick={onExit}><ArrowLeft size={16}/><span className="sx-label">{english ? "Leave" : "나가기"}</span></button>
      <div className="sx-glass sx-location"><span>{english ? text.en : text.ko}</span><strong>{roomTitle || (english ? "Exhibition" : "전시")}</strong></div>
      <div className="sx-upper-right">{!!works.length && <button type="button" className="sx-glass" aria-label={english ? "Slideshow" : "작품 슬라이드"} onClick={() => setScreen(value => ({signal: value.signal + 1, start}))}><Presentation size={16}/><span className="sx-label">{english ? "Slideshow" : "작품 슬라이드"}</span></button>}</div>
    </div>
    <div className="sx-lower wx-lower">
      <ExhibitionScreen artworks={works} english={english} paused={paused} dock={false} monitorOverview={false} openSignal={screen.signal} startIndex={screen.start} onExpanded={setScreenOpen} onSelectArtwork={onSelectArtwork}/>
      {pages.length > 1 && <nav className="sx-glass sx-pages" aria-label={english ? "Walls" : "벽 이동"}>
        <button type="button" disabled={current === 0} onClick={() => setWall(current - 1)} aria-label={english ? "Previous wall" : "이전 벽"}><ChevronLeft size={20}/></button>
        <span aria-live="polite">{english ? `Wall ${current + 1} / ${pages.length}` : `${current + 1} / ${pages.length} 벽`}</span>
        <button type="button" disabled={current >= pages.length - 1} onClick={() => setWall(current + 1)} aria-label={english ? "Next wall" : "다음 벽"}><ChevronRight size={20}/></button>
      </nav>}
      {slides && !slid && <p className="sx-glass wx-hint"><MoveHorizontal size={15}/>{english ? "Slide sideways to see more" : "옆으로 밀어서 더 보세요"}</p>}
    </div>
    {ready !== theme && <p className="sx-glass sx-status" role="status">{english ? "Opening the gallery…" : "전시실을 여는 중…"}</p>}
    {ready === theme && !works.length && <p className="sx-glass sx-status">{english ? "No works are on display yet." : "아직 전시된 작품이 없어요."}</p>}
  </section>;
}
