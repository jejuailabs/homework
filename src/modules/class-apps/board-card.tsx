'use client';
import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import Link from 'next/link';
import {toolCatalog} from '@/lib/tool-catalog';
import {buddyArt, scenePicture, tilePicture} from '@/modules/tool-board/art';
import {BOARD_TOOLS, SET_LIMIT, STAGE, TOOL_SETS, arrange, setLink} from '@/modules/tool-board/policy';
import Mini from './minis';

const info = new Map(toolCatalog.map(tool => [tool.id, tool]));
/** Runs once a second while the card is on screen; stays still for people who asked for less motion. */
function useBeat(node: React.RefObject<HTMLElement | null>) {
  const [beat, setBeat] = useState(0), [now, setNow] = useState('');
  useEffect(() => {
    const clock = () => setNow(new Date().toLocaleTimeString('ko-KR', {hour: '2-digit', minute: '2-digit', hour12: false})); clock();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let seen = true; const watcher = new IntersectionObserver(entries => {seen = entries[0].isIntersecting;}); if (node.current) watcher.observe(node.current);
    const timer = setInterval(() => {if (seen && !document.hidden) {setBeat(old => old + 1); clock();}}, 1000);
    return () => {clearInterval(timer); watcher.disconnect();};
  }, [node]);
  return {beat, now};
}

/** 베리 보드 카드: 때를 고르고, 도구를 더하거나 빼면 위 화면에 바로 나타나고, 그대로 보드가 열린다. */
export default function BoardCard({disabled}: {disabled: readonly string[]}) {
  const view = useRef<HTMLDivElement>(null), {beat, now} = useBeat(view);
  const tools = BOARD_TOOLS.filter(tool => !disabled.includes(tool)), sets = TOOL_SETS.map(set => ({...set, tools: set.tools.filter(tool => !disabled.includes(tool))}));
  const [setId, setSetId] = useState(sets[0].id), [picked, setPicked] = useState<string[]>(sets[0].tools), [all, setAll] = useState(false), [note, setNote] = useState(''), [height, setHeight] = useState(900);
  const set = sets.find(item => item.id === setId)!, same = set.tools.length === picked.length && set.tools.every(tool => picked.includes(tool));
  useLayoutEffect(() => {
    const node = view.current; if (!node) return;
    const measure = () => setHeight(Math.round(node.clientHeight / node.clientWidth * STAGE)), observer = new ResizeObserver(measure);
    observer.observe(node); measure(); return () => observer.disconnect();
  }, []);
  const {boxes, spare} = arrange(picked, height, {top: 70, bottom: 70, side: 54, gap: 44}), link = setLink({name: same ? set.name : '꺼낸 도구', scene: set.scene, tools: picked});
  function toggle(tool: string) {
    if (picked.includes(tool)) {setPicked(picked.filter(value => value !== tool)); setNote(''); return;}
    if (picked.length >= SET_LIMIT) {setNote(`한 번에 ${SET_LIMIT}개까지 띄울 수 있어요. 하나를 빼고 골라 주세요.`); return;}
    setPicked([...picked, tool]); setNote('');
  }
  const shown = all ? tools : tools.slice(0, 12), percent = (value: number, of: number) => `${(value / of * 100).toFixed(3)}%`;
  return <section className="ca-board" aria-labelledby="ca-board-title">
    <div className="ca-board-head"><div><h2 id="ca-board-title">베리 보드</h2><p>여러 도구를 한 화면에 한꺼번에 띄워 놓고 수업해요.</p></div><Link href="/teacher/tools">쓰던 보드 열기</Link></div>
    <div className="ca-board-view" ref={view}>
      <img className="ca-board-scene" src={scenePicture(set.scene)} alt=""/>
      {boxes.map(box => {const tool = info.get(box.tool)!; return <div key={box.tool} className={`cm-widget tone-${tool.color}`} style={{left: percent(box.x, STAGE), top: percent(box.y, height), width: percent(box.w, STAGE), height: percent(box.h, height)}}>
        <header><strong>{tool.ko}</strong><button type="button" aria-label={`${tool.ko} 빼기`} onClick={() => toggle(box.tool)}>×</button></header><div className="cm-body" aria-hidden="true"><Mini tool={box.tool} beat={beat} now={now}/></div></div>;})}
      {!picked.length && <p className="ca-board-none">도구를 누르면 여기에 나타나요</p>}
      {spare && !!picked.length && <div className="ca-board-pets" aria-hidden="true"><img src={buddyArt('berry-blue', 'canola')} alt=""/><img src={buddyArt('berry-rasp', 'canola')} alt=""/></div>}
    </div>
    <div className="ca-board-steps">
      <h3><b>1</b>언제 쓸까요?</h3>
      <div className="ca-sets">{sets.map(item => <button key={item.id} type="button" aria-pressed={item.id === setId} onClick={() => {setSetId(item.id); setPicked(item.tools); setNote('');}}>{item.name}</button>)}</div>
      <h3><b>2</b>도구를 눌러 더하거나 빼요<small>{picked.length}개 띄움</small></h3>
      <div className={`ca-tiles${all ? ' is-all' : ''}`}>{shown.map(tool => <button key={tool} type="button" aria-pressed={picked.includes(tool)} onClick={() => toggle(tool)}><img src={tilePicture(tool)} alt="" loading="lazy"/><span>{info.get(tool)!.ko}</span></button>)}
        {tools.length > 12 && <button type="button" className="ca-more" onClick={() => setAll(!all)}>{all ? '줄여 보기' : `도구 ${tools.length - 12}개 더`}</button>}</div>
      <p className="ca-board-note" role="status">{note}</p>
      {picked.length ? <Link className="ca-go" href={link}><b>3</b>{picked.length}개 띄워서 보드 열기</Link> : <span className="ca-go is-off"><b>3</b>도구를 먼저 골라 주세요</span>}
    </div>
  </section>;
}
