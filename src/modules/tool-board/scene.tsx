import {memo} from 'react';
import {scenePicture} from './art';
import type {SceneId} from './policy';

/** Backdrops. The middle stays calm on purpose: that is where the tools go. */
const at = (count: number, seed: number) => Array.from({length: count}, (_, i) => {const a = Math.abs(Math.sin((i + 1) * 127.1 + seed) * 43758.5453) % 1, b = Math.abs(Math.sin((i + 1) * 311.7 + seed) * 24634.6345) % 1; return [Number(a.toFixed(3)), Number(b.toFixed(3))] as const;});
/** Shown until the picture arrives, and if it never does. */
const colors: Record<SceneId, string> = {canola: '#dcebe9', sea: '#8fd8de', orchard: '#e6ede3', night: '#8f9cc6', snow: '#d3e2f2', field: '#d6e9ee', chalk: '#2f5d4c', cream: '#fff7ec'};

function drawn(id: SceneId) {
  if (id === 'cream') return <><rect width="1600" height="900" fill="#fff7ec"/>{at(60, 5).map(([a, b], i) => <circle key={i} cx={a * 1600} cy={b * 900} r={5 + i % 3 * 3} fill={['#c9cdf8', '#fbcad3', '#d3ebcb', '#fbdfae'][i % 4]} opacity=".6"/>)}</>;
  return <><rect width="1600" height="900" fill="#2f5d4c"/><rect width="1600" height="900" fill="url(#tb-dust)"/><g stroke="#ffffff" strokeWidth="5" strokeLinecap="round" fill="none" opacity=".22"><path d="M70 190q60-90 120 0t120 0"/><circle cx="1480" cy="170" r="44"/><path d="M1480 96v-30M1480 274v-30M1406 170h-30M1584 170h-30"/><path d="M80 720l50-92 50 92ZM1390 640h96v96h-96Z"/></g><rect y="846" width="1600" height="54" fill="#b9814f"/><rect y="846" width="1600" height="9" fill="#d8a36d"/>{['#fff', '#f9b5c1', '#fbe38a', '#b8c0fa'].map((c, i) => <rect key={c} x={90 + i * 74} y="832" width="58" height="15" rx="7" fill={c}/>)}</>;
}
export default memo(function Scene({id, small = false}: {id: SceneId; small?: boolean}) {
  if (id !== 'chalk' && id !== 'cream') return <img key={id} className="tb-scene" style={{background: colors[id]}} src={scenePicture(id, small)} alt="" draggable={false}/>;
  return <svg className="tb-scene" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><defs><radialGradient id="tb-dust"><stop stopColor="#ffffff" stopOpacity=".1"/><stop offset="1" stopColor="#ffffff" stopOpacity="0"/></radialGradient></defs>{drawn(id)}</svg>;
});
