'use client';
import {useEffect, useMemo, useRef, useState} from 'react';
import {Check, CircleAlert, ClipboardList, Copy, Download, LoaderCircle, RotateCcw, Sparkles, Trash2, TriangleAlert, Users, X} from 'lucide-react';
import {SOURCE_NOTE, STANDARDS, TRAITS, subjectTraits, subjectsOf} from './catalog';
import {BATCH, BYTE_PRESETS, MAX_BYTES, MAX_KEYWORDS, MAX_NOTE, MAX_STANDARDS, MAX_STUDENTS, MIN_BYTES, classSimilarity, inspect, isDuplicate, isSimilar, neisBytes, parseRoster, toCsv} from './policy';
import {KIND_LABELS, LEVEL_LABELS, type Finding, type GenerateResponse, type Kind, type Level} from './types';
import './styles.css';

type Row = {id: string; name: string; level: Level; keywords: string[]; note: string};
type Draft = {candidates: string[]; pick: number; text: string; confirmed: boolean; at: number};
type Saved = {kind: Kind; band: string; subject: string; codes: string[]; targetBytes: number; candidates: number; extra: string; rows: Row[]; drafts: Record<string, Draft>};
const STORE = 'pyeongeo-studio:v1', LEVELS: Level[] = ['high', 'mid', 'low'], PARALLEL = 2;
const rowsOf = (count: number, old: Row[] = []): Row[] => Array.from({length: count}, (_, index) => old[index] ?? {id: String(index + 1), name: '', level: 'mid', keywords: [], note: ''});
const firstSentence = (text: string) => text.split(/(?<=[.])\s+/)[0]?.slice(0, 200) ?? '';
const fresh = (): Saved => ({kind: 'subject', band: STANDARDS.bands.at(-1)?.band ?? '', subject: '', codes: [], targetBytes: 900, candidates: 2, extra: '', rows: rowsOf(25), drafts: {}});

