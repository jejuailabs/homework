'use client';
import {useEffect, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode} from 'react';
import {characterFiles, type Character} from '@/lib/characters';
import {berrySprite} from '@/modules/my-space/berry';
import {FONT_NAMES} from './client';
import {STAMPS, templateOf, type TemplateId} from './policy';
import './styles.css';

export type PaperNote = {key: string; text: string; font: number; from: {name: string; character: string} | null; hidden?: boolean; extra?: ReactNode};
export const characterSrc = (character?: string | null) => `/characters/${characterFiles[(character && character in characterFiles ? character : 'cat') as Character]}.webp`;
export const jerrySrc = (motif?: string) => berrySprite('berry-blue', motif ? `berry-set-${motif}` : undefined);
export const jurrySrc = (motif?: string) => berrySprite('berry-rasp', motif ? `berry-set-${motif}` : undefined);
const anonymousSrc = () => berrySprite('berry-blue');

const rep = (count: number, draw: (i: number) => string) => Array.from({length: count}, (_, i) => draw(i)).join('');
const PARTY = ['#ff8fb1', '#ffd35c', '#7ec8ff', '#9ee09a', '#c3a6ff'];
/** 바탕 그림(SVG). 모두 코드로 그려서 따로 올릴 이미지가 없다. */
const DECO: Partial<Record<TemplateId, string>> = {
  tree: `<path d="M470 1600 C480 1350 440 1200 500 1000 C560 1200 520 1350 530 1600Z" fill="#8a5a2b"/><path d="M500 1150 C420 1050 300 1000 220 980 M500 1100 C600 1010 720 990 800 960" stroke="#8a5a2b" stroke-width="26" fill="none" stroke-linecap="round"/><g fill="#7cc06a" opacity=".55"><circle cx="160" cy="560" r="230"/><circle cx="420" cy="430" r="280"/><circle cx="720" cy="470" r="270"/><circle cx="880" cy="700" r="210"/><circle cx="150" cy="900" r="220"/><circle cx="500" cy="820" r="320"/><circle cx="840" cy="1050" r="200"/><circle cx="200" cy="1200" r="190"/></g><g fill="#5aa64c" opacity=".45"><circle cx="300" cy="650" r="200"/><circle cx="660" cy="740" r="230"/><circle cx="480" cy="1150" r="230"/></g><path d="M0 1520 Q250 1470 500 1510 T1000 1500 V1600 H0Z" fill="#a7cf6e"/>`,
  sea: `<g fill="none" stroke="#1d7a5b" stroke-width="16" stroke-linecap="round" opacity=".7"><path d="M60 1600 C20 1500 110 1450 60 1350 C20 1270 90 1220 60 1150"/><path d="M120 1600 C150 1520 90 1470 130 1400"/><path d="M930 1600 C980 1500 890 1440 940 1340 C980 1260 900 1200 940 1120"/><path d="M870 1600 C840 1530 900 1480 860 1420"/></g><path d="M0 1540 Q200 1500 400 1530 T800 1520 T1000 1530 V1600 H0Z" fill="#f0dca8"/><g fill="#ff8a65" opacity=".9"><path d="M300 1545 l14 -20 l14 20 l-14 6z"/><path d="M700 1550 l12 -18 l12 18 l-12 5z"/></g><g fill="rgba(255,255,255,.25)"><circle cx="90" cy="700" r="10"/><circle cx="110" cy="660" r="6"/><circle cx="920" cy="900" r="12"/><circle cx="900" cy="860" r="7"/><circle cx="500" cy="1300" r="9"/></g>`,
  canola: `<rect y="330" width="1000" height="1270" fill="#ffe14a"/><g fill="#ffd21f">${rep(60, i => `<circle cx="${(i * 97) % 1000}" cy="${340 + ((i * 53) % 60)}" r="${16 + (i % 3) * 5}"/>`)}</g><g fill="#6fae3d" opacity=".55">${rep(40, i => `<rect x="${(i * 61) % 1000}" y="${420 + ((i * 137) % 1100)}" width="6" height="40" rx="3"/>`)}</g><g fill="#fff3a6" opacity=".7">${rep(120, i => `<circle cx="${(i * 83) % 1000}" cy="${400 + ((i * 211) % 1200)}" r="5"/>`)}</g>`,
  night: `<g fill="#fff">${rep(160, i => `<circle cx="${(i * 137) % 1000}" cy="${(i * 263) % 1600}" r="${(i % 4) * .6 + .6}" opacity="${.3 + (i % 5) * .12}"/>`)}</g><circle cx="860" cy="120" r="60" fill="#fff6c9" opacity=".9"/><circle cx="885" cy="105" r="56" fill="#2a2563"/><path d="M0 1560 Q200 1480 380 1540 Q520 1460 700 1530 Q860 1480 1000 1540 V1600 H0Z" fill="#0b0a20"/>`,
  olle: `<g fill="#d9c79e" opacity=".6"><path d="M-40 300 C120 260 220 380 160 520 C100 640 -40 600 -40 600Z"/><path d="M1040 900 C880 860 820 1000 900 1120 C960 1200 1040 1180 1040 1180Z"/></g><g fill="none" stroke="#c9b48a" stroke-width="2" opacity=".6"><circle cx="120" cy="430" r="40"/><circle cx="120" cy="430" r="70"/><circle cx="930" cy="1020" r="40"/><circle cx="930" cy="1020" r="70"/></g><g fill="#7fb7d6" opacity=".35"><path d="M0 1450 Q250 1400 500 1440 T1000 1430 V1600 H0Z"/></g>`,
  party: `<path d="M0 30 Q500 150 1000 30" stroke="#d9a3b8" stroke-width="3" fill="none"/>${rep(14, i => {const x = 40 + i * 68, y = 30 + 120 * Math.sin(Math.PI * (x / 1000)) * .95; return `<path d="M${x - 20} ${y} L${x + 20} ${y} L${x} ${y + 44}Z" fill="${PARTY[i % 5]}"/>`;})}<g>${rep(90, i => {const x = (i * 113) % 1000, y = 200 + (i * 197) % 1380; return `<rect x="${x}" y="${y}" width="10" height="5" rx="2" fill="${PARTY[i % 5]}" opacity=".6" transform="rotate(${i * 37} ${x} ${y})"/>`;})}</g>`,
  camellia: `<g fill="#fff">${rep(140, i => `<circle cx="${(i * 149) % 1000}" cy="${(i * 241) % 1600}" r="${2 + (i % 3)}" opacity="${.25 + (i % 4) * .12}"/>`)}</g><g>${[[60, 80], [940, 140], [30, 760], [970, 980], [80, 1500], [920, 1540]].map(([x, y]) => `<g transform="translate(${x} ${y})"><circle r="34" fill="#e23b4e"/><circle r="22" fill="#c8162e"/><circle r="9" fill="#ffd34d"/><ellipse cx="38" cy="22" rx="26" ry="11" fill="#2f6b3a" transform="rotate(30 38 22)"/></g>`).join('')}</g>`,
  stone: `<g fill="#4f5255">${rep(260, i => `<ellipse cx="${(i * 131) % 1000}" cy="${(i * 227) % 1600}" rx="${3 + (i % 5) * 2}" ry="${2 + (i % 4) * 1.5}"/>`)}</g><g fill="#74777a">${rep(160, i => `<circle cx="${(i * 89) % 1000}" cy="${(i * 173) % 1600}" r="${1 + (i % 3)}"/>`)}</g>`,
};
const PHOTO = ['#ffe680', '#c9ecff', '#ffd6e5', '#d6f5c9', '#ead9ff', '#ffe2c2'];
const CARD = [['#ffe1ec', '#7a2448', '#ff8fb1'], ['#fff1b8', '#5c4500', '#ffb800'], ['#dcefff', '#0c3d66', '#5fb0ff'], ['#e2f7dc', '#1f5216', '#69c55a'], ['#efe4ff', '#3d2373', '#a985ff'], ['#ffe6d1', '#6b3410', '#ff9a52']];
const CHALK = ['#ffffff', '#ffe58a', '#ffc0d0', '#bfe6ff', '#c9f5c1', '#ffffff'];
const tilt = (i: number) => (((i * 37) % 9) - 4) * 0.9;
/** 줄마다 색이 반복돼 보이지 않게 섞는다. */
const mix = (i: number) => (i + Math.floor(i / 6) * 2) % 6;

