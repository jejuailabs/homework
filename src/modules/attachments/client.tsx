'use client';
import {useCallback, useEffect, useRef, useState, type ChangeEvent, type ReactNode} from 'react';
import {CircleAlert, FileText, Image as ImageIcon, LoaderCircle, Mic, Paperclip, X} from 'lucide-react';
import {compressImage} from '@/lib/image-compression';
import {ACCEPT, AttachError, KIND_LABELS, UPLOADS_AT_ONCE, attachmentInput, kindOfName, type AttachKind, type AttachmentView, type LessonDraft, type TimetableDraft} from './policy';
import './styles.css';

/** Browser side of teacher attachments: upload straight to Storage, ask the server to read, show chips. */
async function api<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(`/api/attachments${path}`, {method: body ? 'POST' : 'GET', cache: 'no-store', ...(body ? {headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)} : {})});
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || '처리하지 못했어요.'), {status: response.status});
  return data as T;
}
/** The file is already stored, so a busy AI (5xx), a twin photo being read (409) or a dropped connection only needs another ask. */
async function readWithRetry(id: string) {
  for (const wait of [2000, 6000]) {
    try {return await api<AttachmentView>(`/${id}/read`, {});}
    catch (error) {const status = (error as {status?: number}).status; if (status && status < 500 && status !== 409) throw error;}
    await new Promise(resolve => setTimeout(resolve, wait));
  }
  return api<AttachmentView>(`/${id}/read`, {});
}
export const attachmentsStatus = () => api<{available: boolean}>('/status').then(data => data.available).catch(() => false);
export const removeAttachment = (id: string) => api(`/${id}/delete`, {}).catch(() => {});
export function draftFrom(purpose: 'timetable', input: {attachmentIds?: string[]; text?: string}): Promise<TimetableDraft>;
export function draftFrom(purpose: 'lesson', input: {attachmentIds?: string[]; text?: string}): Promise<LessonDraft>;
export function draftFrom(purpose: 'timetable' | 'lesson', input: {attachmentIds?: string[]; text?: string}) {
  return api<TimetableDraft | LessonDraft>('/draft', {purpose, attachment_ids: input.attachmentIds ?? [], text: input.text ?? ''});
}

/** Upload one file and wait until the server has read it. Photos are shrunk first so reading is quick. `keepOnly`: store it without AI reading. */
export async function uploadAttachment(source: File, onStage?: (stage: 'uploading' | 'reading') => void, options: {keepOnly?: boolean} = {}): Promise<AttachmentView> {
  const file = kindOfName(source.name) === 'image' ? (await compressImage(source).catch(() => ({file: source}))).file : source;
  try {attachmentInput({name: file.name, size: file.size});} catch (error) {throw new Error(error instanceof AttachError ? error.message : '이 파일은 올릴 수 없어요.');}
  onStage?.('uploading');
  type Made = {id: string; uploadUrl: string; headers: Record<string, string>};
  const send = (target: Made) => fetch(target.uploadUrl, {method: 'PUT', headers: target.headers, body: file}).then(response => response.ok).catch(() => false);
  const made = await api<Made>('', {name: file.name, size: file.size});
  // One more try through the server's other storage (R2 → Firebase) before telling the teacher it failed.
  const sent = await send(made) || await api<Made>(`/${made.id}/fallback`, {}).then(send).catch(() => false);
  if (!sent) {void removeAttachment(made.id); throw new Error('파일을 보내지 못했어요. 인터넷 연결을 확인해 주세요.');}
  if (options.keepOnly) return api<AttachmentView>(`/${made.id}/keep`, {});
  onStage?.('reading');
  const read = await readWithRetry(made.id);
  if (read.status !== 'read') throw new Error(read.error ?? '파일을 읽지 못했어요.');
  return read;
}