async function post(endpoint: string, body: object): Promise<GenerateResponse> {
  const response = await fetch(endpoint, {method: 'POST', cache: 'no-store', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || '잠시 후 다시 시도해 주세요.');
  return data as GenerateResponse;
}

/**
 * 평어생성기(일반형): 성취기준·수준·키워드 → 반 전체 초안 → 규칙 검사·중복도 → 교사 확정 → 복사·엑셀.
 * 학생 이름은 이 기기(브라우저)에만 남고 서버로 가지 않는다.
 */
export default function PyeongeoStudio({endpoint}: {endpoint: string}) {
  const [state, setState] = useState<Saved>(fresh), [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState<{done: number; total: number} | null>(null), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [rosterOpen, setRosterOpen] = useState(false), [rosterText, setRosterText] = useState('');
  const [filter, setFilter] = useState<'all' | 'fix' | 'similar' | 'open'>('all'), [redoing, setRedoing] = useState<string | null>(null);
  const {kind, band, subject, codes, targetBytes, candidates, extra, rows, drafts} = state;
  const patch = (next: Partial<Saved>) => setState(old => ({...old, ...next}));
  const patchRow = (id: string, next: Partial<Row>) => setState(old => ({...old, rows: old.rows.map(row => row.id === id ? {...row, ...next} : row)}));
  const patchDraft = (id: string, next: Partial<Draft>) => setState(old => old.drafts[id] ? {...old, drafts: {...old.drafts, [id]: {...old.drafts[id], ...next}}} : old);

  // 이 기기에만 보관한다. 이름이 들어 있으니 '새로 시작'으로 언제든 지운다.
  useEffect(() => {try {const raw = localStorage.getItem(STORE); if (raw) setState({...fresh(), ...JSON.parse(raw)});} catch {} setLoaded(true);}, []);
  useEffect(() => {if (loaded) try {localStorage.setItem(STORE, JSON.stringify(state));} catch {}}, [state, loaded]);
  useEffect(() => {if (!notice) return; const timer = setTimeout(() => setNotice(''), 2400); return () => clearTimeout(timer);}, [notice]);

  const subjects = useMemo(() => subjectsOf(band), [band]);
  const domains = subjects.find(item => item.name === subject)?.domains ?? [];
  const suggestions = useMemo(() => kind === 'subject' ? [{label: subject || '교과', traits: subjectTraits(subject)}] : TRAITS.behavior.map(item => ({label: item.label, traits: item.traits})), [kind, subject]);
  const names = useMemo(() => rows.map(row => row.name).filter(Boolean), [rows]);
  const ready = kind === 'behavior' || codes.length > 0;

  const checks = useMemo(() => {
    const out = new Map<string, Finding[]>();
    for (const row of rows) {const draft = drafts[row.id]; if (draft) out.set(row.id, inspect(draft.text, {kind, level: row.level, targetBytes, subject, names}));}
    return out;
  }, [rows, drafts, kind, targetBytes, subject, names]);
  const similarity = useMemo(() => classSimilarity(rows.filter(row => drafts[row.id]).map(row => ({id: row.id, text: drafts[row.id].text}))), [rows, drafts]);
  const made = rows.filter(row => drafts[row.id]), confirmed = made.filter(row => drafts[row.id].confirmed);
  const toFix = made.filter(row => checks.get(row.id)?.some(item => item.severity === 'block'));
  const similar = made.filter(row => isDuplicate(similarity.get(row.id)));

  /** 종류나 과목을 바꾸면 이전 초안은 맞지 않으니 확인 후 비운다. */
  function switchTo(next: Partial<Saved>) {
    if (made.length && !confirm('지금 만든 초안이 지워져요. 바꿀까요?')) return;
    patch({...next, drafts: {}});
  }
  function settingsBody() {return {kind, band, subject, standards: kind === 'subject' ? codes : [], targetBytes, candidates, extra};}
  function studentBody(row: Row) {return {id: row.id, level: row.level, keywords: row.keywords, note: row.note};}

  async function run(targets: Row[]) {
    if (!targets.length || busy) return;
    setError(''); setBusy({done: 0, total: targets.length});
    const groups = Array.from({length: Math.ceil(targets.length / BATCH)}, (_, index) => targets.slice(index * BATCH, index * BATCH + BATCH));
    const written: string[] = Object.values(drafts).map(draft => firstSentence(draft.text)).filter(Boolean);
    let failed = 0, lastError = '';
    for (let start = 0; start < groups.length; start += PARALLEL) {
      await Promise.all(groups.slice(start, start + PARALLEL).map(async group => {
        try {
          const result = await post(endpoint, {...settingsBody(), students: group.map(studentBody), avoid: written.slice(-20), nonce: String(Date.now())});
          setState(old => {
            const next = {...old.drafts};
            for (const item of result.results) next[item.id] = {candidates: item.candidates, pick: 0, text: item.candidates[0], confirmed: false, at: Date.now()};
            return {...old, drafts: next};
          });
          for (const item of result.results) written.push(firstSentence(item.candidates[0]));
          failed += result.missing.length;
        } catch (e) {failed += group.length; lastError = (e as Error).message;}
        setBusy(old => old && {...old, done: old.done + group.length});
      }));
    }
    setBusy(null);
    if (failed) setError(`${failed}명은 만들지 못했어요. ${lastError} '안 만든 학생만'으로 다시 시도해 주세요.`);
  }
  async function redo(row: Row) {
    if (busy || redoing) return;
    setRedoing(row.id); setError('');
    try {
      const others = made.filter(item => item.id !== row.id).map(item => firstSentence(drafts[item.id].text));
      const result = await post(endpoint, {...settingsBody(), students: [studentBody(row)], avoid: [...(drafts[row.id]?.candidates ?? []).map(firstSentence), ...others].slice(-20), nonce: String(Date.now())});
      const item = result.results[0];
      if (!item) throw new Error('다시 만들지 못했어요.');
      setState(old => ({...old, drafts: {...old.drafts, [row.id]: {candidates: item.candidates, pick: 0, text: item.candidates[0], confirmed: false, at: Date.now()}}}));
    } catch (e) {setError((e as Error).message);}
    finally {setRedoing(null);}
  }

  function applyRoster() {
    const list = parseRoster(rosterText);
    if (!list.length) return;
    patch({rows: list.map(item => rows.find(row => row.id === item.id) ? {...rows.find(row => row.id === item.id)!, name: item.name} : {id: item.id, name: item.name, level: 'mid', keywords: [], note: ''})});
    setRosterOpen(false); setRosterText(''); setNotice(`${list.length}명 명단을 넣었어요.`);
  }
  function setCount(count: number) {
    const sorted = [...rows].sort((a, b) => Number(a.id) - Number(b.id));
    let max = Math.max(0, ...sorted.map(row => Number(row.id)));
    patch({rows: count <= sorted.length ? sorted.slice(0, count) : [...sorted, ...Array.from({length: count - sorted.length}, (): Row => ({id: String(++max), name: '', level: 'mid', keywords: [], note: ''}))]});
  }
  const exportRows = () => confirmed.map(row => ({id: row.id, name: row.name, text: drafts[row.id].text.trim()}));
  async function copyAll() {
    const list = exportRows();
    if (!list.length) return setNotice('확정한 평어가 없어요.');
    await navigator.clipboard.writeText(list.map(row => row.text).join('\n')).catch(() => {});
    setNotice(`확정한 ${list.length}명을 번호 순서대로 복사했어요.`);
  }
  function download() {
    const list = exportRows();
    if (!list.length) return setNotice('확정한 평어가 없어요.');
    const url = URL.createObjectURL(new Blob([toCsv(list)], {type: 'text/csv;charset=utf-8'}));
    const link = Object.assign(document.createElement('a'), {href: url, download: `${kind === 'subject' ? `${subject || '교과'}_평어` : '행동특성'}_${new Date().toISOString().slice(0, 10)}.csv`});
    link.click(); URL.revokeObjectURL(url);
  }
  function reset() {
    if (!confirm('입력한 명단·설정·초안을 이 기기에서 모두 지울까요?')) return;
    setState(fresh()); setError('');
  }

  const shown = rows.filter(row => {
    const draft = drafts[row.id];
    if (filter === 'fix') return draft && checks.get(row.id)?.some(item => item.severity === 'block');
    if (filter === 'similar') return draft && isSimilar(similarity.get(row.id));
    if (filter === 'open') return !draft || !draft.confirmed;
    return true;
  });
  const missingRows = rows.filter(row => !drafts[row.id]);

  return <div className="pys">
    <header className="pys-head">
      <div>
        <h2>평어생성기 <small>시험판</small></h2>
        <p>성취기준과 수준, 키워드만 고르면 반 전체 평어 초안을 만들어요. 학생 이름은 이 기기에만 남고 AI에는 번호만 가요.</p>
      </div>
      <button type="button" className="button" onClick={reset}><RotateCcw size={15}/>새로 시작</button>
    </header>
    <p className="pys-rule"><CircleAlert size={16}/>2026 기재요령: AI가 만든 글을 <b>그대로</b> 생활기록부에 넣으면 안 돼요. 초안마다 읽고 고친 뒤 <b>확정</b>해야 내보낼 수 있어요.</p>

    <section className="pys-card">
      <h3><span>1</span>무엇을 쓸까요</h3>
      <div className="pys-seg" role="tablist">{(['subject', 'behavior'] as Kind[]).map(item => <button key={item} type="button" role="tab" aria-selected={kind === item} onClick={() => kind !== item && switchTo({kind: item})}>{KIND_LABELS[item]}</button>)}</div>
      {kind === 'subject' && <>
        <div className="pys-line"><b>학년군</b><div className="pys-chips">{STANDARDS.bands.map(item => <button key={item.band} type="button" className={band === item.band ? 'is-on' : ''} onClick={() => band !== item.band && switchTo({band: item.band, subject: '', codes: []})}>{item.band}학년</button>)}</div></div>
        <div className="pys-line"><b>과목</b><div className="pys-chips">{subjects.map(item => <button key={item.name} type="button" className={subject === item.name ? 'is-on' : ''} onClick={() => subject !== item.name && switchTo({subject: item.name, codes: []})}>{item.name}</button>)}</div></div>
        {subject && <div className="pys-standards">
          <div className="pys-standards-head"><b>성취기준</b><small>{codes.length}/{MAX_STANDARDS}개 골랐어요</small></div>
          {domains.map(domain => <fieldset key={domain.name}>
            <legend>{domain.name}</legend>
            {domain.standards.map(([code, text, level]) => {
              const on = codes.includes(code), full = !on && codes.length >= MAX_STANDARDS;
              return <label key={code} className={on ? 'is-on' : full ? 'is-full' : ''}>
                <input type="checkbox" checked={on} disabled={full} onChange={() => patch({codes: on ? codes.filter(item => item !== code) : [...codes, code]})}/>
                <span><code>{code}</code> {text}{level && <small>보통 수준: {level}</small>}</span>
              </label>;
            })}
          </fieldset>)}
        </div>}
      </>}
      {kind === 'behavior' && <p className="pys-hint">학생마다 &lsquo;강점 / 보통 / 성장 필요&rsquo;와 특성 키워드를 고르면, 성장 중심으로 한 문단을 써요. 성장 필요 키워드는 노력과 기대로만 써요.</p>}
      <div className="pys-grid2">
        <div className="pys-line"><b>분량</b><div className="pys-chips">{BYTE_PRESETS.map(value => <button key={value} type="button" className={targetBytes === value ? 'is-on' : ''} onClick={() => patch({targetBytes: value})}>{value}바이트 <small>약 {Math.round(value / 3)}자</small></button>)}
          <input type="number" min={MIN_BYTES} max={MAX_BYTES} step={50} value={targetBytes} onChange={event => patch({targetBytes: Math.min(MAX_BYTES, Math.max(MIN_BYTES, Number(event.target.value) || MIN_BYTES))})} aria-label="목표 바이트"/></div></div>
        <div className="pys-line"><b>후보 수</b><div className="pys-chips">{[1, 2, 3].map(value => <button key={value} type="button" className={candidates === value ? 'is-on' : ''} onClick={() => patch({candidates: value})}>{value}개</button>)}</div></div>
      </div>
      <label className="pys-line pys-extra"><b>추가 지시 <small>(선택)</small></b><input value={extra} maxLength={300} placeholder="예: 모둠 활동 모습을 꼭 넣어 주세요" onChange={event => patch({extra: event.target.value})}/></label>
    </section>

    <section className="pys-card">
      <h3><span>2</span>학생 <small>{rows.length}명</small></h3>
      <div className="pys-tools">
        <div className="pys-chips">{[20, 25, 30].map(value => <button key={value} type="button" className={rows.length === value ? 'is-on' : ''} onClick={() => setCount(value)}>{value}명</button>)}
          <input type="number" min={1} max={MAX_STUDENTS} value={rows.length} onChange={event => setCount(Math.min(MAX_STUDENTS, Math.max(1, Number(event.target.value) || 1)))} aria-label="학생 수"/></div>
        <button type="button" className="button soft" onClick={() => setRosterOpen(open => !open)}><ClipboardList size={15}/>명단 붙여넣기</button>
        <span className="pys-bulk">모두 {LEVELS.map(level => <button key={level} type="button" onClick={() => patch({rows: rows.map(row => ({...row, level}))})}>{LEVEL_LABELS[kind][level]}</button>)}</span>
      </div>
      {rosterOpen && <div className="pys-roster">
        <textarea rows={6} value={rosterText} onChange={event => setRosterText(event.target.value)} placeholder={'한 줄에 한 명씩 (엑셀에서 복사해도 돼요)\n1 김하늘\n2 이바다'}/>
        <div><button type="button" className="button primary" onClick={applyRoster}>명단 넣기</button><small>이름은 이 기기에만 보관하고, 초안에 이름이 섞이면 검사에서 막아요.</small></div>
      </div>}
      <div className="pys-table" role="table">
        <div className="pys-tr pys-th" role="row"><span>번호</span><span>이름 <small>(기기에만)</small></span><span>{kind === 'subject' ? '성취 수준' : '단계'}</span><span>키워드 <small>(최대 {MAX_KEYWORDS}개)</small></span><span>메모 <small>(선택)</small></span><span/></div>
        {rows.map(row => <div key={row.id} className="pys-tr" role="row">
          <b>{row.id}</b>
          <input value={row.name} maxLength={20} placeholder="이름" onChange={event => patchRow(row.id, {name: event.target.value})} aria-label={`${row.id}번 이름`}/>
          <div className={`pys-level ${row.level}`}>{LEVELS.map(level => <button key={level} type="button" aria-pressed={row.level === level} onClick={() => patchRow(row.id, {level})}>{LEVEL_LABELS[kind][level]}</button>)}</div>
          <Keywords value={row.keywords} groups={suggestions} onChange={keywords => patchRow(row.id, {keywords})}/>
          <input value={row.note} maxLength={MAX_NOTE} placeholder="예: 발표 때 그림 자료를 활용함" onChange={event => patchRow(row.id, {note: event.target.value})} aria-label={`${row.id}번 메모`}/>
          <button type="button" className="pys-x" aria-label={`${row.id}번 빼기`} onClick={() => patch({rows: rows.filter(item => item.id !== row.id)})}><X size={14}/></button>
        </div>)}
      </div>
    </section>

    <section className="pys-card pys-go">
      <h3><span>3</span>초안 만들기</h3>
      <div className="pys-go-row">
        <button type="button" className="button primary" disabled={!ready || !!busy || !rows.length} onClick={() => void run(rows)}>{busy ? <LoaderCircle className="spin" size={16}/> : <Sparkles size={16}/>}반 전체 초안 만들기 ({rows.length}명)</button>
        {made.length > 0 && missingRows.length > 0 && <button type="button" className="button" disabled={!!busy} onClick={() => void run(missingRows)}>안 만든 학생만 ({missingRows.length}명)</button>}
        {!ready && <small>성취기준을 하나 이상 골라 주세요.</small>}
        {busy && <div className="pys-progress" role="progressbar" aria-valuenow={busy.done} aria-valuemax={busy.total}><i style={{width: `${Math.round(busy.done / busy.total * 100)}%`}}/><small>{busy.done}/{busy.total}명</small></div>}
      </div>
      {error && <p className="pys-error"><TriangleAlert size={15}/>{error}</p>}
    </section>

    {made.length > 0 && <section className="pys-card">
      <h3><span>4</span>읽고 고친 뒤 확정하기</h3>
      <div className="pys-summary">
        <span>만든 초안 <b>{made.length}</b></span><span>확정 <b>{confirmed.length}</b></span>
        <span className={toFix.length ? 'bad' : ''}>꼭 고칠 것 <b>{toFix.length}</b></span><span className={similar.length ? 'warn' : ''}>중복 의심 <b>{similar.length}</b></span>
      </div>
      <div className="pys-filter">{([['all', '전체'], ['open', '확정 전'], ['fix', '꼭 고칠 것'], ['similar', '비슷한 글']] as const).map(([value, label]) => <button key={value} type="button" className={filter === value ? 'is-on' : ''} onClick={() => setFilter(value)}>{label}</button>)}</div>
      <div className="pys-results">
        {shown.map(row => {
          const draft = drafts[row.id];
          if (!draft) return filter === 'all' || filter === 'open' ? <article key={row.id} className="pys-result is-empty"><header><b>{row.id}번</b>{row.name && <span>{row.name}</span>}</header><p>아직 초안이 없어요.</p></article> : null;
          const findings = checks.get(row.id) ?? [], blocked = findings.some(item => item.severity === 'block'), near = similarity.get(row.id), bytes = neisBytes(draft.text);
          return <article key={row.id} className={`pys-result${draft.confirmed ? ' is-done' : ''}${blocked ? ' is-bad' : ''}`}>
            <header>
              <b>{row.id}번</b>{row.name && <span>{row.name}</span>}<em className={`pys-pill ${row.level}`}>{LEVEL_LABELS[kind][row.level]}</em>
              {draft.candidates.length > 1 && <div className="pys-cands">{draft.candidates.map((_, index) => <button key={index} type="button" aria-pressed={draft.pick === index} onClick={() => patchDraft(row.id, {pick: index, text: draft.candidates[index], confirmed: false})}>후보 {index + 1}</button>)}</div>}
            </header>
            <textarea value={draft.text} rows={5} onChange={event => patchDraft(row.id, {text: event.target.value, confirmed: false})} aria-label={`${row.id}번 평어`}/>
            <div className="pys-meta">
              <small className={bytes > targetBytes ? 'bad' : ''}>{bytes.toLocaleString('ko-KR')}/{targetBytes.toLocaleString('ko-KR')}바이트 · {draft.text.trim().length}자</small>
              {isSimilar(near) && near && <small className={isDuplicate(near) ? 'bad' : 'warn'} title={near.phrases.length ? `겹치는 구절: ${near.phrases.slice(0, 3).join(' / ')}` : ''}>{near.with}번과 {Math.round(near.score * 100)}% 비슷{isDuplicate(near) ? ' (중복 의심)' : ''}{near.phrases.length ? ` · 겹치는 구절 ${near.phrases.length}개` : ''}</small>}
            </div>
            {findings.length > 0 && <ul className="pys-findings">{findings.map(item => <li key={item.rule} className={item.severity}>{item.severity === 'block' ? <TriangleAlert size={13}/> : <CircleAlert size={13}/>}{item.message}</li>)}</ul>}
            <div className="pys-actions">
              <button type="button" className="button" disabled={!!redoing || !!busy} onClick={() => void redo(row)}>{redoing === row.id ? <LoaderCircle className="spin" size={14}/> : <RotateCcw size={14}/>}다시 만들기</button>
              <button type="button" className="button" onClick={() => void navigator.clipboard.writeText(draft.text.trim()).then(() => setNotice(`${row.id}번을 복사했어요.`))}><Copy size={14}/>복사</button>
              <button type="button" className={`button ${draft.confirmed ? 'soft' : 'primary'}`} disabled={blocked && !draft.confirmed} title={blocked ? '꼭 고칠 것을 먼저 고쳐 주세요.' : ''} onClick={() => patchDraft(row.id, {confirmed: !draft.confirmed})}><Check size={14}/>{draft.confirmed ? '확정됨 (풀기)' : '읽고 확정'}</button>
            </div>
          </article>;
        })}
      </div>
      <footer className="pys-export">
        <span>확정한 {confirmed.length}명만 내보내요.</span>
        <button type="button" className="button" onClick={() => void copyAll()}><Copy size={15}/>번호순 복사</button>
        <button type="button" className="button" onClick={download}><Download size={15}/>엑셀(CSV) 받기</button>
      </footer>
    </section>}

    <p className="pys-source"><Users size={13}/>{SOURCE_NOTE} 만든 초안은 서버에 저장하지 않아요.</p>
    {notice && <div className="pys-toast" role="status">{notice}</div>}
  </div>;
}

/** 키워드 칩: 추천 목록에서 고르거나 직접 써서 Enter. */
function Keywords({value, groups, onChange}: {value: string[]; groups: {label: string; traits: string[]}[]; onChange: (next: string[]) => void}) {
  const [text, setText] = useState(''), [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {if (!box.current?.contains(event.target as Node)) setOpen(false);};
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const add = (word: string) => {const clean = word.trim().slice(0, 30); if (clean && !value.includes(clean) && value.length < MAX_KEYWORDS) onChange([...value, clean]); setText('');};
  return <div className="pys-keys" ref={box}>
    {value.map(word => <span key={word}>{word}<button type="button" aria-label={`${word} 빼기`} onClick={() => onChange(value.filter(item => item !== word))}><X size={11}/></button></span>)}
    {value.length < MAX_KEYWORDS && <input value={text} placeholder={value.length ? '' : '키워드'} onFocus={() => setOpen(true)} onChange={event => setText(event.target.value)}
      onKeyDown={event => {if (event.key === 'Enter' || event.key === ',') {event.preventDefault(); add(text);} if (event.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1));}}/>}
    {open && <div className="pys-suggest">{groups.map(group => <div key={group.label}><small>{group.label}</small><div>{group.traits.filter(word => !value.includes(word)).map(word => <button key={word} type="button" onMouseDown={event => event.preventDefault()} onClick={() => add(word)}>{word}</button>)}</div></div>)}</div>}
  </div>;
}
