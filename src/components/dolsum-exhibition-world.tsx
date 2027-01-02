"use client";

import {useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties} from "react";
import {ArrowLeft, ChevronLeft, ChevronRight, Presentation} from "lucide-react";
import ExhibitionScreen from "./exhibition-screen";
import {FRAME_EDGE, hangWorks, wallPages} from "@/lib/wall-exhibition/layout";
import {WALL_AREA, WALL_THEME_TEXT, wallRoomUrl} from "@/lib/wall-exhibition/themes";
import type {WorldArtwork} from "./exhibition-world";
import type {WallExhibitionWorldProps} from "./wall-exhibition-world";
import "@/styles/space-exhibition.css";
import "@/styles/wall-exhibition.css";

/** The room picture, and where its frame and the basalt stand are in it. */
const ROOM_RATIO = 1672 / 941, FRAME = {left: .273, top: .155, right: .727, bottom: .697}, STAND = {left: .205, top: .805, right: .79, bottom: .948};
/** Room kept clear at the top for the buttons. */
const HEAD = 70;

const artistOf = (work: WorldArtwork) => work.artistName || work.studentName || "";

/** 돌숨 전시실: one work large in the lit frame over the basalt stand, and every other work of the class on the same wall beside it (below it on a phone). */
export default function DolsumExhibitionWorld({roomTitle, artworks, locale = "ko", paused = false, onSelectArtwork, onExit}: WallExhibitionWorldProps) {
  const english = locale.startsWith("en"), text = WALL_THEME_TEXT["wall-dolsum"], paper = WALL_AREA["wall-dolsum"];
  const view = useRef<HTMLDivElement>(null), [size, setSize] = useState({width: 0, height: 0}), [chosen, setChosen] = useState<string | null>(null);
  const [ready, setReady] = useState(false), [screen, setScreen] = useState({signal: 0, start: 0}), [screenOpen, setScreenOpen] = useState(false);
  const works = useMemo(() => artworks.filter(work => work.url || work.thumbnailUrl), [artworks]);
  const current = Math.max(0, works.findIndex(work => work.id === chosen)), work = works[current], pages = useMemo(() => wallPages(works.length), [works.length]);
  const page = pages.find(item => current < item.end) ?? pages[0], beside = works.slice(page.start, page.end), half = Math.ceil(beside.length / 2);

  useLayoutEffect(() => {
    const element = view.current;
    if (!element) return;
    const measure = () => setSize(old => old.width === element.clientWidth && old.height === element.clientHeight ? old : {width: element.clientWidth, height: element.clientHeight});
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const wide = size.width >= 720 && size.width > size.height;
  const room = useMemo(() => {
    if (wide) {
      const width = Math.max(size.width, size.height * ROOM_RATIO), height = width / ROOM_RATIO;
      // A short, very wide screen keeps the frame and the stand rather than the floor.
      return {width, height, left: (size.width - width) / 2, top: -Math.max(0, Math.min(height - size.height, FRAME.top * height - HEAD))};
    }
    // On a phone the frame fills the width and the dark sides of the room run off the screen.
    const width = Math.min((size.width - 20) / (FRAME.right - FRAME.left), Math.max(460, size.height * .62) * ROOM_RATIO), height = width / ROOM_RATIO;
    return {width, height, left: (size.width - width) / 2, top: HEAD - 4 - FRAME.top * height};
  }, [size, wide]);
  const sides = useMemo(() => {
    if (!wide) return [];
    const inner = room.left + FRAME.left * room.width - 26, area = {width: Math.max(0, inner - 18), height: Math.min(size.height - HEAD - 24, (STAND.top - .02) * room.height + room.top - HEAD)};
    return [beside.slice(0, half), beside.slice(half)].map((list, side) => hangWorks(list.map(item => item.width && item.height ? item.width / item.height : undefined), area.width, area.height).map(item => {
      // A lone work on a side stays small: the grand frame is the star.
      const most = Math.min(1, 112 / item.height), width = item.width * most, height = item.height * most;
      return {work: list[item.index], x: (side ? size.width - 18 - area.width : 18) + item.x + (item.width - width) / 2, y: HEAD + item.y + (item.height - height) / 2, width, height};
    })).flat();
  }, [wide, room, size, beside, half]);

  const idle = !paused && !screenOpen && works.length > 1, step = (by: number) => setChosen(works[(current + by + works.length) % works.length]?.id ?? null);
  useEffect(() => {
    if (!idle) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && event.target.closest("input,textarea,select,[contenteditable=true]")) return;
      const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      if (by) setChosen(works[(current + by + works.length) % works.length].id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [idle, works, current]);

  const box = (area: {left: number; top: number; right: number; bottom: number}): CSSProperties => ({left: `${area.left * 100}%`, top: `${area.top * 100}%`, width: `${(area.right - area.left) * 100}%`, height: `${(area.bottom - area.top) * 100}%`});
  const label = (item: WorldArtwork) => {const artist = artistOf(item); return english ? `Show ${item.title}${artist ? ` by ${artist}` : ""}` : `${artist ? `${artist}, ` : ""}${item.title} 가운데에 걸기`;};
  return <section className={`sx-world dx-world${ready ? " is-lit" : ""}${wide ? " is-wide" : ""}`} aria-label={english ? `${text.en} exhibition` : `${text.ko} 전시`}>
    <div ref={view} className="dx-view">
      <div className="dx-room" style={{width: room.width, height: room.height, marginLeft: room.left, marginTop: room.top}}>
        {/* The works stay usable even if the room picture cannot load. */}
        <img className="dx-room-image" src={wallRoomUrl("wall-dolsum")} alt="" draggable={false} onLoad={() => setReady(true)} onError={() => setReady(true)}/>
        {work && <button type="button" className="dx-grand" style={box(paper)} aria-label={english ? `View ${work.title} closely` : `${work.title} 크게 보기`} onClick={() => onSelectArtwork(work.id)}><img key={work.id} src={(work.url || work.thumbnailUrl)!} alt="" decoding="async" draggable={false}/></button>}
        {work && <div className="dx-plate" style={{...box(STAND), ...(wide ? {} : {left: (-room.left + 10) / room.width * 100 + "%", width: (size.width - 20) / room.width * 100 + "%"})}}>
          {works.length > 1 && <button type="button" onClick={() => step(-1)} aria-label={english ? "Previous work" : "이전 친구 보기"}><ChevronLeft size={24}/></button>}
          <p aria-live="polite"><b>{artistOf(work) || work.title}</b>{artistOf(work) && <span>{work.title}</span>}</p>
          {works.length > 1 && <button type="button" onClick={() => step(1)} aria-label={english ? "Next work" : "다음 친구 보기"}><ChevronRight size={24}/></button>}
        </div>}
      </div>
      {wide ? <ul className="dx-beside">{sides.map(({work: item, x, y, width, height}) => <li key={item.id} style={{left: x, top: y, width, height, "--dx-edge": `${height * FRAME_EDGE}px`, "--dx-size": `${height}px`} as CSSProperties}>
        <button type="button" className={item.id === work?.id ? "is-on" : ""} aria-label={label(item)} aria-pressed={item.id === work?.id} onClick={() => setChosen(item.id)}><img src={(item.thumbnailUrl || item.url)!} alt="" decoding="async" draggable={false}/></button>
        <span aria-hidden="true">{artistOf(item) || item.title}</span>
      </li>)}</ul>
        : works.length > 1 && <ul className="dx-below">{beside.map(item => <li key={item.id}><button type="button" className={item.id === work?.id ? "is-on" : ""} aria-label={label(item)} aria-pressed={item.id === work?.id} onClick={() => {setChosen(item.id); view.current?.scrollTo({top: 0, behavior: "smooth"});}}><img src={(item.thumbnailUrl || item.url)!} alt="" decoding="async" draggable={false}/></button><span aria-hidden="true">{artistOf(item) || item.title}</span></li>)}</ul>}
    </div>
    <div className="sx-upper">
      <button type="button" className="sx-glass sx-back" aria-label={english ? "Leave" : "나가기"} onClick={onExit}><ArrowLeft size={16}/><span className="sx-label">{english ? "Leave" : "나가기"}</span></button>
      <div className="sx-glass sx-location"><span>{english ? text.en : text.ko}</span><strong>{roomTitle || (english ? "Exhibition" : "전시")}</strong></div>
      <div className="sx-upper-right">{!!works.length && <button type="button" className="sx-glass" aria-label={english ? "Slideshow" : "작품 슬라이드"} onClick={() => setScreen(value => ({signal: value.signal + 1, start: current}))}><Presentation size={16}/><span className="sx-label">{english ? "Slideshow" : "작품 슬라이드"}</span></button>}</div>
    </div>
    <div className="sx-lower wx-lower"><ExhibitionScreen artworks={works} english={english} paused={paused} dock={false} monitorOverview={false} openSignal={screen.signal} startIndex={screen.start} onExpanded={setScreenOpen} onSelectArtwork={onSelectArtwork}/></div>
    {!ready && <p className="sx-glass sx-status" role="status">{english ? "Opening the gallery…" : "전시실을 여는 중…"}</p>}
    {ready && !works.length && <p className="sx-glass sx-status">{english ? "No works are on display yet." : "아직 전시된 작품이 없어요."}</p>}
  </section>;
}