/** 흩어 놓기(귤·물방울·별): 5칸씩, 줄마다 살짝 엇갈린다. */
function scatter(count: number, stars: boolean, round: boolean) {
  const cols = round ? 4 : 5, rows = Math.max(1, Math.ceil(count / cols));
  const points = Array.from({length: count}, (_, i) => {
    const c = i % cols, r = Math.floor(i / cols), x = (c + .5) / cols * 100 + (stars ? 0 : r % 2 ? 2 : -2) + (((i * 53) % 7) - 3) * .5;
    return [Math.min(90, Math.max(10, x)), (r + .5) / rows * 100 + (((i * 29) % 7) - 3) * .36] as const;
  });
  return {points, height: rows * (stars ? 150 : 214)};
}

function Note({note, index, template, onOpen}: {note: PaperNote; index: number; template: TemplateId; onOpen: (note: PaperNote, index: number) => void}) {
  const who = note.from?.name ?? '익명', src = note.from ? characterSrc(note.from.character) : anonymousSrc();
  const by = <span className="rp-by"><img src={src} alt=""/>{who}</span>;
  const font = `rp-f${template === 'chalk' ? 1 : note.font % 6}`, cls = `rp-note ${font}${note.hidden ? ' is-hidden' : ''}`;
  const open = {role: 'button', tabIndex: 0, 'aria-label': `${who}의 쪽지 크게 보기`, onClick: () => onOpen(note, index), onKeyDown: (event: ReactKeyboardEvent) => {if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {event.preventDefault(); onOpen(note, index);}}};
  if (template === 'canola') return <div {...open} className={cls} style={{'--r': `${tilt(index) * .8}deg`, '--ph': PHOTO[mix(index)]} as CSSProperties}><div className="rp-ph"><img src={src} alt=""/></div><span className="rp-msg">{note.text}</span><span className="rp-sig">— {who}</span>{note.extra}</div>;
  if (template === 'olle') return <div {...open} className={cls}><span className="rp-pin" aria-hidden="true"/><span className="rp-num">{index + 1}</span><span className="rp-stamp"><img src={src} alt=""/></span><span className="rp-msg">{note.text}</span>{by}{note.extra}</div>;
  if (template === 'party') {const [bg, ink, tape] = CARD[mix(index)]; return <div {...open} className={cls} style={{'--pc': bg, '--pt': ink, '--tp': tape} as CSSProperties}><span className="rp-msg">{note.text}</span>{by}{note.extra}</div>;}
  if (template === 'chalk') return <div {...open} className={cls} style={{'--ch': CHALK[index % 6], fontSize: `${24 + (index % 3) * 3}px`} as CSSProperties}><span className="rp-msg">{note.text}</span>{by}{note.extra}</div>;
  if (template === 'stone') return <div {...open} className={cls} data-st={STAMPS[index % STAMPS.length]}><span className="rp-msg">{note.text}</span>{by}{note.extra}</div>;
  return <div {...open} className={cls} style={{'--r': `${tilt(index)}deg`} as CSSProperties}><span className="rp-msg">{note.text}</span>{by}{note.extra}</div>;
}

