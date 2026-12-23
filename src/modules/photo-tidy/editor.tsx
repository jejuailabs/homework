'use client';
import {useEffect, useRef, useState, type KeyboardEvent, type PointerEvent} from 'react';
import {LoaderCircle, Maximize, RotateCcw, RotateCw, Undo2, X} from 'lucide-react';
import {changes, validCorners, type Recipe, type Scanned, type TidyRow} from './policy';

const ALL = [0, 0, 1, 0, 1, 1, 0, 1], NAMES = ['왼쪽 위', '오른쪽 위', '오른쪽 아래', '왼쪽 아래'], CLEAR = ['그대로', '조금', '많이'];
type Props = {row: TidyRow; photo: Scanned; onTry: (recipe: Recipe) => Promise<string>; onSave: (recipe: Recipe) => Promise<void>; onRestore: () => Promise<void>; onClose: () => void};

/** One photo, larger: move the four corners, turn it, choose how much to clear. The original is never touched. */
export default function TidyEditor({row, photo, onTry, onSave, onRestore, onClose}: Props) {
  const dialog = useRef<HTMLDialogElement>(null), stage = useRef<HTMLDivElement>(null), held = useRef(-1);
  const [recipe, setRecipe] = useState<Recipe>(photo.recipe), [after, setAfter] = useState(photo.after), [state, setState] = useState<'' | 'look' | 'save'>(''), [error, setError] = useState('');
  const corners = recipe.corners ?? ALL, good = validCorners(corners), key = JSON.stringify(recipe), latest = useRef(key), attempt = useRef(onTry);
  useEffect(() => {attempt.current = onTry;});
  useEffect(() => {dialog.current?.showModal();}, []);
  useEffect(() => {
    latest.current = key;
    if (!validCorners((JSON.parse(key) as Recipe).corners ?? ALL)) return;
    // Waits until the finger rests, then asks for one look.
    const wait = setTimeout(async () => {
      setState(s => s || 'look');
      try {const image = await attempt.current(JSON.parse(key)); if (latest.current === key) {setAfter(image); setError('');}}
      catch (e) {if (latest.current === key) setError((e as Error).message);}
      finally {if (latest.current === key) setState(s => s === 'look' ? '' : s);}
    }, 350);
    return () => clearTimeout(wait);
  }, [key]);

  const move = (n: number, x: number, y: number) => setRecipe(r => {
    const next = [...(r.corners ?? ALL)]; next[n * 2] = Math.max(0, Math.min(1, x)); next[n * 2 + 1] = Math.max(0, Math.min(1, y));
    return {...r, corners: next.every((v, i) => Math.abs(v - ALL[i]) < .004) ? null : next};
  });
  const drag = (e: PointerEvent) => {if (held.current < 0 || !stage.current) return; const box = stage.current.getBoundingClientRect(); move(held.current, (e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height);};
  const nudge = (n: number) => (e: KeyboardEvent) => {
    const step = e.shiftKey ? .02 : .004, d = {ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step]}[e.key];
    if (d) {e.preventDefault(); move(n, corners[n * 2] + d[0], corners[n * 2 + 1] + d[1]);}
  };
  const turn = (by: number) => setRecipe(r => ({...r, turn: ((r.turn + by + 4) % 4) as Recipe['turn']}));
  async function finish(work: () => Promise<void>) {setState('save'); setError(''); try {await work(); onClose();} catch (e) {setError((e as Error).message); setState('');}}
  const points = [0, 1, 2, 3].map(i => `${corners[i * 2] * 100},${corners[i * 2 + 1] * 100}`).join(' ');

  return <dialog ref={dialog} className="tdy-editor cbk" aria-labelledby="tdy-title" onCancel={e => {e.preventDefault(); if (state !== 'save') onClose();}}>
    <header><div><h2 id="tdy-title">{row.title}</h2><small>{[row.who, row.room].filter(Boolean).join(' · ')}</small></div><button type="button" className="cbk-icon" aria-label="닫기" disabled={state === 'save'} onClick={onClose}><X size={20}/></button></header>
    <div className="tdy-panes">
      <figure><figcaption>원래 사진 <small>모서리 점을 종이 끝에 맞춰요</small></figcaption>
        <div className="tdy-frame"><div className="tdy-stage" ref={stage} style={{aspectRatio: String(photo.ratio), width: `min(100%, calc(var(--tall) * ${photo.ratio}))`}} onPointerMove={drag} onPointerUp={() => {held.current = -1;}} onPointerCancel={() => {held.current = -1;}}>
          <img src={photo.full} alt="" draggable={false}/>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d={`M0 0H100V100H0Z M${points.replace(/ /g, ' L')}Z`} fillRule="evenodd"/><polygon points={points} className={good ? '' : 'is-wrong'}/></svg>
          {NAMES.map((name, n) => <button type="button" key={name} className="tdy-corner" aria-label={`${name} 모서리. 화살표 키로 옮길 수 있어요`} style={{left: `${corners[n * 2] * 100}%`, top: `${corners[n * 2 + 1] * 100}%`}} onKeyDown={nudge(n)} onPointerDown={e => {held.current = n; stage.current?.setPointerCapture(e.pointerId);}}/>)}
        </div></div></figure>
      <figure><figcaption>다듬은 모습 {state === 'look' && <LoaderCircle className="spin" size={15}/>}</figcaption>
        <div className="tdy-frame"><img className="tdy-result" src={after || photo.full} alt="다듬은 뒤의 사진"/></div></figure>
    </div>
    {!good && <p className="cbk-error" role="alert">네 모서리가 서로 엇갈렸어요. 점을 다시 맞춰 주세요.</p>}
    {error && <p className="cbk-error" role="alert">{error}</p>}
    <div className="tdy-tools">
      <div className="tdy-group"><button type="button" className="cbk-button" onClick={() => turn(-1)}><RotateCcw size={18}/>왼쪽으로</button><button type="button" className="cbk-button" onClick={() => turn(1)}><RotateCw size={18}/>오른쪽으로</button></div>
      <div className="tdy-clear" role="group" aria-label="선명하게"><span>선명하게</span>{CLEAR.map((name, n) => <button type="button" key={name} aria-pressed={recipe.clear === n} onClick={() => setRecipe(r => ({...r, clear: n as Recipe['clear']}))}>{name}</button>)}</div>
      <button type="button" className="cbk-button" disabled={!recipe.corners} onClick={() => setRecipe(r => ({...r, corners: null}))}><Maximize size={18}/>자르지 않기</button>
    </div>
    <footer>{row.done && <button type="button" className="cbk-button" disabled={state === 'save'} onClick={() => void finish(onRestore)}><Undo2 size={18}/>원래 사진으로 되돌리기</button>}
      <button type="button" className="cbk-button is-main" disabled={!good || state === 'save' || !row.done && !changes(recipe)} onClick={() => void finish(() => onSave(recipe))}>{state === 'save' && <LoaderCircle className="spin" size={18}/>}{state === 'save' ? '저장하는 중' : '이대로 저장'}</button></footer>
  </dialog>;
}