export type Attached = {key: string; name: string; kind: AttachKind | null; state: 'waiting' | 'uploading' | 'reading' | 'read' | 'failed'; id?: string; chars?: number; error?: string};
/** A small list of attachments in progress, shared by the Berry panel, the timetable and the lesson log. */
export function useAttachments(max: number) {
  const [items, setItems] = useState<Attached[]>([]), counter = useRef(0), held = useRef(0), [notice, setNotice] = useState('');
  useEffect(() => {held.current = items.length;}, [items]);
  // Only a few files travel at a time; the others wait here in the order they were picked.
  const queue = useRef<{key: string; file: File}[]>([]), running = useRef(0), removed = useRef(new Set<string>());
  const next = useCallback(function next() {
    const patch = (key: string, change: Partial<Attached>) => setItems(old => old.map(item => item.key === key ? {...item, ...change} : item));
    while (running.current < UPLOADS_AT_ONCE && queue.current.length) {
      const {key, file} = queue.current.shift()!;
      running.current++;
      uploadAttachment(file, stage => patch(key, {state: stage}))
        // Taken out while it was still on its way: it goes from the server too, as it would have a moment later.
        .then(view => {if (removed.current.has(key)) void removeAttachment(view.id); else patch(key, {state: 'read', id: view.id, chars: view.chars, name: view.name});})
        .catch(error => patch(key, {state: 'failed', error: (error as Error).message}))
        .finally(() => {running.current--; next();});
    }
  }, []);
  const add = useCallback((list: FileList | File[]) => {
    const files = [...list], taken = files.slice(0, Math.max(0, max - held.current));
    setNotice(files.length > taken.length ? `파일은 한 번에 ${max}개까지 붙일 수 있어요.` : '');
    const added = taken.map(file => ({file, item: {key: `a${++counter.current}`, name: file.name, kind: kindOfName(file.name), state: 'waiting'} as Attached}));
    held.current += added.length;
    setItems(old => [...old, ...added.map(entry => entry.item)]);
    queue.current.push(...added.map(({file, item}) => ({key: item.key, file})));
    next();
  }, [max, next]);
  const remove = useCallback((key: string, keepOnServer = false) => {
    queue.current = queue.current.filter(entry => entry.key !== key);
    if (!keepOnServer) removed.current.add(key);
    setItems(old => {
      const item = old.find(entry => entry.key === key);
      if (item?.id && !keepOnServer) void removeAttachment(item.id);
      return old.filter(entry => entry.key !== key);
    });
  }, []);
  /** Empties the list without deleting: the files now belong to a sent message or a saved draft. */
  const clear = useCallback(() => {queue.current = []; setItems([]); setNotice('');}, []);
  const busy = items.some(item => item.state !== 'read' && item.state !== 'failed');
  const ready = items.filter(item => item.state === 'read' && item.id) as (Attached & {id: string})[];
  return {items, add, remove, clear, busy, ready, notice, full: items.length >= max};
}

/** Past this many files the list scrolls under one line that counts them. */
const MANY = 6;
const icon = (kind: AttachKind | null) => kind === 'image' ? <ImageIcon size={13}/> : kind === 'audio' ? <Mic size={13}/> : <FileText size={13}/>;
export function AttachChips({items, onRemove}: {items: Attached[]; onRemove: (key: string) => void}) {
  if (!items.length) return null;
  const many = items.length > MANY, ready = items.filter(item => item.state === 'read').length, failed = items.filter(item => item.state === 'failed').length;
  // In a long list a file that failed comes first, where the teacher sees it.
  const shown = many ? [...items].sort((a, b) => Number(b.state === 'failed') - Number(a.state === 'failed')) : items;
  const kinds = Object.entries(items.reduce<Record<string, number>>((sum, item) => {const label = item.kind ? KIND_LABELS[item.kind] : '파일'; return {...sum, [label]: (sum[label] ?? 0) + 1};}, {}));
  return <>{many && <div className="att-sum" role="status">
    <strong>{kinds.map(([label, count]) => `${label} ${count}`).join(' · ')}</strong>
    <span>{ready + failed < items.length ? `${ready}/${items.length}개 준비됨` : failed ? `${ready}개 준비됨 · ${failed}개 실패` : '모두 준비됐어요'}</span>
    <button type="button" onClick={() => items.forEach(item => onRemove(item.key))}>모두 빼기</button>
    <progress max={items.length} value={ready + failed} aria-label="파일 준비"/>
  </div>}<ul className={`att-chips${many ? ' is-many' : ''}`} aria-label="붙인 파일">{shown.map(item => <li key={item.key} className={`att-chip is-${item.state}`} title={item.error ?? item.name}>
    {item.state === 'failed' ? <CircleAlert size={13}/> : item.state === 'read' ? icon(item.kind) : <LoaderCircle className="spin" size={13}/>}
    <span>{item.name}</span>
    <small>{item.state === 'waiting' ? '기다리는 중' : item.state === 'uploading' ? '올리는 중' : item.state === 'reading' ? '읽는 중' : item.state === 'failed' ? item.error : ''}</small>
    <button type="button" aria-label={`${item.name} 빼기`} onClick={() => onRemove(item.key)}><X size={12}/></button>
  </li>)}</ul></>;
}
/** Paperclip (or any labelled) button that opens the file picker. */
export function AttachButton({onFiles, disabled, className = 'att-button', label = '파일 붙이기', multiple = true, children}: {onFiles: (files: FileList) => void; disabled?: boolean; className?: string; label?: string; multiple?: boolean; children?: ReactNode}) {
  const input = useRef<HTMLInputElement>(null);
  const change = (event: ChangeEvent<HTMLInputElement>) => {const files = event.target.files; if (files?.length) onFiles(files); event.target.value = '';};
  return <>
    <input ref={input} type="file" accept={ACCEPT || undefined} multiple={multiple} hidden onChange={change}/>
    <button type="button" className={className} aria-label={label} title={label} disabled={disabled} onClick={() => input.current?.click()}>{children ?? <Paperclip size={17}/>}</button>
  </>;
}