/** 받는 학생 한 명의 롤링페이퍼. 선생님 미리보기, 학생 공개 화면, 인쇄가 같은 모양을 쓴다. */
export default function Paper({template: templateId, title, recipient, stat, teacher, notes, empty}: {
  template: TemplateId; title: string; recipient: {name: string; character: string}; stat?: string;
  teacher?: {text: string; font: number} | null; notes: PaperNote[]; empty?: ReactNode;
}) {
  const template = templateOf(templateId), deco = DECO[template.id];
  const [zoom, setZoom] = useState<PaperNote | null>(null), show = (note: PaperNote) => setZoom(note);
  useEffect(() => {
    if (!zoom) return;
    const key = (event: KeyboardEvent) => {if (event.key === 'Escape') setZoom(null);};
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, [zoom]);
  let board: ReactNode;
  if (!notes.length) board = <div className="rp-empty">{empty ?? '아직 쪽지가 없어요.'}</div>;
  else if (template.layout === 'scatter') {
    const {points, height} = scatter(notes.length, template.id === 'night', template.id !== 'night');
    board = <div className="rp-scatter" style={{height}}>
      {template.id === 'night' && <svg className="rp-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">{points.slice(1).map((point, i) => <line key={i} x1={points[i][0]} y1={points[i][1]} x2={point[0]} y2={point[1]} vectorEffect="non-scaling-stroke"/>)}</svg>}
      {notes.map((note, i) => <div key={note.key} className="rp-spot" style={{left: `${points[i][0]}%`, top: `${points[i][1]}%`}}><Note note={note} index={i} template={template.id} onOpen={show}/></div>)}
    </div>;
  } else if (template.layout === 'path') {
    const cols = 5, rows = Math.ceil(notes.length / cols), points: [number, number][] = [];
    const cells = notes.map((note, i) => {
      const r = Math.floor(i / cols), c = r % 2 ? cols - 1 - (i % cols) : i % cols;
      points.push([(c + .5) / cols * 100, (r + .5) / rows * 100]);
      return <div key={note.key} className="rp-cell" style={{gridRow: r + 1, gridColumn: c + 1}}><Note note={note} index={i} template={template.id} onOpen={show}/></div>;
    });
    board = <div className="rp-path"><svg className="rp-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d={`M${points.map(point => point.join(' ')).join(' L')}`}/></svg>{cells}</div>;
  } else board = <div className={`rp-${template.layout}`}>{notes.map((note, i) => <Note key={note.key} note={note} index={i} template={template.id} onOpen={show}/>)}</div>;
  const hero = <>
    <div className="rp-hero">
      <div className="rp-side"><img src={jerrySrc(template.jerry)} alt="제리"/></div>
      <div className="rp-mid"><span className="rp-ribbon">{title}</span><div className="rp-medal"><img src={characterSrc(recipient.character)} alt=""/></div><div className="rp-who">{recipient.name}</div>{stat && <div className="rp-stat">{stat}</div>}</div>
      <div className="rp-side"><img src={jurrySrc(template.jurry)} alt="주리"/></div>
    </div>
    {teacher && <div className="rp-teacher"><img src={jurrySrc('cardigan')} alt=""/><b>담임 선생님</b><span>{teacher.text}</span></div>}
    <div className="rp-board">{board}</div>
    {zoom && <div className="rp-zoom" role="presentation" onClick={() => setZoom(null)}>
      <div className={`rp-zoom-card rp-f${template.id === 'chalk' ? 1 : zoom.font % 6}`} role="dialog" aria-modal="true" aria-label="쪽지 크게 보기" onClick={event => event.stopPropagation()}>
        <img src={zoom.from ? characterSrc(zoom.from.character) : anonymousSrc()} alt=""/>
        <p>{zoom.text}</p>
        <b>— {zoom.from?.name ?? '익명'}</b>
        <button type="button" onClick={() => setZoom(null)}>닫기</button>
      </div>
    </div>}
  </>;
  return <article className={`rp-paper rp-t-${template.id}`} aria-label={`${recipient.name} 롤링페이퍼`}>
    {template.id === 'chalk' ? <><div className="rp-inner">{hero}</div><div className="rp-tray" aria-hidden="true"/></> : <>{deco && <svg className="rp-deco" viewBox="0 0 1000 1600" preserveAspectRatio="none" aria-hidden="true" dangerouslySetInnerHTML={{__html: deco}}/>}{hero}</>}
  </article>;
}

/** 꾸미기 모양 고르는 작은 견본. */
export function TemplateSwatch({id}: {id: TemplateId}) {
  const template = templateOf(id), deco = DECO[template.id];
  return <span className={`rp-swatch rp-paper rp-t-${template.id}`} aria-hidden="true">
    {deco && <svg className="rp-deco" viewBox="0 0 1000 1600" preserveAspectRatio="none" dangerouslySetInnerHTML={{__html: deco}}/>}
    <img className="rp-swatch-l" src={jerrySrc(template.jerry)} alt=""/><img className="rp-swatch-r" src={jurrySrc(template.jurry)} alt=""/>
  </span>;
}

/** 글씨체 6종 고르기(선생님 한마디, 학생 쪽지). */
export function FontPicker({value, onChange}: {value: number; onChange: (font: number) => void}) {
  return <div className="rpu-fonts" role="radiogroup" aria-label="글씨체">{FONT_NAMES.map((name, index) => <button type="button" role="radio" aria-checked={value === index} key={name} className={`rp-f${index}${value === index ? ' is-on' : ''}`} onClick={() => onChange(index)}>{name}</button>)}</div>;
}
