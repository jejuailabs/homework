'use client';
import {useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent} from 'react';
import {ArrowLeft, ArrowRight, Grid3x3, House, ImagePlus, KeyRound, RotateCcw, Shuffle, Sparkles, Volume2, VolumeX, X} from 'lucide-react';
import {berrySprite} from '@/modules/my-space/berry';
import {LEVELS, MAX_PHOTOS, STAGES, STAGE_NAMES, keyholeAt, keyholeStart, shuffled, tileOrder, type Level, type Mode, type Spot} from './policy';
import './styles.css';

/** A photo the teacher picked. It is only an object URL in this tab: nothing is uploaded or saved. */
type Photo = {id: string; url: string; ratio: number; name: string; face: Spot};
type Progress = {stage: number; open: number[]; revealed: boolean; order: number[]; start: Spot};
const TILE_TONES = ['#e2daf9', '#ffdccb', '#cfe7fc', '#cdeedc', '#fdeca9', '#fbd5e1'];
let seq = 0;

/** Tiny sounds made on the spot, so there is no file to load. */
function useChime(on: boolean) {
  const context = useRef<AudioContext | null>(null);
  useEffect(() => () => {void context.current?.close();}, []);
  return (kind: 'step' | 'reveal') => {
    if (!on) return;
    try {
      const audio = context.current ??= new AudioContext(), now = audio.currentTime;
      (kind === 'step' ? [660] : [523, 659, 784, 1047]).forEach((frequency, index) => {
        const tone = audio.createOscillator(), gain = audio.createGain(), at = now + index * .09;
        tone.type = 'triangle'; tone.frequency.value = frequency;
        gain.gain.setValueAtTime(.0001, at); gain.gain.exponentialRampToValueAtTime(.18, at + .02); gain.gain.exponentialRampToValueAtTime(.0001, at + (kind === 'step' ? .18 : .5));
        tone.connect(gain).connect(audio.destination); tone.start(at); tone.stop(at + .55);
      });
    } catch {}
  };
}

