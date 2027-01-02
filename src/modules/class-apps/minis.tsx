'use client';
import {memo} from 'react';
import {tilePicture, toolArt} from '@/modules/tool-board/art';

/** 보드에 떠 있을 모습을 작게 그린 도구들. 실제 도구가 아니라 미리보기이고, `beat`는 1초마다 하나씩 는다. */
const two = (value: number) => String(value).padStart(2, '0');
const PIPS: Record<number, [number, number][]> = {1: [[50, 50]], 2: [[28, 28], [72, 72]], 3: [[26, 26], [50, 50], [74, 74]], 4: [[28, 28], [72, 28], [28, 72], [72, 72]], 5: [[26, 26], [74, 26], [50, 50], [26, 74], [74, 74]], 6: [[28, 24], [72, 24], [28, 50], [72, 50], [28, 76], [72, 76]]};
const Die = ({n}: {n: number}) => <svg viewBox="0 0 100 100"><rect x="3" y="3" width="94" height="94" rx="20" fill="#fff" stroke="#2f2f7c" strokeWidth="5"/>{PIPS[n].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="10" fill={n === 1 ? '#e8415f' : '#2f2f7c'}/>)}</svg>;
const WHEEL = ['#f6a623', '#4d7df0', '#e8415f', '#4fa94d', '#a05fd6', '#f7dc3f'];
const pie = (i: number) => {const a = i * Math.PI / 3, b = a + Math.PI / 3; return `M50 50L${(50 + 46 * Math.cos(a)).toFixed(2)} ${(50 + 46 * Math.sin(a)).toFixed(2)}A46 46 0 0 1 ${(50 + 46 * Math.cos(b)).toFixed(2)} ${(50 + 46 * Math.sin(b)).toFixed(2)}Z`;};
const PICKED = [7, 15, 3, 21, 11, 18];
const CHECKS = ['책상 정리', '우유 마시기', '알림장 쓰기'];

export default memo(function Mini({tool, beat, now}: {tool: string; beat: number; now: string}) {
  switch (tool) {
    case 'timer': {
      const left = 299 - beat % 240;
      return <div className="cm-timer"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="43" fill="none" stroke="#ffe3d6" strokeWidth="11"/><circle cx="50" cy="50" r="43" fill="none" stroke="#f0764a" strokeWidth="11" strokeLinecap="round" strokeDasharray={`${(left / 300 * 270.2).toFixed(1)} 271`} transform="rotate(-90 50 50)"/></svg><b>{two(Math.floor(left / 60))}:{two(left % 60)}</b></div>;
    }
    case 'stopwatch': return <div className="cm-word"><b>{two(Math.floor(beat / 60))}:{two(beat % 60)}</b><i>기록 재는 중</i></div>;
    case 'clock': return <div className="cm-word"><b>{now}</b></div>;
    case 'draw': {const turn = Math.floor(beat / 3), rolling = beat % 3 === 0; return <div className="cm-word"><b className={rolling ? 'is-rolling' : ''} key={`${turn}${rolling}`}>{rolling ? `${(beat * 7) % 24 + 1}번` : `${PICKED[turn % PICKED.length]}번`}</b><i>{rolling ? '두구두구…' : '발표해 볼까요?'}</i></div>;}
    case 'wheel': return <div className="cm-wheel"><svg viewBox="0 0 100 100"><g>{WHEEL.map((color, i) => <path key={color} d={pie(i)} fill={color} stroke="#fff" strokeWidth="1.5"/>)}</g><circle cx="50" cy="50" r="9" fill="#fff"/><path d="M50 12L43 0h14Z" fill="#2f2f7c"/></svg></div>;
    case 'scoreboard': {const a = 12 + Math.floor((beat + 2) / 8) % 6, b = 9 + Math.floor((beat + 6) / 8) % 6; return <div className="cm-score"><span><i>1모둠</i><b key={a}>{a}</b></span><span><i>2모둠</i><b key={b}>{b}</b></span></div>;}
    case 'seats': return <div className="cm-seats">{['#ffdccb', '#cfe7fc', '#cdeedc'].map((color, group) => <div key={color} style={{background: color}}><i>{group + 1}모둠</i><span>{[0, 1, 2, 3].map(i => <em key={i}>{(group * 8 + i * 5 + Math.floor(beat / 6) * 3) % 24 + 1}</em>)}</span></div>)}</div>;
    case 'noise': return <div className="cm-noise"><span>{Array.from({length: 9}, (_, i) => <em key={i} style={{animationDelay: `${-(i * 37 % 10) / 7}s`}}/>)}</span><i>조용해서 좋아요</i></div>;
    case 'memo': return <div className="cm-memo">색연필 꺼내기<br/>국어책 48쪽<br/>모둠별로 앉기</div>;
    case 'dice': return <div className="cm-dice"><Die n={beat * 5 % 6 + 1} key={`a${beat}`}/><Die n={beat * 7 % 6 + 1} key={`b${beat}`}/></div>;
    case 'checklist': return <div className="cm-check">{CHECKS.map((name, i) => <span key={name} className={beat % 8 > i * 2 ? 'is-done' : ''}><em/>{name}</span>)}</div>;
    case 'race': return <div className="cm-race">{['timer', 'dice', 'race'].map((keeper, i) => <span key={keeper}><img src={toolArt(keeper)} alt="" style={{left: `${(beat * (9 + i * 2) + i * 13) % 78}%`}}/></span>)}</div>;
    case 'sounds': return <div className="cm-sounds">{['딩동댕', '박수', '두구두구', '땡'].map((name, i) => <span key={name} className={beat % 4 === i ? 'is-on' : ''}>{name}</span>)}</div>;
    case 'thermometer': return <div className="cm-word"><b>{78 + beat % 9}도</b><i>오늘 우리 반 기분</i></div>;
    case 'coin': return <div className="cm-coin"><b key={Math.floor(beat / 2)}>{Math.floor(beat / 2) % 3 ? '앞' : '뒤'}</b></div>;
    case 'dday': return <div className="cm-word"><b>D-12</b><i>현장 체험학습</i></div>;
    default: return <div className="cm-pic"><img src={tilePicture(tool)} alt=""/></div>;
  }
});
