'use client';
import {useMemo, useState} from 'react';
import {CircleAlert, Copy, Download, FileUp, LoaderCircle, Plus, RotateCcw, ScanText, Sparkles, Trash2, TriangleAlert, Users} from 'lucide-react';
import {AttachButton, AttachChips, useAttachments} from '@/modules/attachments/client';
import {MAX_FILE_IDS, MAX_PLAN_TEXT, assignBank, bankCsv, sentenceBytesFor} from './plan';
import {classSimilarity, inspect, isDuplicate, isSimilar, neisBytes} from './policy';
import {BANK_SIZE, type Bank, type Level, type PlanItem} from './types';

const LEVELS: Level[] = ['high', 'mid', 'low'], LABEL: Record<Level, string> = {high: '상', mid: '중', low: '하'};
const PARALLEL = 3;
export async function postJson<T>(url: string, body: object): Promise<T> {
  const response = await fetch(url, {method: 'POST', cache: 'no-store', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || '잠시 후 다시 시도해 주세요.');
  return data as T;
}
const blankItem = (index: number): PlanItem => ({id: `p${Date.now().toString(36)}${index}`, subject: '', title: '', standard: '', method: '', criteria: {high: '', mid: '', low: ''}});

/** 1단계: 수행평가 계획 파일(학습지 포함)을 올리거나 붙여 넣으면 평가 건별 표로 읽어 준다. 교사가 고칠 수 있다. */
export function PlanSource({endpoint, uploads, items, onItems}: {endpoint: string; uploads: boolean; items: PlanItem[]; onItems: (items: PlanItem[]) => void}) {
  const files = useAttachments(MAX_FILE_IDS), [text, setText] = useState(''), [reading, setReading] = useState(false), [error, setError] = useState('');
  const [parts, setParts] = useState<{count: number; failed: number; total: number} | null>(null);
  async function read() {
    setError(''); setReading(true); setParts(null);
    try {
      const result = await postJson<{items: PlanItem[]; parts?: {items: number | null}[]; total?: number}>(`${endpoint}/plan`, {attachmentIds: files.ready.map(file => file.id), text, nonce: String(Date.now())});
      onItems(result.items);
      if (result.parts && result.parts.length > 1) setParts({count: result.parts.length, failed: result.parts.filter(part => part.items === null).length, total: result.total ?? 0});
    } catch (e) {setError((e as Error).message);}
    finally {setReading(false);}
  }
  const edit = (id: string, next: Partial<PlanItem>) => onItems(items.map(item => item.id === id ? {...item, ...next} : item));
  const canRead = !reading && !files.busy && (files.ready.length > 0 || text.trim().length >= 20);
  return <div className="pys-plan">
    <p className="pys-hint">우리 학년 수행평가 계획(학습지 포함)을 올리면 평가마다 성취기준·평가 방법·상중하 채점 기준을 읽어 표로 보여 줘요. 읽은 내용은 고칠 수 있어요.</p>
    <div className="pys-plan-input">
      {uploads && <div className="pys-plan-files">
        <AttachButton onFiles={list => files.add(list)} disabled={files.full} className="button soft" label="파일 올리기"><FileUp size={15}/>파일 올리기 <small>(한글·PDF·엑셀·사진, {MAX_FILE_IDS}개까지)</small></AttachButton>
        <AttachChips items={files.items} onRemove={key => files.remove(key)}/>
        {files.notice && <small className="pys-plan-note">{files.notice}</small>}
      </div>}
      <textarea rows={uploads ? 3 : 8} value={text} maxLength={MAX_PLAN_TEXT} onChange={event => setText(event.target.value)} placeholder={uploads ? '또는 계획표 내용을 복사해 붙여 넣어도 돼요.' : '수행평가 계획표 내용을 복사해 붙여 넣어 주세요. (시험 화면에서는 파일 올리기가 없어요)'}/>
      <small className={`pys-plan-count${text.length >= MAX_PLAN_TEXT ? ' bad' : ''}`}>{text.length.toLocaleString()} / {MAX_PLAN_TEXT.toLocaleString()}자{text.length >= MAX_PLAN_TEXT ? ' · 여기까지만 들어가요. 나머지는 파일로 올려 주세요.' : ''}</small>
      <div className="pys-go-row">
        <button type="button" className="button primary" disabled={!canRead} onClick={() => void read()}>{reading ? <LoaderCircle className="spin" size={16}/> : <ScanText size={16}/>}{items.length ? '다시 읽기' : '계획 읽기'}</button>
        {reading && <small>문서를 읽는 중이에요. 30초쯤, 긴 전과목 계획은 2~3분 걸려요.</small>}
      </div>
      {error && <p className="pys-error"><TriangleAlert size={15}/>{error}</p>}
      {parts && <small className="pys-plan-note">긴 문서라 {parts.count}부분으로 나눠 끝까지({parts.total.toLocaleString()}자) 읽었어요.{parts.failed ? ` ${parts.failed}부분은 읽지 못했어요. '다시 읽기'를 눌러 주세요.` : ''}</small>}
    </div>
    {items.length > 0 && <div className="pys-plan-items">
      <b>읽은 평가 {items.length}건 <small>틀린 곳은 바로 고쳐 주세요</small></b>
      {items.map((item, index) => <fieldset key={item.id} className="pys-plan-item">
        <legend>{index + 1}</legend>
        <div className="pys-plan-row">
          <input value={item.subject} maxLength={30} placeholder="과목" aria-label="과목" onChange={event => edit(item.id, {subject: event.target.value})}/>
          <input value={item.title} maxLength={80} placeholder="평가 이름" aria-label="평가 이름" onChange={event => edit(item.id, {title: event.target.value})}/>
          <button type="button" className="pys-x" aria-label={`${index + 1}번 평가 빼기`} onClick={() => onItems(items.filter(entry => entry.id !== item.id))}><Trash2 size={15}/></button>
        </div>
        <label>성취기준<textarea rows={2} value={item.standard} maxLength={300} onChange={event => edit(item.id, {standard: event.target.value})}/></label>
        <label>평가 방법·학습지 활동<textarea rows={2} value={item.method} maxLength={400} onChange={event => edit(item.id, {method: event.target.value})}/></label>
        <div className="pys-plan-criteria">{LEVELS.map(level => <label key={level} className={level}><span>{LABEL[level]}</span><textarea rows={3} value={item.criteria[level]} maxLength={300} onChange={event => edit(item.id, {criteria: {...item.criteria, [level]: event.target.value}})}/></label>)}</div>
      </fieldset>)}
      <button type="button" className="button" onClick={() => onItems([...items, blankItem(items.length)])}><Plus size={15}/>평가 직접 추가</button>
    </div>}
  </div>;
}

type BankProps = {endpoint: string; items: PlanItem[]; banks: Record<string, Bank>; onBanks: (update: (old: Record<string, Bank>) => Record<string, Bank>) => void;
  targetBytes: number; extra: string; names: string[]; rows: {id: string; level: Level}[]; onAssign: (list: {id: string; text: string}[], subject: string) => void; notify: (text: string) => void};
/** 3단계: 평가마다 상·중·하 16개씩 문장 은행을 만들고, 검사하고, 학생에게 나눠 준다. */
export function PlanBanks({endpoint, items, banks, onBanks, targetBytes, extra, names, rows, onAssign, notify}: BankProps) {
  const [busy, setBusy] = useState<{done: number; total: number} | null>(null), [error, setError] = useState('');
  const [open, setOpen] = useState<Record<string, Level>>({}), [redoing, setRedoing] = useState('');
  const valid = items.filter(item => item.title && (item.standard || item.method));
  // 나이스 교과 평어는 과목마다 따로 쓴다: 한 학생의 한 과목 평어 = 그 과목 평가마다 한 문장씩.
  const subjects = [...new Set(valid.map(item => item.subject || '과목 미정'))];
  const [pick, setPick] = useState(''), subjectNow = subjects.includes(pick) ? pick : subjects[0] ?? '';
  const bytesFor = (item: PlanItem) => sentenceBytesFor(targetBytes, valid.filter(other => (other.subject || '과목 미정') === (item.subject || '과목 미정')).length);
  const missingAll = valid.flatMap(item => LEVELS.filter(level => !banks[item.id]?.[level]?.length)).length;
  const subjectMissing = valid.filter(item => (item.subject || '과목 미정') === subjectNow).flatMap(item => LEVELS.filter(level => !banks[item.id]?.[level]?.length)).length;
  const complete = valid.length > 0 && valid.every(item => LEVELS.every(level => (banks[item.id]?.[level]?.length ?? 0) > 0));

  async function make(item: PlanItem, level: Level) {
    const others = LEVELS.flatMap(other => banks[item.id]?.[other] ?? []).slice(0, 6);
    const result = await postJson<{sentences: string[]}>(`${endpoint}/bank`, {item, level, count: BANK_SIZE, sentenceBytes: bytesFor(item), extra, avoid: [...(banks[item.id]?.[level] ?? []), ...others].slice(-20), nonce: String(Date.now())});
    onBanks(old => ({...old, [item.id]: {...old[item.id], [level]: result.sentences}}));
  }
  async function makeAll(only: 'missing' | 'all', subject?: string) {
    if (busy) return;
    const jobs = valid.filter(item => !subject || (item.subject || '과목 미정') === subject).flatMap(item => LEVELS.map(level => ({item, level})))
      .filter(job => only === 'all' || !banks[job.item.id]?.[job.level]?.length);
    if (!jobs.length) return;
    setError(''); setBusy({done: 0, total: jobs.length});
    let failed = 0, last = '';
    for (let start = 0; start < jobs.length; start += PARALLEL) {
      await Promise.all(jobs.slice(start, start + PARALLEL).map(async job => {
        try {await make(job.item, job.level);} catch (e) {failed++; last = (e as Error).message;}
        setBusy(old => old && {...old, done: old.done + 1});
      }));
    }
    setBusy(null);
    if (failed) setError(`${failed}묶음은 만들지 못했어요. ${last} '빠진 것만 만들기'로 다시 시도해 주세요.`);
  }
  async function redo(item: PlanItem, level: Level) {
    setRedoing(`${item.id}:${level}`); setError('');
    try {await make(item, level);} catch (e) {setError((e as Error).message);} finally {setRedoing('');}
  }
  function editSentence(itemId: string, level: Level, index: number, text: string) {
    onBanks(old => {const list = [...(old[itemId]?.[level] ?? [])]; list[index] = text; return {...old, [itemId]: {...old[itemId], [level]: list}};});
  }
  function removeSentence(itemId: string, level: Level, index: number) {
    onBanks(old => ({...old, [itemId]: {...old[itemId], [level]: (old[itemId]?.[level] ?? []).filter((_, i) => i !== index)}}));
  }
  function download() {
    const url = URL.createObjectURL(new Blob([bankCsv(valid, banks, neisBytes)], {type: 'text/csv;charset=utf-8'}));
    Object.assign(document.createElement('a'), {href: url, download: `수행평가_문장은행_${new Date().toISOString().slice(0, 10)}.csv`}).click();
    URL.revokeObjectURL(url);
  }
  function assign() {
    if (!rows.length) return notify('2단계에서 학생을 먼저 넣어 주세요.');
    const chosen = valid.filter(item => (item.subject || '과목 미정') === subjectNow);
    const crowded = chosen.length === 1 ? LEVELS.filter(level => rows.filter(row => row.level === level).length > (banks[chosen[0].id]?.[level]?.length ?? 0)) : [];
    const warn = crowded.length ? `\n\n※ ${crowded.map(level => LABEL[level]).join('·')} 수준 학생이 문장 수보다 많아 일부는 같은 문장을 받아요. 2단계에서 수준을 나누거나 4단계에서 고쳐 주세요.` : '';
    if (!confirm(`${subjectNow} 평가 ${chosen.length}건으로 학생 ${rows.length}명에게 수준에 맞는 문장을 겹치지 않게 나눠 줄까요? 이미 만든 초안은 바뀌어요.${warn}`)) return;
    onAssign(assignBank(rows, chosen, banks), subjectNow);
  }

  return <section className="pys-card">
    <h3><span>3</span>수준별 문장 만들기 <small>평가 {valid.length}건 × 상·중·하 {BANK_SIZE}개</small></h3>
    <p className="pys-hint">한 학생의 과목 평어 = 그 과목 평가마다 학생 수준의 문장 하나씩을 이은 글이에요. 과목 평가가 많을수록 문장을 짧게 나눠 전체가 {targetBytes}바이트를 넘지 않게 해요.</p>
    <div className="pys-go-row">
      <button type="button" className="button primary" disabled={!valid.length || !!busy} onClick={() => void makeAll(complete ? 'all' : 'missing')}>{busy ? <LoaderCircle className="spin" size={16}/> : <Sparkles size={16}/>}{complete ? '모두 다시 만들기' : `문장 만들기 (${missingAll}묶음)`}</button>
      {!complete && Object.keys(banks).length > 0 && <button type="button" className="button" disabled={!!busy} onClick={() => void makeAll('missing')}>빠진 것만 만들기</button>}
      {subjects.length > 1 && !complete && <button type="button" className="button" disabled={!!busy || !subjectMissing} onClick={() => void makeAll('missing', subjectNow)}>{subjectNow}만 만들기 ({subjectMissing}묶음)</button>}
      {busy && <div className="pys-progress" role="progressbar" aria-valuenow={busy.done} aria-valuemax={busy.total}><i style={{width: `${Math.round(busy.done / busy.total * 100)}%`}}/><small>{busy.done}/{busy.total}묶음</small></div>}
    </div>
    {subjects.length > 1 && !complete && <div className="pys-chips" role="group" aria-label="먼저 만들 과목">{subjects.map(name => <button key={name} type="button" className={subjectNow === name ? 'is-on' : ''} disabled={!!busy} onClick={() => setPick(name)}>{name} <small>{valid.filter(item => (item.subject || '과목 미정') === name).length}</small></button>)}</div>}
    {error && <p className="pys-error"><TriangleAlert size={15}/>{error}</p>}
    {valid.map(item => {
      const level = open[item.id] ?? 'high', list = banks[item.id]?.[level] ?? [];
      return <BankItem key={item.id} item={item} level={level} list={list} counts={LEVELS.map(l => banks[item.id]?.[l]?.length ?? 0)} bytes={bytesFor(item)} names={names}
        onLevel={next => setOpen(old => ({...old, [item.id]: next}))} redoing={redoing === `${item.id}:${level}`} disabled={!!busy || !!redoing}
        onRedo={() => void redo(item, level)} onEdit={(index, text) => editSentence(item.id, level, index, text)} onRemove={index => removeSentence(item.id, level, index)}
        onCopy={() => void navigator.clipboard.writeText(list.join('\n')).then(() => notify(`${item.title} ${LABEL[level]} ${list.length}개를 복사했어요.`))}/>;
    })}
    {complete && <footer className="pys-export">
      <span>문장을 고친 뒤 학생에게 나눠 주면 4단계에서 학생별로 확정해요.</span>
      <button type="button" className="button" onClick={download}><Download size={15}/>문장 은행 엑셀(CSV)</button>
      {subjects.length > 1 && <div className="pys-chips" role="group" aria-label="나눠 줄 과목">{subjects.map(name => <button key={name} type="button" className={subjectNow === name ? 'is-on' : ''} onClick={() => setPick(name)}>{name}</button>)}</div>}
      <button type="button" className="button primary" onClick={assign}><Users size={15}/>{subjectNow} 평어 나눠 주기 ({rows.length}명)</button>
    </footer>}
  </section>;
}

function BankItem({item, level, list, counts, bytes, names, onLevel, redoing, disabled, onRedo, onEdit, onRemove, onCopy}: {item: PlanItem; level: Level; list: string[]; counts: number[]; bytes: number; names: string[];
  onLevel: (level: Level) => void; redoing: boolean; disabled: boolean; onRedo: () => void; onEdit: (index: number, text: string) => void; onRemove: (index: number) => void; onCopy: () => void}) {
  const similarity = useMemo(() => classSimilarity(list.map((text, index) => ({id: String(index + 1), text}))), [list]);
  return <article className="pys-bank">
    <header><b>{item.subject && <small>{item.subject}</small>}{item.title}</b>
      <div className="pys-bank-tabs" role="tablist">{LEVELS.map((l, index) => <button key={l} type="button" role="tab" aria-selected={level === l} className={l} onClick={() => onLevel(l)}>{LABEL[l]} <small>{counts[index]}</small></button>)}</div>
    </header>
    {!list.length ? <p className="pys-hint">{redoing ? '만드는 중이에요…' : '아직 문장이 없어요.'}</p> : <ol className="pys-bank-list">{list.map((text, index) => {
      const findings = inspect(text, {kind: 'subject', level, targetBytes: bytes, subject: item.subject, names}).filter(f => f.rule !== 'short');
      const near = similarity.get(String(index + 1)), size = neisBytes(text);
      return <li key={index} className={findings.some(f => f.severity === 'block') ? 'is-bad' : ''}>
        <textarea rows={2} value={text} onChange={event => onEdit(index, event.target.value)} aria-label={`${item.title} ${LABEL[level]} ${index + 1}번`}/>
        <div className="pys-meta">
          <small className={size > bytes ? 'bad' : ''}>{size}/{bytes}바이트</small>
          {isSimilar(near) && near && <small className={isDuplicate(near) ? 'bad' : 'warn'}>{near.with}번과 {Math.round(near.score * 100)}% 비슷</small>}
          {findings.map(f => <small key={f.rule} className={f.severity === 'block' ? 'bad' : 'warn'}>{f.severity === 'block' ? <TriangleAlert size={11}/> : <CircleAlert size={11}/>} {f.message}</small>)}
          <button type="button" className="pys-x" aria-label={`${index + 1}번 문장 빼기`} onClick={() => onRemove(index)}><Trash2 size={13}/></button>
        </div>
      </li>;
    })}</ol>}
    <div className="pys-actions">
      <button type="button" className="button" disabled={disabled} onClick={onRedo}>{redoing ? <LoaderCircle className="spin" size={14}/> : <RotateCcw size={14}/>}{LABEL[level]} 다시 만들기</button>
      <button type="button" className="button" disabled={!list.length} onClick={onCopy}><Copy size={14}/>{LABEL[level]} {list.length}개 복사</button>
    </div>
  </article>;
}