export default function GuessFace() {
  const [photos, setPhotos] = useState<Photo[]>([]), [screen, setScreen] = useState<'setup' | 'play' | 'done'>('setup');
  const [mode, setMode] = useState<Mode>('puzzle'), [level, setLevel] = useState<Level>('hard'), [order, setOrder] = useState<string[]>([]), [index, setIndex] = useState(0);
  const [progress, setProgress] = useState<Record<string, Progress>>({}), [sound, setSound] = useState(true), [dragging, setDragging] = useState(false), [notice, setNotice] = useState('');
  const root = useRef<HTMLDivElement>(null), pending = useRef<Record<string, Progress>>({}), picker = useRef<HTMLInputElement>(null), urls = useRef<string[]>([]);
  const chime = useChime(sound);
  // Every picked photo is let go when the tool closes.
  useEffect(() => () => {urls.current.forEach(url => URL.revokeObjectURL(url));}, []);

  async function addFiles(list: FileList | File[]) {
    const files = Array.from(list).filter(file => file.type.startsWith('image/')), room = MAX_PHOTOS - photos.length;
    setNotice(files.length > room ? `사진은 ${MAX_PHOTOS}장까지 넣을 수 있어요.` : files.length ? '' : '사진 파일만 넣을 수 있어요.');
    const added = await Promise.all(files.slice(0, Math.max(0, room)).map(file => new Promise<Photo | null>(resolve => {
      const url = URL.createObjectURL(file), image = new Image();
      image.onload = () => {urls.current.push(url); resolve({id: `f${++seq}`, url, ratio: image.naturalWidth / image.naturalHeight || 1, name: '', face: {x: .5, y: .42}});};
      image.onerror = () => {URL.revokeObjectURL(url); resolve(null);};
      image.src = url;
    })));
    const ready = added.filter((photo): photo is Photo => !!photo);
    if (ready.length < Math.min(files.length, Math.max(0, room))) setNotice('열 수 없는 사진은 빼고 넣었어요.');
    setPhotos(old => [...old, ...ready]);
  }
  function removePhoto(id: string) {
    setPhotos(old => {const gone = old.find(photo => photo.id === id); if (gone) URL.revokeObjectURL(gone.url); return old.filter(photo => photo.id !== id);});
  }
  const editPhoto = (id: string, values: Partial<Photo>) => setPhotos(old => old.map(photo => photo.id === id ? {...photo, ...values} : photo));

  /** A photo's tile order and keyhole start are drawn once, the first time it comes up, and kept for the game. */
  function fresh(photo: Photo, rule: Level): Progress {const order = tileOrder(photo.face, LEVELS[rule].cols); return {stage: 1, open: order.slice(0, LEVELS[rule].tiles[0]), revealed: false, order, start: keyholeStart(photo.face)};}
  function start() {
    if (!photos.length) return;
    setOrder(shuffled(photos.map(photo => photo.id))); setIndex(0); setScreen('play'); setProgress({}); pending.current = {};
    requestAnimationFrame(() => root.current?.focus());
  }

  const byId = useMemo(() => new Map(photos.map(photo => [photo.id, photo])), [photos]);
  const photo = byId.get(order[index] ?? ''), key = `${level}:${photo?.id}`;
  const state = photo ? progress[key] ?? (pending.current[key] ??= fresh(photo, level)) : null;
  const rule = LEVELS[level], done = order.filter(id => progress[`${level}:${id}`]?.revealed).length;
  const save = (next: Progress) => setProgress(old => ({...old, [key]: next}));

  function nextStage() {
    if (!state || state.revealed) return;
    if (state.stage >= STAGES) {reveal(); return;}
    const stage = state.stage + 1, open = new Set(state.open);
    for (const tile of state.order) {if (open.size >= rule.tiles[stage - 1]) break; open.add(tile);}
    save({...state, stage, open: [...open]}); chime('step');
  }
  function reveal() {if (!state || state.revealed) return; save({...state, revealed: true}); chime('reveal');}
  function toggleTile(tile: number) {if (!state || state.revealed) return; save({...state, open: state.open.includes(tile) ? state.open.filter(value => value !== tile) : [...state.open, tile]});}
  function move(step: number) {
    const next = index + step;
    if (next >= order.length) {setScreen('done'); chime('reveal'); return;}
    if (next >= 0) setIndex(next);
  }
  function keys(event: KeyboardEvent<HTMLDivElement>) {
    if (screen !== 'play') return;
    const target = event.target as HTMLElement;
    if (target.closest('input,textarea,select') || (target.closest('button') && (event.key === ' ' || event.key === 'Enter'))) return;
    const action = ({' ': nextStage, Enter: reveal, ArrowRight: () => move(1), ArrowLeft: () => move(-1)} as Record<string, () => void>)[event.key];
    if (action) {event.preventDefault(); action();}
  }

  const berries = <div className="gf-berries" aria-hidden="true"><img src={berrySprite('berry-blue', 'berry-set-kite')} alt=""/><img src={berrySprite('berry-rasp', 'berry-set-kite')} alt=""/></div>;

  if (screen === 'setup') return <div className="gf-root" ref={root}>
    <header className="gf-hero">{berries}<div><span className="gf-tag">우리 반 얼굴 맞히기</span><h2>누구<em>일까요?</em></h2><p>사진 한 조각만 보고 <b>우리 반 친구</b>를 맞혀 봐요.</p></div></header>
    <div className={`gf-drop${dragging ? ' is-over' : ''}`} onDragOver={event => {event.preventDefault(); setDragging(true);}} onDragLeave={() => setDragging(false)} onDrop={event => {event.preventDefault(); setDragging(false); void addFiles(event.dataTransfer.files);}}>
      <button type="button" className="gf-button primary" onClick={() => picker.current?.click()}><ImagePlus/>친구 사진 고르기</button>
      <input ref={picker} type="file" accept="image/*" multiple hidden onChange={event => {if (event.target.files) void addFiles(event.target.files); event.target.value = '';}}/>
      <p>여러 장을 한 번에 고르거나 여기로 끌어다 놓아요 · {photos.length}/{MAX_PHOTOS}장</p>
      <small>사진은 이 기기 화면에서만 쓰고 어디에도 올리거나 저장하지 않아요. 창을 닫으면 사라지니 그때그때 골라 주세요.</small>
      {notice && <strong role="status">{notice}</strong>}
    </div>
    {!!photos.length && <>
      <p className="gf-hint">사진에서 <b>얼굴 한가운데</b>를 눌러 주면 눈·코·입이 가장 늦게 열려요. 이름은 적고 싶을 때만 적어요.</p>
      <ul className="gf-photos">{photos.map((item, number) => <li key={item.id}>
        <button type="button" className="gf-thumb" aria-label={`${number + 1}번 사진 얼굴 위치 정하기`} onClick={event => {const box = event.currentTarget.getBoundingClientRect(); editPhoto(item.id, {face: {x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height}});}}>
          <img src={item.url} alt="" style={{aspectRatio: item.ratio}}/><span className="gf-face" style={{left: `${item.face.x * 100}%`, top: `${item.face.y * 100}%`}}/></button>
        <input value={item.name} maxLength={20} placeholder={`${number + 1}번 · 이름(선택)`} aria-label={`${number + 1}번 사진 정답 이름`} onChange={event => editPhoto(item.id, {name: event.target.value})}/>
        <button type="button" className="gf-remove" aria-label={`${number + 1}번 사진 빼기`} onClick={() => removePhoto(item.id)}><X/></button>
      </li>)}</ul>
    </>}
    <div className="gf-options">
      <div role="group" aria-label="보여 주는 방법">{([['puzzle', '퍼즐 칸', '칸이 하나씩 열려요', Grid3x3], ['keyhole', '열쇠구멍', '동그란 구멍이 점점 커져요', KeyRound]] as const).map(([id, name, text, Icon]) =>
        <button key={id} type="button" className="gf-mode" aria-pressed={mode === id} onClick={() => setMode(id)}><Icon/><strong>{name}</strong><small>{text}</small></button>)}</div>
      <div role="group" aria-label="난이도" className="gf-levels">{(Object.keys(LEVELS) as Level[]).map(id => <button key={id} type="button" aria-pressed={level === id} onClick={() => setLevel(id)}>{LEVELS[id].label}<small>{LEVELS[id].cols}×{LEVELS[id].cols}{id === 'ultra' ? ' · 흑백으로 시작' : ''}</small></button>)}</div>
    </div>
    <button type="button" className="gf-button start" disabled={!photos.length} onClick={start}><Shuffle/>{photos.length ? `${photos.length}명 섞어서 시작` : '사진을 먼저 골라 주세요'}</button>
  </div>;

  if (screen === 'done' || !photo || !state) return <div className="gf-root gf-done" ref={root}>
    {berries}<span className="gf-tag">우리 반 얼굴 맞히기 완주!</span><h2>{order.length}명 모두 만났어요!</h2>
    <ul className="gf-gallery">{order.map(id => byId.get(id)).filter((item): item is Photo => !!item).map(item => <li key={item.id}><img src={item.url} alt=""/>{item.name && <span>{item.name}</span>}</li>)}</ul>
    <div className="gf-row"><button type="button" className="gf-button primary" onClick={start}><RotateCcw/>섞어서 다시 하기</button><button type="button" className="gf-button" onClick={() => setScreen('setup')}><House/>사진 고르는 화면</button></div>
  </div>;

  const hole = keyholeAt(photo.face, state.start, level, state.stage, state.revealed), stageIndex = state.stage - 1;
  const look = {'--kx': `${hole.x * 100}%`, '--ky': `${hole.y * 100}%`, '--r': state.revealed ? 1.2 : rule.keyhole[stageIndex], '--gray': `${mode === 'keyhole' && !state.revealed ? rule.gray[stageIndex] : 0}%`, '--blur': `${mode === 'keyhole' && !state.revealed ? rule.blur[stageIndex] : 0}px`, width: `min(100%, ${Math.round(560 * photo.ratio)}px)`, aspectRatio: photo.ratio} as CSSProperties;
  return <div className="gf-root gf-play" ref={root} tabIndex={-1} onKeyDown={keys}>
    <header className="gf-top">
      <strong className="gf-count">{index + 1}<small> / {order.length}</small></strong>
      <span className="gf-stage-name">{state.revealed ? '정답!' : `${state.stage}단계 · ${STAGE_NAMES[stageIndex]}`}</span>
      <span className="gf-pips" aria-hidden="true">{Array.from({length: STAGES}, (_, step) => <i key={step} className={step < state.stage || state.revealed ? 'on' : ''}/>)}</span>
      <div className="gf-pills" role="group" aria-label="보여 주는 방법"><button type="button" aria-pressed={mode === 'puzzle'} onClick={() => setMode('puzzle')}><Grid3x3/>퍼즐 칸</button><button type="button" aria-pressed={mode === 'keyhole'} onClick={() => setMode('keyhole')}><KeyRound/>열쇠구멍</button></div>
      <button type="button" className="gf-chip" title="난이도 바꾸기" onClick={() => setLevel(level === 'hard' ? 'ultra' : 'hard')}>{rule.label} ↕</button>
    </header>
    <div className="gf-main">
      <div className={`gf-frame${state.revealed ? ' is-revealed' : ''}`}>
        <div className={`gf-stage is-${mode}`} style={look}>
          <img src={photo.url} alt={state.revealed ? `${photo.name || `${index + 1}번`} 친구 사진` : '누구일까요? 가려진 친구 사진'} draggable={false}/>
          {mode === 'puzzle' && !state.revealed && <div className="gf-tiles" style={{gridTemplateColumns: `repeat(${rule.cols}, 1fr)`}}>{Array.from({length: rule.cols * rule.cols}, (_, tile) => {const open = state.open.includes(tile);
            return <button key={tile} type="button" className={open ? 'is-open' : ''} style={{background: open ? 'transparent' : TILE_TONES[(tile * 7 + Math.floor(tile / rule.cols)) % TILE_TONES.length]}} aria-label={`${tile + 1}번 칸 ${open ? '닫기' : '열기'}`} onClick={() => toggleTile(tile)}>{!open && '?'}</button>;})}</div>}
          {mode === 'keyhole' && <span className="gf-hole" aria-hidden="true"/>}
          {state.revealed && <span className="gf-burst" aria-hidden="true">{Array.from({length: 12}, (_, n) => <i key={n} style={{'--n': n} as CSSProperties}/>)}</span>}
        </div>
        {state.revealed && <p className="gf-answer" role="status"><Sparkles/>{photo.name ? `${photo.name}!` : '정답 공개!'}</p>}
      </div>
      <aside className="gf-panel">
        <button type="button" className="gf-button big step" disabled={state.revealed} onClick={nextStage}><ArrowRight/>{state.stage >= STAGES ? '마지막: 정답 공개' : '다음 단계 열기'}<kbd>Space</kbd></button>
        <button type="button" className="gf-button big answer" disabled={state.revealed} onClick={reveal}><Sparkles/>정답 공개!<kbd>Enter</kbd></button>
        <div className="gf-row"><button type="button" className="gf-button" disabled={!index} onClick={() => move(-1)}><ArrowLeft/>이전</button><button type="button" className="gf-button next" onClick={() => move(1)}>{index + 1 >= order.length ? '끝내기' : '다음 친구'}<ArrowRight/></button></div>
        <div className="gf-row small">
          <button type="button" className="gf-button" onClick={() => {setOrder(old => [...old.slice(0, index + 1), ...shuffled(old.slice(index + 1))]);}}><Shuffle/>남은 순서 섞기</button>
          <button type="button" className="gf-button" aria-pressed={sound} onClick={() => setSound(!sound)}>{sound ? <Volume2/> : <VolumeX/>}{sound ? '소리 켜짐' : '소리 꺼짐'}</button>
          <button type="button" className="gf-button" onClick={() => setScreen('setup')}><House/>처음으로</button>
        </div>
        <p className="gf-tip">{mode === 'puzzle' ? '칸을 직접 누르면 그 칸만 열거나 다시 가릴 수 있어요.' : '구멍이 얼굴 가장자리에서 시작해 점점 가운데로 다가가요.'} 방향키 ← → 로 친구를 옮겨요.</p>
      </aside>
    </div>
    <footer className="gf-progress" aria-label={`${order.length}명 중 ${done}명 맞힘`}>{order.map((id, n) => <i key={id} className={`${progress[`${level}:${id}`]?.revealed ? 'on' : ''}${n === index ? ' now' : ''}`}/>)}<span>{done} / {order.length}</span></footer>
  </div>;
}
